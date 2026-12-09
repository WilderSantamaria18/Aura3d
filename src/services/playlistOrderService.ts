/**
 * playlistOrderService — Orden personalizado y fijado de playlists (inspirado en Square
 * PlaylistOrderStore.kt + PinnedPlaylistStore.kt).
 */

const ORDER_KEY = 'aura3d_playlist_order_v1';
const PINNED_KEY = 'aura3d_pinned_playlists_v1';

function readStringArray(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeStringArray(key: string, list: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* ignorar */
  }
}

let order: string[] = readStringArray(ORDER_KEY);
let pinned: string[] = readStringArray(PINNED_KEY);
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

export const playlistOrderService = {
  getOrder(): string[] {
    return [...order];
  },

  getPinned(): string[] {
    return [...pinned];
  },

  isPinned(id: string): boolean {
    return pinned.includes(id);
  },

  togglePin(id: string): boolean {
    if (pinned.includes(id)) {
      pinned = pinned.filter((x) => x !== id);
    } else {
      pinned = [id, ...pinned].slice(0, 30);
    }
    writeStringArray(PINNED_KEY, pinned);
    notify();
    return pinned.includes(id);
  },

  setOrder(ids: string[]): void {
    const seen = new Set<string>();
    order = ids.filter((id) => {
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    writeStringArray(ORDER_KEY, order);
    notify();
  },

  move(ids: string[], fromIndex: number, toIndex: number): string[] {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= ids.length || toIndex >= ids.length) {
      return ids;
    }
    const next = [...ids];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    this.setOrder(next);
    return next;
  },

  sortByOrder<T extends { id: string }>(items: T[]): T[] {
    const rank = new Map<string, number>();
    order.forEach((id, i) => rank.set(id, i));
    const pinnedSet = new Set(pinned);
    return [...items].sort((a, b) => {
      const pinDiff = Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
      if (pinDiff !== 0) return pinDiff;
      const ra = rank.has(a.id) ? rank.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const rb = rank.has(b.id) ? rank.get(b.id)! : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
