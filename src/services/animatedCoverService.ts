/**
 * animatedCoverService — Cliente ligero para portadas animadas / Canvas
 * (`/api/music/canvas`), con soporte Apple Music + Spotify Canvas en YouTube
 * y regla estricta **solo Apple Music** dentro del entorno Spotify.
 */

import { resolveBackendBaseUrl } from './desktopBridge';

export type CanvasSourcePreference = 'auto' | 'apple-music' | 'apple-music-only' | 'spotify-canvas';
export type CanvasPlatform = 'spotify' | 'youtube' | 'local';

export interface AnimatedCoverResult {
  videoUrl: string | null;
  streamType: 'mp4' | 'proxy-mp4' | 'none';
  source: 'boidu' | 'apple-music' | 'spotify-canvas' | 'tidal' | 'koiiverse' | 'none';
  aspectRatio?: 'square' | 'tall';
}

const GENERIC_ALBUMS = new Set([
  'musica',
  'music',
  'unknown',
  'unknown album',
  'single',
  'youtube',
  'youtube music',
  'desconocido',
  'album desconocido',
]);

function normalizeAlbumForKey(album?: string): string {
  const raw = (album || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw || GENERIC_ALBUMS.has(raw)) return '';
  return raw;
}

const MAX_CLIENT_CACHE = 32;
const clientCache = new Map<string, AnimatedCoverResult>();

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    clientCache.clear();
  });
}

function makeCacheKey(params: {
  title: string;
  artist: string;
  album: string;
  platform: CanvasPlatform;
  preferredSource: CanvasSourcePreference;
  spotifyId: string;
  youtubeId: string;
}): string {
  const realAlbum = normalizeAlbumForKey(params.album);
  const idPart = params.spotifyId
    ? `sp:${params.spotifyId}`
    : params.youtubeId
      ? `yt:${params.youtubeId}`
      : '';
  return `${params.platform}::${params.preferredSource}::${idPart}::${params.artist.toLowerCase()}::${params.title.toLowerCase()}::${realAlbum}`;
}

function setBounded(key: string, value: AnimatedCoverResult): void {
  if (clientCache.has(key)) clientCache.delete(key);
  clientCache.set(key, value);
  while (clientCache.size > MAX_CLIENT_CACHE) {
    const oldest = clientCache.keys().next().value;
    if (oldest !== undefined) clientCache.delete(oldest);
    else break;
  }
}

export async function fetchAnimatedCover(
  params: {
    title?: string;
    artist?: string;
    album?: string;
    platform?: CanvasPlatform;
    preferredSource?: CanvasSourcePreference;
    spotifyId?: string;
    youtubeId?: string;
  },
  signal?: AbortSignal
): Promise<AnimatedCoverResult> {
  const title = (params.title || '').trim();
  const artist = (params.artist || '').trim();
  const album = (params.album || '').trim();
  const platform: CanvasPlatform = params.platform || 'youtube';
  // En el entorno Spotify o modo estricto Liner SIEMPRE usar solo Apple Music.
  const preferredSource: CanvasSourcePreference =
    params.preferredSource === 'apple-music-only'
      ? 'apple-music-only'
      : platform === 'spotify'
        ? 'apple-music'
        : params.preferredSource || 'auto';
  const spotifyId = (params.spotifyId || '').replace(/^spotify:track:/i, '').trim();
  const youtubeId = (params.youtubeId || '').trim();

  if (!title && !album && !spotifyId && !youtubeId) {
    return { videoUrl: null, streamType: 'none', source: 'none' };
  }

  const key = makeCacheKey({
    title,
    artist,
    album,
    platform,
    preferredSource,
    spotifyId,
    youtubeId,
  });
  const cached = clientCache.get(key);
  if (cached) return cached;

  const base = resolveBackendBaseUrl();
  const qs = new URLSearchParams();
  if (title) qs.set('title', title);
  if (artist) qs.set('artist', artist);
  if (normalizeAlbumForKey(album)) qs.set('album', album);
  qs.set('platform', platform);
  qs.set('preferredSource', preferredSource);
  if (spotifyId) qs.set('spotifyId', spotifyId);
  if (youtubeId) qs.set('youtubeId', youtubeId);

  try {
    const res = await fetch(`${base}/api/music/canvas?${qs.toString()}`, { signal });
    if (!res.ok) {
      return { videoUrl: null, streamType: 'none', source: 'none' };
    }
    const raw = (await res.json()) as Partial<AnimatedCoverResult>;
    let resolvedUrl: string | null =
      typeof raw.videoUrl === 'string' && raw.videoUrl.length > 0 ? raw.videoUrl : null;
    if (resolvedUrl && resolvedUrl.startsWith('/')) {
      resolvedUrl = `${base}${resolvedUrl}`;
    }

    const result: AnimatedCoverResult = {
      videoUrl: resolvedUrl,
      streamType:
        raw.streamType === 'mp4' || raw.streamType === 'proxy-mp4' ? raw.streamType : 'none',
      source:
        raw.source === 'boidu' ||
        raw.source === 'apple-music' ||
        raw.source === 'spotify-canvas' ||
        raw.source === 'tidal' ||
        raw.source === 'koiiverse'
          ? raw.source
          : 'none',
      aspectRatio: raw.aspectRatio === 'tall' ? 'tall' : 'square',
    };
    setBounded(key, result);
    return result;
  } catch {
    return { videoUrl: null, streamType: 'none', source: 'none' };
  }
}
