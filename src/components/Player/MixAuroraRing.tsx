import React, { useEffect, useRef } from 'react';
import { AudioEngine } from '../../services/audioEngine';
import { backgroundPowerService } from '../../services/backgroundPowerService';

interface MixAuroraRingProps {
  active: boolean;
  primaryColor?: string;
  secondaryColor?: string;
}

/**
 * MixAuroraRing — Aurora reactiva al audio dentro del botón Play (inspirado en Square MixAurora.kt).
 *
 * Tres luces suaves derivadas de la paleta cromática real giran integrando su ángulo
 * fotograma a fotograma con ataque/relajación exponencial (attack 4/s, release 1.1/s)
 * para fluir con la música sin saltos bruscos.
 */
export const MixAuroraRing: React.FC<MixAuroraRingProps> = React.memo(
  ({ active, primaryColor = '#38bdf8', secondaryColor = '#a78bfa' }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      if (!active) return;
      if (
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const size = 48;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = size * dpr;
      canvas.height = size * dpr;

      let rafId = 0;
      let lastTs = 0;
      let elapsed = 0;
      let level = 0.25;
      let turnDeg = 0;

      const colors = [primaryColor, secondaryColor, '#5fe3a1'];

      const tick = (now: number) => {
        if (backgroundPowerService.isSuspended()) {
          lastTs = 0;
          rafId = requestAnimationFrame(tick);
          return;
        }
        const dt = lastTs === 0 ? 0.016 : Math.min(0.05, (now - lastTs) / 1000);
        lastTs = now;
        elapsed += dt;

        // Leer RMS real de Web Audio; si suena iframe/Spotify, pulso orgánico suave
        let heard = 0;
        try {
          heard = Math.min(1, AudioEngine.getInstance().getRealtimeRms() * 3.4);
        } catch {
          heard = 0;
        }
        if (heard < 0.02) {
          heard = 0.24 + 0.14 * Math.abs(Math.sin(elapsed * 2.1));
        }
        const pace = heard > level ? 4.0 : 1.1;
        level += (heard - level) * (1 - Math.exp(-pace * dt));
        turnDeg = (turnDeg + dt * (0.09 + level * 0.08) * 360) % 360;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);

        const cx = size / 2;
        const cy = size / 2;
        const baseRad = (turnDeg * Math.PI) / 180;
        const strength = Math.min(0.52, 0.24 + level * 0.28);

        ctx.globalCompositeOperation = 'source-over';
        const phases = [0, 2.1, 4.2];
        const speeds = [0.6, -0.45, 0.35];

        for (let i = 0; i < 3; i++) {
          const ang = baseRad + elapsed * speeds[i] + phases[i];
          const dist = size * (0.22 + 0.06 * level);
          const lx = cx + Math.cos(ang) * dist;
          const ly = cy + Math.sin(ang) * dist;
          const r = size * (0.44 + 0.1 * level);
          const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
          grad.addColorStop(0, colors[i]);
          grad.addColorStop(1, 'transparent');
          ctx.globalAlpha = strength;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [active, primaryColor, secondaryColor]);

    if (!active) return null;

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full rounded-full pointer-events-none"
      />
    );
  }
);

MixAuroraRing.displayName = 'MixAuroraRing';
