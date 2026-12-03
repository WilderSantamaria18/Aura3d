/**
 * Respaldo directo de subtítulos sincronizados de YouTube (`GET /api/youtube/captions`).
 *
 * Se consulta únicamente cuando LRCLIB/Lyrics.ovh no encuentran letra para una pista de YouTube
 * (covers, remixes, conciertos en vivo o temas indie). Incluye caché en memoria y circuit breaker
 * si el servidor backend local no está disponible.
 */
import type { EnhancedLyricsData, EnhancedLyricLine, LyricWord } from '../../types/lyrics';

const SERVER_URL: string =
  (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
  (typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
    : 'http://localhost:4000');

const CAPTION_TIMEOUT_MS = 5500;
const CAPTION_CACHE_MAX = 80;
const captionsCache = new Map<string, EnhancedLyricsData | null>();
let captionsBackendDownUntil = 0;

export interface RawYouTubeCaptionWord {
  text: string;
  startTime: number;
  endTime: number;
}

export interface RawYouTubeCaptionLine {
  time: number;
  text: string;
  words?: RawYouTubeCaptionWord[];
}

export interface RawYouTubeCaptionsResponse {
  videoId?: string;
  lang?: string;
  isAuto?: boolean;
  synced?: boolean;
  lines?: RawYouTubeCaptionLine[];
}

/** Convierte la respuesta JSON de `/api/youtube/captions` en `EnhancedLyricsData`. */
export function parseYouTubeCaptionsPayload(raw: RawYouTubeCaptionsResponse | null | undefined): EnhancedLyricsData | null {
  if (!raw || !Array.isArray(raw.lines) || raw.lines.length === 0) return null;

  let hasWordTimestamps = false;
  const lines: EnhancedLyricLine[] = [];

  for (const item of raw.lines) {
    if (!item || typeof item.time !== 'number' || !Number.isFinite(item.time)) continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;

    let words: LyricWord[] | undefined;
    if (Array.isArray(item.words) && item.words.length >= 2) {
      const validWords: LyricWord[] = item.words
        .filter(
          (w) =>
            w &&
            typeof w.text === 'string' &&
            w.text.trim().length > 0 &&
            typeof w.startTime === 'number' &&
            typeof w.endTime === 'number'
        )
        .map((w) => ({
          text: w.text.trim(),
          startTime: Math.max(0, w.startTime),
          endTime: Math.max(w.startTime + 0.05, w.endTime),
        }));
      if (validWords.length >= 2) {
        words = validWords;
        hasWordTimestamps = true;
      }
    }

    lines.push({
      id: lines.length,
      time: Math.max(0, item.time),
      text,
      ...(words ? { words } : {}),
    });
  }

  if (lines.length === 0) return null;

  lines.sort((a, b) => a.time - b.time);
  lines.forEach((line, idx) => {
    line.id = idx;
  });

  return {
    synced: true,
    lines,
    source: 'api',
    isWordSynced: hasWordTimestamps,
  };
}

export async function fetchYouTubeCaptions(
  videoId: string,
  options: { signal?: AbortSignal; force?: boolean; fetchImpl?: typeof fetch; lang?: string } = {}
): Promise<EnhancedLyricsData | null> {
  const cleanId = videoId.replace(/^yt_/, '').trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{8,20}$/.test(cleanId)) return null;

  if (!options.force && captionsCache.has(cleanId)) {
    return captionsCache.get(cleanId) ?? null;
  }

  if (!options.force && Date.now() < captionsBackendDownUntil) {
    return null;
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const lang = options.lang || (typeof navigator !== 'undefined' ? navigator.language?.slice(0, 2) : 'es') || 'es';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CAPTION_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const url = `${SERVER_URL}/api/youtube/captions?v=${encodeURIComponent(cleanId)}&lang=${encodeURIComponent(lang)}`;
    const res = await fetchImpl(url, { signal: controller.signal });
    captionsBackendDownUntil = 0;
    if (!res.ok) return null;

    const json = (await res.json()) as RawYouTubeCaptionsResponse;
    const parsed = parseYouTubeCaptionsPayload(json);

    if (captionsCache.size >= CAPTION_CACHE_MAX) {
      const oldest = captionsCache.keys().next().value;
      if (oldest) captionsCache.delete(oldest);
    }
    captionsCache.set(cleanId, parsed);
    return parsed;
  } catch (err) {
    if (options.signal?.aborted) return null;
    if (err instanceof TypeError || (err instanceof DOMException && err.name === 'AbortError')) {
      captionsBackendDownUntil = Date.now() + 30_000;
    }
    return null;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export function resetYouTubeCaptionsCacheForTests(): void {
  captionsCache.clear();
  captionsBackendDownUntil = 0;
}
