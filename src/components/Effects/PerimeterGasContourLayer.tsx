import React, { useEffect, useRef } from 'react';
import { AudioEngine } from '../../services/audioEngine';

export interface PerimeterGasSignal {
  bass: number;
  mids: number;
  treble: number;
  energy: number;
}

interface PerimeterGasContourLayerProps {
  active: boolean;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  intensity?: number;
  zIndexClass?: string;
  getSignal?: () => PerimeterGasSignal;
}

interface GasPlume {
  edge: 0 | 1 | 2 | 3; // 0=top, 1=right, 2=bottom, 3=left
  pos: number;         // 0..1 along edge
  speed: number;       // drift speed along edge
  baseRadius: number;  // relative to min(w,h)
  phase: number;
  colorSlot: 0 | 1 | 2;
  opacity: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [56, 189, 248];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function createGasSprite(rgb: [number, number, number]): HTMLCanvasElement {
  const size = 192;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  if (!gctx) return c;

  const half = size / 2;
  const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.72)`);
  grad.addColorStop(0.32, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.36)`);
  grad.addColorStop(0.68, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.11)`);
  grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);
  return c;
}

const PLUME_SEEDS: GasPlume[] = [
  // Top edge plumes
  { edge: 0, pos: 0.14, speed: 0.014, baseRadius: 0.34, phase: 0.2, colorSlot: 0, opacity: 0.55 },
  { edge: 0, pos: 0.48, speed: -0.011, baseRadius: 0.38, phase: 1.5, colorSlot: 1, opacity: 0.48 },
  { edge: 0, pos: 0.84, speed: 0.012, baseRadius: 0.33, phase: 2.9, colorSlot: 2, opacity: 0.42 },
  // Right edge plumes
  { edge: 1, pos: 0.22, speed: 0.016, baseRadius: 0.32, phase: 0.8, colorSlot: 1, opacity: 0.52 },
  { edge: 1, pos: 0.58, speed: -0.013, baseRadius: 0.36, phase: 2.1, colorSlot: 0, opacity: 0.5 },
  { edge: 1, pos: 0.88, speed: 0.011, baseRadius: 0.3, phase: 4.1, colorSlot: 2, opacity: 0.4 },
  // Bottom edge plumes
  { edge: 2, pos: 0.18, speed: -0.015, baseRadius: 0.36, phase: 1.1, colorSlot: 0, opacity: 0.56 },
  { edge: 2, pos: 0.54, speed: 0.013, baseRadius: 0.4, phase: 3.3, colorSlot: 1, opacity: 0.5 },
  { edge: 2, pos: 0.86, speed: -0.012, baseRadius: 0.34, phase: 4.9, colorSlot: 0, opacity: 0.46 },
  // Left edge plumes
  { edge: 3, pos: 0.2, speed: -0.014, baseRadius: 0.34, phase: 0.5, colorSlot: 2, opacity: 0.44 },
  { edge: 3, pos: 0.55, speed: 0.015, baseRadius: 0.37, phase: 2.6, colorSlot: 0, opacity: 0.54 },
  { edge: 3, pos: 0.85, speed: -0.011, baseRadius: 0.32, phase: 5.2, colorSlot: 1, opacity: 0.48 },
];

/**
 * PerimeterGasContourLayer — Gases difuminados reactivos contorneando los 4 bordes de la pantalla.
 *
 * Usa sprites radiales offscreen cacheados (cero allocaciones de gradiente por frame) y
 * composición `screen` sobre un canvas ligero. Respeta Pause-on-Idle estricto.
 */
export const PerimeterGasContourLayer: React.FC<PerimeterGasContourLayerProps> = React.memo(
  ({
    active,
    primaryColor = '#38bdf8',
    secondaryColor = '#fb7185',
    accentColor = '#ffffff',
    intensity = 1,
    zIndexClass = 'z-[16]',
    getSignal,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const propsRef = useRef({ active, primaryColor, secondaryColor, accentColor, intensity, getSignal });
    useEffect(() => {
      propsRef.current = { active, primaryColor, secondaryColor, accentColor, intensity, getSignal };
    }, [active, primaryColor, secondaryColor, accentColor, intensity, getSignal]);

    const spritesRef = useRef<{ key: string; list: HTMLCanvasElement[] }>({ key: '', list: [] });

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let rafId = 0;
      let w = 0;
      let h = 0;
      let lastMs = performance.now();
      let smoothBass = 0;
      let smoothMids = 0;
      let smoothHighs = 0;
      const offsets = PLUME_SEEDS.map((p) => p.pos);

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        // Resolución reducida deliberada (0.5x): los gases difuminados son suaves por naturaleza y esto reduce 4x el fillrate GPU
        w = Math.max(1, Math.round((rect.width || window.innerWidth) * 0.5));
        h = Math.max(1, Math.round((rect.height || window.innerHeight) * 0.5));
        canvas.width = w;
        canvas.height = h;
      };
      resize();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      ro?.observe(canvas);

      const ensureSprites = (p: string, s: string, a: string) => {
        const key = `${p}|${s}|${a}`;
        if (spritesRef.current.key === key && spritesRef.current.list.length === 3) {
          return spritesRef.current.list;
        }
        const list = [
          createGasSprite(hexToRgb(p)),
          createGasSprite(hexToRgb(s)),
          createGasSprite(hexToRgb(a)),
        ];
        spritesRef.current = { key, list };
        return list;
      };

      const renderFrame = (now: number, singleStatic = false) => {
        const dt = Math.min(0.05, (now - lastMs) / 1000);
        lastMs = now;
        const {
          active: isOn,
          primaryColor: pc,
          secondaryColor: sc,
          accentColor: ac,
          intensity: mult,
          getSignal: sigFn,
        } = propsRef.current;

        ctx.clearRect(0, 0, w, h);

        if (!isOn) return;

        const sig = sigFn
          ? sigFn()
          : (() => {
              const f = AudioEngine.getInstance().getFrequencyData();
              return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.energy };
            })();

        smoothBass += (sig.bass - smoothBass) * 0.16;
        smoothMids += (sig.mids - smoothMids) * 0.14;
        smoothHighs += (sig.treble - smoothHighs) * 0.14;

        const sprites = ensureSprites(pc, sc, ac);
        const minDim = Math.min(w, h);
        const t = now * 0.001;
        const motionBoost = 1 + smoothMids * 2.1 + smoothBass * 1.4;

        ctx.save();
        ctx.globalCompositeOperation = 'screen';

        for (let i = 0; i < PLUME_SEEDS.length; i++) {
          const p = PLUME_SEEDS[i];
          if (!singleStatic && !reducedMotion) {
            offsets[i] = (offsets[i] + p.speed * dt * motionBoost + 1) % 1;
          }
          const u = offsets[i];
          const breathe = 0.86 + 0.14 * Math.sin(t * 1.4 + p.phase) + smoothBass * 0.42;
          const rx = minDim * p.baseRadius * breathe * (p.edge === 0 || p.edge === 2 ? 1.55 : 0.88);
          const ry = minDim * p.baseRadius * breathe * (p.edge === 1 || p.edge === 3 ? 1.55 : 0.88);

          // Incursión suave hacia el interior con los graves
          const inset = minDim * (0.02 + smoothBass * 0.085);
          let cx = 0;
          let cy = 0;
          if (p.edge === 0) {
            cx = u * w;
            cy = inset - ry * 0.42;
          } else if (p.edge === 1) {
            cx = w - inset + rx * 0.42;
            cy = u * h;
          } else if (p.edge === 2) {
            cx = u * w;
            cy = h - inset + ry * 0.42;
          } else {
            cx = inset - rx * 0.42;
            cy = u * h;
          }

          const alpha = Math.min(
            0.92,
            p.opacity * mult * (0.48 + smoothBass * 0.55 + smoothHighs * 0.28)
          );
          ctx.globalAlpha = alpha;
          ctx.drawImage(sprites[p.colorSlot], cx - rx, cy - ry, rx * 2, ry * 2);
        }

        ctx.restore();

        if (!singleStatic && !document.hidden && !reducedMotion && propsRef.current.active) {
          rafId = requestAnimationFrame((ts) => renderFrame(ts, false));
        }
      };

      if (active) {
        if (reducedMotion) {
          renderFrame(performance.now(), true);
        } else {
          rafId = requestAnimationFrame((ts) => renderFrame(ts, false));
        }
      } else {
        ctx.clearRect(0, 0, w, h);
      }

      const onVisibility = () => {
        if (document.hidden && rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        } else if (!document.hidden && propsRef.current.active && !reducedMotion && !rafId) {
          lastMs = performance.now();
          rafId = requestAnimationFrame((ts) => renderFrame(ts, false));
        }
      };
      document.addEventListener('visibilitychange', onVisibility);

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVisibility);
        ro?.disconnect();
      };
    }, [active]);

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 w-full h-full ${zIndexClass} transition-opacity duration-700 ${
          active ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ filter: 'blur(26px)', willChange: 'opacity' }}
      />
    );
  }
);

PerimeterGasContourLayer.displayName = 'PerimeterGasContourLayer';

export default PerimeterGasContourLayer;
