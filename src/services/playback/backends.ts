import type { Track } from '../../types/audio';
import { audioEngine } from '../audioEngine';
import { resolveBackendBaseUrl } from '../desktopBridge';
import { spotifyWebPlaybackService } from '../spotifyWebPlaybackService';
import type {
  PlaybackBackend,
  PlaybackBackendId,
  PlaybackEnv,
  PlaybackEvent,
  PlaybackEventType,
} from './types';

type ListenerMap = Record<PlaybackEventType, Set<(e: PlaybackEvent) => void>>;

function createEmitter() {
  const map: ListenerMap = {
    state: new Set(),
    time: new Set(),
    ended: new Set(),
    error: new Set(),
  };

  return {
    on(event: PlaybackEventType, cb: (e: PlaybackEvent) => void): () => void {
      map[event].add(cb);
      return () => {
        map[event].delete(cb);
      };
    },
    emit(e: PlaybackEvent): void {
      map[e.type].forEach((cb) => {
        try {
          cb(e);
        } catch {
          /* aislar fallos de listeners */
        }
      });
    },
  };
}

export function extractYouTubeVideoId(track?: Track | null): string {
  if (!track) return '';
  if (track.youtubeId) return track.youtubeId.replace(/^yt_/, '').trim();
  if (track.id?.startsWith('yt_')) return track.id.replace(/^yt_/, '').trim();
  return '';
}

/**
 * 1. Backend Principal de YouTube: IFrame Player API (`youtube-iframe`).
 * Funciona de forma estable en Electron y Vercel; soporta Audio <-> Video sin cortes
 * conservando posición exacta (`startAt`).
 */
const ytIframeEmitter = createEmitter();

export const youtubeIframeBackend: PlaybackBackend & {
  notifyEvent: (e: PlaybackEvent) => void;
} = {
  id: 'youtube-iframe',

  canPlay(track: Track): boolean {
    const vid = extractYouTubeVideoId(track);
    return Boolean(vid);
  },

  async load(track: Track, startAt = 0): Promise<void> {
    const vid = extractYouTubeVideoId(track);
    if (!vid) {
      ytIframeEmitter.emit({
        type: 'error',
        code: 'NO_VIDEO_ID',
        message: `No se encontró ID de YouTube para «${track.title}».`,
        recoverable: false,
        trackId: track.id,
      });
      return;
    }
    audioEngine.releaseSources();
    audioEngine.setIframeMode(true);
    ytIframeEmitter.emit({ type: 'state', status: 'loading', trackId: track.id });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('aura:youtube-play', {
          detail: { videoId: vid, startSeconds: Math.max(0, startAt) },
        })
      );
    }
  },

  play(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:youtube-play'));
    }
  },

  pause(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
    }
  },

  seek(sec: number): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('aura:youtube-seek', { detail: Math.max(0, sec) }));
    }
  },

  on: ytIframeEmitter.on,
  notifyEvent: ytIframeEmitter.emit,
};

/**
 * 2. Backend Opcional de Stream Directo de YouTube (`youtube-stream`).
 * Solo disponible en Electron con backend nativo local activo; jamás en Vercel.
 * Ante cualquier error de extractor o formato, el controlador hace fallback a `youtube-iframe`.
 */
const ytStreamEmitter = createEmitter();

export const youtubeStreamBackend: PlaybackBackend & {
  notifyEvent: (e: PlaybackEvent) => void;
} = {
  id: 'youtube-stream',

  canPlay(track: Track, env: PlaybackEnv): boolean {
    if (!env.isElectron || env.isVercel || !env.hasNativeStreamBackend) return false;
    return Boolean(extractYouTubeVideoId(track));
  },

  async load(track: Track, startAt = 0): Promise<void> {
    const vid = extractYouTubeVideoId(track);
    if (!vid) throw new Error('missing_video_id');
    const streamUrl =
      track.url && !track.url.includes('youtube.com')
        ? track.url
        : `${resolveBackendBaseUrl()}/api/youtube/stream?v=${encodeURIComponent(vid)}`;

    ytStreamEmitter.emit({ type: 'state', status: 'loading', trackId: track.id });
    audioEngine.setIframeMode(false);
    await Promise.race([
      audioEngine.loadTrack(streamUrl, true),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('stream_timeout')), 7500)),
    ]);
    if (startAt > 0) {
      audioEngine.seek(startAt);
    }
    ytStreamEmitter.emit({ type: 'state', status: 'playing', trackId: track.id });
  },

  play(): void {
    void audioEngine.play().catch(() => undefined);
  },

  pause(): void {
    audioEngine.pause();
  },

  seek(sec: number): void {
    audioEngine.seek(Math.max(0, sec));
  },

  setVolume(volume: number, muted: boolean): void {
    audioEngine.setVolume(muted ? 0 : volume);
  },

  on: ytStreamEmitter.on,
  notifyEvent: ytStreamEmitter.emit,
};

