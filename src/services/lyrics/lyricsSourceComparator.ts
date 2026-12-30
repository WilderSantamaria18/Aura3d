/**
 * lyricsSourceComparator — Ranking de calidad de letras, auto-upgrade a 30 días y
 * escáner paralelo de los 11 proveedores de Mochy-Desktop en una sola petición `/api/lyrics/scan`.
 */

import type { EnhancedLyricsData } from '../../types/lyrics';
import { parseEnhancedLRC, plainTextToLines } from './lyricsParsing';
import { stripEditionNoise, extractAllArtists } from '../../utils/musicMetadata';
import { resolveBackendBaseUrl } from '../desktopBridge';

export type ComparableLyricsProvider =
  | 'amll'
  | 'betterlyrics'
  | 'unison'
  | 'lyricsplus'
  | 'simpmusic'
  | 'lrcred'
  | 'lrclib'
  | 'deezer'
  | 'netease'
  | 'qqmusic'
  | 'kugou'
  | 'lossless'
  | 'lyrics-ovh';

export interface LyricsSourceCandidate {
  provider: ComparableLyricsProvider;
  label: string;
  qualityLabel: 'Palabra × Palabra' | 'Sincronizada' | 'Texto plano';
  rank: number; // 2 = word-timed, 1 = line-timed, 0 = plain
  lineCount: number;
  data: EnhancedLyricsData;
}

/** Lista canónica global de los 13 proveedores de letras (compartida por Liner y Mochy). */
export const ORDERED_LYRICS_PROVIDERS: ReadonlyArray<{
  id: ComparableLyricsProvider;
  label: string;
}> = [
  { id: 'amll', label: 'AMLL TTML' },
  { id: 'betterlyrics', label: 'BetterLyrics' },
  { id: 'unison', label: 'Unison' },
  { id: 'lyricsplus', label: 'YouLyPlus' },
  { id: 'simpmusic', label: 'SimpMusic' },
  { id: 'lrcred', label: 'LrcRed' },
  { id: 'lrclib', label: 'LRCLIB' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'netease', label: 'NetEase' },
  { id: 'qqmusic', label: 'QQMusic' },
  { id: 'kugou', label: 'KuGou KRC' },
  { id: 'lossless', label: 'Lossless' },
  { id: 'lyrics-ovh', label: 'Lyrics.ovh' },
];

const PROVIDER_LABELS: Record<ComparableLyricsProvider, string> = ORDERED_LYRICS_PROVIDERS.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<ComparableLyricsProvider, string>
);

const TRACK_PROVIDER_KEY = 'aura3d_lyrics_provider_by_track_v1';
const UPGRADE_STALE_MS = 30 * 24 * 60 * 60 * 1000;

/** 2 = palabra×palabra · 1 = sincronizada por línea · 0 = texto plano · -1 = vacía. */
export function rankLyricsQuality(data?: EnhancedLyricsData | null): number {
  if (!data || !Array.isArray(data.lines) || data.lines.length === 0) return -1;
  if (data.isWordSynced || data.lines.some((l) => Array.isArray(l.words) && l.words.length > 0)) {
    return 2;
  }
  if (data.synced) return 1;
  return 0;
}

/** Determina si conviene re-consultar una letra cacheada para promocionarla a palabra×palabra. */
export function shouldUpgradeCachedLyrics(
  data: EnhancedLyricsData | null | undefined,
  savedAtMs: number,
  nowMs = Date.now()
): boolean {
  if (rankLyricsQuality(data) >= 2) return false;
  return nowMs - savedAtMs >= UPGRADE_STALE_MS;
}

export function getSavedLyricsProviderForTrack(trackKey: string): string | null {
  if (!trackKey || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(TRACK_PROVIDER_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map[trackKey] === 'string' ? map[trackKey] : null;
  } catch {
    return null;
  }
}

export function saveLyricsProviderForTrack(trackKey: string, provider: string): void {
  if (!trackKey || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(TRACK_PROVIDER_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (!provider || provider === 'auto') {
      delete map[trackKey];
    } else {
      map[trackKey] = provider;
    }
    const keys = Object.keys(map);
    while (keys.length > 64) {
      const oldest = keys.shift();
      if (oldest) delete map[oldest];
    }
    localStorage.setItem(TRACK_PROVIDER_KEY, JSON.stringify(map));
  } catch {
    /* ignorar */
  }
}

export async function probeAllLyricsSources(
  input: {
    title: string;
    artist: string;
    album?: string;
    duration?: number;
    spotifyId?: string;
    videoId?: string;
  },
  signal?: AbortSignal
): Promise<LyricsSourceCandidate[]> {
  const cleanTitle = stripEditionNoise(input.title) || input.title;
  const primaryArtist = extractAllArtists(input.artist)[1] || input.artist || '';
  if (!cleanTitle && !input.spotifyId && !input.videoId) return [];

  const backendUrl = resolveBackendBaseUrl();
  const params = new URLSearchParams({
    title: cleanTitle,
    artist: primaryArtist,
  });
  if (input.album) params.set('album', input.album);
  if (input.duration && input.duration > 10) params.set('duration', String(Math.round(input.duration)));
  if (input.spotifyId) params.set('spotifyId', input.spotifyId);
  if (input.videoId) params.set('videoId', input.videoId);

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), 7500);

  try {
    const res = await fetch(`${backendUrl}/api/lyrics/scan?${params.toString()}`, {
      signal: ctrl.signal,
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as {
      candidates?: Array<{
        provider: ComparableLyricsProvider;
        label?: string;
        syncedLyrics?: string | null;
        plainLyrics?: string | null;
      }>;
    };

    const rawList = Array.isArray(payload.candidates) ? payload.candidates : [];
    const parsedList: LyricsSourceCandidate[] = [];

    for (const item of rawList) {
      let parsed: EnhancedLyricsData | null = null;
      if (item.syncedLyrics) {
        parsed = { ...parseEnhancedLRC(item.syncedLyrics), source: 'api' };
      } else if (item.plainLyrics) {
        parsed = { ...plainTextToLines(item.plainLyrics), source: 'api' };
      }
      const rank = rankLyricsQuality(parsed);
      if (!parsed || rank < 0) continue;
      parsedList.push({
        provider: item.provider,
        label: item.label || PROVIDER_LABELS[item.provider] || item.provider,
        qualityLabel:
          rank === 2 ? 'Palabra × Palabra' : rank === 1 ? 'Sincronizada' : 'Texto plano',
        rank,
        lineCount: parsed.lines.length,
        data: parsed,
      });
    }

    return parsedList.sort((a, b) => b.rank - a.rank || b.lineCount - a.lineCount);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
