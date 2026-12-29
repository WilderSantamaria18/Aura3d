import { cleanLrclibQueryText } from '../../utils/musicMetadata';

/**
 * Palabras clave que delatan pistas no-canción (comentarios de álbum, entrevistas,
 * karaoke, tributos, etc.) para descartar falsos positivos aunque traigan sílabas.
 */
export const FORBIDDEN_LYRICS_KEYWORDS = [
  'commentary',
  'track by track',
  'behind the',
  'interview',
  'entrevista',
  'voice note',
  'story',
  'explanation',
  'karaoke version',
  'tribute',
  'cover',
] as const;

/** Tolerancia estricta de duración (±7 segundos) para evitar falsos positivos. */
export const MAX_LYRICS_DURATION_DIFF_SEC = 7;

export interface LyricsTargetMeta {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  duration?: number | null;
}

export interface LyricsCandidateMeta {
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  duration?: number | null;
  /** 1 = plano, 2 = línea, 3 = palabra/sílaba (solo se usa para desempatar). */
  syncTier?: 1 | 2 | 3;
  /** Mayor timestamp encontrado en la letra (en segundos) para detectar extractos truncados. */
  maxTimestampSec?: number | null;
  /** Número de líneas de la letra (para evitar falsos negativos en mocks cortos de 1-2 líneas). */
  lineCount?: number;
  source?: string;
}

export interface LyricsCandidateScore {
  valid: boolean;
  rejectReason?: string;
  matchScore: number;
  titleSim: number;
  artistSim: number;
  durationDiffSec: number | null;
  syncTier: 1 | 2 | 3;
}

