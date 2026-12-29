import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    clearCachedAudioBuffers: vi.fn(),
  },
  AudioEngine: {
    getInstance: () => ({
      clearCachedAudioBuffers: vi.fn(),
    }),
  },
}));

import {
  APP_VERSION_STORAGE_KEY,
  AUTO_RELOAD_COOLDOWN_MS,
  LAST_AUTO_RELOAD_KEY,
  attemptProtectedAutoReload,
  checkAndCleanFrontendVersionCache,
  isRecoverableChunkOrHmrError,
} from '../services/appRecoveryService';
import { clearAppCache } from '../services/appCleanupService';

const require = createRequire(import.meta.url);
const {
  SAFE_CACHE_STORAGE_TYPES,
  clearSessionCacheSafely,
  runVersionChangeCacheCleanup,
} = require('../../electron/cacheCleaner.cjs') as {
  SAFE_CACHE_STORAGE_TYPES: readonly string[];
  clearSessionCacheSafely: (ses: unknown) => Promise<{
    ok: boolean;
    freedBytes: number;
    beforeBytes: number;
    afterBytes: number;
  }>;
  runVersionChangeCacheCleanup: (args: {
    appVersion: string;
    userDataDir: string;
    ses: unknown;
    logger?: { log?: (...a: unknown[]) => void; warn?: (...a: unknown[]) => void };
  }) => Promise<{
    cleaned: boolean;
    previousVersion: string | null;
    currentVersion: string;
    freedBytes: number;
  }>;
};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('Electron cacheCleaner.cjs', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-cache-cleaner-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignorar */
    }
  });

  it('limpia caché solo con storages seguros al cambiar de versión y actualiza app-meta.json', async () => {
    const metaPath = path.join(tmpDir, 'app-meta.json');
    fs.writeFileSync(metaPath, JSON.stringify({ lastVersion: '1.0.55' }), 'utf8');

    const getCacheSize = vi
      .fn()
      .mockResolvedValueOnce(42 * 1024 * 1024)
      .mockResolvedValueOnce(0);
    const clearCache = vi.fn().mockResolvedValue(undefined);
    const clearCodeCaches = vi.fn().mockResolvedValue(undefined);
    const clearStorageData = vi.fn().mockResolvedValue(undefined);
    const log = vi.fn();

    const result = await runVersionChangeCacheCleanup({
      appVersion: '1.0.56',
      userDataDir: tmpDir,
      ses: { getCacheSize, clearCache, clearCodeCaches, clearStorageData },
      logger: { log },
    });

    expect(result.cleaned).toBe(true);
    expect(result.previousVersion).toBe('1.0.55');
    expect(result.currentVersion).toBe('1.0.56');
    expect(result.freedBytes).toBe(42 * 1024 * 1024);

    expect(clearCache).toHaveBeenCalledTimes(1);
    expect(clearCodeCaches).toHaveBeenCalledWith({});
    expect(clearStorageData).toHaveBeenCalledWith({
      storages: ['cachestorage', 'serviceworkers', 'shadercache'],
    });
    expect(SAFE_CACHE_STORAGE_TYPES).not.toContain('indexdb');
    expect(SAFE_CACHE_STORAGE_TYPES).not.toContain('localstorage');
    expect(SAFE_CACHE_STORAGE_TYPES).not.toContain('cookies');

    const savedMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect(savedMeta.lastVersion).toBe('1.0.56');
    expect(log).toHaveBeenCalledWith(
      '[CacheCleaner] Caché limpiada por actualización v1.0.55 -> v1.0.56'
    );
  });

  it('no limpia nada cuando la versión coincide con app-meta.json', async () => {
    const metaPath = path.join(tmpDir, 'app-meta.json');
    fs.writeFileSync(metaPath, JSON.stringify({ lastVersion: '1.0.56' }), 'utf8');

    const clearCache = vi.fn().mockResolvedValue(undefined);
    const clearCodeCaches = vi.fn().mockResolvedValue(undefined);
    const clearStorageData = vi.fn().mockResolvedValue(undefined);

    const result = await runVersionChangeCacheCleanup({
      appVersion: '1.0.56',
      userDataDir: tmpDir,
      ses: { clearCache, clearCodeCaches, clearStorageData },
      logger: { log: vi.fn() },
    });

    expect(result.cleaned).toBe(false);
    expect(clearCache).not.toHaveBeenCalled();
    expect(clearCodeCaches).not.toHaveBeenCalled();
    expect(clearStorageData).not.toHaveBeenCalled();
  });

  it('clearSessionCacheSafely reporta beforeBytes cuando getCacheSize no baja síncronamente', async () => {
    const ses = {
      getCacheSize: vi.fn().mockResolvedValue(15_000_000),
      clearCache: vi.fn().mockResolvedValue(undefined),
      clearCodeCaches: vi.fn().mockResolvedValue(undefined),
      clearStorageData: vi.fn().mockResolvedValue(undefined),
    };
    const res = await clearSessionCacheSafely(ses);
    expect(res.ok).toBe(true);
    expect(res.freedBytes).toBe(15_000_000);
  });
});

