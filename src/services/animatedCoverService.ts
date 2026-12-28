/**
 * animatedCoverService — Cliente ligero para portadas animadas estilo Apple Music
 * (`/api/music/canvas`), con caché acotada en RAM (`24` entradas) y purga automática.
 */

import { resolveBackendBaseUrl } from './desktopBridge';

export interface AnimatedCoverResult {
  videoUrl: string | null;
  streamType: 'mp4' | 'proxy-mp4' | 'none';
  source: 'boidu' | 'apple-music' | 'tidal' | 'koiiverse' | 'none';
  aspectRatio?: 'square' | 'tall';
}

const MAX_CLIENT_CACHE = 24;
const clientCache = new Map<string, AnimatedCoverResult>();

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    clientCache.clear();
  });
}

function makeCacheKey(title: string, artist: string, album?: string): string {
  return `${artist.trim().toLowerCase()}::${(album || title).trim().toLowerCase()}`;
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
  params: { title?: string; artist?: string; album?: string },
  signal?: AbortSignal
): Promise<AnimatedCoverResult> {
  const title = (params.title || '').trim();
  const artist = (params.artist || '').trim();
  const album = (params.album || '').trim();

  if (!title && !album) {
    return { videoUrl: null, streamType: 'none', source: 'none' };
  }

  const key = makeCacheKey(title, artist, album);
  const cached = clientCache.get(key);
  if (cached) return cached;

  const base = resolveBackendBaseUrl();
  const qs = new URLSearchParams();
  if (title) qs.set('title', title);
  if (artist) qs.set('artist', artist);
  if (album) qs.set('album', album);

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
