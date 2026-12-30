/**
 * Parseo de letras LRC / Enhanced LRC. Puro y sin dependencias: lo comparten el
 * pipeline de red y `LyricsService`.
 */
import type { LyricLine, LyricsData, EnhancedLyricLine, EnhancedLyricsData, LyricWord } from '../../types/lyrics';

const LINE_TIME_REGEX = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG_REGEX = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const LRC_OFFSET_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

/** Duración mínima segura por sílaba para evitar divisiones por cero o saltos bruscos. */
export const MIN_SYLLABLE_DURATION_MS = 40;

/**
 * Normaliza los tiempos de líneas y sílabas/palabras en milisegundos estrictamente crecientes:
 * - Si una sílaba no tiene `endTime` válido, lo deriva del `startTime` de la siguiente
 *   (o del final de la línea para la última sílaba) con mínimo `40ms`.
 * - Limita la última sílaba al inicio de la siguiente línea (`nextLine.time`) para evitar
 *   solapamientos y asegurar que toda la línea se complete al 100%.
 */
export function normalizeEnhancedLyricsTimings(lines: EnhancedLyricLine[]): EnhancedLyricLine[] {
  const sorted = [...lines].sort((a, b) => a.time - b.time);

  return sorted.map((line, lineIdx) => {
    const lineStartMs = Math.max(0, Math.round((Number.isFinite(line.time) ? line.time : 0) * 1000));
    const nextLine = sorted[lineIdx + 1];
    const nextLineStartMs =
      nextLine && Number.isFinite(nextLine.time)
        ? Math.max(lineStartMs, Math.round(nextLine.time * 1000))
        : undefined;
    const defaultLineEndMs =
      nextLineStartMs !== undefined && nextLineStartMs > lineStartMs
        ? nextLineStartMs
        : lineStartMs + 4500;

    if (!line.words || line.words.length === 0) {
      const explicitLineEndMs =
        typeof line.endMs === 'number' && Number.isFinite(line.endMs)
          ? Math.round(line.endMs)
          : typeof line.endTime === 'number' && Number.isFinite(line.endTime)
            ? Math.round(line.endTime * 1000)
            : defaultLineEndMs;
      const clampedLineEndMs =
        nextLineStartMs !== undefined && nextLineStartMs > lineStartMs
          ? Math.min(Math.max(lineStartMs, explicitLineEndMs), nextLineStartMs)
          : Math.max(lineStartMs, explicitLineEndMs);
      return {
        ...line,
        time: lineStartMs / 1000,
        endTime: clampedLineEndMs / 1000,
        startMs: lineStartMs,
        endMs: clampedLineEndMs,
      };
    }

    const words: LyricWord[] = [];
    let prevStartMs = lineStartMs;

    for (let i = 0; i < line.words.length; i++) {
      const rawWord = line.words[i];
      const rawStartMs =
        typeof rawWord.startMs === 'number' && Number.isFinite(rawWord.startMs)
          ? Math.round(rawWord.startMs)
          : Math.round((Number.isFinite(rawWord.startTime) ? rawWord.startTime : lineStartMs / 1000) * 1000);
      const startMs = Math.max(prevStartMs, rawStartMs);
      prevStartMs = startMs;

      const nextRaw = line.words[i + 1];
      const nextRawStartMs = nextRaw
        ? Math.max(
            startMs,
            typeof nextRaw.startMs === 'number' && Number.isFinite(nextRaw.startMs)
              ? Math.round(nextRaw.startMs)
              : Math.round((Number.isFinite(nextRaw.startTime) ? nextRaw.startTime : startMs / 1000) * 1000)
          )
        : undefined;

      const rawEndMs =
        typeof rawWord.endMs === 'number' && Number.isFinite(rawWord.endMs)
          ? Math.round(rawWord.endMs)
          : typeof rawWord.endTime === 'number' && Number.isFinite(rawWord.endTime) && rawWord.endTime > 0
            ? Math.round(rawWord.endTime * 1000)
            : 0;

      let endMs: number;
      if (nextRawStartMs !== undefined) {
        endMs = rawEndMs > startMs ? Math.min(rawEndMs, nextRawStartMs) : nextRawStartMs;
      } else {
        endMs = rawEndMs > startMs ? rawEndMs : defaultLineEndMs;
      }

      if (endMs - startMs < MIN_SYLLABLE_DURATION_MS) {
        endMs = startMs + MIN_SYLLABLE_DURATION_MS;
      }

      // Nunca sobrepasar el inicio de la línea siguiente cuando hay margen suficiente
      if (nextLineStartMs !== undefined && nextLineStartMs > lineStartMs && endMs > nextLineStartMs) {
        endMs = Math.max(startMs, nextLineStartMs);
      }

      words.push({
        ...rawWord,
        startMs,
        endMs,
        startTime: startMs / 1000,
        endTime: endMs / 1000,
      });
    }

    const lastWordEndMs = words[words.length - 1]?.endMs ?? defaultLineEndMs;
    const finalLineEndMs =
      nextLineStartMs !== undefined && nextLineStartMs > lineStartMs
        ? Math.min(lastWordEndMs, nextLineStartMs)
        : lastWordEndMs;

    return {
      ...line,
      time: lineStartMs / 1000,
      endTime: finalLineEndMs / 1000,
      startMs: lineStartMs,
      endMs: finalLineEndMs,
      words,
    };
  });
}

