/**
 * followedReleasesService — Radar de estrenos de artistas seguidos/favoritos
 * (inspirado en Square FollowedReleases.kt).
 *
 * - Semáforo de concurrencia ×5 para no saturar el servidor ni disparar rate limits.
 * - Caché por artista de 24 h en localStorage.
 * - Corte estricto a los últimos 12 meses, orden cronológico más reciente primero y
 *   aislamiento estricto por plataforma ('youtube' | 'spotify').
 */

import { upgradeCoverUrl } from '../utils/coverUrlUpgrade';

export interface ReleaseItem {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  releaseDate: string; // YYYY-MM-DD o YYYY
  platform: 'youtube' | 'spotify';
  uri: string;
}

export interface FollowedReleasesResult {
  releases: ReleaseItem[];
  artistCount: number;
  failedArtists: number;
}

const CACHE_KEY = 'aura3d_followed_releases_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CONCURRENCY = 5;

/** Ejecuta tareas asíncronas con un límite estricto de concurrencia (semáforo). */
export async function runWithConcurrencyLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const safeLimit = Math.max(1, Math.min(limit, items.length || 1));
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: safeLimit }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
}

export function parseReleaseTimestamp(releaseDate?: string | null): number {
  if (!releaseDate) return 0;
  const trimmed = releaseDate.trim();
  if (/^\d{4}$/.test(trimmed)) return Date.parse(`${trimmed}-01-01T00:00:00Z`) || 0;
  if (/^\d{4}-\d{2}$/.test(trimmed)) return Date.parse(`${trimmed}-01T00:00:00Z`) || 0;
  return Date.parse(trimmed) || 0;
}

export function isWithinLastMonths(
  releaseDate: string | undefined | null,
  months = 12,
  nowMs = Date.now()
): boolean {
  const ts = parseReleaseTimestamp(releaseDate);
  if (!ts) return false;
  const cutoff = nowMs - months * 30.4375 * 24 * 60 * 60 * 1000;
  return ts >= cutoff && ts <= nowMs + 7 * 24 * 60 * 60 * 1000;
}

interface StoredArtistCache {
  savedAt: number;
  items: ReleaseItem[];
}

function loadCache(): Record<string, StoredArtistCache> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredArtistCache>) : {};
  } catch {
    return {};
  }
}

function saveCache(cache: Record<string, StoredArtistCache>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => b[1].savedAt - a[1].savedAt)
      .slice(0, 60);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignorar */
  }
}

export const followedReleasesService = {
  /**
   * Carga estrenos de una lista de artistas usando el fetcher inyectado por plataforma,
   * con semáforo ×5, caché de 24 h por artista y reporte de progreso.
   */
  async loadForArtists(
    artists: Array<{ id: string; name: string }>,
    platform: 'youtube' | 'spotify',
    fetcher: (artist: { id: string; name: string }) => Promise<ReleaseItem[]>,
    options: {
      force?: boolean;
      months?: number;
      onProgress?: (completed: number, total: number) => void;
    } = {}
  ): Promise<FollowedReleasesResult> {
    const cache = loadCache();
    const now = Date.now();
    const months = options.months ?? 12;
    let completed = 0;
    let failedArtists = 0;

    options.onProgress?.(0, artists.length);

    const perArtistLists = await runWithConcurrencyLimit(
      artists,
      MAX_CONCURRENCY,
      async (artist): Promise<ReleaseItem[]> => {
        const key = `${platform}:${artist.id || artist.name.toLowerCase()}`;
        const cached = cache[key];
        try {
          if (!options.force && cached && now - cached.savedAt < CACHE_TTL_MS) {
            return cached.items;
          }
          const fresh = await fetcher(artist);
          const normalized = fresh
            .filter((r) => r.platform === platform)
            .map((r) => ({ ...r, coverUrl: upgradeCoverUrl(r.coverUrl, 540) }));
          cache[key] = { savedAt: now, items: normalized };
          return normalized;
        } catch {
          failedArtists += 1;
          return cached?.items || [];
        } finally {
          completed += 1;
          options.onProgress?.(completed, artists.length);
        }
      }
    );

    saveCache(cache);

    const seen = new Set<string>();
    const merged: ReleaseItem[] = [];
    for (const list of perArtistLists) {
      for (const item of list) {
        if (item.platform !== platform) continue;
        if (!isWithinLastMonths(item.releaseDate, months, now)) continue;
        const dedupeKey = `${item.artist.toLowerCase()}::${item.title.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        merged.push(item);
      }
    }

    merged.sort((a, b) => parseReleaseTimestamp(b.releaseDate) - parseReleaseTimestamp(a.releaseDate));

    return {
      releases: merged,
      artistCount: artists.length,
      failedArtists,
    };
  },
};
