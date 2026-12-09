/**
 * cacheBudgetService — Control de cuota máxima de caché offline (500 MB / 1 GB / 2 GB)
 * con purga automática LRU para impedir que la app de escritorio llene el disco tras meses de uso.
 */

import { offlineAudioCache, type OfflineTrackMeta } from './offlineAudioCache';

export type CacheBudgetMb = 500 | 1024 | 2048;

const STORAGE_KEY = 'aura3d_cache_budget_mb_v1';

function loadBudget(): CacheBudgetMb {
  if (typeof window === 'undefined') return 1024;
  try {
    const n = Number(localStorage.getItem(STORAGE_KEY));
    if (n === 500 || n === 1024 || n === 2048) return n;
  } catch {
    /* ignorar */
  }
  return 1024;
}

let currentBudgetMb: CacheBudgetMb = loadBudget();
const listeners = new Set<() => void>();

/** Función pura para seleccionar qué pistas más antiguas purgar si superan `maxBytes`. */
export function selectEvictionsForBudget(
  tracks: ReadonlyArray<Pick<OfflineTrackMeta, 'id' | 'sizeBytes' | 'savedAt'>>,
  maxBytes: number
): string[] {
  const total = tracks.reduce((sum, t) => sum + Math.max(0, t.sizeBytes || 0), 0);
  if (total <= maxBytes) return [];

  const oldestFirst = [...tracks].sort((a, b) => a.savedAt - b.savedAt);
  let remaining = total;
  const toEvict: string[] = [];
  for (const item of oldestFirst) {
    if (remaining <= maxBytes) break;
    toEvict.push(item.id);
    remaining -= Math.max(0, item.sizeBytes || 0);
  }
  return toEvict;
}

export const cacheBudgetService = {
  getBudgetMb(): CacheBudgetMb {
    return currentBudgetMb;
  },

  setBudgetMb(mb: CacheBudgetMb): void {
    currentBudgetMb = mb;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, String(mb));
      } catch {
        /* ignorar */
      }
    }
    listeners.forEach((fn) => fn());
  },

  /** Aplica la cuota actual eliminando pistas más antiguas si se excedió el límite. */
  async enforceBudget(): Promise<{ evicted: number; totalBytes: number; budgetBytes: number }> {
    const budgetBytes = currentBudgetMb * 1024 * 1024;
    const list = await offlineAudioCache.listTracks();
    const totalBytes = list.reduce((sum, t) => sum + Math.max(0, t.sizeBytes || 0), 0);
    const toEvict = selectEvictionsForBudget(list, budgetBytes);
    for (const id of toEvict) {
      await offlineAudioCache.removeTrack(id);
    }
    return { evicted: toEvict.length, totalBytes, budgetBytes };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
