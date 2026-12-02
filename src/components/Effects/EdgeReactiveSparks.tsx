import React, { useRef, useEffect } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { AudioEngine } from '../../services/audioEngine';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';

interface SparkParticle {
  active: boolean;
  edge: 0 | 1 | 2 | 3; // 0: Top, 1: Right, 2: Bottom, 3: Left
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  thickness: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  sparkleSpeed: number;
}

const MAX_PARTICLES_HIGH = 120;
const MAX_PARTICLES_LOW = 45;

/**
 * EdgeReactiveSparks — Partículas Reactivas Perimetrales
 *
 * Emits vibrant electric micro-sparks along the screen perimeter synchronized
 * with audio bass kicks, drops, and liquid album color transitions.
 */
export const EdgeReactiveSparks: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const performanceTier = usePlayerStore((s) => s.performanceTier);
  const palette = useChameleonPalette();

  const prevTrackIdRef = useRef<string | null>(null);
  const prevBassRef = useRef<number>(0);
  const lastKickTimeRef = useRef<number>(0);

  const isPlayingRef = useRef(isPlaying);
  const paletteRef = useRef(palette);
  const currentTrackIdRef = useRef(currentTrack?.id);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
    paletteRef.current = palette;
    currentTrackIdRef.current = currentTrack?.id;
  }, [isPlaying, palette, currentTrack?.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize, { passive: true });

    const maxParticles = performanceTier === 'eco' ? MAX_PARTICLES_LOW : MAX_PARTICLES_HIGH;
    const pool: SparkParticle[] = Array.from({ length: maxParticles }, () => ({
      active: false,
      edge: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      length: 8,
      thickness: 1.5,
      color: '#00e5ff',
      alpha: 1,
      life: 0,
      maxLife: 60,
      sparkleSpeed: 0.1,
    }));

    const spawnSpark = (edge?: 0 | 1 | 2 | 3, speedMult = 1, customColor?: string) => {
      const p = pool.find((particle) => !particle.active);
      if (!p) return;

      const pal = paletteRef.current;
      const colors = [pal.primary, pal.secondary, pal.accent, '#ffffff'];
      const chosenEdge = edge !== undefined ? edge : ((Math.floor(Math.random() * 4)) as 0 | 1 | 2 | 3);
      p.active = true;
      p.edge = chosenEdge;
      p.color = customColor || colors[Math.floor(Math.random() * colors.length)];
      p.maxLife = 30 + Math.random() * 45;
      p.life = 0;
      p.alpha = 0.8 + Math.random() * 0.2;
      p.thickness = 1 + Math.random() * 2;
      p.length = (6 + Math.random() * 18) * speedMult;
      p.sparkleSpeed = 0.08 + Math.random() * 0.15;

      const baseSpeed = (2 + Math.random() * 5) * speedMult;
      const direction = Math.random() > 0.5 ? 1 : -1;

      switch (chosenEdge) {
        case 0: // Top
          p.x = Math.random() * width;
          p.y = Math.random() * 4;
          p.vx = baseSpeed * direction;
          p.vy = (Math.random() - 0.2) * 0.8;
          break;
        case 1: // Right
          p.x = width - Math.random() * 4;
          p.y = Math.random() * height;
          p.vx = -(Math.random() - 0.2) * 0.8;
          p.vy = baseSpeed * direction;
          break;
        case 2: // Bottom
          p.x = Math.random() * width;
          p.y = height - Math.random() * 4;
          p.vx = baseSpeed * direction;
          p.vy = -(Math.random() - 0.2) * 0.8;
          break;
        case 3: // Left
          p.x = Math.random() * 4;
          p.y = Math.random() * height;
          p.vx = (Math.random() - 0.2) * 0.8;
          p.vy = baseSpeed * direction;
          break;
      }
    };

    const triggerBurst = (count: number, speedMult = 1.6) => {
      for (let i = 0; i < count; i++) {
        spawnSpark(undefined, speedMult);
      }
    };

    let rafId = 0;
    let isRunning = false;
    let smoothBass = 0;

    const render = (now: number) => {
      rafId = 0;
      if (document.hidden) {
        isRunning = false;
        return;
      }
      ctx.clearRect(0, 0, width, height);

      // Check track change burst
      const curTrackId = currentTrackIdRef.current;
      if (prevTrackIdRef.current && prevTrackIdRef.current !== curTrackId) {
        triggerBurst(Math.floor(maxParticles * 0.6), 2.2);
      }
      prevTrackIdRef.current = curTrackId || null;

      // Check audio kicks
      if (isPlayingRef.current) {
        const freq = AudioEngine.getInstance().getFrequencyData();
        const rawBass = freq.bass || 0;
        smoothBass += (rawBass - smoothBass) * 0.2;

        const bassSpike = rawBass - prevBassRef.current;
        prevBassRef.current = rawBass;

        // Kick onset detection (> 0.42 bass level with sharp rising edge)
        if (rawBass > 0.42 && bassSpike > 0.14 && now - lastKickTimeRef.current > 180) {
          lastKickTimeRef.current = now;
          const kickCount = Math.min(24, Math.floor(rawBass * 28));
          // Emit concentrated sparks on bottom and perimeter
          for (let k = 0; k < kickCount; k++) {
            const edge = Math.random() < 0.6 ? 2 : ((Math.floor(Math.random() * 4)) as 0 | 1 | 2 | 3);
            spawnSpark(edge, 1.4 + rawBass * 1.2);
          }
        }

        // Ambient intermittent perimeter crawlers
        if (Math.random() < 0.25 + smoothBass * 0.4) {
          spawnSpark();
        }
      }

      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      let aliveCount = 0;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        if (!p.active) continue;
        aliveCount++;

        p.life++;
        if (p.life >= p.maxLife) {
          p.active = false;
          continue;
        }

        p.x += p.vx;
        p.y += p.vy;

        // Constrain near edge
        if (p.edge === 0) p.y = Math.max(0, Math.min(10, p.y));
        if (p.edge === 1) p.x = Math.max(width - 10, Math.min(width, p.x));
        if (p.edge === 2) p.y = Math.max(height - 10, Math.min(height, p.y));
        if (p.edge === 3) p.x = Math.max(0, Math.min(10, p.x));

        // Wrap around corners
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;

        const progress = p.life / p.maxLife;
        const fade = progress < 0.2 ? progress / 0.2 : 1 - (progress - 0.2) / 0.8;
        const currentAlpha = Math.max(0, Math.min(1, p.alpha * fade));

        // Draw electric streak
        const headX = p.x;
        const headY = p.y;
        const tailX = p.x - (p.vx > 0 ? p.length : -p.length);
        const tailY = p.y - (p.vy > 0 ? p.length : -p.length);

        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.thickness;
        ctx.lineCap = 'round';
        ctx.globalAlpha = currentAlpha * 0.85;

        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(headX, headY);
        ctx.stroke();

        // High-performance double-disc glowing spark head (avoids CPU shadowBlur)
        ctx.fillStyle = p.color;
        ctx.globalAlpha = currentAlpha * 0.45;
        ctx.beginPath();
        ctx.arc(headX, headY, p.thickness * 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = currentAlpha;
        ctx.beginPath();
        ctx.arc(headX, headY, p.thickness * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Pause-on-Idle real: sin música y sin partículas vivas, detiene el bucle RAF
      if (!isPlayingRef.current && aliveCount === 0) {
        isRunning = false;
        return;
      }

      rafId = requestAnimationFrame(render);
    };

    const startIfNeeded = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      rafId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        isRunning = false;
      } else if (isPlayingRef.current) {
        startIfNeeded();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (isPlaying) startIfNeeded();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [performanceTier, isPlaying]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none select-none z-[3] overflow-hidden"
      style={{ mixBlendMode: 'screen' }}
    />
  );
};

export default EdgeReactiveSparks;
