import React, { useMemo, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useLyrics } from '../../hooks/useLyrics';
import { RADIO_STATIONS } from '../../config/radioStations';
import { CoverFlowCarousel, type CoverFlowItem } from './CoverFlowCarousel';

const ACCENT_CYCLE: [string, string][] = [
  ['#00e5ff', '#162847'],
  ['#ff9f0a', '#3a2010'],
  ['#34c759', '#0e2d1d'],
  ['#ff2d55', '#3d1022'],
  ['#a855f7', '#241440'],
];

/**
 * StudioCoverFlowModal — Visualizador Fullscreen Cover Flow 3D con fondo Kawarp líquido
 * y letras sincronizadas en negrita (conectado a useLyrics, cola real y emisoras 24/7).
 */
export const StudioCoverFlowModal: React.FC = () => {
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const setCoverFlowOpen = useAestheticStore((s) => s.setCoverFlowOpen);

  const { queue, favorites, currentTrack, isPlaying } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      favorites: s.favorites,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
    }))
  );

  const { playTrack, togglePlayPause, playRadioStation, seek } = useAudioPlayerActions();
  const { lyricsData, activeLineIndex } = useLyrics();

  const sourceTracks = useMemo(() => {
    if (queue.length > 0) return queue;
    if (favorites.length > 0) return favorites;
    return [];
  }, [queue, favorites]);

  const items: CoverFlowItem[] = useMemo(() => {
    if (sourceTracks.length > 0) {
      return sourceTracks.map((t, idx) => {
        const [accent, secondary] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
        return {
          id: t.id,
          title: t.title,
          artist: t.artist || 'Aura3D Studio',
          subtitle: t.bpm ? `${Math.round(t.bpm)} BPM` : t.sourceType?.toUpperCase(),
          coverUrl: t.coverUrl,
          accent,
          secondary,
        };
      });
    }

    return RADIO_STATIONS.slice(0, 7).map((st, idx) => {
      const [accent, secondary] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
      return {
        id: `radio-${st.id}`,
        title: st.name,
        artist: st.genre || 'Live Radio 24/7',
        subtitle: 'LIVE STREAM',
        accent,
        secondary,
        demoLyrics: [
          st.name,
          st.genre || 'Transmisión continua en vivo',
          'Atmósfera sonora sin interrupciones',
          'Sintonía directa · Aura3D Flow',
        ],
      };
    });
  }, [sourceTracks]);

  const lyricsLines = useMemo(
    () => lyricsData.lines.map((l) => ({ time: l.time, text: l.text })),
    [lyricsData.lines]
  );

  const handlePlayItem = useCallback(
    (item: CoverFlowItem) => {
      if (sourceTracks.length > 0) {
        const track = sourceTracks.find((t) => t.id === item.id);
        if (!track) return;
        if (currentTrack?.id === track.id) {
          togglePlayPause();
        } else {
          void playTrack(track);
        }
        return;
      }

      const radioId = item.id.replace(/^radio-/, '');
      const station = RADIO_STATIONS.find((r) => r.id === radioId);
      if (station) {
        void playRadioStation(station);
      }
    },
    [sourceTracks, currentTrack, togglePlayPause, playTrack, playRadioStation]
  );

  if (!isCoverFlowOpen) return null;

  return (
    <CoverFlowCarousel
      variant="overlay"
      items={items}
      activeId={currentTrack?.id}
      isPlaying={isPlaying}
      lyricsLines={lyricsLines}
      activeLyricIndex={activeLineIndex}
      onSeekLyric={(time) => seek(time)}
      onPlayItem={handlePlayItem}
      onClose={() => setCoverFlowOpen(false)}
    />
  );
};

export default StudioCoverFlowModal;
