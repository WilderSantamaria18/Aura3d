import { useEffect, useCallback, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { adGuardService } from '../services/adGuardService';
import { feedPlaybackClock } from '../services/playbackClock';
import type { Track } from '../types/audio';

const SERVER_URL =
  typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
    : 'http://localhost:4000';

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  uri: string;
  coverUrl: string;
  total: number;
}

export type SpotifyQueueSource = 'queue' | 'context' | 'recent' | null;

interface SpotifyCatalogSnapshot {
  queueTracks: Track[];
  queueSource: SpotifyQueueSource;
  contextUri: string | null;
  needsReauth: boolean;
  isSyncingQueue: boolean;
  playlists: SpotifyPlaylistSummary[];
  activePlaylistId: string | null;
  activePlaylistName: string | null;
  activePlaylistUri: string | null;
  playlistTracks: Track[];
  isLoadingPlaylists: boolean;
  isLoadingPlaylistTracks: boolean;
}

let guestTokenPromise: Promise<string> | null = null;
let hasCheckedInitialStatus = false;
let isCheckingInitialStatus = false;

// Shared singleton catalog state so Cover Flow, Biblioteca & Visualizers stay 100% synced
let catalogSnapshot: SpotifyCatalogSnapshot = {
  queueTracks: [],
  queueSource: null,
  contextUri: null,
  needsReauth: false,
  isSyncingQueue: false,
  playlists: [],
  activePlaylistId: null,
  activePlaylistName: null,
  activePlaylistUri: null,
  playlistTracks: [],
  isLoadingPlaylists: false,
  isLoadingPlaylistTracks: false,
};
const catalogListeners = new Set<() => void>();
let lastQueueFetchAt = 0;
let lastPlaylistsFetchAt = 0;
let lastPolledUri = '';
let lastPolledContextUri = '';

function emitCatalogUpdate(patch: Partial<SpotifyCatalogSnapshot>) {
  catalogSnapshot = { ...catalogSnapshot, ...patch };
  catalogListeners.forEach((fn) => fn());
}

function normalizeServerSpotifyTrack(raw: Record<string, unknown>): Track | null {
  const uri = typeof raw.spotifyUri === 'string' ? raw.spotifyUri : typeof raw.id === 'string' ? raw.id : '';
  if (!uri) return null;
  const normalized: Track = {
    id: uri,
    spotifyUri: uri,
    title: typeof raw.title === 'string' ? raw.title : 'Sin título',
    artist: typeof raw.artist === 'string' ? raw.artist : 'Spotify',
    album: typeof raw.album === 'string' ? raw.album : '',
    duration: typeof raw.duration === 'number' ? raw.duration : 0,
    coverUrl: typeof raw.coverUrl === 'string' ? raw.coverUrl : '',
    sourceType: 'spotify',
    addedAt: Date.now(),
  };
  if (adGuardService.isAdTrack(normalized)) return null;
  return normalized;
}

/**
 * Helper to get or acquire an authenticated JWT token from the server
 */