describe('Frontend version-change cache cleanup & auto-reload guard', () => {
  it('limpia Cache API y memoria temporal al cambiar versión sin borrar playlists ni tokens', async () => {
    const storage = createMemoryStorage({
      [APP_VERSION_STORAGE_KEY]: '1.0.55',
      auralis_playlists_v1: '[{"id":"p1"}]',
      auralis_favorites_v1: '["t1"]',
      aura3d_auth_token: 'secret-token',
    });
    const deleted: string[] = [];
    const cachesApi = {
      keys: vi.fn().mockResolvedValue(['aura3d-static-v1', 'aura3d-media-assets']),
      delete: vi.fn(async (name: string) => {
        deleted.push(name);
        return true;
      }),
    };
    const onClearMemoryCaches = vi.fn();

    const first = await checkAndCleanFrontendVersionCache('1.0.56', {
      storage,
      cachesApi,
      onClearMemoryCaches,
    });

    expect(first.cleaned).toBe(true);
    expect(first.clearedCaches).toBe(2);
    expect(deleted).toEqual(['aura3d-static-v1', 'aura3d-media-assets']);
    expect(onClearMemoryCaches).toHaveBeenCalledTimes(1);
    expect(storage.getItem(APP_VERSION_STORAGE_KEY)).toBe('1.0.56');
    expect(storage.getItem('auralis_playlists_v1')).toBe('[{"id":"p1"}]');
    expect(storage.getItem('auralis_favorites_v1')).toBe('["t1"]');
    expect(storage.getItem('aura3d_auth_token')).toBe('secret-token');

    const second = await checkAndCleanFrontendVersionCache('1.0.56', {
      storage,
      cachesApi,
      onClearMemoryCaches,
    });
    expect(second.cleaned).toBe(false);
    expect(onClearMemoryCaches).toHaveBeenCalledTimes(1);
  });

  it('detecta errores de chunks y errores HMR solo en desarrollo', () => {
    expect(
      isRecoverableChunkOrHmrError(
        new Error('Failed to fetch dynamically imported module: /assets/Foo.js'),
        false
      )
    ).toBe(true);
    expect(isRecoverableChunkOrHmrError(new Error('ChunkLoadError: Loading chunk 12 failed'), false)).toBe(true);
    expect(isRecoverableChunkOrHmrError(new Error('Should have a queue.'), true)).toBe(true);
    expect(isRecoverableChunkOrHmrError(new Error('Should have a queue.'), false)).toBe(false);
    expect(isRecoverableChunkOrHmrError(new Error('Random unrelated error'), true)).toBe(false);
  });

  it('protege contra bucles infinitos permitiendo máximo 1 recarga cada 15 segundos', () => {
    const sessionStore = createMemoryStorage();
    const reloadFn = vi.fn();
    const onClearMemoryCaches = vi.fn();
    const t0 = 1_700_000_000_000;

    const first = attemptProtectedAutoReload({
      now: t0,
      sessionStore,
      reloadFn,
      onClearMemoryCaches,
    });
    expect(first).toEqual({ triggered: true, reason: 'reloaded' });
    expect(reloadFn).toHaveBeenCalledTimes(1);
    expect(sessionStore.getItem(LAST_AUTO_RELOAD_KEY)).toBe(String(t0));

    const blocked = attemptProtectedAutoReload({
      now: t0 + 5_000,
      sessionStore,
      reloadFn,
      onClearMemoryCaches,
    });
    expect(blocked).toEqual({ triggered: false, reason: 'cooldown' });
    expect(reloadFn).toHaveBeenCalledTimes(1);

    const afterCooldown = attemptProtectedAutoReload({
      now: t0 + AUTO_RELOAD_COOLDOWN_MS + 1_000,
      sessionStore,
      reloadFn,
      onClearMemoryCaches,
    });
    expect(afterCooldown).toEqual({ triggered: true, reason: 'reloaded' });
    expect(reloadFn).toHaveBeenCalledTimes(2);
  });
});

