import { useEffect, useCallback, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { adGuardService } from '../services/adGuardService';
import { catalogCacheService } from '../services/catalogCacheService';
import { persistentContextCache } from '../services/persistentContextCache';
import { spotifyWebPlaybackService } from '../services/spotifyWebPlaybackService';
import {
  feedPlaybackClock,
  positionClock,
  SPOTIFY_CONNECT_EXTRAPOLATION_MS,
} from '../services/playbackClock';
import { resetLyricsForTrack } from '../services/lyrics/lyricsSyncBus';
import { audioEngine } from '../services/audioEngine';
// Entorno Spotify estrictamente aislado: nunca hacer fallback a /api/youtube/stream
const playSpotifyTrackViaYtBridge = async (
  _track: unknown,
  opts?: {
    reason?: string;
    queueTracks?: unknown;
    isCurrentGen?: () => boolean;
  }
): Promise<{ ok: false; reason: string }> => {
  const reason =
    opts?.reason || 'Reconecta tu cuenta Spotify o espera a que Auralis Studio esté activo';
  usePlayerStore.setState({
    isPlaying: false,
    spotifyFallbackReason: reason,
  });
  return { ok: false, reason };
};
import {
  getDesktopApi,
  getLibrespotBridge,
  resolveBackendBaseUrl,
  type LibrespotStatus,
} from '../services/desktopBridge';
import { detectPlaybackEnv } from '../services/playback/types';
import { SPOTIFY_AI_DJ_URI, isSpotifyDjContext } from '../utils/spotifyRouting';
import type { Track } from '../types/audio';

const SERVER_URL: string = resolveBackendBaseUrl();

const SPOTIFY_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const SPOTIFY_SEARCH_TIMEOUT_MS = 8000;
const spotifyCatalogSearchCache = new Map<
  string,
  {
    ts: number;
    data: {
      tracks: Track[];
      albums: SpotifyAlbumSummary[];
      playlists: SpotifyPlaylistSummary[];
      artists: SpotifyArtistSummary[];
    };
  }
>();

export const LIBRESPOT_DEVICE_NAME = 'Auralis Studio';

/** Localiza el dispositivo Spotify Connect `Auralis Studio` entre los dispositivos disponibles. */
export function findAuralisStudioDevice(
  devices: Array<{ id?: string; name?: string; isRestricted?: boolean }>
): { id: string; name: string } | null {
  const usable = (devices || []).filter((d) => d && d.id && !d.isRestricted);
  const exact = usable.find((d) => d.name === LIBRESPOT_DEVICE_NAME);
  if (exact?.id) return { id: exact.id, name: exact.name || LIBRESPOT_DEVICE_NAME };
  const ci = usable.find(
    (d) => (d.name || '').trim().toLowerCase() === LIBRESPOT_DEVICE_NAME.toLowerCase()
  );
  if (ci?.id) return { id: ci.id, name: ci.name || LIBRESPOT_DEVICE_NAME };
  return null;
}

let librespotStatus: LibrespotStatus | null = null;
let librespotDeviceId: string | null = null;
let librespotListenerBound = false;

async function refreshLibrespotStatus(): Promise<LibrespotStatus | null> {
  const bridge = getLibrespotBridge();
  if (!bridge) return null;
  if (!librespotListenerBound && typeof bridge.onStatusChange === 'function') {
    librespotListenerBound = true;
    bridge.onStatusChange((state) => {
      librespotStatus = state?.status ?? null;
      if (librespotStatus !== 'running') {
        librespotDeviceId = null;
      }
    });
  }
  try {
    const state = await bridge.getStatus();
    librespotStatus = state?.status ?? null;
    return librespotStatus;
  } catch {
    return librespotStatus;
  }
}

async function isUsingElectronLibrespot(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const bridge = getLibrespotBridge();
  if (!bridge) return false;
  const status = await refreshLibrespotStatus();
  return status === 'running';
}

async function resolveLibrespotDeviceId(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && librespotDeviceId) return librespotDeviceId;
  const fetchDevices = async (): Promise<{ id: string; name: string } | null> => {
    try {
      const res = await spotifyFetch('/devices');
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({}))) as {
        devices?: Array<{ id?: string; name?: string; isRestricted?: boolean }>;
      };
      return findAuralisStudioDevice(data.devices || []);
    } catch {
      return null;
    }
  };
  let found = await fetchDevices();
  if (!found) {
    await new Promise((r) => setTimeout(r, 700));
    found = await fetchDevices();
  }
  if (found?.id) {
    librespotDeviceId = found.id;
    usePlayerStore.getState().setSpotifyConnectStatus({
      mode: 'remote',
      deviceId: found.id,
      deviceName: found.name,
      fallbackReason: null,
    });
    return found.id;
  }
  return null;
}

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

export type SpotifyQueueSource = 'queue' | 'context' | 'recent' | 'dj' | null;
const MIX_MONOGRAPH_STORAGE_KEY = 'aura3d_spotify_mix_monograph';

interface SpotifyCatalogSnapshot {
  isPremium: boolean;
  profileName: string;
  profileImage: string;
  queueTracks: Track[];
  queueSource: SpotifyQueueSource;
  contextUri: string | null;
  contextName: string | null;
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
  likedTracks: Track[];
  likedTracksTotal: number;
  isLoadingLikedTracks: boolean;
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
  profileImage: '',
  queueTracks: [],
  queueSource: null,
  contextUri: null,
  contextName: null,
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
  likedTracks: [],
  likedTracksTotal: 0,
  isLoadingLikedTracks: false,
  savedTrackIds: {},
  mixMonographEnabled: readMixMonographPref(),
};
const catalogListeners = new Set<() => void>();
let lastQueueFetchAt = 0;
let lastPlaylistsFetchAt = 0;
let lastAlbumsFetchAt = 0;
let lastRecentFetchAt = 0;
let lastLikedFetchAt = 0;
let isLikedFetchInFlight = false;
let hasFetchedProfile = false;
let lastPolledUri = '';
let lastPolledContextUri = '';
/**
 * Cuando el usuario selecciona o cambia una canción desde Aura Studio (o activa DJ Fabi),
 * desacoplamos la cola local para que el polling remoto de Spotify JAMÁS la sobrescriba ni corrompa.
 * La cola inicial de Spotify se carga normalmente al conectar.
 */
let spotifyQueueDetached = false;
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
 * Exclusividad estricta de audio: corta inmediatamente cualquier otro motor (YouTube / local)
 * ANTES de iniciar Spotify Connect / SDK para que jamás se superpongan ni mezclen plataformas.
 */
function silenceCompetingAudioForSpotify() {
  const st = usePlayerStore.getState();
  st.stopAllExcept('spotify-sdk');
}

/**
 * Reporta de forma honesta y accionable cuando Spotify Connect / "Aura Studio" no pudo iniciar,
 * SIN caer jamás a YouTube (entornos estrictamente separados).
 */
function reportSpotifyPlaybackUnavailable(reason: string, trackTitle?: string) {
  const st = usePlayerStore.getState();
  const detail = reason.trim() || 'No hay un dispositivo Spotify Connect activo';
  const userMessage = trackTitle
    ? `Spotify no pudo reproducir «${trackTitle}»: ${detail}`
    : `Spotify Connect: ${detail}`;
  console.warn(`[Spotify Connect] ${userMessage}`);
  st.setSpotifyConnectStatus({
    mode: 'idle',
    fallbackReason: detail,
  });
  usePlayerStore.setState({
    isPlaying: false,
    isSpotifyYouTubeFallback: false,
    playbackStatus: 'error',
    playbackMessage: userMessage,
  });
  st.setAudioError(userMessage);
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
    addedAt: typeof raw.addedAt === 'number' && raw.addedAt > 0 ? raw.addedAt : 0,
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
    // Conservar `spotify-sdk` al entrar a Spotify para no disparar `aura:spotify-stop` sobre sí mismo
    st.switchMusicPlatform('spotify', { keepBackend: 'spotify-sdk' });
    return;
  }
  silenceCompetingAudioForSpotify();
}

let remotePlaying = false;
let sourceSwitchWatcherInstalled = false;
let spotifyRuntimeInstalled = false;
let remoteVolumeSyncTimer: ReturnType<typeof setTimeout> | null = null;
let transferInFlightPromise: Promise<void> | null = null;
export interface SpotifyConnectDevice {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  isRestricted: boolean;
  volumePercent: number | null;
  isAuraStudio: boolean;
}

let lastTransferDeviceId = '';
let lastTransferAt = 0;
let userSelectedRemoteDeviceId: string | null = null;
let transportNavSeq = 0;
let pendingNavTimers: number[] = [];
let lastResumeSyncAt = 0;

function clearPendingNavTimers(): void {
  for (const id of pendingNavTimers) {
    window.clearTimeout(id);
  }
  pendingNavTimers = [];
}

function scheduleNavTimer(fn: () => void, delayMs: number): void {
  if (typeof window === 'undefined') return;
  const id = window.setTimeout(() => {
    pendingNavTimers = pendingNavTimers.filter((t) => t !== id);
    fn();
  }, delayMs);
  pendingNavTimers.push(id);
}
let lastPlayUriSig = '';
let lastPlayUriAt = 0;
let lastPlayIntent: {
  trackUri: string;
  contextUri?: string | null;
  fallbackUris?: string[];
  localMeta?: { track?: Track; queueTracks?: Track[] };
  at: number;
  retriedAfterSdkError?: boolean;
} | null = null;

function installSourceSwitchWatcher() {
  if (sourceSwitchWatcherInstalled) return;
  sourceSwitchWatcherInstalled = true;

  // Responder de inmediato a `playerStore.stopAllExcept(...)` para cortar cualquier audio Spotify activo
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('aura:spotify-stop', () => {
      void spotifyWebPlaybackService.pause();
      const st = usePlayerStore.getState();
      if (st.isSpotifyYouTubeFallback) {
        try {
          audioEngine.releaseSources();
        } catch {
          /* ignorar */
        }
        window.dispatchEvent(new CustomEvent('aura:youtube-stop'));
        usePlayerStore.setState({ isSpotifyYouTubeFallback: false });
      }
      if (remotePlaying && st.isSpotifyConnected) {
        remotePlaying = false;
        spotifyFetch('/pause', { method: 'POST' }).catch(() => { });
      }
    });
  }

  usePlayerStore.subscribe((state, prev) => {
    // Sincronización bidireccional de volumen con Spotify Connect (SDK y dispositivo remoto)
    if (
      state.isSpotifyConnected &&
      state.activeMusicPlatform === 'spotify' &&
      (state.volume !== prev.volume || state.isMuted !== prev.isMuted)
    ) {
      const effectiveVol = state.isMuted ? 0 : Math.max(0, Math.min(1, state.volume));
      if (state.spotifyConnectMode === 'sdk') {
        void spotifyWebPlaybackService.setVolume(effectiveVol);
      } else if (state.spotifyConnectMode === 'remote') {
        if (remoteVolumeSyncTimer) clearTimeout(remoteVolumeSyncTimer);
        remoteVolumeSyncTimer = setTimeout(() => {
          remoteVolumeSyncTimer = null;
          const pct = Math.round(effectiveVol * 100);
          void spotifyFetch('/volume', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              volume_percent: pct,
              device_id: usePlayerStore.getState().spotifyActiveDeviceId || undefined,
            }),
          }).catch(() => undefined);
        }, 180);
      }
    }

    const switchedAwayFromSpotify =
      prev.activeMusicPlatform === 'spotify' && state.activeMusicPlatform !== 'spotify';
    const track = state.currentTrack;
    const switchedToNonSpotifyTrack =
      track !== prev.currentTrack && Boolean(track && track.sourceType !== 'spotify');

    if (!switchedAwayFromSpotify && !switchedToNonSpotifyTrack) return;
    if (switchedAwayFromSpotify) {
      try {
        audioEngine.releaseSources();
      } catch {
        /* ignorar */
      }
      if (state.isSpotifyYouTubeFallback) {
        usePlayerStore.setState({ isSpotifyYouTubeFallback: false });
      }
    }
    void spotifyWebPlaybackService.pause();
    if (!state.isSpotifyConnected) return;

    remotePlaying = false;
    spotifyFetch('/pause', { method: 'POST' }).catch(() => { });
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
let spotifyClockTickTimer: ReturnType<typeof setInterval> | null = null;
const spotifySessionHistory: Track[] = [];
function pushSpotifySessionHistory(track?: Track | null): void {
  if (!track || track.sourceType !== 'spotify' || !track.spotifyUri) return;
  const last = spotifySessionHistory[spotifySessionHistory.length - 1];
  if (last?.spotifyUri === track.spotifyUri) return;
  spotifySessionHistory.push(track);
  if (spotifySessionHistory.length > 30) spotifySessionHistory.shift();
}
let visibilityListenerBound = false;
let lastPollTimestamp = 0;
let lastSeekAtMs = 0;
let lastSeekTargetSec: number | null = null;
let lastSeekGuardUntilMs = 0;
let backendDownUntil = 0;
let consecutiveNetworkFailures = 0;

