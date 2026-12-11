import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, Music } from 'lucide-react';
import { AudioEngine } from '../../services/audioEngine';
import { backgroundPowerService } from '../../services/backgroundPowerService';
import type { ChameleonPalette } from '../../services/chameleonPaletteService';
import { IOS_SPRING } from '../../motion/iosSprings';

interface HolographicAlbumSleeveProps {
  coverUrl?: string;
  title: string;
  artist: string;
  isPlaying: boolean;
  accentColor: string;
  palette: ChameleonPalette;
  isVideoTrack?: boolean;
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
 * HolographicAlbumSleeve — Funda de Álbum 3D Holográfica & Vinilo Conic Glare
 *
 * Implements physical 3D perspective tilt with mouse physics, dynamic polarized
 * specular sheen, and high-definition grooved vinyl disc with anisotropic light cones.
 */
export const HolographicAlbumSleeve: React.FC<HolographicAlbumSleeveProps> = ({
  coverUrl,
  title,
  isPlaying,
  accentColor,
  palette,
  isVideoTrack,
  onShowVideo,
  size = 'normal',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const auraRef = useRef<HTMLDivElement>(null);
  const vinylRef = useRef<HTMLDivElement>(null);
  const sleeveRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLDivElement>(null);

  const [isHovered, setIsHovered] = useState(false);

  // Rotación y pulso de bajos aplicados directo al DOM (0 re-renders de React por frame + Pause-on-Idle)
  const vinylAngleRef = useRef<number>(0);
  const bassScaleRef = useRef<number>(1);
  const isPlayingRef = useRef(isPlaying);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    let lastTime = performance.now();
    let rafId = 0;
    let isRunning = false;

    const applyTransforms = (playing: boolean) => {
      const tx = playing ? (size === 'stage' ? 62 : size === 'large' ? 44 : 36) : 0;
      const scale = bassScaleRef.current;
      if (auraRef.current) {
        auraRef.current.style.transform = `scale(${scale.toFixed(4)})`;
      }
      if (vinylRef.current) {
        vinylRef.current.style.transform = `translate3d(${tx}px, 0, 0) scale(${scale.toFixed(4)}) rotate(${vinylAngleRef.current.toFixed(2)}deg)`;
      }
    };

    const loop = (now: number) => {
      rafId = 0;
      if (document.hidden || backgroundPowerService.isSuspended()) {
        isRunning = false;
        return;
      }

      const dt = Math.min(64, Math.max(0, now - lastTime));
      lastTime = now;

      const playing = isPlayingRef.current;
      if (playing) {
        vinylAngleRef.current = advanceVinylAngle(vinylAngleRef.current, dt);
        const freq = AudioEngine.getInstance().getFrequencyData();
        const rawBass = freq.bass || 0;
        const target = 1 + rawBass * 0.035;
        bassScaleRef.current += (target - bassScaleRef.current) * 0.25;
      } else {
        bassScaleRef.current += (1 - bassScaleRef.current) * 0.14;
      }

      applyTransforms(playing);

      // Pause-on-Idle real: al detener reproducción y volver la escala a 1, cancela RAF
      if (!playing && Math.abs(bassScaleRef.current - 1) < 0.001) {
        bassScaleRef.current = 1;
        applyTransforms(false);
        isRunning = false;
        return;
      }

      rafId = requestAnimationFrame(loop);
    };

    const start = () => {
      if (isRunning || document.hidden) return;
      isRunning = true;
      lastTime = performance.now();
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

    applyTransforms(isPlaying);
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
      ? 'w-[min(360px,26vw,44dvh)] h-[min(360px,26vw,44dvh)] min-w-[216px] min-h-[216px]'
      : size === 'large'
        ? 'w-44 h-44 sm:w-52 sm:h-52'
        : 'w-28 h-28 sm:w-32 sm:h-32';
  const vinylSizeClass = sleeveSizeClass;
  const vinylSlideOffset = isPlaying
    ? size === 'stage'
      ? 'translate-x-12 sm:translate-x-16 opacity-100'
      : 'translate-x-9 sm:translate-x-11 opacity-100'
    : 'translate-x-0 opacity-0';
  const centerLabelSize = size === 'stage' ? 'w-16 h-16 sm:w-20 sm:h-20' : 'w-10 h-10 sm:w-11 sm:h-11';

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
        className="absolute -inset-3 rounded-3xl opacity-65 blur-2xl pointer-events-none transition-opacity duration-500 will-change-transform"
        style={{
          background: `radial-gradient(circle, ${accentColor} 0%, ${palette.secondary} 45%, transparent 75%)`,
        }}
      />

      {/* ── 1. Grooved Acetate Vinyl Disc with Conic Glare Cones ── */}
      <div
        ref={vinylRef}
        className={`absolute top-2 bottom-2 left-2 ${vinylSizeClass} rounded-full transition-opacity duration-500 pointer-events-none flex items-center justify-center will-change-transform ${vinylSlideOffset}`}
        style={{
          boxShadow: `0 14px 34px -4px rgba(0, 0, 0, 0.9), inset 0 0 12px rgba(0, 0, 0, 0.95), 0 0 18px ${palette.glow}`,
          background: `
            radial-gradient(circle at 50% 50%, transparent 0%, transparent 22%, rgba(0, 0, 0, 0.75) 24%),
            repeating-radial-gradient(circle at 50% 50%, #08090d 0px, #141822 1.5px, #06070a 3px, #1a202d 4.5px)
          `,
          zIndex: 1,
        }}
      >
        {/* Anisotropic Light Cones (Dual Conic Highlights) */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none mix-blend-screen opacity-50"
          style={{
            background: `conic-gradient(
              from 45deg,
              rgba(255, 255, 255, 0.22) 0deg,
              transparent 45deg,
              transparent 135deg,
              rgba(255, 255, 255, 0.25) 180deg,
              transparent 225deg,
              transparent 315deg,
              rgba(255, 255, 255, 0.22) 360deg
            )`,
          }}
        />

        {/* Center Circular Artwork Label (Miniature Album Disc Label) */}
        <div className={`relative ${centerLabelSize} rounded-full overflow-hidden border border-white/30 flex items-center justify-center shadow-lg bg-black/80`}>
          {coverUrl ? (
            <img src={coverUrl} alt="" className="w-full h-full object-cover select-none pointer-events-none" />
          ) : (
            <Music className="w-4 h-4 text-white/60" />
          )}

          {/* Center Spindle Hole with Chrome Bevel */}
          <div
            className="absolute w-2.5 h-2.5 rounded-full bg-[#05080f] border border-white/70 shadow-[inset_0_1px_2px_rgba(0,0,0,0.8),0_0_2px_rgba(255,255,255,0.6)]"
          />
        </div>
      </div>

      {/* ── 2. Main 3D Holographic Album Sleeve ── */}
      <div
        ref={sleeveRef}
        className={`relative z-10 ${sleeveSizeClass} rounded-2xl overflow-hidden shadow-2xl border transition-transform duration-200 ease-out will-change-transform`}
        style={{
          transform: 'rotateX(0deg) rotateY(0deg) scale(1)',
          transformStyle: 'preserve-3d',
          borderColor: isHovered ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.18)',
          boxShadow: `
            0 18px 40px -8px rgba(0, 0, 0, 0.85),
            0 0 24px -4px ${palette.glow},
            inset 0 1px 1px rgba(255, 255, 255, 0.35)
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
                className={`w-full h-full object-cover transition-transform duration-500 ${
                  isPlaying ? 'scale-105' : 'scale-100 opacity-95'
                }`}
                onError={(e) => {
                  (e.target as HTMLImageElement).src =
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

        {/* ── 4. Prismatic Foil Micro-Rainbow Glare ── */}
        <div
          className="absolute inset-0 pointer-events-none mix-blend-color-dodge"
          style={{
            opacity: 0.15,
            background: `radial-gradient(
              ellipse at 50% 50%,
              rgba(0, 229, 255, 0.5) 0%,
              rgba(244, 63, 94, 0.35) 45%,
              rgba(168, 85, 247, 0.25) 70%,
              transparent 95%
            )`,
          }}
        />

        {/* ── 5. Video Mode Switch Button (if applicable) ── */}
        {isVideoTrack && onShowVideo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onShowVideo();
            }}
            className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/75 text-white/92 hover:bg-white hover:text-[#05080f] border border-white/25 transition-colors active:scale-95 shadow-lg z-20 cursor-pointer"
            title="Cambiar a video en este espacio"
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="text-[10px] font-bold">Video</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default HolographicAlbumSleeve;
