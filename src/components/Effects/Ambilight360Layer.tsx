import React, { useEffect, useRef, useState } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { AudioEngine } from '../../services/audioEngine';
import { createHybridAudioEnergySampler } from '../../services/hybridAudioEnergy';
import { glassAppearanceService } from '../../services/glassAppearanceService';

interface PlumeSeed {
  edge: 0 | 1 | 2 | 3; // 0=top, 1=right, 2=bottom, 3=left
  pos: number;
  speed: number;
  baseRadius: number;
  phase: number;
  colorSlot: 0 | 1 | 2;
  opacity: number;
}

const PLUME_SEEDS: readonly PlumeSeed[] = [
  // Top
  { edge: 0, pos: 0.14, speed: 0.012, baseRadius: 0.34, phase: 0.2, colorSlot: 0, opacity: 0.56 },
  { edge: 0, pos: 0.50, speed: -0.010, baseRadius: 0.38, phase: 1.6, colorSlot: 1, opacity: 0.48 },
  { edge: 0, pos: 0.86, speed: 0.011, baseRadius: 0.32, phase: 3.1, colorSlot: 2, opacity: 0.42 },
  // Right
  { edge: 1, pos: 0.22, speed: 0.014, baseRadius: 0.31, phase: 0.9, colorSlot: 1, opacity: 0.50 },
  { edge: 1, pos: 0.58, speed: -0.012, baseRadius: 0.36, phase: 2.3, colorSlot: 0, opacity: 0.52 },
  { edge: 1, pos: 0.88, speed: 0.010, baseRadius: 0.29, phase: 4.1, colorSlot: 2, opacity: 0.40 },
  // Bottom
  { edge: 2, pos: 0.16, speed: -0.013, baseRadius: 0.36, phase: 1.2, colorSlot: 0, opacity: 0.56 },
  { edge: 2, pos: 0.52, speed: 0.011, baseRadius: 0.40, phase: 3.4, colorSlot: 1, opacity: 0.50 },
  { edge: 2, pos: 0.86, speed: -0.011, baseRadius: 0.33, phase: 4.9, colorSlot: 2, opacity: 0.44 },
  // Left
  { edge: 3, pos: 0.18, speed: -0.013, baseRadius: 0.32, phase: 0.5, colorSlot: 2, opacity: 0.44 },
  { edge: 3, pos: 0.54, speed: 0.014, baseRadius: 0.37, phase: 2.7, colorSlot: 0, opacity: 0.54 },
  { edge: 3, pos: 0.86, speed: -0.010, baseRadius: 0.30, phase: 5.2, colorSlot: 1, opacity: 0.46 },
];

