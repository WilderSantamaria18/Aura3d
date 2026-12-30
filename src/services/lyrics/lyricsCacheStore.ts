import { openDB, type IDBPDatabase } from 'idb';
import type { EnhancedLyricsData } from '../../types/lyrics';
import { cleanLrclibQueryText } from '../../utils/musicMetadata';

const DB_NAME = 'aura3d_lyrics_v2';
const STORE_NAME = 'lyrics';
export const LYRICS_CACHE_VERSION = 'v2:';
const RAM_MAX_ENTRIES = 300;
const IDB_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const LYRICS_NEGATIVE_TTL_MS = 10 * 60 * 1000;

export interface CachedLyricsEntry {
  data: EnhancedLyricsData;
  source: string;
  ts: number;
}

export type SyncCacheLookupResult =
  | { hit: 'positive'; entry: CachedLyricsEntry }
  | { hit: 'negative' }
  | null;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    }).catch(() => {
      dbPromise = null;
      throw new Error('IndexedDB unavailable');
    });
  }
  return dbPromise;
}

function normalizeKeyPart(raw?: string | null): string {
  return cleanLrclibQueryText(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildNormalizedSongKey(artist?: string | null, title?: string | null): string {
  const a = normalizeKeyPart(artist);
  const t = normalizeKeyPart(title);
  if (!t) return '';
  return `${a}::${t}`;
}

function setLru(map: Map<string, CachedLyricsEntry>, key: string, entry: CachedLyricsEntry): void {
  if (!key) return;
  if (map.has(key)) map.delete(key);
  else if (map.size >= RAM_MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, entry);
}

class LyricsCacheStore {
  private readonly ramByTrackId = new Map<string, CachedLyricsEntry>();
  private readonly ramBySongKey = new Map<string, CachedLyricsEntry>();
  private readonly negativeCache = new Map<string, number>();

  getSync(trackId?: string | null, songKey?: string | null, now = Date.now()): SyncCacheLookupResult {
    const cleanId = (trackId || '').trim();
    const cleanSong = (songKey || '').trim();

    if (cleanId) {
      const hit = this.ramByTrackId.get(cleanId);
      if (hit && hit.data.lines.length > 0) return { hit: 'positive', entry: hit };
    }
    if (cleanSong) {
      const hit = this.ramBySongKey.get(cleanSong);
      if (hit && hit.data.lines.length > 0) return { hit: 'positive', entry: hit };
    }

    const negKeys = [cleanId ? `track:${cleanId}` : '', cleanSong ? `song:${cleanSong}` : ''].filter(Boolean);
    for (const nk of negKeys) {
      const until = this.negativeCache.get(nk);
      if (until !== undefined) {
        if (until > now) return { hit: 'negative' };
        this.negativeCache.delete(nk);
      }
    }

    return null;
  }

  async getAsync(
    trackId?: string | null,
    songKey?: string | null,
    now = Date.now()
  ): Promise<SyncCacheLookupResult> {
    const syncHit = this.getSync(trackId, songKey, now);
    if (syncHit) return syncHit;

    const cleanId = (trackId || '').trim();
    const cleanSong = (songKey || '').trim();
    try {
      const db = await getDb();
      if (!db) return null;
      const keysToTry = [
        cleanId ? `${LYRICS_CACHE_VERSION}track:${cleanId}` : '',
        cleanSong ? `${LYRICS_CACHE_VERSION}song:${cleanSong}` : '',
      ].filter(Boolean);
      for (const k of keysToTry) {
        const stored = (await db.get(STORE_NAME, k)) as CachedLyricsEntry | undefined;
        if (
          stored &&
          stored.data &&
          Array.isArray(stored.data.lines) &&
          stored.data.lines.length > 0 &&
          now - (stored.ts || 0) < IDB_TTL_MS
        ) {
          if (cleanId) setLru(this.ramByTrackId, cleanId, stored);
          if (cleanSong) setLru(this.ramBySongKey, cleanSong, stored);
          return { hit: 'positive', entry: stored };
        }
      }
    } catch {
      /* degradar limpiamente si IndexedDB falla */
    }
    return null;
  }

  set(
    trackId: string | null | undefined,
    songKey: string | null | undefined,
    data: EnhancedLyricsData,
    source: string,
    now = Date.now()
  ): void {
    if (!data || !Array.isArray(data.lines) || data.lines.length === 0) return;
    const entry: CachedLyricsEntry = { data, source, ts: now };
    const cleanId = (trackId || '').trim();
    const cleanSong = (songKey || '').trim();

    if (cleanId) {
      this.negativeCache.delete(`track:${cleanId}`);
      setLru(this.ramByTrackId, cleanId, entry);
    }
    if (cleanSong) {
      this.negativeCache.delete(`song:${cleanSong}`);
      setLru(this.ramBySongKey, cleanSong, entry);
    }

    void (async () => {
      try {
        const db = await getDb();
        if (!db) return;
        const tx = db.transaction(STORE_NAME, 'readwrite');
        if (cleanId) await tx.store.put(entry, `${LYRICS_CACHE_VERSION}track:${cleanId}`);
        if (cleanSong) await tx.store.put(entry, `${LYRICS_CACHE_VERSION}song:${cleanSong}`);
        await tx.done;
      } catch {
        /* ignorar en entornos sin IndexedDB */
      }
    })();
  }

  setNegative(
    trackId?: string | null,
    songKey?: string | null,
    ttlMs = LYRICS_NEGATIVE_TTL_MS,
    now = Date.now()
  ): void {
    const cleanId = (trackId || '').trim();
    const cleanSong = (songKey || '').trim();
    if (cleanId) this.negativeCache.set(`track:${cleanId}`, now + ttlMs);
    if (cleanSong) this.negativeCache.set(`song:${cleanSong}`, now + ttlMs);
  }

  clearNegative(trackId?: string | null, songKey?: string | null): void {
    const cleanId = (trackId || '').trim();
    const cleanSong = (songKey || '').trim();
    if (cleanId) this.negativeCache.delete(`track:${cleanId}`);
    if (cleanSong) this.negativeCache.delete(`song:${cleanSong}`);
  }

  clear(): void {
    this.ramByTrackId.clear();
    this.ramBySongKey.clear();
    this.negativeCache.clear();
    void (async () => {
      try {
        const db = await getDb();
        if (!db) return;
        await db.clear(STORE_NAME);
      } catch {
        /* ignorar */
      }
    })();
  }

  stats(): { ramTracks: number; ramSongs: number; negatives: number } {
    return {
      ramTracks: this.ramByTrackId.size,
      ramSongs: this.ramBySongKey.size,
      negatives: this.negativeCache.size,
    };
  }
}

export const lyricsCacheStore = new LyricsCacheStore();

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    lyricsCacheStore.clear();
  });
}
