import React, { useCallback } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Disc, Play, Pause, SkipForward, ChevronUp } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { MiniSpectrumBars } from '../UI/MiniSpectrumBars';
import { IOS_SPRING } from '../../motion/iosSprings';

interface ZenTrackCapsuleProps {
  onExpand?: () => void;
}

const ZenProgressBar: React.FC = React.memo(() => {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  if (duration <= 0) return null;
  const progressRatio = Math.min(1, Math.max(0, currentTime / duration));
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 inset-x-5 h-[2.5px] bg-white/[0.08] overflow-hidden rounded-full"
    >
      <div
        className="h-full w-full origin-left rounded-full transition-transform duration-200 ease-out"
        style={{
          transform: `scaleX(${progressRatio.toFixed(4)})`,
          background:
            'linear-gradient(90deg, #00f0ff 0%, #8b5cf6 28%, #ff2a85 56%, #ffe600 82%, #00e599 94%, #ffffff 100%)',
          boxShadow: '0 0 10px rgba(0, 240, 255, 0.55)',
        }}
      />
    </div>
  );
});
ZenProgressBar.displayName = 'ZenProgressBar';

/**
 * ZenTrackCapsule — Cápsula Minimizada Black Liquid (Modo Zen / Compacto)
 *
 * Acabado obsidiana con dispersión cromática de película delgada, carátula limpia,
 * controles directos (Play/Pause + Siguiente) y expansión por toque o arrastre hacia arriba.
 */
export const ZenTrackCapsule: React.FC<ZenTrackCapsuleProps> = React.memo(({ onExpand }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const setIsUiIdle = usePlayerStore((s) => s.setIsUiIdle);
  const { togglePlayPause: engineTogglePlayPause, playNext: enginePlayNext } = useAudioPlayerActions();
  const { togglePlayPause: spotifyTogglePlayPause, playNext: spotifyPlayNext } = useSpotifyPlayer();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const handleTogglePlayPause = useCallback(() => {
    if (spotifyActive) spotifyTogglePlayPause();
    else engineTogglePlayPause();
  }, [spotifyActive, spotifyTogglePlayPause, engineTogglePlayPause]);

  const handleNext = useCallback(() => {
    if (spotifyActive) spotifyPlayNext();
    else enginePlayNext();
  }, [spotifyActive, spotifyPlayNext, enginePlayNext]);

  const coverUrl = currentTrack?.coverUrl;
  const title = currentTrack?.title || 'Reproducción en curso';
  const artist = currentTrack?.artist || '';

  const handleRestore = useCallback(() => {
    setIsUiIdle(false);
    onExpand?.();
  }, [setIsUiIdle, onExpand]);

  const handleDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y < -24 || info.velocity.y < -200) {
        handleRestore();
      }
    },
    [handleRestore]
  );

  return (
    <motion.div
      layout
      layoutId="unified-playback-capsule"
      initial={{ opacity: 0, y: 20, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 14, scale: 0.95 }}
      transition={IOS_SPRING.island}
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.35, bottom: 0.08 }}
      onDragEnd={handleDragEnd}
      className="pointer-events-auto select-none font-sans max-w-[min(94vw,420px)]"
    >
      <div
        onClick={handleRestore}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRestore();
          }
        }}
        className="aura-dock-capsule ios-glass-chrome liquify-refract ios-press rounded-full relative overflow-hidden pl-2 pr-2.5 py-1.5 h-[54px] flex items-center gap-2.5 cursor-pointer group"
        title="Pulsa o desliza hacia arriba para expandir el reproductor"
      >
        {/* Brillo especular superior fino */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-8 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
        />

        {/* Carátula limpia con bisel óptico (sin agujero de vinilo) */}
        <motion.div
          animate={{ scale: isPlaying ? 1 : 0.94 }}
          transition={IOS_SPRING.snappy}
          className="relative w-10 h-10 rounded-[13px] overflow-hidden shrink-0 border border-white/18 bg-[#090a0f] shadow-[0_6px_16px_rgba(0,0,0,0.65)] flex items-center justify-center group-hover:scale-[1.04] transition-transform duration-200"
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              alt=""
              decoding="async"
              className="w-full h-full object-cover select-none pointer-events-none"
            />
          ) : (
            <Disc className="w-4 h-4 text-white/60" />
          )}
        </motion.div>

        {/* Tipografía editorial con transición suave al cambiar de pista */}
        <div className="flex-1 min-w-0 max-w-[160px] sm:max-w-[205px] overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentTrack?.id || 'zen-idle'}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-col leading-none min-w-0"
            >
              <span className="font-aesthetic text-[13.5px] font-semibold tracking-[-0.02em] text-white truncate">
                {title}
              </span>
              {artist && (
                <span className="font-editorial-serif italic text-[13px] text-white/65 truncate mt-0.5">
                  {artist}
                </span>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Espectro sutil en vivo */}
        <div className="hidden min-[380px]:flex items-center opacity-80 shrink-0">
          <MiniSpectrumBars />
        </div>

        {/* Controles compactos (Play/Pause protagonista + Siguiente) */}
        <div className="flex items-center gap-1 shrink-0">
          <motion.button
            type="button"
            whileHover={{ scale: 1.07 }}
            whileTap={{ scale: 0.91 }}
            transition={IOS_SPRING.snappy}
            onClick={(e) => {
              e.stopPropagation();
              handleTogglePlayPause();
            }}
            className="dock-play w-9 h-9 rounded-full flex items-center justify-center bg-white text-[#05080f] shadow-[0_6px_18px_-4px_rgba(0,0,0,0.75)] cursor-pointer shrink-0"
            title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
            aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
          >
            <AnimatePresence mode="wait" initial={false}>
              {isPlaying ? (
                <motion.span
                  key="zen-pause"
                  initial={{ scale: 0.65, opacity: 0, rotate: -18 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  exit={{ scale: 0.65, opacity: 0, rotate: 18 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex"
                >
                  <Pause className="w-3.5 h-3.5 fill-current" />
                </motion.span>
              ) : (
                <motion.span
                  key="zen-play"
                  initial={{ scale: 0.65, opacity: 0, rotate: 18 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  exit={{ scale: 0.65, opacity: 0, rotate: -18 }}
                  transition={{ duration: 0.14 }}
                  className="inline-flex"
                >
                  <Play className="w-3.5 h-3.5 fill-current translate-x-0.5" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.10] active:scale-90 transition-all cursor-pointer shrink-0"
            title="Siguiente canción"
            aria-label="Siguiente canción"
          >
            <SkipForward className="w-3.5 h-3.5 fill-current" />
          </button>

          <div
            aria-hidden="true"
            className="w-6 h-8 flex items-center justify-center text-white/45 group-hover:text-white/90 group-hover:-translate-y-0.5 transition-all duration-200"
          >
            <ChevronUp className="w-4 h-4" />
          </div>
        </div>

        {/* Barra de progreso prismática aislada */}
        <ZenProgressBar />
      </div>
    </motion.div>
  );
});

ZenTrackCapsule.displayName = 'ZenTrackCapsule';

export default ZenTrackCapsule;
