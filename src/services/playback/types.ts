import type { Track } from '../../types/audio';
import { isDesktopApp } from '../desktopBridge';
import { hasNativeStreamBackend, isVercelDeployment } from '../../utils/backendCapabilities';

export type PlaybackBackendId = 'youtube-iframe' | 'youtube-stream' | 'spotify-sdk' | 'local';

export interface PlaybackEnv {
  isElectron: boolean;
  isVercel: boolean;
  isMobile: boolean;
  hasWidevineDrm: boolean;
  isSpotifyPremium: boolean;
  hasNativeStreamBackend: boolean;
}

export type PlaybackEventType = 'state' | 'time' | 'ended' | 'error';

export type PlaybackEvent =
  | { type: 'state'; status: 'loading' | 'playing' | 'paused' | 'idle'; trackId?: string }
  | { type: 'time'; currentTime: number; duration: number }
  | { type: 'ended'; trackId?: string }
  | { type: 'error'; code?: string; message: string; recoverable?: boolean; trackId?: string };

export interface PlaybackBackend {
  readonly id: PlaybackBackendId;
  canPlay(track: Track, env: PlaybackEnv): boolean;
  load(track: Track, startAt?: number): Promise<void>;
  play(): void;
  pause(): void;
  seek(sec: number): void;
  setVolume?(volume: number, muted: boolean): void;
  on(event: PlaybackEventType, cb: (e: PlaybackEvent) => void): () => void;
}

let cachedWidevineDrm: boolean | null = null;
let widevineProbePromise: Promise<boolean> | null = null;

export function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent || ''
  );
}

/**
 * Detecta soporte real de Widevine CDM (requerido por Spotify Web Playback SDK).
 * En Electron estándar (sin Castlabs Widevine) o navegadores móviles devuelve `false`,
 * evitando inicializar el SDK y previniendo `MEDIA_ELEMENT_ERROR: Format error`.
 */
export async function probeWidevineDrm(): Promise<boolean> {
  if (cachedWidevineDrm !== null) return cachedWidevineDrm;
  if (widevineProbePromise) return widevineProbePromise;

  widevineProbePromise = (async () => {
    if (typeof navigator === 'undefined' || typeof navigator.requestMediaKeySystemAccess !== 'function') {
      cachedWidevineDrm = false;
      return false;
    }
    if (isDesktopApp() || isMobileUserAgent()) {
      // Electron estándar y navegadores móviles no soportan Spotify Web Playback SDK DRM
      cachedWidevineDrm = false;
      return false;
    }
    try {
      await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [
        {
          initDataTypes: ['cenc'],
          audioCapabilities: [{ contentType: 'audio/mp4;codecs="mp4a.40.2"' }],
        },
      ]);
      cachedWidevineDrm = true;
      return true;
    } catch {
      cachedWidevineDrm = false;
      return false;
    } finally {
      widevineProbePromise = null;
    }
  })();

  return widevineProbePromise;
}

export function resetWidevineCacheForTests(): void {
  cachedWidevineDrm = null;
  widevineProbePromise = null;
}

export async function detectPlaybackEnv(options?: {
  isSpotifyPremium?: boolean;
}): Promise<PlaybackEnv> {
  const isElectron = isDesktopApp();
  const isVercel = isVercelDeployment();
  const isMobile = isMobileUserAgent();
  const [hasWidevineDrm, nativeStream] = await Promise.all([
    probeWidevineDrm(),
    isVercel
      ? Promise.resolve(false)
      : Promise.race([
          hasNativeStreamBackend(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1200)),
        ]),
  ]);

  return {
    isElectron,
    isVercel,
    isMobile,
    hasWidevineDrm,
    isSpotifyPremium: Boolean(options?.isSpotifyPremium),
    hasNativeStreamBackend: isElectron && nativeStream,
  };
}