async function getAuthToken(forceRefresh = false): Promise<string> {
  if (forceRefresh) {
    localStorage.removeItem('auralis_jwt_token');
    guestTokenPromise = null;
  }
  const token =
    localStorage.getItem('auralis_jwt_token') ||
    localStorage.getItem('auralis_admin_jwt_token');

  if (token && !forceRefresh) return token;
  if (guestTokenPromise) return guestTokenPromise;

  guestTokenPromise = (async () => {
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/session`, { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.token) {
          localStorage.setItem('auralis_jwt_token', data.token);
          return data.token;
        }
      }
    } catch {
      console.warn(
        `[useSpotifyPlayer] Servidor backend no disponible en ${SERVER_URL}. Inícialo con "npm run server".`
      );
    } finally {
      guestTokenPromise = null;
    }
    return '';
  })();

  return guestTokenPromise;
}

/**
 * Petición autenticada a los endpoints de Spotify del backend.
 */
async function spotifyFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  let token = await getAuthToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  let res = await fetch(`${SERVER_URL}/api/spotify${endpoint}`, { ...options, headers });

  if (res.status === 401 && endpoint !== '/disconnect') {
    token = await getAuthToken(true);
    if (token) {
      const retryHeaders = new Headers(options.headers || {});
      retryHeaders.set('Authorization', `Bearer ${token}`);
      res = await fetch(`${SERVER_URL}/api/spotify${endpoint}`, { ...options, headers: retryHeaders });
    }
  }

  return res;
}

let remotePlaying = false;
let sourceSwitchWatcherInstalled = false;

function installSourceSwitchWatcher() {
  if (sourceSwitchWatcherInstalled) return;
  sourceSwitchWatcherInstalled = true;
  usePlayerStore.subscribe((state, prev) => {
    const track = state.currentTrack;
    if (track === prev.currentTrack) return;
    if (!state.isSpotifyConnected || !remotePlaying) return;
    if (!track || track.sourceType === 'spotify') return;
    remotePlaying = false;
    spotifyFetch('/pause', { method: 'POST' }).catch(() => {});
  });
}

/**
 * Sincroniza los temas de Spotify dentro de la cola del reproductor cuando no hay
 * pistas locales activas, dando vida a la biblioteca, Cover Flow y los visualizadores.
 */
function syncSpotifyTracksIntoStoreQueue(tracks: Track[]) {
  if (!tracks.length) return;
  const st = usePlayerStore.getState();
  const hasNonSpotifyTracks = st.queue.some((t) => t.sourceType && t.sourceType !== 'spotify');
  if (hasNonSpotifyTracks) return;
  st.setQueue(tracks);
}

let isPollingInFlight = false;
let isQueueFetchInFlight = false;
let isPlaylistsFetchInFlight = false;
let sharedPollTimer: ReturnType<typeof setInterval> | null = null;
let lastPollTimestamp = 0;
let backendDownUntil = 0;
let consecutiveNetworkFailures = 0;

function markBackendHealthy() {
  consecutiveNetworkFailures = 0;
  backendDownUntil = 0;
}

function markBackendUnavailable() {
  consecutiveNetworkFailures = Math.min(5, consecutiveNetworkFailures + 1);
  // Backoff exponencial (4s -> 8s -> 16s -> 32s -> 60s) para evitar spam de ERR_CONNECTION_REFUSED
  backendDownUntil = Date.now() + Math.min(60000, 4000 * Math.pow(2, consecutiveNetworkFailures - 1));
}

async function fetchSpotifyQueueShared(force = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isQueueFetchInFlight) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  if (!force && now - lastQueueFetchAt < 6500) return;
  isQueueFetchInFlight = true;
  lastQueueFetchAt = now;
  emitCatalogUpdate({ isSyncingQueue: true });
  try {
    const res = await spotifyFetch(force ? '/queue?force=1' : '/queue');
    markBackendHealthy();
    if (!res.ok) {
      emitCatalogUpdate({ isSyncingQueue: false });
      return;
    }
    const data = await res.json();
    const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
    const normalized = rawList
      .map(normalizeServerSpotifyTrack)
      .filter((t): t is Track => Boolean(t));
    const source: SpotifyQueueSource =
      data?.source === 'queue' || data?.source === 'context' || data?.source === 'recent'
        ? data.source
        : null;
    const contextUri = typeof data?.contextUri === 'string' && data.contextUri
      ? data.contextUri
      : catalogSnapshot.contextUri;

    // Protección: si Spotify devuelve temporalmente 0 o 1 pista tras un salto de canción
    // pero ya teníamos una lista válida con varias canciones, conservar la lista sin borrarla.
    const shouldPreserveExistingQueue =
      normalized.length <= 1 && catalogSnapshot.queueTracks.length > 1;
    const nextQueueTracks = shouldPreserveExistingQueue
      ? catalogSnapshot.queueTracks
      : normalized;

    emitCatalogUpdate({
      queueTracks: nextQueueTracks,
      queueSource: shouldPreserveExistingQueue ? catalogSnapshot.queueSource : source,
      contextUri,
      needsReauth: Boolean(data?.requiresReauth),
      isSyncingQueue: false,
    });
    if (!catalogSnapshot.activePlaylistId && nextQueueTracks.length > 0) {
      syncSpotifyTracksIntoStoreQueue(nextQueueTracks);
    }
  } catch {
    markBackendUnavailable();
    emitCatalogUpdate({ isSyncingQueue: false });
  } finally {
    isQueueFetchInFlight = false;
  }
}

async function fetchSpotifyPlaylistsShared(force = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isPlaylistsFetchInFlight) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  if (!force && now - lastPlaylistsFetchAt < 30000 && catalogSnapshot.playlists.length > 0) return;
  isPlaylistsFetchInFlight = true;
  lastPlaylistsFetchAt = now;
  emitCatalogUpdate({ isLoadingPlaylists: true });
  try {
    const res = await spotifyFetch(force ? '/playlists?force=1' : '/playlists');
    markBackendHealthy();
    if (!res.ok) {
      emitCatalogUpdate({ isLoadingPlaylists: false });
      return;
    }
    const data = await res.json();
    const list: SpotifyPlaylistSummary[] = Array.isArray(data?.playlists) ? data.playlists : [];
    emitCatalogUpdate({ playlists: list, isLoadingPlaylists: false });
  } catch {
    markBackendUnavailable();
    emitCatalogUpdate({ isLoadingPlaylists: false });
  } finally {
    isPlaylistsFetchInFlight = false;
  }
}

// Referencias estables a nivel de módulo (nunca cambian entre renders y no disparan loops en useEffect)
const refreshSpotifyQueueStable = () => fetchSpotifyQueueShared(true);
const refreshSpotifyPlaylistsStable = () => fetchSpotifyPlaylistsShared(true);

/**
 * useSpotifyPlayer
 * Hook principal para Spotify Connect + Cola en vivo + Playlists reales.
 */
export const useSpotifyPlayer = () => {
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const setSpotifyConnected = usePlayerStore((s) => s.setSpotifyConnected);
  const updateFromSpotify = usePlayerStore((s) => s.updateFromSpotify);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const errReason = new URLSearchParams(window.location.search).get('spotify_error');
    return errReason ? `Error de autenticación Spotify: ${errReason}` : null;
  });
  const [catalog, setCatalog] = useState<SpotifyCatalogSnapshot>(catalogSnapshot);

  useEffect(() => {
    const listener = () => setCatalog(catalogSnapshot);
    catalogListeners.add(listener);
    return () => {
      catalogListeners.delete(listener);
    };
  }, []);

  const connectSpotify = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await spotifyFetch('/auth', { method: 'POST' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const rawMsg = errData.error || '';
        if (rawMsg.includes('SPOTIFY_CLIENT_ID')) {
          alert(
            'Configuración de Spotify requerida:\n\nPara vincular tu cuenta de Spotify, define SPOTIFY_CLIENT_ID en el archivo .env de tu servidor (o usa YouTube para reproducción directa sin credenciales).'
          );
          setIsLoading(false);
          return;
        }
        throw new Error(rawMsg || `Error del servidor HTTP ${res.status}`);
      }

      const { authUrl, state } = await res.json();
      if (state) {
        sessionStorage.setItem('spotify_auth_state', state);
      }
      if (authUrl) {
        window.location.href = authUrl;
      } else {
        alert('El servidor no devolvió una URL de autenticación válida para Spotify.');
      }
    } catch (err: unknown) {
      let msg = err instanceof Error ? err.message : 'Error al conectar con Spotify';
      if (msg === 'Failed to fetch') {
        msg = `El servidor backend no está encendido en ${SERVER_URL}. Inícialo con: npm run server`;
      }
      console.error('[Spotify Connect]', err);
      setError(msg);
      setIsLoading(false);
      alert(`No se pudo conectar con Spotify:\n\n${msg}`);
    }
  }, []);

  const disconnectSpotify = useCallback(async () => {
    setIsLoading(true);
    try {
      await spotifyFetch('/disconnect', { method: 'POST' });
    } catch {
      // ignore network errors on logout
    } finally {
      setSpotifyConnected(false);
      emitCatalogUpdate({
        queueTracks: [],
        queueSource: null,
        contextUri: null,
        needsReauth: false,
        isSyncingQueue: false,
        playlists: [],
        activePlaylistId: null,
        activePlaylistName: null,
        activePlaylistUri: null,
        playlistTracks: [],
        isLoadingPlaylists: false,
        isLoadingPlaylistTracks: false,
      });
      lastPolledUri = '';
      lastPolledContextUri = '';
      setIsLoading(false);
    }
  }, [setSpotifyConnected]);

  const pollCurrentTrack = useCallback(async (force = false) => {
    const storeState = usePlayerStore.getState();
    if (!storeState.isSpotifyConnected || isPollingInFlight) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    if (!force && now < backendDownUntil) return;
    // Si la fuente activa es YouTube o archivo local, reducimos el sondeo de Spotify a cada 10s
    const nonSpotifyActive =
      storeState.currentTrack?.sourceType === 'youtube' ||
      storeState.currentTrack?.sourceType === 'local';
    const minIntervalMs = nonSpotifyActive ? 10000 : 1200;
    if (!force && now - lastPollTimestamp < minIntervalMs) return;
    lastPollTimestamp = now;
    isPollingInFlight = true;

    try {
      const res = await spotifyFetch(force ? '/current?force=1' : '/current');
      markBackendHealthy();

      if (res.status === 401) {
        setSpotifyConnected(false);
        return;
      }

      if (res.status === 204) {
        return;
      }

      if (res.ok) {
        const data = await res.json();
        if (adGuardService.isAdPayload(data)) {
          adGuardService.enterAdBreak();
          return;
        }
        if (!data || !data.spotifyUri) return;
        adGuardService.exitAdBreak();

        const incomingContextUri = typeof data.context?.uri === 'string' ? data.context.uri : '';
        const uriChanged = lastPolledUri !== data.spotifyUri;
        const contextChanged = Boolean(incomingContextUri && incomingContextUri !== lastPolledContextUri);
        lastPolledUri = data.spotifyUri;
        if (incomingContextUri) {
          lastPolledContextUri = incomingContextUri;
          if (catalogSnapshot.contextUri !== incomingContextUri) {
            emitCatalogUpdate({ contextUri: incomingContextUri });
          }
        }
        remotePlaying = !!(data.isPlaying ?? data.is_playing);

        // Usar el progreso exacto reportado por Spotify sin inflar artificialmente con +RTT
        // (Spotify Connect ya reporta por delante del audio real en altavoces).
        const reportedProgressMs = Math.max(0, Number(data.progressMs ?? data.progress_ms ?? 0));

        updateFromSpotify({
          title: data.title,
          artist: data.artist || data.artists,
          album: typeof data.album === 'string' ? data.album : data.album?.name || '',
          duration: data.duration,
          coverUrl: data.coverUrl || '',
          spotifyUri: data.spotifyUri,
          currentTime: reportedProgressMs / 1000,
          isPlaying: !!(data.isPlaying ?? data.is_playing),
          progressMs: reportedProgressMs,
          tempo: data.tempo || data.bpm,
          bpm: data.bpm || data.tempo,
          energy: data.energy,
          danceability: data.danceability,
        });

        // Refresca la cola real de Spotify inmediatamente al cambiar de pista o contexto
        if (uriChanged || contextChanged || force) {
          void fetchSpotifyQueueShared(true);
        } else {
          void fetchSpotifyQueueShared(false);
        }
      }
    } catch (err) {
      markBackendUnavailable();
      console.debug('[Spotify Polling]', err);
    } finally {
      isPollingInFlight = false;
    }
  }, [setSpotifyConnected, updateFromSpotify]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    installSourceSwitchWatcher();

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('spotify') === 'connected') {
      setSpotifyConnected(true);
      usePlayerStore.getState().setHasStarted(true);
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (urlParams.get('spotify_error')) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    if (!hasCheckedInitialStatus && !isCheckingInitialStatus) {
      isCheckingInitialStatus = true;
      spotifyFetch('/status')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          hasCheckedInitialStatus = true;
          isCheckingInitialStatus = false;
          if (data?.isConnected) {
            setSpotifyConnected(true);
          }
        })
        .catch(() => {
          hasCheckedInitialStatus = true;
          isCheckingInitialStatus = false;
        });
    }
  }, [setSpotifyConnected]);

  useEffect(() => {
    if (!isSpotifyConnected) {
      if (sharedPollTimer) {
        clearInterval(sharedPollTimer);
        sharedPollTimer = null;
      }
      return;
    }

    if (!sharedPollTimer) {
      void fetchSpotifyQueueShared(true);
      void fetchSpotifyPlaylistsShared(true);
      void pollCurrentTrack();
      sharedPollTimer = setInterval(pollCurrentTrack, 1500);
    } else {
      void fetchSpotifyQueueShared(false);
      void fetchSpotifyPlaylistsShared(false);
    }
  }, [isSpotifyConnected, pollCurrentTrack]);

  const selectSpotifyPlaylist = useCallback(async (playlistId: string | null) => {
    if (!playlistId) {
      emitCatalogUpdate({
        activePlaylistId: null,
        activePlaylistName: null,
        activePlaylistUri: null,
        playlistTracks: [],
        isLoadingPlaylistTracks: false,
      });
      if (catalogSnapshot.queueTracks.length > 0) {
        syncSpotifyTracksIntoStoreQueue(catalogSnapshot.queueTracks);
      }
      return;
    }

    const meta = catalogSnapshot.playlists.find((p) => p.id === playlistId);
    emitCatalogUpdate({
      activePlaylistId: playlistId,
      activePlaylistName: meta?.name || 'Playlist Spotify',
      activePlaylistUri: meta?.uri || `spotify:playlist:${playlistId}`,
      isLoadingPlaylistTracks: true,
    });
    try {
      const res = await spotifyFetch(`/playlists/${encodeURIComponent(playlistId)}/tracks`);
      if (!res.ok) {
        emitCatalogUpdate({ isLoadingPlaylistTracks: false });
        return;
      }
      const data = await res.json();
      const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
      const tracks = rawList
        .map(normalizeServerSpotifyTrack)
        .filter((t): t is Track => Boolean(t));
      emitCatalogUpdate({
        activePlaylistId: playlistId,
        activePlaylistName: meta?.name || 'Playlist Spotify',
        activePlaylistUri: meta?.uri || `spotify:playlist:${playlistId}`,
        playlistTracks: tracks,
        isLoadingPlaylistTracks: false,
      });
      if (tracks.length > 0) {
        syncSpotifyTracksIntoStoreQueue(tracks);
      }
    } catch (err) {
      console.warn('[Spotify Playlist Tracks]', err);
      emitCatalogUpdate({ isLoadingPlaylistTracks: false });
    }
  }, []);

  // ── Transport Control Actions ──────────────────────────────────────────────

  const play = useCallback(async () => {
    try {
      await spotifyFetch('/play', { method: 'POST' });
      setTimeout(() => void pollCurrentTrack(true), 300);
    } catch (err) {
      console.error('[Spotify Play Error]', err);
    }
  }, [pollCurrentTrack]);

  const playUri = useCallback(
    async (trackUri: string, contextUri?: string | null, fallbackUris?: string[]): Promise<boolean> => {
      try {
        // 1. Construir cola ordenada desde la pista elegida para jamás borrar la lista de reproducción
        const buildOrderedUris = (): string[] => {
          const seen = new Set<string>();
          const result: string[] = [];
          const pushUri = (u?: string) => {
            if (u && u.startsWith('spotify:track:') && !seen.has(u)) {
              seen.add(u);
              result.push(u);
            }
          };
          pushUri(trackUri);

          if (fallbackUris && fallbackUris.length > 0) {
            const startIdx = fallbackUris.indexOf(trackUri);
            if (startIdx >= 0) {
              fallbackUris.slice(startIdx).forEach(pushUri);
            } else {
              fallbackUris.forEach(pushUri);
            }
          } else {
            const sourceList =
              catalogSnapshot.activePlaylistId && catalogSnapshot.playlistTracks.length > 0
                ? catalogSnapshot.playlistTracks
                : catalogSnapshot.queueTracks;
            const uris = sourceList
              .map((t) => t.spotifyUri || t.id)
              .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
            const startIdx = uris.indexOf(trackUri);
            if (startIdx >= 0) {
              uris.slice(startIdx).forEach(pushUri);
            } else {
              uris.forEach(pushUri);
            }
          }
          return result.slice(0, 50);
        };

        const orderedUris = buildOrderedUris();
        const candidateContext = contextUri || catalogSnapshot.activePlaylistUri || catalogSnapshot.contextUri;
        // Spotify solo soporta offset.uri dentro de contextos playlist o album (no artist/collection)
        const usableContext =
          candidateContext && /^spotify:(playlist|album):/.test(candidateContext)
            ? candidateContext
            : null;

        const sendPlay = (body: Record<string, unknown>) =>
          spotifyFetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });

        let res = await sendPlay(
          usableContext
            ? {
                context_uri: usableContext,
                offset: { uri: trackUri },
                fallback_uris: orderedUris,
              }
            : { uris: orderedUris }
        );

        // Fallback cliente adicional preservando TODA la lista desde la canción elegida
        if (!res.ok && usableContext) {
          res = await sendPlay({ uris: orderedUris });
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn('[Spotify Play URI] Rejected:', res.status, errData);
          if (res.status === 404) {
            usePlayerStore
              .getState()
              .setAudioError('Abre Spotify en algún dispositivo para reproducir esta canción.');
          }
          return false;
        }

        remotePlaying = true;
        setTimeout(() => {
          void pollCurrentTrack(true);
          void fetchSpotifyQueueShared(true);
        }, 380);
        // Segundo sondeo ligero por si el dispositivo remoto tardó en reportar la nueva pista
        setTimeout(() => {
          if (lastPolledUri !== trackUri) {
            void pollCurrentTrack(true);
          }
        }, 1250);
        return true;
      } catch (err) {
        console.error('[Spotify Play URI Error]', err);
        return false;
      }
    },
    [pollCurrentTrack]
  );

  const pause = useCallback(async () => {
    try {
      await spotifyFetch('/pause', { method: 'POST' });
      setTimeout(() => void pollCurrentTrack(true), 300);
    } catch (err) {
      console.error('[Spotify Pause Error]', err);
    }
  }, [pollCurrentTrack]);

  const togglePlayPause = useCallback(async () => {
    if (isPlaying) {
      await pause();
    } else {
      await play();
    }
  }, [isPlaying, pause, play]);

  const next = useCallback(async () => {
    try {
      await spotifyFetch('/next', { method: 'POST' });
      setTimeout(() => {
        void pollCurrentTrack(true);
        void fetchSpotifyQueueShared(true);
      }, 450);
    } catch (err) {
      console.error('[Spotify Next Error]', err);
    }
  }, [pollCurrentTrack]);

  const previous = useCallback(async () => {
    try {
      await spotifyFetch('/previous', { method: 'POST' });
      setTimeout(() => {
        void pollCurrentTrack(true);
        void fetchSpotifyQueueShared(true);
      }, 450);
    } catch (err) {
      console.error('[Spotify Previous Error]', err);
    }
  }, [pollCurrentTrack]);

  const seek = useCallback(
    async (positionMs: number) => {
      try {
        const clampedMs = Math.max(0, Math.round(positionMs));
        feedPlaybackClock(clampedMs / 1000, usePlayerStore.getState().isPlaying, true);
        await spotifyFetch('/seek', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ position_ms: clampedMs }),
        });
        setTimeout(() => void pollCurrentTrack(true), 250);
      } catch (err) {
        console.error('[Spotify Seek Error]', err);
      }
    },
    [pollCurrentTrack]
  );

  return {
    isSpotifyConnected,
    isLoading,
    error,
    spotifyQueue: catalog.queueTracks,
    spotifyQueueSource: catalog.queueSource,
    spotifyContextUri: catalog.contextUri,
    spotifyNeedsReauth: catalog.needsReauth,
    isSyncingSpotifyQueue: catalog.isSyncingQueue,
    spotifyPlaylists: catalog.playlists,
    activeSpotifyPlaylistId: catalog.activePlaylistId,
    activeSpotifyPlaylistName: catalog.activePlaylistName,
    activeSpotifyPlaylistUri: catalog.activePlaylistUri,
    spotifyPlaylistTracks: catalog.playlistTracks,
    isLoadingSpotifyPlaylists: catalog.isLoadingPlaylists,
    isLoadingSpotifyPlaylistTracks: catalog.isLoadingPlaylistTracks,
    selectSpotifyPlaylist,
    refreshSpotifyQueue: refreshSpotifyQueueStable,
    refreshSpotifyPlaylists: refreshSpotifyPlaylistsStable,
    connectSpotify,
    disconnectSpotify,
    play,
    playUri,
    pause,
    togglePlayPause,
    next,
    previous,
    playNext: next,
    playPrevious: previous,
    seek,
  };
};