export function normalizeLyricsMatchText(raw?: string | null): string {
  const cleaned = cleanLrclibQueryText(raw || '') || String(raw || '');
  return cleaned
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeRawForKeywordCheck(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function containsKeyword(haystack: string, keyword: string): boolean {
  if (!haystack || !keyword) return false;
  if (keyword.includes(' ')) {
    return haystack.includes(keyword);
  }
  const re = new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
  return re.test(haystack);
}

/**
 * Calcula la similitud normalizada [0..1] entre el valor buscado y el candidato.
 */
export function computeTextSimilarity(wantRaw?: string | null, candRaw?: string | null): number {
  const want = normalizeLyricsMatchText(wantRaw);
  const cand = normalizeLyricsMatchText(candRaw);
  if (!want || !cand) return 0;
  if (want === cand) return 1;

  const wantTokens = want.split(' ').filter(Boolean);
  const candTokens = cand.split(' ').filter(Boolean);
  if (wantTokens.length === 0 || candTokens.length === 0) return 0;

  const candSet = new Set(candTokens);
  const wantSet = new Set(wantTokens);
  let matched = 0;
  for (const t of wantSet) {
    if (candSet.has(t)) matched += 1;
  }

  const recall = matched / wantSet.size;
  const precision = matched / candSet.size;

  // Subcadena exacta con buena cobertura (ej. artista principal dentro de colaboración)
  if (cand.includes(want) || want.includes(cand)) {
    const lenRatio = Math.min(want.length, cand.length) / Math.max(want.length, cand.length);
    return Math.max(0.75 * lenRatio + 0.25 * recall, (2 * recall * precision) / Math.max(0.0001, recall + precision));
  }

  if (matched === 0) return 0;
  return (2 * recall * precision) / (recall + precision);
}

/**
 * Evalúa si un candidato de letras corresponde realmente a la canción objetivo.
 * Prioriza coincidencia real (palabras prohibidas, duración ±7s, título y artista);
 * el nivel de sincronización (`syncTier`) nunca salva un candidato inválido.
 */
export function scoreLyricsCandidate(
  candidate: LyricsCandidateMeta,
  target: LyricsTargetMeta
): LyricsCandidateScore {
  const syncTier: 1 | 2 | 3 =
    candidate.syncTier === 3 || candidate.syncTier === 2 ? candidate.syncTier : 1;

  const targetTitleRaw = normalizeRawForKeywordCheck(target.title);
  const targetAlbumRaw = normalizeRawForKeywordCheck(target.album);
  const targetCombined = `${targetTitleRaw} ${targetAlbumRaw}`.trim();

  const candTitleRaw = normalizeRawForKeywordCheck(candidate.title);
  const candAlbumRaw = normalizeRawForKeywordCheck(candidate.album);
  const candCombined = `${candTitleRaw} ${candAlbumRaw}`.trim();

  // 1. Descarte automático de comentarios, entrevistas, voice notes, karaoke, tributos o covers
  if (candCombined) {
    for (const kw of FORBIDDEN_LYRICS_KEYWORDS) {
      if (containsKeyword(candCombined, kw) && !containsKeyword(targetCombined, kw)) {
        return {
          valid: false,
          rejectReason: `forbidden_keyword:${kw}`,
          matchScore: 0,
          titleSim: 0,
          artistSim: 0,
          durationDiffSec: null,
          syncTier,
        };
      }
    }
  }

  // 2. Filtro estricto de duración (±7 segundos)
  const targetDur = Number(target.duration);
  const candDur = Number(candidate.duration);
  const hasTargetDur = Number.isFinite(targetDur) && targetDur > 10;
  const hasCandDur = Number.isFinite(candDur) && candDur > 10;
  const durationDiffSec = hasTargetDur && hasCandDur ? Math.abs(candDur - targetDur) : null;

  if (durationDiffSec !== null && durationDiffSec > MAX_LYRICS_DURATION_DIFF_SEC) {
    return {
      valid: false,
      rejectReason: 'duration_mismatch',
      matchScore: 0,
      titleSim: 0,
      artistSim: 0,
      durationDiffSec,
      syncTier,
    };
  }

  // 2b. Si el proveedor no dio duración, descartar letras evidentemente truncadas
  const maxTs = Number(candidate.maxTimestampSec);
  const looksTruncated =
    candidate.lineCount === undefined ? maxTs >= 15 : candidate.lineCount >= 4;
  if (
    !hasCandDur &&
    hasTargetDur &&
    targetDur >= 90 &&
    Number.isFinite(maxTs) &&
    maxTs > 0 &&
    maxTs < targetDur * 0.35 &&
    looksTruncated
  ) {
    return {
      valid: false,
      rejectReason: 'truncated_timestamps',
      matchScore: 0,
      titleSim: 0,
      artistSim: 0,
      durationDiffSec: null,
      syncTier,
    };
  }

  // 3. Coincidencia real de título y artista
  const hasTargetTitle = Boolean(normalizeLyricsMatchText(target.title));
  const hasCandTitle = Boolean(normalizeLyricsMatchText(candidate.title));
  const titleSim = hasTargetTitle && hasCandTitle ? computeTextSimilarity(target.title, candidate.title) : 1;

  if (hasTargetTitle && hasCandTitle && titleSim < 0.55) {
    return {
      valid: false,
      rejectReason: 'title_mismatch',
      matchScore: Math.round(titleSim * 40),
      titleSim,
      artistSim: 0,
      durationDiffSec,
      syncTier,
    };
  }

  const hasTargetArtist = Boolean(normalizeLyricsMatchText(target.artist));
  const hasCandArtist = Boolean(normalizeLyricsMatchText(candidate.artist));
  const artistSim =
    hasTargetArtist && hasCandArtist ? computeTextSimilarity(target.artist, candidate.artist) : 1;

  if (hasTargetArtist && hasCandArtist && artistSim < 0.45) {
    return {
      valid: false,
      rejectReason: 'artist_mismatch',
      matchScore: Math.round(titleSim * 40 + artistSim * 20),
      titleSim,
      artistSim,
      durationDiffSec,
      syncTier,
    };
  }

  // 4. Puntaje total de coincidencia real [0..100] (independiente del tipo de sync)
  // Si un proveedor backend no devuelve metadatos espejo (título/artista/duración), se asume
  // una base neutral alta (92) para permitir que un empate en coincidencia real se resuelva
  // por `syncTier` (sílaba > línea > plano).
  const matchScore =
    !hasCandTitle && !hasCandArtist && durationDiffSec === null
      ? 92
      : (() => {
          const titlePoints = hasTargetTitle && hasCandTitle ? titleSim * 50 : 40;
          const artistPoints = hasTargetArtist && hasCandArtist ? artistSim * 35 : 24;
          const durationPoints =
            durationDiffSec !== null
              ? Math.max(0, 1 - durationDiffSec / MAX_LYRICS_DURATION_DIFF_SEC) * 15
              : 8;
          return Math.min(100, Math.round(titlePoints + artistPoints + durationPoints));
        })();

  return {
    valid: true,
    matchScore,
    titleSim,
    artistSim,
    durationDiffSec,
    syncTier,
  };
}

/**
 * Compara dos puntuaciones de candidatos de letras:
 *  - Devuelve > 0 si `a` es mejor que `b`
 *  - Devuelve < 0 si `b` es mejor que `a`
 *  - El nivel de sincronización (`syncTier`) SOLO desempata cuando ambos candidatos
 *    tienen coincidencia real muy cercana (diferencia <= 8 puntos).
 */
export function compareLyricsCandidates(
  a: LyricsCandidateScore,
  b: LyricsCandidateScore
): number {
  if (a.valid !== b.valid) return a.valid ? 1 : -1;
  if (!a.valid && !b.valid) return a.matchScore - b.matchScore;

  const scoreDiff = a.matchScore - b.matchScore;
  if (Math.abs(scoreDiff) > 8) {
    return scoreDiff;
  }

  if (a.syncTier !== b.syncTier) {
    return a.syncTier - b.syncTier;
  }

  if (a.durationDiffSec !== null && b.durationDiffSec !== null && a.durationDiffSec !== b.durationDiffSec) {
    return b.durationDiffSec - a.durationDiffSec;
  }

  return scoreDiff;
}

/** Extrae el mayor timestamp (en segundos) de una cadena LRC/Enhanced LRC. */
export function extractMaxLrcTimestampSec(lrcText?: string | null): number | null {
  if (!lrcText || typeof lrcText !== 'string') return null;
  let maxSec = -1;
  const re = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(lrcText)) !== null) {
    const m = parseInt(match[1], 10);
    const s = parseInt(match[2], 10);
    const ms = match[3] ? parseInt(match[3].padEnd(3, '0').slice(0, 3), 10) : 0;
    const sec = m * 60 + s + ms / 1000;
    if (sec > maxSec) maxSec = sec;
  }
  return maxSec >= 0 ? maxSec : null;
}
