/**
 * persistentContextCache — Caché persistente en IndexedDB (inspirado en Square ContextCacheStore)
 * para listas de pistas resueltas (playlists y álbumes de Spotify/YouTube).
 *
 * - L1 (memoria): lecturas O(1) instantáneas.
 * - L2 (IndexedDB): sobrevive recargas para abrir playlists grandes en 0 ms.
 * - Validación por `snapshotId` (Spotify): si la playlist no cambió, evita re-descargar páginas.
 * - Índices derivados `getTracksInPlaylists()` y `getPlaylistsWithTrack(key)` para mostrar el
 *   indicador ✓ ("ya está en tus playlists") sin peticiones extra.
 */

import type { Track } from '../types/audio';

export interface PersistentContextEntry {
  uri: string;
  tracks: Track[];
  snapshotId?: string | null;
  savedAt: number;
}

const DB_NAME = 'aura3d_context_cache_v1';
const STORE_NAME = 'contexts';
const MAX_ENTRIES = 60;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 días

function canonicalTrackKey(track: Pick<Track, 'id' | 'spotifyUri' | 'youtubeId'>): string {
  return track.spotifyUri || (track.youtubeId ? `yt:${track.youtubeId}` : track.id);
}

function sanitizeTrackForCache(t: Track): Track {
  // Nunca persistir objetos File ni URLs blob temporales
  const { file: _ignored, ...rest } = t;
  return {
    ...rest,
    ...(rest.url?.startsWith('blob:') ? { url: undefined } : {}),
  };
}

class PersistentContextCache {
  private readonly memory = new Map<string, PersistentContextEntry>();
  private readonly playlistTrackMembership = new Map<string, Set<string>>();
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private hydrated = false;
  private readonly listeners = new Set<() => void>();

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'uri' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  private isPlaylistUri(uri: string): boolean {
    return uri.startsWith('spotify:playlist:') || uri.startsWith('youtube:playlist:');
  }

  private indexEntry(entry: PersistentContextEntry): void {
    if (!this.isPlaylistUri(entry.uri)) return;
    const keys = new Set<string>();
    for (const track of entry.tracks) {
      keys.add(canonicalTrackKey(track));
      if (track.id) keys.add(track.id);
      if (track.spotifyUri) keys.add(track.spotifyUri);
    }
    this.playlistTrackMembership.set(entry.uri, keys);
  }

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignorar */
      }
    });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Hidrata el índice en memoria desde IndexedDB una sola vez en segundo plano. */
  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    this.hydrated = true;
    const db = await this.openDb();
    if (!db) return;
    try {
      const entries = await new Promise<PersistentContextEntry[]>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });
      const cutoff = Date.now() - MAX_AGE_MS;
      let changed = false;
      for (const entry of entries) {
        if (!entry || !entry.uri || !Array.isArray(entry.tracks) || entry.savedAt <= cutoff) continue;
        this.memory.set(entry.uri, entry);
        this.indexEntry(entry);
        changed = true;
      }
      if (changed) this.notify();
    } catch {
      /* ignorar errores de IndexedDB en navegación privada */
    }
  }

  /**
   * Lee un contexto cacheado. Si se pasa `expectedSnapshotId` y no coincide con el guardado,
   * devuelve `null` para forzar una lectura fresca.
   */
  async read(uri: string, expectedSnapshotId?: string | null): Promise<PersistentContextEntry | null> {
    const cutoff = Date.now() - MAX_AGE_MS;
    const mem = this.memory.get(uri);
    if (mem && mem.savedAt > cutoff) {
      if (expectedSnapshotId && mem.snapshotId && mem.snapshotId !== expectedSnapshotId) {
        return null;
      }
      return mem;
    }

    const db = await this.openDb();
    if (!db) return null;
    try {
      const entry = await new Promise<PersistentContextEntry | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(uri);
        req.onsuccess = () => resolve((req.result as PersistentContextEntry) || null);
        req.onerror = () => resolve(null);
      });
      if (!entry || !Array.isArray(entry.tracks) || entry.savedAt <= cutoff) {
        return null;
      }
      if (expectedSnapshotId && entry.snapshotId && entry.snapshotId !== expectedSnapshotId) {
        return null;
      }
      this.memory.set(uri, entry);
      this.indexEntry(entry);
      return entry;
    } catch {
      return null;
    }
  }

  async write(uri: string, tracks: Track[], snapshotId?: string | null): Promise<void> {
    if (!uri || tracks.length === 0) return;
    const entry: PersistentContextEntry = {
      uri,
      tracks: tracks.map(sanitizeTrackForCache),
      snapshotId: snapshotId ?? null,
      savedAt: Date.now(),
    };
    this.memory.set(uri, entry);
    this.indexEntry(entry);
    this.notify();

    const db = await this.openDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      void this.trim(db);
    } catch {
      /* ignorar */
    }
  }

  async invalidate(uri: string): Promise<void> {
    this.memory.delete(uri);
    this.playlistTrackMembership.delete(uri);
    this.notify();
    const db = await this.openDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(uri);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      /* ignorar */
    }
  }

  private async trim(db: IDBDatabase): Promise<void> {
    try {
      const entries = await new Promise<PersistentContextEntry[]>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });
      if (entries.length <= MAX_ENTRIES) return;
      entries.sort((a, b) => a.savedAt - b.savedAt);
      const toDrop = entries.slice(0, entries.length - MAX_ENTRIES);
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const old of toDrop) {
        store.delete(old.uri);
        this.memory.delete(old.uri);
        this.playlistTrackMembership.delete(old.uri);
      }
    } catch {
      /* ignorar */
    }
  }

  /** Devuelve `true` si la pista ya aparece en alguna playlist vista/cacheada. */
  isTrackInAnyPlaylist(track: Pick<Track, 'id' | 'spotifyUri' | 'youtubeId'>): boolean {
    const key = canonicalTrackKey(track);
    for (const set of this.playlistTrackMembership.values()) {
      if (set.has(key) || (track.id && set.has(track.id)) || (track.spotifyUri && set.has(track.spotifyUri))) {
        return true;
      }
    }
    return false;
  }

  /** URIs de playlists cacheadas que contienen la pista dada. */
  getPlaylistsWithTrack(track: Pick<Track, 'id' | 'spotifyUri' | 'youtubeId'>): string[] {
    const key = canonicalTrackKey(track);
    const out: string[] = [];
    for (const [uri, set] of this.playlistTrackMembership.entries()) {
      if (set.has(key) || (track.id && set.has(track.id)) || (track.spotifyUri && set.has(track.spotifyUri))) {
        out.push(uri);
      }
    }
    return out;
  }

  async clear(): Promise<void> {
    this.memory.clear();
    this.playlistTrackMembership.clear();
    this.notify();
    const db = await this.openDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      /* ignorar */
    }
  }
}

export const persistentContextCache = new PersistentContextCache();

if (typeof window !== 'undefined') {
  void persistentContextCache.hydrate();
}
