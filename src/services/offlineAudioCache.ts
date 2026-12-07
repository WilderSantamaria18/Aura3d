import type { Track } from '../types/audio';

const DB_NAME = 'aura3d_offline_audio_v1';
const STORE_NAME = 'tracks';
const DB_VERSION = 1;

export interface OfflineCachedTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: number;
  coverUrl?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  savedAt: number;
  blob: Blob;
}

export type OfflineTrackMeta = Omit<OfflineCachedTrack, 'blob'>;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('No se pudo abrir IndexedDB'));
  });
}

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}

export const offlineAudioCache = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async saveTrackFile(track: Track, file: File): Promise<boolean> {
    // Limitar a archivos razonables (< 80 MB) para no saturar cuota del navegador
    if (!file || file.size > 80 * 1024 * 1024) return false;
    try {
      const db = await openDb();
      const record: OfflineCachedTrack = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        duration: track.duration || 0,
        coverUrl: track.coverUrl,
        fileName: file.name,
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        savedAt: Date.now(),
        blob: file,
      };
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      notify();
      return true;
    } catch {
      return false;
    }
  },

  async listTracks(): Promise<OfflineTrackMeta[]> {
    try {
      const db = await openDb();
      const items = await new Promise<OfflineCachedTrack[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as OfflineCachedTrack[]) || []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return items
        .map(({ blob: _blob, ...meta }) => meta)
        .sort((a, b) => b.savedAt - a.savedAt);
    } catch {
      return [];
    }
  },

  async getTrackFile(id: string): Promise<{ meta: OfflineTrackMeta; file: File } | null> {
    try {
      const db = await openDb();
      const rec = await new Promise<OfflineCachedTrack | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result as OfflineCachedTrack | undefined);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (!rec || !rec.blob) return null;
      const { blob, ...meta } = rec;
      const file = new File([blob], rec.fileName || `${rec.title}.mp3`, {
        type: rec.mimeType || 'audio/mpeg',
      });
      return { meta, file };
    } catch {
      return null;
    }
  },

  async removeTrack(id: string): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      notify();
    } catch {
      /* ignorar */
    }
  },

  async clearAll(): Promise<number> {
    try {
      const existing = await this.listTracks();
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      notify();
      return existing.length;
    } catch {
      return 0;
    }
  },
};
