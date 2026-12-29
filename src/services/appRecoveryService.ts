/**
 * appRecoveryService — Limpieza automática de caché por cambio de versión y
 * recuperación automática de errores HMR / chunks obsoletos con protección anti-bucle.
 *
 * REGLA DE SEGURIDAD DE DATOS:
 * Nunca borra playlists, favoritos, historial, carpetas locales, preferencias ni tokens
 * de sesión (ni en localStorage ni en IndexedDB ni en safeStorage).
 */

import { catalogCacheService } from './catalogCacheService';
import { youtubeAuthService } from './youtubeAuthService';
import { clearArtworkResolverCache } from './artworkResolverCache';

export const APP_VERSION_STORAGE_KEY = 'auralis_app_version';
export const LAST_AUTO_RELOAD_KEY = 'auralis_last_auto_reload';
export const AUTO_RELOAD_COOLDOWN_MS = 15_000;

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface CacheStorageLike {
  keys: () => Promise<string[]>;
  delete: (cacheName: string) => Promise<boolean>;
}

export interface VersionCacheCheckResult {
  cleaned: boolean;
  previousVersion: string | null;
  currentVersion: string;
  clearedCaches: number;
}

export interface AutoReloadResult {
  triggered: boolean;
  reason: 'reloaded' | 'cooldown';
}

export function getCurrentFrontendVersion(): string {
  if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
    return String(__APP_VERSION__);
  }
  const envVersion = (import.meta.env?.VITE_APP_VERSION as string | undefined) || '';
  return envVersion.trim() || '1.0.0';
}

/**
 * Limpia únicamente cachés temporales en memoria RAM.
 * NO toca localStorage de usuario, playlists, favoritos, historial ni sesiones.
 */
export function clearTemporaryMemoryCachesOnly(): void {
  try {
    catalogCacheService.clear();
  } catch {
    /* ignorar */
  }
  try {
    clearArtworkResolverCache();
  } catch {
    /* ignorar */
  }
  try {
    youtubeAuthService.clearMemoryCache();
  } catch {
    /* ignorar */
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('aura:purge-memory-caches'));
    } catch {
      /* ignorar */
    }
  }
}

export async function checkAndCleanFrontendVersionCache(
  currentVersion: string,
  deps: {
    storage?: StorageLike | null;
    cachesApi?: CacheStorageLike | null;
    onClearMemoryCaches?: () => void;
  } = {}
): Promise<VersionCacheCheckResult> {
  const normalizedVersion = String(currentVersion || '1.0.0').trim() || '1.0.0';
  const storage =
    deps.storage !== undefined
      ? deps.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const cachesApi =
    deps.cachesApi !== undefined
      ? deps.cachesApi
      : typeof window !== 'undefined' && 'caches' in window
        ? window.caches
        : null;
  const onClearMemoryCaches = deps.onClearMemoryCaches ?? clearTemporaryMemoryCachesOnly;

  let previousVersion: string | null = null;
  try {
    previousVersion = storage?.getItem(APP_VERSION_STORAGE_KEY) ?? null;
  } catch {
    previousVersion = null;
  }

  if (previousVersion === normalizedVersion) {
    return {
      cleaned: false,
      previousVersion,
      currentVersion: normalizedVersion,
      clearedCaches: 0,
    };
  }

  let clearedCaches = 0;
  if (cachesApi) {
    try {
      const names = await cachesApi.keys();
      await Promise.all(names.map((name) => cachesApi.delete(name)));
      clearedCaches = names.length;
    } catch {
      /* ignorar */
    }
  }

  try {
    onClearMemoryCaches();
  } catch {
    /* ignorar */
  }

  try {
    storage?.setItem(APP_VERSION_STORAGE_KEY, normalizedVersion);
  } catch {
    /* ignorar */
  }

  return {
    cleaned: true,
    previousVersion,
    currentVersion: normalizedVersion,
    clearedCaches,
  };
}

