/**
 * pinnedAndSearchHistoryService — Playlists fijadas (máx. 4) e historial de búsqueda instantáneo
 * (inspirado en `Square: PinnedPlaylistStore.kt` y `SearchHistoryStore.kt`).
 */

const PINNED_STORAGE_KEY = 'aura3d_pinned_playlists_v1';
const SEARCH_HISTORY_KEY = 'aura3d_search_history_v1';
const MAX_PINNED = 4;
const MAX_SEARCH_HISTORY = 8;

function readStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function writeStringArray(key: string, list: string[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* ignorar */
  }
}

class PinnedPlaylistService {
  private ids: string[] = readStringArray(PINNED_STORAGE_KEY).slice(0, MAX_PINNED);
  private listeners = new Set<() => void>();

  public getPinnedIds(): string[] {
    return this.ids;
  }

  public isPinned(id: string): boolean {
    return this.ids.includes(id);
  }

  public togglePin(id: string): boolean {
    if (!id) return false;
    if (this.ids.includes(id)) {
      this.ids = this.ids.filter((x) => x !== id);
    } else {
      this.ids = [id, ...this.ids].slice(0, MAX_PINNED);
    }
    writeStringArray(PINNED_STORAGE_KEY, this.ids);
    this.listeners.forEach((fn) => fn());
    return this.ids.includes(id);
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

class SearchHistoryService {
  private queries: string[] = readStringArray(SEARCH_HISTORY_KEY).slice(0, MAX_SEARCH_HISTORY);
  private listeners = new Set<() => void>();

  public getHistory(): string[] {
    return this.queries;
  }

  public record(rawQuery: string): void {
    const q = (rawQuery || '').trim();
    if (q.length < 2) return;
    const lower = q.toLowerCase();
    this.queries = [q, ...this.queries.filter((item) => item.toLowerCase() !== lower)].slice(
      0,
      MAX_SEARCH_HISTORY
    );
    writeStringArray(SEARCH_HISTORY_KEY, this.queries);
    this.listeners.forEach((fn) => fn());
  }

  public remove(query: string): void {
    this.queries = this.queries.filter((q) => q !== query);
    writeStringArray(SEARCH_HISTORY_KEY, this.queries);
    this.listeners.forEach((fn) => fn());
  }

  public clear(): void {
    this.queries = [];
    writeStringArray(SEARCH_HISTORY_KEY, []);
    this.listeners.forEach((fn) => fn());
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const pinnedPlaylistService = new PinnedPlaylistService();
export const searchHistoryService = new SearchHistoryService();