/** Extrae el tag `[offset:ms]` estándar LRC (positivo = adelantar letra → restar al timestamp). */
function extractLrcOffsetSeconds(rawLines: string[]): number {
  for (const raw of rawLines) {
    const match = raw.trim().match(LRC_OFFSET_REGEX);
    if (match) {
      const ms = parseInt(match[1], 10);
      if (Number.isFinite(ms)) return ms / 1000;
    }
  }
  return 0;
}

function toSeconds(minutes: string, seconds: string, millis?: string): number {
  const m = parseInt(minutes, 10);
  const s = parseInt(seconds, 10);
  const ms = millis ? parseInt(millis.padEnd(3, '0').slice(0, 3), 10) : 0;
  return m * 60 + s + ms / 1000;
}

/** Parsea LRC estándar (`[mm:ss.xx]`) o texto plano sin tiempos. */
export function parseLRC(lrcText: string): LyricsData {
  if (!lrcText || typeof lrcText !== 'string') {
    return { synced: false, lines: [], source: 'none' };
  }

  const rawLines = lrcText.split('\n');
  const offsetSec = extractLrcOffsetSeconds(rawLines);
  const result: LyricLine[] = [];
  let autoId = 0;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    const timeRegex = new RegExp(LINE_TIME_REGEX.source, 'g');
    const matches = [...line.matchAll(timeRegex)];
    if (matches.length === 0) continue;

    const text = line.replace(new RegExp(LINE_TIME_REGEX.source, 'g'), '').trim();
    for (const match of matches) {
      result.push({
        id: ++autoId,
        time: Math.max(0, toSeconds(match[1], match[2], match[3]) - offsetSec),
        text: text || '♪',
      });
    }
  }

  if (result.length > 0) {
    result.sort((a, b) => a.time - b.time);
    return { synced: true, lines: result, source: 'lrc' };
  }

  const plainLines: LyricLine[] = rawLines
    .filter((l) => l.trim().length > 0)
    .map((text, idx) => ({ id: idx + 1, time: idx * 4, text: text.trim() }));

  return { synced: false, lines: plainLines, source: 'lrc' };
}

export function wrapAsEnhanced(data: LyricsData): EnhancedLyricsData {
  return { ...data, lines: data.lines as EnhancedLyricLine[], isWordSynced: false };
}

