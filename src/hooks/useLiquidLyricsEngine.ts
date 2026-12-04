/**
 * useLiquidLyricsEngine — Motor 60fps de letras líquidas adaptado de NMWplays/Liquid-Lyrics.
 *
 * Características:
 *  - Zero React re-renders por fotograma: escribe `--ll-syl-progress`, `--ll-letter-progress`,
 *    `--ll-glow` y `transform` directamente sobre los nodos del verso activo.
 *  - Si un verso trae tiempos reales palabra por palabra (`words[]`), los usa; si solo trae
 *    tiempos por línea (LRC estándar), sintetiza una curva natural ponderada por sílabas/caracteres
 *    para que TODA canción disfrute el llenado líquido + elevación física.
 *  - Palabras largas sostenidas (>= 0.78s y >= 3 letras) ejecutan la onda letra por letra.
 *  - Interludios instrumentales (intro > 1.2s o puentes > 3.6s) animan 3 gotas de vidrio líquido.
 */

import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import type { EnhancedLyricLine } from '../types/lyrics';
import { getLyricTime } from './useLyricSync';

export interface LiquidWordToken {
  text: string;
  start: number;
  end: number;
  animateLetters: boolean;
  letters: string[];
}

export interface LiquidInterludeRange {
  /** 'intro' para antes del verso 0, o índice del verso tras el cual aparece el puente */
  key: string;
  afterLineIndex: number; // -1 = intro
  start: number;
  end: number;
}

export interface LiquidLineModel {
  index: number;
  start: number;
  end: number;
  words: LiquidWordToken[];
}

const DEFAULT_LINE_DURATION_S = 4.2;
const MIN_LINE_DURATION_S = 0.35;
const LONG_WORD_MIN_DURATION_S = 0.78;
const LONG_WORD_MIN_LETTERS = 3;
const INTRO_INTERLUDE_THRESHOLD_S = 1.25;
const GAP_INTERLUDE_THRESHOLD_S = 3.8;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Divide una línea en tokens de palabra con tiempos reales o ponderados por peso de caracteres */
function buildLineWords(line: EnhancedLyricLine, start: number, end: number): LiquidWordToken[] {
  const safeEnd = Math.max(end, start + MIN_LINE_DURATION_S);

  if (line.words && line.words.length > 0) {
    return line.words
      .filter((w) => w.text && w.text.trim().length > 0)
      .map((w, idx, arr) => {
        const wStart = Math.max(start, Math.min(safeEnd, w.startTime));
        const nextStart = arr[idx + 1]?.startTime ?? safeEnd;
        const wEnd = Math.max(wStart + 0.08, Math.min(safeEnd, w.endTime || nextStart));
        const letters = Array.from(w.text);
        const dur = wEnd - wStart;
        const animateLetters =
          dur >= LONG_WORD_MIN_DURATION_S &&
          letters.length >= LONG_WORD_MIN_LETTERS &&
          letters.length <= 16;
        return { text: w.text, start: wStart, end: wEnd, animateLetters, letters };
      });
  }

  const rawWords = (line.text || '').trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return [];

  // Reservar un ~8% final como respiración antes del siguiente verso si el hueco es largo
  const totalDur = Math.max(MIN_LINE_DURATION_S, safeEnd - start);
  const effectiveDur = totalDur > 5.2 ? Math.min(totalDur * 0.72, 4.8) : totalDur * 0.94;
  const weights = rawWords.map((w) => Math.max(1.6, w.length + 0.7));
  const weightSum = weights.reduce((a, b) => a + b, 0);

  let cursor = start;
  return rawWords.map((word, idx) => {
    const share = (weights[idx] / weightSum) * effectiveDur;
    const wStart = cursor;
    const wEnd = Math.max(wStart + 0.09, cursor + share);
    cursor = wEnd;
    const letters = Array.from(word);
    const animateLetters =
      share >= LONG_WORD_MIN_DURATION_S &&
      letters.length >= LONG_WORD_MIN_LETTERS &&
      letters.length <= 14;
    return { text: word, start: wStart, end: wEnd, animateLetters, letters };
  });
}

