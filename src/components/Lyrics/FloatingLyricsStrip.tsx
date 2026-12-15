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

  const {
    hasStarted,
    isPlaying,
    visualizerMode,
    isLyricsOpen,
    isKaraokeFullscreen,
    isVideoTheaterOpen,
    isUiIdle,
    isUiHidden,
  } = usePlayerStore(
    useShallow((s) => ({
      hasStarted: s.hasStarted,
      isPlaying: s.isPlaying,
      visualizerMode: s.visualizerMode,
      isLyricsOpen: s.isLyricsOpen,
      isKaraokeFullscreen: s.isKaraokeFullscreen,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
      isUiIdle: s.isUiIdle,
      isUiHidden: s.blobSettings?.isUiHidden ?? false,
    }))
  );

  const { lyricsData, activeLineIndex, activeLine } = useLyrics();

  if (
    !floatingLyricsStrip ||
    !hasStarted ||
    !isPlaying ||
    visualizerMode === 'lyrics_stage' ||
    isLyricsOpen ||
    isKaraokeFullscreen ||
    isCoverFlowOpen ||
    isVideoTheaterOpen
  ) {
    return null;
  }

  const activeText = activeLine?.text?.trim();
  if (!lyricsData.lines.length || !activeText) return null;

  const nextText =
    activeLineIndex >= 0 && activeLineIndex + 1 < lyricsData.lines.length
      ? lyricsData.lines[activeLineIndex + 1]?.text?.trim()
      : '';

  const isCompactDock = isUiHidden || isUiIdle;

  return (
    <div
      aria-live="polite"
      className={`fixed left-0 right-0 z-30 pointer-events-none select-none flex justify-center px-4 sm:px-6 text-center transition-[bottom] duration-300 ease-out ${
        isCompactDock ? 'bottom-20 sm:bottom-24' : 'bottom-[154px] sm:bottom-[168px]'
      }`}
    >
      <div className="max-w-[min(90vw,680px)] w-full flex flex-col items-center">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`line-${activeLineIndex}-${activeText}`}
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={IOS_SPRING.snappy}
            className="flex flex-col items-center gap-1"
          >
            <p className="font-aesthetic text-[19px] sm:text-[24px] md:text-[28px] leading-[1.22] tracking-[-0.025em] text-white line-clamp-2 drop-shadow-[0_6px_26px_rgba(0,0,0,0.92)]">
              {activeText}
            </p>
            {nextText && (
              <p className="font-editorial-serif italic text-[13.5px] sm:text-[15.5px] leading-snug text-white/62 line-clamp-1 drop-shadow-[0_4px_16px_rgba(0,0,0,0.88)]">
                {nextText}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};

export default FloatingLyricsStrip;
