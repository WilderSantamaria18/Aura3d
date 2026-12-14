import { useEffect, useCallback, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { adGuardService } from '../services/adGuardService';
import { catalogCacheService } from '../services/catalogCacheService';
import { persistentContextCache } from '../services/persistentContextCache';
import { spotifyWebPlaybackService } from '../services/spotifyWebPlaybackService';
import { feedPlaybackClock, positionClock } from '../services/playbackClock';
import { resetLyricsForTrack } from '../services/lyrics/lyricsSyncBus';
import { audioEngine } from '../services/audioEngine';
import { getDesktopApi, isDesktopApp, resolveBackendBaseUrl } from '../services/desktopBridge';
import { hasNativeStreamBackend, isVercelDeployment } from '../utils/backendCapabilities';
import { youtubeAuthService } from '../services/youtubeAuthService';
import { playbackController } from '../services/playback/playbackController';
import { detectPlaybackEnv } from '../services/playback/types';
import type { Track } from '../types/audio';

const SERVER_URL: string = resolveBackendBaseUrl();

const REQUEST_TIMEOUT_MS = 6500;

export class BackendUnavailableError extends Error {
  constructor(message = `Servidor backend no disponible en ${SERVER_URL}`) {
    super(message);
    this.name = 'BackendUnavailableError';
  }
}

function isNetworkFailure(err: unknown): boolean {
  if (err instanceof BackendUnavailableError) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof TypeError) return true;
  if (err instanceof Error && /failed to fetch|networkerror|connection refused|load failed/i.test(err.message)) {
    return true;
  }
  return false;
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  description?: string;
  uri: string;
  coverUrl: string;
  total: number;
  hasMixTransitions?: boolean;
  snapshotId?: string | null;
}

export interface SpotifyAlbumSummary {
  id: string;
  name: string;
  artist: string;
  uri: string;
  coverUrl: string;
  total: number;
  releaseDate?: string;
}

export interface SpotifyArtistSummary {
  id: string;
  name: string;
  uri: string;
  imageUrl: string;
  genres: string[];
  followers: number;
}

export type SpotifyQueueSource = 'queue' | 'context' | 'recent' | null;

const SPOTIFY_AI_DJ_URI = 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq';
const MIX_MONOGRAPH_STORAGE_KEY = 'aura3d_spotify_mix_monograph';

interface SpotifyCatalogSnapshot {
  isPremium: boolean;
  profileName: string;
  queueTracks: Track[];
  queueSource: SpotifyQueueSource;
  contextUri: string | null;
  needsReauth: boolean;
  isSyncingQueue: boolean;
  playlists: SpotifyPlaylistSummary[];
  activePlaylistId: string | null;
  activePlaylistName: string | null;
  activePlaylistUri: string | null;
  activePlaylistHasMix: boolean;
  playlistTracks: Track[];
  isLoadingPlaylists: boolean;
  isLoadingPlaylistTracks: boolean;
  albums: SpotifyAlbumSummary[];
  activeAlbumId: string | null;
  activeAlbumName: string | null;
  activeAlbumUri: string | null;
  albumTracks: Track[];
  isLoadingAlbums: boolean;
  isLoadingAlbumTracks: boolean;
  recentTracks: Track[];
  isLoadingRecent: boolean;
  savedTrackIds: Record<string, boolean>;
  mixMonographEnabled: boolean;
}

let guestTokenPromise: Promise<string> | null = null;
let hasCheckedInitialStatus = false;
let isCheckingInitialStatus = false;

function readMixMonographPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return localStorage.getItem(MIX_MONOGRAPH_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

// Shared singleton catalog state so Cover Flow, Biblioteca & Visualizers stay 100% synced
let catalogSnapshot: SpotifyCatalogSnapshot = {
  isPremium: false,
  profileName: '',
  queueTracks: [],
  queueSource: null,
  contextUri: null,
  needsReauth: false,
  isSyncingQueue: false,
  playlists: [],
  activePlaylistId: null,
  activePlaylistName: null,
  activePlaylistUri: null,
  activePlaylistHasMix: false,
  playlistTracks: [],
  isLoadingPlaylists: false,
  isLoadingPlaylistTracks: false,
  albums: [],
  activeAlbumId: null,
  activeAlbumName: null,
  activeAlbumUri: null,
  albumTracks: [],
  isLoadingAlbums: false,
  isLoadingAlbumTracks: false,
  recentTracks: [],
  isLoadingRecent: false,
  savedTrackIds: {},
  mixMonographEnabled: readMixMonographPref(),
};
const catalogListeners = new Set<() => void>();
let lastQueueFetchAt = 0;
let lastPlaylistsFetchAt = 0;
let lastAlbumsFetchAt = 0;
let lastRecentFetchAt = 0;
let hasFetchedProfile = false;
let lastPolledUri = '';
let lastPolledContextUri = '';
let localSpotifyPlaybackActive = false;
/**
 * Cuando el usuario selecciona o cambia una canción desde Aura Studio (o activa DJ Fabi),
 * desacoplamos la cola local para que el polling remoto de Spotify JAMÁS la sobrescriba ni corrompa.
 * La cola inicial de Spotify se carga normalmente al conectar.
 */
let spotifyQueueDetached = false;
let spotifyPlayGen = 0;
let prefetchedSpotifyTrackKey = '';
const spotifyCoverCache = new Map<string, string>();

export function isSpotifyQueueDetached(): boolean {
  return spotifyQueueDetached;
}

export function resetSpotifyQueueDetachment(): void {
  spotifyQueueDetached = false;
}

export function cacheSpotifyCover(track?: Pick<Track, 'id' | 'spotifyUri' | 'coverUrl'> | null): void {
  if (!track?.coverUrl) return;
  const url = track.coverUrl.trim();
  if (!url) return;
  if (track.spotifyUri) spotifyCoverCache.set(track.spotifyUri, url);
  if (track.id) spotifyCoverCache.set(track.id, url);
}

export function resolveSpotifyCover(track?: Pick<Track, 'id' | 'spotifyUri' | 'coverUrl'> | null): string {
  if (!track) return '';
  if (track.coverUrl && track.coverUrl.trim()) {
    cacheSpotifyCover(track);
    return track.coverUrl.trim();
  }
  return (
    (track.spotifyUri ? spotifyCoverCache.get(track.spotifyUri) : undefined) ||
    (track.id ? spotifyCoverCache.get(track.id) : undefined) ||
    ''
  );
}

/** Limpia, normaliza y elimina duplicados/pistas fantasma de una cola de Spotify. */
export function dedupeSpotifyTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const item of tracks) {
    if (!item) continue;
    if (item.sourceType && item.sourceType !== 'spotify') continue;
    const key = item.spotifyUri || item.id;
    if (!key || seen.has(key)) continue;
    if (adGuardService.isAdTrack(item)) continue;
    seen.add(key);
    const coverUrl = resolveSpotifyCover(item);
    const clean: Track = {
      ...item,
      sourceType: 'spotify',
      coverUrl,
    };
    cacheSpotifyCover(clean);
    out.push(clean);
  }
  return out;
}

function isLocalSpotifyAudioMode(): boolean {
  const st = usePlayerStore.getState();
  return Boolean(
    localSpotifyPlaybackActive ||
      (st.activeMusicPlatform === 'spotify' &&
        st.currentTrack?.sourceType === 'spotify' &&
        (Boolean(st.currentTrack?.url) || Boolean(st.currentTrack?.youtubeId)))
  );
}

function findSpotifyTrackMeta(trackUri: string, explicitTrack?: Track | null): Track | null {
  if (explicitTrack && (explicitTrack.spotifyUri === trackUri || explicitTrack.id === trackUri)) {
    return explicitTrack;
  }
  const pools: Track[][] = [
    catalogSnapshot.playlistTracks,
    catalogSnapshot.albumTracks,
    catalogSnapshot.queueTracks,
    catalogSnapshot.recentTracks,
    usePlayerStore.getState().queue,
  ];
  for (const list of pools) {
    const found = list.find((t) => t.spotifyUri === trackUri || t.id === trackUri);
    if (found) return found;
  }
  return explicitTrack || null;
}

/**
 * Reproduce cualquier pista de Spotify directamente dentro de Aura3D Studio usando
 * el motor de audio nativo (InnerTube WebM/Opus → Web Audio API 3D/EQ/Visualizadores)
 * sin necesidad de abrir Spotify Web ni la app de Microsoft Store, manteniendo la cola
 * y metadatos de Spotify estrictamente aislados.
 */
/**
 * Exclusividad estricta de audio: corta inmediatamente cualquier otro motor sonando
 * ANTES de iniciar una pista nueva para que jamás se superpongan dos canciones.
 */
function silenceCompetingAudio(target: 'spotify-remote' | 'youtube-local') {
  const st = usePlayerStore.getState();
  if (target === 'spotify-remote') {
    localSpotifyPlaybackActive = false;
    st.stopAllExcept('spotify-sdk');
    return;
  }
  // target === 'youtube-local': detener por completo Spotify SDK, Spotify Connect y audio previo
  st.stopAllExcept('youtube-iframe');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aura:youtube-stop'));
  }
  void spotifyWebPlaybackService.pause();
  if (remotePlaying && st.isSpotifyConnected) {
    remotePlaying = false;
    void spotifyFetch('/pause', { method: 'POST' }).catch(() => undefined);
  }
}