export function buildLiquidLyricsModel(lines: EnhancedLyricLine[]): {
  lineModels: LiquidLineModel[];
  interludes: Map<number, LiquidInterludeRange>;
} {
  const lineModels: LiquidLineModel[] = [];
  const interludes = new Map<number, LiquidInterludeRange>();

  if (!lines || lines.length === 0) {
    return { lineModels, interludes };
  }

  if (lines[0].time > INTRO_INTERLUDE_THRESHOLD_S) {
    interludes.set(-1, {
      key: 'interlude-intro',
      afterLineIndex: -1,
      start: 0,
      end: lines[0].time,
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    const next = lines[i + 1];
    const rawGap = next ? Math.max(MIN_LINE_DURATION_S, next.time - cur.time) : DEFAULT_LINE_DURATION_S;
    const hasWordEnd = cur.words && cur.words.length > 0 ? cur.words[cur.words.length - 1].endTime : 0;
    const naturalEnd =
      hasWordEnd > cur.time + MIN_LINE_DURATION_S
        ? Math.min(next ? next.time : hasWordEnd, hasWordEnd)
        : rawGap > 6.2
          ? cur.time + Math.min(4.6, rawGap * 0.45)
          : cur.time + rawGap;

    const words = buildLineWords(cur, cur.time, naturalEnd);
    const effectiveEnd = words.length > 0 ? words[words.length - 1].end : naturalEnd;
    lineModels.push({
      index: i,
      start: cur.time,
      end: effectiveEnd,
      words,
    });

    if (next && next.time - effectiveEnd >= GAP_INTERLUDE_THRESHOLD_S) {
      interludes.set(i, {
        key: `interlude-${i}`,
        afterLineIndex: i,
        start: effectiveEnd,
        end: next.time,
      });
    }
  }

  return { lineModels, interludes };
}

/**
 * Conduce a 60fps el llenado líquido palabra-por-palabra, onda letra-por-letra
 * y gotas de interludio sobre los contenedores DOM pasados en `roots`.
 */
export function useLiquidLyricsEngine(
  lines: EnhancedLyricLine[],
  activeLineIndex: number,
  isPlaying: boolean,
  roots: Array<RefObject<HTMLElement | null>>,
  variant: 'panel' | 'fullscreen'
) {
  const model = useMemo(() => buildLiquidLyricsModel(lines), [lines]);

  useEffect(() => {
    if (model.lineModels.length === 0) return;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const liftPeak = variant === 'fullscreen' ? 6.5 : 4.2;
    const dotLiftPeak = variant === 'fullscreen' ? 9 : 5.5;

    const resetLineNode = (lineEl: HTMLElement) => {
      lineEl.classList.remove('ll-line--glow');
      const wordEls = lineEl.querySelectorAll<HTMLElement>('[data-ll-word]');
      for (let wi = 0; wi < wordEls.length; wi++) {
        const wEl = wordEls[wi];
        wEl.classList.remove('ll-singing');
        wEl.style.removeProperty('--ll-syl-progress');
        wEl.style.removeProperty('--ll-glow');
        if (wEl.style.transform) wEl.style.transform = '';
      }
      const letterEls = lineEl.querySelectorAll<HTMLElement>('[data-ll-letter]');
      for (let li = 0; li < letterEls.length; li++) {
        const lEl = letterEls[li];
        lEl.style.removeProperty('--ll-letter-progress');
        lEl.style.removeProperty('--ll-glow');
        if (lEl.style.transform) lEl.style.transform = '';
      }
    };

    // Limpiar cualquier estilo imperativo residual de líneas anteriores al cambiar de verso o modelo
    for (const rootRef of roots) {
      const root = rootRef.current;
      if (!root) continue;
      const staleNodes = root.querySelectorAll<HTMLElement>('[data-ll-line]');
      for (let i = 0; i < staleNodes.length; i++) {
        const el = staleNodes[i];
        const idx = Number(el.getAttribute('data-ll-line'));
        if (idx !== activeLineIndex) {
          resetLineNode(el);
        }
      }
    }

    let rafId = 0;

    const paint = () => {
      if (document.hidden) {
        rafId = requestAnimationFrame(paint);
        return;
      }

      const t = getLyricTime();

      for (const rootRef of roots) {
        const root = rootRef.current;
        if (!root) continue;

        // 1. Actualizar verso activo (palabras + letras largas)
        if (activeLineIndex >= 0 && activeLineIndex < model.lineModels.length) {
          const lineModel = model.lineModels[activeLineIndex];
          const lineEl = root.querySelector<HTMLElement>(`[data-ll-line="${activeLineIndex}"]`);

          if (lineEl) {
            const lineProg = clamp01(
              (t - lineModel.start) / Math.max(0.15, lineModel.end - lineModel.start)
            );
            lineEl.classList.toggle('ll-line--glow', lineProg > 0.82 && lineProg < 1);

            const wordEls = lineEl.querySelectorAll<HTMLElement>('[data-ll-word]');
            const words = lineModel.words;
            const count = Math.min(wordEls.length, words.length);

            for (let wi = 0; wi < count; wi++) {
              const wEl = wordEls[wi];
              const w = words[wi];

              if (t < w.start) {
                if (!wEl.classList.contains('ll-future')) {
                  wEl.classList.remove('ll-singing', 'll-sung');
                  wEl.classList.add('ll-future');
                  wEl.style.removeProperty('--ll-syl-progress');
                  wEl.style.removeProperty('--ll-glow');
                  if (wEl.style.transform) wEl.style.transform = '';
                }
                continue;
              }

              if (t >= w.end) {
                if (!wEl.classList.contains('ll-sung')) {
                  wEl.classList.remove('ll-singing', 'll-future');
                  wEl.classList.add('ll-sung');
                  wEl.style.removeProperty('--ll-syl-progress');
                  wEl.style.removeProperty('--ll-glow');
                  if (wEl.style.transform) wEl.style.transform = '';
                  if (w.animateLetters) {
                    const letters = wEl.querySelectorAll<HTMLElement>('[data-ll-letter]');
                    for (let li = 0; li < letters.length; li++) {
                      letters[li].style.removeProperty('--ll-letter-progress');
                      letters[li].style.removeProperty('--ll-glow');
                      if (letters[li].style.transform) letters[li].style.transform = '';
                    }
                  }
                }
                continue;
              }

              // Palabra actualmente cantándose
              if (!wEl.classList.contains('ll-singing')) {
                wEl.classList.remove('ll-future', 'll-sung');
                wEl.classList.add('ll-singing');
              }

              const wp = clamp01((t - w.start) / Math.max(0.05, w.end - w.start));

              if (w.animateLetters) {
                const letterEls = wEl.querySelectorAll<HTMLElement>('[data-ll-letter]');
                const lCount = letterEls.length;
                if (lCount > 0) {
                  const width = Math.max(0.18, 1.8 / lCount);
                  const center = wp + width * smoothstep(0.7, 1, wp);
                  for (let li = 0; li < lCount; li++) {
                    const lEl = letterEls[li];
                    const fill = Math.round(-20 + 120 * clamp01(wp * lCount - li));
                    lEl.style.setProperty('--ll-letter-progress', String(fill));
                    const influence = 1 - clamp01(Math.abs(center - (li + 0.5) / lCount) / width);
                    const eased = influence <= 0 ? 0 : smoothstep(0, 1, influence);
                    if (!prefersReduced) {
                      lEl.style.transform =
                        eased === 0
                          ? ''
                          : `translate3d(0, ${(-liftPeak * eased).toFixed(2)}px, 0) scale(${(1 + 0.022 * eased).toFixed(4)})`;
                    }
                    const glow = Math.round(eased * 40) / 40;
                    if (glow === 0) lEl.style.removeProperty('--ll-glow');
                    else lEl.style.setProperty('--ll-glow', String(glow));
                  }
                }
              } else {
                const fill = Math.round(-20 + 120 * wp);
                wEl.style.setProperty('--ll-syl-progress', String(fill));
                const glow =
                  Math.round(smoothstep(0, 0.16, wp) * (1 - smoothstep(0.62, 1, wp)) * 40) / 40;
                if (glow === 0) wEl.style.removeProperty('--ll-glow');
                else wEl.style.setProperty('--ll-glow', String(glow));

                if (!prefersReduced) {
                  const lift = Math.sin(wp * Math.PI);
                  wEl.style.transform = `translate3d(0, ${(-liftPeak * lift).toFixed(2)}px, 0) scale(${(1 + 0.018 * lift).toFixed(4)})`;
                }
              }
            }
          }
        }

        // 2. Actualizar interludios instrumentales de 3 gotas líquidas
        model.interludes.forEach((interlude) => {
          const el = root.querySelector<HTMLElement>(`[data-ll-interlude="${interlude.key}"]`);
          if (!el) return;
          const isWithin = t >= interlude.start && t < interlude.end;
          el.classList.toggle('ll-interlude--active', isWithin);
          if (!isWithin) return;

          const p = clamp01((t - interlude.start) / Math.max(0.25, interlude.end - interlude.start));
          const fadeIn = smoothstep(0, 0.2, p);
          const exitY = -12 * smoothstep(0.78, 1, p);
          const scale = 0.78 + 0.22 * fadeIn;

          el.style.setProperty('--ll-interlude-visibility', fadeIn.toFixed(3));
          el.style.setProperty('--ll-interlude-y', `${exitY.toFixed(1)}px`);
          el.style.setProperty('--ll-interlude-scale', scale.toFixed(3));

          const dots = el.querySelectorAll<HTMLElement>('[data-ll-dot]');
          const dCount = dots.length;
          for (let di = 0; di < dCount; di++) {
            const dot = dots[di];
            const dStart = di / dCount;
            const dEnd = (di + 1) / dCount;
            const lit = p >= dStart;
            dot.classList.toggle('lit', lit);
            if (!prefersReduced) {
              const lift =
                lit && p < dEnd ? Math.sin(((p - dStart) / (dEnd - dStart)) * Math.PI) * dotLiftPeak : 0;
              dot.style.transform = lift > 0.08 ? `translateY(${(-lift).toFixed(2)}px)` : '';
            }
          }
        });
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(paint);
      }
    };

    paint();
    if (isPlaying) {
      rafId = requestAnimationFrame(paint);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [model, activeLineIndex, isPlaying, variant, roots]);

  return model;
}
