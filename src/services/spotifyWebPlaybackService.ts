/**
 * spotifyWebPlaybackService — Dispositivo Spotify Connect ("Aura Studio") integrado
 * usando el oficial Spotify Web Playback SDK (`https://sdk.scdn.co/spotify-player.js`).
 *
 * - Registra el player con `name: 'Aura Studio'` para aparecer en Spotify móvil/web.
 * - Verifica soporte real de Widevine CDM y registra diagnóstico explícito si no existe
 *   (sin fallback silencioso).
 * - Al recibir `ready`, transfiere con `PUT /v1/me/player` (`{ device_ids: [deviceId], play: false }`).
 * - Si `player_state_changed` devuelve `null` (handoff al teléfono u otro dispositivo),
 *   pausa de inmediato cualquier audio local/fallback, detiene el `PositionClock` local
 *   y pasa a modo control remoto sincronizado sin forzar la vuelta de la pista.
 */

import { detectPlaybackEnv, probeWidevineDrm } from './playback/types';
import {
  positionClock,
  SPOTIFY_SDK_EXTRAPOLATION_MS,
} from './playbackClock';
import { resetLyricsForTrack } from './lyrics/lyricsSyncBus';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { playbackController } from './playback/playbackController';
import { pickHighestResSpotifyImage } from '../utils/coverUrlUpgrade';
import type { Track } from '../types/audio';

export interface SpotifySdkTrack {
  id?: string | null;
  uri?: string | null;
  name?: string;
  duration_ms?: number;
  artists?: Array<{ name?: string }>;
  album?: { name?: string; images?: Array<{ url?: string; width?: number; height?: number }> };
}

export interface SpotifySdkState {
  paused: boolean;
  loading?: boolean;
  position: number;
  duration: number;
  context?: {
    uri?: string | null;
    metadata?: {
      context_description?: string | null;
    } | null;
  } | null;
  disallows?: {
    skipping_next?: boolean;
    skipping_prev?: boolean;
    seeking?: boolean;
  };
  track_window?: {
    current_track?: SpotifySdkTrack | null;
    previous_tracks?: SpotifySdkTrack[];
    next_tracks?: SpotifySdkTrack[];
  };
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySdkPlayer;
    };
  }
}

interface SpotifySdkPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
  setVolume: (vol: number) => Promise<void>;
  getCurrentState?: () => Promise<SpotifySdkState | null>;
  seek?: (positionMs: number) => Promise<void>;
  pause?: () => Promise<void>;
  resume?: () => Promise<void>;
  nextTrack?: () => Promise<void>;
  previousTrack?: () => Promise<void>;
  activateElement?: () => Promise<void>;
}

export const SPOTIFY_SDK_DEVICE_NAME = 'Aura Studio';
const SDK_SRC = 'https://sdk.scdn.co/spotify-player.js';
const SDK_POLL_INTERVAL_MS = 500;

let playerInstance: SpotifySdkPlayer | null = null;
let deviceId: string | null = null;
let connectPromise: Promise<string | null> | null = null;
let sdkScriptLoaded = false;
let statePollTimer: ReturnType<typeof setInterval> | null = null;
let lastSdkTrackId: string | null = null;
let lastSdkContextUri: string | null = null;
let lastSdkContextName: string | null = null;
let lastSdkPaused = true;
let lastStoreTimeSyncAt = 0;
let lastSdkClockUpdateAt = 0;
let lastFailureReason: string | null = null;
let hasSilencedCompetingForSdk = false;
let rapidTrackChanges: number[] = [];
let rapidLoopBreakerUntil = 0;
let userSkipGraceUntil = 0;
let recentPlaybackErrors: number[] = [];
let sdkDisabledForSession = false;
let sdkDeviceTransferredOnServer = false;
const SDK_SEEK_GUARD_MS = 2000;
let sdkSeekGuardTargetMs: number | null = null;
let sdkSeekGuardUntil = 0;

export function resetSdkSeekGuard(): void {
  sdkSeekGuardTargetMs = null;
  sdkSeekGuardUntil = 0;
}

let lastSdkQueueTracks: Track[] = [];
let lastSdkQueueSig = '';
const listeners = new Set<() => void>();

