import React, { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Music, SkipForward } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';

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
export const NextSongGlassCard: React.FC<NextSongGlassCardProps> = ({ shouldHideUI }) => {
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
    }))
  );

  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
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
    if (spotifyActive) {
      const deck =
        activeSpotifyPlaylistId && spotifyPlaylistTracks.length > 0
          ? spotifyPlaylistTracks
          : spotifyQueue;
      if (!deck.length) return null;
      const curIdx = currentTrack ? deck.findIndex((t) => t.id === currentTrack.id) : -1;
      if (curIdx >= 0 && curIdx + 1 < deck.length) return deck[curIdx + 1];
      return deck.find((t) => t.id !== currentTrack?.id) || null;
    }

    if (!queue.length) return null;
    const curIdx = currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
    if (curIdx >= 0 && curIdx + 1 < queue.length) return queue[curIdx + 1];
    return queue.find((t) => t.id !== currentTrack?.id) || null;
  }, [spotifyActive, activeSpotifyPlaylistId, spotifyPlaylistTracks, spotifyQueue, queue, currentTrack]);

  const blocked =
    !hasStarted ||
    shouldHideUI ||
    isCoverFlowOpen ||
    isLyricsOpen ||
    isKaraokeFullscreen ||
    isSidebarOpen ||
    isBlobPanelOpen ||
    isVisualizerSettingsOpen ||
    isMiniPlayerOpen ||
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
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
          onClick={handlePlayNextTrack}
          title={`Reproducir siguiente: ${nextTrack.title} — ${nextTrack.artist}`}
          aria-label={`Siguiente canción: ${nextTrack.title} de ${nextTrack.artist}`}
          className="fixed bottom-6 right-5 z-40 hidden xl:flex items-center gap-3 h-[68px] max-w-[258px] pl-2.5 pr-3.5 rounded-[22px] ios-glass-chrome ios-press cursor-pointer text-left select-none group pointer-events-auto"
        >
          {/* Carátula con Liquify 3D Cover Flip al cambiar la siguiente canción */}
          <div
            className="relative w-[48px] h-[48px] rounded-[13px] overflow-hidden shrink-0 transition-transform duration-200 group-hover:scale-105"
            style={{ perspective: 480, boxShadow: 'var(--liquify-shadow)' }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={nextTrack.id}
                initial={{ rotateY: -90, opacity: 0.4 }}
                animate={{ rotateY: 0, opacity: 1 }}
                exit={{ rotateY: 90, opacity: 0.4 }}
                transition={{ duration: 0.34, ease: [0.2, 0.8, 0.2, 1] }}
                className="w-full h-full flex items-center justify-center bg-white/[0.06]"
              >
                {nextTrack.coverUrl ? (
                  <img
                    src={nextTrack.coverUrl}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Music className="w-4 h-4 text-white/45" />
                )}
              </motion.div>
            </AnimatePresence>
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
};

export default NextSongGlassCard;
