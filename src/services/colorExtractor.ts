/**
 * colorExtractor — Dominant color extraction from cover art
 *
 * Uses OffscreenCanvas (64x64 downsample) + frequency-based quantization
 * to extract 2 dominant colors from an image URL.
 *
 * Optimizations:
 * - In-memory LRU Map + persistent localStorage cache (`aura3d_color_cache_v1`, 120 entries)
 *   so previously seen covers resolve in 0ms without re-downloading or re-decoding.
 * - Concurrent in-flight deduplication so multiple components sharing a cover
 *   trigger only a single Image + Canvas pass.
 * - Extraction runs inside requestIdleCallback to keep 60fps UI smooth.
 */

export interface ColorPair {
  primary: string;   // Most dominant color (hex)
  secondary: string; // Second dominant color (hex)
}

const STORAGE_KEY = 'aura3d_color_cache_v1';
const MAX_CACHE_ENTRIES = 120;

const cache = new Map<string, ColorPair>();
const inFlight = new Map<string, Promise<ColorPair>>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let hydrated = false;

const DEFAULT_COLORS: ColorPair = {
  primary: '#00f0ff',
  secondary: '#a855f7',
};

function hydrateCache(): void {
  if (hydrated) return;
  hydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'string' &&
        entry[1] &&
        typeof entry[1].primary === 'string' &&
        typeof entry[1].secondary === 'string'
      ) {
        cache.set(entry[0], { primary: entry[1].primary, secondary: entry[1].secondary });
      }
    }
  } catch {
    // Storage unavailable or corrupted: continue with memory cache only
  }
}

function schedulePersist(): void {
  if (typeof localStorage === 'undefined' || persistTimer !== null) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const entries = [...cache.entries()].slice(-MAX_CACHE_ENTRIES);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Ignore quota errors
    }
  }, 400);
}

function rememberColor(url: string, pair: ColorPair): void {
  if (cache.has(url)) {
    cache.delete(url);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(url, pair);
  // Skip persisting ephemeral blob: or data: URLs that won't survive reload
  if (!url.startsWith('blob:') && !url.startsWith('data:')) {
    schedulePersist();
  }
}

function componentToHex(c: number): string {
  // Recorta a 0..255: el centro de un bucket puede salirse del rango (256 → «100») y dejar un hex inválido
  return Math.min(255, Math.max(0, Math.round(c))).toString(16).padStart(2, '0');
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + componentToHex(r) + componentToHex(g) + componentToHex(b);
}

/** Euclidean distance in RGB space */
function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

/**
 * Quantize pixel data into dominant colors using frequency bucketing.
 * Buckets pixels into 8x8x8 color groups, returns top 2 by frequency.
 */
function quantize(data: Uint8ClampedArray): ColorPair {
  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];

    // Skip nearly-transparent pixels and near-black/near-white (not visually useful)
    if (a < 128) continue;
    const brightness = (r + g + b) / 3;
    if (brightness < 25 || brightness > 235) continue;

    // Bucket key: reduce to 5-bit color (32 levels per channel)
    const rB = Math.round(r / 8) * 8;
    const gB = Math.round(g / 8) * 8;
    const bB = Math.round(b / 8) * 8;
    const key = rB + ',' + gB + ',' + bB;

    const existing = buckets.get(key);
    if (existing) {
      existing.count++;
    } else {
      buckets.set(key, { r: rB, g: gB, b: bB, count: 1 });
    }
  }

  if (buckets.size === 0) return DEFAULT_COLORS;

  // Sort by frequency descending
  const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
  const primary = sorted[0];

  // Find a second color sufficiently different from the primary
  let secondary = sorted[1] || primary;
  for (const candidate of sorted.slice(1)) {
    if (colorDistance(primary.r, primary.g, primary.b, candidate.r, candidate.g, candidate.b) > 60) {
      secondary = candidate;
      break;
    }
  }

  return {
    primary: rgbToHex(primary.r, primary.g, primary.b),
    secondary: rgbToHex(secondary.r, secondary.g, secondary.b),
  };
}

/**
 * Extract the 2 dominant colors from an image URL.
 * Results are cached in memory and localStorage — repeated calls are instant.
 *
 * @param imageUrl  URL of the album cover or any image
 * @returns Promise resolving to { primary, secondary } hex colors
 */
export async function extractDominantColor(imageUrl: string): Promise<ColorPair> {
  if (!imageUrl) return DEFAULT_COLORS;
  hydrateCache();

  const cached = cache.get(imageUrl);
  if (cached) {
    // Refresh LRU recency
    cache.delete(imageUrl);
    cache.set(imageUrl, cached);
    return cached;
  }

  const pending = inFlight.get(imageUrl);
  if (pending) return pending;

  const task = new Promise<ColorPair>((resolve) => {
    const doExtract = () => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';

      img.onload = () => {
        try {
          const SIZE = 64;
          const canvas = new OffscreenCanvas(SIZE, SIZE);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(DEFAULT_COLORS);
            return;
          }
          ctx.drawImage(img, 0, 0, SIZE, SIZE);
          const imageData = ctx.getImageData(0, 0, SIZE, SIZE);
          const colors = quantize(imageData.data);
          rememberColor(imageUrl, colors);
          resolve(colors);
        } catch {
          resolve(DEFAULT_COLORS);
        }
      };

      img.onerror = () => resolve(DEFAULT_COLORS);
      img.src = imageUrl;
    };

    // Use requestIdleCallback when available to avoid blocking the main thread
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(doExtract, { timeout: 500 });
    } else {
      setTimeout(doExtract, 0);
    }
  }).finally(() => {
    inFlight.delete(imageUrl);
  });

  inFlight.set(imageUrl, task);
  return task;
}

/** Clear the color cache (e.g. when memory pressure is detected) */
export function clearColorCache(): void {
  cache.clear();
  inFlight.clear();
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export const extractDominantColors = extractDominantColor;
