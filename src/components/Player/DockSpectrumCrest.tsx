import React, { useEffect, useRef } from 'react';
import { AudioEngine } from '../../services/audioEngine';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';

const BAR_COUNT = 64;

/**
 * DockSpectrumCrest — Espectro de barra continua estilo Liquify Playbar Visualizer.
 *
 * Se apoya suavemente sobre el borde superior del LiquidPlaybackDock (64 bandas
 * redondeadas teñidas con la paleta del álbum). Soporta audio local/micrófono (FFT real)
 * y Spotify Connect (pulso armónico al BPM), con Pause-on-Idle estricto.
 */
export const DockSpectrumCrest: React.FC = React.memo(() => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const trackBpm = usePlayerStore((s) => s.currentTrack?.bpm);
  const effectiveTier = usePlayerStore((s) => s.effectiveTier);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const liquifyPlaybarEq = useAestheticStore((s) => s.liquifyPlaybarEq);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
  const palette = useChameleonPalette();

  const enabled =
    liquifyPlaybarEq &&
    effectiveTier !== 'eco' &&
    !isVideoTheaterOpen &&
    !isCoverFlowOpen &&
    !isYouTubeVideoVisible;
  const bpm = trackBpm && trackBpm > 50 ? trackBpm : 118;

  const stateRef = useRef({
    isPlaying,
    bpm,
    primary: palette.primary,
    secondary: palette.secondary,
    tier: effectiveTier,
  });

  useEffect(() => {
    stateRef.current = {
      isPlaying,
      bpm,
      primary: palette.primary,
      secondary: palette.secondary,
      tier: effectiveTier,
    };
  }, [isPlaying, bpm, palette.primary, palette.secondary, effectiveTier]);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const heights = new Float32Array(BAR_COUNT);
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let running = false;
    let lastPaintMs = 0;
    let cachedGrad: CanvasGradient | null = null;
    let cachedGradKey = '';

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, stateRef.current.tier === 'high' ? 1.75 : 1.25);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      cachedGradKey = '';
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);
    resize();

    const draw = (nowMs: number) => {
      rafId = 0;
      if (document.hidden) {
        running = false;
        return;
      }

      const st = stateRef.current;
      // Presupuesto de 30 FPS para el mini-espectro del dock (evita competir con visualizadores y UI)
      if (nowMs - lastPaintMs < 32) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      lastPaintMs = nowMs;
      const f = AudioEngine.getInstance().getFrequencyData();
      const hasLiveFft = f.raw && f.raw.length > 0 && (f.energy > 0.012 || f.bass > 0.018);
      const nowSec = nowMs * 0.001;
      const beatHz = st.bpm / 60;
      const beatPhase = (nowSec * beatHz) % 1;
      const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.0), 2.3);

      let maxBar = 0;

      for (let i = 0; i < BAR_COUNT; i++) {
        // Perfil simétrico desde el centro (graves al centro, agudos hacia los extremos)
        const norm = Math.abs((i / (BAR_COUNT - 1)) * 2 - 1);
        let target = 0;

        if (st.isPlaying) {
          if (hasLiveFft) {
            const bin = Math.min(f.raw.length - 1, Math.floor(Math.pow(norm, 1.35) * (f.raw.length * 0.55)));
            target = (f.raw[bin] || 0) / 255;
            target = Math.min(1, target * (1.1 - norm * 0.25));
          } else {
            const wave =
              0.42 +
              0.32 * Math.sin(nowSec * (3.6 + norm * 2.4) + i * 0.34) +
              0.26 * Math.cos(nowSec * beatHz * Math.PI * 2 - norm * 3.4);
            const env = (1 - norm * 0.52) * (0.45 + kick * 0.55);
            target = Math.max(0.06, Math.min(0.95, wave * env));
          }
        }

        const k = target > heights[i] ? 0.34 : 0.14;
        heights[i] += (target - heights[i]) * k;
        if (heights[i] > maxBar) maxBar = heights[i];
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (maxBar > 0.006) {
        const gradKey = `${width}|${st.primary}|${st.secondary}`;
        if (!cachedGrad || cachedGradKey !== gradKey) {
          cachedGrad = ctx.createLinearGradient(0, 0, width, 0);
          cachedGrad.addColorStop(0, `${st.secondary}88`);
          cachedGrad.addColorStop(0.25, st.primary);
          cachedGrad.addColorStop(0.5, '#ffffff');
          cachedGrad.addColorStop(0.75, st.primary);
          cachedGrad.addColorStop(1, `${st.secondary}88`);
          cachedGradKey = gradKey;
        }

        const step = width / BAR_COUNT;
        const bw = Math.max(2, step * 0.52);

        ctx.fillStyle = cachedGrad;
        for (let i = 0; i < BAR_COUNT; i++) {
          const val = heights[i];
          if (val < 0.01) continue;
          const bh = Math.max(2, val * (height - 2));
          const x = i * step + (step - bw) * 0.5;
          const y = height - bh;
          ctx.globalAlpha = 0.28 + val * 0.68;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, y, bw, bh, [bw * 0.5, bw * 0.5, 0, 0]);
          } else {
            ctx.rect(x, y, bw, bh);
          }
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Pause-on-Idle estricto: detener RAF al caer todas las barras
      if (!st.isPlaying && maxBar < 0.008) {
        ctx.clearRect(0, 0, width, height);
        running = false;
        return;
      }

      rafId = requestAnimationFrame(draw);
    };

    const start = () => {
      if (running || document.hidden) return;
      running = true;
      rafId = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        running = false;
      } else if (stateRef.current.isPlaying) {
        start();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (isPlaying) start();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      ro?.disconnect();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [enabled, isPlaying]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute -top-[22px] left-6 right-6 h-[22px] w-[calc(100%-3rem)]"
      style={{
        maskImage: 'linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%)',
        WebkitMaskImage: 'linear-gradient(90deg, transparent 0%, #000 10%, #000 90%, transparent 100%)',
      }}
    />
  );
});

DockSpectrumCrest.displayName = 'DockSpectrumCrest';
export default DockSpectrumCrest;
