import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { MochyIcon } from './MochyIcons';
import { useMochyStore } from './mochyStore';
import type { EnhancedLyricLine, EnhancedLyricsData, LyricWord } from '../../types/lyrics';
import type { LyricsStatus } from '../../services/lyrics/lyricsPipeline';
import { getLyricTime } from '../../hooks/useLyricSync';
import { romanizeLine } from '../../services/romanizationService';
import { translateLyricLines } from '../../services/lyricsTranslationService';

interface MochyLyricsStageProps {
  lyricsData: EnhancedLyricsData;
  status: LyricsStatus;
  isLoading: boolean;
  activeLineIndex: number;
  isPlaying: boolean;
  hasTrack: boolean;
  variant: 'stage' | 'pane';
  edgeFade?: boolean;
  followAt?: number;
  providerCredit?: string;
  onSeekToTime: (timeSec: number) => void;
  onRetry: () => void;
  onOpenEditor: () => void;
}

const INTERLUDE_ONLY_RE = /^(?:[•·.…♪♫\s\-–—]+|\[?(?:instrumental|interlude|music)\]?)$/i;
const TRAILING_BACKING_RE = /^(.*?)\s*\(([^()]{2,80})\)\s*$/;
const HANDS_OFF_MS = 3500; // `HANDS_OFF` en `lyrics.rs`
const INTERLUDE_SECS = 4.0; // `INTERLUDE_SECS` en `lyrics_anim.rs`

// Constantes exactas de física letra por letra de `ryukeicii/Mochy-Desktop/native/src/shell/lyrics_anim.rs`
const SOFT = 0.6;
const RISE_DONE_AT = 0.85;
const LETTER_SHARE = 0.55;
const LETTER_LEAD = 0.5;
const LETTER_SPAN = 2.5;
const RISE_FOLLOW_SEC = 0.05;
const SWELL_FOLLOW_SEC = 0.2;
const FAST_SEC_PER_CHAR = 0.1;
const SLOW_SEC_PER_CHAR = 0.34;
const BLOOM_LAG_CHARS = 1.6;
const BLOOM_SPAN_CHARS = 3.5;
const HELD_ZOOM = 0.075;
const HELD_LIFT_EM = 0.08;
const DROP_EM = 0.094;
const AUDIO_VISUAL_LEAD_SEC = 0.035; // Compensa la inercia del resorte para alinear sílabas al golpe vocal
const SCROLL_FOLLOW_TAU_SEC = 0.14; // Constante de persecución exponencial de `lyrics.rs`

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function isInterludeLine(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length === 0 || INTERLUDE_ONLY_RE.test(trimmed);
}

function splitBackingVocals(text: string): { lead: string; backing: string | null } {
  const trimmed = text.trim();
  const match = TRAILING_BACKING_RE.exec(trimmed);
  if (match && match[1].trim().length >= 3 && match[2].trim().length >= 2) {
    return { lead: match[1].trim(), backing: match[2].trim() };
  }
  return { lead: trimmed, backing: null };
}

/**
 * Sintetiza tiempos proporcionales por palabra cuando la letra es sincronizada por línea (sin `words`)
 * para que el barrido sílaba/letra fluya también en proveedores line-synced sin quedarse congelado.
 */
function buildEffectiveWords(line: EnhancedLyricLine, nextLineTime?: number): LyricWord[] {
  if (line.words && line.words.length > 0) return line.words;
  const { lead } = splitBackingVocals(line.text);
  const tokens = lead.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const totalDur = Math.max(
    1.1,
    Math.min(5.2, nextLineTime && nextLineTime > line.time ? (nextLineTime - line.time) * 0.88 : 3.2)
  );
  const totalWeight = tokens.reduce((acc, w) => acc + Math.max(2, w.length), 0);
  let cursor = line.time;
  return tokens.map((word) => {
    const share = (Math.max(2, word.length) / totalWeight) * totalDur;
    const startTime = cursor;
    const endTime = cursor + share;
    cursor = endTime;
    return { text: word, startTime, endTime };
  });
}

