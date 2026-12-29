/**
 * appCleanupService — Diagnóstico y limpieza de caché / RAM para Auralis (PC / Web).
 *
 * Libera cachés en memoria (Catálogo, Letras), cachés del navegador (Cache API) y
 * opcionalmente pistas offline en IndexedDB, manteniendo intactas la sesión de Spotify,
 * favoritos, playlists y ajustes visuales.
 */
import { catalogCacheService } from './catalogCacheService';
import { audioEngine } from './audioEngine';
import { lyricsPipeline } from './lyrics/lyricsPipeline';
import { offlineAudioCache } from './offlineAudioCache';
import { youtubeAuthService } from './youtubeAuthService';
import { purgeAllBoundedCaches } from '../utils/boundedLruCache';
import { clearArtworkResolverCache } from './artworkResolverCache';

export interface AppCacheStats {
  catalogEntries: number;
  lyricsEntries: number;
  offlineTracks: number;
  offlineBytes: number;
  swCaches: number;
  jsHeapMB: number | null;
}

export interface AppCleanupResult {
  clearedEntries: number;
  freedOfflineBytes: number;
  freedBytes: number;
  electronCleared: boolean;
  clearedSwCaches: number;
  freedHeapMB: number;
}

const CACHE_LOCALSTORAGE_PREFIXES = [
  'aura3d_lyrics_cache_',
  'aura3d_yt_captions_',
  'aura3d_sponsorblock_',
  'aura3d_artist_cache_',
  'aura3d_catalog_cache_',
];

interface PerformanceWithMemory extends Performance {
  memory?: {
    usedJSHeapSize: number;
    totalJSHeapSize: number;
    jsHeapSizeLimit: number;
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function getAppCacheStats(): Promise<AppCacheStats> {
  const catalogStats = catalogCacheService.getStats();
  const lyricsStats = lyricsPipeline.stats();
  const offlineList = await offlineAudioCache.listTracks().catch(() => []);
  const offlineBytes = offlineList.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);

  let swCaches = 0;
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      swCaches = keys.length;
    } catch {
      swCaches = 0;
    }
  }

  let jsHeapMB: number | null = null;
  if (typeof performance !== 'undefined') {
    const perf = performance as PerformanceWithMemory;
    if (perf.memory && Number.isFinite(perf.memory.usedJSHeapSize)) {
      jsHeapMB = Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
    }
  }

  return {
    catalogEntries: catalogStats.size,
    lyricsEntries: lyricsStats.positives + lyricsStats.negatives,
    offlineTracks: offlineList.length,
    offlineBytes,
    swCaches,
    jsHeapMB,
  };
}

export async function clearAppCache(options: { includeOfflineAudio?: boolean } = {}): Promise<AppCleanupResult> {
  const before = await getAppCacheStats();
  let clearedEntries = before.catalogEntries + before.lyricsEntries + purgeAllBoundedCaches();
  let freedOfflineBytes = 0;
  let clearedSwCaches = 0;

  // 1. Cachés en memoria (Catálogo LRU + Pipeline de letras + Portadas + YouTube OAuth/Catálogo + AudioBuffers de reverb)
  catalogCacheService.clear();
  lyricsPipeline.clear();
  youtubeAuthService.clearMemoryCache();
  clearArtworkResolverCache();
  audioEngine.clearCachedAudioBuffers();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aura:purge-memory-caches'));
  }
  if (typeof performance !== 'undefined') {
    try {
      performance.clearResourceTimings?.();
      performance.clearMarks?.();
      performance.clearMeasures?.();
    } catch {
      /* ignorar */
    }
  }

  // 2. Claves temporales de caché en localStorage (preservando sesión, ajustes y playlists)
  if (typeof localStorage !== 'undefined') {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && CACHE_LOCALSTORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        localStorage.removeItem(key);
        clearedEntries += 1;
      }
    } catch {
      /* ignorar errores de cuota/seguridad */
    }
  }

  // 3. Cache API (PWA / assets en caché del navegador)
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const cacheNames = await window.caches.keys();
      await Promise.all(cacheNames.map((name) => window.caches.delete(name)));
      clearedSwCaches = cacheNames.length;
    } catch {
      /* ignorar */
    }
  }

  // 3b. Caché de sesión de Electron (HTTP, code caches, cachestorage, serviceworkers, shadercache)
  // Sin tocar indexeddb, localstorage, cookies ni tokens safeStorage.
  let electronFreedBytes = 0;
  let electronCleared = false;
  if (typeof window !== 'undefined' && typeof window.electronAPI?.clearAppCache === 'function') {
    try {
      const electronRes = await window.electronAPI.clearAppCache();
      if (electronRes?.ok) {
        electronCleared = true;
        electronFreedBytes = Math.max(0, Number(electronRes.freedBytes) || 0);
      }
    } catch {
      /* ignorar */
    }
  }

  // 4. Audio offline en IndexedDB (solo si el usuario lo solicita explícitamente)
  if (options.includeOfflineAudio) {
    const removedTracks = await offlineAudioCache.clearAll();
    clearedEntries += removedTracks;
    freedOfflineBytes = before.offlineBytes;
  }

  // 5. Recolección de basura opcional si está expuesta en el runtime (Electron/DevTools)
  try {
    const maybeGc = (globalThis as unknown as { gc?: () => void }).gc;
    if (typeof maybeGc === 'function') maybeGc();
  } catch {
    /* ignorar */
  }

  // Esperar un breve tick para medir la memoria liberada real
  await new Promise((r) => setTimeout(r, 60));
  const after = await getAppCacheStats();
  const freedHeapMB =
    before.jsHeapMB !== null && after.jsHeapMB !== null
      ? Math.max(0, Math.round((before.jsHeapMB - after.jsHeapMB) * 10) / 10)
      : 0;

  return {
    clearedEntries,
    freedOfflineBytes,
    freedBytes: electronFreedBytes + freedOfflineBytes,
    electronCleared,
    clearedSwCaches,
    freedHeapMB,
  };
}
