import React, { useCallback } from 'react';
import { motion, type PanInfo } from 'framer-motion';
import { Disc, Play, Pause, ChevronUp } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { MiniSpectrumBars } from '../UI/MiniSpectrumBars';
import { IOS_SPRING } from '../../motion/iosSprings';

interface ZenTrackCapsuleProps {
  onExpand?: () => void;
}

const ZenProgressBar: React.FC = React.memo(() => {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  if (duration <= 0) return null;
  const progressPct = Math.min(100, Math.max(0, (currentTime / duration) * 100));
  return (
    <div className="pointer-events-none absolute bottom-0 inset-x-4 h-[2px] bg-white/10 overflow-hidden rounded-full">
      <div
        className="h-full bg-white/80 rounded-full transition-[width] duration-200"
        style={{ width: `${progressPct}%` }}
      />
    </div>
  );
});
ZenProgressBar.displayName = 'ZenProgressBar';

/**
 * ZenTrackCapsule — iOS Dynamic Island Compacta (Modo Cinema / Zen)
 *
 * Morphing continuo desde el dock principal sin `filter: blur()` animado.
 * Permite expandir con toque o deslizando hacia arriba.
 */
export const ZenTrackCapsule: React.FC<ZenTrackCapsuleProps> = React.memo(({ onExpand }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isSpotifyConnected = usePlayerStore((s) => s.isSpotifyConnected);
  const setIsUiIdle = usePlayerStore((s) => s.setIsUiIdle);
  const { togglePlayPause: engineTogglePlayPause } = useAudioPlayerActions();
  const { togglePlayPause: spotifyTogglePlayPause } = useSpotifyPlayer();
  const palette = useChameleonPalette();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const handleTogglePlayPause = useCallback(() => {
    if (spotifyActive) spotifyTogglePlayPause();
    else engineTogglePlayPause();
  }, [spotifyActive, spotifyTogglePlayPause, engineTogglePlayPause]);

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
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 14, scale: 0.95 }}
      transition={IOS_SPRING.island}
      drag="y"
      dragConstraints={{ top: 0, bottom: 0 }}
      dragElastic={{ top: 0.35, bottom: 0.08 }}
      onDragEnd={handleDragEnd}
      className="pointer-events-auto select-none font-sans"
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
        className="glassify-surface ios-press rounded-full relative overflow-hidden pl-2.5 pr-3.5 py-1.5 h-12 flex items-center gap-3 cursor-pointer group"
        style={{
          borderColor: palette.border,
          boxShadow: `var(--glass-shadow-lg), var(--liquify-bevel)`,
        }}
        title="Pulsa o desliza hacia arriba para expandir el reproductor"
      >
        {/* Cover Artwork Thumbnail with Mini Vinyl Spin */}
        <div
          className={`relative w-8 h-8 rounded-full overflow-hidden shrink-0 border border-white/20 bg-black/60 shadow-md flex items-center justify-center ${
            isPlaying ? 'animate-spin' : ''
          }`}
          style={{
            animationDuration: '4s',
            boxShadow: '0 2px 8px rgba(0,0,0,0.55), inset 0 0 4px rgba(0,0,0,0.75)',
          }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              alt=""
              decoding="async"
              className="w-full h-full object-cover select-none pointer-events-none"
            />
          ) : (
            <Disc className="w-3.5 h-3.5 text-white/60" />
          )}
          <div className="absolute w-2 h-2 rounded-full bg-black border border-white/70" />
        </div>

        {/* Track Typography */}
        <div className="flex flex-col min-w-0 max-w-[165px] sm:max-w-[230px] leading-none">
          <span className="font-aesthetic text-[13.5px] text-white/95 truncate group-hover:text-white transition-colors">
            {title}
          </span>
          <span className="font-editorial-serif italic text-[13px] text-white/68 truncate mt-0.5">
            {artist}
          </span>
        </div>

        {/* Real-time spectrum bars */}
        <div className="flex items-center gap-1 pl-0.5 opacity-80">
          <MiniSpectrumBars />
        </div>

        {/* Play/Pause quick action button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleTogglePlayPause();
          }}
          className="w-9 h-9 rounded-full flex items-center justify-center text-white bg-white/12 hover:bg-white/22 ios-press border border-white/15 shrink-0 cursor-pointer"
          title={isPlaying ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
          aria-label={isPlaying ? 'Pausar reproducción' : 'Iniciar reproducción'}
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current translate-x-0.5" />
          )}
        </button>

        {/* Expand indicator */}
        <div className="text-white/50 group-hover:text-white/90 transition-colors">
          <ChevronUp className="w-4 h-4" />
        </div>

        {/* Micro-progreso aislado para no re-renderizar la cápsula en cada tick */}
        <ZenProgressBar />
      </div>
    </motion.div>
  );
});

ZenTrackCapsule.displayName = 'ZenTrackCapsule';

export default ZenTrackCapsule;
