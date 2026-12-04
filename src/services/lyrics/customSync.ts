/**
 * customSync.ts — Motor de creación y sincronización manual de letras.
 *
 * Adaptado del sistema CustomSync de Liquid-Lyrics para Aura3D:
 *  - Soporta modo Bloque (línea a línea) y modo Karaoke (palabra por palabra).
 *  - Tokenización inteligente compatible con idiomas latinos y CJK.
 *  - Preservación de marcas de tiempo al editar el texto (`carryTimings`).
 *  - Importación y exportación en `.lrc` (estándar y extendido), `.txt` y `.json`.
 *  - Persistencia local por pista (YouTube ID, Spotify URI, ID local y clave normalizada
 *    `artista::título`), activándose automáticamente al reproducir la canción o video.
 */

import type { EnhancedLyricLine, EnhancedLyricsData, LyricWord } from '../../types/lyrics';
import type { Track } from '../../types/audio';
import { normalizeMusicMetadata, type NormalizedMusicMetadata } from '../../utils/musicMetadata';
import { parseEnhancedLRC } from './lyricsParsing';

export type SyncMode = 'line' | 'word';

export interface EditorToken {
  text: string;
  start: number | null; // ms
}

export interface EditorLineLyric {
  kind: 'lyric';
  text: string;
  tokens: EditorToken[];
  start: number | null; // ms
  end: number | null; // ms
}

export interface EditorLineInterlude {
  kind: 'interlude';
  start: number | null; // ms
}

export type EditorLine = EditorLineLyric | EditorLineInterlude;

export interface CustomSyncTrackMeta {
  trackKey: string;
  trackId: string;
  altKeys: string[];
  title: string;
  artist: string;
  durationMs: number;
}

export interface EditorDraft {
  trackKey: string;
  trackId: string;
  altKeys?: string[];
  title: string;
  artist: string;
  durationMs: number;
  mode: SyncMode;
  credit?: string;
  lines: EditorLine[];
  endMs: number | null;
  updatedAt: number;
}

export interface StoredCustomSync {
  version: 1;
  trackKey: string;
  trackId: string;
  altKeys?: string[];
  title: string;
  artist: string;
  durationMs: number;
  mode: SyncMode;
  credit?: string;
  updatedAt: number;
  lyrics: EnhancedLyricsData;
  draft: EditorDraft;
}

export interface CustomSyncMeta {
  trackKey: string;
  trackId: string;
  altKeys?: string[];
  title: string;
  artist: string;
  mode: SyncMode;
  updatedAt: number;
}

export type TapTarget =
  | { kind: 'line'; lineIndex: number }
  | { kind: 'token'; lineIndex: number; tokenIndex: number }
  | { kind: 'lineEnd'; lineIndex: number }
  | { kind: 'end' };

const KEY_PREFIX = 'aura3d-custom-sync:';
const INDEX_KEY = 'aura3d-custom-sync-index';
export const CUSTOM_SYNC_EVENT = 'aura:custom-sync-changed';

const DEFAULT_LAST_LINE_MS = 4500;
const MIN_LINE_MS = 250;

const CJK_RE = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const INTERLUDE_RE = /^#\s*interlude\b/i;

/* ────────────────────────────────────────────────────────────────────────────
   Identificadores estables por pista (YouTube, Spotify, Local y artista::título)
   ──────────────────────────────────────────────────────────────────────────── */