const PULSE_ANCHORS: ReadonlyArray<{ x: number; y: number; rx: number; ry: number; slot: 0 | 1 | 2; phase: number }> = [
  { x: 0.5, y: 0.0, rx: 0.62, ry: 0.24, slot: 0, phase: 0.0 },
  { x: 1.0, y: 0.5, rx: 0.24, ry: 0.60, slot: 1, phase: 1.57 },
  { x: 0.5, y: 1.0, rx: 0.62, ry: 0.25, slot: 0, phase: 3.14 },
  { x: 0.0, y: 0.5, rx: 0.24, ry: 0.60, slot: 2, phase: 4.71 },
  { x: 0.02, y: 0.02, rx: 0.34, ry: 0.34, slot: 2, phase: 0.8 },
  { x: 0.98, y: 0.02, rx: 0.34, ry: 0.34, slot: 0, phase: 2.2 },
  { x: 0.98, y: 0.98, rx: 0.34, ry: 0.34, slot: 1, phase: 3.9 },
  { x: 0.02, y: 0.98, rx: 0.34, ry: 0.34, slot: 0, phase: 5.3 },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [120, 195, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function createLiquidSprite(rgb: [number, number, number]): HTMLCanvasElement {
  const size = 192;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  if (!gctx) return c;

  const half = size / 2;
  const grad = gctx.createRadialGradient(half, half, 0, half, half, half);
  // Perfil óptico suave Liquid Glass: núcleo sedoso con caída exponencial sin anillos duros
  grad.addColorStop(0, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.62)`);
  grad.addColorStop(0.28, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.34)`);
  grad.addColorStop(0.62, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.10)`);
  grad.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  gctx.fillStyle = grad;
  gctx.fillRect(0, 0, size, size);
  return c;
}

/** Mapea una fracción normalizada u ∈ [0,1) a coordenadas (x,y) del perímetro. */
function perimeterPoint(u: number, w: number, h: number): [number, number, number] {
  const wrapped = ((u % 1) + 1) % 1;
  const perim = 2 * (w + h);
  const d = wrapped * perim;
  if (d <= w) return [d, 0, 0];
  if (d <= w + h) return [w, d - w, 1];
  if (d <= 2 * w + h) return [w - (d - (w + h)), h, 2];
  return [0, h - (d - (2 * w + h)), 3];
}

function drawEllipticalSprite(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha: number
) {
  if (alpha <= 0.004 || rx <= 1 || ry <= 1) return;
  ctx.globalAlpha = Math.min(0.95, alpha);
  ctx.drawImage(sprite, cx - rx, cy - ry, rx * 2, ry * 2);
}

/**
 * Ambilight360Layer — Capa única unificada de iluminación perimetral Liquid Glass.
 *
 * - Corre en un único canvas a 0.5× resolución (escalado suave CSS) y un solo bucle `rAF`.
 * - Se eleva por encima de fondos opacos de visualizadores (`pointer-events-none`,
 *   `mix-blend-mode: screen`) para funcionar en Void, Liquid Cover, Letras y Cover Flow.
 * - Se oculta limpiamente en modo Vídeo HD o cuando `edgeLightMode === 'off'`.
 * - Reacciona tanto a FFT real (audio local) como a pulso híbrido por BPM (YouTube/Spotify),
 *   pausando el bucle cuando la pestaña está oculta o en reposo.
 */
export const Ambilight360Layer: React.FC = () => {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const performanceTier = usePlayerStore((s) => s.performanceTier);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const trackBpm = usePlayerStore((s) => s.currentTrack?.bpm ?? null);

  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);

  const palette = useChameleonPalette();
  const [isLiteMode, setIsLiteMode] = useState(() => glassAppearanceService.get().liteMode);
  const [prefersReduced, setPrefersReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(
    () =>
      glassAppearanceService.subscribe(() => {
        setIsLiteMode(glassAppearanceService.get().liteMode);
      }),
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const shouldRender =
    hasStarted &&
    edgeLightMode !== 'off' &&
    !isYouTubeVideoVisible &&
    !isVideoTheaterOpen;

  const useStaticCssFallback = isLiteMode || prefersReduced;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<{
    isPlaying: boolean;
    mode: EdgeLightMode;
    primary: string;
    secondary: string;
    accent: string;
    tier: 'eco' | 'medium' | 'high';
    bpm: number | null;
  }>({
    isPlaying,
    mode: edgeLightMode,
    primary: palette.primary,
    secondary: palette.secondary,
    accent: palette.accent,
    tier: performanceTier,
    bpm: trackBpm,
  });

  stateRef.current = {
    isPlaying,
    mode: edgeLightMode,
    primary: palette.primary,
    secondary: palette.secondary,
    accent: palette.accent,
    tier: performanceTier,
    bpm: trackBpm,
  };

  const spritesRef = useRef<{ key: string; list: HTMLCanvasElement[] }>({ key: '', list: [] });
  const resumeLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (shouldRender && isPlaying) {
      resumeLoopRef.current?.();
    }
  }, [shouldRender, isPlaying, edgeLightMode, palette.primary, palette.secondary]);

  useEffect(() => {
    if (!shouldRender || useStaticCssFallback) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const energySampler = createHybridAudioEnergySampler();
    const plumeOffsets = PLUME_SEEDS.map((p) => p.pos);

    let rafId = 0;
    let running = false;
    let w = 0;
    let h = 0;
    let lastMs = performance.now();
    let lastDrawMs = 0;
    let orbitPhaseA = 0.08;
    let orbitPhaseB = 0.58;
    let breathTime = 0;
    let idleRestOpacity = 0.24;

    const ensureSprites = (primary: string, secondary: string, accent: string): HTMLCanvasElement[] => {
      const key = `${primary}|${secondary}|${accent}`;
      if (spritesRef.current.key !== key || spritesRef.current.list.length < 4) {
        const pRgb = hexToRgb(primary);
        const sRgb = hexToRgb(secondary);
        const aRgb = hexToRgb(accent);
        // Deriva únicamente de la portada activa + blanco especular (sin forzar arcoíris)
        spritesRef.current = {
          key,
          list: [
            createLiquidSprite(pRgb),
            createLiquidSprite(sRgb),
            createLiquidSprite(aRgb),
            createLiquidSprite([255, 255, 255]),
          ],
        };
      }
      return spritesRef.current.list;
    };

    const resize = () => {
      // Resolución 0.5× suavizada por GPU/CSS: halos ópticos ultra suaves con 4× menos píxeles
      w = Math.max(320, Math.round(window.innerWidth * 0.5));
      h = Math.max(180, Math.round(window.innerHeight * 0.5));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (typeof document !== 'undefined' && document.hidden) {
        running = false;
        return;
      }

      const cur = stateRef.current;
      // 30 FPS estables para halos perimetrales difusos (mitad de coste CPU/GPU, visualmente idéntico)
      const minFrameMs = cur.tier === 'eco' ? 42 : 32;
      if (now - lastDrawMs < minFrameMs && cur.isPlaying) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      lastDrawMs = now;

      const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) * 0.001));
      lastMs = now;

      let fftInput = null;
      if (cur.isPlaying) {
        try {
          fftInput = AudioEngine.getInstance().getFrequencyData();
        } catch {
          fftInput = null;
        }
      }

      const sig = energySampler.sample({
        isPlaying: cur.isPlaying,
        bpm: cur.bpm,
        nowMs: now,
        dtSec: dt,
        fftInput,
      });

      const sprites = ensureSprites(cur.primary, cur.secondary, cur.accent);
      const minDim = Math.min(w, h);
      const tierGain = cur.tier === 'eco' ? 0.72 : cur.tier === 'medium' ? 0.88 : 1.0;

      // Suavizado de presencia al pasar entre reproducción y pausa (mantiene un velo cristalino mínimo)
      const targetPresence = cur.isPlaying ? 1 : 0.28;
      idleRestOpacity += (targetPresence - idleRestOpacity) * (1 - Math.exp(-dt * 3.5));

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      breathTime += dt * (0.7 + sig.energy * 1.15);

      if (cur.mode === 'perimeter25') {
        // 1. Penachos perimetrales orgánicos Liquid Glass alrededor de los 4 bordes
        for (let i = 0; i < PLUME_SEEDS.length; i++) {
          const seed = PLUME_SEEDS[i];
          const bandEnergy =
            seed.colorSlot === 0 ? sig.bass : seed.colorSlot === 1 ? sig.mids : sig.treble;
          const speedBoost = cur.isPlaying ? 1 + sig.energy * 2.2 : 0.16;
          plumeOffsets[i] = (plumeOffsets[i] + seed.speed * speedBoost * dt + 1) % 1;

          const sway = Math.sin(breathTime * 0.9 + seed.phase) * 0.025;
          const p = Math.min(0.96, Math.max(0.04, plumeOffsets[i] + sway));
          const inset = minDim * (0.012 + bandEnergy * 0.036);

          let cx = 0;
          let cy = 0;
          const isHorizontal = seed.edge === 0 || seed.edge === 2;
          if (seed.edge === 0) {
            cx = p * w;
            cy = inset;
          } else if (seed.edge === 1) {
            cx = w - inset;
            cy = p * h;
          } else if (seed.edge === 2) {
            cx = p * w;
            cy = h - inset;
          } else {
            cx = inset;
            cy = p * h;
          }

          const breath = 0.88 + 0.14 * Math.sin(breathTime * 1.2 + seed.phase);
          const baseR = minDim * seed.baseRadius * breath * (0.86 + bandEnergy * 0.56);
          const rx = isHorizontal ? baseR * 1.48 : baseR * 0.62;
          const ry = isHorizontal ? baseR * 0.58 : baseR * 1.48;

          const alpha =
            seed.opacity *
            (0.28 + bandEnergy * 0.68) *
            idleRestOpacity *
            tierGain;

          drawEllipticalSprite(ctx, sprites[seed.colorSlot], cx, cy, rx, ry, alpha);
        }

        // 2. Destellos refractivos sutiles en esquinas (profundidad óptica de cristal, sin líneas rígidas)
        const cornerRadius = minDim * (0.28 + sig.bass * 0.18);
        const cornerAlpha = (0.16 + sig.energy * 0.34) * idleRestOpacity * tierGain;
        drawEllipticalSprite(ctx, sprites[0], 0, 0, cornerRadius, cornerRadius, cornerAlpha);
        drawEllipticalSprite(ctx, sprites[1], w, 0, cornerRadius, cornerRadius, cornerAlpha * 0.9);
        drawEllipticalSprite(ctx, sprites[2], w, h, cornerRadius, cornerRadius, cornerAlpha * 0.85);
        drawEllipticalSprite(ctx, sprites[0], 0, h, cornerRadius, cornerRadius, cornerAlpha * 0.9);
      } else if (cur.mode === 'orbit') {
        // Órbita Refractiva: dos cáusticas luminosas contrarrotantes con estela aterciopelada
        const speedA = cur.isPlaying ? 0.055 + sig.energy * 0.095 : 0.012;
        const speedB = cur.isPlaying ? 0.042 + sig.mids * 0.075 : 0.009;
        orbitPhaseA = (orbitPhaseA + dt * speedA) % 1;
        orbitPhaseB = (orbitPhaseB - dt * speedB + 1) % 1;

        const drawCausticTrail = (headU: number, dir: 1 | -1, slot: 0 | 1 | 2, energy: number) => {
          const trailSteps = cur.tier === 'eco' ? 5 : 8;
          for (let s = trailSteps - 1; s >= 0; s--) {
            const frac = s / trailSteps;
            const u = headU - dir * frac * 0.16;
            const [x, y, edge] = perimeterPoint(u, w, h);
            const horiz = edge === 0 || edge === 2;
            const radius = minDim * (0.34 - frac * 0.14) * (0.88 + energy * 0.55);
            const rx = horiz ? radius * 1.65 : radius * 0.62;
            const ry = horiz ? radius * 0.58 : radius * 1.65;
            const alpha = (1 - frac) * (0.22 + energy * 0.56) * idleRestOpacity * tierGain;
            drawEllipticalSprite(ctx, sprites[slot], x, y, rx, ry, alpha);
          }

          // Núcleo especular translúcido en la cabeza de la cáustica
          const [hx, hy, hedge] = perimeterPoint(headU, w, h);
          const hHoriz = hedge === 0 || hedge === 2;
          const coreR = minDim * (0.14 + sig.treble * 0.08);
          drawEllipticalSprite(
            ctx,
            sprites[3],
            hx,
            hy,
            hHoriz ? coreR * 1.5 : coreR * 0.5,
            hHoriz ? coreR * 0.45 : coreR * 1.5,
            (0.14 + sig.treble * 0.28) * idleRestOpacity * tierGain
          );
        };

        drawCausticTrail(orbitPhaseA, 1, 0, sig.bass);
        drawCausticTrail(orbitPhaseB, -1, 1, sig.mids);
      } else if (cur.mode === 'pulse') {
        // Pulso Ambiental: respiración cromática envolvente anclada a los 4 bordes y esquinas
        const pulseScale = 0.84 + sig.bass * 0.48 + Math.sin(breathTime * 1.1) * 0.06;
        const baseAlpha = (0.20 + sig.energy * 0.56) * idleRestOpacity * tierGain;

        for (let i = 0; i < PULSE_ANCHORS.length; i++) {
          const anchor = PULSE_ANCHORS[i];
          const localWave = 0.92 + 0.10 * Math.sin(breathTime * 1.4 + anchor.phase);
          const isCorner = i >= 4;
          const band = isCorner ? sig.treble : i % 2 === 0 ? sig.bass : sig.mids;
          const rx = anchor.rx * w * pulseScale * localWave;
          const ry = anchor.ry * h * pulseScale * localWave;
          const alpha = baseAlpha * (isCorner ? 0.62 + band * 0.35 : 0.78 + band * 0.42);
          drawEllipticalSprite(ctx, sprites[anchor.slot], anchor.x * w, anchor.y * h, rx, ry, alpha);
        }
      }

      // 3. Bisel exterior ultrafino en plata/blanco líquido (sin arcoíris)
      const bevelAngle = breathTime * 0.24;
      const bx0 = w * 0.5 + Math.cos(bevelAngle) * w * 0.65;
      const by0 = h * 0.5 + Math.sin(bevelAngle) * h * 0.65;
      const bx1 = w - bx0;
      const by1 = h - by0;
      const bevelGrad = ctx.createLinearGradient(bx0, by0, bx1, by1);
      bevelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
      bevelGrad.addColorStop(0.32, 'rgba(218, 226, 240, 0.28)');
      bevelGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)');
      bevelGrad.addColorStop(0.82, 'rgba(225, 232, 244, 0.34)');
      bevelGrad.addColorStop(1, 'rgba(255, 255, 255, 0.68)');
      ctx.globalAlpha = Math.min(0.75, (0.28 + sig.energy * 0.38) * idleRestOpacity * tierGain);
      ctx.strokeStyle = bevelGrad;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(0.65, 0.65, w - 1.3, h - 1.3);

      ctx.restore();

      // Pausa inteligente en reposo absoluto para 0 % consumo GPU en pausa
      const settled = !cur.isPlaying && sig.energy < 0.004 && Math.abs(idleRestOpacity - 0.28) < 0.015;
      if (settled) {
        running = false;
        return;
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    const startLoop = () => {
      if (running) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      running = true;
      lastMs = performance.now();
      rafId = requestAnimationFrame(renderFrame);
    };

    const stopLoop = () => {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    resumeLoopRef.current = startLoop;
    resize();
    startLoop();

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      resumeLoopRef.current = null;
      stopLoop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibility);
      energySampler.reset();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [shouldRender, useStaticCssFallback]);

  if (!shouldRender) return null;

  // Encima de fondos opacos de visualizadores (z-[10]) pero debajo de controles/modales (z-[62]+);
  // en Cover Flow (z-[70]) sube a z-[71] como velo no interactivo (`pointer-events-none`)
  const zClass = isCoverFlowOpen ? 'z-[71]' : 'z-[15]';

  return (
    <div
      aria-hidden="true"
      data-testid="ambilight-360-layer"
      data-mode={edgeLightMode}
      className={`fixed inset-0 pointer-events-none select-none overflow-hidden ${zClass}`}
    >
      {useStaticCssFallback ? (
        <div className="aura-prismatic-static-border fixed inset-0 pointer-events-none" />
      ) : (
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          style={{
            mixBlendMode: 'screen',
            transform: 'translateZ(0)',
          }}
        />
      )}
    </div>
  );
};

export default Ambilight360Layer;