function mapSdkTrackToTrack(sdkTrack?: SpotifySdkTrack | null): Track | null {
  if (!sdkTrack) return null;
  const uri = extractCanonicalTrackId(sdkTrack);
  if (!uri) return null;
  const imgs = Array.isArray(sdkTrack.album?.images) ? sdkTrack.album.images : [];
  const bestImg = pickHighestResSpotifyImage(imgs);
  const artistNames =
    Array.isArray(sdkTrack.artists) && sdkTrack.artists.length > 0
      ? sdkTrack.artists.map((a) => a.name).filter(Boolean).join(', ')
      : 'Spotify';
  return {
    id: uri,
    spotifyUri: uri,
    title: sdkTrack.name || 'Pista de Spotify',
    artist: artistNames,
    album: sdkTrack.album?.name || '',
    duration: Math.round((sdkTrack.duration_ms || 0) / 1000),
    coverUrl: bestImg,
    sourceType: 'spotify',
    addedAt: Date.now(),
  };
}

type WindowWithSdkSingleton = Window & { __auraSpotifySdkPlayer?: SpotifySdkPlayer | null };

function disconnectExistingSdkPlayers(): void {
  stopStatePoll();
  hasSilencedCompetingForSdk = false;
  sdkDeviceTransferredOnServer = false;
  const globalPlayer =
    typeof window !== 'undefined'
      ? (window as WindowWithSdkSingleton).__auraSpotifySdkPlayer ?? null
      : null;
  const targets = new Set<SpotifySdkPlayer>();
  if (playerInstance) targets.add(playerInstance);
  if (globalPlayer) targets.add(globalPlayer);
  for (const inst of targets) {
    try {
      inst.disconnect();
    } catch {
      /* ignorar */
    }
  }
  playerInstance = null;
  if (typeof window !== 'undefined') {
    (window as WindowWithSdkSingleton).__auraSpotifySdkPlayer = null;
  }
}

function notify() {
  listeners.forEach((fn) => fn());
}

function stopStatePoll() {
  if (statePollTimer) {
    clearInterval(statePollTimer);
    statePollTimer = null;
  }
}

function recordFailureReason(reason: string): void {
  lastFailureReason = reason;
  console.warn(`[Spotify SDK] No disponible (${reason}).`);
  usePlayerStore.getState().setSpotifyConnectStatus({
    fallbackReason: reason,
  });
  notify();
}

function extractCanonicalTrackId(track?: SpotifySdkTrack | null): string | null {
  if (!track) return null;
  if (track.uri) return track.uri;
  if (track.id) return `spotify:track:${track.id}`;
  return null;
}

/**
 * Procesa `player_state_changed` o sondeo `getCurrentState()`.
 * Exportado para pruebas de handoff (`null` = transferido a otro dispositivo).
 */