/** Parsea LRC con sincronía por palabra (`<mm:ss.xx>`), con respaldo a LRC estándar. */
export function parseEnhancedLRC(lrcText: string): EnhancedLyricsData {
  if (!lrcText || typeof lrcText !== 'string') {
    return { synced: false, lines: [], source: 'none', isWordSynced: false };
  }

  const hasWordTags = new RegExp(WORD_TAG_REGEX.source).test(lrcText);
  if (!hasWordTags) {
    return wrapAsEnhanced(parseLRC(lrcText));
  }

  const rawLines = lrcText.split('\n');
  const offsetSec = extractLrcOffsetSeconds(rawLines);
  const enhancedLines: EnhancedLyricLine[] = [];
  let autoId = 0;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    const lineMatches = [...line.matchAll(new RegExp(LINE_TIME_REGEX.source, 'g'))];
    if (lineMatches.length === 0) continue;

    const contentPart = line.replace(new RegExp(LINE_TIME_REGEX.source, 'g'), '').trim();
    if (!contentPart) continue;

    // No usar `\s*` después del tag para preservar exactamente qué sílabas continúan la misma palabra.
    const wordMatches = [...contentPart.matchAll(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g)];
    const cleanText = contentPart.replace(new RegExp(WORD_TAG_REGEX.source, 'g'), '').replace(/\s+/g, ' ').trim();

    for (const lineMatch of lineMatches) {
      const lineTime = Math.max(0, toSeconds(lineMatch[1], lineMatch[2], lineMatch[3]) - offsetSec);
      let words: LyricWord[] | undefined;

      if (wordMatches.length > 0) {
        const parsed: LyricWord[] = [];
        for (const match of wordMatches) {
          const rawChunk = match[4] ?? '';
          const startTime = Math.max(0, toSeconds(match[1], match[2], match[3]) - offsetSec);
          const trimmed = rawChunk.trim();
          const hasLeadingSpace = /^\s/.test(rawChunk);
          const hasTrailingSpace = /\s$/.test(rawChunk);

          if (!trimmed) {
            if (parsed.length > 0 && rawChunk.length > 0 && /\s/.test(rawChunk)) {
              parsed[parsed.length - 1].hasTrailingSpace = true;
              parsed[parsed.length - 1].part = false;
              parsed[parsed.length - 1].isSyllable = false;
            }
            continue;
          }

          if (parsed.length > 0 && hasLeadingSpace) {
            parsed[parsed.length - 1].hasTrailingSpace = true;
            parsed[parsed.length - 1].part = false;
            parsed[parsed.length - 1].isSyllable = false;
          }

          const startMs = Math.round(startTime * 1000);
          parsed.push({
            text: trimmed,
            startTime,
            endTime: 0,
            startMs,
            endMs: 0,
            hasTrailingSpace,
            part: !hasTrailingSpace,
            isSyllable: !hasTrailingSpace,
          });
        }

        if (parsed.length > 0) {
          parsed[parsed.length - 1].hasTrailingSpace = false;
          parsed[parsed.length - 1].part = false;
          parsed[parsed.length - 1].isSyllable = false;
        }
        words = parsed;
      }

      enhancedLines.push({ id: ++autoId, time: lineTime, text: cleanText || '♪', words });
    }
  }

  if (enhancedLines.length === 0) {
    const wrapped = wrapAsEnhanced(parseLRC(lrcText));
    wrapped.language = detectLanguage(lrcText);
    return wrapped;
  }

  const normalizedLines = normalizeEnhancedLyricsTimings(enhancedLines);

  return {
    synced: true,
    lines: normalizedLines,
    source: 'lrc',
    isWordSynced: true,
    language: detectLanguage(lrcText),
  };
}

/** Letra sin tiempos (proveedor secundario: texto plano) → líneas con intervalo ficticio. */
export function plainTextToLines(plainLyrics: string): EnhancedLyricsData {
  const lines = (plainLyrics || '')
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((text, idx) => ({ id: idx + 1, time: idx * 4, text: text.trim() }));
  return { synced: false, lines, source: 'api', isWordSynced: false };
}

/** Detecta el idioma de la letra para romanización y furigana. */
export function detectLanguage(text: string): 'ja' | 'ko' | 'zh' | 'en' | 'es' | 'unknown' {
  if (!text) return 'unknown';

  const jaCount = (text.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length;
  const koCount = (text.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) || []).length;
  const cjkCount = (text.match(/[\u4E00-\u9FFF]/g) || []).length;

  if (jaCount > 0) return 'ja';
  if (koCount > 0) return 'ko';
  if (cjkCount > 2) return 'zh';

  const esCount = (text.match(/[áéíóúüñ¿¡]/gi) || []).length;
  if (esCount > 0) return 'es';
  if (/[a-zA-Z]/.test(text)) return 'en';
  return 'unknown';
}
