import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SkipForward } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { getNextTrackFromDeck, isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { IOS_SPRING } from '../../motion/iosSprings';
import { LiquifyCoverArt } from './LiquifyCoverArt';

interface NextSongGlassCardProps {
  shouldHideUI: boolean;
}

/**
 * NextSongGlassCard — Tarjeta flotante «Siguiente» estilo Liquify + iBaila.
 *
 * Muestra la próxima canción real (de Spotify Connect o de la cola local) con
 * animación 3D Cover Flip en la carátula al cambiar de tema y bisel óptico
 * `--liquify-shadow`. Se oculta automáticamente cuando hay paneles laterales abiertos.
 */
export const NextSongGlassCard: React.FC<NextSongGlassCardProps> = React.memo(({ shouldHideUI }) => {
  const {
    hasStarted,
    currentTrack,
    queue,
    isSpotifyConnected,
    isLyricsOpen,
    isKaraokeFullscreen,
    isSidebarOpen,
    isBlobPanelOpen,
    isVisualizerSettingsOpen,
    isMiniPlayerOpen,
    isVideoTheaterOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      hasStarted: s.hasStarted,
      currentTrack: s.currentTrack,
      queue: s.queue,
      isSpotifyConnected: s.isSpotifyConnected,
      isLyricsOpen: s.isLyricsOpen,
      isKaraokeFullscreen: s.isKaraokeFullscreen,
      isSidebarOpen: s.isSidebarOpen,
      isBlobPanelOpen: s.isBlobPanelOpen,
      isVisualizerSettingsOpen: s.isVisualizerSettingsOpen,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
    }))
  );

  const { isCoverFlowOpen, isSpotifyHubOpen, isCollectionOpen } = useAestheticStore(
    useShallow((s) => ({
      isCoverFlowOpen: s.isCoverFlowOpen,
      isSpotifyHubOpen: s.isSpotifyHubOpen,
      isCollectionOpen: s.isCollectionOpen,
    }))
  );
  const { playTrack } = useAudioPlayerActions();
  const {
    spotifyQueue,
    spotifyPlaylistTracks,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistUri,
    spotifyContextUri,
    playUri,
  } = useSpotifyPlayer();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const nextTrack = useMemo(() => {
    // Usar siempre la cola real en reproducción de Spotify; solo usar spotifyPlaylistTracks
    // si esa playlist es exactamente el contexto que está sonando (nunca una vista previa del Catálogo).
    const isPlayingSelectedPlaylist =
      Boolean(activeSpotifyPlaylistId) &&
      Boolean(activeSpotifyPlaylistUri) &&
      Boolean(spotifyContextUri) &&
      activeSpotifyPlaylistUri === spotifyContextUri &&
      spotifyPlaylistTracks.length > 0;
    const deck = spotifyActive
      ? isPlayingSelectedPlaylist
        ? spotifyPlaylistTracks
        : spotifyQueue
      : queue;
    return getNextTrackFromDeck(deck, currentTrack);
  }, [
    spotifyActive,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistUri,
    spotifyContextUri,
    spotifyPlaylistTracks,
    spotifyQueue,
    queue,
    currentTrack,
  ]);

  const blocked =
    !hasStarted ||
    shouldHideUI ||
    isCoverFlowOpen ||
    isSpotifyHubOpen ||
    isCollectionOpen ||
    isLyricsOpen ||
    isKaraokeFullscreen ||
    isSidebarOpen ||
    isBlobPanelOpen ||
    isVisualizerSettingsOpen ||
    isMiniPlayerOpen ||
    isVideoTheaterOpen ||
    !nextTrack;

  const handlePlayNextTrack = () => {
    if (!nextTrack) return;
    if (nextTrack.sourceType === 'spotify' && (nextTrack.spotifyUri || nextTrack.id) && isSpotifyConnected) {
      void playUri(nextTrack.spotifyUri || nextTrack.id, activeSpotifyPlaylistUri || spotifyContextUri);
    } else {
      void playTrack(nextTrack);
    }
  };

  return (
    <AnimatePresence>
      {!blocked && nextTrack && (
        <motion.button
          key="next-song-glass-card"
          type="button"
          initial={{ opacity: 0, y: 18, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.95 }}
          transition={IOS_SPRING.island}
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.97 }}
          onClick={handlePlayNextTrack}
          title={`Reproducir siguiente: ${nextTrack.title} — ${nextTrack.artist}`}
          aria-label={`Siguiente canción: ${nextTrack.title} de ${nextTrack.artist}`}
          className="fixed bottom-6 right-5 z-40 hidden xl:flex items-center gap-3 h-[68px] max-w-[258px] pl-2.5 pr-3.5 rounded-[20px] ios-glass-chrome liquify-refract cursor-pointer text-left select-none group pointer-events-auto"
          style={{ boxShadow: '0 18px 40px -14px rgba(0,0,0,0.72), var(--liquify-shadow)' }}
        >
          {/* Carátula con Liquify Cover Flip / Swipe y bisel especular */}
          <div className="transition-transform duration-200 group-hover:scale-[1.08] shrink-0">
            <LiquifyCoverArt
              trackKey={nextTrack.id}
              coverUrl={nextTrack.coverUrl}
              allowVinyl={false}
              roundedClass="rounded-[13px]"
              className="w-[48px] h-[48px]"
              iconSizeClass="w-4 h-4"
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.09em] text-white/55 leading-none">
              <SkipForward className="w-2.5 h-2.5 shrink-0" />
              <span>Siguiente</span>
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={nextTrack.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
              >
                <div className="font-aesthetic text-[13.5px] text-white truncate leading-tight mt-1">
                  {nextTrack.title}
                </div>
                <div className="font-editorial-serif italic text-[13px] text-white/68 truncate leading-tight">
                  {nextTrack.artist}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.button>
      )}
    </AnimatePresence>
  );
});

NextSongGlassCard.displayName = 'NextSongGlassCard';
export default NextSongGlassCard;
