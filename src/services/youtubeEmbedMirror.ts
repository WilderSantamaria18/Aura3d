/**
 * youtubeEmbedMirror — Caché y resolvedor de espejos incrustables para vídeos de YouTube
 * bloqueados por discográficas (Error 101 / 150 / 153, p. ej. LatinAutor - UMPG / VEVO).
 *
 * Cuando YouTube bloquea la reproducción incrustada de un `videoId`, consulta
 * `/api/youtube/embeddable-mirror` para localizar una subida verificada (`status === 'OK'`
 * en el reproductor embebido) de la MISMA canción y duración equivalente, y guarda el
 * mapeo `originalId -> mirrorId` en memoria y `sessionStorage` para futuras reproducciones
 * instantáneas (0 ms) sin volver a mostrar la pantalla de error de YouTube.
 */
import { resolveBackendBaseUrl } from './desktopBridge';

const STORAGE_KEY = 'aura3d_yt_embed_mirrors_v1';
const MAX_ENTRIES = 150;
const REQUEST_TIMEOUT_MS = 7000;

export interface EmbeddableMirrorResult {
  embeddable: boolean;
  videoId: string;
  originalVideoId: string;
  mirrored: boolean;
  title?: string;
  duration?: number;
}

const mirrorCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<EmbeddableMirrorResult | null>>();

function loadFromSessionStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && typeof v === 'string' && k && v && k !== v) {
        mirrorCache.set(k, v);
      }
    }
  } catch {
    /* sessionStorage no disponible */
  }
}

function persistToSessionStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const obj: Record<string, string> = {};
    for (const [k, v] of mirrorCache.entries()) {
      obj[k] = v;
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* cuota llena o modo privado */
  }
}

loadFromSessionStorage();

/** Devuelve el `mirrorId` incrustable en 0 ms si este `videoId` ya fue rescatado antes. */
export function getCachedEmbeddableMirror(videoId: string | undefined | null): string | null {
  if (!videoId) return null;
  const clean = videoId.replace(/^yt_/, '').trim();
  if (!clean) return null;
  const mapped = mirrorCache.get(clean);
  return mapped && mapped !== clean ? mapped : null;
}

/** Registra un mapeo `blockedVideoId -> embeddableMirrorId` (LRU máx. 150 entradas). */
export function rememberEmbeddableMirror(originalId: string, mirrorId: string): void {
  const orig = originalId.replace(/^yt_/, '').trim();
  const mir = mirrorId.replace(/^yt_/, '').trim();
  if (!orig || !mir || orig === mir) return;
  if (mirrorCache.size >= MAX_ENTRIES && !mirrorCache.has(orig)) {
    const oldest = mirrorCache.keys().next().value;
    if (oldest) mirrorCache.delete(oldest);
  }
  mirrorCache.set(orig, mir);
  persistToSessionStorage();
}

/** Elimina un mapeo si el espejo también dejó de funcionar. */
export function forgetEmbeddableMirror(originalOrMirrorId: string): void {
  const clean = originalOrMirrorId.replace(/^yt_/, '').trim();
  if (!clean) return;
  let changed = false;
  if (mirrorCache.delete(clean)) changed = true;
  for (const [k, v] of [...mirrorCache.entries()]) {
    if (v === clean) {
      mirrorCache.delete(k);
      changed = true;
    }
  }
  if (changed) persistToSessionStorage();
}

/** Resuelve vía backend un vídeo incrustable verificado para la misma canción. */
export async function resolveEmbeddableYouTubeMirror(params: {
  videoId: string;
  title?: string;
  artist?: string;
  duration?: number;
  excludeIds?: string[];
}): Promise<EmbeddableMirrorResult | null> {
  const clean = params.videoId.replace(/^yt_/, '').trim();
  if (!clean) return null;

  const excludeList = Array.from(
    new Set(
      (params.excludeIds || [])
        .map((id) => id.replace(/^yt_/, '').trim())
        .filter(Boolean)
    )
  );
  const cacheKey = `${clean}|${excludeList.join(',')}`;
  const existing = inFlightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<EmbeddableMirrorResult | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const qs = new URLSearchParams({ v: clean });
      if (params.title) qs.set('title', params.title);
      if (params.artist) qs.set('artist', params.artist);
      if (params.duration && params.duration > 0) qs.set('duration', String(Math.round(params.duration)));
      if (excludeList.length > 0) qs.set('exclude', excludeList.join(','));

      const url = `${resolveBackendBaseUrl()}/api/youtube/embeddable-mirror?${qs.toString()}`;
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      const data = (await res.json()) as EmbeddableMirrorResult;
      if (data?.embeddable && data.videoId && data.videoId !== clean) {
        rememberEmbeddableMirror(clean, data.videoId);
        return data;
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, promise);
  return promise;
}

/** Sólo para tests. */
export function resetEmbeddableMirrorCache(): void {
  mirrorCache.clear();
  inFlightRequests.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignorar */
    }
  }
}
