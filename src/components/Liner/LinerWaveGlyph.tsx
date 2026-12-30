import React, { memo, useEffect, useRef } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { getTierCanvasBudget } from '../../utils/canvasPerfBudget';

const ACTIVE_FRAME_MS = 1000 / 30;
const IDLE_FRAME_MS = 1000 / 15;
const FRAME_SLACK_MS = 2;
const ALPHA_LEVELS = 8;

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function readLinerAccent(): string {
  if (typeof document === 'undefined') return '#dcf4ca';
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--liner-accent-brand')
    .trim();
  return raw || '#dcf4ca';
}

export interface LinerWaveGlyphProps {
  playing?: boolean;
  className?: string;
}

/**
 * LinerWaveGlyph — Port 1:1 de `tryliner/desktop/src/features/home/ui/WaveGlyph.tsx`.
 * Orbe volumétrico de matriz de puntos con tramado Bayer 4×4 y ondas internas (15/30 fps,
 * pausa automática fuera de pantalla o sin foco).
 */
export const LinerWaveGlyph: React.FC<LinerWaveGlyphProps> = memo(({ playing = false, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  const hoveredRef = useRef(false);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let accentColor = readLinerAccent();
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const cell = 5;
    let dpr = Math.min(window.devicePixelRatio || 1, getTierCanvasBudget(usePlayerStore.getState().performanceTier).maxDpr);
    let drawW = 0;
    let drawH = 0;
    let cols = 0;
    let rows = 0;
    let offsetX = 0;
    let offsetY = 0;

    const syncMetrics = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth));
      const h = Math.max(1, Math.round(canvas.clientHeight));
      const budget = getTierCanvasBudget(usePlayerStore.getState().performanceTier);
      const nextDpr = Math.min(window.devicePixelRatio || 1, budget.maxDpr);
      if (w === drawW && h === drawH && nextDpr === dpr) return;
      drawW = w;
      drawH = h;
      dpr = nextDpr;
      canvas.width = Math.round(drawW * dpr);
      canvas.height = Math.round(drawH * dpr);
      cols = Math.floor(drawW / cell);
      rows = Math.floor(drawH / cell);
      offsetX = (drawW - cols * cell) / 2 + cell / 2;
      offsetY = (drawH - rows * cell) / 2 + cell / 2;
    };

    syncMetrics();

    let rafId = 0;
    let lastTs = performance.now();
    let phase = 0;
    let energy = playingRef.current ? 1 : 0;
    let hover = 0;
    let inView = true;
    let focused = document.hasFocus();

    const shouldAnimate = () =>
      !reducedMotion && inView && focused && document.visibilityState === 'visible';

    const frameMs = () => {
      const budget = getTierCanvasBudget(usePlayerStore.getState().performanceTier);
      const base = playingRef.current || hoveredRef.current || energy > 0.05 ? ACTIVE_FRAME_MS : IDLE_FRAME_MS;
      return Math.max(base, budget.minFrameMs);
    };

    const render = (now: number) => {
      syncMetrics();
      if (drawW <= 1 || drawH <= 1) return;

      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;

      const targetEnergy = playingRef.current ? 1 : 0;
      const targetHover = hoveredRef.current ? 1 : 0;
      energy += (targetEnergy - energy) * Math.min(1, dt * 5);
      hover += (targetHover - hover) * Math.min(1, dt * 8);

      const speed = 0.75 + energy * 1.15 + hover * 0.35;
      if (!reducedMotion) phase += dt * speed;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, drawW, drawH);
      ctx.fillStyle = accentColor;

      const levels = Array.from({ length: ALPHA_LEVELS }, () => new Path2D());
      const cx = drawW * 0.52;
      const cy = drawH * 0.5;
      const rx = drawW * 0.44;
      const ry = drawH * 0.43;
      const rippleScale = Math.min(rx, ry);
      const radiusScale = 1 + hover * 0.05 + energy * 0.03;
      const wobble = 0.075 + energy * 0.045 + hover * 0.02;

      for (let gy = 0; gy < rows; gy++) {
        const py = offsetY + gy * cell;
        const dy = py - cy;
        const ny = dy / (ry * radiusScale);
        const bayerRow = BAYER_4X4[gy & 3]!;

        for (let gx = 0; gx < cols; gx++) {
          const px = offsetX + gx * cell;
          const dx = px - cx;
          const nx = dx / (rx * radiusScale);

          const dist = Math.hypot(nx, ny);
          if (dist > 1.12) continue;

          const angle = Math.atan2(ny, nx);
          const contour =
            1 +
            wobble * Math.sin(2 * angle + phase * 0.9) +
            wobble * 0.6 * Math.cos(3 * angle - phase * 1.15);

          const normR = dist / contour;
          if (normR > 1.05) continue;

          const isoR = Math.hypot(dx, dy) / rippleScale;
          const ripple =
            0.5 +
            0.5 * Math.sin(isoR * 6.2 - phase * 2.1 + Math.sin(angle * 2 - phase * 0.8) * 0.9);

          const edge = Math.max(0, 1 - Math.pow(normR, 2.2));
          const ring = Math.exp(-Math.pow((normR - 0.66) / 0.22, 2));
          const intensity = Math.min(
            1,
            edge * (0.48 + 0.52 * ripple) + ring * (0.28 + 0.18 * energy)
          );

          const threshold = (bayerRow[gx & 3]! + 0.5) / 16;
          if (intensity <= threshold * 0.82) continue;

          const dotR = 0.75 + intensity * 1.25;
          const level = levels[Math.min(ALPHA_LEVELS - 1, Math.floor(intensity * ALPHA_LEVELS))]!;
          level.moveTo(px + dotR, py);
          level.arc(px, py, dotR, 0, Math.PI * 2);
        }
      }

      for (let i = 0; i < ALPHA_LEVELS; i++) {
        const intensity = (i + 0.5) / ALPHA_LEVELS;
        ctx.globalAlpha = 0.32 + intensity * 0.68;
        ctx.fill(levels[i]!);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      rafId = 0;
      if (!shouldAnimate()) return;
      rafId = requestAnimationFrame(loop);
      if (now - lastTs < frameMs() - FRAME_SLACK_MS) return;
      render(now);
    };

    const start = () => {
      if (rafId || !shouldAnimate()) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(loop);
    };

    const stop = () => {
      cancelAnimationFrame(rafId);
      rafId = 0;
    };

    const sync = () => (shouldAnimate() ? start() : stop());

    const observer = new ResizeObserver(() => {
      syncMetrics();
      if (reducedMotion) render(performance.now());
      else start();
    });
    observer.observe(canvas);

    const viewObserver = new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? true;
      sync();
    });
    viewObserver.observe(canvas);

    const onVis = () => sync();
    const onFocus = () => {
      focused = true;
      sync();
    };
    const onBlur = () => {
      focused = false;
      sync();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    const themeObserver = new MutationObserver(() => {
      accentColor = readLinerAccent();
      if (reducedMotion) render(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'data-ui-style'],
    });

    if (reducedMotion) render(performance.now());
    else start();

    return () => {
      observer.disconnect();
      viewObserver.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      themeObserver.disconnect();
      stop();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      onPointerEnter={() => {
        hoveredRef.current = true;
      }}
      onPointerLeave={() => {
        hoveredRef.current = false;
      }}
      className={`block h-full w-full select-none ${className}`.trim()}
    />
  );
});

LinerWaveGlyph.displayName = 'LinerWaveGlyph';
export default LinerWaveGlyph;