/**
 * Agrupa tokens de sílabas consecutivos en palabras visuales para evitar
 * insertar espacios artificiales (`ex pe ri en cia` -> `experiencia`).
 */
export interface VisualWordGroup {
  tokens: Array<{
    word: LyricWord;
    chars: string[];
    flatStartIdx: number;
  }>;
}

export function groupTokensIntoVisualWords(words: LyricWord[]): VisualWordGroup[] {
  const groups: VisualWordGroup[] = [];
  let currentGroup: VisualWordGroup | null = null;
  let flatCursor = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const chars = Array.from(word.text);
    const entry = { word, chars, flatStartIdx: flatCursor };
    flatCursor += chars.length;

    if (!currentGroup) {
      currentGroup = { tokens: [entry] };
      groups.push(currentGroup);
    } else {
      const prevWord = words[i - 1];
      const continuesSameWord =
        prevWord.hasTrailingSpace === false && (prevWord.part === true || prevWord.isSyllable === true);
      if (continuesSameWord) {
        currentGroup.tokens.push(entry);
      } else {
        currentGroup = { tokens: [entry] };
        groups.push(currentGroup);
      }
    }
  }

  return groups;
}

/**
 * ActiveSyllableWaveLine — Port 1:1 de `lyrics_anim.rs` + `lyrics_bloom.agsl`:
 * Anima cada letra/sílaba de la línea activa a 60 fps leyendo directamente `getLyricTime()`,
 * actualizando `--progress` y estilos vía `ref` (cero `setState` por fotograma),
 * agrupando sílabas contiguas sin espacios falsos y asegurando 100% de llenado al terminar la línea.
 */
