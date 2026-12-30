import React, { useLayoutEffect, useMemo, useRef } from 'react';
import type { EnhancedLyricLine, LyricWord } from '../../types/lyrics';
import { getLyricTime } from '../../hooks/useLyricSync';

const INTERLUDE_ONLY_RE = /^(?:[•·.…♪♫\s\-–—]+|\[?(?:instrumental|interlude|music)\]?)$/i;
const TRAILING_BACKING_RE = /^(.*?)\s*\(([^()]{2,80})\)\s*$/;

// Constantes exactas de física letra por letra (Mochy-Desktop / Apple Sing)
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
const AUDIO_VISUAL_LEAD_SEC = 0.035;

export const INTERLUDE_SECS = 4.0;
export const HANDS_OFF_MS = 3500;
export const SCROLL_FOLLOW_TAU_SEC = 0.14;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function isInterludeLine(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length === 0 || INTERLUDE_ONLY_RE.test(trimmed);
}

/**
 * Evita renderizar dos grupos consecutivos de `• • •` cuando el LRC trae
 * dos líneas vacías/instrumentales seguidas.
 */
export function isDuplicateInterludeLine(
  lines: ReadonlyArray<{ text: string }>,
  index: number
): boolean {
  if (index <= 0 || index >= lines.length) return false;
  return isInterludeLine(lines[index].text) && isInterludeLine(lines[index - 1].text);
}

/**
 * Muestra `• • •` al inicio únicamente durante un intro instrumental real
 * si la primera línea NO es ya un marcador de interludio.
 */
export function shouldShowLeadingInterlude(
  lines: ReadonlyArray<{ time: number; text: string }>,
  isSynced: boolean,
  activeLineIndex: number
): boolean {
  return Boolean(
    isSynced &&
    activeLineIndex < 0 &&
    lines[0] &&
    lines[0].time >= INTERLUDE_SECS &&
    !isInterludeLine(lines[0].text)
  );
}

/**
 * Muestra `• • •` tras la línea activa solo en pausas instrumentales largas
 * cuando ni la línea actual ni la siguiente son ya un interludio.
 */
export function shouldShowTrailingInterlude(
  line: { time: number; text: string },
  nextLine: { time: number; text: string } | undefined,
  isActive: boolean
): boolean {
  if (!isActive || !nextLine) return false;
  if (isInterludeLine(line.text) || isInterludeLine(nextLine.text)) return false;
  return nextLine.time - line.time >= INTERLUDE_SECS + 3.5;
}

/**
 * Difuminado y opacidad progresivos por distancia idénticos al estilo Mochy.
 * Al hacer scroll manual (`handsOff`), el blur baja a 0 para lectura nítida.
 */
export function computeProgressiveLyricStyle(
  index: number,
  activeLineIndex: number,
  opts: { isSynced: boolean; handsOff: boolean; blurEnabled?: boolean }
): { blurPx: number; opacity: number } {
  if (!opts.isSynced || activeLineIndex < 0) {
    return { blurPx: 0, opacity: 0.8 };
  }
  const d = index - activeLineIndex;
  const dist = Math.abs(d);
  let opacity: number;
  let blurPx: number;

  if (dist === 0) {
    opacity = 1;
    blurPx = 0;
  } else if (dist === 1) {
    opacity = d > 0 ? 0.54 : 0.38;
    blurPx = 1.2;
  } else if (dist === 2) {
    opacity = d > 0 ? 0.4 : 0.28;
    blurPx = 2.4;
  } else if (dist === 3) {
    opacity = d > 0 ? 0.28 : 0.2;
    blurPx = 3.5;
  } else {
    opacity = d > 0 ? 0.2 : 0.14;
    blurPx = Math.min(4.8, 3.5 + (dist - 3) * 0.7);
  }

  if (opts.handsOff || opts.blurEnabled === false) {
    blurPx = 0;
  }
  return { blurPx, opacity };
}

export function splitBackingVocals(text: string): { lead: string; backing: string | null } {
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
export function buildEffectiveWords(line: EnhancedLyricLine, nextLineTime?: number): LyricWord[] {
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

export const ActiveSyllableWaveLine: React.FC<{
  line: EnhancedLyricLine;
  nextLineTime?: number;
  isPlaying: boolean;
  isEco?: boolean;
  highBloom?: boolean;
  accentShadowColor?: string;
}> = React.memo(({ line, nextLineTime, isPlaying, isEco = false, highBloom = true, accentShadowColor }) => {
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

          const dx = ci - head;
          const ba = Math.min(1, Math.abs(dx + BLOOM_LAG_CHARS) / BLOOM_SPAN_CHARS);
          const bw = 1 - ba;
          const bell = !lineCompleted && nowMs >= wStartMs - 80 && nowMs <= wEndMs + 450 ? bw * bw * (3 - 2 * bw) : 0;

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
              const haloColor = accentShadowColor || `rgba(255,255,255,${Math.min(0.45, glowGain * 0.5).toFixed(2)})`;
              el.style.textShadow = `0 0 ${r1}px rgba(255,255,255,${Math.min(0.85, glowGain).toFixed(2)}), 0 0 ${r2}px ${haloColor}`;
            } else {
              el.style.textShadow = 'none';
            }
          } else {
            el.style.transform = 'none';
            el.style.textShadow = 'none';
          }
        }
      }

      if (isPlaying && !document.hidden && !lineCompleted) {
        raf = window.requestAnimationFrame((nextTs) => stepFrame(nextTs, false));
      } else {
        raf = 0;
      }
    };

    const restartLoop = (instantInit: boolean) => {
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      stepFrame(performance.now(), instantInit);
    };

    const onSeekRefresh = () => restartLoop(true);
    const onVisibilityChange = () => {
      if (!document.hidden && isPlaying) {
        restartLoop(true);
      } else if (document.hidden && raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('aura:playback-seek', onSeekRefresh);
      window.addEventListener('aura:youtube-seek', onSeekRefresh);
      window.addEventListener('aura:lyrics-offset-changed', onSeekRefresh);
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    restartLoop(true);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      if (typeof window !== 'undefined') {
        window.removeEventListener('aura:playback-seek', onSeekRefresh);
        window.removeEventListener('aura:youtube-seek', onSeekRefresh);
        window.removeEventListener('aura:lyrics-offset-changed', onSeekRefresh);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [wordChars, line.time, line.startMs, line.endMs, nextLineTime, isPlaying, isEco, highBloom, isNativeWordSynced, accentShadowColor]);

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

export const InterludeDots: React.FC<{ active: boolean; compact?: boolean }> = React.memo(
  ({ active, compact }) => (
    <span
      aria-label="Interludio instrumental"
      className={`inline-flex items-center gap-[9px] py-[8px] transition-opacity duration-300 ${active ? 'opacity-100' : 'opacity-35'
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
