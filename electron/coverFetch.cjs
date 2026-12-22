'use strict';

/**
 * electron/coverFetch.cjs — Proxy seguro de portadas en el proceso principal Electron
 * (inspirado en `tryliner/desktop/electron/cover-fetch.ts`).
 *
 * Permite extraer colores de portadas de YouTube Music (`googleusercontent.com`, `ggpht.com`,
 * `ytimg.com`) y Spotify (`scdn.co`) sin bloqueos CORS en `<canvas>`, aplicando una lista
 * blanca estricta de dominios HTTPS, límite de 5 MB y caché LRU en memoria.
 */

const ALLOWED_COVER_DOMAINS = [
  'ytimg.com',
  'ggpht.com',
  'googleusercontent.com',
  'scdn.co',
  'spotifycdn.com',
  'sndcdn.com',
  'mzstatic.com',
];

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_CACHED_ENTRY_BYTES = 256 * 1024;
const TIMEOUT_MS = 8000;
const MAX_CACHE_ENTRIES = 24;
const IMAGE_CONTENT_TYPE_RE = /^image\/(jpeg|jpg|png|webp|gif|avif)$/i;

const coverCache = new Map();

function isAllowedCoverUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_COVER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function cacheSet(key, value) {
  if (coverCache.has(key)) {
    coverCache.delete(key);
  } else if (coverCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = coverCache.keys().next().value;
    if (oldest !== undefined) coverCache.delete(oldest);
  }
  coverCache.set(key, value);
}

async function fetchCoverDataUrl(rawUrl, fetchImpl = globalThis.fetch) {
  if (!isAllowedCoverUrl(rawUrl) || typeof fetchImpl !== 'function') return null;
  const normalizedUrl = rawUrl.trim();

  const cached = coverCache.get(normalizedUrl);
  if (cached) {
    // Promover a más reciente (LRU)
    coverCache.delete(normalizedUrl);
    coverCache.set(normalizedUrl, cached);
    return cached;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;

  try {
    const response = await fetchImpl(normalizedUrl, {
      signal: controller?.signal,
    });
    if (!response || !response.ok) return null;
    if (response.url && !isAllowedCoverUrl(response.url)) return null;

    const rawType = response.headers?.get?.('content-type') || '';
    const contentType = rawType.split(';')[0].trim().toLowerCase();
    if (!IMAGE_CONTENT_TYPE_RE.test(contentType)) return null;

    const declaredLength = Number(response.headers?.get?.('content-length') || 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BYTES) return null;

    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_BYTES) return null;

    const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`;
    if (buf.length <= MAX_CACHED_ENTRY_BYTES) {
      cacheSet(normalizedUrl, dataUrl);
    }
    return dataUrl;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function clearCoverCache() {
  coverCache.clear();
}

module.exports = {
  ALLOWED_COVER_DOMAINS,
  isAllowedCoverUrl,
  fetchCoverDataUrl,
  clearCoverCache,
};