const ActiveSyllableWaveLine: React.FC<{
  line: EnhancedLyricLine;
  nextLineTime?: number;
  isPlaying: boolean;
  isEco: boolean;
  highBloom: boolean;
}> = React.memo(({ line, nextLineTime, isPlaying, isEco, highBloom }) => {
  const effectiveWords = useMemo(
    () => buildEffectiveWords(line, nextLineTime),
    [line, nextLineTime]
  );

  const isNativeWordSynced = Boolean(line.words && line.words.length > 0);
  const { backing } = useMemo(() => splitBackingVocals(line.text), [line.text]);

  const visualWords = useMemo(
    () => groupTokensIntoVisualWords(effectiveWords),
    [effectiveWords]
  );

  const wordChars = useMemo(
    () =>
      effectiveWords.map((w) => ({
        word: w,
        chars: Array.from(w.text),
      })),
    [effectiveWords]
  );

  const lineContainerRef = useRef<HTMLSpanElement | null>(null);
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const springStateRef = useRef<Array<{ rise: number; swell: number }>>([]);

  useLayoutEffect(() => {
    const totalChars = wordChars.reduce((acc, item) => acc + item.chars.length, 0);
    if (totalChars === 0) return;

    if (springStateRef.current.length !== totalChars) {
      springStateRef.current = Array.from({ length: totalChars }, () => ({
        rise: 0,
        swell: 0,
      }));
    }

    const lineStartMs =
      typeof line.startMs === 'number' && Number.isFinite(line.startMs)
        ? line.startMs
        : Math.max(0, Math.round(line.time * 1000));
    const lastWord = wordChars[wordChars.length - 1]?.word;
    const rawLineEndMs =
      typeof line.endMs === 'number' && Number.isFinite(line.endMs)
        ? line.endMs
        : lastWord
          ? Math.round((lastWord.endMs ?? lastWord.endTime * 1000))
          : lineStartMs + 4500;
    const lineEndMs =
      nextLineTime && nextLineTime * 1000 > lineStartMs
        ? Math.min(rawLineEndMs, Math.round(nextLineTime * 1000))
        : rawLineEndMs;
    const lineSpanMs = Math.max(40, lineEndMs - lineStartMs);

    let raf = 0;
    let lastTs = performance.now();

    const stepFrame = (ts: number, instantInit = false) => {
      const dt = instantInit ? 0.016 : Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
      lastTs = ts;
      const nowSec = getLyricTime() + AUDIO_VISUAL_LEAD_SEC;
      const nowMs = nowSec * 1000;
      const lineCompleted = nowMs >= lineEndMs;

      if (lineContainerRef.current) {
        const lineProgress = clamp01((nowMs - lineStartMs) / lineSpanMs);
        lineContainerRef.current.style.setProperty('--progress', lineProgress.toFixed(4));
      }

      const riseAlpha = instantInit || lineCompleted ? 1 : 1 - Math.exp(-dt / Math.min(RISE_FOLLOW_SEC, 0.032));
      const swellAlpha = instantInit || lineCompleted ? 1 : 1 - Math.exp(-dt / SWELL_FOLLOW_SEC);

      let flatIdx = 0;
      for (let wi = 0; wi < wordChars.length; wi++) {
        const { word, chars } = wordChars[wi];
        const letters = Math.max(1, chars.length);
        const wStartMs =
          typeof word.startMs === 'number' && Number.isFinite(word.startMs)
            ? word.startMs
            : Math.round(word.startTime * 1000);
        const wEndMs =
          typeof word.endMs === 'number' && Number.isFinite(word.endMs)
            ? word.endMs
            : Math.round(word.endTime * 1000);
        const spanMs = Math.max(40, wEndMs - wStartMs);
        const span = spanMs / 1000;
        const p = lineCompleted
          ? 1
          : nowMs <= wStartMs
            ? 0
            : nowMs >= wEndMs
              ? 1
              : clamp01((nowMs - wStartMs) / spanMs);

        const head = -SOFT + p * (letters + 2 * SOFT);
        const wordRise = p >= 1 ? 1 : clamp01(p / RISE_DONE_AT);

        // Detección de nota sostenida (`held_weight` en `lyrics_anim.rs`)
        const secPerChar = span / letters;
        const hold =
          isNativeWordSynced && secPerChar > FAST_SEC_PER_CHAR
            ? clamp01((secPerChar - FAST_SEC_PER_CHAR) / (SLOW_SEC_PER_CHAR - FAST_SEC_PER_CHAR))
            : 0;
        const activeInWord = !lineCompleted && nowMs >= wStartMs && nowMs <= wEndMs + 350;
        const swellEnv = hold > 0 && activeInWord ? hold * Math.sin(clamp01(p) * Math.PI) : 0;

        for (let ci = 0; ci < chars.length; ci++) {
          const el = charRefs.current[flatIdx];
          const st = springStateRef.current[flatIdx];
          flatIdx += 1;
          if (!el || !st) continue;

          const letterRise = p >= 1 ? 1 : clamp01((head - ci + LETTER_LEAD) / LETTER_SPAN);
          const targetRise = p >= 1 ? 1 : smoothstep(wordRise * (1 - LETTER_SHARE) + letterRise * LETTER_SHARE);
          const targetSwell = p >= 1 ? 0 : swellEnv * smoothstep((head - ci + 0.35) / 1.4);

          if (isEco || p >= 1) {
            st.rise = targetRise;
            st.swell = targetSwell;
          } else {
            st.rise += (targetRise - st.rise) * riseAlpha;
            st.swell += (targetSwell - st.swell) * swellAlpha;
          }

          // Campana de reverberación luminosa trasera (`bell1D` de `lyrics_bloom.agsl`)
          const dx = ci - head;
          const ba = Math.min(1, Math.abs(dx + BLOOM_LAG_CHARS) / BLOOM_SPAN_CHARS);
          const bw = 1 - ba;
          const bell = !lineCompleted && nowMs >= wStartMs - 80 && nowMs <= wEndMs + 450 ? bw * bw * (3 - 2 * bw) : 0;

          // Opacidad de barrido suave (`UNSUNG_ALPHA = 0.52` → `1.0`)
          const alpha = 0.52 + 0.48 * st.rise;
          const liftEm = (1 - st.rise) * DROP_EM - st.swell * HELD_LIFT_EM;
          const zoom = 1 + st.swell * HELD_ZOOM;

          el.style.color = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
          if (!isEco) {
            el.style.transform = `translate3d(0, ${liftEm.toFixed(4)}em, 0) scale(${zoom.toFixed(4)})`;
            const glowGain = highBloom ? st.rise * 0.2 + bell * (0.48 + hold * 0.35) : 0;
            if (glowGain > 0.06) {
              const r1 = (4 + bell * 8).toFixed(1);
              const r2 = (10 + bell * 14).toFixed(1);
              el.style.textShadow = `0 0 ${r1}px rgba(255,255,255,${Math.min(0.85, glowGain).toFixed(2)}), 0 0 ${r2}px rgba(255,255,255,${Math.min(0.45, glowGain * 0.5).toFixed(2)})`;
            } else {
              el.style.textShadow = 'none';
            }
          } else {
            el.style.transform = 'none';
            el.style.textShadow = 'none';
          }
        }
      }

      if (isPlaying && !document.hidden) {
        raf = window.requestAnimationFrame((nextTs) => stepFrame(nextTs, false));
      }
    };

    const onSeekRefresh = () => {
      stepFrame(performance.now(), true);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('aura:playback-seek', onSeekRefresh);
      window.addEventListener('aura:youtube-seek', onSeekRefresh);
    }

    // Primer pintado síncrono antes del paint del navegador (elimina el salto de 1 fotograma)
    stepFrame(performance.now(), true);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      if (typeof window !== 'undefined') {
        window.removeEventListener('aura:playback-seek', onSeekRefresh);
        window.removeEventListener('aura:youtube-seek', onSeekRefresh);
      }
    };
  }, [wordChars, line.time, line.startMs, line.endMs, nextLineTime, isPlaying, isEco, highBloom, isNativeWordSynced]);

  if (wordChars.length === 0) {
    return <span className="mochy-line-bloom block">{line.text.trim()}</span>;
  }

  return (
    <span ref={lineContainerRef} className="block" style={{ '--progress': '0' } as React.CSSProperties}>
      <span className="inline-flex flex-wrap gap-x-[0.26em] gap-y-[0.06em]">
        {visualWords.map((group, gi) => (
          <span key={`wg-${line.id}-${gi}`} className="inline-flex whitespace-nowrap">
            {group.tokens.map((tok, ti) =>
              tok.chars.map((ch, ci) => {
                const idx = tok.flatStartIdx + ci;
                return (
                  <span
                    key={`c-${line.id}-${gi}-${ti}-${ci}`}
                    ref={(el) => {
                      charRefs.current[idx] = el;
                    }}
                    className="mochy-char-cell"
                  >
                    {ch}
                  </span>
                );
              })
            )}
          </span>
        ))}
      </span>
      {!isNativeWordSynced && backing && (
        <span className="block mt-[0.22em] text-[0.656em] leading-[1.28] text-white/[0.72] font-semibold">
          {backing}
        </span>
      )}
    </span>
  );
});
ActiveSyllableWaveLine.displayName = 'ActiveSyllableWaveLine';

