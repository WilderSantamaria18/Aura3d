import React, { useEffect, useRef } from 'react';
import { AudioEngine } from '../../services/audioEngine';
import { hexToRgba } from '../../types/audio';
import type { EdgeLightMode } from '../../stores/aestheticStore';

export interface EdgeLight25LayerProps {
  mode: EdgeLightMode;
  active: boolean;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  /** Cuando se usa en el Landing con el sintetizador demo, recibe un proveedor externo de energía */
  getSignal?: () => { bass: number; mids: number; treble: number; energy: number; raw?: Uint8Array };
  /** Escala de rendimiento ('high' | 'medium' | 'eco') */
  tier?: 'high' | 'medium' | 'eco';
  zIndexClass?: string;
}

const NODE_COUNT = 25;

/**
 * Calcula la posición (x, y) y normal hacia el interior para un parámetro normalizado t ∈ [0, 1)
 * recorriendo el perímetro de la pantalla en sentido horario (empezando por el borde inferior centro).
 */
function samplePerimeter(t: number, w: number, h: number): { x: number; y: number; nx: number; ny: number } {
  const perimeter = 2 * (w + h);
  let d = (((t % 1) + 1) % 1) * perimeter;

  // 0: Borde superior (izq -> der)
  if (d < w) return { x: d, y: 0, nx: 0, ny: 1 };
  d -= w;
  // 1: Borde derecho (arriba -> abajo)
  if (d < h) return { x: w, y: d, nx: -1, ny: 0 };
  d -= h;
  // 2: Borde inferior (der -> izq)
  if (d < w) return { x: w - d, y: h, nx: 0, ny: -1 };
  d -= w;
  // 3: Borde izquierdo (abajo -> arriba)
  return { x: 0, y: h - d, nx: 1, ny: 0 };
}

/**
 * EdgeLight25Layer — Motor de Iluminación Perimetral Reactiva de 25 Nodos (estilo iBaila)
 *
 * Características:
 * - 25 nodos ópticos independientes distribuidos en los 4 bordes de la pantalla.
 * - Colores heredados en vivo de la paleta camaleónica de la carátula.
 * - Pause-on-Idle estricto: cuando `active === false` y la energía decae a cero,
 *   cancela por completo `requestAnimationFrame` (0% CPU/GPU).
 * - Se detiene automáticamente si la pestaña queda oculta (`document.hidden`).
 */
