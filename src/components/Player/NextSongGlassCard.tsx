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
  const isBlockedByPlayer = usePlayerStore(
    (s) =>
      !s.hasStarted ||
      s.isLyricsOpen ||
      s.isKaraokeFullscreen ||
      s.isSidebarOpen ||
      s.isBlobPanelOpen ||
      s.isVisualizerSettingsOpen ||
      s.isMiniPlayerOpen ||
      s.isVideoTheaterOpen
  );
  const isBlockedByModal = useAestheticStore(
    (s) => s.isCoverFlowOpen || s.isSpotifyHubOpen || s.isCollectionOpen || s.isHeaderMenuOpen
  );

  if (shouldHideUI || isBlockedByPlayer || isBlockedByModal) return null;

  return <NextSongGlassCardInner />;
});

const NextSongGlassCardInner: React.FC = React.memo(() => {
  const { currentTrack, queue, queueIndex, isSpotifyConnected } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      queue: s.queue,
      queueIndex: s.queueIndex,
      isSpotifyConnected: s.isSpotifyConnected,
    }))
  );

  const { playTrack, playNext: enginePlayNext } = useAudioPlayerActions();
  const {
    spotifyQueue,
    spotifyPlaylistTracks,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistUri,
    spotifyContextUri,
    playUri,
  } = useSpotifyPlayer();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const { nextTrack, activeDeck, isDirectNextInQueue } = useMemo(() => {
    const isPlayingSelectedPlaylist =
      Boolean(activeSpotifyPlaylistId) &&
      Boolean(activeSpotifyPlaylistUri) &&
      Boolean(spotifyContextUri) &&
      activeSpotifyPlaylistUri === spotifyContextUri &&
      spotifyPlaylistTracks.length > 0;

    // Si la cola local/mix tiene un índice sincronizado exacto, usar queue[queueIndex + 1]
    if (
      !spotifyActive &&
      queueIndex >= 0 &&
      queueIndex + 1 < queue.length &&
      (!currentTrack || queue[queueIndex]?.id === currentTrack.id)
    ) {
      return {
        nextTrack: queue[queueIndex + 1],
        activeDeck: queue,
        isDirectNextInQueue: true,
      };
    }

    const deck = spotifyActive
      ? isPlayingSelectedPlaylist
        ? spotifyPlaylistTracks
        : spotifyQueue.length > 0
          ? spotifyQueue
          : queue
      : queue;

    return {
      nextTrack: getNextTrackFromDeck(deck, currentTrack),
      activeDeck: deck,
      isDirectNextInQueue: false,
    };
  }, [
    spotifyActive,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistUri,
    spotifyContextUri,
    spotifyPlaylistTracks,
    spotifyQueue,
    queue,
    queueIndex,
    currentTrack,
  ]);

  const handlePlayNextTrack = () => {
    if (!nextTrack) return;
    if (nextTrack.sourceType === 'spotify' && (nextTrack.spotifyUri || nextTrack.id) && isSpotifyConnected) {
      const orderedUris = activeDeck
        .map((t) => t.spotifyUri || t.id)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      void playUri(
        nextTrack.spotifyUri || nextTrack.id,
        activeSpotifyPlaylistUri || spotifyContextUri,
        orderedUris,
        { track: nextTrack, queueTracks: activeDeck }
      );
    } else if (isDirectNextInQueue) {
      void enginePlayNext();
    } else {
      void playTrack(nextTrack);
    }
  };

  return (
    <AnimatePresence>
      {nextTrack && (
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
          className="fixed bottom-5 right-4 z-40 hidden xl:flex items-center gap-2.5 h-[64px] max-w-[min(220px,calc(50vw-355px))] pl-2 pr-3 rounded-[20px] aura-chrome-pill ios-glass-chrome liquify-refract cursor-pointer text-left select-none group pointer-events-auto"
          style={{ boxShadow: '0 18px 40px -14px rgba(0,0,0,0.72), var(--liquify-shadow)' }}
        >
          {/* Carátula con Liquify Cover Flip / Swipe y bisel especular */}
          <div className="transition-transform duration-200 group-hover:scale-[1.08] shrink-0">
            <LiquifyCoverArt
              trackKey={nextTrack.id}
              coverUrl={nextTrack.coverUrl}
              youtubeId={nextTrack.youtubeId}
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

NextSongGlassCardInner.displayName = 'NextSongGlassCardInner';

NextSongGlassCard.displayName = 'NextSongGlassCard';
export default NextSongGlassCard;
