import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import { useLyrics } from '../../hooks/useLyrics';
import { useAestheticStore } from '../../stores/aestheticStore';
import { usePlayerStore } from '../../stores/playerStore';
import { IOS_SPRING } from '../../motion/iosSprings';

/**
 * FloatingLyricsStrip — Fuente única de letras flotantes sobre el escenario 3D.
 *
 * Política de exclusividad estricta: nunca se duplica con LyricsOverlay, Karaoke
 * pantalla completa, Cover Flow Visualizer ni Video Theater. Usa AnimatePresence
 * mode="wait" para evitar que dos versos se superpongan durante el cambio de línea.
 */
export const FloatingLyricsStrip: React.FC = () => {
  const { floatingLyricsStrip, isCoverFlowOpen } = useAestheticStore(
    useShallow((s) => ({
      floatingLyricsStrip: s.floatingLyricsStrip,
      isCoverFlowOpen: s.isCoverFlowOpen,
    }))
  );

  const { hasStarted, isPlaying, isLyricsOpen, isKaraokeFullscreen, isVideoTheaterOpen } = usePlayerStore(
    useShallow((s) => ({
      hasStarted: s.hasStarted,
      isPlaying: s.isPlaying,
      isLyricsOpen: s.isLyricsOpen,
      isKaraokeFullscreen: s.isKaraokeFullscreen,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
    }))
  );

  const { lyricsData, activeLineIndex, activeLine } = useLyrics();

  if (
    !floatingLyricsStrip ||
    !hasStarted ||
    !isPlaying ||
    isLyricsOpen ||
    isKaraokeFullscreen ||
    isCoverFlowOpen ||
    isVideoTheaterOpen
  ) {
    return null;
  }

  const activeText = activeLine?.text?.trim();
  if (!lyricsData.lines.length || !activeText) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-28 sm:bottom-32 left-0 right-0 z-30 pointer-events-none select-none flex justify-center px-5 text-center"
    >
      <div className="max-w-[760px] w-full flex flex-col items-center">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={`line-${activeLineIndex}-${activeText}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={IOS_SPRING.snappy}
            className="font-aesthetic text-[20px] sm:text-[26px] md:text-[32px] leading-snug text-white drop-shadow-[0_6px_24px_rgba(0,0,0,0.88)]"
          >
            {activeText}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
};

export default FloatingLyricsStrip;
