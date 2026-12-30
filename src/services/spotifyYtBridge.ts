/**
 * spotifyYtBridge — Puente automático e infalible de Spotify → YouTube Music.
 *
 * Cuando Electron (Windows/Linux) no tiene Widevine CDM ni `librespot` activo, o cuando
 * Spotify devuelve `404 No active device` / error DRM, este servicio resuelve la pista de
 * Spotify (`título + artista + duración`) en el motor de YouTube Music de Aura3d y la
 * reproduce de inmediato dentro del motor de audio nativo (EQ de 10 bandas, letras sincronizadas,
 * portada HD, cola y playlists de Spotify intactas).
 */

import { audioEngine, buildRefreshStreamUrl } from './audioEngine';
import { resolveBackendBaseUrl } from './desktopBridge';
import { positionClock } from './playbackClock';
import { resetLyricsForTrack } from './lyrics/lyricsSyncBus';
import { spotifyWebPlaybackService } from './spotifyWebPlaybackService';
import { resolveSavedTrackCandidate } from '../utils/savedTrackPlayback';
import { isAbort } from '../utils/isAbort';
import { STREAM_START_TIMEOUT_MS, startWithTimeout } from './youtubeLoad';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

interface CacheEntry {
  videoId: string;
  ts: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 200;
const resolvedBridgeCache = new Map<string, CacheEntry>();

function buildTrackKeys(track: Pick<Track, 'id' | 'spotifyUri' | 'artist' | 'title'>): string[] {
  const keys: string[] = [];
  if (track.spotifyUri) keys.push(`uri:${track.spotifyUri}`);
  if (track.id) keys.push(`id:${track.id}`);
  const artist = (track.artist || '').trim().toLowerCase();
  const title = (track.title || '').trim().toLowerCase();
  if (title) keys.push(`q:${artist}::${title}`);
  return keys;
}

function readCache(keys: string[]): string | null {
  const now = Date.now();
  for (const k of keys) {
    const entry = resolvedBridgeCache.get(k);
    if (entry && now - entry.ts < CACHE_TTL_MS) {
      return entry.videoId;
    }
    if (entry) resolvedBridgeCache.delete(k);
  }
  return null;
}

function writeCache(keys: string[], videoId: string): void {
  const ts = Date.now();
  for (const k of keys) {
    if (resolvedBridgeCache.size >= CACHE_MAX) {
      const oldest = resolvedBridgeCache.keys().next().value;
      if (oldest) resolvedBridgeCache.delete(oldest);
    }
    resolvedBridgeCache.set(k, { videoId, ts });
  }
}

export function clearSpotifyYtBridgeCache(): void {
  resolvedBridgeCache.clear();
}

export interface ResolveBridgeOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  fallbackResolve?: (track: Track) => Promise<string | null>;
}

/**
 * Resuelve una pista de Spotify a un `youtubeId` de YouTube Music usando `título + artista + duración`.
 */
