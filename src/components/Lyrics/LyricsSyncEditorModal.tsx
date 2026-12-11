import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Flag,
  Music,
  Pause,
  Play,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { getLyricTime } from '../../hooks/useLyricSync';
import {
  buildCustomSyncTrackMeta,
  buildTapTargets,
  carryTimings,
  createDraft,
  deleteCustomSync,
  draftToEnhancedLyrics,
  draftToLrc,
  enhancedLyricsToDraft,
  getCustomSyncForTrack,
  getTargetTime,
  isDraftFullySynced,
  linesToPlainText,
  lrcToDraft,
  parseImportedCustomSyncJson,
  parsePlainText,
  saveCustomSync,
  textToDraft,
  type EditorDraft,
  type EditorLine,
  type SyncMode,
  type TapTarget,
} from '../../services/lyrics/customSync';
import type { EnhancedLyricsData } from '../../types/lyrics';
import { IOS_EASE } from '../../motion/iosSprings';

type EditorStage = 'text' | 'sync' | 'preview';

const NUDGE_MS = 100;
const NUDGE_MS_LARGE = 300;
const PREVIEW_LEAD_MS = 450;
const WORD_PREVIEW_LEAD_MS = 180;

interface LyricsSyncEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLyrics?: EnhancedLyricsData;
  onSaved?: (lyrics: EnhancedLyricsData) => void;
}

function formatClockMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatStampMs(ms: number | null): string {
  if (ms == null || !Number.isFinite(ms)) return '--:--.--';
  const clamped = Math.max(0, Math.round(ms));
  const m = Math.floor(clamped / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function earliestTokenStart(line: EditorLine): number | null {
  if (line.kind !== 'lyric') return line.start;
  const starts = line.tokens.map((t) => t.start).filter((v): v is number => v != null);
  return starts.length ? Math.min(...starts) : null;
}

function applyTargetTime(draft: EditorDraft, target: TapTarget, ms: number | null): EditorDraft {
  if (target.kind === 'end') {
    return { ...draft, endMs: ms, updatedAt: Date.now() };
  }
  const lines = draft.lines.map((line, idx) => {
    if (idx !== target.lineIndex) return line;
    if (target.kind === 'line') {
      return { ...line, start: ms };
    }
    if (line.kind !== 'lyric') return line;
    if (target.kind === 'lineEnd') {
      return { ...line, end: ms };
    }
    const tokens = line.tokens.map((tok, ti) =>
      ti === target.tokenIndex ? { ...tok, start: ms } : tok
    );
    const updatedLine: EditorLine = { ...line, tokens };
    return { ...updatedLine, start: earliestTokenStart(updatedLine) };
  });
  return { ...draft, lines, updatedAt: Date.now() };
}

function shiftSingleLine(line: EditorLine, delta: number): EditorLine {
  const shift = (v: number | null) => (v == null ? null : Math.max(0, v + delta));
  if (line.kind === 'interlude') {
    return { ...line, start: shift(line.start) };
  }
  return {
    ...line,
    start: shift(line.start),
    end: shift(line.end),
    tokens: line.tokens.map((t) => ({ ...t, start: shift(t.start) })),
  };
}

function clearSingleLine(line: EditorLine): EditorLine {
  if (line.kind === 'interlude') {
    return { ...line, start: null };
  }
  return {
    ...line,
    start: null,
    end: null,
    tokens: line.tokens.map((t) => ({ ...t, start: null })),
  };
}

interface EditorInitialState {
  draft: EditorDraft;
  rawText: string;
  cursor: number;
  stage: EditorStage;
  hasSavedCustom: boolean;
}

function buildInitialEditorState(
  track: NonNullable<ReturnType<typeof usePlayerStore.getState>['currentTrack']>,
  durationSec: number,
  existingLyrics?: EnhancedLyricsData
): EditorInitialState {
  const meta = buildCustomSyncTrackMeta(track, durationSec);
  const saved = getCustomSyncForTrack(track);
  let initialDraft: EditorDraft;
  let hasSavedCustom = false;

  if (saved) {
    initialDraft = {
      ...saved.draft,
      durationMs: meta.durationMs || saved.draft.durationMs,
    };
    hasSavedCustom = true;
  } else if (existingLyrics && existingLyrics.lines.length > 0) {
    initialDraft = enhancedLyricsToDraft(existingLyrics, meta);
  } else {
    initialDraft = createDraft(meta, 'line');
  }

  const initialTargets = buildTapTargets(initialDraft);
  const firstUnset = initialTargets.findIndex((t) => getTargetTime(initialDraft, t) == null);
  const cursor = firstUnset >= 0 ? firstUnset : Math.max(0, initialTargets.length - 1);
  const stage: EditorStage =
    initialDraft.lines.length === 0
      ? 'text'
      : isDraftFullySynced(initialDraft)
        ? 'preview'
        : 'sync';

  return {
    draft: initialDraft,
    rawText: linesToPlainText(initialDraft.lines),
    cursor,
    stage,
    hasSavedCustom,
  };
}

/**
 * LyricsSyncEditorModal — Estudio de creación y sincronización manual de letras
 * (adaptado del Editor CustomSync de Liquid-Lyrics para Aura3D).
 *
 * Flujo en 3 pasos:
 *  1 · Texto (pegar/escribir versos, `#interlude`, importar `.lrc`/`.txt`/`.json`)
 *  2 · Sincronizar (Tap-to-Sync en modo Bloque o Karaoke palabra por palabra + ajuste fino)
 *  3 · Vista previa en vivo sincronizada con YouTube, Spotify o audio local
 */
export const LyricsSyncEditorModal: React.FC<LyricsSyncEditorModalProps> = ({
  isOpen,
  onClose,
  existingLyrics,
  onSaved,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);

  if (!isOpen || !currentTrack || typeof document === 'undefined') return null;

  return createPortal(
    <LyricsSyncEditorDialog
      key={currentTrack.id}
      track={currentTrack}
      onClose={onClose}
      existingLyrics={existingLyrics}
      onSaved={onSaved}
    />,
    document.body
  );
};

interface LyricsSyncEditorDialogProps {
  track: NonNullable<ReturnType<typeof usePlayerStore.getState>['currentTrack']>;
  onClose: () => void;
  existingLyrics?: EnhancedLyricsData;
  onSaved?: (lyrics: EnhancedLyricsData) => void;
}

const LyricsSyncEditorDialog: React.FC<LyricsSyncEditorDialogProps> = ({
  track: currentTrack,
  onClose,
  existingLyrics,
  onSaved,
}) => {
  const { isPlaying, duration, isSpotifyConnected } = usePlayerStore(
    useShallow((s) => ({
      isPlaying: s.isPlaying,
      duration: s.duration,
      isSpotifyConnected: s.isSpotifyConnected,
    }))
  );

  const { seek: engineSeek, togglePlayPause: engineTogglePlay } = useAudioPlayerActions();
  const { seek: spotifySeek, togglePlayPause: spotifyTogglePlay } = useSpotifyPlayer();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const initial = useMemo(
    () => buildInitialEditorState(currentTrack, duration, existingLyrics),
    // Inicializa una sola vez al montar el diálogo para esta pista
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentTrack.id]
  );

  const [stage, setStage] = useState<EditorStage>(initial.stage);
  const [draft, setDraft] = useState<EditorDraft>(initial.draft);
  const [rawText, setRawText] = useState(initial.rawText);
  const [cursor, setCursor] = useState(initial.cursor);
  const [hasSavedCustom, setHasSavedCustom] = useState(initial.hasSavedCustom);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [confirmClearAllTimings, setConfirmClearAllTimings] = useState(false);
  const [confirmClearRawText, setConfirmClearRawText] = useState(false);
  const [liveMs, setLiveMs] = useState(() => Math.max(0, Math.round(getLyricTime() * 1000)));

  const fileInputRef = useRef<HTMLInputElement>(null);
  const syncListRef = useRef<HTMLDivElement>(null);
  const previewListRef = useRef<HTMLDivElement>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showFeedback = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setFeedback({ kind, text });
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(null), 3200);
  }, []);

  // Reloj fluido (~20 Hz) usando exactamente el mismo reloj (`getLyricTime`) que el visualizador
  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveMs(Math.max(0, Math.round(getLyricTime() * 1000)));
    }, 50);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const targets = useMemo(() => (draft ? buildTapTargets(draft) : []), [draft]);

  const syncedCount = useMemo(() => {
    if (!draft) return 0;
    return targets.filter((t) => getTargetTime(draft, t) != null).length;
  }, [draft, targets]);

  const previewLyrics = useMemo(() => {
    if (!draft) return null;
    return draftToEnhancedLyrics(draft);
  }, [draft]);

  const activePreviewIndex = useMemo(() => {
    if (!previewLyrics || !previewLyrics.synced || previewLyrics.lines.length === 0) return -1;
    const sec = liveMs / 1000;
    let idx = -1;
    for (let i = 0; i < previewLyrics.lines.length; i++) {
      if (previewLyrics.lines[i].time <= sec + 0.04) idx = i;
      else break;
    }
    return idx;
  }, [previewLyrics, liveMs]);

  // Auto-scroll suave en la vista previa
  useEffect(() => {
    if (stage !== 'preview' || activePreviewIndex < 0) return;
    const el = previewListRef.current?.querySelector<HTMLElement>(
      `[data-preview-line="${activePreviewIndex}"]`
    );
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [stage, activePreviewIndex]);

  // Auto-scroll suave en el paso de sincronización al mover el cursor
  useEffect(() => {
    if (stage !== 'sync') return;
    const target = targets[cursor];
    if (!target) return;
    const selector =
      target.kind === 'end'
        ? '[data-sync-end="true"]'
        : `[data-sync-line="${target.lineIndex}"]`;
    const row = syncListRef.current?.querySelector<HTMLElement>(selector);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [stage, cursor, targets]);

  const seekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, ms);
      setLiveMs(clamped);
      if (spotifyActive) {
        spotifySeek(Math.round(clamped));
      } else {
        engineSeek(clamped / 1000);
      }
    },
    [spotifyActive, spotifySeek, engineSeek]
  );

  const togglePlayback = useCallback(() => {
    if (spotifyActive) spotifyTogglePlay();
    else engineTogglePlay();
  }, [spotifyActive, spotifyTogglePlay, engineTogglePlay]);

  const commitTextIntoDraft = useCallback(
    (base: EditorDraft, text: string): EditorDraft => {
      // Si el usuario pegó texto con marcas .LRC ([mm:ss.xx]), extraer los tiempos automáticamente
      if (/^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m.test(text)) {
        const meta = buildCustomSyncTrackMeta(currentTrack, duration);
        const fromLrc = lrcToDraft(text, meta);
        if (fromLrc && fromLrc.lines.length > 0) {
          return {
            ...fromLrc,
            credit: base.credit,
            updatedAt: Date.now(),
          };
        }
      }
      const parsed = parsePlainText(text);
      const nextLines = carryTimings(base.lines, parsed);
      return { ...base, lines: nextLines, updatedAt: Date.now() };
    },
    [currentTrack, duration]
  );

  const handleStageChange = useCallback(
    (nextStage: EditorStage) => {
      if (!draft) return;
      let working = draft;
      if (stage === 'text' && nextStage !== 'text') {
        working = commitTextIntoDraft(draft, rawText);
        setDraft(working);
        const nextTargets = buildTapTargets(working);
        const firstUnset = nextTargets.findIndex((t) => getTargetTime(working, t) == null);
        setCursor(firstUnset >= 0 ? firstUnset : Math.max(0, nextTargets.length - 1));
      }
      if (nextStage === 'text') {
        setRawText(linesToPlainText(working.lines));
      }
      setStage(nextStage);
    },
    [draft, stage, rawText, commitTextIntoDraft]
  );

  const handleModeChange = useCallback(
    (nextMode: SyncMode) => {
      if (!draft || draft.mode === nextMode) return;
      let working = stage === 'text' ? commitTextIntoDraft(draft, rawText) : draft;
      working = { ...working, mode: nextMode, updatedAt: Date.now() };
      setDraft(working);
      const nextTargets = buildTapTargets(working);
      const firstUnset = nextTargets.findIndex((t) => getTargetTime(working, t) == null);
      setCursor(firstUnset >= 0 ? firstUnset : Math.max(0, nextTargets.length - 1));
    },
    [draft, stage, rawText, commitTextIntoDraft]
  );

  const handleTap = useCallback(() => {
    if (!draft) return;
    const target = targets[cursor];
    if (!target) return;
    // Usar exactamente `getLyricTime()` para que las marcas coincidan al milisegundo con el visualizador
    const nowMs = Math.max(0, Math.round(getLyricTime() * 1000));
    setDraft((prev) => (prev ? applyTargetTime(prev, target, nowMs) : prev));
    setCursor((prev) => Math.min(targets.length - 1, prev + 1));
  }, [draft, targets, cursor]);

  const handleUndo = useCallback(() => {
    if (!draft) return;
    const prevIdx = Math.max(0, cursor - 1);
    const target = targets[prevIdx];
    setCursor(prevIdx);
    if (target) {
      setDraft((prev) => (prev ? applyTargetTime(prev, target, null) : prev));
    }
  }, [draft, targets, cursor]);

  const handleClearCurrent = useCallback(() => {
    if (!draft) return;
    const target = targets[cursor];
    if (!target) return;
    setDraft((prev) => (prev ? applyTargetTime(prev, target, null) : prev));
  }, [draft, targets, cursor]);

  const handleNudgeCurrent = useCallback(
    (delta: number) => {
      if (!draft) return;
      const target = targets[cursor];
      if (!target) return;
      const cur = getTargetTime(draft, target);
      if (cur == null) return;
      const next = Math.max(0, cur + delta);
      setDraft((prev) => (prev ? applyTargetTime(prev, target, next) : prev));
      const lead = target.kind === 'line' || target.kind === 'end' ? PREVIEW_LEAD_MS : WORD_PREVIEW_LEAD_MS;
      seekMs(Math.max(0, next - lead));
    },
    [draft, targets, cursor, seekMs]
  );

  const handleNudgeLine = useCallback(
    (lineIndex: number, delta: number) => {
      if (!draft) return;
      const line = draft.lines[lineIndex];
      if (!line || line.start == null) return;
      const nextStart = Math.max(0, line.start + delta);
      const effectiveDelta = nextStart - line.start;
      setDraft((prev) => {
        if (!prev) return prev;
        const lines = prev.lines.map((l, idx) =>
          idx === lineIndex ? shiftSingleLine(l, effectiveDelta) : l
        );
        return { ...prev, lines, updatedAt: Date.now() };
      });
      seekMs(Math.max(0, nextStart - PREVIEW_LEAD_MS));
    },
    [draft, seekMs]
  );

  const handleClearLine = useCallback((lineIndex: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const lines = prev.lines.map((l, idx) => (idx === lineIndex ? clearSingleLine(l) : l));
      return { ...prev, lines, updatedAt: Date.now() };
    });
  }, []);

  const handleShiftAll = useCallback(
    (delta: number) => {
      if (!draft) return;
      if (syncedCount === 0) {
        showFeedback('Aún no hay tiempos marcados para desplazar.', 'error');
        return;
      }
      setDraft((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          lines: prev.lines.map((l) => shiftSingleLine(l, delta)),
          endMs: prev.endMs != null ? Math.max(0, prev.endMs + delta) : null,
          updatedAt: Date.now(),
        };
      });
      showFeedback(`Desplazamiento aplicado (${delta > 0 ? '+' : ''}${delta} ms)`);
    },
    [draft, syncedCount, showFeedback]
  );

  // Limpiar TODOS los tiempos sincronizados en 1 clic (conservando el texto de los versos)
  const handleClearAllTimings = useCallback(() => {
    if (!draft) return;
    if (!confirmClearAllTimings) {
      setConfirmClearAllTimings(true);
      window.setTimeout(() => setConfirmClearAllTimings(false), 3500);
      return;
    }
    setConfirmClearAllTimings(false);
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((l) => clearSingleLine(l)),
      endMs: null,
      updatedAt: Date.now(),
    }));
    setCursor(0);
    showFeedback('Todos los tiempos sincronizados fueron limpiados.');
  }, [draft, confirmClearAllTimings, showFeedback]);

  // Limpiar tiempos desde el verso actual hacia adelante (ideal para regrabar desde la mitad)
  const handleClearFromCursor = useCallback(() => {
    const activeTarget = targets[cursor];
    if (!activeTarget || activeTarget.kind === 'end') return;
    const fromLine = activeTarget.lineIndex;
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((l, idx) => (idx >= fromLine ? clearSingleLine(l) : l)),
      endMs: null,
      updatedAt: Date.now(),
    }));
    showFeedback(`Tiempos limpiados desde la línea ${fromLine + 1} en adelante.`);
  }, [targets, cursor, showFeedback]);

  // Limpiar todo el texto en el paso 1 con confirmación inline
  const handleClearAllText = useCallback(() => {
    if (!rawText.trim()) return;
    if (!confirmClearRawText) {
      setConfirmClearRawText(true);
      window.setTimeout(() => setConfirmClearRawText(false), 3500);
      return;
    }
    setConfirmClearRawText(false);
    setRawText('');
    setDraft((prev) => ({ ...prev, lines: [], endMs: null, updatedAt: Date.now() }));
    setCursor(0);
    showFeedback('Texto limpiado por completo.');
  }, [rawText, confirmClearRawText, showFeedback]);

  // Quitar líneas en blanco repetidas y espacios sobrantes del texto pegado
  const handleCleanTextFormatting = useCallback(() => {
    if (!rawText.trim()) return;
    const cleaned = rawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join('\n');
    setRawText(cleaned);
    showFeedback('Líneas vacías y espacios sobrantes eliminados.');
  }, [rawText, showFeedback]);

  const handleSave = useCallback(() => {
    if (!draft) return;
    const working = stage === 'text' ? commitTextIntoDraft(draft, rawText) : draft;
    if (working.lines.length === 0) {
      showFeedback('Añade al menos un verso en el paso Texto.', 'error');
      return;
    }
    try {
      const stored = saveCustomSync(working);
      setHasSavedCustom(true);
      onSaved?.(stored.lyrics);
      onClose();
    } catch {
      showFeedback('No se pudo guardar (almacenamiento lleno).', 'error');
    }
  }, [draft, stage, rawText, commitTextIntoDraft, showFeedback, onSaved, onClose]);

  const handleDeleteSaved = useCallback(() => {
    if (!draft) return;
    deleteCustomSync(draft.trackKey);
    setHasSavedCustom(false);
    showFeedback('Letra personalizada eliminada.');
    onClose();
  }, [draft, showFeedback, onClose]);

  const handleExportLrc = useCallback(() => {
    if (!draft) return;
    const working = stage === 'text' ? commitTextIntoDraft(draft, rawText) : draft;
    const lrc = draftToLrc(working);
    if (!lrc.trim()) {
      showFeedback('Marca al menos una línea antes de exportar .LRC.', 'error');
      return;
    }
    const safeName = `${working.artist || 'aura'} - ${working.title}`
      .replace(/[^\w\s-]+/g, '')
      .trim()
      .slice(0, 72);
    downloadTextFile(`${safeName || 'letra'}.lrc`, lrc);
    showFeedback('Archivo .LRC descargado.');
  }, [draft, stage, rawText, commitTextIntoDraft, showFeedback]);

  const handleFileImport = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !currentTrack) return;
      const meta = buildCustomSyncTrackMeta(currentTrack, duration);
      const text = await file.text();
      const lower = file.name.toLowerCase();

      try {
        let imported: EditorDraft;
        if (lower.endsWith('.json')) {
          imported = parseImportedCustomSyncJson(text, meta);
        } else if (lower.endsWith('.lrc')) {
          const parsed = lrcToDraft(text, meta);
          if (!parsed) throw new Error('No se encontraron marcas de tiempo en el .lrc');
          imported = parsed;
        } else {
          imported = textToDraft(text, meta, draft.mode);
        }
        setDraft(imported);
        setRawText(linesToPlainText(imported.lines));
        const nextTargets = buildTapTargets(imported);
        const firstUnset = nextTargets.findIndex((t) => getTargetTime(imported, t) == null);
        setCursor(firstUnset >= 0 ? firstUnset : Math.max(0, nextTargets.length - 1));
        setStage(isDraftFullySynced(imported) ? 'preview' : imported.lines.length ? 'sync' : 'text');
        showFeedback(`Importado: ${file.name}`);
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Archivo no válido.', 'error');
      }
    },
    [currentTrack, duration, draft, showFeedback]
  );

  // Atajos de teclado en el editor (captura prioritaria para no disparar atajos globales del reproductor)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      const typing = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement;

      if (event.key === 'Escape') {
        if (typing) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
        return;
      }

      if (typing) return;

      if (event.code === 'Space') {
        event.preventDefault();
        event.stopImmediatePropagation();
        togglePlayback();
        return;
      }

      if (stage !== 'sync') return;

      if (event.code === 'AltRight' || event.key === 'Enter') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) handleTap();
        return;
      }

      if (event.key === 'Backspace') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleUndo();
      } else if (event.key === 'Delete') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleClearCurrent();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleNudgeCurrent(event.shiftKey ? -NUDGE_MS_LARGE : -NUDGE_MS);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopImmediatePropagation();
        handleNudgeCurrent(event.shiftKey ? NUDGE_MS_LARGE : NUDGE_MS);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setCursor((c) => Math.max(0, c - 1));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setCursor((c) => Math.min(Math.max(0, targets.length - 1), c + 1));
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    stage,
    targets.length,
    onClose,
    togglePlayback,
    handleTap,
    handleUndo,
    handleClearCurrent,
    handleNudgeCurrent,
  ]);

  const hasPastedLrcTimestamps = useMemo(
    () => /^\s*\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/m.test(rawText),
    [rawText]
  );

  const textStats = useMemo(() => {
    const parsed = parsePlainText(rawText);
    const lyricsCount = parsed.filter((l) => l.kind === 'lyric').length;
    const interludesCount = parsed.filter((l) => l.kind === 'interlude').length;
    return { lyricsCount, interludesCount };
  }, [rawText]);

  const totalDurMs = Math.max(duration * 1000, draft?.durationMs ?? 0, 1);
  const progressRatio = Math.min(1, Math.max(0, liveMs / totalDurMs));

  const handleScrubClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const targetMs = Math.round(totalDurMs * ratio);
    seekMs(targetMs);
    if (stage === 'sync' && draft) {
      let best = -1;
      targets.forEach((t, idx) => {
        const tm = getTargetTime(draft, t);
        if (tm != null && tm <= targetMs + 80) best = idx;
      });
      if (best >= 0) setCursor(best);
    }
  };

  const currentTarget = targets[cursor];

  return (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Editor de letras sincronizadas"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18, ease: IOS_EASE.out }}
          className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-xl select-none pointer-events-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".lrc,.txt,.json"
            onChange={handleFileImport}
            className="hidden"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.22, ease: IOS_EASE.out }}
            className="w-full max-w-[880px] h-[min(86dvh,740px)] max-h-[90dvh] rounded-[28px] ios-glass-sheet border border-white/[0.14] flex flex-col overflow-hidden text-white font-sans shadow-[0_32px_90px_rgba(0,0,0,0.82)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* ── Cabecera limpia en una sola fila ── */}
            <header className="px-4 sm:px-6 pt-4 pb-3 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0 flex-1">
                <h2 className="font-aesthetic text-[17px] sm:text-[19px] text-white tracking-[-0.025em] leading-tight truncate">
                  Creador de Letras
                </h2>
                <p className="font-editorial-serif italic text-[13px] text-white/65 truncate mt-0.5">
                  {draft.title}
                  {draft.artist ? ` — ${draft.artist}` : ''}
                </p>
              </div>

              {/* Acciones */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Importar .lrc, .txt o .json"
                  aria-label="Importar archivo de letras"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleExportLrc}
                  title="Exportar como archivo .LRC"
                  aria-label="Exportar como .LRC"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {hasSavedCustom && (
                  <button
                    type="button"
                    onClick={handleDeleteSaved}
                    title="Eliminar letra personalizada"
                    aria-label="Eliminar letra personalizada"
                    className="w-8 h-8 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/25 flex items-center justify-center text-rose-300 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  className="h-8 px-3.5 rounded-full ios-pill-active ios-press text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar editor"
                  title="Cerrar (Esc)"
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* ── Navegación por pasos (1 · Texto | 2 · Sincronizar | 3 · Vista previa) + Modo ── */}
            <nav className="px-4 sm:px-6 py-2.5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center p-0.5 rounded-full liquify-segment-track">
                {(
                  [
                    { id: 'text', label: '1 · Texto' },
                    { id: 'sync', label: '2 · Sincronizar' },
                    { id: 'preview', label: '3 · Vista previa' },
                  ] as { id: EditorStage; label: string }[]
                ).map((step) => (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => handleStageChange(step.id)}
                    className={`px-3 sm:px-3.5 py-1.5 rounded-full text-[11.5px] transition-colors cursor-pointer ${
                      stage === step.id
                        ? 'ios-pill-active font-bold'
                        : 'text-white/65 hover:text-white font-medium'
                    }`}
                  >
                    {step.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {feedback && (
                  <span
                    className={`text-[11px] px-2.5 py-1 rounded-full border truncate max-w-[260px] ${
                      feedback.kind === 'error'
                        ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
                        : 'bg-white/[0.08] border-white/15 text-white/90'
                    }`}
                  >
                    {feedback.text}
                  </span>
                )}

                {/* Modo: Bloque (línea) vs Karaoke (palabra) */}
                <div className="flex items-center p-0.5 rounded-full liquify-segment-track shrink-0">
                  {(['line', 'word'] as SyncMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleModeChange(m)}
                      className={`px-2.5 py-1 rounded-full text-[11px] transition-colors cursor-pointer ${
                        draft.mode === m
                          ? 'ios-pill-active font-bold'
                          : 'text-white/65 hover:text-white font-medium'
                      }`}
                    >
                      {m === 'line' ? 'Bloque' : 'Karaoke'}
                    </button>
                  ))}
                </div>
              </div>
            </nav>

            {/* ── Cuerpo del paso activo ── */}
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-4 sm:px-6 py-4">
              {stage === 'text' && (
                <div className="flex-1 min-h-0 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] text-white/65 leading-relaxed">
                      Escribe o pega la letra (texto plano o formato <code className="px-1 py-0.5 rounded bg-white/[0.08] font-mono text-[11px]">.LRC</code> con tiempos). Usa{' '}
                      <code className="px-1.5 py-0.5 rounded-md bg-white/[0.08] text-white/90 font-mono text-[11px]">
                        #interlude
                      </code>{' '}
                      para pausas instrumentales.
                    </p>
                    {hasPastedLrcTimestamps && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-medium text-emerald-200 shrink-0">
                        Formato .LRC detectado · se guardará sincronizado
                      </span>
                    )}
                  </div>

                  <textarea
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    spellCheck={false}
                    placeholder="Pega o escribe aquí la letra de la canción (también admite [00:12.40] marcas LRC)…"
                    className="flex-1 min-h-[180px] w-full rounded-2xl bg-white/[0.04] border border-white/[0.11] p-4 text-[14px] leading-relaxed text-white placeholder-white/35 focus:outline-none focus:border-white/35 focus:bg-white/[0.06] resize-none custom-scrollbar select-text"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 shrink-0">
                    <label className="flex items-center gap-2 text-[12px] text-white/65 flex-1 min-w-[200px] max-w-[340px]">
                      <span className="shrink-0">Crédito</span>
                      <input
                        type="text"
                        maxLength={60}
                        value={draft.credit ?? ''}
                        onChange={(e) =>
                          setDraft((prev) => (prev ? { ...prev, credit: e.target.value } : prev))
                        }
                        onKeyDown={(e) => e.stopPropagation()}
                        placeholder="Opcional (ej. tu nombre)"
                        className="flex-1 px-3 py-1.5 rounded-full bg-white/[0.05] border border-white/[0.11] text-[12px] text-white placeholder-white/35 focus:outline-none focus:border-white/35 select-text"
                      />
                    </label>

                    <div className="flex items-center gap-2.5">
                      <span className="text-[11.5px] font-mono tabular-nums text-white/55">
                        {textStats.lyricsCount} versos
                        {textStats.interludesCount > 0 ? ` · ${textStats.interludesCount} interludios` : ''}
                      </span>
                      {rawText.trim().length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={handleCleanTextFormatting}
                            title="Eliminar líneas vacías y espacios sobrantes"
                            className="h-9 px-3 rounded-full ios-glass-tile ios-press text-[11.5px] font-medium text-white/75 hover:text-white cursor-pointer"
                          >
                            Compactar
                          </button>
                          <button
                            type="button"
                            onClick={handleClearAllText}
                            title="Vaciar todo el texto"
                            className={`h-9 px-3 rounded-full ios-press text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                              confirmClearRawText
                                ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200'
                                : 'ios-glass-tile text-white/75 hover:text-rose-200'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{confirmClearRawText ? '¿Confirmar?' : 'Limpiar todo'}</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={textStats.lyricsCount === 0}
                        className="h-9 px-3.5 rounded-full ios-glass-tile ios-press text-[12px] font-semibold text-white/90 hover:text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Guardar letra
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStageChange('sync')}
                        disabled={textStats.lyricsCount === 0}
                        className="h-9 px-4 rounded-full ios-pill-active ios-press text-[12px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Sincronizar →
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {stage === 'sync' && (
                <div className="flex-1 min-h-0 flex flex-col gap-3">
                  {/* Barra Tap-to-Sync + Shift All */}
                  <div className="p-2.5 rounded-2xl ios-glass-tile flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <button
                        type="button"
                        onClick={handleTap}
                        disabled={targets.length === 0}
                        className="h-10 px-4 rounded-full ios-pill-active ios-press text-[12.5px] font-bold flex items-center gap-2 cursor-pointer disabled:opacity-40"
                      >
                        <span>Marcar tiempo</span>
                        <kbd className="px-1.5 py-0.5 rounded-md bg-black/25 text-[10px] font-mono">
                          Alt Der / Enter
                        </kbd>
                      </button>

                      <button
                        type="button"
                        onClick={handleUndo}
                        title="Deshacer último tiempo (Backspace)"
                        className="h-9 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11.5px] font-medium text-white/80 hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Deshacer</span>
                      </button>

                      {syncedCount > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={handleClearFromCursor}
                            title="Limpiar tiempos desde el verso seleccionado hasta el final"
                            className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.13] text-[11.5px] font-medium text-white/78 hover:text-white cursor-pointer transition-colors"
                          >
                            Limpiar desde aquí
                          </button>

                          <button
                            type="button"
                            onClick={handleClearAllTimings}
                            title="Borrar todos los tiempos sincronizados de una vez"
                            className={`h-9 px-3 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                              confirmClearAllTimings
                                ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200'
                                : 'bg-white/[0.06] hover:bg-rose-500/20 text-white/75 hover:text-rose-200'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{confirmClearAllTimings ? '¿Confirmar?' : 'Limpiar tiempos'}</span>
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-0.5 p-0.5 rounded-full liquify-segment-track">
                        <span className="text-[10.5px] text-white/55 px-2 hidden sm:inline">
                          Mover todo
                        </span>
                        {[
                          { d: -NUDGE_MS_LARGE, icon: ChevronsLeft, label: '−300 ms' },
                          { d: -NUDGE_MS, icon: ChevronLeft, label: '−100 ms' },
                          { d: NUDGE_MS, icon: ChevronRight, label: '+100 ms' },
                          { d: NUDGE_MS_LARGE, icon: ChevronsRight, label: '+300 ms' },
                        ].map(({ d, icon: Icon, label }) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => handleShiftAll(d)}
                            title={`Desplazar todo ${label}`}
                            aria-label={`Desplazar todo ${label}`}
                            className="w-7 h-7 rounded-full hover:bg-white/15 text-white/75 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>

                      <span className="px-2.5 py-1 rounded-full bg-white/[0.07] text-[11px] font-mono tabular-nums text-white/85">
                        {syncedCount}/{targets.length}
                      </span>
                    </div>
                  </div>

                  {/* Lista interactiva de líneas / palabras */}
                  <div
                    ref={syncListRef}
                    className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-1.5 pr-1"
                  >
                    {draft.lines.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-white/50 text-sm gap-2 py-12">
                        <span>No hay versos todavía.</span>
                        <button
                          type="button"
                          onClick={() => handleStageChange('text')}
                          className="px-4 py-2 rounded-full ios-glass-tile text-xs font-semibold text-white cursor-pointer"
                        >
                          Ir al paso 1 · Texto
                        </button>
                      </div>
                    ) : (
                      <>
                        {draft.lines.map((line, lineIndex) => {
                          const isInterlude = line.kind === 'interlude';
                          const isCurrentLine =
                            currentTarget &&
                            currentTarget.kind !== 'end' &&
                            currentTarget.lineIndex === lineIndex;

                          return (
                            <div
                              key={lineIndex}
                              data-sync-line={lineIndex}
                              onClick={() => {
                                const idx = targets.findIndex(
                                  (t) => t.kind !== 'end' && t.lineIndex === lineIndex
                                );
                                if (idx >= 0) setCursor(idx);
                                if (line.start != null) {
                                  seekMs(Math.max(0, line.start - PREVIEW_LEAD_MS));
                                }
                              }}
                              className={`group flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border transition-all cursor-pointer ${
                                isCurrentLine
                                  ? 'bg-white/[0.12] border-white/35'
                                  : line.start != null
                                    ? 'bg-white/[0.04] border-white/[0.08] hover:bg-white/[0.07]'
                                    : 'bg-white/[0.02] border-white/[0.04] hover:bg-white/[0.05]'
                              }`}
                            >
                              <div className="w-6 text-center text-[11px] font-mono text-white/45 shrink-0 flex justify-center">
                                {isInterlude ? <Music className="w-3.5 h-3.5" /> : lineIndex + 1}
                              </div>

                              <div className="flex-1 min-w-0">
                                {isInterlude ? (
                                  <span className="font-editorial-serif italic text-white/60 text-[14px]">
                                    Interludio instrumental
                                  </span>
                                ) : draft.mode === 'word' ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {line.tokens.map((tok, tokIdx) => {
                                      const isCurTok =
                                        currentTarget?.kind === 'token' &&
                                        currentTarget.lineIndex === lineIndex &&
                                        currentTarget.tokenIndex === tokIdx;
                                      return (
                                        <button
                                          key={tokIdx}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const idx = targets.findIndex(
                                              (t) =>
                                                t.kind === 'token' &&
                                                t.lineIndex === lineIndex &&
                                                t.tokenIndex === tokIdx
                                            );
                                            if (idx >= 0) setCursor(idx);
                                            if (tok.start != null) {
                                              seekMs(Math.max(0, tok.start - WORD_PREVIEW_LEAD_MS));
                                            }
                                          }}
                                          className={`px-2 py-0.5 rounded-lg text-[13px] transition-colors cursor-pointer ${
                                            isCurTok
                                              ? 'ios-pill-active font-bold'
                                              : tok.start != null
                                                ? 'bg-white/[0.12] text-white'
                                                : 'bg-white/[0.05] text-white/65 hover:text-white'
                                          }`}
                                        >
                                          {tok.text}
                                        </button>
                                      );
                                    })}
                                    <button
                                      type="button"
                                      title="Fin del verso"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const idx = targets.findIndex(
                                          (t) => t.kind === 'lineEnd' && t.lineIndex === lineIndex
                                        );
                                        if (idx >= 0) setCursor(idx);
                                        if (line.end != null) {
                                          seekMs(Math.max(0, line.end - WORD_PREVIEW_LEAD_MS));
                                        }
                                      }}
                                      className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                        currentTarget?.kind === 'lineEnd' &&
                                        currentTarget.lineIndex === lineIndex
                                          ? 'ios-pill-active'
                                          : line.end != null
                                            ? 'bg-emerald-400/20 text-emerald-200'
                                            : 'bg-white/[0.05] text-white/45 hover:text-white'
                                      }`}
                                    >
                                      <Flag className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <span
                                    className={`text-[14px] leading-snug block truncate ${
                                      isCurrentLine
                                        ? 'text-white font-semibold'
                                        : line.start != null
                                          ? 'text-white/90'
                                          : 'text-white/60'
                                    }`}
                                  >
                                    {line.text}
                                  </span>
                                )}
                              </div>

                              <span className="font-mono tabular-nums text-[11.5px] text-white/65 shrink-0 w-[64px] text-right">
                                {formatStampMs(line.start)}
                              </span>

                              <div
                                className="flex items-center gap-0.5 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleNudgeLine(lineIndex, -NUDGE_MS)}
                                  disabled={line.start == null}
                                  title="−100 ms"
                                  className="w-6 h-6 rounded-full hover:bg-white/15 text-white/65 hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleNudgeLine(lineIndex, NUDGE_MS)}
                                  disabled={line.start == null}
                                  title="+100 ms"
                                  className="w-6 h-6 rounded-full hover:bg-white/15 text-white/65 hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (line.start != null) seekMs(line.start);
                                  }}
                                  disabled={line.start == null}
                                  title="Reproducir desde aquí"
                                  className="w-6 h-6 rounded-full hover:bg-white/15 text-white/65 hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                                >
                                  <Play className="w-3 h-3 fill-current" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleClearLine(lineIndex)}
                                  disabled={line.start == null}
                                  title="Limpiar marca"
                                  className="w-6 h-6 rounded-full hover:bg-rose-500/20 text-white/50 hover:text-rose-200 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}

                        {/* Fila final opcional en modo bloque */}
                        {draft.mode === 'line' && targets.some((t) => t.kind === 'end') && (
                          <div
                            data-sync-end="true"
                            onClick={() => {
                              const idx = targets.findIndex((t) => t.kind === 'end');
                              if (idx >= 0) setCursor(idx);
                              if (draft.endMs != null) seekMs(draft.endMs);
                            }}
                            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border transition-all cursor-pointer ${
                              currentTarget?.kind === 'end'
                                ? 'bg-white/[0.12] border-white/35'
                                : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.06]'
                            }`}
                          >
                            <div className="w-6 flex justify-center text-white/50">
                              <Flag className="w-3.5 h-3.5" />
                            </div>
                            <span className="flex-1 font-editorial-serif italic text-[14px] text-white/70">
                              Fin de la letra
                            </span>
                            <span className="font-mono tabular-nums text-[11.5px] text-white/65 w-[64px] text-right">
                              {formatStampMs(draft.endMs)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDraft((prev) => (prev ? { ...prev, endMs: null } : prev));
                              }}
                              disabled={draft.endMs == null}
                              title="Limpiar fin"
                              className="w-6 h-6 rounded-full hover:bg-rose-500/20 text-white/50 hover:text-rose-200 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {stage === 'preview' && (
                <div className="flex-1 min-h-0 flex flex-col gap-2.5">
                  {!isDraftFullySynced(draft) && (
                    <div className="px-3.5 py-2 rounded-2xl bg-amber-500/12 border border-amber-400/25 text-amber-100 text-[12px] flex items-center justify-between gap-2 shrink-0">
                      <span>
                        Aún faltan marcas de tiempo ({syncedCount}/{targets.length}). La vista previa muestra solo lo sincronizado.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleStageChange('sync')}
                        className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        Seguir sincronizando
                      </button>
                    </div>
                  )}

                  <div
                    ref={previewListRef}
                    className="flex-1 min-h-0 overflow-y-auto custom-scrollbar rounded-2xl bg-black/35 border border-white/[0.07] px-5 py-14 flex flex-col items-center gap-4 text-center"
                  >
                    {!previewLyrics || previewLyrics.lines.length === 0 ? (
                      <span className="text-white/50 text-sm">Sin versos para previsualizar.</span>
                    ) : (
                      previewLyrics.lines.map((line, idx) => {
                        const isActive = idx === activePreviewIndex;
                        const isPast = activePreviewIndex >= 0 && idx < activePreviewIndex;
                        const nowSec = liveMs / 1000;
                        return (
                          <button
                            key={line.id}
                            data-preview-line={idx}
                            type="button"
                            onClick={() => {
                              if (previewLyrics.synced) seekMs(Math.round(line.time * 1000));
                            }}
                            className={`max-w-2xl px-4 py-1.5 rounded-2xl transition-all duration-300 cursor-pointer ${
                              isActive
                                ? 'text-white scale-[1.03]'
                                : isPast
                                  ? 'text-white/35 hover:text-white/65'
                                  : 'text-white/50 hover:text-white/80'
                            }`}
                          >
                            <span className="font-aesthetic text-xl sm:text-2xl leading-snug tracking-[-0.02em] block">
                              {line.words && line.words.length > 0
                                ? line.words.map((w, wi) => {
                                    const sung = isActive && nowSec >= w.startTime;
                                    return (
                                      <span
                                        key={wi}
                                        className={`inline-block mr-1.5 transition-opacity duration-150 ${
                                          isActive
                                            ? sung
                                              ? 'text-white opacity-100'
                                              : 'text-white/40'
                                            : ''
                                        }`}
                                      >
                                        {w.text}
                                      </span>
                                    );
                                  })
                                : line.text}
                            </span>
                          </button>
                        );
                      })
                    )}
                    {draft.credit?.trim() && (
                      <p className="pt-6 text-[11.5px] font-editorial-serif italic text-white/45 flex items-center gap-1.5">
                        <Check className="w-3 h-3" />
                        <span>Sincronizado por {draft.credit.trim()}</span>
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ── Barra de transporte integrada (Play/Pausa + Seek fluido) ── */}
            <footer className="px-4 sm:px-6 py-3 border-t border-white/[0.08] bg-black/25 flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={togglePlayback}
                aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                title="Reproducir / Pausar (Espacio)"
                className="w-9 h-9 rounded-full ios-pill-active ios-press flex items-center justify-center shrink-0 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current translate-x-0.5" />
                )}
              </button>

              <span className="text-[11.5px] font-mono tabular-nums text-white/75 w-11 text-right shrink-0">
                {formatClockMs(liveMs)}
              </span>

              <div
                role="slider"
                aria-label="Posición de reproducción"
                aria-valuemin={0}
                aria-valuemax={Math.round(totalDurMs / 1000)}
                aria-valuenow={Math.round(liveMs / 1000)}
                tabIndex={0}
                onClick={handleScrubClick}
                className="flex-1 h-6 flex items-center cursor-pointer group"
              >
                <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden group-hover:h-2 transition-all">
                  <div
                    className="h-full bg-white rounded-full origin-left"
                    style={{ width: `${(progressRatio * 100).toFixed(2)}%` }}
                  />
                </div>
              </div>

              <span className="text-[11.5px] font-mono tabular-nums text-white/50 w-11 shrink-0">
                {formatClockMs(totalDurMs)}
              </span>
            </footer>
          </motion.div>
        </motion.div>
  );
};

export default LyricsSyncEditorModal;