describe('clearAppCache data safety', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('conserva playlists, favoritos, historial y sesiones al limpiar caché manual e integra freedBytes de Electron', async () => {
    const mockStorage = createMemoryStorage({
      auralis_playlists_v1: '[{"id":"pl1","name":"Favoritas"}]',
      auralis_favorites_v1: '["track-1","track-2"]',
      aura3d_yt_playlists_cache_v1: '[{"id":"yt-pl"}]',
      aura3d_auth_token: 'yt-token',
      auralis_jwt_token: 'jwt-token',
      aura3d_playback_history: '[{"id":"h1"}]',
      aura3d_search_history: '["bad bunny"]',
      aura3d_lyrics_cache_old: 'stale-lyric',
      aura3d_artist_cache_old: 'stale-artist',
    });

    const electronClearAppCache = vi.fn().mockResolvedValue({
      ok: true,
      freedBytes: 42 * 1024 * 1024,
    });

    const mockWindow = {
      dispatchEvent: vi.fn(),
      electronAPI: {
        isDesktop: true as const,
        platform: 'win32',
        clearAppCache: electronClearAppCache,
      },
      caches: {
        keys: vi.fn().mockResolvedValue(['aura3d-media-assets']),
        delete: vi.fn().mockResolvedValue(true),
      },
    };

    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      configurable: true,
      writable: true,
    });

    const result = await clearAppCache({ includeOfflineAudio: false });

    expect(electronClearAppCache).toHaveBeenCalledTimes(1);
    expect(result.electronCleared).toBe(true);
    expect(result.freedBytes).toBe(42 * 1024 * 1024);

    // Cachés temporales sí se eliminan
    expect(mockStorage.getItem('aura3d_lyrics_cache_old')).toBeNull();
    expect(mockStorage.getItem('aura3d_artist_cache_old')).toBeNull();

    // Datos de usuario 100% intactos
    expect(mockStorage.getItem('auralis_playlists_v1')).toBe('[{"id":"pl1","name":"Favoritas"}]');
    expect(mockStorage.getItem('auralis_favorites_v1')).toBe('["track-1","track-2"]');
    expect(mockStorage.getItem('aura3d_yt_playlists_cache_v1')).toBe('[{"id":"yt-pl"}]');
    expect(mockStorage.getItem('aura3d_auth_token')).toBe('yt-token');
    expect(mockStorage.getItem('auralis_jwt_token')).toBe('jwt-token');
    expect(mockStorage.getItem('aura3d_playback_history')).toBe('[{"id":"h1"}]');
    expect(mockStorage.getItem('aura3d_search_history')).toBe('["bad bunny"]');
  });
});