async function playSpotifyTrackLocally(
  track: Track,
  contextTracks?: Track[],
  options?: { startAt?: number; existingGen?: number; fallbackReason?: string | null }
): Promise<boolean> {
  const st0 = usePlayerStore.getState();
  const myGen = options?.existingGen ?? st0.nextPlaybackGen();
  spotifyPlayGen = myGen;
  const startAt = Math.max(0, options?.startAt ?? 0);
  if (st0.activeMusicPlatform !== 'spotify') {
    st0.switchMusicPlatform('spotify');
    // switchMusicPlatform incrementó playbackGen: realinear nuestro token para esta carga intencional
    usePlayerStore.setState({ playbackGen: myGen });
  }
  const st = usePlayerStore.getState();
  // Cortar de inmediato cualquier canción previa (Spotify Connect/SDK, YouTube o local) antes del await
  silenceCompetingAudio('youtube-local');
  const reason =
    options?.fallbackReason ||
    spotifyWebPlaybackService.getFailureReason() ||
    (!catalogSnapshot.isPremium
      ? 'Cuenta Spotify Free (requiere Premium)'
      : 'Sin dispositivo Spotify Connect activo');
  console.warn(`[Spotify] Modo YouTube / Sin Spotify Connect activo para «${track.title}» (${reason}).`);
  st.setSpotifyConnectStatus({
    mode: 'youtube-fallback',
    deviceId: null,
    deviceName: null,
    fallbackReason: reason,
  });
  // Regla obligatoria: al elegir una canción desde Aura Studio, desacoplar de la cola remota de Spotify
  spotifyQueueDetached = true;
  // Reset inmediato de letras y PositionClock antes de cualquier await (último comando gana)
  resetLyricsForTrack(track.spotifyUri || track.id);
  positionClock.syncSeconds(startAt, false);
  st.setAudioError(null);
  st.setPlaybackStatus('loading', `Cargando en Modo YouTube (${reason}): ${track.title}…`);

  try {
    let videoId = track.youtubeId || '';
    let streamUrl = track.url || '';
    const resolvedCover = resolveSpotifyCover(track);

    if (!streamUrl && !videoId) {
      const resolved = await youtubeAuthService.resolveTrackToYouTube({
        title: track.title,
        artist: track.artist,
      });
      if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
      if (!resolved?.videoId) {
        st.setPlaybackStatus('error', `No se encontró audio directo para «${track.title}».`);
        return false;
      }
      videoId = resolved.videoId;
      streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(videoId)}`;
    } else if (!streamUrl && videoId) {
      streamUrl = `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(videoId)}`;
    }

    let usedIframeFallback = false;
    let realDuration = track.duration || 210;

    // Priorizar siempre `youtube-iframe` para equivalencias de YouTube (evita Format error 4
    // en `<audio src="/api/youtube/stream">`; el stream proxy solo actúa como rescate silencioso
    // en `GlobalYouTubePlayer` si un video devuelve NOT_EMBEDDABLE).
    const isDirectNonProxyAudio =
      Boolean(streamUrl) && !streamUrl.includes('/api/youtube/stream');

    if (videoId && !isDirectNonProxyAudio) {
      audioEngine.releaseSources();
      audioEngine.setIframeMode(true);
      usePlayerStore.getState().setAudioError(null);
      usedIframeFallback = true;
    } else if (isDirectNonProxyAudio) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura:youtube-stop'));
      }
      audioEngine.setIframeMode(false);
      await Promise.race([
        audioEngine.loadTrack(streamUrl, true, { silentError: Boolean(videoId) }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('stream_timeout')), 7500)
        ),
      ]);
      if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
      if (startAt > 0) audioEngine.seek(startAt);
      realDuration = audioEngine.getDuration() || track.duration || 210;
    } else {
      throw new Error('No hay fuente de audio disponible para esta pista.');
    }

    if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;

    const playableTrack: Track = {
      ...track,
      coverUrl:
        resolvedCover ||
        (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : track.coverUrl || ''),
      sourceType: 'spotify',
      isIframePlayback: usedIframeFallback,
      youtubeId: videoId || track.youtubeId,
      url: usedIframeFallback ? '' : streamUrl,
      duration: realDuration,
    };
    cacheSpotifyCover(playableTrack);

    const sourceQueue =
      contextTracks && contextTracks.length > 0
        ? contextTracks
        : st.queue.filter((t) => t.sourceType === 'spotify').length > 0
          ? st.queue.filter((t) => t.sourceType === 'spotify')
          : catalogSnapshot.activePlaylistId && catalogSnapshot.playlistTracks.length > 0
            ? catalogSnapshot.playlistTracks
            : catalogSnapshot.albumTracks.length > 0
              ? catalogSnapshot.albumTracks
              : catalogSnapshot.queueTracks.length > 0
                ? catalogSnapshot.queueTracks
                : [playableTrack];

    const dedupedBase = dedupeSpotifyTracks(sourceQueue);
    const normalizedQueue = dedupedBase.map((item) =>
      item.id === playableTrack.id ||
      (Boolean(playableTrack.spotifyUri) && item.spotifyUri === playableTrack.spotifyUri)
        ? playableTrack
        : item
    );
    let idx = normalizedQueue.findIndex(
      (item) =>
        item.id === playableTrack.id ||
        (Boolean(playableTrack.spotifyUri) && item.spotifyUri === playableTrack.spotifyUri)
    );
    if (idx < 0) {
      normalizedQueue.unshift(playableTrack);
      idx = 0;
    }

    localSpotifyPlaybackActive = true;
    remotePlaying = false;
    positionClock.syncSeconds(startAt, true);

    const latestStore = usePlayerStore.getState();
    latestStore.setPlatformSessionQueue('spotify', normalizedQueue, idx);
    emitCatalogUpdate({ queueTracks: normalizedQueue });
    playbackController.attachBackend(
      usedIframeFallback ? 'youtube-iframe' : 'youtube-stream',
      true
    );
    usePlayerStore.setState({
      currentTrack: playableTrack,
      duration: realDuration,
      currentTime: startAt,
      isPlaying: true,
      hasStarted: true,
      isSpotifyYouTubeFallback: true,
      playbackStatus: 'playing',
      playbackMessage: `Reproduciendo equivalencia YT: ${playableTrack.title}`,
    });

    if (usedIframeFallback && typeof window !== 'undefined' && videoId) {
      if (startAt > 0) {
        window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: startAt } }));
      }
      window.dispatchEvent(new CustomEvent('aura:youtube-play', { detail: { videoId } }));
    }

    // Prefetch silencioso de la siguiente pista en cola para saltos instantáneos
    const upcoming = normalizedQueue[idx + 1];
    if (upcoming && !upcoming.youtubeId && !upcoming.url) {
      const nextKey = upcoming.spotifyUri || upcoming.id;
      if (nextKey && nextKey !== prefetchedSpotifyTrackKey) {
        prefetchedSpotifyTrackKey = nextKey;
        void youtubeAuthService
          .resolveTrackToYouTube({ title: upcoming.title, artist: upcoming.artist })
          .then((resolvedNext) => {
            if (!resolvedNext?.videoId) return;
            const latestQ = usePlayerStore.getState().queue;
            const patched = latestQ.map((q) =>
              (q.spotifyUri || q.id) === nextKey && !q.youtubeId
                ? { ...q, youtubeId: resolvedNext.videoId }
                : q
            );
            usePlayerStore.setState({ queue: patched });
          })
          .catch(() => undefined);
      }
    }
    return true;
  } catch (err) {
    if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
    console.warn('[Spotify Direct Playback] Error cargando audio in-app:', err);
    usePlayerStore
      .getState()
      .setPlaybackStatus('error', `No se pudo reproducir «${track.title}» dentro de Auralis.`);
    return false;
  }
}

// Auto-avance continuo guiado únicamente por eventos `ended` del PlaybackController (sin eventos sueltos)
let spotifyEndedUnsub: (() => void) | null = null;
if (!spotifyEndedUnsub) {
  spotifyEndedUnsub = playbackController.onEnded(({ platform }) => {
    if (platform !== 'spotify' || !isLocalSpotifyAudioMode()) return;
    const st = usePlayerStore.getState();
    const nextTrack = st.nextTrack();
    if (nextTrack) {
      void playSpotifyTrackLocally(nextTrack, st.queue);
    }
  });
}

function emitCatalogUpdate(patch: Partial<SpotifyCatalogSnapshot>) {
  catalogSnapshot = { ...catalogSnapshot, ...patch };
  catalogListeners.forEach((fn) => fn());
}

function normalizeServerSpotifyTrack(raw: Record<string, unknown>): Track | null {
  const uri = typeof raw.spotifyUri === 'string' ? raw.spotifyUri : typeof raw.id === 'string' ? raw.id : '';
  if (!uri) return null;
  const rawCover = typeof raw.coverUrl === 'string' ? raw.coverUrl : '';
  const normalized: Track = {
    id: uri,
    spotifyUri: uri,
    title: typeof raw.title === 'string' ? raw.title : 'Sin título',
    artist: typeof raw.artist === 'string' ? raw.artist : 'Spotify',
    album: typeof raw.album === 'string' ? raw.album : '',
    duration: typeof raw.duration === 'number' ? raw.duration : 0,
    coverUrl: rawCover || resolveSpotifyCover({ id: uri, spotifyUri: uri, coverUrl: rawCover }),
    sourceType: 'spotify',
    explicit: Boolean(raw.explicit),
    releaseDate: typeof raw.releaseDate === 'string' ? raw.releaseDate : undefined,
    addedAt: Date.now(),
  };
  if (adGuardService.isAdTrack(normalized)) return null;
  cacheSpotifyCover(normalized);
  return normalized;
}

/**
 * Helper to get or acquire an authenticated JWT token from the server
 */
async function getAuthToken(forceRefresh = false, bypassBackoff = false): Promise<string> {
  if (forceRefresh) {
    localStorage.removeItem('auralis_jwt_token');
    guestTokenPromise = null;
  }
  const token =
    localStorage.getItem('auralis_jwt_token') ||
    localStorage.getItem('auralis_admin_jwt_token');

  if (token && !forceRefresh) return token;
  if (!bypassBackoff && Date.now() < backendDownUntil) return '';
  if (guestTokenPromise) return guestTokenPromise;

  guestTokenPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${SERVER_URL}/api/auth/session`, {
        method: 'POST',
        signal: controller.signal,
      });
      markBackendHealthy();
      if (res.ok) {
        const data = await res.json();
        if (data.token) {
          localStorage.setItem('auralis_jwt_token', data.token);
          return data.token;
        }
      }
    } catch {
      markBackendUnavailable();
      if (consecutiveNetworkFailures <= 1) {
        console.warn(
          `[useSpotifyPlayer] Servidor backend no disponible en ${SERVER_URL}. Inícialo con "npm run server".`
        );
      }
    } finally {
      clearTimeout(timer);
      guestTokenPromise = null;
    }
    return '';
  })();

  return guestTokenPromise;
}