function getSessionExcludeUris(curUri?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (u?: string) => {
    if (!u || !u.startsWith('spotify:track:') || u === curUri || seen.has(u)) return;
    seen.add(u);
    out.push(u);
  };
  for (let i = spotifySessionHistory.length - 1; i >= 0 && out.length < 30; i--) {
    push(spotifySessionHistory[i]?.spotifyUri);
  }
  for (let i = 0; i < catalogSnapshot.recentTracks.length && out.length < 30; i++) {
    push(catalogSnapshot.recentTracks[i]?.spotifyUri);
  }
  return out;
}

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

const hydratedCoverRequestedIds = new Set<string>();
let isHydratingCovers = false;

async function hydrateMissingSpotifyCovers(tracks: Track[]): Promise<void> {
  if (isHydratingCovers || !usePlayerStore.getState().isSpotifyConnected) return;
  if (Date.now() < backendDownUntil) return;
  const missingIds: string[] = [];
  for (const tr of tracks) {
    if (!tr || tr.sourceType !== 'spotify') continue;
    if (resolveSpotifyCover(tr)) continue;
    const rawId = (tr.spotifyUri || tr.id || '').replace(/^spotify:track:/, '').trim();
    if (/^[a-zA-Z0-9]{10,32}$/.test(rawId) && !hydratedCoverRequestedIds.has(rawId)) {
      hydratedCoverRequestedIds.add(rawId);
      missingIds.push(rawId);
      if (missingIds.length >= 50) break;
    }
  }
  if (missingIds.length === 0) return;

  isHydratingCovers = true;
  try {
    const res = await spotifyFetch(`/tracks?ids=${encodeURIComponent(missingIds.join(','))}`);
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    const fetchedRaw: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
    let updatedAny = false;
    for (const raw of fetchedRaw) {
      const norm = normalizeServerSpotifyTrack(raw);
      if (norm?.coverUrl) {
        cacheSpotifyCover(norm);
        updatedAny = true;
      }
    }
    if (!updatedAny) return;

    const patchList = (list: Track[]) =>
      list.map((t) => {
        if (t.coverUrl) return t;
        const resolved = resolveSpotifyCover(t);
        return resolved ? { ...t, coverUrl: resolved } : t;
      });

    if (catalogSnapshot.queueTracks.length > 0) {
      const patched = patchList(catalogSnapshot.queueTracks);
      emitCatalogUpdate({ queueTracks: patched });
      syncSpotifyTracksIntoStoreQueue(patched);
    } else {
      const sessQ = usePlayerStore.getState().spotifySession.queue;
      if (sessQ.length > 0) {
        syncSpotifyTracksIntoStoreQueue(patchList(sessQ));
      }
    }
  } catch {
    /* ignorar error no crítico de hidratación */
  } finally {
    isHydratingCovers = false;
  }
}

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

    const isDj =
      data?.source === 'dj' ||
      data?.isDj === true ||
      isSpotifyDjContext(contextUri, catalogSnapshot.contextName);

    // En DJ Fabi la cola la maneja Spotify: mostrar únicamente la canción que suena ahora
    // sin arrastrar colas anteriores ni respaldos del SDK/sesión.
    if (isDj) {
      const activeSt = usePlayerStore.getState();
      const activeSp =
        activeSt.currentTrack?.sourceType === 'spotify' ? activeSt.currentTrack : null;
      const djTracks = normalized[0]
        ? [normalized[0]]
        : activeSp
          ? [activeSp]
          : [];
      emitCatalogUpdate({
        queueTracks: djTracks,
        queueSource: 'dj',
        contextUri,
        needsReauth: Boolean(data?.requiresReauth),
        isSyncingQueue: false,
      });
      usePlayerStore.getState().setPlatformSessionQueue('spotify', djTracks, 0);
      if (djTracks.some((t) => !t.coverUrl)) {
        void hydrateMissingSpotifyCovers(djTracks);
      }
      return;
    }

    // Respaldo instantáneo: si `/me/player/queue` viene vacío porque Spotify externo está cerrado,
    // usar la ventana real del SDK (`track_window.next_tracks`) o conservar la sesión previa con portadas hidratadas.
    const sdkFallbackQueue =
      normalized.length === 0 ? dedupeSpotifyTracks(spotifyWebPlaybackService.getSdkQueueTracks()) : [];
    const persistedSessionQueue =
      normalized.length === 0 && sdkFallbackQueue.length === 0
        ? dedupeSpotifyTracks(usePlayerStore.getState().spotifySession.queue)
        : [];
    const effectiveNormalized =
      normalized.length > 0
        ? normalized
        : sdkFallbackQueue.length > 0
          ? sdkFallbackQueue
          : persistedSessionQueue;

    // Protección: si Spotify devuelve temporalmente 0 o 1 pista tras un salto de canción
    // pero ya teníamos una lista válida con varias canciones, conservar la lista sin borrarla.
    const shouldPreserveExistingQueue =
      effectiveNormalized.length <= 1 && catalogSnapshot.queueTracks.length > 1;
    const nextQueueTracks = shouldPreserveExistingQueue
      ? catalogSnapshot.queueTracks
      : effectiveNormalized;

    emitCatalogUpdate({
      queueTracks: nextQueueTracks,
      queueSource: shouldPreserveExistingQueue ? catalogSnapshot.queueSource : source || (sdkFallbackQueue.length > 0 ? 'queue' : null),
      contextUri,
      needsReauth: Boolean(data?.requiresReauth),
      isSyncingQueue: false,
    });
    if (nextQueueTracks.length > 0) {
      syncSpotifyTracksIntoStoreQueue(nextQueueTracks);
      if (nextQueueTracks.some((t) => !t.coverUrl)) {
        void hydrateMissingSpotifyCovers(nextQueueTracks);
      }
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
let profileFetchPromise: Promise<void> | null = null;

async function fetchSpotifyProfileShared() {
  if (!usePlayerStore.getState().isSpotifyConnected || hasFetchedProfile) return;
  if (Date.now() < backendDownUntil) return;
  if (profileFetchPromise) return profileFetchPromise;
  profileFetchPromise = (async () => {
    try {
      const res = await spotifyFetch('/profile');
      if (!res.ok) return;
      const data = await res.json();
      hasFetchedProfile = true;
      emitCatalogUpdate({
        isPremium: Boolean(data?.isPremium),
        profileName: typeof data?.displayName === 'string' ? data.displayName : '',
        profileImage: typeof data?.imageUrl === 'string' ? data.imageUrl : '',
      });
    } catch {
      /* permitir reintento en la siguiente interacción */
    } finally {
      profileFetchPromise = null;
    }
  })();
  return profileFetchPromise;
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

async function fetchSpotifyLikedTracksShared(force = false) {
  if (!usePlayerStore.getState().isSpotifyConnected || isLikedFetchInFlight) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  if (!force && now - lastLikedFetchAt < 25000 && catalogSnapshot.likedTracks.length > 0) return;
  isLikedFetchInFlight = true;
  lastLikedFetchAt = now;
  emitCatalogUpdate({ isLoadingLikedTracks: true });
  try {
    const res = await spotifyFetch(force ? '/liked?force=1' : '/liked');
    if (!res.ok) {
      emitCatalogUpdate({ isLoadingLikedTracks: false });
      return;
    }
    const data = await res.json();
    const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
    const tracks = rawList
      .map(normalizeServerSpotifyTrack)
      .filter((t): t is Track => Boolean(t));
    const total = Number(data?.total || tracks.length);
    emitCatalogUpdate({
      likedTracks: tracks,
      likedTracksTotal: Math.max(total, tracks.length),
      isLoadingLikedTracks: false,
    });
  } catch {
    emitCatalogUpdate({ isLoadingLikedTracks: false });
  } finally {
    isLikedFetchInFlight = false;
  }
}

async function fetchSdkAccessTokenShared(): Promise<string | null> {
  try {
    const res = await spotifyFetch('/sdk-token');
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.accessToken === 'string' ? data.accessToken : null;
  } catch {
    return null;
  }
}

async function transferSdkDeviceShared(targetDeviceId: string, playOnTransfer = false): Promise<void> {
  const now = Date.now();
  if (
    transferInFlightPromise &&
    lastTransferDeviceId === targetDeviceId &&
    now - lastTransferAt < 1500
  ) {
    return transferInFlightPromise;
  }
  lastTransferDeviceId = targetDeviceId;
  lastTransferAt = now;
  transferInFlightPromise = (async () => {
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
          spotifyWebPlaybackService.markTransferredOnServer(true);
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
    } finally {
      transferInFlightPromise = null;
    }
  })();
  return transferInFlightPromise;
}

/**
 * Sondeo singleton del estado actual de Spotify (nunca se duplica aunque 16 componentes monten `useSpotifyPlayer`).
 */
async function pollCurrentTrackShared(force = false): Promise<void> {
  const storeState = usePlayerStore.getState();
  if (!storeState.isSpotifyConnected || isPollingInFlight) return;
  if (storeState.activeMusicPlatform !== 'spotify' && !force) return;
  if (!force && typeof document !== 'undefined' && document.hidden) return;
  const now = Date.now();
  if (now < backendDownUntil) return;
  // Intervalo adaptativo (Fase 11): reduce >70% el tráfico HTTP sin perder sincronía de letras/cola
  const isSdkActive = storeState.spotifyConnectMode === 'sdk';
  const minIntervalMs = !storeState.isPlaying
    ? 6000
    : isSdkActive
      ? 2200
      : 1400;
  if (!force && now - lastPollTimestamp < minIntervalMs) return;
  lastPollTimestamp = now;
  isPollingInFlight = true;
  const reqStartMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  try {
    const res = await spotifyFetch(force ? '/current?force=1' : '/current');
    markBackendHealthy();

    if (res.status === 401) {
      usePlayerStore.getState().setSpotifyConnected(false);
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

      // Si el puente automático Spotify → YT Music está activo, no pisar pista/reloj con
      // el estado remoto inactivo de Spotify salvo que un dispositivo Connect real empiece a sonar.
      if (usePlayerStore.getState().isSpotifyYouTubeFallback && !(nextRemotePlaying && incomingDeviceId)) {
        return;
      }

      if (isOtherDeviceActive) {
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
      const currentStoreTrack = usePlayerStore.getState().currentTrack;
      const isAlreadyCurrentTrack = Boolean(
        currentStoreTrack &&
        (currentStoreTrack.spotifyUri === data.spotifyUri || currentStoreTrack.id === data.spotifyUri)
      );
      if (uriChanged && !isAlreadyCurrentTrack) {
        resetLyricsForTrack(data.spotifyUri);
      }
      if (uriChanged) {
        lastSeekTargetSec = null;
        lastSeekGuardUntilMs = 0;
      }
      lastPolledUri = data.spotifyUri;
      if (incomingContextUri) {
        lastPolledContextUri = incomingContextUri;
        if (catalogSnapshot.contextUri !== incomingContextUri) {
          emitCatalogUpdate({ contextUri: incomingContextUri });
        }
      }
      remotePlaying = nextRemotePlaying;

      const reqEndMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!force && lastSeekAtMs > 0 && reqStartMs < lastSeekAtMs) {
        return;
      }
      const rttHalfMs = remotePlaying ? Math.min(400, Math.max(0, (reqEndMs - reqStartMs) * 0.5)) : 0;
      const reportedProgressMs = Math.max(
        0,
        Number(data.progressMs ?? data.progress_ms ?? 0) + Math.round(rttHalfMs)
      );
      let effectiveProgressMs = reportedProgressMs;
      let ignoreStaleRemotePos = false;
      if (!uriChanged && lastSeekTargetSec !== null) {
        const arrived = Math.abs(reportedProgressMs / 1000 - lastSeekTargetSec) <= 2.5;
        if (arrived || reqEndMs >= lastSeekGuardUntilMs) {
          lastSeekTargetSec = null;
          lastSeekGuardUntilMs = 0;
        } else {
          effectiveProgressMs = Math.round(lastSeekTargetSec * 1000);
          ignoreStaleRemotePos = true;
        }
      }

      const stBeforeUpdate = usePlayerStore.getState();
      const isSpotifyPlatformActive = stBeforeUpdate.activeMusicPlatform === 'spotify';
      const otherSourceActive =
        !isSpotifyPlatformActive ||
        (!!stBeforeUpdate.currentTrack &&
          stBeforeUpdate.currentTrack.sourceType !== 'spotify' &&
          (stBeforeUpdate.isPlaying || stBeforeUpdate.isMicActive));
      const sdkClockFresh = Date.now() - spotifyWebPlaybackService.getLastClockUpdateAt() < 3500;
      const sdkOwnsClock =
        !isOtherDeviceActive &&
        stBeforeUpdate.spotifyConnectMode === 'sdk' &&
        spotifyWebPlaybackService.isReady() &&
        sdkClockFresh &&
        stBeforeUpdate.activePlaybackBackend === 'spotify-sdk' &&
        !stBeforeUpdate.isSpotifyYouTubeFallback;
      if (!otherSourceActive && !sdkOwnsClock && !ignoreStaleRemotePos) {
        const driftMs = Math.abs(effectiveProgressMs - positionClock.now());
        if (uriChanged || !remotePlaying || driftMs > 900) {
          positionClock.sync(
            effectiveProgressMs,
            remotePlaying,
            1,
            undefined,
            SPOTIFY_CONNECT_EXTRAPOLATION_MS
          );
        } else {
          positionClock.syncSmooth(effectiveProgressMs, remotePlaying, {
            maxExtrapolationMs: SPOTIFY_CONNECT_EXTRAPOLATION_MS,
          });
        }
      }

      const cachedCover = resolveSpotifyCover({
        id: data.spotifyUri,
        spotifyUri: data.spotifyUri,
        coverUrl: data.coverUrl || '',
      });
      usePlayerStore.getState().updateFromSpotify({
        title: data.title,
        artist: data.artist || data.artists,
        album: typeof data.album === 'string' ? data.album : data.album?.name || '',
        duration: data.duration,
        coverUrl: cachedCover,
        spotifyUri: data.spotifyUri,
        currentTime: effectiveProgressMs / 1000,
        isPlaying: !!(data.isPlaying ?? data.is_playing),
        progressMs: effectiveProgressMs,
        tempo: data.tempo || data.bpm,
        bpm: data.bpm || data.tempo,
        energy: data.energy,
        danceability: data.danceability,
      });

      // Sincronizar estado real de Aleatorio (shuffle_state) y Repetir (repeat_state) de Spotify
      const stAfter = usePlayerStore.getState();
      const shuffleChanged =
        typeof data.shuffleState === 'boolean' && data.shuffleState !== stAfter.isShuffled;
      if (shuffleChanged) {
        usePlayerStore.setState({ isShuffled: data.shuffleState });
      }
      if (
        (data.repeatState === 'off' || data.repeatState === 'all' || data.repeatState === 'one') &&
        data.repeatState !== stAfter.repeatMode
      ) {
        usePlayerStore.setState({ repeatMode: data.repeatState });
      }

      if (shuffleChanged) {
        void fetchSpotifyQueueShared(true, true);
      } else if (isSpotifyDjContext(incomingContextUri || catalogSnapshot.contextUri, catalogSnapshot.contextName)) {
        const curSp = usePlayerStore.getState().currentTrack;
        const djTracks = curSp?.sourceType === 'spotify' ? [curSp] : [];
        emitCatalogUpdate({
          queueTracks: djTracks,
          queueSource: 'dj',
          contextUri: incomingContextUri || catalogSnapshot.contextUri,
        });
        usePlayerStore.getState().setPlatformSessionQueue('spotify', djTracks, 0);
      } else if (!spotifyQueueDetached) {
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
}

/**
 * Runtime singleton de Spotify: se registra UNA SOLA VEZ en toda la aplicación sin importar
 * cuántos componentes llamen a `useSpotifyPlayer()`. Elimina tormentas de eventos OAuth,
 * conexiones SDK duplicadas y sondeos superpuestos.
 */
function ensureSpotifyRuntimeInstalled(): void {
  if (spotifyRuntimeInstalled || typeof window === 'undefined') return;
  spotifyRuntimeInstalled = true;
  installSourceSwitchWatcher();

  const startConnectedLifecycle = () => {
    if (!sharedPollTimer) {
      void fetchSpotifyProfileShared();
      void pollCurrentTrackShared(true);
      void fetchSpotifyQueueShared(true);
      void fetchSpotifyPlaylistsShared(true);
      // Escalonar catálogos secundarios para evitar pico de lag al conectar Spotify
      setTimeout(() => void fetchSpotifyAlbumsShared(false), 450);
      setTimeout(() => void fetchSpotifyRecentShared(false), 900);
      sharedPollTimer = setInterval(() => void pollCurrentTrackShared(false), 1600);
    }
    if (!spotifyClockTickTimer) {
      // Reloj ligero de 250 ms exclusivo para barras de progreso (usePlaybackClockStore, 0 re-renders en playerStore)
      spotifyClockTickTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const st = usePlayerStore.getState();
        if (st.activeMusicPlatform !== 'spotify' || !st.isPlaying || !st.currentTrack) return;
        const dur = st.duration || st.currentTrack.duration || 0;
        const pos = Math.min(dur > 0 ? dur : Number.MAX_SAFE_INTEGER, Math.max(0, positionClock.nowSeconds()));
        usePlaybackClockStore.getState().syncClock(pos, dur);
      }, 250);
    }
    if (typeof document !== 'undefined' && !visibilityListenerBound) {
      visibilityListenerBound = true;
      const handleAppResume = () => {
        if (document.hidden) return;
        const st = usePlayerStore.getState();
        if (!st.isSpotifyConnected) return;
        const now = Date.now();
        if (now - lastResumeSyncAt < 800) return;
        lastResumeSyncAt = now;
        // Limpiar cualquier backoff vencido tras volver bruscamente de segundo plano
        markBackendHealthy();
        if (st.activeMusicPlatform === 'spotify') {
          void (async () => {
            if (await isUsingElectronLibrespot()) {
              void resolveLibrespotDeviceId(true);
            } else if (spotifyWebPlaybackService.isReady()) {
              await spotifyWebPlaybackService.syncNow();
            } else if (!userSelectedRemoteDeviceId) {
              void spotifyWebPlaybackService.ensureConnected(fetchSdkAccessTokenShared);
            }
            await pollCurrentTrackShared(true);
            void fetchSpotifyQueueShared(true, true);
          })();
        } else {
          void pollCurrentTrackShared(true);
        }
      };
      document.addEventListener('visibilitychange', handleAppResume);
      window.addEventListener('focus', handleAppResume);
    }
    // En Electron con librespot activo, usar el dispositivo nativo "Auralis Studio" sin inicializar Web Playback SDK (Widevine).
    // En modo navegador web (o sin librespot.exe), mantener el fallback del Web Playback SDK.
    void (async () => {
      if (await isUsingElectronLibrespot()) {
        void resolveLibrespotDeviceId(true);
      } else {
        void spotifyWebPlaybackService.ensureConnected(fetchSdkAccessTokenShared);
      }
    })();
  };

  const stopConnectedLifecycle = () => {
    if (sharedPollTimer) {
      clearInterval(sharedPollTimer);
      sharedPollTimer = null;
    }
    if (spotifyClockTickTimer) {
      clearInterval(spotifyClockTickTimer);
      spotifyClockTickTimer = null;
    }
  };

  // Procesar callback web (?spotify=connected) UNA sola vez
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('spotify') === 'connected') {
    usePlayerStore.getState().setSpotifyConnected(true);
    usePlayerStore.getState().switchMusicPlatform('spotify');
    usePlayerStore.getState().setHasStarted(true);
    window.history.replaceState({}, document.title, window.location.pathname);
  } else if (urlParams.get('spotify_error')) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  // Comprobar sesión persistida en backend UNA sola vez
  if (!hasCheckedInitialStatus && !isCheckingInitialStatus) {
    isCheckingInitialStatus = true;
    spotifyFetch('/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        hasCheckedInitialStatus = true;
        isCheckingInitialStatus = false;
        if (data?.isConnected) {
          usePlayerStore.getState().setSpotifyConnected(true);
        }
      })
      .catch(() => {
        hasCheckedInitialStatus = true;
        isCheckingInitialStatus = false;
      });
  }

  // Un solo listener global para reconexión de red y OAuth desktop
  window.addEventListener('online', () => {
    markBackendHealthy();
    const st = usePlayerStore.getState();
    if (st.isSpotifyConnected && st.activeMusicPlatform === 'spotify') {
      void pollCurrentTrackShared(true);
    }
  });

  window.addEventListener('aura:oauth-completed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ provider?: string }>).detail;
    if (detail?.provider !== 'spotify') return;
    markBackendHealthy();
    const st = usePlayerStore.getState();
    st.setSpotifyConnected(true);
    st.switchMusicPlatform('spotify');
    st.setHasStarted(true);
    void fetchSpotifyProfileShared();
    void fetchSpotifyPlaylistsShared(true);
    void fetchSpotifyQueueShared(true);
    void pollCurrentTrackShared(true);
  });

  // Sincronizar contexto inicial si el SDK ya estaba reproduciendo antes de montar los listeners
  const initialSdkCtx = spotifyWebPlaybackService.getActiveContext();
  if (initialSdkCtx.uri || initialSdkCtx.name) {
    if (initialSdkCtx.uri) lastPolledContextUri = initialSdkCtx.uri;
    emitCatalogUpdate({
      contextUri: initialSdkCtx.uri || catalogSnapshot.contextUri,
      contextName: initialSdkCtx.name || catalogSnapshot.contextName,
    });
  }

  window.addEventListener('aura:spotify-context-changed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ uri?: string | null; name?: string | null }>).detail;
    const nextUri = typeof detail?.uri === 'string' && detail.uri ? detail.uri : catalogSnapshot.contextUri;
    const nextName = typeof detail?.name === 'string' && detail.name ? detail.name : catalogSnapshot.contextName;
    const uriChanged = Boolean(nextUri && nextUri !== catalogSnapshot.contextUri);
    if (uriChanged || nextName !== catalogSnapshot.contextName) {
      if (nextUri) lastPolledContextUri = nextUri;
      emitCatalogUpdate({ contextUri: nextUri, contextName: nextName });
      if (uriChanged) {
        // Al cambiar de playlist/álbum desde Spotify móvil/web/SDK, re-sincronizar la cola real en vivo sin recargar
        spotifyQueueDetached = false;
        void fetchSpotifyQueueShared(true, true);
      }
    }
  });

  window.addEventListener('aura:spotify-sdk-queue-changed', (ev: Event) => {
    const detail = (ev as CustomEvent<{ tracks?: Track[] }>).detail;
    const sdkTracks = Array.isArray(detail?.tracks) ? detail.tracks : [];
    if (sdkTracks.length === 0) return;
    if (usePlayerStore.getState().activeMusicPlatform !== 'spotify') return;
    sdkTracks.forEach((t) => cacheSpotifyCover(t));
    if (spotifyQueueDetached) return;
    if (isSpotifyDjContext(catalogSnapshot.contextUri, catalogSnapshot.contextName)) return;

    const currentQueue = catalogSnapshot.queueTracks;
    const missingCoversInCurrent = currentQueue.some((t) => !t.coverUrl);
    if (currentQueue.length <= 1 || missingCoversInCurrent) {
      const merged = dedupeSpotifyTracks(
        currentQueue.length > 1
          ? currentQueue.map((t) => ({ ...t, coverUrl: resolveSpotifyCover(t) }))
          : sdkTracks
      );
      if (merged.length > 0) {
        emitCatalogUpdate({
          queueTracks: merged,
          queueSource: catalogSnapshot.queueSource || 'queue',
        });
        syncSpotifyTracksIntoStoreQueue(merged);
      }
    }
  });

  window.addEventListener('aura:spotify-sdk-playback-error', (ev: Event) => {
    const detail = (
      ev as CustomEvent<{
        message?: string;
        failedDeviceId?: string | null;
        fatal?: boolean;
      }>
    ).detail;
    const intent = lastPlayIntent;
    if (!intent || intent.retriedAfterSdkError || Date.now() - intent.at > 9000) return;
    if (usePlayerStore.getState().activeMusicPlatform !== 'spotify') return;
    intent.retriedAfterSdkError = true;

    const isDirectCtx = /^spotify:(?:user:[^:]+:)?(playlist|album|artist|show):/.test(intent.trackUri);
    const usableCtx = isDirectCtx
      ? intent.trackUri
      : intent.contextUri && /^spotify:(?:user:[^:]+:)?(playlist|album):/.test(intent.contextUri)
        ? intent.contextUri
        : null;
    const retryBody: Record<string, unknown> = isDirectCtx
      ? { context_uri: intent.trackUri }
      : usableCtx
        ? { context_uri: usableCtx, offset: { uri: intent.trackUri } }
        : { uris: [intent.trackUri] };

    // Si es el 1er error transitorio (no fatal) en "Aura Studio", re-transferir y reintentar
    // sobre el propio "Aura Studio" antes de desviar el audio a un dispositivo Spotify externo.
    if (!detail?.fatal && detail?.failedDeviceId) {
      const recoverId = detail.failedDeviceId;
      void (async () => {
        try {
          spotifyWebPlaybackService.markTransferredOnServer(false);
          await transferSdkDeviceShared(recoverId, false);
          await new Promise((r) => setTimeout(r, 420));
          const r = await spotifyFetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...retryBody, device_id: recoverId }),
          });
          if (!r.ok) return;
          const okData = await r.json().catch(() => ({}));
          if (!okData?.restricted) {
            usePlayerStore.getState().setAudioError(null);
            usePlayerStore.setState({ playbackStatus: 'playing', playbackMessage: null, isPlaying: true });
            usePlayerStore.getState().setSpotifyConnectStatus({
              mode: 'sdk',
              deviceId: recoverId,
              deviceName: spotifyWebPlaybackService.getDeviceName(),
              fallbackReason: null,
            });
            setTimeout(() => void pollCurrentTrackShared(true), 450);
            setTimeout(() => void fetchSpotifyQueueShared(true, true), 900);
          }
        } catch {
          /* ignorar fallo de recuperación */
        }
      })();
      return;
    }

    if (detail?.failedDeviceId) {
      retryBody.exclude_device_id = detail.failedDeviceId;
    }

    // Solo si el SDK falló repetidamente (fatal: true), reintentar en otro dispositivo Connect disponible
    void spotifyFetch('/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(retryBody),
    })
      .then(async (r) => {
        if (!r.ok) return;
        const okData = await r.json().catch(() => ({}));
        if (!okData?.restricted) {
          usePlayerStore.getState().setAudioError(null);
          usePlayerStore.setState({ playbackStatus: 'playing', playbackMessage: null, isPlaying: true });
          usePlayerStore.getState().setSpotifyConnectStatus({
            mode: 'remote',
            deviceId: okData?.deviceId || null,
            deviceName: okData?.deviceName || 'Spotify Connect',
            fallbackReason: null,
          });
          setTimeout(() => void pollCurrentTrackShared(true), 450);
          setTimeout(() => void fetchSpotifyQueueShared(true, true), 900);
        }
      })
      .catch(() => undefined);
  });

  // Avance automático cuando termina una pista reproducida vía YT Music Bridge en Spotify
  window.addEventListener('aura:spotify-bridge-ended', () => {
    const st = usePlayerStore.getState();
    if (st.activeMusicPlatform !== 'spotify' || !st.isSpotifyYouTubeFallback) return;
    const cur = st.currentTrack;
    const curUri = cur?.spotifyUri || cur?.id || '';
    if (cur?.sourceType === 'spotify' && cur.spotifyUri) {
      pushSpotifySessionHistory(cur);
    }
    const qPool =
      st.queue.length > 1
        ? st.queue
        : catalogSnapshot.playlistTracks.length > 1
          ? catalogSnapshot.playlistTracks
          : catalogSnapshot.albumTracks.length > 1
            ? catalogSnapshot.albumTracks
            : catalogSnapshot.queueTracks;
    const curIdx = qPool.findIndex((t) => (t.spotifyUri || t.id) === curUri);
    let nextTrack: Track | null = null;
    if (curIdx >= 0 && curIdx + 1 < qPool.length) {
      nextTrack = qPool[curIdx + 1];
    } else if (st.repeatMode === 'all' && qPool.length > 0) {
      nextTrack = qPool[0];
    }
    if (nextTrack) {
      const nextGen = usePlayerStore.getState().nextPlaybackGen();
      void playSpotifyTrackViaYtBridge(nextTrack, {
        reason: st.spotifyFallbackReason || 'Sin dispositivo Spotify Connect activo',
        queueTracks: qPool,
        isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(nextGen),
      });
      return;
    }
    // Si se agotó la cola local, pedir siguientes candidatos reales de Spotify
    const excludeUris = getSessionExcludeUris(curUri);
    void spotifyFetch(
      `/next-candidates?excludeUri=${encodeURIComponent(curUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(cur?.artist || '')}&title=${encodeURIComponent(cur?.title || '')}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { tracks?: Track[] } | null) => {
        const list = Array.isArray(data?.tracks) ? data.tracks : [];
        const first = list[0];
        if (!first) {
          usePlayerStore.setState({ isPlaying: false });
          return;
        }
        const nextGen = usePlayerStore.getState().nextPlaybackGen();
        void playSpotifyTrackViaYtBridge(first, {
          reason: st.spotifyFallbackReason || 'Sin dispositivo Spotify Connect activo',
          queueTracks: list,
          isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(nextGen),
        });
      })
      .catch(() => {
        usePlayerStore.setState({ isPlaying: false });
      });
  });

  // Un solo suscriptor al store para conectar/desconectar ciclo de vida y cambios de plataforma
  if (usePlayerStore.getState().isSpotifyConnected) {
    startConnectedLifecycle();
  }
  usePlayerStore.subscribe((state, prev) => {
    if (state.isSpotifyConnected && !prev.isSpotifyConnected) {
      startConnectedLifecycle();
    } else if (!state.isSpotifyConnected && prev.isSpotifyConnected) {
      stopConnectedLifecycle();
    }
    if (
      state.isSpotifyConnected &&
      state.activeMusicPlatform === 'spotify' &&
      prev.activeMusicPlatform !== 'spotify'
    ) {
      void pollCurrentTrackShared(true);
      void fetchSpotifyQueueShared(false);
    }
  });
}

// Referencias estables a nivel de módulo (nunca cambian entre renders y no disparan loops en useEffect)
const refreshSpotifyQueueStable = () => {
  spotifyQueueDetached = false;
  return fetchSpotifyQueueShared(true, true);
};
const refreshSpotifyPlaylistsStable = () => fetchSpotifyPlaylistsShared(true);
const refreshSpotifyAlbumsStable = () => fetchSpotifyAlbumsShared(true);
const refreshSpotifyRecentStable = () => fetchSpotifyRecentShared(true);
const refreshSpotifyLikedTracksStable = (force = false) => fetchSpotifyLikedTracksShared(force);

/**
 * useSpotifyPlayer
 * Hook principal para Spotify Connect + Cola en vivo + Playlists reales.
 */
export const useSpotifyPlayer = (options?: { subscribeCatalog?: boolean }) => {
  const subscribeCatalog = options?.subscribeCatalog !== false;
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const setSpotifyConnected = usePlayerStore((s) => s.setSpotifyConnected);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const errReason = new URLSearchParams(window.location.search).get('spotify_error');
    return errReason ? `Error de autenticación Spotify: ${errReason}` : null;
  });
  const [catalog, setCatalog] = useState<SpotifyCatalogSnapshot>(catalogSnapshot);

  useEffect(() => {
    if (!subscribeCatalog) return;
    const listener = () => setCatalog(catalogSnapshot);
    catalogListeners.add(listener);
    return () => {
      catalogListeners.delete(listener);
    };
  }, [subscribeCatalog]);

  const connectSpotify = useCallback(async (explicitCustomClientId?: string) => {
    setIsLoading(true);
    setError(null);
    markBackendHealthy();
    try {
      const desktop = getDesktopApi();
      const storedCustomId =
        typeof window !== 'undefined'
          ? (localStorage.getItem('aura3d_spotify_custom_client_id') || '').trim()
          : '';
      const customClientId = (explicitCustomClientId ?? storedCustomId).trim();
      const res = await spotifyFetch(
        '/auth',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            desktop: Boolean(desktop),
            ...(customClientId ? { customClientId } : {}),
          }),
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
      lastPolledUri = '';
      lastPolledContextUri = '';
      setIsLoading(false);
    }
  }, [setSpotifyConnected]);

  const pollCurrentTrack = useCallback((force = false) => pollCurrentTrackShared(force), []);

  // Instalar el runtime singleton de Spotify UNA sola vez en toda la app (sin duplicar listeners ni SDK)
  useEffect(() => {
    ensureSpotifyRuntimeInstalled();
  }, []);

  // Limpiar estado local de carga del botón conectar cuando se complete OAuth
  useEffect(() => {
    if (isSpotifyConnected) {
      setError(null);
      setIsLoading(false);
    }
  }, [isSpotifyConnected]);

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
    const hasCached = Boolean(cached && cached.length > 0);
    if (hasCached && cached) {
      // Mostrar inmediatamente lo que haya en caché (stale-while-revalidate),
      // pero SIEMPRE revalidar en vivo contra Spotify para reflejar canciones recién agregadas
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
    } else {
      emitCatalogUpdate({
        activeAlbumId: null,
        activeAlbumName: null,
        activeAlbumUri: null,
        activePlaylistId: playlistId,
        activePlaylistName: meta?.name || '',
        activePlaylistUri: playlistUri,
        activePlaylistHasMix: Boolean(meta?.hasMixTransitions),
        isLoadingPlaylistTracks: true,
      });
    }
    try {
      const res = await spotifyFetch(`/playlists/${encodeURIComponent(playlistId)}/tracks?force=1`);
      if (!res.ok) {
        if (!hasCached) emitCatalogUpdate({ isLoadingPlaylistTracks: false });
        return;
      }
      const data = await res.json();
      const rawList: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
      const tracks = rawList
        .map(normalizeServerSpotifyTrack)
        .filter((t): t is Track => Boolean(t));
      // Si el usuario ya cambió a otra playlist mientras llegaba la respuesta, no pisar la vista actual
      if (catalogSnapshot.activePlaylistId !== playlistId) {
        if (tracks.length > 0) {
          catalogCacheService.set(cacheKey, tracks, 3 * 60 * 1000);
          void persistentContextCache.write(
            playlistUri,
            tracks,
            (typeof data?.snapshotId === 'string' ? data.snapshotId : meta?.snapshotId) ?? null
          );
        }
        return;
      }
      if (tracks.length > 0) {
        catalogCacheService.set(cacheKey, tracks, 3 * 60 * 1000);
        void persistentContextCache.write(
          playlistUri,
          tracks,
          (typeof data?.snapshotId === 'string' ? data.snapshotId : meta?.snapshotId) ?? null
        );
      }
      const updatedPlaylists =
        tracks.length > 0 && meta && meta.total !== tracks.length
          ? catalogSnapshot.playlists.map((p) => (p.id === playlistId ? { ...p, total: tracks.length } : p))
          : catalogSnapshot.playlists;
      emitCatalogUpdate({
        playlists: updatedPlaylists,
        activePlaylistId: playlistId,
        activePlaylistName: meta?.name || '',
        activePlaylistUri: playlistUri,
        activePlaylistHasMix: Boolean(meta?.hasMixTransitions),
        playlistTracks: tracks.length > 0 ? tracks : cached || [],
        needsReauth: catalogSnapshot.needsReauth || Boolean(data?.requiresReauth),
        isLoadingPlaylistTracks: false,
      });
    } catch (err) {
      console.warn('[Spotify Playlist Tracks]', err);
      if (!hasCached) emitCatalogUpdate({ isLoadingPlaylistTracks: false });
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

  const fetchSdkAccessToken = useCallback(() => fetchSdkAccessTokenShared(), []);

  const transferSdkDevice = useCallback(
    (targetDeviceId: string, playOnTransfer = false) =>
      transferSdkDeviceShared(targetDeviceId, playOnTransfer),
    []
  );

  /** Lista los dispositivos Spotify Connect disponibles (incluyendo "Aura Studio"). */
  const fetchSpotifyDevices = useCallback(async (): Promise<SpotifyConnectDevice[]> => {
    try {
      const res = await spotifyFetch('/devices', {}, { bypassBackoff: true });
      if (!res.ok) return [];
      const data = (await res.json().catch(() => ({}))) as {
        devices?: Array<{
          id?: string;
          name?: string;
          type?: string;
          is_active?: boolean;
          is_restricted?: boolean;
          volume_percent?: number | null;
        }>;
      };
      const sdkId = spotifyWebPlaybackService.getDeviceId();
      const raw = Array.isArray(data?.devices) ? data.devices : [];
      return raw
        .filter((d) => Boolean(d?.id))
        .map((d) => ({
          id: String(d.id),
          name: String(d.name || 'Dispositivo Spotify'),
          type: String(d.type || 'Computer'),
          isActive: Boolean(d.is_active),
          isRestricted: Boolean(d.is_restricted),
          volumePercent: typeof d.volume_percent === 'number' ? d.volume_percent : null,
          isAuraStudio: Boolean(
            (sdkId && d.id === sdkId) || /aura\s*studio/i.test(String(d.name || ''))
          ),
        }));
    } catch {
      return [];
    }
  }, []);

  /** Permite al usuario transferir explícitamente la reproducción del teléfono de vuelta a Aura Studio. */
  const transferToAuraStudio = useCallback(async (): Promise<boolean> => {
    userSelectedRemoteDeviceId = null;
    spotifyWebPlaybackService.resetSdkSession();
    spotifyWebPlaybackService.activateAudioElement();
    const id =
      spotifyWebPlaybackService.getDeviceId() ||
      (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessTokenShared));
    if (!id) {
      reportSpotifyPlaybackUnavailable(
        spotifyWebPlaybackService.getFailureReason() ||
        'No se pudo activar el dispositivo «Aura Studio». Verifica tu cuenta Spotify Premium o reconecta.'
      );
      return false;
    }
    usePlayerStore.getState().stopAllExcept('spotify-sdk');
    await transferSdkDeviceShared(id, true);
    setTimeout(() => {
      void pollCurrentTrack(true);
      void fetchSpotifyQueueShared(true, true);
    }, 340);
    return true;
  }, [pollCurrentTrack]);

  /** Transfiere la reproducción a cualquier dispositivo Spotify Connect elegido explícitamente por el usuario. */
  const transferToDevice = useCallback(
    async (targetDeviceId: string, targetDeviceName?: string): Promise<boolean> => {
      if (!targetDeviceId) return false;
      const sdkId = spotifyWebPlaybackService.getDeviceId();
      if (sdkId && targetDeviceId === sdkId) {
        return transferToAuraStudio();
      }
      userSelectedRemoteDeviceId = targetDeviceId;
      try {
        const res = await spotifyFetch(
          '/transfer',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device_id: targetDeviceId, play: true }),
          },
          { bypassBackoff: true }
        );
        if (!res.ok) return false;
        usePlayerStore.getState().setSpotifyConnectStatus({
          mode: 'remote',
          deviceId: targetDeviceId,
          deviceName: targetDeviceName || 'Dispositivo Spotify',
          fallbackReason: null,
        });
        setTimeout(() => {
          void pollCurrentTrack(true);
          void fetchSpotifyQueueShared(true, true);
        }, 380);
        return true;
      } catch {
        return false;
      }
    },
    [pollCurrentTrack, transferToAuraStudio]
  );

  const play = useCallback(async () => {
    const st = usePlayerStore.getState();
    // Si está reproduciendo vía puente automático YT Music Bridge, reanudar localmente sin bloquear en Connect
    if (st.isSpotifyYouTubeFallback && st.currentTrack) {
      if (st.currentTrack.isIframePlayback) {
        const videoId = st.currentTrack.youtubeId;
        positionClock.syncSeconds(positionClock.nowSeconds(), true);
        usePlayerStore.setState({ isPlaying: true, hasStarted: true, audioError: null });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura:youtube-play', { detail: { videoId } }));
        }
        return;
      }
      if (audioEngine.getDirectMediaTime().active) {
        try {
          await audioEngine.play();
          positionClock.syncSeconds(positionClock.nowSeconds(), true);
          usePlayerStore.setState({ isPlaying: true, hasStarted: true, audioError: null });
          return;
        } catch {
          /* re-resolver abajo */
        }
      }
      const nextGen = usePlayerStore.getState().nextPlaybackGen();
      await playSpotifyTrackViaYtBridge(st.currentTrack, {
        reason: st.spotifyFallbackReason || 'Sin dispositivo Spotify Connect activo',
        isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(nextGen),
      });
      return;
    }
    // Solo enrutar al dispositivo remoto si el usuario lo seleccionó explícitamente vía Spotify Connect.
    // En caso contrario, siempre reproducir desde este mismo Aura Studio.
    if (st.spotifyConnectMode === 'remote' && userSelectedRemoteDeviceId) {
      try {
        const res = await spotifyFetch(
          '/play',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device_id: userSelectedRemoteDeviceId }),
          },
          { bypassBackoff: true }
        );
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
    try {
      const usingLibrespot = await isUsingElectronLibrespot();
      let deviceId: string | null = null;
      if (usingLibrespot) {
        deviceId = await resolveLibrespotDeviceId(false);
        if (deviceId && usePlayerStore.getState().spotifyActiveDeviceId !== deviceId) {
          await transferSdkDevice(deviceId, false);
        }
      } else {
        spotifyWebPlaybackService.resetSdkSession();
        spotifyWebPlaybackService.activateAudioElement();
        deviceId =
          spotifyWebPlaybackService.getDeviceId() ||
          (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
            onReadyTransfer: (id) => transferSdkDevice(id, false),
          }));

        if (deviceId && usePlayerStore.getState().spotifyActiveDeviceId !== deviceId) {
          await transferSdkDevice(deviceId, false);
        }
      }

      const res = await spotifyFetch(
        '/play',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(deviceId ? { device_id: deviceId } : {}),
        },
        { bypassBackoff: true }
      );
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data?.restricted) {
          const curTrack = usePlayerStore.getState().currentTrack;
          if (curTrack) {
            const bridgeGen = usePlayerStore.getState().nextPlaybackGen();
            const bridged = await playSpotifyTrackViaYtBridge(curTrack, {
              reason: data.premiumRequired
                ? 'Cuenta Spotify gratuita (audio vía YT Music Bridge)'
                : 'Audio directo vía YT Music Bridge',
              isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(bridgeGen),
            });
            if (bridged.ok) return;
          }
          const reason = data.premiumRequired
            ? 'Spotify Premium requerido para reproducción directa y Spotify Connect'
            : 'Reconecta tu cuenta Spotify para habilitar permisos de streaming';
          reportSpotifyPlaybackUnavailable(reason, usePlayerStore.getState().currentTrack?.title);
          return;
        }
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        const usedSdk =
          !usingLibrespot && Boolean(deviceId && (!data?.deviceId || data.deviceId === deviceId));
        usePlayerStore.getState().setSpotifyConnectStatus({
          mode: usedSdk ? 'sdk' : 'remote',
          deviceId: data?.deviceId || deviceId || usePlayerStore.getState().spotifyActiveDeviceId,
          deviceName: usingLibrespot
            ? LIBRESPOT_DEVICE_NAME
            : usedSdk
              ? spotifyWebPlaybackService.getDeviceName()
              : data?.deviceName || usePlayerStore.getState().spotifyActiveDeviceName || 'Spotify Connect',
          fallbackReason: null,
        });
        usePlayerStore.getState().setAudioError(null);
        setTimeout(() => void pollCurrentTrack(true), 300);
        return;
      }
      const errPayload = await res.json().catch(() => ({}));
      const errMsg = String(errPayload?.error || errPayload?.message || '');
      const currentUri = usePlayerStore.getState().currentTrack?.spotifyUri;
      if (currentUri && (res.status === 403 || res.status === 404 || /no list was loaded/i.test(errMsg))) {
        // Si el dispositivo aún no tiene lista cargada, reproducir directamente la pista actual
        const played = await playUri(currentUri, null);
        if (played) return;
      }
      const currentTrack = usePlayerStore.getState().currentTrack;
      if (currentTrack && (res.status === 403 || res.status === 404)) {
        const bridgeGen = usePlayerStore.getState().nextPlaybackGen();
        const bridged = await playSpotifyTrackViaYtBridge(currentTrack, {
          reason: 'Sin dispositivo Spotify Connect activo',
          isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(bridgeGen),
        });
        if (bridged.ok) return;
      }
      const fallbackReason =
        spotifyWebPlaybackService.getFailureReason() ||
        (res.status === 404
          ? 'No hay dispositivo Spotify Connect activo. Pulsa «Activar Aura Studio» o abre Spotify en tu celular.'
          : `Spotify API devolvió ${res.status}`);
      reportSpotifyPlaybackUnavailable(fallbackReason, usePlayerStore.getState().currentTrack?.title);
    } catch (err) {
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
      const nowMs = Date.now();
      const dedupeSig = `${trackUri}|${contextUri || ''}`;
      if (dedupeSig === lastPlayUriSig && nowMs - lastPlayUriAt < 450) {
        return false;
      }
      lastPlayUriSig = dedupeSig;
      lastPlayUriAt = nowMs;
      // Mantener el gesto del usuario: desbloquear el <audio> del SDK de forma síncrona (antes de cualquier await)
      spotifyWebPlaybackService.activateAudioElement();

      const myGen = usePlayerStore.getState().nextPlaybackGen();
      transportNavSeq += 1;
      clearPendingNavTimers();
      spotifyWebPlaybackService.markUserSkipIntent();
      if (!userSelectedRemoteDeviceId) {
        spotifyWebPlaybackService.resetSdkSession();
      } else {
        spotifyWebPlaybackService.resetLoopBreaker();
      }
      const targetMeta = findSpotifyTrackMeta(trackUri, localMeta?.track);
      // Desacoplar la cola en cuanto el usuario elige una pista desde Aura Studio
      spotifyQueueDetached = true;
      // Reset inmediato de letras y PositionClock antes de cualquier await ("el último comando gana")
      // Solo resetear letras si la pista elegida es distinta a la que ya está activa en el store
      const prevTrack = usePlayerStore.getState().currentTrack;
      if (prevTrack && prevTrack.sourceType === 'spotify' && prevTrack.spotifyUri && prevTrack.spotifyUri !== trackUri) {
        pushSpotifySessionHistory(prevTrack);
      }
      if (!prevTrack || (prevTrack.spotifyUri !== trackUri && prevTrack.id !== trackUri)) {
        resetLyricsForTrack(trackUri);
      }
      lastPolledUri = trackUri;
      positionClock.syncSeconds(0, false);

      // Aislamiento estricto: si Spotify no está conectado, jamás caer a YouTube
      if (!usePlayerStore.getState().isSpotifyConnected) {
        reportSpotifyPlaybackUnavailable(
          'Conecta tu cuenta de Spotify primero para reproducir canciones de Spotify',
          targetMeta?.title
        );
        return false;
      }

      // Cortar audio local/YouTube anterior inmediatamente para impedir superposición durante el await
      silenceCompetingAudioForSpotify();

      try {
        // Asegurar que el estado Premium del perfil esté cargado antes de decidir SDK / Connect
        if (!hasFetchedProfile) {
          await fetchSpotifyProfileShared();
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        }
        // 1. Distinguir entre URIs de contexto directo (álbum, playlist, artista, podcast) y URIs de pista individual
        const isDirectContextTarget = /^spotify:(?:user:[^:]+:)?(playlist|album|artist|show):/.test(trackUri);
        const candidateContext = isDirectContextTarget
          ? trackUri
          : contextUri === null
            ? null
            : contextUri || catalogSnapshot.activePlaylistUri || catalogSnapshot.contextUri;
        // Spotify solo soporta offset.uri dentro de contextos playlist o album cuando `trackUri` es track/episode
        const usableContext =
          candidateContext && /^spotify:(?:user:[^:]+:)?(playlist|album|artist|show):/.test(candidateContext)
            ? candidateContext
            : null;
        const canUseTrackOffset =
          Boolean(usableContext) &&
          !isDirectContextTarget &&
          /^spotify:(track|episode):/.test(trackUri) &&
          /^spotify:(?:user:[^:]+:)?(playlist|album):/.test(usableContext || '');

        let multiTrackUris: string[] = isDirectContextTarget ? [] : [trackUri];
        if (!usableContext && !isDirectContextTarget) {
          const seenUris = new Set<string>([trackUri]);
          const appendUri = (u?: string) => {
            if (u && u.startsWith('spotify:track:') && !seenUris.has(u) && multiTrackUris.length < 20) {
              seenUris.add(u);
              multiTrackUris.push(u);
            }
          };
          if (fallbackUris && fallbackUris.length > 0) {
            const idx = fallbackUris.indexOf(trackUri);
            (idx >= 0 ? fallbackUris.slice(idx + 1) : fallbackUris).forEach(appendUri);
          }
          // Si sigue siendo 1 sola pista, pedir candidatos reales de Spotify (con límite de 1800 ms)
          // para que Spotify tenga pistas siguientes frescas del mismo género/gustos al acabar la canción o al pulsar Siguiente.
          if (multiTrackUris.length === 1) {
            try {
              const excludeUris = getSessionExcludeUris(trackUri);
              const candPromise = spotifyFetch(
                `/next-candidates?excludeUri=${encodeURIComponent(trackUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(targetMeta?.artist || '')}&title=${encodeURIComponent(targetMeta?.title || '')}`
              )
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null);
              const candData = (await Promise.race([
                candPromise,
                new Promise((resolve) => setTimeout(() => resolve(null), 1800)),
              ])) as { tracks?: Track[] } | null;
              if (candData && Array.isArray(candData.tracks)) {
                candData.tracks.forEach((tr) => appendUri(tr.spotifyUri));
              }
            } catch {
              /* continuar con trackUri */
            }
          }
        }
        const singleTrackUris = multiTrackUris;

        const usingLibrespot = !userSelectedRemoteDeviceId && (await isUsingElectronLibrespot());
        let activeDeviceId: string | null = userSelectedRemoteDeviceId;
        let usedLibrespotDevice = false;

        if (usingLibrespot) {
          // Electron + librespot corriendo: omitir Web Playback SDK (Widevine) y usar "Auralis Studio"
          activeDeviceId = await resolveLibrespotDeviceId(false);
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          usedLibrespotDevice = Boolean(activeDeviceId);
        } else {
          const env = await detectPlaybackEnv({ isSpotifyPremium: catalogSnapshot.isPremium });
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          // Por defecto reproducir SIEMPRE en este mismo Aura Studio (salvo que el usuario
          // haya elegido explícitamente otro dispositivo en el menú de Spotify Connect).
          const canUseSdk =
            !userSelectedRemoteDeviceId &&
            env.hasWidevineDrm &&
            !env.isMobile &&
            (!hasFetchedProfile || catalogSnapshot.isPremium);
          if (canUseSdk) {
            spotifyWebPlaybackService.activateAudioElement();
            activeDeviceId =
              spotifyWebPlaybackService.getDeviceId() ||
              (await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
                onReadyTransfer: (id) => transferSdkDevice(id, false),
              }));
            if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          } else if (!env.hasWidevineDrm) {
            const drmReason = env.isElectron
              ? 'Widevine CDM no disponible en esta compilación de escritorio'
              : 'Navegador sin DRM Widevine';
            usePlayerStore.getState().setSpotifyConnectStatus({ fallbackReason: drmReason });
          }
        }

        // Puente automático infalible (Windows/Linux sin Widevine ni librespot activo):
        // Si no hay dispositivo Spotify Connect disponible en la app y el usuario no eligió uno externo,
        // resolver la pista directamente en YT Music y reproducirla dentro de Aura3d sin bloquear.
        if (!activeDeviceId && !userSelectedRemoteDeviceId && targetMeta) {
          const bridgeRes = await playSpotifyTrackViaYtBridge(targetMeta, {
            reason:
              usePlayerStore.getState().spotifyFallbackReason ||
              'Sin dispositivo Spotify Connect activo · YT Music Bridge',
            queueTracks: localMeta?.queueTracks,
            isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(myGen),
          });
          if (bridgeRes.ok) {
            return true;
          }
        }

        // Si el dispositivo ("Auralis Studio" librespot o SDK) está listo, asegurar transferencia real
        // en servidores de Spotify (`PUT /v1/me/player` con `play: false`) antes de `/play?device_id=...`.
        const stBeforePlay = usePlayerStore.getState();
        if (
          activeDeviceId &&
          (usedLibrespotDevice
            ? stBeforePlay.spotifyActiveDeviceId !== activeDeviceId
            : !spotifyWebPlaybackService.isTransferredOnServer() ||
            stBeforePlay.spotifyActiveDeviceId !== activeDeviceId ||
            stBeforePlay.spotifyConnectMode !== 'sdk')
        ) {
          await transferSdkDevice(activeDeviceId, false);
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          await new Promise((r) => setTimeout(r, 420));
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        }

        lastPlayIntent = {
          trackUri,
          contextUri,
          fallbackUris,
          localMeta,
          at: Date.now(),
          retriedAfterSdkError: false,
        };

        const buildPlayPayload = (): Record<string, unknown> => {
          if (isDirectContextTarget && usableContext) {
            return { context_uri: usableContext };
          }
          if (canUseTrackOffset && usableContext) {
            return { context_uri: usableContext, offset: { uri: trackUri } };
          }
          return { uris: singleTrackUris };
        };

        const sendPlay = (body: Record<string, unknown>) =>
          spotifyFetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(activeDeviceId ? { ...body, device_id: activeDeviceId } : body),
          });

        let res = await sendPlay(buildPlayPayload());

        // Si el contexto de playlist/álbum no aceptó offset, reproducir la pista directa y dejar que Spotify cree su cola
        if (!res.ok && canUseTrackOffset && singleTrackUris.length > 0) {
          res = await sendPlay({ uris: singleTrackUris });
        }
        // Si el SDK devolvió 404 (dispositivo aún despertando), re-transferir UNA vez al SDK de Aura Studio
        // manteniendo siempre el audio dentro de Aura Studio antes de considerar otro dispositivo externo.
        if (!res.ok && res.status === 404 && activeDeviceId) {
          spotifyWebPlaybackService.markTransferredOnServer(false);
          await transferSdkDevice(activeDeviceId, false);
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          await new Promise((r) => setTimeout(r, 450));
          if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
          res = await sendPlay(buildPlayPayload());
        }
        // Último respaldo: si el SDK local no respondió ni tras re-transferir, intentar en otro dispositivo Spotify Connect disponible
        // Respaldo en otro dispositivo SOLO si el usuario eligió uno explícitamente (Spotify Connect).
        // Nunca desviar el audio automáticamente a dispositivos externos.
        if (!res.ok && (res.status === 404 || res.status === 403) && activeDeviceId && userSelectedRemoteDeviceId) {
          res = await spotifyFetch('/play', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...buildPlayPayload(), exclude_device_id: activeDeviceId }),
          });
        }
        if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;

        if (res.ok) {
          const okData = await res.json().catch(() => ({}));
          if (!okData?.restricted) {
            remotePlaying = true;
            pauseLocalAndYouTubeForSpotify();
            const usedSdk =
              !usedLibrespotDevice &&
              Boolean(activeDeviceId && (!okData?.deviceId || okData.deviceId === activeDeviceId));
            usePlayerStore.getState().setSpotifyConnectStatus({
              mode: usedSdk ? 'sdk' : 'remote',
              deviceId:
                okData?.deviceId ||
                activeDeviceId ||
                usePlayerStore.getState().spotifyActiveDeviceId,
              deviceName: usedLibrespotDevice
                ? LIBRESPOT_DEVICE_NAME
                : usedSdk
                  ? spotifyWebPlaybackService.getDeviceName()
                  : okData?.deviceName ||
                  usePlayerStore.getState().spotifyActiveDeviceName ||
                  'Spotify Connect',
              fallbackReason: null,
            });
            usePlayerStore.getState().setAudioError(null);
            if (targetMeta) {
              const normalizedTarget: Track = {
                ...targetMeta,
                coverUrl: resolveSpotifyCover(targetMeta),
                sourceType: 'spotify',
              };
              usePlayerStore.setState({
                currentTrack: normalizedTarget,
                activeSource: 'spotify',
                isPlaying: true,
                hasStarted: true,
                isSpotifyYouTubeFallback: false,
                activePlaybackBackend: 'spotify-sdk',
                playbackStatus: 'playing',
                playbackMessage: `Spotify (${usedSdk ? 'Aura Studio' : okData?.deviceName || 'Connect'}): ${normalizedTarget.title}`,
              });
            }
            // Sincronizar directamente con la cola nativa de Spotify (sin crear colas sintéticas)
            spotifyQueueDetached = false;
            setTimeout(() => {
              void pollCurrentTrack(true);
            }, 350);
            setTimeout(() => {
              void fetchSpotifyQueueShared(true, true);
            }, 720);
            // Si fue una pista suelta (sin playlist/álbum), encolar 2 pistas relacionadas reales en Spotify
            // si su cola nativa está vacía, para que pulsar "Siguiente" funcione al primer clic sin 403.
            if (!usableContext && targetMeta?.artist) {
              const seedArtist = targetMeta.artist;
              const seedTitle = targetMeta.title;
              setTimeout(() => {
                if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return;
                void (async () => {
                  try {
                    const excludeUris = getSessionExcludeUris(trackUri);
                    const cRes = await spotifyFetch(
                      `/next-candidates?excludeUri=${encodeURIComponent(trackUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(seedArtist)}&title=${encodeURIComponent(seedTitle)}`
                    );
                    if (!cRes.ok) return;
                    const cData = (await cRes.json().catch(() => ({}))) as { tracks?: Track[] };
                    const candidates = Array.isArray(cData.tracks) ? cData.tracks : [];
                    if (candidates.length === 0) return;
                    // Solo encolar si la cola visible de Spotify tiene <= 1 pista
                    const curSpotifyQueue = catalogSnapshot.queueTracks.filter(
                      (q) => q.spotifyUri && q.spotifyUri !== trackUri
                    );
                    if (curSpotifyQueue.length > 0) return;
                    for (const cand of candidates.slice(0, 2)) {
                      if (!cand.spotifyUri) continue;
                      await spotifyFetch('/queue/add', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ uri: cand.spotifyUri }),
                      }).catch(() => undefined);
                    }
                    void fetchSpotifyQueueShared(true, true);
                  } catch {
                    /* ignorar fallo no crítico de pre-encolado */
                  }
                })();
              }, 1100);
            }
            return true;
          }

          if (targetMeta) {
            const bridgeRes = await playSpotifyTrackViaYtBridge(targetMeta, {
              reason: okData?.premiumRequired
                ? 'Cuenta Spotify gratuita · YT Music Bridge'
                : 'Audio directo · YT Music Bridge',
              queueTracks: localMeta?.queueTracks,
              isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(myGen),
            });
            if (bridgeRes.ok) return true;
          }
          const restrictedReason = okData?.premiumRequired
            ? 'Tu cuenta Spotify es gratuita (Spotify Connect y Aura Studio requieren Spotify Premium)'
            : 'Reconecta tu cuenta Spotify para habilitar el permiso de streaming';
          reportSpotifyPlaybackUnavailable(restrictedReason, targetMeta?.title);
          return false;
        }

        const errData = await res.json().catch(() => ({}));
        if (targetMeta && (res.status === 404 || res.status === 403 || res.status >= 500)) {
          const bridgeRes = await playSpotifyTrackViaYtBridge(targetMeta, {
            reason:
              res.status === 404
                ? 'Sin dispositivo Spotify Connect activo · YT Music Bridge'
                : 'Audio directo · YT Music Bridge',
            queueTracks: localMeta?.queueTracks,
            isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(myGen),
          });
          if (bridgeRes.ok) return true;
        }
        const reason =
          spotifyWebPlaybackService.getFailureReason() ||
          (res.status === 404
            ? 'No hay ningún dispositivo Spotify Connect activo. Pulsa «Activar Aura Studio» o abre Spotify en tu celular.'
            : !catalogSnapshot.isPremium
              ? 'Spotify Connect requiere cuenta Spotify Premium'
              : `Spotify API devolvió ${res.status}`);
        console.warn('[Spotify Play URI] Rejected:', res.status, errData);
        reportSpotifyPlaybackUnavailable(reason, targetMeta?.title);
        return false;
      } catch (err) {
        if (!usePlayerStore.getState().isPlaybackGenCurrent(myGen)) return false;
        reportTransportError('Play URI', err);
        return false;
      }
    },
    [pollCurrentTrack, reportTransportError, fetchSdkAccessToken, transferSdkDevice]
  );

  const pause = useCallback(async () => {
    const st = usePlayerStore.getState();
    positionClock.syncSeconds(positionClock.nowSeconds(), false);

    // Reflejar la pausa inmediatamente en la UI
    usePlayerStore.setState({ isPlaying: false });
    if (st.isSpotifyYouTubeFallback) {
      if (st.currentTrack?.isIframePlayback) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
        }
      } else {
        audioEngine.pause();
      }
      return;
    }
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
    const myNavSeq = ++transportNavSeq;
    clearPendingNavTimers();
    spotifyWebPlaybackService.markUserSkipIntent();
    try {
      const st = usePlayerStore.getState();
      const curUri = st.currentTrack?.spotifyUri || '';
      if (st.currentTrack?.sourceType === 'spotify' && curUri) {
        pushSpotifySessionHistory(st.currentTrack);
      }

      if (st.isSpotifyYouTubeFallback) {
        const pool =
          st.queue.length > 1
            ? st.queue
            : catalogSnapshot.playlistTracks.length > 1
              ? catalogSnapshot.playlistTracks
              : catalogSnapshot.albumTracks.length > 1
                ? catalogSnapshot.albumTracks
                : catalogSnapshot.queueTracks;
        const curIdx = pool.findIndex((t) => (t.spotifyUri || t.id) === curUri);
        const nextTrack =
          curIdx >= 0 && curIdx + 1 < pool.length
            ? pool[curIdx + 1]
            : pool.find((t) => (t.spotifyUri || t.id) !== curUri) || null;
        if (nextTrack?.spotifyUri) {
          await playUri(nextTrack.spotifyUri, null, undefined, {
            track: nextTrack,
            queueTracks: pool,
          });
          return;
        }
        const excludeUris = getSessionExcludeUris(curUri);
        const candRes = await spotifyFetch(
          `/next-candidates?excludeUri=${encodeURIComponent(curUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(st.currentTrack?.artist || '')}&title=${encodeURIComponent(st.currentTrack?.title || '')}`,
          undefined,
          { bypassBackoff: true }
        ).catch(() => null);
        if (candRes?.ok) {
          const candData = (await candRes.json().catch(() => ({}))) as { tracks?: Track[] };
          const list = Array.isArray(candData.tracks) ? candData.tracks : [];
          if (list[0]?.spotifyUri) {
            await playUri(list[0].spotifyUri, null, undefined, {
              track: list[0],
              queueTracks: list,
            });
          }
        }
        return;
      }
      const activeDevId =
        userSelectedRemoteDeviceId ||
        spotifyWebPlaybackService.getDeviceId() ||
        st.spotifyActiveDeviceId ||
        undefined;
      spotifyQueueDetached = false;
      lastPolledUri = '';

      // 1) Si el SDK nativo está activo, intentar salto directo en el SDK
      let handled = false;
      if (
        !userSelectedRemoteDeviceId &&
        spotifyWebPlaybackService.isReady() &&
        st.spotifyConnectMode === 'sdk'
      ) {
        handled = await spotifyWebPlaybackService.nextTrack();
      }
      if (myNavSeq !== transportNavSeq) return;

      // 2) Si no se manejó vía SDK, enviar POST /api/spotify/next CON device_id y verificar `data.success` real
      if (!handled) {
        const res = await spotifyFetch(
          '/next',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(activeDevId ? { device_id: activeDevId } : {}),
          },
          { bypassBackoff: true }
        );
        if (myNavSeq !== transportNavSeq) return;
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            restricted?: boolean;
            reason?: string;
          };
          handled = data.success !== false && !data.restricted;
        }
      }

      const advanceViaFallback = async (): Promise<void> => {
        if (myNavSeq !== transportNavSeq) return;
        const nextFromQueue = catalogSnapshot.queueTracks.find(
          (q) => q.spotifyUri && q.spotifyUri !== curUri
        );
        if (nextFromQueue?.spotifyUri) {
          await playUri(nextFromQueue.spotifyUri, null, undefined, { track: nextFromQueue });
          return;
        }
        const excludeUris = getSessionExcludeUris(curUri);
        const candRes = await spotifyFetch(
          `/next-candidates?excludeUri=${encodeURIComponent(curUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(st.currentTrack?.artist || '')}&title=${encodeURIComponent(st.currentTrack?.title || '')}`,
          undefined,
          { bypassBackoff: true }
        ).catch(() => null);
        if (myNavSeq !== transportNavSeq) return;
        if (candRes?.ok) {
          const candData = (await candRes.json().catch(() => ({}))) as { tracks?: Track[] };
          const firstCand = Array.isArray(candData.tracks) ? candData.tracks[0] : null;
          if (firstCand?.spotifyUri) {
            const restUris = (candData.tracks || [])
              .map((t) => t.spotifyUri)
              .filter((u): u is string => Boolean(u));
            await playUri(firstCand.spotifyUri, null, restUris, { track: firstCand });
          }
        }
      };

      // 3) Recuperación estilo Square: si Spotify restringió `skipping_next`, avanzar de inmediato
      // (nunca reemplazar la cola cuando DJ Fabi está gestionando Spotify).
      const isDjActive = isSpotifyDjContext(
        catalogSnapshot.contextUri,
        catalogSnapshot.contextName
      );
      if (!handled) {
        if (!isDjActive) {
          await advanceViaFallback();
        }
        return;
      }

      remotePlaying = true;
      pauseLocalAndYouTubeForSpotify();
      // Verificar tras 520 ms que Spotify realmente cambió de canción (solo si no hubo otro clic más reciente).
      scheduleNavTimer(() => {
        if (myNavSeq !== transportNavSeq) return;
        void (async () => {
          await pollCurrentTrack(true);
          if (myNavSeq !== transportNavSeq) return;
          void fetchSpotifyQueueShared(true, true);
          const afterUri = usePlayerStore.getState().currentTrack?.spotifyUri || '';
          if (!isDjActive && curUri && afterUri === curUri) {
            await advanceViaFallback();
          }
        })();
      }, 520);
      scheduleNavTimer(() => {
        if (myNavSeq !== transportNavSeq) return;
        void pollCurrentTrack(true);
        void fetchSpotifyQueueShared(true, true);
      }, 1250);
    } catch (err) {
      reportTransportError('Next', err);
    }
  }, [pollCurrentTrack, reportTransportError, playUri]);

  const seek = useCallback(
    async (positionMs: number) => {
      try {
        const clampedMs = Math.max(0, Math.round(positionMs));
        const targetSec = clampedMs / 1000;
        const stNow = usePlayerStore.getState();
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
        lastSeekAtMs = nowPerf;
        lastSeekTargetSec = targetSec;
        lastSeekGuardUntilMs = nowPerf + 2400;
        feedPlaybackClock(
          targetSec,
          stNow.isPlaying,
          true,
          1,
          SPOTIFY_CONNECT_EXTRAPOLATION_MS
        );
        const dur = stNow.duration || stNow.currentTrack?.duration || 0;
        usePlaybackClockStore.getState().syncClock(targetSec, dur);
        stNow.setCurrentTime(targetSec);
        if (stNow.isSpotifyYouTubeFallback) {
          if (stNow.currentTrack?.isIframePlayback) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: { seconds: targetSec } }));
            }
          } else {
            audioEngine.seek(targetSec);
          }
          return;
        }
        if (
          !userSelectedRemoteDeviceId &&
          stNow.spotifyConnectMode === 'sdk' &&
          spotifyWebPlaybackService.isReady()
        ) {
          const sdkSeeked = await spotifyWebPlaybackService.seek(clampedMs);
          if (sdkSeeked) return;
        }
        const activeDeviceId =
          userSelectedRemoteDeviceId || usePlayerStore.getState().spotifyActiveDeviceId;
        const sendSeek = (withDeviceId: boolean) =>
          spotifyFetch(
            '/seek',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                position_ms: clampedMs,
                ...(withDeviceId && activeDeviceId ? { device_id: activeDeviceId } : {}),
              }),
            },
            { bypassBackoff: true }
          );

        let res: Response;
        try {
          res = await sendSeek(true);
        } catch {
          // Reintento único automático si el servidor local estaba reiniciando (ERR_CONNECTION_REFUSED/RESET)
          await new Promise((r) => setTimeout(r, 650));
          res = await sendSeek(true);
        }
        if (!res.ok && res.status === 404 && activeDeviceId) {
          res = await sendSeek(false);
        }
        if (res.ok) {
          const body = await res.json().catch(() => null);
          if (body && body.success === false && activeDeviceId) {
            res = await sendSeek(false);
          }
          setTimeout(() => void pollCurrentTrack(true), 450);
        }
      } catch (err) {
        reportTransportError('Seek', err);
      }
    },
    [pollCurrentTrack, reportTransportError]
  );

  const previous = useCallback(async () => {
    const myNavSeq = ++transportNavSeq;
    clearPendingNavTimers();
    spotifyWebPlaybackService.markUserSkipIntent();
    try {
      const st = usePlayerStore.getState();
      // Comportamiento nativo Spotify/Square: si pasaron > 3 s, reiniciar la pista actual en 0:00
      const livePosSec = Math.max(
        positionClock.nowSeconds(),
        usePlaybackClockStore.getState().currentTime || 0,
        st.currentTime || 0
      );
      if (livePosSec > 3) {
        await seek(0);
        return;
      }

      if (st.isSpotifyYouTubeFallback) {
        const curUriPrev = st.currentTrack?.spotifyUri || st.currentTrack?.id || '';
        while (spotifySessionHistory.length > 0) {
          const popped = spotifySessionHistory.pop();
          if (popped?.spotifyUri && popped.spotifyUri !== curUriPrev) {
            await playUri(popped.spotifyUri, null, undefined, { track: popped });
            return;
          }
        }
        const pool =
          st.queue.length > 1
            ? st.queue
            : catalogSnapshot.playlistTracks.length > 1
              ? catalogSnapshot.playlistTracks
              : catalogSnapshot.albumTracks.length > 1
                ? catalogSnapshot.albumTracks
                : catalogSnapshot.queueTracks;
        const curIdx = pool.findIndex((t) => (t.spotifyUri || t.id) === curUriPrev);
        if (curIdx > 0 && pool[curIdx - 1]?.spotifyUri) {
          await playUri(pool[curIdx - 1].spotifyUri!, null, undefined, {
            track: pool[curIdx - 1],
            queueTracks: pool,
          });
          return;
        }
        await seek(0);
        return;
      }

      const activeDevId =
        userSelectedRemoteDeviceId ||
        spotifyWebPlaybackService.getDeviceId() ||
        st.spotifyActiveDeviceId ||
        undefined;
      spotifyQueueDetached = false;
      lastPolledUri = '';
      let handled = false;
      if (
        !userSelectedRemoteDeviceId &&
        spotifyWebPlaybackService.isReady() &&
        st.spotifyConnectMode === 'sdk'
      ) {
        handled = await spotifyWebPlaybackService.previousTrack();
      }
      if (myNavSeq !== transportNavSeq) return;
      if (!handled) {
        const res = await spotifyFetch(
          '/previous',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(activeDevId ? { device_id: activeDevId } : {}),
          },
          { bypassBackoff: true }
        );
        if (myNavSeq !== transportNavSeq) return;
        if (res.ok) {
          const data = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            restricted?: boolean;
          };
          handled = data.success !== false && !data.restricted;
        }
      }
      const curUriPrev = st.currentTrack?.spotifyUri || '';
      const goBackViaHistory = async (): Promise<boolean> => {
        if (myNavSeq !== transportNavSeq) return false;
        while (spotifySessionHistory.length > 0) {
          const popped = spotifySessionHistory.pop();
          if (popped?.spotifyUri && popped.spotifyUri !== curUriPrev) {
            await playUri(popped.spotifyUri, null, undefined, { track: popped });
            return true;
          }
        }
        const prevRecent = catalogSnapshot.recentTracks.find(
          (r) => r.spotifyUri && r.spotifyUri !== curUriPrev
        );
        if (prevRecent?.spotifyUri) {
          await playUri(prevRecent.spotifyUri, null, undefined, { track: prevRecent });
          return true;
        }
        return false;
      };

      if (handled) {
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        scheduleNavTimer(() => {
          if (myNavSeq !== transportNavSeq) return;
          void (async () => {
            await pollCurrentTrack(true);
            if (myNavSeq !== transportNavSeq) return;
            void fetchSpotifyQueueShared(true, true);
            const afterUri = usePlayerStore.getState().currentTrack?.spotifyUri || '';
            if (curUriPrev && afterUri === curUriPrev) {
              await goBackViaHistory();
            }
          })();
        }, 520);
        scheduleNavTimer(() => {
          if (myNavSeq !== transportNavSeq) return;
          void pollCurrentTrack(true);
          void fetchSpotifyQueueShared(true, true);
        }, 1250);
      } else {
        const moved = await goBackViaHistory();
        if (moved) return;
        // Si no hay anterior, reiniciar en 0:00 sin error
        await seek(0);
      }
    } catch (err) {
      reportTransportError('Previous', err);
    }
  }, [pollCurrentTrack, reportTransportError, playUri, seek]);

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
      try {
        silenceCompetingAudioForSpotify();
        if (!hasFetchedProfile) {
          await fetchSpotifyProfileShared();
        }
        const usingLibrespot = await isUsingElectronLibrespot();
        let deviceId: string | null = null;
        if (usingLibrespot) {
          deviceId = await resolveLibrespotDeviceId(false);
        } else {
          spotifyWebPlaybackService.activateAudioElement();
          deviceId = spotifyWebPlaybackService.getDeviceId();
          if (!deviceId && catalogSnapshot.isPremium) {
            deviceId = await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
              onReadyTransfer: transferSdkDevice,
            });
          }
        }
        if (
          deviceId &&
          (usingLibrespot
            ? usePlayerStore.getState().spotifyActiveDeviceId !== deviceId
            : !spotifyWebPlaybackService.isTransferredOnServer() ||
            usePlayerStore.getState().spotifyActiveDeviceId !== deviceId)
        ) {
          await transferSdkDevice(deviceId, false);
          await new Promise((r) => setTimeout(r, 380));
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
          const albumIdMatch = albumUri.replace(/^spotify:album:/, '');
          const firstAlbumTrack =
            catalogSnapshot.activeAlbumId === albumIdMatch && catalogSnapshot.albumTracks.length > 0
              ? catalogSnapshot.albumTracks[0]
              : null;
          if (firstAlbumTrack && (res.status === 404 || res.status === 403)) {
            const bridgeGen = usePlayerStore.getState().nextPlaybackGen();
            const bridged = await playSpotifyTrackViaYtBridge(firstAlbumTrack, {
              reason: 'Sin dispositivo Spotify Connect activo · YT Music Bridge',
              queueTracks: catalogSnapshot.albumTracks,
              isCurrentGen: () => usePlayerStore.getState().isPlaybackGenCurrent(bridgeGen),
            });
            if (bridged.ok) return true;
          }
          reportSpotifyPlaybackUnavailable(
            spotifyWebPlaybackService.getFailureReason() ||
            (res.status === 404
              ? 'No hay dispositivo Spotify Connect activo. Pulsa «Activar Aura Studio» o abre Spotify en tu celular.'
              : `Spotify API devolvió ${res.status}`)
          );
          return false;
        }
        const data = (await res.json().catch(() => ({}))) as {
          restricted?: boolean;
          premiumRequired?: boolean;
          deviceId?: string | null;
          deviceName?: string | null;
        };
        if (data?.restricted) {
          reportSpotifyPlaybackUnavailable(
            data.premiumRequired
              ? 'Spotify Premium requerido para reproducir álbumes por Spotify Connect'
              : 'Reconecta tu cuenta Spotify para habilitar permisos de streaming'
          );
          return false;
        }
        remotePlaying = true;
        pauseLocalAndYouTubeForSpotify();
        const usedSdk = Boolean(deviceId && (!data?.deviceId || data.deviceId === deviceId));
        usePlayerStore.getState().setSpotifyConnectStatus({
          mode: usedSdk ? 'sdk' : 'remote',
          deviceId: data?.deviceId || deviceId || usePlayerStore.getState().spotifyActiveDeviceId,
          deviceName: usedSdk
            ? spotifyWebPlaybackService.getDeviceName()
            : data?.deviceName || usePlayerStore.getState().spotifyActiveDeviceName || 'Spotify Connect',
          fallbackReason: null,
        });
        setTimeout(() => {
          void pollCurrentTrack(true);
          void fetchSpotifyQueueShared(true);
        }, 420);
        return true;
      } catch (err) {
        reportTransportError('Play Album', err);
        return false;
      }
    },
    [fetchSdkAccessToken, pollCurrentTrack, reportTransportError, transferSdkDevice]
  );

  const playSpotifyDJ = useCallback(async (): Promise<boolean> => {
    spotifyQueueDetached = false;
    try {
      silenceCompetingAudioForSpotify();
      if (!hasFetchedProfile) {
        await fetchSpotifyProfileShared();
      }
      spotifyWebPlaybackService.activateAudioElement();
      const canUseSdk = !hasFetchedProfile || catalogSnapshot.isPremium;
      const activeDeviceId =
        spotifyWebPlaybackService.getDeviceId() ||
        (canUseSdk
          ? await spotifyWebPlaybackService.ensureConnected(fetchSdkAccessToken, {
            onReadyTransfer: (id) => transferSdkDevice(id, false),
          })
          : null);

      if (
        activeDeviceId &&
        (!spotifyWebPlaybackService.isTransferredOnServer() ||
          usePlayerStore.getState().spotifyActiveDeviceId !== activeDeviceId)
      ) {
        await transferSdkDevice(activeDeviceId, false);
        await new Promise((r) => setTimeout(r, 380));
      }

      const res = await spotifyFetch(
        '/play',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            activeDeviceId
              ? { context_uri: SPOTIFY_AI_DJ_URI, device_id: activeDeviceId }
              : { context_uri: SPOTIFY_AI_DJ_URI }
          ),
        },
        { bypassBackoff: true }
      );
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          restricted?: boolean;
          premiumRequired?: boolean;
          deviceId?: string | null;
          deviceName?: string | null;
        };
        if (!data?.restricted) {
          remotePlaying = true;
          const activeCur = usePlayerStore.getState().currentTrack;
          const djOnly = activeCur?.sourceType === 'spotify' ? [activeCur] : [];
          emitCatalogUpdate({
            contextUri: SPOTIFY_AI_DJ_URI,
            queueTracks: djOnly,
            queueSource: 'dj',
          });
          usePlayerStore.getState().setPlatformSessionQueue('spotify', djOnly, 0);
          pauseLocalAndYouTubeForSpotify();
          const usedSdk = Boolean(activeDeviceId && (!data?.deviceId || data.deviceId === activeDeviceId));
          usePlayerStore.getState().setSpotifyConnectStatus({
            mode: usedSdk ? 'sdk' : 'remote',
            deviceId: data?.deviceId || activeDeviceId || usePlayerStore.getState().spotifyActiveDeviceId,
            deviceName: usedSdk
              ? spotifyWebPlaybackService.getDeviceName()
              : data?.deviceName || usePlayerStore.getState().spotifyActiveDeviceName || 'Spotify Connect',
            fallbackReason: null,
          });
          setTimeout(() => {
            void pollCurrentTrack(true);
            void fetchSpotifyQueueShared(true, true);
          }, 380);
          return true;
        }
        reportSpotifyPlaybackUnavailable(
          data.premiumRequired
            ? 'DJ de Spotify requiere Spotify Premium'
            : 'Reconecta tu cuenta Spotify para iniciar DJ'
        );
        return false;
      }
      // Respaldo inteligente si Spotify AI DJ no está habilitado en el país:
      // pedir recomendaciones frescas basadas en el género/gustos (excluyendo canciones recién escuchadas).
      const seedTrack = usePlayerStore.getState().currentTrack?.sourceType === 'spotify'
        ? usePlayerStore.getState().currentTrack
        : catalogSnapshot.recentTracks[0] || null;
      if (seedTrack?.spotifyUri) {
        const excludeUris = getSessionExcludeUris(seedTrack.spotifyUri);
        const candRes = await spotifyFetch(
          `/next-candidates?excludeUri=${encodeURIComponent(seedTrack.spotifyUri)}&excludeUris=${encodeURIComponent(excludeUris.join(','))}&artist=${encodeURIComponent(seedTrack.artist || '')}&title=${encodeURIComponent(seedTrack.title || '')}`,
          undefined,
          { bypassBackoff: true }
        ).catch(() => null);
        if (candRes?.ok) {
          const candData = (await candRes.json().catch(() => ({}))) as { tracks?: Track[] };
          const freshList = Array.isArray(candData.tracks) ? candData.tracks : [];
          const firstFresh = freshList.find((t) => Boolean(t?.spotifyUri));
          if (firstFresh?.spotifyUri) {
            const allFreshUris = freshList
              .map((t) => t.spotifyUri)
              .filter((u): u is string => Boolean(u));
            return await playUri(firstFresh.spotifyUri, null, allFreshUris, { track: firstFresh });
          }
        }
        return await playUri(seedTrack.spotifyUri, null, undefined, { track: seedTrack });
      }
      reportSpotifyPlaybackUnavailable(
        spotifyWebPlaybackService.getFailureReason() ||
        'No hay un dispositivo Spotify Connect activo para iniciar DJ'
      );
      return false;
    } catch (err) {
      reportTransportError('DJ', err);
      return false;
    }
  }, [fetchSdkAccessToken, pollCurrentTrack, reportTransportError, transferSdkDevice, playUri]);

  const setSpotifyShuffle = useCallback(
    async (state: boolean) => {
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
        } else {
          lastLikedFetchAt = 0;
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

  const searchSpotifyTracks = useCallback(async (query: string, limit = 20): Promise<Track[]> => {
    const q = query.trim();
    if (!q || q.length < 2 || !usePlayerStore.getState().isSpotifyConnected) return [];
    const safeLimit = Math.min(25, Math.max(1, limit));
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
      limit = 20,
      signal?: AbortSignal
    ): Promise<{
      tracks: Track[];
      albums: SpotifyAlbumSummary[];
      playlists: SpotifyPlaylistSummary[];
      artists: SpotifyArtistSummary[];
    }> => {
      const q = query.trim();
      const empty = { tracks: [], albums: [], playlists: [], artists: [] };
      if (!q || q.length < 2 || !usePlayerStore.getState().isSpotifyConnected || signal?.aborted) {
        return empty;
      }
      const safeLimit = Math.min(25, Math.max(1, limit));
      const cacheKey = `${q.toLowerCase()}|${safeLimit}`;
      const cached = spotifyCatalogSearchCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < SPOTIFY_SEARCH_CACHE_TTL_MS) {
        return cached.data;
      }

      const reqCtrl = new AbortController();
      const onParentAbort = () => reqCtrl.abort();
      if (signal) {
        if (signal.aborted) return empty;
        signal.addEventListener('abort', onParentAbort, { once: true });
      }
      const timeoutId = setTimeout(() => reqCtrl.abort(), SPOTIFY_SEARCH_TIMEOUT_MS);

      try {
        const res = await spotifyFetch(
          `/search?q=${encodeURIComponent(q)}&type=track,album,playlist,artist&limit=${safeLimit}`,
          { signal: reqCtrl.signal },
          { bypassBackoff: true }
        );
        if (!res.ok || reqCtrl.signal.aborted) return empty;
        const data = await res.json();
        if (reqCtrl.signal.aborted) return empty;
        const rawTracks: Record<string, unknown>[] = Array.isArray(data?.tracks) ? data.tracks : [];
        const tracks = rawTracks
          .map(normalizeServerSpotifyTrack)
          .filter((t): t is Track => Boolean(t));
        const albums: SpotifyAlbumSummary[] = Array.isArray(data?.albums) ? data.albums : [];
        const playlists: SpotifyPlaylistSummary[] = Array.isArray(data?.playlists) ? data.playlists : [];
        const artists: SpotifyArtistSummary[] = Array.isArray(data?.artists) ? data.artists : [];
        const result = { tracks, albums, playlists, artists };
        if (spotifyCatalogSearchCache.size >= 60) {
          const oldest = spotifyCatalogSearchCache.keys().next().value;
          if (oldest !== undefined) spotifyCatalogSearchCache.delete(oldest);
        }
        spotifyCatalogSearchCache.set(cacheKey, { ts: Date.now(), data: result });
        return result;
      } catch {
        return empty;
      } finally {
        clearTimeout(timeoutId);
        signal?.removeEventListener('abort', onParentAbort);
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

  const addToSpotifyQueue = useCallback(async (trackUri: string): Promise<boolean> => {
    if (!trackUri || !trackUri.startsWith('spotify:track:')) return false;
    try {
      const res = await spotifyFetch('/queue/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uri: trackUri }),
      });
      if (res.ok) {
        setTimeout(() => void fetchSpotifyQueueShared(true, true), 350);
        return true;
      }
    } catch {
      /* ignorar */
    }
    return false;
  }, []);

  return {
    isSpotifyConnected,
    isSpotifyPremium: catalog.isPremium,
    spotifyProfileName: catalog.profileName,
    spotifyProfileImage: catalog.profileImage,
    isLoading,
    error,
    spotifyQueue: catalog.queueTracks,
    spotifyQueueSource: catalog.queueSource,
    spotifyContextUri: catalog.contextUri,
    spotifyContextName: catalog.contextName,
    isSpotifyDjActive: isSpotifyDjContext(catalog.contextUri, catalog.contextName),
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
    spotifyLikedTracks: catalog.likedTracks,
    spotifyLikedTracksTotal: catalog.likedTracksTotal,
    isLoadingSpotifyLikedTracks: catalog.isLoadingLikedTracks,
    spotifySavedTrackIds: catalog.savedTrackIds,
    mixMonographEnabled: catalog.mixMonographEnabled,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    playSpotifyAlbum,
    playSpotifyDJ,
    setSpotifyShuffle,
    setSpotifyRepeat,
    addToSpotifyQueue,
    checkSpotifySaved,
    toggleSpotifySaved,
    searchSpotifyTracks,
    searchSpotifyCatalog,
    setMixMonographEnabled,
    refreshSpotifyQueue: refreshSpotifyQueueStable,
    refreshSpotifyPlaylists: refreshSpotifyPlaylistsStable,
    refreshSpotifyAlbums: refreshSpotifyAlbumsStable,
    refreshSpotifyRecent: refreshSpotifyRecentStable,
    refreshSpotifyLikedTracks: refreshSpotifyLikedTracksStable,
    connectSpotify,
    disconnectSpotify,
    fetchSpotifyDevices,
    transferToAuraStudio,
    transferToDevice,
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

/**
 * Variante sin suscripción a `catalogSnapshot`: ideal para `App`, `ProgressBar` y atajos de teclado
 * para que los refrescos de playlists/cola/recientes de Spotify no disparen re-renders innecesarios.
 */
export const useSpotifyActions = () => useSpotifyPlayer({ subscribeCatalog: false });
