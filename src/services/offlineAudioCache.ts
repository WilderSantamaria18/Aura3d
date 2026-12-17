import type { Track } from '../types/audio';
import { streamingPrefsService } from './streamingPrefsService';
import { resolveBackendBaseUrl } from './desktopBridge';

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

/** Clave canónica estable para deduplicar descargas de la misma canción entre varias playlists. */
export function getOfflineCanonicalId(track: Pick<Track, 'id' | 'youtubeId'>): string {
  if (track.youtubeId) return `yt_${track.youtubeId}`;
  return track.id;
}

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
      const canonicalId = getOfflineCanonicalId(track);
      const record: OfflineCachedTrack = {
        id: canonicalId,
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

  /** Auto-cachea una canción favorita en segundo plano si está habilitado y hay Wi-Fi (estilo Square). */
  async autoCacheFavoriteIfEnabled(track: Track): Promise<boolean> {
    const prefs = streamingPrefsService.get();
    if (!prefs.autoCacheFavorites) return false;
    if (!track.file && !track.youtubeId) return false;
    const res = await this.cacheTracksBatch([track]);
    return res.saved > 0;
  },

  async hasTrack(id: string): Promise<boolean> {
    if (!id) return false;
    try {
      const db = await openDb();
      const exists = await new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getKey(id);
        req.onsuccess = () => resolve(Boolean(req.result));
        req.onerror = () => reject(req.error);
      });
      db.close();
      return exists;
    } catch {
      return false;
    }
  },

  /**
   * Descarga/cachea en lote pistas locales o streams directos deduplicando por ID
   * (una canción en dos playlists nunca se guarda dos veces) y respetando Solo Wi-Fi.
   */
  async cacheTracksBatch(
    tracks: Track[],
    options: {
      ignoreWifiCheck?: boolean;
      onProgress?: (done: number, total: number, skipped: number) => void;
      signal?: AbortSignal;
    } = {}
  ): Promise<{ saved: number; skipped: number; failed: number; blockedReason?: string }> {
    if (!options.ignoreWifiCheck) {
      const check = streamingPrefsService.canDownloadNow();
      if (!check.allowed) {
        return { saved: 0, skipped: 0, failed: 0, blockedReason: check.reason };
      }
    }

    const seen = new Set<string>();
    const unique: Track[] = [];
    for (const t of tracks) {
      const key = t.youtubeId ? `yt_${t.youtubeId}` : t.id;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      unique.push(t);
    }

    let saved = 0;
    let skipped = 0;
    let failed = 0;
    const total = unique.length;

    for (let i = 0; i < unique.length; i++) {
      if (options.signal?.aborted) break;
      const track = unique[i];
      const canonicalId = getOfflineCanonicalId(track);
      const already = (await this.hasTrack(canonicalId)) || (canonicalId !== track.id && (await this.hasTrack(track.id)));
      if (already) {
        skipped += 1;
        options.onProgress?.(i + 1, total, skipped);
        continue;
      }

      if (track.file) {
        const ok = await this.saveTrackFile(track, track.file);
        if (ok) saved += 1;
        else failed += 1;
      } else if (track.youtubeId) {
        try {
          const baseUrl = resolveBackendBaseUrl();
          const res = await fetch(`${baseUrl}/api/youtube/stream?v=${encodeURIComponent(track.youtubeId)}`, {
            signal: options.signal,
          });
          if (res.ok) {
            const blob = await res.blob();
            const file = new File([blob], `${track.title}.webm`, {
              type: blob.type || 'audio/webm',
            });
            const ok = await this.saveTrackFile(track, file);
            if (ok) saved += 1;
            else failed += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      } else {
        skipped += 1;
      }

      options.onProgress?.(i + 1, total, skipped);
    }

    return { saved, skipped, failed };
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