export async function resolveSpotifyTrackToYouTubeId(
  track: Track,
  opts: ResolveBridgeOptions = {}
): Promise<string | null> {
  if (!track?.title?.trim()) return null;
  if (track.youtubeId && /^[a-zA-Z0-9_-]{8,20}$/.test(track.youtubeId)) {
    return track.youtubeId;
  }

  const keys = buildTrackKeys(track);
  const cached = readCache(keys);
  if (cached) return cached;

  const fetchFn = opts.fetchImpl ?? fetch;
  const baseUrl = resolveBackendBaseUrl();
  const params = new URLSearchParams({
    artist: track.artist || '',
    title: track.title,
  });
  if (track.duration && Number.isFinite(track.duration) && track.duration > 0) {
    params.set('duration', String(Math.round(track.duration)));
  }

  try {
    const res = await fetchFn(`${baseUrl}/api/music/resolve-track?${params.toString()}`, {
      signal: opts.signal,
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { youtubeId?: string };
      const vid = typeof data?.youtubeId === 'string' ? data.youtubeId.trim() : '';
      if (vid && /^[a-zA-Z0-9_-]{8,20}$/.test(vid)) {
        writeCache(keys, vid);
        return vid;
      }
    }
  } catch (err) {
    if (isAbort(err)) return null;
  }

  // Respaldo con resolvedor local de candidatos
  try {
    const fallbackVid = opts.fallbackResolve
      ? await opts.fallbackResolve(track)
      : (await resolveSavedTrackCandidate(track, { signal: opts.signal }))?.id || null;
    if (fallbackVid && /^[a-zA-Z0-9_-]{8,20}$/.test(fallbackVid)) {
      writeCache(keys, fallbackVid);
      return fallbackVid;
    }
  } catch {
    /* ignorar */
  }

  return null;
}

export interface PlayBridgeOptions {
  reason?: string;
  queueTracks?: Track[];
  isCurrentGen?: () => boolean;
  resolveVideoId?: (track: Track) => Promise<string | null>;
  startStreamFn?: (url: string) => Promise<void>;
  baseUrl?: string;
}

export interface PlayBridgeResult {
  ok: boolean;
  videoId?: string;
  mode?: 'native' | 'iframe';
  error?: string;
}

/**
 * Reproduce una pista de Spotify inmediatamente mediante el motor nativo de YouTube Music
 * manteniendo intactos la metadata, portada HD, cola, playlists de Spotify, EQ y letras.
 */
export async function playSpotifyTrackViaYtBridge(
  track: Track,
  options: PlayBridgeOptions = {}
): Promise<PlayBridgeResult> {
  const isStillCurrent = options.isCurrentGen ?? (() => true);
  const canonicalId = track.spotifyUri || track.id;
  const reason = options.reason?.trim() || 'Audio directo vía YT Music Bridge';

  try {
    void spotifyWebPlaybackService.pause();
  } catch {
    /* ignorar */
  }

  if (options.queueTracks && options.queueTracks.length > 0) {
    const pure = options.queueTracks.filter((t) => t.sourceType === 'spotify');
    if (pure.length > 0) {
      const idx = pure.findIndex(
        (t) =>
          t.id === canonicalId ||
          (Boolean(track.spotifyUri) && t.spotifyUri === track.spotifyUri)
      );
      usePlayerStore.getState().setPlatformSessionQueue('spotify', pure, idx >= 0 ? idx : 0);
    }
  }

  usePlayerStore.setState({
    activeMusicPlatform: 'spotify',
    activeSource: 'spotify',
    audioError: null,
    playbackStatus: 'searching',
    playbackMessage: `YT Music Bridge: buscando «${track.title}»…`,
  });

  const videoId = options.resolveVideoId
    ? await options.resolveVideoId(track)
    : await resolveSpotifyTrackToYouTubeId(track);

  if (!isStillCurrent()) {
    return { ok: false, error: 'aborted' };
  }
  if (!videoId) {
    return {
      ok: false,
      error: `No se encontró audio equivalente en YT Music para «${track.title}».`,
    };
  }

  const baseUrl = options.baseUrl || resolveBackendBaseUrl();
  const streamUrl = `${baseUrl}/api/youtube/stream?v=${encodeURIComponent(videoId)}`;

  const runStart = options.startStreamFn
    ? options.startStreamFn
    : (url: string) =>
        startWithTimeout(
          () => audioEngine.loadTrack(url, true, { silentError: true }),
          STREAM_START_TIMEOUT_MS,
          () => audioEngine.releaseSources()
        );

  const bridgedNativeTrack: Track = {
    ...track,
    id: canonicalId,
    spotifyUri: track.spotifyUri || (canonicalId.startsWith('spotify:') ? canonicalId : undefined),
    sourceType: 'spotify',
    youtubeId: videoId,
    isIframePlayback: false,
    url: streamUrl,
  };

  resetLyricsForTrack(bridgedNativeTrack.spotifyUri || bridgedNativeTrack.id);
  positionClock.syncSeconds(0, false);

  try {
    await audioEngine.init().catch(() => undefined);
    audioEngine.setIframeMode(false);

    usePlayerStore.setState((st) => ({
      activeMusicPlatform: 'spotify',
      activeSource: 'spotify',
      currentTrack: bridgedNativeTrack,
      duration: bridgedNativeTrack.duration || st.duration || 0,
      currentTime: 0,
      isPlaying: true,
      hasStarted: true,
      audioError: null,
      isSpotifyYouTubeFallback: true,
      spotifyConnectMode: 'youtube-fallback',
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: 'YT Music Bridge',
      spotifyFallbackReason: reason,
      activePlaybackBackend: 'youtube-stream',
      playbackStatus: 'loading',
      playbackMessage: `YT Music Bridge: ${bridgedNativeTrack.title}`,
      queue: st.queue.map((q) =>
        q.id === bridgedNativeTrack.id ||
        (Boolean(bridgedNativeTrack.spotifyUri) && q.spotifyUri === bridgedNativeTrack.spotifyUri)
          ? { ...q, youtubeId: videoId, isIframePlayback: false, url: streamUrl }
          : q
      ),
    }));

    try {
      await runStart(streamUrl);
    } catch (firstErr) {
      if (!isStillCurrent() || isAbort(firstErr)) {
        return { ok: false, error: 'aborted' };
      }
      // 1 reintento con ?refresh=1 para rotar cliente InnerTube antes de caer a IFrame
      await runStart(buildRefreshStreamUrl(streamUrl));
    }

    if (!isStillCurrent()) {
      return { ok: false, error: 'aborted' };
    }

    const realDur = audioEngine.getDuration() || bridgedNativeTrack.duration || 0;
    usePlayerStore.setState((st) => ({
      duration: realDur > 0 ? realDur : st.duration,
      currentTrack:
        st.currentTrack && st.currentTrack.id === bridgedNativeTrack.id
          ? { ...st.currentTrack, duration: realDur > 0 ? realDur : st.currentTrack.duration }
          : st.currentTrack,
      isPlaying: true,
      hasStarted: true,
      audioError: null,
      isSpotifyYouTubeFallback: true,
      spotifyConnectMode: 'youtube-fallback',
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: 'YT Music Bridge',
      spotifyFallbackReason: reason,
      activePlaybackBackend: 'youtube-stream',
      playbackStatus: 'playing',
      playbackMessage: null,
    }));
    positionClock.syncSeconds(0, true);
    return { ok: true, videoId, mode: 'native' };
  } catch (nativeErr) {
    if (!isStillCurrent() || isAbort(nativeErr)) {
      return { ok: false, error: 'aborted' };
    }
    // Fallback final al IFrame oficial de YouTube manteniendo 100% metadata/cola de Spotify
    audioEngine.releaseSources();
    audioEngine.setIframeMode(true);
    const iframeTrack: Track = {
      ...bridgedNativeTrack,
      isIframePlayback: true,
      url: undefined,
    };
    usePlayerStore.setState((st) => ({
      activeMusicPlatform: 'spotify',
      activeSource: 'spotify',
      currentTrack: iframeTrack,
      currentTime: 0,
      isPlaying: true,
      hasStarted: true,
      audioError: null,
      isSpotifyYouTubeFallback: true,
      spotifyConnectMode: 'youtube-fallback',
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: 'YT Music Bridge',
      spotifyFallbackReason: reason,
      activePlaybackBackend: 'youtube-iframe',
      playbackStatus: 'loading',
      playbackMessage: `YT Music Bridge (IFrame): ${iframeTrack.title}`,
      queue: st.queue.map((q) =>
        q.id === iframeTrack.id ||
        (Boolean(iframeTrack.spotifyUri) && q.spotifyUri === iframeTrack.spotifyUri)
          ? { ...q, youtubeId: videoId, isIframePlayback: true, url: undefined }
          : q
      ),
    }));
    positionClock.syncSeconds(0, true);
    return { ok: true, videoId, mode: 'iframe' };
  }
}
