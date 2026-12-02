import React, { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useLyrics } from '../../hooks/useLyrics';
import { RADIO_STATIONS } from '../../config/radioStations';
import { AudioEngine } from '../../services/audioEngine';
import { extractDominantColor } from '../../services/colorExtractor';
import type { Track } from '../../types/audio';
import { CoverFlowCarousel, type CoverFlowItem } from './CoverFlowCarousel';

const ACCENT_CYCLE: [string, string][] = [
  ['#00e5ff', '#162847'],
  ['#ff9f0a', '#3a2010'],
  ['#34c759', '#0e2d1d'],
  ['#ff2d55', '#3d1022'],
  ['#a855f7', '#241440'],
];

/**
 * StudioCoverFlowModal — Visualizador Fullscreen Cover Flow 3D con detección real de Spotify,
 * síntesis reactiva sincronizada al BPM cuando Spotify reproduce externamente, fondo Kawarp
 * líquido de la portada y letras sincronizadas en negrita.
 */
export const StudioCoverFlowModal: React.FC = () => {
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const setCoverFlowOpen = useAestheticStore((s) => s.setCoverFlowOpen);

  const { queue, favorites, currentTrack, isPlaying, isSpotifyConnected, currentTime, duration } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      favorites: s.favorites,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      currentTime: s.currentTime,
      duration: s.duration,
    }))
  );

  const {
    playTrack,
    togglePlayPause: localTogglePlayPause,
    playNext: localPlayNext,
    playPrevious: localPlayPrevious,
    playRadioStation,
    seek: localSeek,
  } = useAudioPlayerActions();

  const {
    connectSpotify,
    togglePlayPause: spotifyTogglePlayPause,
    playNext: spotifyPlayNext,
    playPrevious: spotifyPlayPrevious,
    seek: spotifySeek,
  } = useSpotifyPlayer();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const { lyricsData, activeLineIndex } = useLyrics();

  // Historial de canciones detectadas desde Spotify para poblar el carrusel 3D con portadas reales
  const [spotifyHistory, setSpotifyHistory] = useState<Track[]>([]);
  const [dominantPalette, setDominantPalette] = useState<{ primary: string; secondary: string }>({
    primary: '#1DB954',
    secondary: '#10281d',
  });

  useEffect(() => {
    if (!currentTrack || currentTrack.sourceType !== 'spotify') return;
    setSpotifyHistory((prev) => {
      const exists = prev.some((t) => t.id === currentTrack.id);
      if (exists) {
        return prev.map((t) => (t.id === currentTrack.id ? currentTrack : t));
      }
      return [currentTrack, ...prev].slice(0, 12);
    });
  }, [currentTrack]);

  // Extraer color real de la portada actual para el halo y el Kawarp
  useEffect(() => {
    const cover = currentTrack?.coverUrl;
    if (!cover) return;
    let cancelled = false;
    extractDominantColor(cover)
      .then((colors) => {
        if (!cancelled && colors?.primary) {
          setDominantPalette(colors);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.coverUrl]);

  // Combinación inteligente de pistas: pista actual (Spotify/Local) + historial Spotify + cola + favoritos
  const sourceTracks = useMemo(() => {
    const map = new Map<string, Track>();
    if (currentTrack) map.set(currentTrack.id, currentTrack);
    spotifyHistory.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    queue.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    favorites.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return Array.from(map.values());
  }, [currentTrack, spotifyHistory, queue, favorites]);

  const items: CoverFlowItem[] = useMemo(() => {
    if (sourceTracks.length > 0) {
      return sourceTracks.map((t, idx) => {
        const isActiveTrack = currentTrack?.id === t.id;
        const [fallbackAccent, fallbackSec] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
        const accent = isActiveTrack ? dominantPalette.primary : fallbackAccent;
        const secondary = isActiveTrack ? dominantPalette.secondary : fallbackSec;
        return {
          id: t.id,
          title: t.title,
          artist: t.artist || 'Aura3D Studio',
          subtitle:
            t.sourceType === 'spotify'
              ? t.bpm
                ? `SPOTIFY · ${Math.round(t.bpm)} BPM`
                : 'SPOTIFY'
              : t.bpm
                ? `${Math.round(t.bpm)} BPM`
                : t.sourceType?.toUpperCase(),
          coverUrl: t.coverUrl,
          accent,
          secondary,
          sourceType: t.sourceType,
        };
      });
    }

    return RADIO_STATIONS.slice(0, 7).map((st, idx) => {
      const [accent, secondary] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
      return {
        id: `radio-${st.id}`,
        title: st.name,
        artist: st.genre || 'Live Radio 24/7',
        subtitle: 'LIVE RADIO',
        accent,
        secondary,
        sourceType: 'radio',
        demoLyrics: [
          st.name,
          st.genre || 'Transmisión continua en vivo',
          'Atmósfera sonora sin interrupciones',
          'Sintonía directa · Aura3D Flow',
        ],
      };
    });
  }, [sourceTracks, currentTrack?.id, dominantPalette]);

  const lyricsLines = useMemo(
    () => lyricsData.lines.map((l) => ({ time: l.time, text: l.text })),
    [lyricsData.lines]
  );

  // Buffer reutilizable sin allocaciones por frame para síntesis reactiva de Spotify Connect
  const synthRawRef = useRef<Uint8Array>(new Uint8Array(64));
  const spotifySignalRef = useRef({ spotifyActive, isPlaying, bpm: currentTrack?.bpm || 118 });
  spotifySignalRef.current = {
    spotifyActive,
    isPlaying,
    bpm: currentTrack?.bpm && currentTrack.bpm > 50 ? currentTrack.bpm : 118,
  };

  /**
   * Señal híbrida:
   *  - Usa FFT real del AudioEngine siempre que exista audio local / YouTube / Mic / Captura de pestaña.
   *  - Cuando Spotify Connect suena externamente (sin señal FFT directa), genera un pulso musical
   *    sincronizado al BPM de la canción para animar el espectro, el vinilo y el fondo Kawarp.
   */
  const getHybridSignal = useCallback(() => {
    const f = AudioEngine.getInstance().getFrequencyData();
    if (f.energy > 0.015 || f.bass > 0.02) {
      return { bass: f.bass, mids: f.mids, treble: f.highs, energy: f.energy, raw: f.raw };
    }

    const { spotifyActive: sp, isPlaying: playing, bpm } = spotifySignalRef.current;
    if (!sp || !playing) {
      return { bass: 0, mids: 0, treble: 0, energy: 0 };
    }

    const nowSec = performance.now() * 0.001;
    const beatHz = bpm / 60;
    const beatPhase = (nowSec * beatHz) % 1;
    const kick = Math.pow(Math.max(0, 1 - beatPhase * 3.1), 2.4);
    const groove = 0.5 + 0.5 * Math.sin(nowSec * beatHz * Math.PI);
    const bass = Math.min(1, 0.22 + kick * 0.68);
    const mids = Math.min(1, 0.2 + groove * 0.38 + 0.14 * Math.sin(nowSec * 3.1));
    const treble = Math.min(1, 0.15 + 0.28 * Math.abs(Math.sin(nowSec * beatHz * Math.PI * 2 + 0.7)));
    const energy = bass * 0.45 + mids * 0.35 + treble * 0.2;

    const raw = synthRawRef.current;
    for (let i = 0; i < raw.length; i++) {
      const k = i / (raw.length - 1);
      const band = k < 0.28 ? bass : k < 0.68 ? mids : treble;
      const harmonic = 0.72 + 0.28 * Math.sin(nowSec * 4.5 + i * 0.55);
      raw[i] = Math.min(255, Math.max(0, Math.round(band * harmonic * 230)));
    }
    return { bass, mids, treble, energy, raw };
  }, []);

  const handlePlayItem = useCallback(
    (item: CoverFlowItem) => {
      if (sourceTracks.length > 0) {
        const track = sourceTracks.find((t) => t.id === item.id);
        if (!track) return;
        if (currentTrack?.id === track.id) {
          if (spotifyActive) spotifyTogglePlayPause();
          else localTogglePlayPause();
        } else if (track.sourceType === 'spotify') {
          // Spotify Connect controla el dispositivo remoto; alterna reproducción o avanza
          if (spotifyActive) spotifyTogglePlayPause();
          else void playTrack(track);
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
    [
      sourceTracks,
      currentTrack,
      spotifyActive,
      spotifyTogglePlayPause,
      localTogglePlayPause,
      playTrack,
      playRadioStation,
    ]
  );

  const handleSeek = useCallback(
    (timeSec: number) => {
      if (spotifyActive) {
        spotifySeek(Math.round(timeSec * 1000));
      } else {
        localSeek(timeSec);
      }
    },
    [spotifyActive, spotifySeek, localSeek]
  );

  const handleSkipNext = useCallback(() => {
    if (spotifyActive) spotifyPlayNext();
    else localPlayNext();
  }, [spotifyActive, spotifyPlayNext, localPlayNext]);

  const handleSkipPrev = useCallback(() => {
    if (spotifyActive) spotifyPlayPrevious();
    else localPlayPrevious();
  }, [spotifyActive, spotifyPlayPrevious, localPlayPrevious]);

  if (!isCoverFlowOpen) return null;

  return (
    <CoverFlowCarousel
      variant="overlay"
      items={items}
      activeId={currentTrack?.id}
      isPlaying={isPlaying}
      currentTime={currentTime}
      duration={duration}
      onSeekTime={handleSeek}
      onSkipNext={handleSkipNext}
      onSkipPrev={handleSkipPrev}
      sourceInfo={{
        isSpotifyActive: spotifyActive,
        isSpotifyConnected,
        onConnectSpotify: connectSpotify,
      }}
      lyricsLines={lyricsLines}
      activeLyricIndex={activeLineIndex}
      onSeekLyric={handleSeek}
      onPlayItem={handlePlayItem}
      getSignal={getHybridSignal}
      onClose={() => setCoverFlowOpen(false)}
    />
  );
};

export default StudioCoverFlowModal;