export function buildCustomSyncTrackMeta(
  track: Track,
  durationSec?: number,
  normalized?: NormalizedMusicMetadata | null
): CustomSyncTrackMeta {
  const meta =
    normalized ??
    normalizeMusicMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      duration: track.duration,
      uploader: track.uploader,
    });

  const keys: string[] = [];
  const pushKey = (k?: string | null) => {
    const clean = (k || '').trim();
    if (clean && !keys.includes(clean)) keys.push(clean);
  };

  if (track.spotifyUri) pushKey(track.spotifyUri);
  const ytId =
    track.youtubeId || (track.id?.startsWith('yt_') ? track.id.replace(/^yt_/, '') : undefined);
  if (ytId) pushKey(`yt_${ytId}`);
  if (track.id) pushKey(track.id);
  if (meta.cacheKey && meta.cacheKey !== '::') pushKey(`meta:${meta.cacheKey}`);

  const primary = keys[0] || track.id || `track:${track.title}`;
  const effectiveDurSec =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : track.duration || 0;

  return {
    trackKey: primary,
    trackId: track.id || primary,
    altKeys: keys.slice(1),
    title: meta.title || track.title || 'Sin título',
    artist: meta.artist || track.artist || '',
    durationMs: Math.round(effectiveDurSec * 1000),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Parseo de texto, tokenización y preservación de tiempos
   ──────────────────────────────────────────────────────────────────────────── */

export function tokenizeWords(text: string): string[] {
  const chunks = (text || '').split(/\s+/).filter((chunk) => chunk.length > 0);
  const tokens: string[] = [];

  for (const chunk of chunks) {
    if (!CJK_RE.test(chunk)) {
      tokens.push(chunk);
      continue;
    }
    let latin = '';
    for (const char of Array.from(chunk)) {
      if (CJK_RE.test(char)) {
        if (latin) {
          tokens.push(latin);
          latin = '';
        }
        tokens.push(char);
      } else {
        latin += char;
      }
    }
    if (latin) tokens.push(latin);
  }

  return tokens;
}

export function makeEditorTokens(text: string): EditorToken[] {
  return tokenizeWords(text).map((token) => ({ text: token, start: null }));
}

export function parsePlainText(raw: string): EditorLine[] {
  const lines: EditorLine[] = [];
  for (const rawLine of (raw || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (INTERLUDE_RE.test(trimmed)) {
      lines.push({ kind: 'interlude', start: null });
      continue;
    }
    lines.push({
      kind: 'lyric',
      text: trimmed,
      tokens: makeEditorTokens(trimmed),
      start: null,
      end: null,
    });
  }
  return lines;
}

export function linesToPlainText(lines: EditorLine[]): string {
  return lines
    .map((line) => (line.kind === 'interlude' ? '#interlude' : line.text))
    .join('\n');
}

/** Conserva los tiempos ya sincronizados al editar el texto en el paso 1. */
export function carryTimings(oldLines: EditorLine[], newLines: EditorLine[]): EditorLine[] {
  const byText = new Map<string, EditorLineLyric[]>();
  const interludes: EditorLineInterlude[] = [];

  for (const line of oldLines) {
    if (line.kind === 'interlude') {
      interludes.push(line);
    } else {
      const bucket = byText.get(line.text) ?? [];
      bucket.push(line);
      byText.set(line.text, bucket);
    }
  }

  return newLines.map((line): EditorLine => {
    if (line.kind === 'interlude') {
      const match = interludes.shift();
      return { kind: 'interlude', start: match ? match.start : null };
    }
    const bucket = byText.get(line.text);
    const match = bucket?.shift();
    if (!match) return line;
    return {
      kind: 'lyric',
      text: line.text,
      tokens:
        match.tokens.length === line.tokens.length
          ? match.tokens.map((t) => ({ ...t }))
          : line.tokens,
      start: match.start,
      end: match.end,
    };
  });
}

/* ────────────────────────────────────────────────────────────────────────────
   Creación de borradores, objetivos (TapTarget) y conversión a Aura3D / LRC
   ──────────────────────────────────────────────────────────────────────────── */

export function createDraft(meta: CustomSyncTrackMeta, mode: SyncMode = 'line'): EditorDraft {
  return {
    trackKey: meta.trackKey,
    trackId: meta.trackId,
    altKeys: meta.altKeys,
    title: meta.title,
    artist: meta.artist,
    durationMs: meta.durationMs,
    mode,
    lines: [],
    endMs: null,
    updatedAt: Date.now(),
  };
}

export function buildTapTargets(draft: EditorDraft): TapTarget[] {
  const targets: TapTarget[] = [];
  draft.lines.forEach((line, lineIndex) => {
    if (draft.mode === 'line' || line.kind === 'interlude') {
      targets.push({ kind: 'line', lineIndex });
    } else {
      line.tokens.forEach((_, tokenIndex) =>
        targets.push({ kind: 'token', lineIndex, tokenIndex })
      );
      targets.push({ kind: 'lineEnd', lineIndex });
    }
  });
  if (draft.mode === 'line' && draft.lines.some((line) => line.kind === 'lyric')) {
    targets.push({ kind: 'end' });
  }
  return targets;
}

export function getTargetTime(draft: EditorDraft, target: TapTarget): number | null {
  if (target.kind === 'end') return draft.endMs;
  const line = draft.lines[target.lineIndex];
  if (!line) return null;
  if (target.kind === 'line') return line.start;
  if (line.kind !== 'lyric') return null;
  if (target.kind === 'lineEnd') return line.end;
  return line.tokens[target.tokenIndex]?.start ?? null;
}

export function isDraftFullySynced(draft: EditorDraft): boolean {
  if (draft.lines.length === 0) return false;
  for (const line of draft.lines) {
    if (line.start == null) return false;
    if (draft.mode === 'word' && line.kind === 'lyric') {
      if (line.tokens.some((t) => t.start == null) || line.end == null) return false;
    }
  }
  return true;
}

export function capitalizeLineStarts(draft: EditorDraft): EditorDraft {
  const cap = (text: string): string => {
    const idx = text.search(/\p{L}/u);
    if (idx < 0) return text;
    return text.slice(0, idx) + text[idx].toUpperCase() + text.slice(idx + 1);
  };
  return {
    ...draft,
    lines: draft.lines.map((line) => {
      if (line.kind !== 'lyric') return line;
      const tokens = line.tokens.map((t, i) => (i === 0 ? { ...t, text: cap(t.text) } : { ...t }));
      return { ...line, text: cap(line.text), tokens };
    }),
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

/** Convierte un `EditorDraft` en `EnhancedLyricsData` listo para `useLiquidLyricsEngine`. */
export function draftToEnhancedLyrics(draft: EditorDraft): EnhancedLyricsData {
  const syncedLines = draft.lines
    .map((line, idx) => ({ line, idx }))
    .filter((entry) => entry.line.start != null)
    .sort((a, b) => a.line.start! - b.line.start! || a.idx - b.idx);

  // Sin tiempos marcados: guardar letra estática sin sincronización
  if (syncedLines.length === 0) {
    const staticLines: EnhancedLyricLine[] = draft.lines
      .filter((l): l is EditorLineLyric => l.kind === 'lyric' && Boolean(l.text.trim()))
      .map((l, i) => ({
        id: i,
        time: 0,
        text: l.text.trim(),
      }));
    return {
      synced: false,
      lines: staticLines,
      source: 'lrc',
      isWordSynced: false,
    };
  }

  const lastStart = syncedLines[syncedLines.length - 1].line.start!;
  const finalEndMs =
    draft.endMs != null
      ? Math.max(draft.endMs, lastStart + MIN_LINE_MS)
      : lastStart + DEFAULT_LAST_LINE_MS;

  const lines: EnhancedLyricLine[] = [];
  let hasAnyWordSync = false;

  syncedLines.forEach(({ line }, index) => {
    const startMs = line.start!;
    const nextStartMs = syncedLines[index + 1]?.line.start ?? finalEndMs;
    const endMs = Math.max(nextStartMs, startMs + MIN_LINE_MS);

    if (line.kind === 'interlude') {
      lines.push({
        id: lines.length,
        time: startMs / 1000,
        text: '♪',
      });
      return;
    }

    let words: LyricWord[] | undefined;
    if (
      draft.mode === 'word' &&
      line.tokens.length > 0 &&
      line.tokens.every((t) => t.start != null)
    ) {
      const explicitEndMs =
        line.end != null ? Math.max(line.end, startMs + MIN_LINE_MS) : endMs;
      let prevStartMs = startMs;
      const monotonicStarts = line.tokens.map((token) => {
        const s = clamp(Math.max(token.start ?? prevStartMs, prevStartMs), startMs, explicitEndMs);
        prevStartMs = s;
        return s;
      });
      words = line.tokens.map((token, ti) => {
        const wStart = monotonicStarts[ti];
        const rawNext = monotonicStarts[ti + 1] ?? explicitEndMs;
        const wEnd =
          ti === line.tokens.length - 1
            ? Math.max(explicitEndMs, wStart + 60)
            : clamp(Math.max(rawNext, wStart + 40), startMs, Math.max(explicitEndMs, wStart + 60));
        return {
          text: token.text,
          startTime: wStart / 1000,
          endTime: wEnd / 1000,
        };
      });
      hasAnyWordSync = true;
    }

    lines.push({
      id: lines.length,
      time: startMs / 1000,
      text: line.text,
      ...(words ? { words } : {}),
    });
  });

  return {
    synced: true,
    lines,
    source: 'lrc',
    isWordSynced: hasAnyWordSync,
  };
}

/** Convierte `EnhancedLyricsData` existente en un borrador editable. */
export function enhancedLyricsToDraft(
  data: EnhancedLyricsData,
  meta: CustomSyncTrackMeta
): EditorDraft {
  const mode: SyncMode = data.isWordSynced ? 'word' : 'line';
  const draft = createDraft(meta, mode);
  draft.lines = (data.lines || [])
    .filter((l) => Boolean(l.text?.trim()))
    .map((line): EditorLine => {
      const text = line.text.trim();
      const startMs = data.synced && Number.isFinite(line.time) ? Math.round(line.time * 1000) : null;
      if (text === '♪' || text === '♫') {
        return { kind: 'interlude', start: startMs };
      }
      if (line.words && line.words.length > 0) {
        const tokens: EditorToken[] = line.words.map((w) => ({
          text: w.text,
          start: Math.round(w.startTime * 1000),
        }));
        const lastEnd = line.words[line.words.length - 1]?.endTime;
        return {
          kind: 'lyric',
          text,
          tokens,
          start: startMs,
          end: Number.isFinite(lastEnd) ? Math.round(lastEnd * 1000) : null,
        };
      }
      return {
        kind: 'lyric',
        text,
        tokens: makeEditorTokens(text),
        start: startMs,
        end: null,
      };
    });
  return draft;
}

/* ────────────────────────────────────────────────────────────────────────────
   Importación (.lrc / .txt / .json) y Exportación (.lrc / .json)
   ──────────────────────────────────────────────────────────────────────────── */

function formatLrcTag(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const min = Math.floor(clamped / 60000);
  const sec = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function draftToLrc(draft: EditorDraft): string {
  const out: string[] = [];
  if (draft.title) out.push(`[ti:${draft.title}]`);
  if (draft.artist) out.push(`[ar:${draft.artist}]`);
  if (draft.credit?.trim()) out.push(`[by:${draft.credit.trim()}]`);

  for (const line of draft.lines) {
    if (line.start == null) continue;
    const tag = `[${formatLrcTag(line.start)}]`;
    if (line.kind === 'interlude') {
      out.push(`${tag} ♪`);
      continue;
    }
    if (
      draft.mode === 'word' &&
      line.tokens.length > 0 &&
      line.tokens.every((t) => t.start != null)
    ) {
      const wordStr = line.tokens
        .map((t) => `<${formatLrcTag(t.start!)}>${t.text}`)
        .join(' ');
      out.push(`${tag} ${wordStr}`);
    } else {
      out.push(`${tag} ${line.text}`);
    }
  }
  return out.join('\n');
}

export function lrcToDraft(lrcText: string, meta: CustomSyncTrackMeta): EditorDraft | null {
  const parsed = parseEnhancedLRC(lrcText);
  if (!parsed.lines.length) return null;
  return enhancedLyricsToDraft(parsed, meta);
}

export function textToDraft(
  text: string,
  meta: CustomSyncTrackMeta,
  mode: SyncMode = 'line'
): EditorDraft {
  const draft = createDraft(meta, mode);
  draft.lines = parsePlainText(text);
  return draft;
}

export function parseImportedCustomSyncJson(
  jsonText: string,
  targetMeta: CustomSyncTrackMeta
): EditorDraft {
  const parsed = JSON.parse(jsonText) as Partial<StoredCustomSync> & {
    draft?: {
      mode?: SyncMode;
      credit?: string;
      endMs?: number | null;
      lines?: Array<{
        kind?: string;
        text?: string;
        start?: number | null;
        end?: number | null;
        tokens?: Array<{ text?: string; start?: number | null }>;
      }>;
    };
  };

  if (!parsed || !parsed.draft || !Array.isArray(parsed.draft.lines)) {
    throw new Error('El archivo JSON no contiene un borrador válido de sincronización.');
  }

  const mode: SyncMode = parsed.draft.mode === 'word' ? 'word' : 'line';
  const lines: EditorLine[] = parsed.draft.lines.map((raw): EditorLine => {
    if (raw.kind === 'interlude') {
      return { kind: 'interlude', start: typeof raw.start === 'number' ? raw.start : null };
    }
    const text = String(raw.text ?? '').trim();
    const tokens: EditorToken[] = Array.isArray(raw.tokens)
      ? raw.tokens
          .map((t) => ({
            text: String(t.text ?? '').trim(),
            start: typeof t.start === 'number' ? t.start : null,
          }))
          .filter((t) => t.text.length > 0)
      : makeEditorTokens(text);
    return {
      kind: 'lyric',
      text,
      tokens: tokens.length > 0 ? tokens : makeEditorTokens(text),
      start: typeof raw.start === 'number' ? raw.start : null,
      end: typeof raw.end === 'number' ? raw.end : null,
    };
  });

  return {
    trackKey: targetMeta.trackKey,
    trackId: targetMeta.trackId,
    altKeys: targetMeta.altKeys,
    title: targetMeta.title,
    artist: targetMeta.artist,
    durationMs: targetMeta.durationMs || parsed.durationMs || 0,
    mode,
    credit: typeof parsed.draft.credit === 'string' ? parsed.draft.credit : undefined,
    lines,
    endMs: typeof parsed.draft.endMs === 'number' ? parsed.draft.endMs : null,
    updatedAt: Date.now(),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Almacenamiento local persistente (localStorage + evento reactivo en tiempo real)
   ──────────────────────────────────────────────────────────────────────────── */

function isValidStored(value: unknown): value is StoredCustomSync {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<StoredCustomSync>;
  return (
    typeof c.trackKey === 'string' &&
    (c.mode === 'line' || c.mode === 'word') &&
    Boolean(c.lyrics && Array.isArray(c.lyrics.lines)) &&
    Boolean(c.draft && Array.isArray(c.draft.lines))
  );
}

function readIndex(): CustomSyncMeta[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as CustomSyncMeta[]) : [];
  } catch {
    return [];
  }
}

function writeIndex(entries: CustomSyncMeta[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Ignorar cuota llena
  }
}

function emitCustomSyncChanged(trackKey: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CUSTOM_SYNC_EVENT, { detail: { trackKey } }));
}

export function getCustomSyncByKey(key: string): StoredCustomSync | null {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isValidStored(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Busca una letra personalizada guardada para la pista por ID, URI, YouTube ID o artista::título. */
export function getCustomSyncForTrack(
  track?: Track | null,
  normalized?: NormalizedMusicMetadata | null
): StoredCustomSync | null {
  if (!track || typeof localStorage === 'undefined') return null;
  const meta = buildCustomSyncTrackMeta(track, track.duration, normalized);
  const candidates = [meta.trackKey, ...meta.altKeys];
  for (const key of candidates) {
    const hit = getCustomSyncByKey(key);
    if (hit) return hit;
  }

  // Respaldo: buscar por altKeys en el índice (si se creó desde YouTube y ahora suena en Spotify o viceversa)
  const index = readIndex();
  const candidateSet = new Set(candidates);
  for (const entry of index) {
    if (
      candidateSet.has(entry.trackKey) ||
      entry.altKeys?.some((alt) => candidateSet.has(alt))
    ) {
      const hit = getCustomSyncByKey(entry.trackKey);
      if (hit) return hit;
    }
  }
  return null;
}

export function saveCustomSync(draft: EditorDraft): StoredCustomSync {
  const cleanDraft = capitalizeLineStarts(draft);
  const lyrics = draftToEnhancedLyrics(cleanDraft);
  const stored: StoredCustomSync = {
    version: 1,
    trackKey: cleanDraft.trackKey,
    trackId: cleanDraft.trackId,
    altKeys: cleanDraft.altKeys,
    title: cleanDraft.title,
    artist: cleanDraft.artist,
    durationMs: cleanDraft.durationMs,
    mode: cleanDraft.mode,
    credit: cleanDraft.credit?.trim() || undefined,
    updatedAt: Date.now(),
    lyrics,
    draft: cleanDraft,
  };

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(KEY_PREFIX + stored.trackKey, JSON.stringify(stored));
    const meta: CustomSyncMeta = {
      trackKey: stored.trackKey,
      trackId: stored.trackId,
      altKeys: stored.altKeys,
      title: stored.title,
      artist: stored.artist,
      mode: stored.mode,
      updatedAt: stored.updatedAt,
    };
    const next = readIndex().filter((e) => e.trackKey !== stored.trackKey);
    next.push(meta);
    writeIndex(next);
  }

  emitCustomSyncChanged(stored.trackKey);
  return stored;
}

export function deleteCustomSync(trackKey: string): void {
  if (!trackKey || typeof localStorage === 'undefined') return;
  localStorage.removeItem(KEY_PREFIX + trackKey);
  writeIndex(readIndex().filter((e) => e.trackKey !== trackKey));
  emitCustomSyncChanged(trackKey);
}

export function listCustomSyncs(): CustomSyncMeta[] {
  return readIndex().sort((a, b) => b.updatedAt - a.updatedAt);
}
