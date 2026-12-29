/**
 * Ejecución y clasificación de un paso del pipeline de letras.
 *
 * La clasificación es lo que permite tratar distinto un 404 (esa combinación no existe
 * → siguiente paso) de un 503/429 (proveedor saturado → backoff, no multiplicar consultas).
 */
import type { EnhancedLyricsData } from '../../types/lyrics';
import {
  cleanLrclibQueryText,
  isValidRealAlbumForLrclib,
  type LyricsQueryStep,
} from '../../utils/musicMetadata';
import { parseEnhancedLRC, plainTextToLines } from './lyricsParsing';
import { compareLyricsCandidates, scoreLyricsCandidate } from './lyricsCandidateScoring';

export type LyricsOutcomeKind = 'ok' | 'not_found' | 'transient' | 'error';

export interface LyricsStepOutcome {
  kind: LyricsOutcomeKind;
  step: LyricsQueryStep;
  data?: EnhancedLyricsData;
  status?: number;
  retryAfterMs?: number;
}

export interface LyricsMatchHints {
  title?: string;
  artist?: string;
  duration?: number;
  durationTrusted?: boolean;
}

export interface LyricsStepDeps {
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
  hints?: LyricsMatchHints;
  /** Presupuesto de la petición HTTP. Sin esto, un proveedor que acepta la conexión y no
   *  responde dejaría la búsqueda de letras en «cargando» para siempre. */
  timeoutMs?: number;
}

/** Tiempo máximo por petición HTTP de letras. */
export const LYRICS_REQUEST_TIMEOUT_MS = 8000;

const LRCLIB_STEP_IDS = new Set([
  'lrclib-exact',
  'lrclib-simple',
  'lrclib-search',
  'lrclib-search-fields',
  'lrclib-search-q',
]);

export function isLrclibStep(step: LyricsQueryStep): boolean {
  return LRCLIB_STEP_IDS.has(step.id);
}

/** 404/400/422 = no existe · 429/5xx = transitorio · resto = error del proveedor. */
export function classifyStatus(status: number): LyricsOutcomeKind {
  if (status === 404 || status === 400 || status === 422) return 'not_found';
  if (status === 429) return 'transient';
  if (status >= 500) return 'transient';
  return 'error';
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 8000);
  return undefined;
}

interface LrclibRecord {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number;
  artistName?: string;
  trackName?: string;
  albumName?: string;
}

function hasLyrics(record: LrclibRecord | undefined | null): boolean {
  return Boolean(record && (record.syncedLyrics || record.plainLyrics));
}