export const EdgeLight25Layer: React.FC<EdgeLight25LayerProps> = ({
  mode,
  active,
  primaryColor,
  secondaryColor,
  accentColor,
  getSignal,
  tier = 'high',
  zIndexClass = 'z-[2]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    mode,
    active,
    primaryColor,
    secondaryColor,
    accentColor,
    getSignal,
    tier,
  });
  useEffect(() => {
    propsRef.current = { mode, active, primaryColor, secondaryColor, accentColor, getSignal, tier };
  }, [mode, active, primaryColor, secondaryColor, accentColor, getSignal, tier]);

  useEffect(() => {
    if (mode === 'off') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let scale = tier === 'eco' ? 0.35 : tier === 'medium' ? 0.5 : 0.65;

    const resize = () => {
      scale = propsRef.current.tier === 'eco' ? 0.35 : propsRef.current.tier === 'medium' ? 0.5 : 0.65;
      width = Math.max(1, Math.floor(window.innerWidth * scale));
      height = Math.max(1, Math.floor(window.innerHeight * scale));
      canvas.width = width;
      canvas.height = height;
    };
    resize();

    const nodeLevels = new Float32Array(NODE_COUNT);
    let orbitPhase = 0;
    let globalFade = active ? 0.15 : 0;
    let rafId = 0;
    let isRunning = false;
    let lastTime = performance.now();

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      isRunning = false;
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (document.hidden) {
        isRunning = false;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const cur = propsRef.current;
      const targetFade = cur.active ? 1 : 0;
      globalFade += (targetFade - globalFade) * Math.min(1, dt * (cur.active ? 5.5 : 4.2));

      // Leer señal de audio si está activo
      let bass = 0;
      let mids = 0;
      let treble = 0;
      let energy = 0;
      let raw: Uint8Array | undefined;

      if (cur.active) {
        if (cur.getSignal) {
          const sig = cur.getSignal();
          bass = sig.bass;
          mids = sig.mids;
          treble = sig.treble;
          energy = sig.energy;
          raw = sig.raw;
        } else {
          const freq = AudioEngine.getInstance().getFrequencyData();
          bass = freq.bass || 0;
          mids = freq.mids || 0;
          treble = freq.highs || 0;
          energy = freq.energy || 0;
          raw = freq.raw;
        }
      }

      // Actualizar suavizado de los 25 nodos
      let maxNode = 0;
      for (let i = 0; i < NODE_COUNT; i++) {
        let target = 0;
        if (cur.active) {
          if (raw && raw.length > 0) {
            const frac = i / NODE_COUNT;
            // Distribución logarítmica simétrica: graves en nodos centrales inferiores, agudos en esquinas
            const binIdx = Math.min(
              raw.length - 1,
              Math.floor(Math.pow(frac, 1.35) * raw.length * 0.65)
            );
            target = (raw[binIdx] / 255) * 0.85 + bass * 0.25;
          } else {
            const wave = 0.5 + 0.5 * Math.sin(now * 0.0028 + i * 0.65);
            const band = i % 3 === 0 ? bass : i % 3 === 1 ? mids : treble;
            target = band * 0.78 + energy * 0.22 + wave * 0.14 * energy;
          }
          if (cur.mode === 'pulse') {
            target = bass * 0.7 + energy * 0.3;
          }
        }
        const rate = target > nodeLevels[i] ? 14 : 4.5;
        nodeLevels[i] += (target - nodeLevels[i]) * Math.min(1, dt * rate);
        if (nodeLevels[i] > maxNode) maxNode = nodeLevels[i];
      }

      // Pause-on-Idle real: si se detuvo la música y la luz ya se apagó, limpiar y detener RAF
      if (!cur.active && globalFade < 0.006 && maxNode < 0.006) {
        ctx.clearRect(0, 0, width, height);
        isRunning = false;
        return;
      }

      if (!prefersReduced) {
        const speed = cur.mode === 'orbit' ? 0.085 + energy * 0.16 : 0.014 + bass * 0.025;
        orbitPhase = (orbitPhase + dt * speed) % 1;
      }

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const colors = [cur.primaryColor, cur.secondaryColor, cur.accentColor];
      const baseRadius = Math.min(width, height) * (cur.mode === 'pulse' ? 0.26 : 0.21);

      for (let i = 0; i < NODE_COUNT; i++) {
        const t = (i / NODE_COUNT + orbitPhase) % 1;
        const pt = samplePerimeter(t, width, height);
        const level = nodeLevels[i];
        const intensity = Math.min(1, (0.18 + level * 0.92) * globalFade);
        if (intensity <= 0.01) continue;

        const radius = baseRadius * (0.72 + level * 0.85);
        const cx = pt.x + pt.nx * (radius * 0.06);
        const cy = pt.y + pt.ny * (radius * 0.06);
        const col = colors[i % colors.length];

        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        grad.addColorStop(0, hexToRgba(col, Math.min(0.68, intensity * 0.62)));
        grad.addColorStop(0.42, hexToRgba(col, intensity * 0.22));
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Filo óptico especular de 1.5px a lo largo del perímetro (firma limpia tipo iBaila)
      if (globalFade > 0.05) {
        const edgeGrad = ctx.createLinearGradient(0, 0, width, height);
        edgeGrad.addColorStop(0, hexToRgba(cur.primaryColor, 0.55 * globalFade));
        edgeGrad.addColorStop(0.5, hexToRgba(cur.accentColor, 0.45 * globalFade));
        edgeGrad.addColorStop(1, hexToRgba(cur.secondaryColor, 0.55 * globalFade));
        ctx.strokeStyle = edgeGrad;
        ctx.lineWidth = Math.max(1.5, 2.5 * scale);
        ctx.strokeRect(1, 1, width - 2, height - 2);
      }

      ctx.restore();
      rafId = requestAnimationFrame(drawFrame);
    };

    const ensureRunning = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(drawFrame);
    };

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else if (propsRef.current.active) ensureRunning();
    };

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    if (active) ensureRunning();

    return () => {
      stopLoop();
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [mode, active, tier]);

  if (mode === 'off') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`fixed inset-0 w-full h-full pointer-events-none select-none ${zIndexClass}`}
      style={{ mixBlendMode: 'screen' }}
    />
  );
};

export default EdgeLight25Layer;
