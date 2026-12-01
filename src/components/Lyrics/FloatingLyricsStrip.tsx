import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useLyrics } from '../../hooks/useLyrics';
import { useAestheticStore } from '../../stores/aestheticStore';
import { usePlayerStore } from '../../stores/playerStore';
import { IOS_SPRING } from '../../motion/iosSprings';

/**
 * FloatingLyricsStrip — Franja Cinética de Letras Flotantes (estilo iBaila / Apple Music)
 *
 * Muestra la línea activa ascendiendo con nitidez óptica y un avance sutil de la siguiente
 * línea directamente sobre el escenario 3D, sin cajas modales opacas ni blur animado.
 */
export const FloatingLyricsStrip: React.FC = () => {
  const floatingLyricsStrip = useAestheticStore((s) => s.floatingLyricsStrip);
  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const isLyricsOpen = usePlayerStore((s) => s.isLyricsOpen);
  const isKaraokeFullscreen = usePlayerStore((s) => s.isKaraokeFullscreen);
  const { lyricsData, activeLineIndex, activeLine } = useLyrics();

  // No duplicar cuando el panel completo o karaoke está abierto
  if (!floatingLyricsStrip || !hasStarted || isLyricsOpen || isKaraokeFullscreen) return null;
  if (!lyricsData.lines.length || !activeLine) return null;

  const nextLine =
    activeLineIndex >= 0 && activeLineIndex + 1 < lyricsData.lines.length
      ? lyricsData.lines[activeLineIndex + 1]
      : null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-32 sm:bottom-36 left-0 right-0 z-30 pointer-events-none select-none flex flex-col items-center px-6 text-center"
    >
      <div className="max-w-[760px] w-full flex flex-col items-center gap-1.5">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.p
            key={`line-${activeLineIndex}-${activeLine.text}`}
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.97 }}
            transition={IOS_SPRING.snappy}
            className="font-aesthetic text-[22px] sm:text-[28px] md:text-[34px] leading-snug text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.85)]"
          >
            {activeLine.text}
          </motion.p>
        </AnimatePresence>

        {nextLine && (
          <p className="font-editorial-serif italic text-[17px] sm:text-[20px] text-white/58 truncate max-w-[620px] drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
};

export default FloatingLyricsStrip;