function normalizeCompare(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Elige el mejor registro válido de `/api/search` por coincidencia real (syncTier solo desempata). */
export function pickBestLrclibRecord(
  records: LrclibRecord[],
  hints: LyricsMatchHints = {}
): LrclibRecord | undefined {
  const usable = (records || []).filter((record) => hasLyrics(record));
  if (usable.length === 0) return undefined;

  const target = {
    title: hints.title,
    artist: hints.artist,
    duration: hints.duration,
  };

  const scored = usable
    .map((record) => ({
      record,
      score: scoreLyricsCandidate(
        {
          title: record.trackName,
          artist: record.artistName,
          album: record.albumName,
          duration: typeof record.duration === 'number' ? record.duration : undefined,
          syncTier: record.syncedLyrics ? 2 : 1,
        },
        target
      ),
    }))
    .filter((entry) => entry.score.valid);

  if (scored.length === 0) return undefined;
  scored.sort((a, b) => compareLyricsCandidates(b.score, a.score));
  return scored[0]?.record;
}

/** Deduplicación de peticiones LRCLIB en vuelo indexada por `cleanArtist::cleanTitle::duration`. */
export const inFlightLrclibRequests = new Map<
  string,
  Promise<{ data: EnhancedLyricsData; endpoint: string } | null>
>();

export function buildLrclibInFlightKey(
  artist: string,
  title: string,
  duration?: number
): string {
  const normArtist = normalizeCompare(cleanLrclibQueryText(artist || ''));
  const normTitle = normalizeCompare(cleanLrclibQueryText(title || ''));
  const roundedDuration = duration && duration > 0 ? Math.round(duration) : 0;
  return `${normArtist}::${normTitle}::${roundedDuration}`;
}

/**
 * Cliente LRCLIB con cadena completa de fallbacks y deduplicación en vuelo:
 * - Si falta `artist_name`: salta directo a `GET /api/search?q=${cleanTitle}` (evita 400).
 * - Si `album_name` está vacío o es genérico: salta `/api/get` y va directo a `/api/search?track_name&artist_name`.
 * - Si hay artista y álbum real: intenta `/api/get` → `/api/search?track_name&artist_name` → `/api/search?q=`.
 */
export async function fetchLrclibWithFallbacks(
  meta: { title: string; artist: string; album?: string; duration?: number },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<{ data: EnhancedLyricsData; endpoint: string } | null> {
  const cleanTitle = cleanLrclibQueryText(meta.title) || meta.title.trim();
  const cleanArtist = cleanLrclibQueryText(meta.artist) || (meta.artist || '').trim();
  if (!cleanTitle) return null;

  const primaryArtist =
    cleanArtist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|×)\s*/i)[0]?.trim() || cleanArtist;
  const dedupeKey = buildLrclibInFlightKey(primaryArtist, cleanTitle, meta.duration);

  const existing = inFlightLrclibRequests.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const hints: LyricsMatchHints = {
    title: cleanTitle,
    artist: primaryArtist,
    duration: meta.duration,
    durationTrusted: Boolean(meta.duration && meta.duration > 0),
  };

  const task = (async (): Promise<{ data: EnhancedLyricsData; endpoint: string } | null> => {
    // Regla 2: Sin artist_name -> jamás llamar /api/get ni /api/search?track_name&artist_name
    if (!primaryArtist) {
      const qOnlyUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(cleanTitle)}`;
      const qOnlyRes = await executeLyricsStep(
        { id: 'lrclib-search-q', label: 'LRCLIB · search q (sin artista)', url: qOnlyUrl },
        { fetchImpl, signal, hints }
      );
      if (qOnlyRes.kind === 'ok' && qOnlyRes.data) {
        return { data: qOnlyRes.data, endpoint: qOnlyUrl };
      }
      return null;
    }

    // Regla 1: Solo usar /api/get cuando hay un álbum real verificado (ni vacío ni genérico)
    if (isValidRealAlbumForLrclib(meta.album)) {
      const getParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: primaryArtist,
        album_name: String(meta.album).trim(),
      });
      if (meta.duration && meta.duration > 0) getParams.set('duration', String(Math.round(meta.duration)));
      const getUrl = `https://lrclib.net/api/get?${getParams.toString()}`;
      const getRes = await executeLyricsStep(
        { id: 'lrclib-exact', label: 'LRCLIB · get', url: getUrl },
        { fetchImpl, signal, hints }
      );
      if (getRes.kind === 'ok' && getRes.data) {
        return { data: getRes.data, endpoint: getUrl };
      }
    }

    // Fallback 1 (o entrada directa si no hay álbum real): /api/search?track_name=...&artist_name=...
    const fieldsParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    const fieldsUrl = `https://lrclib.net/api/search?${fieldsParams.toString()}`;
    const fieldsRes = await executeLyricsStep(
      { id: 'lrclib-search', label: 'LRCLIB · search fields', url: fieldsUrl },
      { fetchImpl, signal, hints }
    );
    if (fieldsRes.kind === 'ok' && fieldsRes.data) {
      return { data: fieldsRes.data, endpoint: fieldsUrl };
    }

    // Fallback 2: /api/search?q=${cleanTitle} ${cleanArtist}
    const qUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${primaryArtist}`.trim())}`;
    const qRes = await executeLyricsStep(
      { id: 'lrclib-search-q', label: 'LRCLIB · search q', url: qUrl },
      { fetchImpl, signal, hints }
    );
    if (qRes.kind === 'ok' && qRes.data) {
      return { data: qRes.data, endpoint: qUrl };
    }

    return null;
  })().finally(() => {
    if (inFlightLrclibRequests.get(dedupeKey) === task) {
      inFlightLrclibRequests.delete(dedupeKey);
    }
  });

  inFlightLrclibRequests.set(dedupeKey, task);
  return task;
}

function toEnhanced(record: LrclibRecord): EnhancedLyricsData | undefined {
  if (record.syncedLyrics) {
    return { ...parseEnhancedLRC(record.syncedLyrics), source: 'api' };
  }
  if (record.plainLyrics) {
    return plainTextToLines(record.plainLyrics);
  }
  return undefined;
}

/** Ejecuta un paso y devuelve el resultado clasificado. Nunca lanza por errores de red. */
export async function executeLyricsStep(
  step: LyricsQueryStep,
  { fetchImpl, signal, hints = {}, timeoutMs = LYRICS_REQUEST_TIMEOUT_MS }: LyricsStepDeps
): Promise<LyricsStepOutcome> {
  // Cancelación propia: combina el abort del usuario con el presupuesto de la petición.
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  if (signal?.aborted) onCallerAbort();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(step.url, { signal: controller.signal, headers: { Accept: 'application/json' } });
  } catch (error) {
    // Si canceló el usuario, la cancelación sube; si fue el tiempo agotado o la red, se reintenta.
    if (signal?.aborted) throw error;
    return { kind: 'transient', step };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }

  if (!response.ok) {
    return {
      kind: classifyStatus(response.status),
      step,
      status: response.status,
      retryAfterMs: parseRetryAfter(response.headers?.get?.('Retry-After') ?? null),
    };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { kind: 'error', step, status: response.status };
  }

  if (step.id === 'lyrics-ovh') {
    const lyrics = (payload as { lyrics?: string } | null)?.lyrics;
    if (!lyrics || !lyrics.trim()) return { kind: 'not_found', step, status: response.status };
    return { kind: 'ok', step, status: response.status, data: { ...plainTextToLines(lyrics), source: 'api' } };
  }

  if (Array.isArray(payload)) {
    const record = pickBestLrclibRecord(payload as LrclibRecord[], hints);
    if (!record) return { kind: 'not_found', step, status: response.status };
    const data = toEnhanced(record);
    return data
      ? { kind: 'ok', step, status: response.status, data }
      : { kind: 'not_found', step, status: response.status };
  }

  const record = payload as LrclibRecord | null;
  if (!hasLyrics(record)) return { kind: 'not_found', step, status: response.status };
  const data = toEnhanced(record!);
  return data
    ? { kind: 'ok', step, status: response.status, data }
    : { kind: 'not_found', step, status: response.status };
}