function extractErrorMessage(errorOrMessage: unknown): string {
  if (!errorOrMessage) return '';
  if (typeof errorOrMessage === 'string') return errorOrMessage;
  if (errorOrMessage instanceof Error) {
    return `${errorOrMessage.name}: ${errorOrMessage.message}`;
  }
  if (typeof errorOrMessage === 'object') {
    const obj = errorOrMessage as {
      name?: unknown;
      message?: unknown;
      reason?: unknown;
      error?: unknown;
    };
    const parts: string[] = [];
    if (typeof obj.name === 'string') parts.push(obj.name);
    if (typeof obj.message === 'string') parts.push(obj.message);
    if (obj.reason) parts.push(extractErrorMessage(obj.reason));
    if (obj.error) parts.push(extractErrorMessage(obj.error));
    return parts.join(' ');
  }
  return String(errorOrMessage);
}

const CHUNK_ERROR_PATTERNS = [
  /ChunkLoadError/i,
  /Loading chunk \d+ failed/i,
  /Loading CSS chunk \d+ failed/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
];

const DEV_HMR_HOOK_ERROR_PATTERNS = [
  /Should have a queue/i,
  /Rendered more hooks than during the previous render/i,
  /Rendered fewer hooks than expected/i,
  /Invalid hook call/i,
  /Cannot read properties of null \(reading ['"]useState['"]\)/i,
  /Cannot read properties of null \(reading ['"]useEffect['"]\)/i,
];

export function isRecoverableChunkOrHmrError(
  errorOrMessage: unknown,
  isDev: boolean = Boolean(import.meta.env?.DEV)
): boolean {
  const message = extractErrorMessage(errorOrMessage);
  if (!message) return false;
  if (CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message))) {
    return true;
  }
  if (isDev && DEV_HMR_HOOK_ERROR_PATTERNS.some((pattern) => pattern.test(message))) {
    return true;
  }
  return false;
}

export function canTriggerAutoReload(
  now: number = Date.now(),
  sessionStore: StorageLike | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null
): boolean {
  if (!sessionStore) return true;
  try {
    const raw = sessionStore.getItem(LAST_AUTO_RELOAD_KEY);
    if (!raw) return true;
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs) || lastTs <= 0) return true;
    return now - lastTs >= AUTO_RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

export function triggerCleanReload(): void {
  if (typeof window === 'undefined') return;
  const hardReload = window.electronAPI?.hardReload;
  if (typeof hardReload === 'function') {
    void hardReload().catch(() => {
      window.location.reload();
    });
    return;
  }
  window.location.reload();
}

export function attemptProtectedAutoReload(options: {
  now?: number;
  sessionStore?: StorageLike | null;
  onClearMemoryCaches?: () => void;
  reloadFn?: () => void;
} = {}): AutoReloadResult {
  const now = options.now ?? Date.now();
  const sessionStore =
    options.sessionStore !== undefined
      ? options.sessionStore
      : typeof sessionStorage !== 'undefined'
        ? sessionStorage
        : null;

  if (!canTriggerAutoReload(now, sessionStore)) {
    return { triggered: false, reason: 'cooldown' };
  }

  try {
    sessionStore?.setItem(LAST_AUTO_RELOAD_KEY, String(now));
  } catch {
    /* ignorar */
  }

  try {
    (options.onClearMemoryCaches ?? clearTemporaryMemoryCachesOnly)();
  } catch {
    /* ignorar */
  }

  try {
    (options.reloadFn ?? triggerCleanReload)();
  } catch {
    /* ignorar */
  }

  return { triggered: true, reason: 'reloaded' };
}

export function installGlobalChunkRecoveryListeners(
  isDev: boolean = Boolean(import.meta.env?.DEV)
): () => void {
  if (typeof window === 'undefined') return () => {};

  const onPreloadError = (ev: Event) => {
    ev.preventDefault?.();
    attemptProtectedAutoReload();
  };

  const onError = (ev: ErrorEvent) => {
    if (isRecoverableChunkOrHmrError(ev.error || ev.message, isDev)) {
      attemptProtectedAutoReload();
    }
  };

  const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
    if (isRecoverableChunkOrHmrError(ev.reason, isDev)) {
      attemptProtectedAutoReload();
    }
  };

  window.addEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('vite:preloadError', onPreloadError);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