/**
 * 3. Backend Oficial Spotify Web Playback SDK (`spotify-sdk`).
 * Solo habilitado cuando el entorno confirma Premium + Widevine DRM + Desktop Web (no móvil, no Electron sin DRM).
 */
const spotifySdkEmitter = createEmitter();

export const spotifySdkBackend: PlaybackBackend & {
  notifyEvent: (e: PlaybackEvent) => void;
} = {
  id: 'spotify-sdk',

  canPlay(track: Track, env: PlaybackEnv): boolean {
    if (track.sourceType !== 'spotify') return false;
    if (!env.isSpotifyPremium || !env.hasWidevineDrm || env.isMobile || env.isElectron) {
      return false;
    }
    return Boolean(track.spotifyUri || track.id?.startsWith('spotify:track:'));
  },

  async load(track: Track): Promise<void> {
    spotifyWebPlaybackService.activateAudioElement();
    if (!spotifyWebPlaybackService.isReady()) {
      throw new Error('spotify_sdk_not_ready');
    }
    spotifySdkEmitter.emit({ type: 'state', status: 'loading', trackId: track.id });
  },

  play(): void {
    spotifyWebPlaybackService.activateAudioElement();
  },

  pause(): void {
    /* gestionado por Web API / SDK remoto sin lanzar excepción */
  },

  seek(_sec: number): void {
    /* gestionado por Web API / SDK remoto sin lanzar excepción */
  },

  on: spotifySdkEmitter.on,
  notifyEvent: spotifySdkEmitter.emit,
};

/**
 * 4. Backend de Audio Local / Blob / Radio directa (`local`).
 */
const localEmitter = createEmitter();

export const localAudioBackend: PlaybackBackend & {
  notifyEvent: (e: PlaybackEvent) => void;
} = {
  id: 'local',

  canPlay(track: Track): boolean {
    if (track.file) return true;
    if (track.sourceType === 'local' || track.sourceType === 'radio') return Boolean(track.url);
    return Boolean(track.url && !track.url.includes('youtube.com') && !track.url.includes('youtu.be'));
  },

  async load(track: Track, startAt = 0): Promise<void> {
    localEmitter.emit({ type: 'state', status: 'loading', trackId: track.id });
    audioEngine.setIframeMode(false);
    if (track.file) {
      const blobUrl = track.url || URL.createObjectURL(track.file);
      await audioEngine.loadFile(track.file, blobUrl);
    } else if (track.url) {
      await audioEngine.loadTrack(track.url, true);
    }
    if (startAt > 0) {
      audioEngine.seek(startAt);
    }
    localEmitter.emit({ type: 'state', status: 'playing', trackId: track.id });
  },

  play(): void {
    void audioEngine.play().catch(() => undefined);
  },

  pause(): void {
    audioEngine.pause();
  },

  seek(sec: number): void {
    audioEngine.seek(Math.max(0, sec));
  },

  setVolume(volume: number, muted: boolean): void {
    audioEngine.setVolume(muted ? 0 : volume);
  },

  on: localEmitter.on,
  notifyEvent: localEmitter.emit,
};

export const ALL_PLAYBACK_BACKENDS: Record<
  PlaybackBackendId,
  PlaybackBackend & { notifyEvent: (e: PlaybackEvent) => void }
> = {
  'youtube-iframe': youtubeIframeBackend,
  'youtube-stream': youtubeStreamBackend,
  'spotify-sdk': spotifySdkBackend,
  local: localAudioBackend,
};
