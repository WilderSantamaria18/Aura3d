/**
 * lyricsSourceComparator — Ranking de calidad de letras, auto-upgrade a 30 días y
 * comparador paralelo de fuentes por canción (inspirado en Square LyricsLibrary.kt).
 */

import type { EnhancedLyricsData } from '../../types/lyrics';
import { parseEnhancedLRC, plainTextToLines } from './lyricsParsing';
import { stripEditionNoise, extractAllArtists } from '../../utils/musicMetadata';

export type ComparableLyricsProvider = 'amll' | 'betterlyrics' | 'lossless' | 'netease' | 'kugou';

export interface LyricsSourceCandidate {
  provider: ComparableLyricsProvider;
  label: string;
  qualityLabel: 'Palabra × Palabra' | 'Sincronizada' | 'Texto plano';
  rank: number; // 2 = word-timed, 1 = line-timed, 0 = plain
  lineCount: number;
  data: EnhancedLyricsData;
}

const PROVIDER_LABELS: Record<ComparableLyricsProvider, string> = {
  amll: 'AMLL TTML',
  betterlyrics: 'BetterLyrics',
  lossless: 'Lossless.wtf',
  netease: 'NetEase',
  kugou: 'KuGou KRC',
};

const TRACK_PROVIDER_KEY = 'aura3d_lyrics_provider_by_track_v1';
const UPGRADE_STALE_MS = 30 * 24 * 60 * 60 * 1000; // 30 días (como Square LyricsLibrary)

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
    // Limitar a 80 canciones recordadas
    const keys = Object.keys(map);
    while (keys.length > 80) {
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
  },
  signal?: AbortSignal
): Promise<LyricsSourceCandidate[]> {
  const cleanTitle = stripEditionNoise(input.title) || input.title;
  const primaryArtist = extractAllArtists(input.artist)[1] || input.artist || '';
  if (!cleanTitle && !input.spotifyId) return [];

  const backendUrl =
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000');

  const providers: ComparableLyricsProvider[] = [
    ...(input.spotifyId ? (['amll'] as const) : []),
    'betterlyrics',
    'lossless',
    'netease',
    'kugou',
  ];

  const results = await Promise.all(
    providers.map(async (provider): Promise<LyricsSourceCandidate | null> => {
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const params = new URLSearchParams({
          title: cleanTitle,
          artist: primaryArtist,
          provider,
        });
        if (input.album) params.set('album', input.album);
        if (input.duration && input.duration > 10) params.set('duration', String(Math.round(input.duration)));
        if (input.spotifyId) params.set('spotifyId', input.spotifyId);

        const res = await fetch(`${backendUrl}/api/lyrics/lossless?${params.toString()}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) return null;
        const payload = (await res.json()) as {
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
        };
        let parsed: EnhancedLyricsData | null = null;
        if (payload.syncedLyrics) {
          parsed = { ...parseEnhancedLRC(payload.syncedLyrics), source: 'api' };
        } else if (payload.plainLyrics) {
          parsed = { ...plainTextToLines(payload.plainLyrics), source: 'api' };
        }
        const rank = rankLyricsQuality(parsed);
        if (!parsed || rank < 0) return null;
        return {
          provider,
          label: PROVIDER_LABELS[provider],
          qualityLabel:
            rank === 2 ? 'Palabra × Palabra' : rank === 1 ? 'Sincronizada' : 'Texto plano',
          rank,
          lineCount: parsed.lines.length,
          data: parsed,
        };
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    })
  );

  return results
    .filter((item): item is LyricsSourceCandidate => Boolean(item))
    .sort((a, b) => b.rank - a.rank || b.lineCount - a.lineCount);
}
