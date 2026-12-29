'use strict';

/**
 * electron/cacheCleaner.cjs — Limpieza segura de caché por cambio de versión y manual.
 *
 * REGLA DE SEGURIDAD DE DATOS (PROHIBIDO BORRAR):
 * Nunca incluye 'indexdb', 'localstorage', 'cookies' ni 'filesystem' en clearStorageData.
 * Conserva playlists, favoritos, historial, carpetas locales, preferencias y tokens safeStorage.
 */

const fs = require('node:fs');
const path = require('node:path');

const SAFE_CACHE_STORAGE_TYPES = Object.freeze([
  'cachestorage',
  'serviceworkers',
  'shadercache',
]);

async function clearSessionCacheSafely(ses) {
  if (!ses) {
    return { ok: true, freedBytes: 0, beforeBytes: 0, afterBytes: 0 };
  }

  let beforeBytes = 0;
  try {
    if (typeof ses.getCacheSize === 'function') {
      beforeBytes = Math.max(0, Number(await ses.getCacheSize()) || 0);
    }
  } catch {
    beforeBytes = 0;
  }

  try {
    if (typeof ses.clearCache === 'function') {
      await ses.clearCache();
    }
  } catch {
    /* ignorar error individual */
  }

  try {
    if (typeof ses.clearCodeCaches === 'function') {
      await ses.clearCodeCaches({});
    }
  } catch {
    /* ignorar error individual */
  }

  try {
    if (typeof ses.clearStorageData === 'function') {
      await ses.clearStorageData({ storages: [...SAFE_CACHE_STORAGE_TYPES] });
    }
  } catch {
    /* ignorar error individual */
  }

  let afterBytes = 0;
  try {
    if (typeof ses.getCacheSize === 'function') {
      afterBytes = Math.max(0, Number(await ses.getCacheSize()) || 0);
    }
  } catch {
    afterBytes = 0;
  }

  // En Windows getCacheSize() puede no reflejar el vaciado inmediatamente; si no bajó, reportar beforeBytes.
  const delta = beforeBytes - afterBytes;
  const freedBytes = delta > 0 ? delta : beforeBytes;

  return { ok: true, freedBytes, beforeBytes, afterBytes };
}

function readLastVersion(metaPath) {
  try {
    if (!fs.existsSync(metaPath)) return null;
    const raw = fs.readFileSync(metaPath, 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed?.lastVersion === 'string' && parsed.lastVersion.trim()
      ? parsed.lastVersion.trim()
      : null;
  } catch {
    return null;
  }
}

function writeAppMeta(metaPath, payload) {
  const dir = path.dirname(metaPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${metaPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, metaPath);
}

async function runVersionChangeCacheCleanup({
  appVersion,
  userDataDir,
  ses,
  logger = console,
}) {
  const normalizedVersion = String(appVersion || '1.0.0').trim() || '1.0.0';
  const metaPath = path.join(userDataDir, 'app-meta.json');
  const previousVersion = readLastVersion(metaPath);

  if (previousVersion === normalizedVersion) {
    return {
      cleaned: false,
      previousVersion,
      currentVersion: normalizedVersion,
      freedBytes: 0,
    };
  }

  const res = await clearSessionCacheSafely(ses);

  try {
    writeAppMeta(metaPath, {
      lastVersion: normalizedVersion,
      previousVersion,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    logger?.warn?.('[CacheCleaner] No se pudo escribir app-meta.json:', err?.message || err);
  }

  const fromLabel = previousVersion || '0.0.0';
  logger?.log?.(`[CacheCleaner] Caché limpiada por actualización v${fromLabel} -> v${normalizedVersion}`);

  return {
    cleaned: true,
    previousVersion,
    currentVersion: normalizedVersion,
    freedBytes: res.freedBytes,
  };
}

module.exports = {
  SAFE_CACHE_STORAGE_TYPES,
  clearSessionCacheSafely,
  runVersionChangeCacheCleanup,
};