const InterludeDots: React.FC<{ active: boolean; compact?: boolean }> = React.memo(
  ({ active, compact }) => (
    <span
      aria-label="Interludio instrumental"
      className={`inline-flex items-center gap-[9px] py-[8px] transition-opacity duration-300 ${
        active ? 'opacity-100' : 'opacity-35'
      }`}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          style={{
            animationDelay: `${i * 210}ms`,
            width: compact ? '7px' : '11px',
            height: compact ? '7px' : '11px',
          }}
          className="mochy-interlude-dot"
        />
      ))}
    </span>
  )
);
InterludeDots.displayName = 'InterludeDots';

/**
 * MochyLyricsStage — Copia 1:1 de `native/src/shell/lyrics.rs` + `lyrics_anim.rs` + `lyrics_bloom.agsl`.
 */
export const MochyLyricsStage: React.FC<MochyLyricsStageProps> = React.memo(
  ({
    lyricsData,
    status,
    isLoading,
    activeLineIndex,
    isPlaying,
    hasTrack,
    variant,
    edgeFade = true,
    followAt = 0.42,
    providerCredit,
    onSeekToTime,
    onRetry,
    onOpenEditor,
  }) => {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const handsOffTimerRef = useRef<number | null>(null);
    const [handsOff, setHandsOff] = useState(false);

    const {
      lyricsTextScale,
      lyricsDistanceBlur,
      lyricsHighQualityBloom,
      lyricsSyncMode,
      lyricsRomanize,
      lyricsTranslate,
      lyricsTargetLang,
      animationsEnabled,
    } = useMochyStore(
      useShallow((s) => ({
        lyricsTextScale: s.lyricsTextScale,
        lyricsDistanceBlur: s.lyricsDistanceBlur,
        lyricsHighQualityBloom: s.lyricsHighQualityBloom,
        lyricsSyncMode: s.lyricsSyncMode,
        lyricsRomanize: s.lyricsRomanize,
        lyricsTranslate: s.lyricsTranslate,
        lyricsTargetLang: s.lyricsTargetLang,
        animationsEnabled: s.animationsEnabled,
      }))
    );

    const [romanizedLines, setRomanizedLines] = useState<string[]>([]);
    const [translatedLines, setTranslatedLines] = useState<string[]>([]);

    useEffect(() => {
      if (!lyricsRomanize || lyricsData.lines.length === 0) {
        setRomanizedLines([]);
        return;
      }
      let alive = true;
      void Promise.all(
        lyricsData.lines.map((l) =>
          romanizeLine(l.text, 'romaji')
            .then((res) => (res.romanized && res.romanized.trim() !== l.text.trim() ? res.romanized : ''))
            .catch(() => '')
        )
      ).then((out) => {
        if (alive) setRomanizedLines(out);
      });
      return () => {
        alive = false;
      };
    }, [lyricsRomanize, lyricsData.lines]);

    useEffect(() => {
      if (!lyricsTranslate || lyricsData.lines.length === 0) {
        setTranslatedLines([]);
        return;
      }
      const ctrl = new AbortController();
      void translateLyricLines(
        lyricsData.lines.map((l) => l.text),
        lyricsTargetLang,
        ctrl.signal
      )
        .then((out) => {
          if (!ctrl.signal.aborted) setTranslatedLines(out);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setTranslatedLines([]);
        });
      return () => ctrl.abort();
    }, [lyricsTranslate, lyricsTargetLang, lyricsData.lines]);

    const lines = lyricsData.lines;
    const isStage = variant === 'stage';

    // Persecución exponencial continua a 60 fps (`lyrics.rs` FOLLOW_TAU = 0.14s) en lugar de `scrollTo({ behavior: 'smooth' })`
    // que se cancelaba y atrasaba en cambios rápidos de verso.
    const scrollTargetRef = useRef<number | null>(null);
    const scrollRafRef = useRef<number>(0);

    useEffect(() => {
      return () => {
        if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
        if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      };
    }, []);

    useEffect(() => {
      if (!lyricsData.synced || activeLineIndex < 0 || handsOff) {
        if (scrollRafRef.current) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = 0;
        }
        return;
      }
      const container = scrollContainerRef.current;
      const el = lineRefs.current[activeLineIndex];
      if (!container || !el) return;

      const targetTop = Math.max(0, el.offsetTop - container.clientHeight * followAt);
      scrollTargetRef.current = targetTop;

      if (!animationsEnabled || Math.abs(targetTop - container.scrollTop) > container.clientHeight * 1.4) {
        container.scrollTop = targetTop;
        return;
      }

      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      let lastTs = performance.now();

      const tickScroll = (ts: number) => {
        const c = scrollContainerRef.current;
        const goal = scrollTargetRef.current;
        if (!c || goal === null) {
          scrollRafRef.current = 0;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) / 1000));
        lastTs = ts;
        const diff = goal - c.scrollTop;
        if (Math.abs(diff) < 0.6) {
          c.scrollTop = goal;
          scrollRafRef.current = 0;
          return;
        }
        const alpha = 1 - Math.exp(-dt / SCROLL_FOLLOW_TAU_SEC);
        c.scrollTop = c.scrollTop + diff * alpha;
        scrollRafRef.current = window.requestAnimationFrame(tickScroll);
      };

      scrollRafRef.current = window.requestAnimationFrame(tickScroll);
    }, [activeLineIndex, lyricsData.synced, handsOff, followAt, animationsEnabled]);

    const handleUserScroll = () => {
      if (scrollRafRef.current) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
      setHandsOff(true);
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      handsOffTimerRef.current = window.setTimeout(() => {
        setHandsOff(false);
      }, HANDS_OFF_MS);
    };

    const handleLineClick = (timeSec: number) => {
      if (!lyricsData.synced || !Number.isFinite(timeSec)) return;
      if (handsOffTimerRef.current) window.clearTimeout(handsOffTimerRef.current);
      setHandsOff(false);
      onSeekToTime(Math.max(0, timeSec));
    };

    // Máscara vertical suave sin cortes bruscos ni en Square (`EDGE_TOP/BOTTOM`) ni en Edge-to-Edge
    const maskGradient =
      lines.length > 0
        ? edgeFade
          ? isStage
            ? 'linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.45) 14%, #000 30%, #000 58%, rgba(0,0,0,0.45) 82%, transparent 100%)'
            : 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 82%, transparent 100%)'
          : 'linear-gradient(to bottom, transparent 0%, #000 10%, #000 86%, transparent 100%)'
        : undefined;

    return (
      <div
        ref={scrollContainerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        style={{
          WebkitMaskImage: maskGradient,
          maskImage: maskGradient,
          fontSize: isStage
            ? `calc(clamp(30px, 3.1vw, 54px) * ${lyricsTextScale})`
            : `calc(18px * ${lyricsTextScale})`,
        }}
        className={`relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar ${
          isStage
            ? 'pt-[20vh] pb-[54vh] pl-[22px] pr-[max(64px,1.5em)]'
            : 'px-[22px] py-[28px]'
        }`}
      >
        {!hasTrack ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px]">
            <MochyIcon name="lyrics" size={26} className="text-white/40" />
            <p className="text-[15px] font-semibold text-white/75">
              Elige una canción para ver sus letras aquí.
            </p>
          </div>
        ) : isLoading ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px]">
            <Loader2 className="w-[22px] h-[22px] text-white/70 animate-spin" aria-hidden="true" />
            <p className="text-[15px] text-white/68">Buscando letras…</p>
          </div>
        ) : lines.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-[10px] px-3">
            <MochyIcon name="lyrics" size={26} className="text-white/40" />
            <p className="text-[16px] font-semibold text-white/82">
              {status === 'error'
                ? 'No se pudieron cargar las letras'
                : 'Aún no hay letras disponibles para esta canción.'}
            </p>
            <div className="flex items-center gap-[8px] pt-[6px]">
              <button
                type="button"
                onClick={onRetry}
                className="lg-surface h-[32px] px-[14px] rounded-full text-[12.5px] font-medium text-white hover:bg-[var(--lg-surface-hover)] cursor-pointer transition-colors"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={onOpenEditor}
                className="lg-play-pill h-[32px] px-[14px] rounded-full text-[12.5px] font-semibold cursor-pointer"
              >
                Crear letra
              </button>
            </div>
          </div>
        ) : (
          <div
            style={{
              gap: isStage ? '0.74em' : '15px',
            }}
            className="flex flex-col"
          >
            {lyricsData.synced && activeLineIndex < 0 && lines[0] && lines[0].time >= INTERLUDE_SECS && (
              <div className="px-[4px]">
                <InterludeDots active compact={!isStage} />
              </div>
            )}

            {lines.map((line, index) => {
              const isSynced = lyricsData.synced;
              const d = isSynced && activeLineIndex >= 0 ? index - activeLineIndex : 0;
              const isActive = isSynced && activeLineIndex >= 0 && d === 0;

              const targetScale = !isSynced || activeLineIndex < 0
                ? 1
                : d === 0
                  ? 1.05
                  : d === 1
                    ? 0.98
                    : d < 0
                      ? 0.93
                      : 0.95;

              const targetOpacity = !isSynced || activeLineIndex < 0
                ? 0.82
                : d === 0
                  ? 1
                  : d === 1
                    ? 0.5
                    : d < 0
                      ? 0.34
                      : 0.42;

              // Blur calibrado de `lyrics.rs` sin recortes laterales (`1.15px` cerca / `2.2px` lejos)
              const blurPx =
                !lyricsDistanceBlur || !isSynced || activeLineIndex < 0 || isActive || handsOff
                  ? 0
                  : Math.abs(d) === 1
                    ? 1.15
                    : 2.2;

              const staggerMs =
                isSynced && activeLineIndex >= 0 && d > 1 ? Math.min(d - 1, 4) * 24 : 0;

              const interlude = isInterludeLine(line.text);
              const nextLine = lines[index + 1];
              const showTrailingInterlude =
                isActive &&
                Boolean(nextLine) &&
                nextLine.time - line.time >= INTERLUDE_SECS + 3.5;

              const { lead, backing } = splitBackingVocals(line.text);

              return (
                <React.Fragment key={`${variant}-lyr-${line.id}-${index}`}>
                  <button
                    ref={(el) => {
                      lineRefs.current[index] = el;
                    }}
                    type="button"
                    disabled={!isSynced}
                    onClick={() => handleLineClick(line.time)}
                    style={{
                      transform: `scale(${targetScale})`,
                      opacity: targetOpacity,
                      filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                      transitionDelay: `${staggerMs}ms`,
                    }}
                    className={`mochy-lyric-row block w-full text-left font-bold leading-[1.24] tracking-[-0.01em] text-white origin-left px-[10px] -mx-[10px] py-[4px] ${
                      isSynced
                        ? 'cursor-pointer hover:!opacity-100 hover:!blur-none'
                        : 'cursor-default'
                    }`}
                  >
                    {interlude ? (
                      <InterludeDots active={isActive} compact={!isStage} />
                    ) : isActive && lyricsSyncMode !== 'line' && Boolean(line.words && line.words.length > 0) ? (
                      <ActiveSyllableWaveLine
                        line={line}
                        nextLineTime={nextLine?.time}
                        isPlaying={isPlaying}
                        isEco={!animationsEnabled}
                        highBloom={lyricsHighQualityBloom}
                      />
                    ) : isActive ? (
                      <span className="block">
                        <span
                          className="block text-white transition-colors duration-200"
                          style={{ textShadow: '0 0 22px rgba(255,255,255,0.28)' }}
                        >
                          {lead || line.text}
                        </span>
                        {backing && (
                          <span className="block text-[0.68em] text-white/75 mt-[4px] leading-snug">
                            ({backing})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="block">
                        <span className="block">{lead}</span>
                        {backing && (
                          <span className="block mt-[0.22em] text-[0.656em] leading-[1.28] text-white/[0.72] font-semibold">
                            {backing}
                          </span>
                        )}
                      </span>
                    )}
                    {!interlude && lyricsRomanize && romanizedLines[index] && (
                      <span className="block mt-[0.22em] text-[0.58em] leading-[1.3] font-medium text-white/60 tracking-normal">
                        {romanizedLines[index]}
                      </span>
                    )}
                    {!interlude && lyricsTranslate && translatedLines[index] && (
                      <span className="block mt-[0.18em] text-[0.56em] leading-[1.3] font-normal italic text-white/52 tracking-normal">
                        {translatedLines[index]}
                      </span>
                    )}
                  </button>

                  {showTrailingInterlude && (
                    <div className="px-[4px]">
                      <InterludeDots active compact={!isStage} />
                    </div>
                  )}
                </React.Fragment>
              );
            })}

            {providerCredit && (
              <p className="pt-[16px] text-[12px] font-medium text-white/35 tracking-normal">
                Letras vía {providerCredit}
              </p>
            )}
          </div>
        )}
      </div>
    );
  }
);

MochyLyricsStage.displayName = 'MochyLyricsStage';
export default MochyLyricsStage;