export function handleSdkStateSnapshot(s: SpotifySdkState | null, fromEvent: boolean): void {
  const store = usePlayerStore.getState();

  // Handoff explícito: Spotify transfirió la reproducción a otro dispositivo (ej. teléfono).
  if (!s) {
    if (!fromEvent) return;
    stopStatePoll();
    hasSilencedCompetingForSdk = false;
    positionClock.sync(positionClock.now(), false);
    if (store.activeMusicPlatform === 'spotify') {
      console.info(
        '[Spotify SDK] Handoff detectado (`player_state_changed: null`): Spotify transfirió el audio a otro dispositivo.'
      );
      store.stopAllExcept('spotify-sdk');
      store.setSpotifyConnectStatus({
        mode: 'remote',
        fallbackReason: null,
      });
      usePlayerStore.setState({
        isSpotifyYouTubeFallback: false,
      });
    }
    return;
  }

  // Si el usuario eligió "Aura Studio" desde su teléfono/Spotify Connect y empezó a reproducir,
  // cambiar al entorno Spotify SOLO en eventos explícitos (`fromEvent`) con reproducción activa.
  if (store.activeMusicPlatform !== 'spotify') {
    if (s.paused || !fromEvent) return;
    hasSilencedCompetingForSdk = true;
    store.switchMusicPlatform('spotify', { keepBackend: 'spotify-sdk' });
  } else if (!s.paused && !hasSilencedCompetingForSdk) {
    // Silenciar YouTube y audio local UNA SOLA VEZ al iniciar reproducción SDK (nunca cada 250 ms)
    hasSilencedCompetingForSdk = true;
    store.stopAllExcept('spotify-sdk');
  } else if (s.paused) {
    hasSilencedCompetingForSdk = false;
  }

  const sdkTrack = s.track_window?.current_track ?? null;
  const sdkTrackUri = extractCanonicalTrackId(sdkTrack);
  const sdkRawId = sdkTrack?.id || null;
  const currentStoreTrack = store.currentTrack;
  const storeTrackId = currentStoreTrack?.spotifyUri || currentStoreTrack?.id || null;
  const storeRawId = currentStoreTrack?.spotifyUri?.replace(/^spotify:track:/, '') || currentStoreTrack?.id || null;

  const trackChanged = Boolean(
    sdkTrackUri &&
      sdkTrackUri !== lastSdkTrackId &&
      sdkTrackUri !== storeTrackId &&
      (!sdkRawId || sdkRawId !== storeRawId)
  );

  const nowTs = Date.now();
  if (nowTs < rapidLoopBreakerUntil) {
    if (!s.paused && (s.position || 0) < 1500) {
      void playerInstance?.pause?.().catch?.(() => undefined);
      return;
    }
    if ((s.position || 0) >= 1500) {
      rapidLoopBreakerUntil = 0;
    }
  }

  if (trackChanged && sdkTrackUri) {
    resetSdkSeekGuard();
    // Cortacircuitos reforzado: si el SDK salta >= 3 pistas en < 3 s sin decodificar audio
    // (posición < 1.5 s) SIN acción reciente del usuario (`userSkipGraceUntil`), pausar Y desconectar
    // el SDK roto de esta sesión para cortar cualquier bucle infinito autónomo.
    if ((s.position || 0) < 1500 && !s.paused && nowTs > userSkipGraceUntil) {
      rapidTrackChanges = [...rapidTrackChanges.filter((t) => nowTs - t < 3000), nowTs];
      if (rapidTrackChanges.length >= 3) {
        rapidTrackChanges = [];
        rapidLoopBreakerUntil = nowTs + 15000;
        sdkDisabledForSession = true;
        const breakerMsg =
          'Spotify SDK no pudo decodificar audio en este entorno (saltos rápidos detenidos). Usa Spotify Connect o reconecta tu sesión.';
        console.warn('[Spotify SDK] Bucle rápido de canciones detectado — desconectando SDK para evitar bucle infinito.');
        void playerInstance?.pause?.().catch?.(() => undefined);
        deviceId = null;
        disconnectExistingSdkPlayers();
        positionClock.sync(0, false);
        store.setSpotifyConnectStatus({
          mode: 'remote',
          deviceId: null,
          fallbackReason: breakerMsg,
        });
        usePlayerStore.setState({
          isPlaying: false,
          playbackStatus: 'error',
          playbackMessage: breakerMsg,
        });
        notify();
        return;
      }
    } else {
      rapidTrackChanges = [];
    }

    lastSdkTrackId = sdkTrackUri;
    // Reset inmediato de letras (índice, suavizado CSS y abort del fetch en curso)
    resetLyricsForTrack(sdkTrackUri);
    positionClock.sync(s.position || 0, !s.paused && !s.loading, 1, undefined, SPOTIFY_SDK_EXTRAPOLATION_MS);

    const coverUrl = pickHighestResSpotifyImage(sdkTrack?.album?.images);
    const artistNames =
      Array.isArray(sdkTrack?.artists) && sdkTrack.artists.length > 0
        ? sdkTrack.artists.map((a) => a.name).filter(Boolean).join(', ')
        : 'Spotify';

    store.updateFromSpotify({
      title: sdkTrack?.name || 'Pista de Spotify',
      artist: artistNames,
      album: sdkTrack?.album?.name || '',
      duration: Math.round((s.duration || sdkTrack?.duration_ms || 0) / 1000),
      coverUrl,
      spotifyUri: sdkTrackUri,
      currentTime: (s.position || 0) / 1000,
      isPlaying: !s.paused,
      progressMs: s.position || 0,
    });
  } else if (sdkTrackUri) {
    lastSdkTrackId = sdkTrackUri;
  }

  // Sincronizar ventana de cola real del SDK (`current_track` + `next_tracks`) con sus portadas
  // para que la cola nunca quede vacía ni sin portadas cuando Spotify externo está cerrado.
  const sdkWindowItems: Track[] = [];
  const seenWin = new Set<string>();
  const pushWinTrack = (raw?: SpotifySdkTrack | null) => {
    const mapped = mapSdkTrackToTrack(raw);
    if (!mapped || !mapped.spotifyUri || seenWin.has(mapped.spotifyUri)) return;
    seenWin.add(mapped.spotifyUri);
    sdkWindowItems.push(mapped);
  };
  pushWinTrack(sdkTrack);
  if (Array.isArray(s.track_window?.next_tracks)) {
    for (const nt of s.track_window.next_tracks) {
      pushWinTrack(nt);
    }
  }
  if (sdkWindowItems.length > 0) {
    const sig = sdkWindowItems.map((t) => `${t.spotifyUri}|${t.coverUrl}`).join(',');
    if (sig !== lastSdkQueueSig) {
      lastSdkQueueSig = sig;
      lastSdkQueueTracks = sdkWindowItems;
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
          new CustomEvent('aura:spotify-sdk-queue-changed', {
            detail: { tracks: sdkWindowItems },
          })
        );
      }
    }
  }

  const incomingCtxUri = typeof s.context?.uri === 'string' && s.context.uri ? s.context.uri : null;
  const incomingCtxName =
    typeof s.context?.metadata?.context_description === 'string' && s.context.metadata.context_description
      ? s.context.metadata.context_description
      : null;
  if (
    (incomingCtxUri && incomingCtxUri !== lastSdkContextUri) ||
    (incomingCtxName && incomingCtxName !== lastSdkContextName)
  ) {
    if (incomingCtxUri) lastSdkContextUri = incomingCtxUri;
    if (incomingCtxName) lastSdkContextName = incomingCtxName;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('aura:spotify-context-changed', {
          detail: { uri: lastSdkContextUri, name: lastSdkContextName },
        })
      );
    }
    notify();
  }

  const isLoading = Boolean(s.loading);
  const isPlayingNow = !s.paused && !isLoading;

  // En el polling de 250 ms solo re-anclamos cuando NO está cargando/buffering ni pausado
  if (!fromEvent && (isLoading || s.paused)) {
    return;
  }

  let ignoreStaleSdkPos = false;
  if (sdkSeekGuardTargetMs !== null) {
    const nowGuard = Date.now();
    const arrived = Math.abs((s.position || 0) - sdkSeekGuardTargetMs) <= 1500;
    if (arrived || nowGuard >= sdkSeekGuardUntil) {
      resetSdkSeekGuard();
    } else {
      ignoreStaleSdkPos = true;
    }
  }

  if (!ignoreStaleSdkPos) {
    if (fromEvent && (s.paused || isLoading || trackChanged)) {
      positionClock.sync(s.position || 0, isPlayingNow, 1, undefined, SPOTIFY_SDK_EXTRAPOLATION_MS);
    } else {
      positionClock.syncSmooth(s.position || 0, isPlayingNow, {
        maxExtrapolationMs: SPOTIFY_SDK_EXTRAPOLATION_MS,
      });
    }
    if (isPlayingNow) {
      lastSdkClockUpdateAt = Date.now();
    }
  }
  playbackController.attachBackend('spotify-sdk', false);
  store.setSpotifyConnectStatus({
    mode: 'sdk',
    deviceId: deviceId,
    deviceName: SPOTIFY_SDK_DEVICE_NAME,
    fallbackReason: null,
  });

  const now = performance.now();
  const stateFlipped = lastSdkPaused !== s.paused;
  lastSdkPaused = s.paused;
  const posSec = (s.position || 0) / 1000;
  const durationSec = s.duration > 0 ? s.duration / 1000 : store.duration;

  // Actualizar reloj ligero de alta frecuencia sin provocar re-renders en toda la app
  if (!ignoreStaleSdkPos) {
    usePlaybackClockStore.getState().syncClock(posSec, durationSec);
  }

  // Sincronizar playerStore solo cuando cambia estado/pista o cada ~1.2 s (evita lag de React/Zustand)
  if (fromEvent || stateFlipped || trackChanged || now - lastStoreTimeSyncAt >= 1200) {
    lastStoreTimeSyncAt = now;
    const nextStatus = isLoading ? 'loading' : !s.paused ? 'playing' : 'idle';
    const nextCurrentTime = ignoreStaleSdkPos ? store.currentTime : posSec;
    if (
      store.isPlaying !== !s.paused ||
      store.activePlaybackBackend !== 'spotify-sdk' ||
      store.isSpotifyYouTubeFallback ||
      store.playbackStatus !== nextStatus ||
      Math.abs(store.duration - durationSec) > 0.5 ||
      (!ignoreStaleSdkPos && Math.abs(store.currentTime - posSec) > 1.0)
    ) {
      usePlayerStore.setState({
        currentTime: nextCurrentTime,
        duration: durationSec,
        isPlaying: !s.paused,
        activePlaybackBackend: 'spotify-sdk',
        isSpotifyYouTubeFallback: false,
        playbackStatus: nextStatus,
      });
    }
  }
}

