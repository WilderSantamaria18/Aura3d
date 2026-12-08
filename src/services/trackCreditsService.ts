/**
 * trackCreditsService.ts — Créditos de pista y contraparte Audio ↔ Video Oficial.
 *
 * Inspirado en `SpotifyCredits.kt`, `YouTubeCredits.kt` y `SongCounterparts.kt` de Square:
 *  - Obtiene créditos (intérpretes, álbum, fecha, sello, etiquetas) desde MusicBrainz + metadatos locales.
 *  - Resuelve la contraparte de YouTube (videoclip oficial vs audio limpio) para alternar en vivo
 *    sin perder el punto exacto de reproducción.
 */

import type { Track } from '../types/audio';

export const TRACK_ACTION_SHEET_EVENT = 'aura:open-track-sheet';

/** Abre el menú contextual unificado Liquid Glass para cualquier pista desde cualquier vista. */
export function openTrackActionSheet(track: Track): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<Track>(TRACK_ACTION_SHEET_EVENT, { detail: track }));
}

export function getBackendBaseUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
}

export interface TrackCredits {
  title: string;
  artists: string[];
  album?: string;
  releaseDate?: string;
  label?: string;
  genres: string[];
  sourceLabel: string;
  bpm?: number;
  camelotKey?: string;
  durationSec?: number;
}

export interface CounterpartCandidate {
  youtubeId: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration: number;
  kind: 'official_video' | 'clean_audio';
}

const creditsCache = new Map<string, TrackCredits>();
const counterpartCache = new Map<string, CounterpartCandidate | null>();

function splitArtists(artistStr: string): string[] {
  return (artistStr || '')
    .split(/(?:\s*[,&×]\s*|\s+(?:feat\.?|ft\.?|x)\s+)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'desconocido');
}

export function buildBaseTrackCredits(track: Track): TrackCredits {
  const sourceLabel =
    track.sourceType === 'spotify'
      ? 'Spotify'
      : track.sourceType === 'youtube'
        ? 'YouTube Music'
        : track.sourceType === 'radio'
          ? 'Radio 24/7'
          : 'Archivo local';

  return {
    title: track.title,
    artists: splitArtists(track.artist),
    album: track.album || undefined,
    genres: [],
    sourceLabel,
    bpm: track.bpm,
    camelotKey: track.camelotKey,
    durationSec: track.duration || undefined,
  };
}

export async function fetchTrackCredits(track: Track): Promise<TrackCredits> {
  const cacheKey = `${track.artist.toLowerCase()}::${track.title.toLowerCase()}`;
  const cached = creditsCache.get(cacheKey);
  if (cached) return cached;

  const base = buildBaseTrackCredits(track);
  const cleanTitle = track.title
    .replace(/\((?:official|video|audio|lyric|lyrics|visualizer|hd|4k)[^)]*\)/gi, '')
    .replace(/\[(?:official|video|audio|lyric|lyrics)[^\]]*\]/gi, '')
    .trim();
  const mainArtist = base.artists[0] || track.artist;

  if (!cleanTitle || !mainArtist || track.sourceType === 'radio') {
    creditsCache.set(cacheKey, base);
    return base;
  }

  try {
    const query = `recording:"${cleanTitle.replace(/"/g, '')}" AND artist:"${mainArtist.replace(/"/g, '')}"`;
    const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&fmt=json&limit=3`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      creditsCache.set(cacheKey, base);
      return base;
    }

    const data = (await res.json()) as {
      recordings?: Array<{
        title?: string;
        'first-release-date'?: string;
        'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
        releases?: Array<{ title?: string; date?: string; 'label-info'?: Array<{ label?: { name?: string } }> }>;
        tags?: Array<{ name?: string; count?: number }>;
      }>;
    };

    const best = data.recordings?.[0];
    if (!best) {
      creditsCache.set(cacheKey, base);
      return base;
    }

    const mbArtists = (best['artist-credit'] || [])
      .map((ac) => ac.name || ac.artist?.name || '')
      .filter(Boolean);
    const firstRelease = best.releases?.[0];
    const label = firstRelease?.['label-info']?.[0]?.label?.name;
    const genres = (best.tags || [])
      .sort((a, b) => (b.count || 0) - (a.count || 0))
      .slice(0, 4)
      .map((t) => t.name || '')
      .filter(Boolean);

    const enriched: TrackCredits = {
      ...base,
      artists: mbArtists.length > 0 ? Array.from(new Set([...mbArtists, ...base.artists])) : base.artists,
      album: base.album || firstRelease?.title || undefined,
      releaseDate: best['first-release-date'] || firstRelease?.date || undefined,
      label: label || undefined,
      genres,
    };

    creditsCache.set(cacheKey, enriched);
    return enriched;
  } catch {
    creditsCache.set(cacheKey, base);
    return base;
  }
}

/**
 * Busca la contraparte de una canción en YouTube:
 * - Si el título actual parece audio/topic/letra -> busca "Official Music Video"
 * - Si el título actual parece video oficial -> busca "Official Audio Topic"
 */
export async function findTrackCounterpart(
  track: Track,
  desiredKind?: 'official_video' | 'clean_audio'
): Promise<CounterpartCandidate | null> {
  const looksLikeVideo = /\b(official\s+(music\s+)?video|video\s+oficial|mv|videoclip)\b/i.test(
    track.title
  );
  const targetKind: 'official_video' | 'clean_audio' =
    desiredKind || (looksLikeVideo ? 'clean_audio' : 'official_video');

  const cacheKey = `${track.id}::${targetKind}`;
  if (counterpartCache.has(cacheKey)) {
    return counterpartCache.get(cacheKey) ?? null;
  }

  const cleanTitle = track.title
    .replace(/\((?:official|video|audio|lyric|lyrics|visualizer|hd|4k)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .trim();
  const q =
    targetKind === 'official_video'
      ? `${track.artist} ${cleanTitle} official music video`
      : `${track.artist} ${cleanTitle} official audio`;

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/youtube/search?q=${encodeURIComponent(q)}&limit=5`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      items?: Array<{ id?: string; title?: string; artist?: string; channel?: string; thumbnail?: string; duration?: number }>;
      results?: Array<{ id?: string; title?: string; artist?: string; channel?: string; thumbnail?: string; duration?: number }>;
    };
    const items = data.items || data.results || [];
    const pick = items.find((item) => item.id && item.id !== track.youtubeId) || items[0];
    if (!pick?.id) {
      counterpartCache.set(cacheKey, null);
      return null;
    }

    const candidate: CounterpartCandidate = {
      youtubeId: pick.id,
      title: pick.title || track.title,
      artist: pick.artist || pick.channel || track.artist,
      thumbnail: pick.thumbnail || track.coverUrl || '',
      duration: pick.duration || track.duration || 0,
      kind: targetKind,
    };
    counterpartCache.set(cacheKey, candidate);
    return candidate;
  } catch {
    return null;
  }
}

export function buildShareableTrackUrl(track: Track): string {
  if (track.spotifyUri) {
    const parts = track.spotifyUri.split(':');
    if (parts.length === 3) {
      return `https://open.spotify.com/${parts[1]}/${parts[2]}`;
    }
  }
  if (track.youtubeId) {
    return `https://music.youtube.com/watch?v=${track.youtubeId}`;
  }
  if (typeof window !== 'undefined' && track.id) {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return '';
}