/**
 * Petición autenticada a los endpoints de Spotify del backend con circuit breaker y timeout.
 */
async function spotifyFetch(
  endpoint: string,
  options: RequestInit = {},
  { bypassBackoff = false }: { bypassBackoff?: boolean } = {}
): Promise<Response> {
  if (!bypassBackoff && Date.now() < backendDownUntil) {
    throw new BackendUnavailableError();
  }

  let token = await getAuthToken(false, bypassBackoff);
  // Si getAuthToken falló por red caída justo ahora, abortar sin duplicar ERR_CONNECTION_REFUSED
  if (!token && !bypassBackoff && Date.now() < backendDownUntil) {
    throw new BackendUnavailableError();
  }

  const doFetch = async (authToken: string): Promise<Response> => {
    const headers = new Headers(options.headers || {});
    if (authToken) {
      headers.set('Authorization', `Bearer ${authToken}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(`${SERVER_URL}/api/spotify${endpoint}`, {
        ...options,
        headers,
        signal: options.signal ?? controller.signal,
      });
      markBackendHealthy();
      return res;
    } catch (err) {
      if (isNetworkFailure(err)) {
        markBackendUnavailable();
        throw new BackendUnavailableError();
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await doFetch(token);

  if (res.status === 401 && endpoint !== '/disconnect') {
    token = await getAuthToken(true, bypassBackoff);
    if (token) {
      res = await doFetch(token);
    }
  }

  return res;
}

function pauseLocalAndYouTubeForSpotify() {
  const st = usePlayerStore.getState();
  if (st.activeMusicPlatform !== 'spotify') {
    st.switchMusicPlatform('spotify');
  }
  silenceCompetingAudio('spotify-remote');
}

let remotePlaying = false;
let sourceSwitchWatcherInstalled = false;

function installSourceSwitchWatcher() {
  if (sourceSwitchWatcherInstalled) return;
  sourceSwitchWatcherInstalled = true;

  // Responder de inmediato a `playerStore.stopAllExcept(...)` para cortar cualquier audio Spotify activo
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('aura:spotify-stop', () => {
      localSpotifyPlaybackActive = false;
      void spotifyWebPlaybackService.pause();
      if (remotePlaying && usePlayerStore.getState().isSpotifyConnected) {
        remotePlaying = false;
        spotifyFetch('/pause', { method: 'POST' }).catch(() => {});
      }
    });
  }

  usePlayerStore.subscribe((state, prev) => {
    const switchedAwayFromSpotify =
      prev.activeMusicPlatform === 'spotify' && state.activeMusicPlatform !== 'spotify';
    const track = state.currentTrack;
    const switchedToNonSpotifyTrack =
      track !== prev.currentTrack && Boolean(track && track.sourceType !== 'spotify');

    if (!switchedAwayFromSpotify && !switchedToNonSpotifyTrack) return;
    if (localSpotifyPlaybackActive) {
      localSpotifyPlaybackActive = false;
      if (switchedAwayFromSpotify) {
        try {
          audioEngine.releaseSources();
        } catch {
          /* ignorar */
        }
      }
    }
    void spotifyWebPlaybackService.pause();
    if (!state.isSpotifyConnected) return;
    if (!remotePlaying && !switchedAwayFromSpotify) return;

    remotePlaying = false;
    spotifyFetch('/pause', { method: 'POST' }).catch(() => {});
  });
}

/**
 * Sincroniza los temas de Spotify dentro de la sesión aislada de Spotify.
 * Nunca sobrescribe ni mezcla pistas dentro de la cola de YouTube.
 */
function syncSpotifyTracksIntoStoreQueue(tracks: Track[]) {
  if (!tracks.length) return;
  const pureSpotifyTracks = tracks.filter((t) => t.sourceType === 'spotify');
  if (!pureSpotifyTracks.length) return;

  const st = usePlayerStore.getState();
  const activeSpotifyTrack =
    st.activeMusicPlatform === 'spotify'
      ? st.currentTrack?.sourceType === 'spotify'
        ? st.currentTrack
        : null
      : st.spotifySession.currentTrack;

  if (activeSpotifyTrack) {
    const activeId = activeSpotifyTrack.id;
    const activeUri = activeSpotifyTrack.spotifyUri;
    const existingIndex = pureSpotifyTracks.findIndex(
      (t) => t.id === activeId || (Boolean(activeUri) && t.spotifyUri === activeUri)
    );
    if (existingIndex >= 0) {
      st.setPlatformSessionQueue('spotify', pureSpotifyTracks, existingIndex);
    } else {
      st.setPlatformSessionQueue('spotify', [activeSpotifyTrack, ...pureSpotifyTracks], 0);
    }
    return;
  }

  st.setPlatformSessionQueue('spotify', pureSpotifyTracks, 0);
}

let isPollingInFlight = false;
let isQueueFetchInFlight = false;
let isPlaylistsFetchInFlight = false;
let sharedPollTimer: ReturnType<typeof setInterval> | null = null;
let lastPollTimestamp = 0;
let lastSeekAtMs = 0;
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

export function isBackendInBackoff(now = Date.now()): boolean {
  return now < backendDownUntil;
}

export function resetSpotifyBackendStateForTests(): void {
  consecutiveNetworkFailures = 0;
  backendDownUntil = 0;
  guestTokenPromise = null;
  hasCheckedInitialStatus = false;
  isCheckingInitialStatus = false;
  isPollingInFlight = false;
}

export { spotifyFetch };

async function fetchSpotifyQueueShared(force = false, allowWhenDetached = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isQueueFetchInFlight) return;
  // Si el usuario ya eligió o modificó la cola desde Aura Studio, NO sobrescribir con la cola remota de Spotify
  if (spotifyQueueDetached && !allowWhenDetached) return;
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
    const normalized = dedupeSpotifyTracks(
      rawList
        .map(normalizeServerSpotifyTrack)
        .filter((t): t is Track => Boolean(t))
    );
    const source: SpotifyQueueSource =
      data?.source === 'queue' || data?.source === 'context' || data?.source === 'recent'
        ? data.source
        : null;
    const contextUri = typeof data?.contextUri === 'string' && data.contextUri
      ? data.contextUri
      : catalogSnapshot.contextUri;

    // Si durante la petición el usuario eligió otra canción desde Aura Studio, abortar escritura remota
    if (spotifyQueueDetached && !allowWhenDetached) {
      emitCatalogUpdate({ isSyncingQueue: false });
      return;
    }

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
    if (nextQueueTracks.length > 0) {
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

let isAlbumsFetchInFlight = false;
let isRecentFetchInFlight = false;

async function fetchSpotifyProfileShared() {
  if (!usePlayerStore.getState().isSpotifyConnected || hasFetchedProfile) return;
  if (Date.now() < backendDownUntil) return;
  hasFetchedProfile = true;
  try {
    const res = await spotifyFetch('/profile');
    if (!res.ok) return;
    const data = await res.json();
    emitCatalogUpdate({
      isPremium: Boolean(data?.isPremium),
      profileName: typeof data?.displayName === 'string' ? data.displayName : '',
    });
  } catch {
    hasFetchedProfile = false;
  }
}

async function fetchSpotifyAlbumsShared(force = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isAlbumsFetchInFlight) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  if (!force && now - lastAlbumsFetchAt < 45000 && catalogSnapshot.albums.length > 0) return;
  isAlbumsFetchInFlight = true;
  lastAlbumsFetchAt = now;
  emitCatalogUpdate({ isLoadingAlbums: true });
  try {
    const res = await spotifyFetch('/albums');
    if (!res.ok) {
      emitCatalogUpdate({ isLoadingAlbums: false });
      return;
    }
    const data = await res.json();
    const albums: SpotifyAlbumSummary[] = Array.isArray(data?.albums) ? data.albums : [];
    emitCatalogUpdate({
      albums,
      isLoadingAlbums: false,
      needsReauth: catalogSnapshot.needsReauth || Boolean(data?.requiresReauth),
    });
  } catch {
    emitCatalogUpdate({ isLoadingAlbums: false });
  } finally {
    isAlbumsFetchInFlight = false;
  }
}

async function fetchSpotifyRecentShared(force = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isRecentFetchInFlight) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  if (!force && now - lastRecentFetchAt < 25000 && catalogSnapshot.recentTracks.length > 0) return;
  isRecentFetchInFlight = true;
  lastRecentFetchAt = now;
  emitCatalogUpdate({ isLoadingRecent: true });
  try {
    const res = await spotifyFetch('/recent');
    if (!res.ok) {
      emitCatalogUpdate({ isLoadingRecent: false });
      return;
    }
    const data = await res.json();
    const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
    const tracks = rawList
      .map(normalizeServerSpotifyTrack)
      .filter((t): t is Track => Boolean(t));
    emitCatalogUpdate({ recentTracks: tracks, isLoadingRecent: false });
  } catch {
    emitCatalogUpdate({ isLoadingRecent: false });
  } finally {
    isRecentFetchInFlight = false;
  }
}

// Referencias estables a nivel de módulo (nunca cambian entre renders y no disparan loops en useEffect)
const refreshSpotifyQueueStable = () => {
  spotifyQueueDetached = false;
  return fetchSpotifyQueueShared(true, true);
};
const refreshSpotifyPlaylistsStable = () => fetchSpotifyPlaylistsShared(true);
const refreshSpotifyAlbumsStable = () => fetchSpotifyAlbumsShared(true);
const refreshSpotifyRecentStable = () => fetchSpotifyRecentShared(true);

/**
 * useSpotifyPlayer
 * Hook principal para Spotify Connect + Cola en vivo + Playlists reales.
 */
export const useSpotifyPlayer = () => {
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const setSpotifyConnected = usePlayerStore((s) => s.setSpotifyConnected);
  const updateFromSpotify = usePlayerStore((s) => s.updateFromSpotify);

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
    markBackendHealthy();
    try {
      const desktop = getDesktopApi();
      const res = await spotifyFetch(
        '/auth',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ desktop: Boolean(desktop) }),
        },
        { bypassBackoff: true }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        const rawMsg = errData.error || '';
        if (rawMsg.includes('SPOTIFY_CLIENT_ID')) {
          const msg =
            'No se pudo obtener la configuración OAuth de Spotify. Comprueba tu conexión a internet o define SPOTIFY_CLIENT_ID en .env.';
          setError(msg);
          usePlayerStore.getState().setAudioError(msg);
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
        if (desktop?.auth?.openExternal) {
          await desktop.auth.openExternal(authUrl);
          setIsLoading(false);
        } else {
          window.location.href = authUrl;
        }
      } else {
        const msg = 'El servidor no devolvió una URL de autenticación válida para Spotify.';
        setError(msg);
        usePlayerStore.getState().setAudioError(msg);
        setIsLoading(false);
      }
    } catch (err: unknown) {
      let msg = err instanceof Error ? err.message : 'Error al conectar con Spotify';
      if (msg === 'Failed to fetch') {
        msg = `El servidor backend no está encendido en ${SERVER_URL}. Inícialo con: npm run server`;
      }
      console.error('[Spotify Connect]', err);
      setError(msg);
      usePlayerStore.getState().setAudioError(`Spotify: ${msg}`);
      setIsLoading(false);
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
      catalogCacheService.clear();
      spotifyWebPlaybackService.disconnect();
      spotifyQueueDetached = false;
      localSpotifyPlaybackActive = false;
      lastPolledUri = '';
      lastPolledContextUri = '';
      setIsLoading(false);
    }
  }, [setSpotifyConnected]);

  const pollCurrentTrack = useCallback(async (force = false) => {
    const storeState = usePlayerStore.getState();
    if (!storeState.isSpotifyConnected || isPollingInFlight) return;
    // Si Aura3D está reproduciendo la pista de Spotify de forma autónoma in-app, jamás pisar con estado remoto externo
    if (isLocalSpotifyAudioMode()) return;
    // Aislamiento estricto: cuando el usuario está en YouTube no sondeamos Spotify en segundo plano
    // para evitar que sobrescriba el estado ni consuma red innecesaria.
    if (storeState.activeMusicPlatform !== 'spotify' && !force) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    // Nunca saltar el circuit breaker cuando el backend está caído; `force` solo omite el throttle.
    if (now < backendDownUntil) return;
    const minIntervalMs = 800;
    if (!force && now - lastPollTimestamp < minIntervalMs) return;
    lastPollTimestamp = now;
    isPollingInFlight = true;
    const reqStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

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

        const incomingDevice = data.device as
          | { id?: string | null; name?: string; type?: string; isActive?: boolean }
          | null
          | undefined;
        const incomingDeviceId = incomingDevice?.id || null;
        const incomingDeviceName = incomingDevice?.name || null;
        const sdkDeviceId = spotifyWebPlaybackService.getDeviceId();
        const nextRemotePlaying = !!(data.isPlaying ?? data.is_playing);
        const isOtherDeviceActive = Boolean(incomingDeviceId && incomingDeviceId !== sdkDeviceId);

        // Si estamos en Modo YouTube (fallback local) y ningún otro dispositivo de Spotify
        // está reproduciendo activamente, NO pisar el audio/barra local con una pista pausada vieja.
        if (localSpotifyPlaybackActive && !nextRemotePlaying) {
          return;
        }

        // Handoff Spotify Connect (ej. el usuario empezó a reproducir desde su teléfono):
        // pausar al instante cualquier motor local/fallback y pasar a modo control remoto sincronizado.
        if (isOtherDeviceActive && nextRemotePlaying) {
          if (localSpotifyPlaybackActive) {
            localSpotifyPlaybackActive = false;
            usePlayerStore.getState().stopAllExcept('spotify-sdk');
          }
          usePlayerStore.getState().setSpotifyConnectStatus({
            mode: 'remote',
            deviceId: incomingDeviceId,
            deviceName: incomingDeviceName || 'Dispositivo Spotify',
            fallbackReason: null,
          });
          if (usePlayerStore.getState().isSpotifyYouTubeFallback) {
            usePlayerStore.setState({ isSpotifyYouTubeFallback: false });
          }
        } else if (incomingDeviceId && incomingDeviceId === sdkDeviceId) {
          usePlayerStore.getState().setSpotifyConnectStatus({
            mode: 'sdk',
            deviceId: sdkDeviceId,
            deviceName: spotifyWebPlaybackService.getDeviceName(),
            fallbackReason: null,
          });
        }

        const incomingContextUri = typeof data.context?.uri === 'string' ? data.context.uri : '';
        const uriChanged = lastPolledUri !== data.spotifyUri;
        const contextChanged = Boolean(incomingContextUri && incomingContextUri !== lastPolledContextUri);
        if (uriChanged) {
          resetLyricsForTrack(data.spotifyUri);
        }
        lastPolledUri = data.spotifyUri;
        if (incomingContextUri) {
          lastPolledContextUri = incomingContextUri;
          if (catalogSnapshot.contextUri !== incomingContextUri) {
            emitCatalogUpdate({ contextUri: incomingContextUri });
          }
        }
        remotePlaying = nextRemotePlaying;

        // Compensar la mitad del RTT HTTP (acotada a 400 ms) para alinear el progressMs al instante
        // de llegada; la latencia de salida de Spotify Connect (~1.4 s) se descuenta en getLyricTime().
        const reqEndMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        // Si el usuario hizo seek (p. ej. clic en una línea de letra) mientras esta petición viajaba,
        // descartar la muestra obsoleta para no hacer saltar la letra hacia atrás.
        if (!force && lastSeekAtMs > 0 && reqStartMs < lastSeekAtMs) {
          return;
        }
        const rttHalfMs = remotePlaying ? Math.min(400, Math.max(0, (reqEndMs - reqStartMs) * 0.5)) : 0;
        const reportedProgressMs = Math.max(
          0,
          Number(data.progressMs ?? data.progress_ms ?? 0) + Math.round(rttHalfMs)
        );

        const stBeforeUpdate = usePlayerStore.getState();
        const isSpotifyPlatformActive = stBeforeUpdate.activeMusicPlatform === 'spotify';
        const otherSourceActive =
          !isSpotifyPlatformActive ||
          (!!stBeforeUpdate.currentTrack &&
            stBeforeUpdate.currentTrack.sourceType !== 'spotify' &&
            (stBeforeUpdate.isPlaying || stBeforeUpdate.isMicActive));
        // Si el Web Playback SDK nativo está activo, `player_state_changed` + sondeo 250ms
        // ya anclan el PositionClock con precisión local: no pisarlo con HTTP polling lento.
        const sdkOwnsClock =
          spotifyWebPlaybackService.isReady() &&
          stBeforeUpdate.activePlaybackBackend === 'spotify-sdk' &&
          !stBeforeUpdate.isSpotifyYouTubeFallback;
        if (!otherSourceActive && !sdkOwnsClock) {
          feedPlaybackClock(reportedProgressMs / 1000, remotePlaying, true);
        }

        const cachedCover = resolveSpotifyCover({
          id: data.spotifyUri,
          spotifyUri: data.spotifyUri,
          coverUrl: data.coverUrl || '',
        });
        updateFromSpotify({
          title: data.title,
          artist: data.artist || data.artists,
          album: typeof data.album === 'string' ? data.album : data.album?.name || '',
          duration: data.duration,
          coverUrl: cachedCover,
          spotifyUri: data.spotifyUri,
          currentTime: reportedProgressMs / 1000,
          isPlaying: !!(data.isPlaying ?? data.is_playing),
          progressMs: reportedProgressMs,
          tempo: data.tempo || data.bpm,
          bpm: data.bpm || data.tempo,
          energy: data.energy,
          danceability: data.danceability,
        });

        // Solo sincroniza la cola inicial de Spotify si aún no fue desacoplada por una selección local
        if (!spotifyQueueDetached) {
          if (uriChanged || contextChanged || force) {
            void fetchSpotifyQueueShared(true);
          } else {
            void fetchSpotifyQueueShared(false);
          }
        }
      }
    } catch (err) {
      if (!(err instanceof BackendUnavailableError)) {
        console.debug('[Spotify Polling]', err);
      }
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
      usePlayerStore.getState().switchMusicPlatform('spotify');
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
    const handleOnline = () => {
      markBackendHealthy();
      if (usePlayerStore.getState().isSpotifyConnected) {
        void pollCurrentTrack(true);
      }
    };
    const handleOAuthCompleted = (ev: Event) => {
      const detail = (ev as CustomEvent<{ provider?: string }>).detail;
      if (detail?.provider !== 'spotify') return;
      markBackendHealthy();
      setError(null);
      setIsLoading(false);
      setSpotifyConnected(true);
      usePlayerStore.getState().switchMusicPlatform('spotify');
      usePlayerStore.getState().setHasStarted(true);
      void fetchSpotifyProfileShared();
      void fetchSpotifyPlaylistsShared(true);
      void fetchSpotifyQueueShared(true);
      void pollCurrentTrack(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('aura:oauth-completed', handleOAuthCompleted);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('aura:oauth-completed', handleOAuthCompleted);
    };
  }, [setSpotifyConnected, pollCurrentTrack]);

  useEffect(() => {
    if (!isSpotifyConnected) {
      if (sharedPollTimer) {
        clearInterval(sharedPollTimer);
        sharedPollTimer = null;
      }
      return;
    }

    if (!sharedPollTimer) {
      void fetchSpotifyProfileShared();
      void fetchSpotifyQueueShared(true);
      void fetchSpotifyPlaylistsShared(true);
      void fetchSpotifyAlbumsShared(false);
      void fetchSpotifyRecentShared(false);
      void pollCurrentTrack();
      sharedPollTimer = setInterval(pollCurrentTrack, 1000);
    } else {
      void fetchSpotifyProfileShared();
      void fetchSpotifyQueueShared(false);
      void fetchSpotifyPlaylistsShared(false);
    }
  }, [isSpotifyConnected, pollCurrentTrack]);

  const activeMusicPlatform = usePlayerStore((s) => s.activeMusicPlatform);

  useEffect(() => {
    if (!isSpotifyConnected || activeMusicPlatform !== 'spotify') return;
    void pollCurrentTrack(true);
    void fetchSpotifyQueueShared(false);
  }, [isSpotifyConnected, activeMusicPlatform, pollCurrentTrack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      markBackendHealthy();
      const st = usePlayerStore.getState();
      if (st.isSpotifyConnected && st.activeMusicPlatform === 'spotify') {
        void pollCurrentTrack(true);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [pollCurrentTrack]);

  const selectSpotifyPlaylist = useCallback(async (playlistId: string | null) => {
    if (!playlistId) {
      emitCatalogUpdate({
        activePlaylistId: null,
        activePlaylistName: null,
        activePlaylistUri: null,
        activePlaylistHasMix: false,
        playlistTracks: [],
        isLoadingPlaylistTracks: false,
      });
      if (catalogSnapshot.queueTracks.length > 0) {
        syncSpotifyTracksIntoStoreQueue(catalogSnapshot.queueTracks);
      }
      return;
    }

    const meta = catalogSnapshot.playlists.find((p) => p.id === playlistId);
    const playlistUri = meta?.uri || `spotify:playlist:${playlistId}`;
    const cacheKey = `spotify:playlist:${playlistId}`;
    const cached =
      catalogCacheService.get<Track[]>(cacheKey) ||
      (await persistentContextCache.read(playlistUri, meta?.snapshotId))?.tracks ||
      null;
    if (cached && cached.length > 0) {
      catalogCacheService.set(cacheKey, cached, 3 * 60 * 1000);
      emitCatalogUpdate({
        activeAlbumId: null,
        activeAlbumName: null,
        activeAlbumUri: null,
        activePlaylistId: playlistId,
        activePlaylistName: meta?.name || '',
        activePlaylistUri: playlistUri,
        activePlaylistHasMix: Boolean(meta?.hasMixTransitions),
        playlistTracks: cached,
        isLoadingPlaylistTracks: false,
      });
      return;
    }

    emitCatalogUpdate({
      activeAlbumId: null,
      activeAlbumName: null,
      activeAlbumUri: null,
      activePlaylistId: playlistId,
      activePlaylistName: meta?.name || '',
      activePlaylistUri: meta?.uri || `spotify:playlist:${playlistId}`,
      activePlaylistHasMix: Boolean(meta?.hasMixTransitions),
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
      if (tracks.length > 0) {
        catalogCacheService.set(cacheKey, tracks, 3 * 60 * 1000);
        void persistentContextCache.write(
          playlistUri,
          tracks,
          (typeof data?.snapshotId === 'string' ? data.snapshotId : meta?.snapshotId) ?? null
        );
      }
      const updatedPlaylists =
        tracks.length > 0 && meta && meta.total === 0
          ? catalogSnapshot.playlists.map((p) => (p.id === playlistId ? { ...p, total: tracks.length } : p))
          : catalogSnapshot.playlists;
      emitCatalogUpdate({
        playlists: updatedPlaylists,
        activePlaylistId: playlistId,
        activePlaylistName: meta?.name || '',
        activePlaylistUri: meta?.uri || `spotify:playlist:${playlistId}`,
        activePlaylistHasMix: Boolean(meta?.hasMixTransitions),
        playlistTracks: tracks,
        needsReauth: catalogSnapshot.needsReauth || Boolean(data?.requiresReauth),
        isLoadingPlaylistTracks: false,
      });
    } catch (err) {
      console.warn('[Spotify Playlist Tracks]', err);
      emitCatalogUpdate({ isLoadingPlaylistTracks: false });
    }
  }, []);

  // ── Transport Control Actions ──────────────────────────────────────────────

  const reportTransportError = useCallback((context: string, err: unknown) => {
    if (err instanceof BackendUnavailableError || isNetworkFailure(err)) {
      const msg = `Servidor backend desconectado (${SERVER_URL}). Inicia el servidor o usa YouTube/local.`;
      setError(msg);
      usePlayerStore.getState().setAudioError(msg);
      return;
    }
    console.error(`[Spotify ${context} Error]`, err);
  }, []);

  const fetchSdkAccessToken = useCallback(async (): Promise<string | null> => {
    try {
      const res = await spotifyFetch('/sdk-token');
      if (!res.ok) return null;
      const data = await res.json();
      return typeof data?.accessToken === 'string' ? data.accessToken : null;
    } catch {
      return null;
    }
  }, []);

  const transferSdkDevice = useCallback(async (targetDeviceId: string, playOnTransfer = false) => {
    try {
      const res = await spotifyFetch(
        '/transfer',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_id: targetDeviceId, play: playOnTransfer }),
        },
        { bypassBackoff: true }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.success) {
          usePlayerStore.getState().setSpotifyConnectStatus({
            mode: 'sdk',
            deviceId: targetDeviceId,
            deviceName: spotifyWebPlaybackService.getDeviceName(),
            fallbackReason: null,
          });
        } else if (data?.restricted) {
          const reason = data.premiumRequired
            ? 'Cuenta Spotify Free (requiere Premium)'
            : String(data.reason || 'Transferencia restringida por Spotify');
          console.warn('[Spotify Transfer] Restringido:', reason);
          usePlayerStore.getState().setSpotifyConnectStatus({ fallbackReason: reason });
        }
      }
    } catch (err) {
      console.warn('[Spotify Transfer] Error transfiriendo a Aura Studio:', err);
    }
  }, []);

  /** Permite al usuario transferir explícitamente la reproducción del teléfono de vuelta a Aura Studio. */
  const transferToAuraStudio = useCallback(async (): Promise<boolean> => {
    spotifyWebPlaybackService.activateAudioElement();
    const id =
      spotifyWebPlaybackService.getDeviceId() ||
      (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken));
    if (!id) return false;
    usePlayerStore.getState().stopAllExcept('spotify-sdk');
    await transferSdkDevice(id, true);
    setTimeout(() => void pollCurrentTrack(true), 320);
    return true;
  }, [fetchSdkAccessToken, transferSdkDevice, pollCurrentTrack]);

  // Registrar "Aura Studio" como dispositivo Spotify Connect nativo (Web Playback SDK)
  // y transferir con `play: false` tras `ready` (PUT /v1/me/player)
  useEffect(() => {
    if (!isSpotifyConnected) return;
    void spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
      onReadyTransfer: (id, shouldPlay) => transferSdkDevice(id, shouldPlay),
    });
  }, [isSpotifyConnected, fetchSdkAccessToken, transferSdkDevice]);

  const play = useCallback(async () => {
    const st = usePlayerStore.getState();
    // Si estamos en modo control remoto sincronizado (reproduciendo en el teléfono) y el usuario pulsa Play,
    // reanudar en Spotify Connect sin duplicar audio local.
    if (st.spotifyConnectMode === 'remote' && !isLocalSpotifyAudioMode()) {
      try {
        const res = await spotifyFetch('/play', { method: 'POST' }, { bypassBackoff: true });
        if (res.ok) {
          remotePlaying = true;
          usePlayerStore.getState().stopAllExcept('spotify-sdk');
          setTimeout(() => void pollCurrentTrack(true), 300);
          return;
        }
      } catch (err) {
        reportTransportError('Play', err);
        return;
      }
    }
    if (isLocalSpotifyAudioMode()) {
      const cur = st.currentTrack;
      const isYtIframe = Boolean(
        cur && (cur.isIframePlayback === true || (cur.youtubeId && cur.isIframePlayback !== false && !cur.url))
      );
      void spotifyWebPlaybackService.pause();
      if (isYtIframe && cur?.youtubeId) {
        positionClock.syncSeconds(positionClock.nowSeconds(), true);
        usePlayerStore.setState({ isPlaying: true, hasStarted: true });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('aura:youtube-play', { detail: { videoId: cur.youtubeId } })
          );
        }
        return;
      }
      if (cur?.url) {
        await audioEngine.play().catch(() => undefined);
        positionClock.syncSeconds(positionClock.nowSeconds(), true);
        usePlayerStore.setState({ isPlaying: true, hasStarted: true });
        return;
      }
      if (cur) {
        await playSpotifyTrackLocally(cur);
        return;
      }
    }
    try {
      spotifyWebPlaybackService.activateAudioElement();
      const deviceId =
        spotifyWebPlaybackService.getDeviceId() ||
        (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
          onReadyTransfer: (id) => transferSdkDevice(id, false),
        }));
      if (!deviceId) {
        const cur = usePlayerStore.getState().currentTrack;
        if (cur) {
          await playSpotifyTrackLocally(cur, undefined, {
            fallbackReason: spotifyWebPlaybackService.getFailureReason(),
          });
        }
        return;
      }
      const res = await spotifyFetch(
        '/play',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device_id: deviceId }),
        },
        { bypassBackoff: true }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.restricted) {
          const reason = data.premiumRequired
            ? 'Cuenta Spotify Free (requiere Premium)'
            : 'Permiso streaming restringido';
          const cur = usePlayerStore.getState().currentTrack;
          if (cur) {
            await playSpotifyTrackLocally(cur, undefined, { fallbackReason: reason });
            return;
          }
          usePlayerStore
            .getState()
            .setAudioError(
              data.premiumRequired
                ? 'Spotify requiere Premium para reproducción nativa; usando Modo YouTube.'
                : 'Reconecta Spotify para habilitar reproducción directa en Aura Studio.'
            );
          return;
        }
        localSpotifyPlaybackActive = false;
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        usePlayerStore.getState().setSpotifyConnectStatus({
          mode: 'sdk',
          deviceId,
          deviceName: spotifyWebPlaybackService.getDeviceName(),
          fallbackReason: null,
        });
        setTimeout(() => void pollCurrentTrack(true), 300);
        return;
      }
      // Sin dispositivo externo abierto (404/403): reproducir en Modo YouTube con aviso claro
      const cur = usePlayerStore.getState().currentTrack;
      if (cur && (res.status === 404 || res.status === 403)) {
        await playSpotifyTrackLocally(cur, undefined, {
          fallbackReason: `Spotify API devolvió ${res.status}`,
        });
      }
    } catch (err) {
      const cur = usePlayerStore.getState().currentTrack;
      if (cur) {
        await playSpotifyTrackLocally(cur, undefined, {
          fallbackReason: 'Sin conexión a Spotify Connect',
        });
        return;
      }
      reportTransportError('Play', err);
    }
  }, [pollCurrentTrack, reportTransportError, fetchSdkAccessToken, transferSdkDevice]);

  const playUri = useCallback(
    async (
      trackUri: string,
      contextUri?: string | null,
      fallbackUris?: string[],
      localMeta?: { track?: Track; queueTracks?: Track[] }
    ): Promise<boolean> => {
      const myGen = usePlayerStore.getState().nextPlaybackGen();
      spotifyPlayGen = myGen;
      const targetMeta = findSpotifyTrackMeta(trackUri, localMeta?.track);
      // Desacoplar la cola en cuanto el usuario elige una pista desde Aura Studio
      spotifyQueueDetached = true;
      // Reset inmediato de letras y PositionClock antes de cualquier await ("el último comando gana")
      resetLyricsForTrack(trackUri);
      positionClock.syncSeconds(0, false);

      // Si Spotify no está conectado externamente, reproducir en Modo YouTube con exclusividad estricta
      if (!usePlayerStore.getState().isSpotifyConnected && targetMeta) {
        return playSpotifyTrackLocally(targetMeta, localMeta?.queueTracks, {
          existingGen: myGen,
          fallbackReason: 'Spotify no conectado',
        });
      }

      // Cortar audio local/YouTube anterior inmediatamente para impedir superposición durante el await
      silenceCompetingAudio('spotify-remote');

      try {
        // Asegurar que el estado Premium del perfil esté cargado antes de decidir SDK / Connect vs fallback
        if (!hasFetchedProfile) {
          await fetchSpotifyProfileShared();
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        }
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

        const env = await detectPlaybackEnv({ isSpotifyPremium: catalogSnapshot.isPremium });
        if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        let activeDeviceId: string | null = null;
        if (env.hasWidevineDrm && env.isSpotifyPremium && !env.isMobile) {
          spotifyWebPlaybackService.activateAudioElement();
          activeDeviceId =
            spotifyWebPlaybackService.getDeviceId() ||
            (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
              onReadyTransfer: (id) => transferSdkDevice(id, false),
            }));
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        } else if (!env.hasWidevineDrm) {
          const drmReason = env.isElectron
            ? 'Electron sin Widevine CDM'
            : 'Navegador sin Widevine DRM';
          usePlayerStore.getState().setSpotifyConnectStatus({ fallbackReason: drmReason });
        }

        // Si es cuenta Free (no Premium), Spotify API bloquea Connect/SDK (403 PREMIUM_REQUIRED):
        // usar fallback explícito a Modo YouTube in-app.
        if (!activeDeviceId && !catalogSnapshot.isPremium && targetMeta) {
          return playSpotifyTrackLocally(targetMeta, localMeta?.queueTracks, {
            existingGen: myGen,
            fallbackReason: 'Cuenta Spotify Free (requiere Premium)',
          });
        }

        // Si el SDK de Aura Studio está listo, asegurar transferencia explícita antes de `/play?device_id=...`
        if (activeDeviceId && usePlayerStore.getState().spotifyActiveDeviceId !== activeDeviceId) {
          await transferSdkDevice(activeDeviceId, false);
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        }

        const sendPlay = (body: Record<string, unknown>) =>
          spotifyFetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(activeDeviceId ? { ...body, device_id: activeDeviceId } : body),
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
        if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;

        if (res.ok) {
          const okData = await res.json().catch(() => ({}));
          if (!okData?.restricted) {
            localSpotifyPlaybackActive = false;
            remotePlaying = true;
            pauseLocalAndYouTubeForSpotify();
            usePlayerStore.getState().setSpotifyConnectStatus({
              mode: activeDeviceId ? 'sdk' : 'remote',
              deviceId: activeDeviceId || usePlayerStore.getState().spotifyActiveDeviceId,
              deviceName: activeDeviceId
                ? spotifyWebPlaybackService.getDeviceName()
                : usePlayerStore.getState().spotifyActiveDeviceName || 'Spotify Connect',
              fallbackReason: null,
            });
            if (targetMeta) {
              const normalizedTarget: Track = {
                ...targetMeta,
                coverUrl: resolveSpotifyCover(targetMeta),
                sourceType: 'spotify',
              };
              const baseList = dedupeSpotifyTracks(
                localMeta?.queueTracks && localMeta.queueTracks.length > 0
                  ? localMeta.queueTracks
                  : usePlayerStore.getState().queue.filter((t) => t.sourceType === 'spotify')
              );
              const idx = baseList.findIndex(
                (t) => t.id === normalizedTarget.id || t.spotifyUri === normalizedTarget.spotifyUri
              );
              if (baseList.length > 0 && idx >= 0) {
                usePlayerStore.getState().setPlatformSessionQueue('spotify', baseList, idx);
                emitCatalogUpdate({ queueTracks: baseList });
              }
              usePlayerStore.setState({
                currentTrack: normalizedTarget,
                activeSource: 'spotify',
                isPlaying: true,
                hasStarted: true,
                isSpotifyYouTubeFallback: false,
                activePlaybackBackend: 'spotify-sdk',
              });
            }
            // Solo refrescar pista actual (NO sobrescribir la cola local desacoplada)
            setTimeout(() => {
              void pollCurrentTrack(true);
            }, 380);
            return true;
          }
        }

        // Sin app de Spotify abierta (404) o cuenta gratuita (403/restricted):
        // reproducir la canción en Modo YouTube con diagnóstico explícito en consola y UI.
        if (targetMeta) {
          const fallbackReason =
            spotifyWebPlaybackService.getFailureReason() ||
            (!activeDeviceId
              ? 'Sin dispositivo Spotify Connect activo'
              : `Spotify API devolvió ${res.status}`);
          return playSpotifyTrackLocally(targetMeta, localMeta?.queueTracks, {
            existingGen: myGen,
            fallbackReason,
          });
        }

        const errData = await res.json().catch(() => ({}));
        console.warn('[Spotify Play URI] Rejected:', res.status, errData);
        return false;
      } catch (err) {
        if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        if (targetMeta) {
          return playSpotifyTrackLocally(targetMeta, localMeta?.queueTracks, {
            existingGen: myGen,
            fallbackReason: 'Error de red con Spotify Connect',
          });
        }
        reportTransportError('Play URI', err);
        return false;
      }
    },
    [pollCurrentTrack, reportTransportError, fetchSdkAccessToken, transferSdkDevice]
  );

  const pause = useCallback(async () => {
    const st = usePlayerStore.getState();
    positionClock.syncSeconds(positionClock.nowSeconds(), false);
    if (isLocalSpotifyAudioMode()) {
      const cur = st.currentTrack;
      const isYtIframe = Boolean(
        cur && (cur.isIframePlayback === true || (cur.youtubeId && cur.isIframePlayback !== false && !cur.url))
      );
      if (isYtIframe && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
      } else {
        audioEngine.pause();
      }
      usePlayerStore.setState({ isPlaying: false });
      return;
    }

    // Reflejar la pausa inmediatamente en la UI y pausar SDK nativo si está activo
    usePlayerStore.setState({ isPlaying: false });
    if (spotifyWebPlaybackService.isReady() && st.spotifyConnectMode === 'sdk') {
      await spotifyWebPlaybackService.pause();
    }
    try {
      const res = await spotifyFetch('/pause', { method: 'POST' });
      if (res.ok) {
        remotePlaying = false;
        setTimeout(() => void pollCurrentTrack(true), 350);
      }
    } catch (err) {
      reportTransportError('Pause', err);
    }
  }, [pollCurrentTrack, reportTransportError]);

  const togglePlayPause = useCallback(async () => {
    if (usePlayerStore.getState().isPlaying) {
      await pause();
    } else {
      await play();
    }
  }, [pause, play]);

  const next = useCallback(async () => {
    if (isLocalSpotifyAudioMode()) {
      const st = usePlayerStore.getState();
      const nextTrack = st.nextTrack();
      if (nextTrack) {
        await playSpotifyTrackLocally(nextTrack, st.queue);
      }
      return;
    }
    try {
      const res = await spotifyFetch('/next', { method: 'POST' }, { bypassBackoff: true });
      if (res.ok) {
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        setTimeout(() => {
          void pollCurrentTrack(true);
          if (!spotifyQueueDetached) void fetchSpotifyQueueShared(true);
        }, 450);
      }
    } catch (err) {
      reportTransportError('Next', err);
    }
  }, [pollCurrentTrack, reportTransportError]);

  const previous = useCallback(async () => {
    if (isLocalSpotifyAudioMode()) {
      const st = usePlayerStore.getState();
      const prevTrack = st.previousTrack();
      if (prevTrack) {
        await playSpotifyTrackLocally(prevTrack, st.queue);
      }
      return;
    }
    try {
      const res = await spotifyFetch('/previous', { method: 'POST' }, { bypassBackoff: true });
      if (res.ok) {
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        setTimeout(() => {
          void pollCurrentTrack(true);
          if (!spotifyQueueDetached) void fetchSpotifyQueueShared(true);
        }, 450);
      }
    } catch (err) {
      reportTransportError('Previous', err);
    }
  }, [pollCurrentTrack, reportTransportError]);

  const seek = useCallback(
    async (positionMs: number) => {
      try {
        const clampedMs = Math.max(0, Math.round(positionMs));
        const targetSec = clampedMs / 1000;
        lastSeekAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        feedPlaybackClock(targetSec, usePlayerStore.getState().isPlaying, true);
        usePlayerStore.getState().setCurrentTime(targetSec);
        if (isLocalSpotifyAudioMode()) {
          const cur = usePlayerStore.getState().currentTrack;
          const isYtIframe = Boolean(
            cur && (cur.isIframePlayback === true || (cur.youtubeId && cur.isIframePlayback !== false && !cur.url))
          );
          if (isYtIframe && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: targetSec } }));
          } else {
            audioEngine.seek(targetSec);
          }
          return;
        }
        if (spotifyWebPlaybackService.isReady()) {
          const sdkSeeked = await spotifyWebPlaybackService.seek(clampedMs);
          if (sdkSeeked) return;
        }
        const sendSeek = () =>
          spotifyFetch(
            '/seek',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ position_ms: clampedMs }),
            },
            { bypassBackoff: true }
          );

        let res: Response;
        try {
          res = await sendSeek();
        } catch {
          // Reintento único automático si el servidor local estaba reiniciando (ERR_CONNECTION_REFUSED/RESET)
          await new Promise((r) => setTimeout(r, 650));
          res = await sendSeek();
        }
        if (res.ok) {
          setTimeout(() => void pollCurrentTrack(true), 450);
        }
      } catch (err) {
        reportTransportError('Seek', err);
      }
    },
    [pollCurrentTrack, reportTransportError]
  );

  const selectSpotifyAlbum = useCallback(async (albumId: string | null) => {
    if (!albumId) {
      emitCatalogUpdate({
        activeAlbumId: null,
        activeAlbumName: null,
        activeAlbumUri: null,
        albumTracks: [],
        isLoadingAlbumTracks: false,
      });
      return;
    }
    const meta = catalogSnapshot.albums.find((a) => a.id === albumId);
    const albumUri = meta?.uri || `spotify:album:${albumId}`;
    const cacheKey = `spotify:album:${albumId}`;
    const cached =
      catalogCacheService.get<Track[]>(cacheKey) ||
      (await persistentContextCache.read(albumUri))?.tracks ||
      null;
    if (cached && cached.length > 0) {
      catalogCacheService.set(cacheKey, cached, 5 * 60 * 1000);
      emitCatalogUpdate({
        activePlaylistId: null,
        activePlaylistName: null,
        activePlaylistUri: null,
        activePlaylistHasMix: false,
        activeAlbumId: albumId,
        activeAlbumName: meta?.name || '',
        activeAlbumUri: albumUri,
        albumTracks: cached,
        isLoadingAlbumTracks: false,
      });
      return;
    }

    emitCatalogUpdate({
      activePlaylistId: null,
      activePlaylistName: null,
      activePlaylistUri: null,
      activePlaylistHasMix: false,
      activeAlbumId: albumId,
      activeAlbumName: meta?.name || '',
      activeAlbumUri: meta?.uri || `spotify:album:${albumId}`,
      isLoadingAlbumTracks: true,
    });
    try {
      const res = await spotifyFetch(`/albums/${encodeURIComponent(albumId)}/tracks`);
      if (!res.ok) {
        emitCatalogUpdate({ isLoadingAlbumTracks: false });
        return;
      }
      const data = await res.json();
      const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
      const tracks = rawList
        .map(normalizeServerSpotifyTrack)
        .filter((t): t is Track => Boolean(t));
      if (tracks.length > 0) {
        catalogCacheService.set(cacheKey, tracks, 5 * 60 * 1000);
        void persistentContextCache.write(albumUri, tracks, null);
      }
      emitCatalogUpdate({
        activeAlbumId: albumId,
        activeAlbumName: meta?.name || '',
        activeAlbumUri: data?.albumUri || meta?.uri || `spotify:album:${albumId}`,
        albumTracks: tracks,
        isLoadingAlbumTracks: false,
      });
    } catch {
      emitCatalogUpdate({ isLoadingAlbumTracks: false });
    }
  }, []);

  const playSpotifyAlbum = useCallback(
    async (albumUri: string): Promise<boolean> => {
      const playAlbumLocally = async (): Promise<boolean> => {
        const albumId = albumUri.replace(/^spotify:album:/, '').trim();
        let tracks: Track[] =
          catalogSnapshot.activeAlbumUri === albumUri && catalogSnapshot.albumTracks.length > 0
            ? catalogSnapshot.albumTracks
            : [];
        if (tracks.length === 0 && albumId) {
          try {
            const r = await spotifyFetch(`/albums/${encodeURIComponent(albumId)}/tracks`);
            if (r.ok) {
              const d = await r.json();
              const rawList: Record<string, unknown>[] = Array.isArray(d?.tracks) ? d.tracks : [];
              tracks = rawList
                .map(normalizeServerSpotifyTrack)
                .filter((t): t is Track => Boolean(t));
            }
          } catch {
            /* ignorar */
          }
        }
        if (tracks.length > 0) {
          return playSpotifyTrackLocally(tracks[0], tracks);
        }
        return false;
      };

      try {
        silenceCompetingAudio('spotify-remote');
        if (!hasFetchedProfile) {
          await fetchSpotifyProfileShared();
        }
        spotifyWebPlaybackService.activateAudioElement();
        let deviceId = spotifyWebPlaybackService.getDeviceId();
        if (!deviceId && !isDesktopApp() && catalogSnapshot.isPremium) {
          deviceId = await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
            onReadyTransfer: transferSdkDevice,
          });
        }
        if (!deviceId && !catalogSnapshot.isPremium) {
          return playAlbumLocally();
        }
        const res = await spotifyFetch(
          '/play',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              deviceId
                ? { context_uri: albumUri, device_id: deviceId }
                : { context_uri: albumUri }
            ),
          },
          { bypassBackoff: true }
        );
        if (!res.ok) {
          return playAlbumLocally();
        }
        const data = (await res.json().catch(() => ({}))) as { restricted?: boolean; reason?: string };
        if (data?.restricted) {
          return playAlbumLocally();
        }
        localSpotifyPlaybackActive = false;
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        setTimeout(() => {
          void pollCurrentTrack(true);
          void fetchSpotifyQueueShared(true);
        }, 420);
        return true;
      } catch (err) {
        if (await playAlbumLocally()) return true;
        reportTransportError('Play Album', err);
        return false;
      }
    },
    [fetchSdkAccessToken, pollCurrentTrack, reportTransportError]
  );

  const playSpotifyDJ = useCallback(async (): Promise<boolean> => {
    // DJ Fabi opera sobre una cola local desacoplada y determinista para evitar colisiones con el polling remoto
    spotifyQueueDetached = true;

    const buildLocalDjPool = async (): Promise<Track[]> => {
      const storeSpotifyQ = usePlayerStore
        .getState()
        .queue.filter((t) => t.sourceType === 'spotify');
      let pool = dedupeSpotifyTracks([
        ...catalogSnapshot.playlistTracks,
        ...catalogSnapshot.recentTracks,
        ...catalogSnapshot.queueTracks,
        ...catalogSnapshot.albumTracks,
        ...storeSpotifyQ,
      ]);

      if (pool.length < 3) {
        try {
          await fetchSpotifyRecentShared(true);
          pool = dedupeSpotifyTracks([
            ...pool,
            ...catalogSnapshot.recentTracks,
            ...catalogSnapshot.queueTracks,
          ]);
        } catch {
          /* continuar con las pistas disponibles */
        }
      }

      // Mezcla tipo DJ sin repetir la pista actual en el índice 0
      const curId = usePlayerStore.getState().currentTrack?.id;
      const ordered = [...pool];
      for (let i = ordered.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
      if (ordered.length > 1 && curId && ordered[0].id === curId) {
        const first = ordered.shift()!;
        ordered.push(first);
      }
      return ordered;
    };

    try {
      spotifyWebPlaybackService.activateAudioElement();
      const activeDeviceId =
        spotifyWebPlaybackService.getDeviceId() ||
        (isDesktopApp() ? null : await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken));

      // Si hay SDK Premium real activo, iniciar AI DJ en ese dispositivo explícito sin sobrescribir cola después
      if (activeDeviceId && catalogSnapshot.isPremium) {
        const res = await spotifyFetch(
          '/play',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              context_uri: SPOTIFY_AI_DJ_URI,
              device_id: activeDeviceId,
            }),
          },
          { bypassBackoff: true }
        );
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as { restricted?: boolean };
          if (!data?.restricted) {
            localSpotifyPlaybackActive = false;
            remotePlaying = true;
            emitCatalogUpdate({ contextUri: SPOTIFY_AI_DJ_URI });
            pauseLocalAndYouTubeForSpotify();
            setTimeout(() => {
              void pollCurrentTrack(true);
            }, 380);
            return true;
          }
        }
      }

      // Modo autónomo DJ Fabi in-app (cero bloqueos, transiciones inmediatas sobre cola local estable)
      const djQueue = await buildLocalDjPool();
      if (djQueue.length === 0) {
        usePlayerStore
          .getState()
          .setAudioError('DJ Fabi necesita al menos una playlist o canción reciente en tu biblioteca de Spotify.');
        return false;
      }

      emitCatalogUpdate({
        contextUri: SPOTIFY_AI_DJ_URI,
        queueTracks: djQueue,
        queueSource: 'context',
      });
      return playSpotifyTrackLocally(djQueue[0], djQueue);
    } catch (err) {
      const djQueue = await buildLocalDjPool();
      if (djQueue.length > 0) {
        emitCatalogUpdate({
          contextUri: SPOTIFY_AI_DJ_URI,
          queueTracks: djQueue,
          queueSource: 'context',
        });
        return playSpotifyTrackLocally(djQueue[0], djQueue);
      }
      reportTransportError('DJ', err);
      return false;
    }
  }, [fetchSdkAccessToken, pollCurrentTrack, reportTransportError]);

  const setSpotifyShuffle = useCallback(
    async (state: boolean) => {
      // playerStore es la única fuente de verdad de la cola local: no sobrescribir ni reiniciar pista
      if (isLocalSpotifyAudioMode()) return;
      try {
        await spotifyFetch(
          '/shuffle',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state }),
          },
          { bypassBackoff: true }
        );
      } catch (err) {
        reportTransportError('Shuffle', err);
      }
    },
    [reportTransportError]
  );

  const setSpotifyRepeat = useCallback(
    async (mode: 'off' | 'all' | 'one') => {
      const apiState = mode === 'one' ? 'track' : mode === 'all' ? 'context' : 'off';
      try {
        await spotifyFetch(
          '/repeat',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: apiState }),
          },
          { bypassBackoff: true }
        );
      } catch (err) {
        reportTransportError('Repeat', err);
      }
    },
    [reportTransportError]
  );

  const checkSpotifySaved = useCallback(async (trackUri: string): Promise<boolean> => {
    const cleanId = trackUri.replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '');
    if (!cleanId) return false;
    if (cleanId in catalogSnapshot.savedTrackIds) return catalogSnapshot.savedTrackIds[cleanId];
    try {
      const res = await spotifyFetch(`/saved?id=${encodeURIComponent(cleanId)}`);
      if (!res.ok) return false;
      const data = await res.json();
      const saved = Boolean(data?.saved);
      emitCatalogUpdate({
        savedTrackIds: { ...catalogSnapshot.savedTrackIds, [cleanId]: saved },
      });
      return saved;
    } catch {
      return false;
    }
  }, []);

  const toggleSpotifySaved = useCallback(
    async (trackUri: string): Promise<boolean> => {
      const cleanId = trackUri.replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '');
      if (!cleanId) return false;
      const nextSaved = !catalogSnapshot.savedTrackIds[cleanId];
      emitCatalogUpdate({
        savedTrackIds: { ...catalogSnapshot.savedTrackIds, [cleanId]: nextSaved },
      });
      try {
        const res = await spotifyFetch(
          '/saved',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ trackId: cleanId, saved: nextSaved }),
          },
          { bypassBackoff: true }
        );
        const data = await res.json().catch(() => ({}));
        if (data?.requiresReauth) {
          emitCatalogUpdate({ needsReauth: true });
        }
        return nextSaved;
      } catch (err) {
        emitCatalogUpdate({
          savedTrackIds: { ...catalogSnapshot.savedTrackIds, [cleanId]: !nextSaved },
        });
        reportTransportError('Saved', err);
        return !nextSaved;
      }
    },
    [reportTransportError]
  );

  const searchSpotifyTracks = useCallback(async (query: string, limit = 10): Promise<Track[]> => {
    const q = query.trim();
    if (!q || q.length < 2 || !usePlayerStore.getState().isSpotifyConnected) return [];
    const safeLimit = Math.min(10, Math.max(1, limit));
    const cacheKey = `spotify:tracks:${q.toLowerCase()}:${safeLimit}`;
    const cached = catalogCacheService.get<Track[]>(cacheKey);
    if (cached) return cached;
    try {
      const res = await spotifyFetch(
        `/search?q=${encodeURIComponent(q)}&limit=${safeLimit}`,
        {},
        { bypassBackoff: true }
      );
      if (!res.ok) {
        if (res.status === 403) {
          emitCatalogUpdate({ needsReauth: true });
        }
        return [];
      }
      const data = await res.json();
      const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
      const tracks = rawList
        .map(normalizeServerSpotifyTrack)
        .filter((t): t is Track => Boolean(t));
      if (tracks.length > 0) {
        catalogCacheService.set(cacheKey, tracks, 5 * 60 * 1000);
      }
      return tracks;
    } catch {
      return [];
    }
  }, []);

  const searchSpotifyCatalog = useCallback(
    async (
      query: string,
      limit = 8
    ): Promise<{
      tracks: Track[];
      playlists: SpotifyPlaylistSummary[];
      artists: SpotifyArtistSummary[];
    }> => {
      const q = query.trim();
      if (!q || q.length < 2 || !usePlayerStore.getState().isSpotifyConnected) {
        return { tracks: [], playlists: [], artists: [] };
      }
      const safeLimit = Math.min(10, Math.max(1, limit));
      try {
        const res = await spotifyFetch(
          `/search?q=${encodeURIComponent(q)}&type=track,playlist,artist&limit=${safeLimit}`,
          {},
          { bypassBackoff: true }
        );
        if (!res.ok) return { tracks: [], playlists: [], artists: [] };
        const data = await res.json();
        const rawTracks: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
        const tracks = rawTracks
          .map(normalizeServerSpotifyTrack)
          .filter((t): t is Track => Boolean(t));
        const playlists: SpotifyPlaylistSummary[] = Array.isArray(data?.playlists) ? data.playlists : [];
        const artists: SpotifyArtistSummary[] = Array.isArray(data?.artists) ? data.artists : [];
        return { tracks, playlists, artists };
      } catch {
        return { tracks: [], playlists: [], artists: [] };
      }
    },
    []
  );

  const setMixMonographEnabled = useCallback((enabled: boolean) => {
    try {
      localStorage.setItem(MIX_MONOGRAPH_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      /* ignorar */
    }
    emitCatalogUpdate({ mixMonographEnabled: enabled });
  }, []);

  return {
    isSpotifyConnected,
    isSpotifyPremium: catalog.isPremium,
    spotifyProfileName: catalog.profileName,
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
    activeSpotifyPlaylistHasMix: catalog.activePlaylistHasMix,
    spotifyPlaylistTracks: catalog.playlistTracks,
    isLoadingSpotifyPlaylists: catalog.isLoadingPlaylists,
    isLoadingSpotifyPlaylistTracks: catalog.isLoadingPlaylistTracks,
    spotifyAlbums: catalog.albums,
    activeSpotifyAlbumId: catalog.activeAlbumId,
    activeSpotifyAlbumName: catalog.activeAlbumName,
    activeSpotifyAlbumUri: catalog.activeAlbumUri,
    spotifyAlbumTracks: catalog.albumTracks,
    isLoadingSpotifyAlbums: catalog.isLoadingAlbums,
    isLoadingSpotifyAlbumTracks: catalog.isLoadingAlbumTracks,
    spotifyRecentTracks: catalog.recentTracks,
    isLoadingSpotifyRecent: catalog.isLoadingRecent,
    spotifySavedTrackIds: catalog.savedTrackIds,
    mixMonographEnabled: catalog.mixMonographEnabled,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    playSpotifyAlbum,
    playSpotifyDJ,
    setSpotifyShuffle,
    setSpotifyRepeat,
    checkSpotifySaved,
    toggleSpotifySaved,
    searchSpotifyTracks,
    searchSpotifyCatalog,
    setMixMonographEnabled,
    refreshSpotifyQueue: refreshSpotifyQueueStable,
    refreshSpotifyPlaylists: refreshSpotifyPlaylistsStable,
    refreshSpotifyAlbums: refreshSpotifyAlbumsStable,
    refreshSpotifyRecent: refreshSpotifyRecentStable,
    connectSpotify,
    disconnectSpotify,
    transferToAuraStudio,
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
