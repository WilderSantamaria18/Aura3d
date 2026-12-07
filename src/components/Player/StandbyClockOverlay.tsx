import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useLyrics } from '../../hooks/useLyrics';
import { IOS_EASE } from '../../motion/iosSprings';

const STORAGE_KEY = 'aura3d_standby_clock_v1';

let standbyEnabled = (() => {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
})();

const listeners = new Set<() => void>();

export const standbyClockService = {
  isEnabled(): boolean {
    return standbyEnabled;
  },
  setEnabled(next: boolean): void {
    standbyEnabled = next;
    try {
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignorar */
    }
    listeners.forEach((fn) => fn());
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

interface StandbyClockOverlayProps {
  isZenActive: boolean;
  onExit: () => void;
}

/**
 * StandbyClockOverlay — Modo Reloj / StandBy editorial (estilo iOS StandBy).
 * Se muestra automáticamente al entrar en modo Zen/Cinema cuando está habilitado:
 * reloj tipográfico minimalista + portada flotante + verso activo.
 */
export const StandbyClockOverlay: React.FC<StandbyClockOverlayProps> = React.memo(({
  isZenActive,
  onExit,
}) => {
  const [enabled, setEnabled] = useState(() => standbyClockService.isEnabled());

  useEffect(() => standbyClockService.subscribe(() => setEnabled(standbyClockService.isEnabled())), []);

  if (!enabled || !isZenActive) return null;

  return <StandbyClockContent onExit={onExit} />;
});

const StandbyClockContent: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const { currentTrack, isPlaying } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
    }))
  );
  const { activeLine } = useLyrics();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const dateLabel = now.toLocaleDateString('es', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <motion.div
      role="region"
      aria-label="Modo StandBy"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: IOS_EASE.out }}
      onClick={onExit}
      className="fixed inset-0 z-[62] flex flex-col items-center justify-center px-6 py-12 pointer-events-auto cursor-pointer select-none overflow-hidden"
      style={{
        background: 'rgba(3, 5, 11, 0.78)',
        backdropFilter: 'blur(48px) saturate(145%) brightness(0.55)',
        WebkitBackdropFilter: 'blur(48px) saturate(145%) brightness(0.55)',
      }}
    >
      {/* Lavado difuminado de portada para ocultar totalmente el fondo anterior */}
      {currentTrack?.coverUrl && (
        <img
          src={currentTrack.coverUrl}
          alt=""
          aria-hidden="true"
          decoding="async"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-25 blur-3xl scale-125"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(4,6,13,0.35) 0%, rgba(2,4,10,0.82) 78%, rgba(0,0,0,0.94) 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 md:grid-cols-[1.15fr_0.85fr] items-center gap-8 md:gap-12">
        {/* Reloj editorial gigante */}
        <div className="text-center md:text-left space-y-2">
          <div className="font-aesthetic font-semibold text-[clamp(4.5rem,14vw,9.5rem)] leading-[0.9] tracking-[-0.04em] text-white tabular-nums">
            {hours}
            <span className="opacity-45 animate-pulse">:</span>
            {minutes}
          </div>
          <p className="font-editorial-serif italic text-lg sm:text-xl text-white/60 capitalize">
            {dateLabel}
          </p>
          {activeLine?.text && (
            <p className="font-editorial-serif italic text-base sm:text-lg text-white/82 pt-3 max-w-md mx-auto md:mx-0 line-clamp-2 leading-snug">
              “{activeLine.text}”
            </p>
          )}
        </div>

        {/* Portada flotante + pista actual */}
        {currentTrack && (
          <div className="flex flex-col items-center md:items-end gap-4">
            <div
              className={`w-48 h-48 sm:w-56 sm:h-56 rounded-[28px] overflow-hidden ios-glass-chrome border border-white/20 shadow-[0_28px_72px_rgba(0,0,0,0.75)] transition-transform duration-500 ${
                isPlaying ? 'scale-100' : 'scale-95 opacity-80'
              }`}
            >
              {currentTrack.coverUrl ? (
                <img
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-white/[0.04]">
                  <Disc3 className="w-12 h-12 text-white/30" />
                </div>
              )}
            </div>
            <div className="text-center md:text-right max-w-[260px]">
              <p className="font-aesthetic text-lg text-white truncate">{currentTrack.title}</p>
              {currentTrack.artist && (
                <p className="font-editorial-serif italic text-sm text-white/60 truncate">
                  {currentTrack.artist}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <span className="fixed bottom-6 text-[11px] font-mono text-white/35 tracking-wider">
        TOCA PARA VOLVER AL ESTUDIO
      </span>
    </motion.div>
  );
};

StandbyClockOverlay.displayName = 'StandbyClockOverlay';
export default StandbyClockOverlay;
