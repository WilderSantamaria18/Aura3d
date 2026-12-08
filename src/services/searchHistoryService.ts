/**
 * searchHistoryService.ts — Historial persistente de búsquedas recientes.
 *
 * Inspirado en `SearchHistoryStore.kt` de Lelonio/Square:
 *  - Guarda hasta 16 consultas recientes normalizadas (sin duplicados, más reciente primero).
 *  - Soporta borrado individual, limpieza total y suscripción reactiva entre MiniPlayer y Catálogo.
 */

const STORAGE_KEY = 'aura3d_search_history_v1';
const MAX_ENTRIES = 16;

let entries: string[] = (() => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_ENTRIES)
      : [];
  } catch {
    return [];
  }
})();

const listeners = new Set<() => void>();

function saveAndNotify(next: string[]) {
  entries = next.slice(0, MAX_ENTRIES);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore storage quota errors
    }
  }
  listeners.forEach((fn) => fn());
}

export const searchHistoryService = {
  getAll(): string[] {
    return [...entries];
  },

  add(query: string): string[] {
    const clean = (query || '').trim();
    if (clean.length < 2 || /^https?:\/\//i.test(clean) || clean.startsWith('spotify:')) {
      return [...entries];
    }
    const lower = clean.toLowerCase();
    const next = [clean, ...entries.filter((item) => item.toLowerCase() !== lower)];
    saveAndNotify(next);
    return [...entries];
  },

  remove(query: string): string[] {
    const lower = (query || '').trim().toLowerCase();
    saveAndNotify(entries.filter((item) => item.toLowerCase() !== lower));
    return [...entries];
  },

  clear(): void {
    saveAndNotify([]);
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
