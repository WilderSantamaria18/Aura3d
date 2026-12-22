import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, Music } from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { backgroundPowerService } from '../../services/backgroundPowerService';
import type { ChameleonPalette } from '../../services/chameleonPaletteService';
import { getFallbackCoverUrl } from '../../utils/coverUrlUpgrade';
import { IOS_SPRING } from '../../motion/iosSprings';

interface HolographicAlbumSleeveProps {
  coverUrl?: string;
  title: string;
  artist: string;
  isPlaying: boolean;
  accentColor: string;
  palette: ChameleonPalette;
  isVideoTrack?: boolean;
  videoReady?: boolean;
  onShowVideo?: () => void;
  size?: 'normal' | 'large' | 'stage';
}

export function computeTiltCoordinates(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  const rawX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const rawY = ((clientY - rect.top) / rect.height) * 2 - 1;
  return {
    x: Math.max(-1, Math.min(1, rawX)),
    y: Math.max(-1, Math.min(1, rawY)),
  };
}

export function computeSleeveRotations(tilt: { x: number; y: number }): {
  rotX: number;
  rotY: number;
  shadowX: number;
  shadowY: number;
  sheenAngle: number;
} {
  return {
    rotX: -tilt.y * 14,
    rotY: tilt.x * 14,
    shadowX: -tilt.x * 16,
    shadowY: -tilt.y * 16 + 18,
    sheenAngle: 120 + tilt.x * 35 + tilt.y * 20,
  };
}

export function advanceVinylAngle(currentAngle: number, deltaMs: number, rpm = 33.3): number {
  const degPerSec = (rpm * 360) / 60;
  return (currentAngle + (degPerSec * Math.max(0, deltaMs)) / 1000) % 360;
}

/**
 * HolographicAlbumSleeve — Funda de Álbum 3D Holográfica Liquid Glass
 *
 * Implements physical 3D perspective tilt with mouse physics, dynamic polarized
 * specular sheen, and bass-reactive chameleon ambient aura (clean cover without vinyl).
 */
