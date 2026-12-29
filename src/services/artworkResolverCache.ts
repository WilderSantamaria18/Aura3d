import { useEffect, useMemo, useState } from 'react';
import {
  isYouTubePlaceholderDimensions,
  resolveHighResArtwork,
  type ArtworkTrackInput,
  type ResolvedHighResArtwork,
} from '../utils/coverUrlUpgrade';
import { resolveBackendBaseUrl } from './desktopBridge';

/**
 * Caché compartida y deduplicación en vuelo por `videoId` para evitar que la portada principal,
 * el fondo ambiente y la capa *bloom* disparen peticiones 404 duplicadas a `i.ytimg.com`.
 */
export const resolvedArtworkCache = new Map<string, string>();
const inFlightArtworkResolutions = new Map<string, Promise<string>>();

const YT_COVER_FALLBACK_ORDER = [
  'maxresdefault.jpg',
  'hq720.jpg',
  'sddefault.jpg',
  'hqdefault.jpg',
];

export function clearArtworkResolverCache(): void {
  resolvedArtworkCache.clear();
  inFlightArtworkResolutions.clear();
}

function extractYouTubeId(track?: ArtworkTrackInput | null, resolvedUrl?: string): string {
  const fromTrack = (track?.youtubeId || '').replace(/^yt_/, '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(fromTrack)) return fromTrack;
  const fromUrl = (resolvedUrl || '').match(/\/vi\/([a-zA-Z0-9_-]{11})\//)?.[1] || '';
  return fromUrl;
}

function probeImageCandidateInBrowser(url: string): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      if (
        url.includes('/maxresdefault.jpg') &&
        isYouTubePlaceholderDimensions(img.naturalWidth, img.naturalHeight)
      ) {
        resolve(false);
        return;
      }
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0);
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

async function resolveYouTubeBestCoverOnce(
  videoId: string,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const cached = resolvedArtworkCache.get(videoId);
  if (cached) return cached;

  const existing = inFlightArtworkResolutions.get(videoId);
  if (existing) return existing;

  const promise = (async () => {
    // 1) Verificación HEAD cacheada en backend (cero errores 404 en DevTools del navegador)
    try {
      const base = resolveBackendBaseUrl();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      try {
        const res = await fetchImpl(
          `${base}/api/youtube/cover-resolve?v=${encodeURIComponent(videoId)}`,
          { signal: ctrl.signal }
        );
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as { url?: string } | null;
          if (data?.url && /^https?:\/\//i.test(data.url)) {
            resolvedArtworkCache.set(videoId, data.url);
            return data.url;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      /* fallback a Image() preloader único en cliente */
    }

    // 2) Fallback: un único Image() preloader en cascada maxresdefault -> hq720 -> sddefault -> hqdefault
    if (typeof Image !== 'undefined') {
      for (const name of YT_COVER_FALLBACK_ORDER) {
        const candidate = `https://i.ytimg.com/vi/${videoId}/${name}`;
        const ok = await probeImageCandidateInBrowser(candidate);
        if (ok) {
          resolvedArtworkCache.set(videoId, candidate);
          return candidate;
        }
      }
    }

    const fallback = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    resolvedArtworkCache.set(videoId, fallback);
    return fallback;
  })().finally(() => {
    inFlightArtworkResolutions.delete(videoId);
  });

  inFlightArtworkResolutions.set(videoId, promise);
  return promise;
}

export async function resolveSingleArtworkUrl(
  track?: ArtworkTrackInput | null,
  options?: { fallbackCoverUrl?: string | null; fetchImpl?: typeof fetch }
): Promise<string> {
  const highRes = resolveHighResArtwork(track, {
    fallbackCoverUrl: options?.fallbackCoverUrl,
  });
  if (!highRes.url) return '';

  // Si ya es carátula cuadrada HD de YT Music (lh3.googleusercontent.com) o Spotify (i.scdn.co), usarla directo sin tocar i.ytimg.com
  if (highRes.isSquareMaster || highRes.isSpotify) {
    return highRes.url;
  }

  const videoId = extractYouTubeId(track, highRes.url);
  if (videoId && /i\.ytimg\.com|img\.youtube\.com/i.test(highRes.url)) {
    return resolveYouTubeBestCoverOnce(videoId, options?.fetchImpl);
  }

  return highRes.url;
}

export function useResolvedArtwork(
  track?: ArtworkTrackInput | null,
  fallbackCoverUrl?: string | null
): ResolvedHighResArtwork {
  const base = useMemo(
    () => resolveHighResArtwork(track, { fallbackCoverUrl }),
    [
      track?.coverUrl,
      track?.ytMusicCoverUrl,
      track?.youtubeId,
      track?.sourceType,
      track?.spotifyUri,
      fallbackCoverUrl,
    ]
  );

  const videoId = useMemo(() => extractYouTubeId(track, base.url), [track?.youtubeId, base.url]);
  const needsAsyncYtResolve = Boolean(
    !base.isSquareMaster &&
      !base.isSpotify &&
      videoId &&
      /i\.ytimg\.com|img\.youtube\.com/i.test(base.url)
  );

  const [resolvedMapEntry, setResolvedMapEntry] = useState<{ videoId: string; url: string } | null>(
    () => {
      if (!needsAsyncYtResolve || !videoId) return null;
      const hit = resolvedArtworkCache.get(videoId);
      return hit ? { videoId, url: hit } : null;
    }
  );

  useEffect(() => {
    if (!needsAsyncYtResolve || !videoId) return;
    const hit = resolvedArtworkCache.get(videoId);
    if (hit) {
      setResolvedMapEntry({ videoId, url: hit });
      return;
    }
    let alive = true;
    void resolveYouTubeBestCoverOnce(videoId).then((url) => {
      if (alive) setResolvedMapEntry({ videoId, url });
    });
    return () => {
      alive = false;
    };
  }, [needsAsyncYtResolve, videoId]);

  if (needsAsyncYtResolve && videoId) {
    const cachedUrl =
      (resolvedMapEntry?.videoId === videoId ? resolvedMapEntry.url : '') ||
      resolvedArtworkCache.get(videoId) ||
      '';
    return {
      ...base,
      // No emitir `maxresdefault.jpg` directo antes de resolver para evitar 404 duplicados en la consola
      url: cachedUrl || '',
    };
  }

  return base;
}
