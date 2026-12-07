/**
 * episodeProgressService — Memoria de posición para sets DJ, álbumes completos,
 * mixes y podcasts (> 12 minutos), portado de Lelonio/Square `EpisodeProgress.kt`.
 */

const STORAGE_KEY = 'aura3d_long_track_progress_v1';
const MIN_DURATION_SEC = 12 * 60; // 12 minutos
const MAX_ENTRIES = 60;

export interface SavedTrackPosition {
  time: number;
  duration: number;
  updatedAt: number;
}

let store: Record<string, SavedTrackPosition> = (() => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
})();

let lastPersistAt = 0;

function persist(force = false) {
  const now = Date.now();
  if (!force && now - lastPersistAt < 4000) return;
  lastPersistAt = now;
  try {
    const keys = Object.keys(store);
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => (store[a]?.updatedAt || 0) - (store[b]?.updatedAt || 0))
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach((k) => delete store[k]);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignorar */
  }
}

export const episodeProgressService = {
  isLongTrack(duration: number): boolean {
    return Number.isFinite(duration) && duration >= MIN_DURATION_SEC;
  },

  save(trackId: string, time: number, duration: number): void {
    if (!trackId || !this.isLongTrack(duration)) return;
    // Si ya llegó al final (últimos 20s) o está en el inicio (<10s), limpiar
    if (time < 10 || time >= duration - 20) {
      if (trackId in store) {
        delete store[trackId];
        persist(true);
      }
      return;
    }
    store[trackId] = { time: Math.floor(time), duration: Math.floor(duration), updatedAt: Date.now() };
    persist(false);
  },

  getSavedTime(trackId: string): number | null {
    if (!trackId) return null;
    const entry = store[trackId];
    if (!entry || !Number.isFinite(entry.time) || entry.time < 10) return null;
    return entry.time;
  },

  getProgressRatio(trackId: string): number {
    const entry = store[trackId];
    if (!entry || !entry.duration) return 0;
    return Math.max(0, Math.min(1, entry.time / entry.duration));
  },

  clear(trackId: string): void {
    if (trackId in store) {
      delete store[trackId];
      persist(true);
    }
  },
};