export const HolographicAlbumSleeve: React.FC<HolographicAlbumSleeveProps> = ({
  coverUrl,
  title,
  isPlaying,
  accentColor,
  palette,
  isVideoTrack,
  videoReady = true,
  onShowVideo,
  size = 'normal',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const auraRef = useRef<HTMLDivElement>(null);
  const sleeveRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);

  const [isHovered, setIsHovered] = useState(false);

  // Pulso de bajos aplicado directo al DOM (0 re-renders de React por frame + Pause-on-Idle)
  const bassScaleRef = useRef<number>(1);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    let rafId = 0;
    let isRunning = false;

    const applyTransforms = () => {
      const scale = bassScaleRef.current;
      if (auraRef.current) {
        auraRef.current.style.transform = `scale(${scale.toFixed(4)})`;
      }
    };

    const loop = () => {
      rafId = 0;
      if (document.hidden || backgroundPowerService.isSuspended()) {
        isRunning = false;
        return;
      }

      const playing = isPlayingRef.current;
      if (playing) {
        const freq = AudioEngine.getInstance().getFrequencyData();
        const rawBass = freq.bass || 0;
        const target = 1 + rawBass * 0.04;
        bassScaleRef.current += (target - bassScaleRef.current) * 0.25;
      } else {
        bassScaleRef.current += (1 - bassScaleRef.current) * 0.14;
      }

      applyTransforms();

      // Pause-on-Idle real: al detener reproducción y volver la escala a 1, cancela RAF
      if (!playing && Math.abs(bassScaleRef.current - 1) < 0.001) {
        bassScaleRef.current = 1;
        applyTransforms();
        isRunning = false;
        return;
      }

      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      rafId = requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        isRunning = false;
      } else if (isPlayingRef.current) {
        start();
      }
    };

    const unsubPower = backgroundPowerService.subscribe(() => {
      if (backgroundPowerService.isSuspended()) {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        isRunning = false;
      } else if (isPlayingRef.current) {
        start();
      }
    });

    applyTransforms();
    document.addEventListener('visibilitychange', onVisibility);
    if (isPlaying || Math.abs(bassScaleRef.current - 1) > 0.001) start();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubPower();
    };
  }, [isPlaying, size]);

  const handleMouseEnter = () => setIsHovered(true);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    const sleeve = sleeveRef.current;
    if (!el || !sleeve) return;
    const rect = el.getBoundingClientRect();
    const tilt = computeTiltCoordinates(e.clientX, e.clientY, rect);
    const { rotX, rotY, sheenAngle } = computeSleeveRotations(tilt);
    sleeve.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale(1.04)`;
    if (sheenRef.current) {
      sheenRef.current.style.opacity = '0.68';
      sheenRef.current.style.background = `linear-gradient(${sheenAngle.toFixed(1)}deg, transparent 22%, rgba(255,255,255,0.22) 45%, rgba(255,255,255,0.62) 50%, rgba(255,255,255,0.22) 55%, transparent 78%)`;
    }
  }, []);

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (sleeveRef.current) {
      sleeveRef.current.style.transform = 'rotateX(0deg) rotateY(0deg) scale(1)';
    }
    if (sheenRef.current) {
      sheenRef.current.style.opacity = '0.45';
      sheenRef.current.style.background =
        'linear-gradient(120deg, transparent 25%, rgba(255, 255, 255, 0.18) 46%, rgba(255, 255, 255, 0.55) 50%, rgba(255, 255, 255, 0.18) 54%, transparent 75%)';
    }
  };

  const sleeveSizeClass =
    size === 'stage'
      ? 'w-[min(360px,28vw,45dvh)] h-[min(360px,28vw,45dvh)] min-w-[220px] min-h-[220px]'
      : size === 'large'
        ? 'w-44 h-44 sm:w-52 sm:h-52'
        : 'w-28 h-28 sm:w-32 sm:h-32';

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onPointerMove={handlePointerMove}
      onMouseLeave={handleMouseLeave}
      className="relative flex items-center justify-center p-2 select-none cursor-pointer group"
      style={{ perspective: '900px' }}
    >
      {/* ── 0. Ambient Chameleon Aura & Rhythm Glow ── */}
      <div
        ref={auraRef}
        className="absolute -inset-4 rounded-[32px] opacity-60 blur-2xl pointer-events-none transition-opacity duration-500 will-change-transform"
        style={{
          background: `radial-gradient(circle, ${accentColor} 0%, ${palette.secondary} 45%, transparent 75%)`,
        }}
      />

      {/* ── 1. Main 3D Holographic Album Sleeve (Prismatic Liquid Glass) ── */}
      <div
        ref={sleeveRef}
        className={`aura-cover-chrome relative z-10 ${sleeveSizeClass} rounded-2xl overflow-hidden shadow-2xl border transition-transform duration-200 ease-out will-change-transform`}
        style={{
          transform: 'rotateX(0deg) rotateY(0deg) scale(1)',
          transformStyle: 'preserve-3d',
          borderColor: isHovered ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.14)',
          boxShadow: `
            0 18px 40px -8px rgba(0, 0, 0, 0.85),
            0 0 28px -4px ${palette.glow},
            inset 0 1px 0 rgba(255, 255, 255, 0.24)
          `,
        }}
      >
        {/* Cover Artwork Image with smooth non-blocking track change animation */}
        <AnimatePresence initial={false}>
          <motion.div
            key={coverUrl || title || 'empty-sleeve'}
            initial={{ opacity: 0.25, rotateY: -28, scale: 0.94 }}
            animate={{ opacity: 1, rotateY: 0, scale: 1 }}
            exit={{ opacity: 0.25, rotateY: 28, scale: 0.94 }}
            transition={IOS_SPRING.snappy}
            className="w-full h-full"
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={title}
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover transition-transform duration-500 ${
                  isPlaying ? 'scale-105' : 'scale-100 opacity-95'
                }`}
                onError={(e) => {
                  const img = e.currentTarget;
                  const ytFallback = getFallbackCoverUrl(img.src);
                  if (ytFallback && img.dataset.fallbackApplied !== ytFallback) {
                    img.dataset.fallbackApplied = ytFallback;
                    img.src = ytFallback;
                    return;
                  }
                  img.src =
                    'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=300&h=300&fit=crop&q=80';
                }}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-900 to-black flex items-center justify-center text-white/50">
                <Music className="w-8 h-8" />
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        {/* ── 3. Polarized Prismatic Holographic Sheen Layer ── */}
        <div
          ref={sheenRef}
          className="absolute inset-0 pointer-events-none mix-blend-overlay transition-opacity duration-200"
          style={{
            opacity: 0.45,
            background: `linear-gradient(
              120deg,
              transparent 25%,
              rgba(255, 255, 255, 0.18) 46%,
              rgba(255, 255, 255, 0.55) 50%,
              rgba(255, 255, 255, 0.18) 54%,
              transparent 75%
            )`,
          }}
        />

        {/* ── 4. Black iOS Chrome Dispersion Sheen ── */}
        <div
          className="absolute inset-0 pointer-events-none mix-blend-screen"
          style={{
            opacity: isHovered ? 0.28 : 0.16,
            transition: 'opacity 260ms ease',
            background: `linear-gradient(
              135deg,
              rgba(255, 255, 255, 0.30) 0%,
              rgba(77, 166, 255, 0.24) 24%,
              rgba(183, 123, 255, 0.22) 48%,
              rgba(255, 122, 217, 0.18) 72%,
              rgba(255, 213, 132, 0.16) 90%,
              transparent 100%
            )`,
          }}
        />

        {/* ── 5. Video Mode Switch Button (if applicable) ── */}
        {isVideoTrack && onShowVideo && (
          <button
            type="button"
            disabled={!videoReady}
            onClick={(e) => {
              e.stopPropagation();
              if (!videoReady) return;
              onShowVideo();
            }}
            className={`absolute bottom-2.5 right-2.5 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md text-white/95 hover:bg-white hover:text-[#05080f] border border-white/25 transition-all duration-500 active:scale-95 shadow-lg z-20 ${
              !videoReady
                ? 'opacity-0 pointer-events-none scale-95'
                : 'opacity-100 scale-100 cursor-pointer'
            }`}
            title="Cambiar a video en este espacio"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="text-[10.5px] font-semibold tracking-tight">Vídeo</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default HolographicAlbumSleeve;