function startStatePoll() {
  stopStatePoll();
  if (typeof window === 'undefined') return;
  statePollTimer = setInterval(() => {
    if (!playerInstance || !deviceId || document.hidden) return;
    if (typeof playerInstance.getCurrentState !== 'function') return;
    const st = usePlayerStore.getState();
    if (
      st.activeMusicPlatform !== 'spotify' ||
      st.isSpotifyYouTubeFallback ||
      st.spotifyConnectMode === 'remote' ||
      !st.isPlaying
    ) {
      return;
    }

    void playerInstance
      .getCurrentState()
      .then((s) => {
        if (!s) {
          handleSdkStateSnapshot(null, true);
          return;
        }
        // Re-anclar el PositionClock SOLO cuando !s.loading && !s.paused
        if (!s.loading && !s.paused) {
          handleSdkStateSnapshot(s, false);
        }
      })
      .catch(() => {
        /* ignorar error transitorio del SDK */
      });
  }, SDK_POLL_INTERVAL_MS);
}

function loadSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.Spotify?.Player) {
    sdkScriptLoaded = true;
    return Promise.resolve(true);
  }
  if (sdkScriptLoaded) return Promise.resolve(Boolean(window.Spotify?.Player));

  return new Promise((resolve) => {
    const prevReady = window.onSpotifyWebPlaybackSDKReady;
    const timeout = window.setTimeout(() => resolve(false), 8000);
    window.onSpotifyWebPlaybackSDKReady = () => {
      window.clearTimeout(timeout);
      sdkScriptLoaded = true;
      prevReady?.();
      resolve(true);
    };

    const existing = document.querySelector(`script[src="${SDK_SRC}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = SDK_SRC;
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        resolve(false);
      };
      document.head.appendChild(script);
    }
  });
}

export interface EnsureConnectedOptions {
  /** Callback para transferir la reproducción vía PUT /v1/me/player ({ device_ids: [id], play: false }) */
  onReadyTransfer?: (deviceId: string, play: boolean) => Promise<void> | void;
}

export const spotifyWebPlaybackService = {
  getDeviceId(): string | null {
    return deviceId;
  },

  getDeviceName(): string {
    return SPOTIFY_SDK_DEVICE_NAME;
  },

  getFailureReason(): string | null {
    return lastFailureReason;
  },

  isReady(): boolean {
    return Boolean(deviceId);
  },

  isTransferredOnServer(): boolean {
    return Boolean(deviceId && sdkDeviceTransferredOnServer);
  },

  markTransferredOnServer(transferred: boolean): void {
    sdkDeviceTransferredOnServer = Boolean(transferred && deviceId);
  },

  getLastClockUpdateAt(): number {
    return lastSdkClockUpdateAt;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async ensureConnected(
    fetchToken: () => Promise<string | null>,
    options?: EnsureConnectedOptions
  ): Promise<string | null> {
    if (sdkDisabledForSession) return null;
    if (deviceId) return deviceId;
    if (connectPromise) return connectPromise;

    connectPromise = (async (): Promise<string | null> => {
      // Verificar entorno y Widevine DRM real (sin fallback silencioso a YouTube)
      const env = await detectPlaybackEnv();
      if (env.isMobile) {
        recordFailureReason('Navegador móvil sin soporte Web Playback SDK');
        return null;
      }
      const hasDrm = await probeWidevineDrm();
      if (!hasDrm) {
        recordFailureReason(
          env.isElectron
            ? 'Widevine CDM no disponible en esta compilación de escritorio'
            : 'Navegador sin DRM Widevine'
        );
        return null;
      }

      try {
        const initialToken = await fetchToken();
        if (!initialToken) {
          recordFailureReason('Token de sesión Spotify sin permiso streaming');
          return null;
        }

        const loaded = await loadSdkScript();
        if (!loaded || !window.Spotify?.Player) {
          recordFailureReason('No se pudo cargar Spotify Web Playback SDK');
          return null;
        }

        disconnectExistingSdkPlayers();

        const storeVol = usePlayerStore.getState();
        const initialVol = storeVol.isMuted ? 0 : Math.max(0, Math.min(1, storeVol.volume ?? 0.85));

        const player = new window.Spotify.Player({
          name: SPOTIFY_SDK_DEVICE_NAME,
          volume: initialVol,
          getOAuthToken: (cb) => {
            void fetchToken().then((t) => {
              if (t) cb(t);
            });
          },
        });

        const readyPromise = new Promise<string | null>((resolve) => {
          const timer = window.setTimeout(() => {
            recordFailureReason('Tiempo agotado inicializando Spotify SDK');
            resolve(null);
          }, 9000);
          player.addListener('ready', (payload) => {
            window.clearTimeout(timer);
            deviceId = typeof payload?.device_id === 'string' ? payload.device_id : null;
            sdkDeviceTransferredOnServer = false;
            if (deviceId) {
              lastFailureReason = null;
              console.info(`[Spotify SDK] Dispositivo "${SPOTIFY_SDK_DEVICE_NAME}" registrado (${deviceId}).`);
              usePlayerStore.getState().setSpotifyConnectStatus({
                mode: 'sdk',
                deviceId,
                deviceName: SPOTIFY_SDK_DEVICE_NAME,
                fallbackReason: null,
              });
              startStatePoll();
              try {
                void player.activateElement?.();
              } catch {
                /* ignorar */
              }
              if (options?.onReadyTransfer) {
                // Registrar como dispositivo activo sin forzar auto-play sobre otro dispositivo
                void Promise.resolve(options.onReadyTransfer(deviceId, false)).catch(() => undefined);
              }
            }
            notify();
            resolve(deviceId);
          });
          player.addListener('not_ready', () => {
            deviceId = null;
            sdkDeviceTransferredOnServer = false;
            stopStatePoll();
            notify();
          });
          player.addListener('player_state_changed', (payload) => {
            handleSdkStateSnapshot(payload as unknown as SpotifySdkState | null, true);
          });
          player.addListener('account_error', () => {
            window.clearTimeout(timer);
            deviceId = null;
            stopStatePoll();
            recordFailureReason('Cuenta Spotify Free (Spotify SDK requiere Premium)');
            resolve(null);
          });
          player.addListener('authentication_error', () => {
            window.clearTimeout(timer);
            deviceId = null;
            stopStatePoll();
            recordFailureReason('Falta permiso streaming en la sesión de Spotify — reconecta tu cuenta');
            resolve(null);
          });
          player.addListener('initialization_error', (errPayload) => {
            window.clearTimeout(timer);
            deviceId = null;
            stopStatePoll();
            const detail =
              typeof errPayload?.message === 'string' && errPayload.message
                ? errPayload.message
                : 'Error DRM/EME al inicializar Spotify SDK';
            recordFailureReason(detail);
            resolve(null);
          });
          player.addListener('playback_error', (errPayload) => {
            const msg =
              typeof errPayload?.message === 'string' && errPayload.message
                ? errPayload.message
                : 'Error de reproducción en Spotify Web Playback SDK';
            // Avisos benignos o de estado transitorio mientras el dispositivo SDK despierta:
            // nunca desconectar el SDK ni forzar Spotify externo.
            if (/no list was loaded|cannot perform operation/i.test(msg)) {
              console.debug('[Spotify SDK] Aviso benigno ignorado:', msg);
              return;
            }
            console.warn('[Spotify SDK] Error de reproducción DRM/media:', errPayload);
            // Patrón Square WebSdkPlayer.kt: pausar inmediatamente el SDK ante playback_error
            // para evitar que Spotify salte en bucle canciones seguidas.
            void player.pause?.().catch?.(() => undefined);
            stopStatePoll();

            const nowErr = Date.now();
            recentPlaybackErrors = [...recentPlaybackErrors.filter((t) => nowErr - t < 8000), nowErr];
            const isElectronRuntime =
              (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent || '')) ||
              (typeof window !== 'undefined' && Boolean((window as unknown as { auraDesktop?: unknown }).auraDesktop));

            const failedDeviceId = deviceId;
            const isFatalRepeatedError = recentPlaybackErrors.length >= 2;

            // Resiliencia: en el 1er error (p.ej. transferencia pendiente al despertar "Aura Studio"),
            // NO destruir el SDK ni marcar `sdkDisabledForSession = true`; emitir evento recuperable
            // para que `useSpotifyPlayer` re-transfiera y reintente en el propio "Aura Studio".
            // Solo tras 2 errores reales consecutivos en < 8 s degradar a otro dispositivo Connect.
            if (isFatalRepeatedError) {
              recentPlaybackErrors = [];
              sdkDisabledForSession = true;
              deviceId = null;
              disconnectExistingSdkPlayers();
              recordFailureReason(msg);
              usePlayerStore.getState().setSpotifyConnectStatus({
                mode: 'remote',
                deviceId: null,
                fallbackReason: msg,
              });
            } else {
              sdkDeviceTransferredOnServer = false;
            }

            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
              window.dispatchEvent(
                new CustomEvent('aura:spotify-sdk-playback-error', {
                  detail: {
                    message: msg,
                    failedDeviceId,
                    isElectron: isElectronRuntime,
                    fatal: isFatalRepeatedError,
                    attempt: recentPlaybackErrors.length,
                  },
                })
              );
            }

            // Aislamiento estricto: si el usuario está en YouTube o audio local, JAMÁS tocar
            // `positionClock`, `isPlaying` ni `playbackStatus` por un error de Spotify en segundo plano.
            if (usePlayerStore.getState().activeMusicPlatform !== 'spotify') {
              return;
            }

            positionClock.sync(positionClock.now(), false);
            usePlayerStore.setState({
              isPlaying: false,
              playbackStatus: 'error',
              playbackMessage: msg,
            });
            playbackController.reportEvent('spotify-sdk', {
              type: 'error',
              code: 'SPOTIFY_SDK_PLAYBACK_ERROR',
              message: msg,
              recoverable: !isFatalRepeatedError,
            });
          });
        });

        playerInstance = player;
        if (typeof window !== 'undefined') {
          (window as WindowWithSdkSingleton).__auraSpotifySdkPlayer = player;
        }
        const ok = await player.connect();
        if (!ok) {
          recordFailureReason('No se pudo conectar el reproductor Web Playback SDK');
          return null;
        }
        return await readyPromise;
      } catch (err) {
        console.warn('[Spotify SDK] Excepción al conectar:', err);
        recordFailureReason('Error inesperado al iniciar Spotify SDK');
        return null;
      } finally {
        connectPromise = null;
      }
    })();

    return connectPromise;
  },

  activateAudioElement(): void {
    try {
      void playerInstance?.activateElement?.();
    } catch {
      /* ignorar */
    }
  },

  async pause(): Promise<void> {
    stopStatePoll();
    if (!playerInstance?.pause) return;
    try {
      await playerInstance.pause();
    } catch {
      /* ignorar */
    }
  },

  async resume(): Promise<void> {
    if (!playerInstance?.resume) return;
    try {
      await playerInstance.resume();
      startStatePoll();
    } catch {
      /* ignorar */
    }
  },

  async nextTrack(): Promise<boolean> {
    if (!playerInstance?.nextTrack || usePlayerStore.getState().spotifyConnectMode === 'remote') {
      return false;
    }
    this.markUserSkipIntent();
    try {
      if (typeof playerInstance.getCurrentState === 'function') {
        const currentState = await playerInstance.getCurrentState();
        if (!currentState) return false;
        const nextTracks = currentState.track_window?.next_tracks;
        // Si Spotify SDK no tiene pistas siguientes o bloqueó skipping_next, devolver false
        // para que useSpotifyPlayer use la cola/candidatos reales sin quedarse mudo.
        if (!Array.isArray(nextTracks) || nextTracks.length === 0 || currentState.disallows?.skipping_next) {
          return false;
        }
      }
      await playerInstance.nextTrack();
      return true;
    } catch {
      return false;
    }
  },

  async previousTrack(): Promise<boolean> {
    if (!playerInstance?.previousTrack || usePlayerStore.getState().spotifyConnectMode === 'remote') {
      return false;
    }
    this.markUserSkipIntent();
    try {
      if (typeof playerInstance.getCurrentState === 'function') {
        const currentState = await playerInstance.getCurrentState();
        if (!currentState) return false;
        const prevTracks = currentState.track_window?.previous_tracks;
        if (!Array.isArray(prevTracks) || prevTracks.length === 0 || currentState.disallows?.skipping_prev) {
          return false;
        }
      }
      await playerInstance.previousTrack();
      return true;
    } catch {
      return false;
    }
  },

  /** Re-sincroniza instantáneamente el estado, reloj y cola del SDK (útil al volver de segundo plano). */
  async syncNow(): Promise<boolean> {
    if (!playerInstance || typeof playerInstance.getCurrentState !== 'function') {
      return false;
    }
    try {
      const s = await playerInstance.getCurrentState();
      if (!s) return false;
      handleSdkStateSnapshot(s, true);
      if (!s.paused) startStatePoll();
      return true;
    } catch {
      return false;
    }
  },

  /** Registra un salto explícito del usuario para que retroceder/avanzar rápido jamás dispare el cortacircuitos. */
  markUserSkipIntent(graceMs = 5000): void {
    userSkipGraceUntil = Date.now() + graceMs;
    rapidTrackChanges = [];
    rapidLoopBreakerUntil = 0;
  },

  async seek(positionMs: number): Promise<boolean> {
    if (!playerInstance?.seek || usePlayerStore.getState().spotifyConnectMode === 'remote') {
      return false;
    }
    try {
      // Verificar que el SDK realmente posea reproducción activa; si está en null (otro dispositivo
      // de Spotify Connect activo) o bloquea seek, devolver false para enrutar el seek a `/api/spotify/seek`.
      if (typeof playerInstance.getCurrentState === 'function') {
        const currentState = await playerInstance.getCurrentState();
        if (!currentState || currentState.disallows?.seeking) return false;
      }
      const safeMs = Math.max(0, Math.round(positionMs));
      const stNow = usePlayerStore.getState();
      const durSec = stNow.duration || stNow.currentTrack?.duration || 0;
      sdkSeekGuardTargetMs = safeMs;
      sdkSeekGuardUntil = Date.now() + SDK_SEEK_GUARD_MS;
      lastSdkClockUpdateAt = Date.now();
      positionClock.sync(
        safeMs,
        stNow.isPlaying,
        1,
        undefined,
        SPOTIFY_SDK_EXTRAPOLATION_MS
      );
      usePlaybackClockStore.getState().syncClock(safeMs / 1000, durSec);
      stNow.setCurrentTime(safeMs / 1000);
      await playerInstance.seek(safeMs);
      return true;
    } catch {
      resetSdkSeekGuard();
      return false;
    }
  },

  async setVolume(volume01: number): Promise<void> {
    if (!playerInstance) return;
    try {
      await playerInstance.setVolume(Math.max(0, Math.min(1, volume01)));
    } catch {
      /* ignorar */
    }
  },

  getActiveContext(): { uri: string | null; name: string | null } {
    return { uri: lastSdkContextUri, name: lastSdkContextName };
  },

  getSdkQueueTracks(): Track[] {
    return lastSdkQueueTracks;
  },

  resetLoopBreaker(): void {
    rapidTrackChanges = [];
    rapidLoopBreakerUntil = 0;
  },

  resetSdkSession(): void {
    sdkDisabledForSession = false;
    recentPlaybackErrors = [];
    rapidTrackChanges = [];
    rapidLoopBreakerUntil = 0;
    lastFailureReason = null;
    notify();
  },

  disconnect(): void {
    disconnectExistingSdkPlayers();
    resetSdkSeekGuard();
    deviceId = null;
    lastSdkTrackId = null;
    lastSdkContextUri = null;
    lastSdkContextName = null;
    lastSdkQueueTracks = [];
    lastSdkQueueSig = '';
    sdkDisabledForSession = false;
    recentPlaybackErrors = [];
    notify();
  },
};

// Exclusión mutua: cuando playerStore.stopAllExcept(...) detiene los demás motores, pausar SDK al instante
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('aura:spotify-stop', () => {
    void spotifyWebPlaybackService.pause();
  });
}
