/**
 * Descubrimiento de música en YouTube: caché de búsquedas y Mix automático real (`list=RD<videoId>`).
 */
import type { Track } from '../types/audio';
import { isVercelDeployment } from '../utils/backendCapabilities';
import { upgradeCoverUrl } from '../utils/coverUrlUpgrade';

// ── YouTube Search & Mix Caches ───────────────────────────────────────────────
export interface YouTubeSearchResult {
  id: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
  url: string;
  type?: 'video' | 'playlist';
  videoCount?: string;
}

export const ytSearchCache = new Map<string, YouTubeSearchResult[]>();
const ytMixCache = new Map<string, Track[]>();
const MAX_YT_CACHE_ENTRIES = 40;

export function setBoundedMapEntry<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.has(key)) map.delete(key);
  else if (map.size >= MAX_YT_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

const LONG_MIX_TITLE_RE =
  /\b(1 hora|2 horas|1 hour|2 hours|full album|album completo|compilation|non stop|megamix|dj set|live set)\b/i;

/**
 * Obtiene el Mix real de YouTube (`RD<videoId>`) para la canción en reproducción.
 * Preserva el orden curado de YouTube (25–50 canciones) y solo complementa por búsqueda
 * si YouTube no dispone de un Mix RD para ese vídeo.
 */
export const fetchRelatedTracks = async (
  videoId: string,
  title = '',
  artist = '',
  duration = 0
): Promise<Track[]> => {
  const cleanVideoId = (videoId || '').replace(/^yt_/, '').trim();
  const cacheKey = cleanVideoId || `${artist}::${title}`.toLowerCase();
  const cached = ytMixCache.get(cacheKey);
  if (cached && cached.length > 0) {
    return cached;
  }

  const tracksMap = new Map<string, Track>();
  const cleanTitle = title.toLowerCase().replace(/[[({].*?[\])}]/g, '').trim();
  const isLongMix = duration > 900 || LONG_MIX_TITLE_RE.test(title);
  const isVercel = isVercelDeployment();

  const addResultsToMap = (results: YouTubeSearchResult[]) => {
    for (const r of results) {
      if (!r || !r.id || r.id === cleanVideoId) continue;
      const rTitleClean = (r.title || '').toLowerCase().replace(/[[({].*?[\])}]/g, '').trim();
      if (cleanTitle.length > 3 && rTitleClean === cleanTitle) continue;

      // Descartar compilaciones de 1+ hora cuando el usuario escucha canciones estándar
      if (!isLongMix && (r.duration > 720 || LONG_MIX_TITLE_RE.test(r.title || ''))) {
        continue;
      }

      const uniqueKey = `yt_${r.id}`;
      if (!tracksMap.has(uniqueKey)) {
        tracksMap.set(uniqueKey, {
          id: uniqueKey,
          title: r.title,
          artist: r.artist || 'YouTube',
          duration: r.duration || 0,
          sourceType: 'youtube' as const,
          youtubeId: r.id,
          isIframePlayback: isVercel,
          url: isVercel ? undefined : `/api/youtube/stream?v=${r.id}`,
          coverUrl: upgradeCoverUrl(r.thumbnail || `https://i.ytimg.com/vi/${r.id}/sddefault.jpg`),
          addedAt: Date.now(),
        });
      }
    }
  };

  const backendBase =
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined' && window.location.hostname
      ? `${window.location.protocol}//${window.location.hostname}:4000`
      : '');

  // 1. Mix oficial de YouTube Music estilo Lelonio/Square (`RDAMVM<videoId>` + continuación)
  try {
    const radioUrl = `${backendBase}/api/youtube/radio?v=${encodeURIComponent(cleanVideoId)}&title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&limit=25`;
    const radioRes = await fetch(radioUrl);
    if (radioRes.ok) {
      const radioData = (await radioRes.json()) as {
        tracks?: Array<{
          id?: string;
          youtubeId?: string;
          title?: string;
          artist?: string;
          duration?: number;
          coverUrl?: string;
        }>;
      };
      if (Array.isArray(radioData.tracks) && radioData.tracks.length > 0) {
        addResultsToMap(
          radioData.tracks.map((t) => ({
            id: t.youtubeId || (t.id ? t.id.replace(/^yt_/, '') : ''),
            title: t.title || '',
            artist: t.artist || 'YouTube Music',
            duration: Number(t.duration) || 0,
            thumbnail: t.coverUrl || '',
            url: '',
          }))
        );
      }
    }
  } catch (e) {
    console.debug('[fetchRelatedTracks] Square RDAMVM radio error:', e);
  }

  // 2. Respaldo /api/youtube/related si RDAMVM devolvió vacío
  if (tracksMap.size === 0) {
    try {
      const res = await fetch(
        `/api/youtube/related?v=${encodeURIComponent(cleanVideoId)}&title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&duration=${Math.round(duration)}`
      );
      if (res.ok) {
        const data = await res.json();
        if (data.results && Array.isArray(data.results)) {
          addResultsToMap(data.results);
        }
      }
    } catch (e) {
      console.debug('[fetchRelatedTracks] YouTube Mix fetch error:', e);
    }
  }

  // Solo si el Mix RD devolvió pocas pistas (< 15), complementar con búsqueda ligera del artista
  if (tracksMap.size < 15 && artist && artist !== 'YouTube Stream' && artist !== 'Artista de YouTube') {
    try {
      const query = isLongMix ? `${artist} live session` : `${artist} mix`;
      const searchRes = await fetch(`/api/youtube/search?q=${encodeURIComponent(query)}`);
      if (searchRes.ok) {
        const d = await searchRes.json();
        if (d.results && Array.isArray(d.results)) addResultsToMap(d.results);
      }
    } catch {
      // Ignora fallo de respaldo
    }
  }

  const finalTracks = Array.from(tracksMap.values()).slice(0, 50);
  if (finalTracks.length > 0) {
    if (ytMixCache.size >= 40) {
      const oldest = ytMixCache.keys().next().value;
      if (oldest !== undefined) ytMixCache.delete(oldest);
    }
    ytMixCache.set(cacheKey, finalTracks);
  }
  return finalTracks;
};
