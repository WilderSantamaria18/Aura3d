import React, { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer, isSpotifyQueueDetached } from '../../hooks/useSpotifyPlayer';
import { getTrackCanonicalKey, isSameTrack, isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useLyrics } from '../../hooks/useLyrics';
import { RADIO_STATIONS } from '../../config/radioStations';
import { AudioEngine } from '../../services/audioEngine';
import { extractDominantColor } from '../../services/colorExtractor';
import type { Track } from '../../types/audio';
import { CoverFlowCarousel, type CoverFlowItem } from './CoverFlowCarousel';

const ACCENT_CYCLE: [string, string][] = [
  ['#38bdf8', '#162847'],
  ['#ffb340', '#3a2010'],
  ['#34c759', '#0e2d1d'],
  ['#fb7185', '#3d1022'],
  ['#a78bfa', '#241440'],
];

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)(\?|$)/i;

/**
 * StudioCoverFlowModal — Visualizador Fullscreen Cover Flow 3D conectado a:
 *  - Cola en vivo y playlists reales de Spotify
 *  - Gases difuminados perimetrales + Kawarp líquido de portada
 *  - Reproducción de Video HD (YouTube / video local) con letras superpuestas en zona segura
 */
export const StudioCoverFlowModal: React.FC = () => {
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  if (!isCoverFlowOpen) return null;
  return <StudioCoverFlowContent />;
};

const StudioCoverFlowContent: React.FC = () => {
  const isCoverFlowOpen = true;
  const setCoverFlowOpen = useAestheticStore((s) => s.setCoverFlowOpen);

  const { queue, favorites, currentTrack, isPlaying, isSpotifyConnected, duration, activeMusicPlatform, isSpotifyYouTubeFallback } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      favorites: s.favorites,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      duration: s.duration,
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyYouTubeFallback: s.isSpotifyYouTubeFallback,
    }))
  );

  const {
    playTrack,
    playSavedTrack,
    togglePlayPause: localTogglePlayPause,
    playNext: localPlayNext,
    playPrevious: localPlayPrevious,
    playRadioStation,
    seek: localSeek,
  } = useAudioPlayerActions();

  const {
    spotifyQueue,
    spotifyContextUri,
    spotifyPlaylists,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistName,
    activeSpotifyPlaylistUri,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylists,
    isLoadingSpotifyPlaylistTracks,
    selectSpotifyPlaylist,
    refreshSpotifyQueue,
    refreshSpotifyPlaylists,
    connectSpotify,
    playUri,
    togglePlayPause: spotifyTogglePlayPause,
    playNext: spotifyPlayNext,
    playPrevious: spotifyPlayPrevious,
    seek: spotifySeek,
  } = useSpotifyPlayer();

  // Playlist elegida explícitamente DENTRO de Cover Flow (aislada de las vistas previas de Catálogo)
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  // Al abrir Cover Flow, volver siempre a la cola activa real (nunca a una vista previa de Catálogo)
  const refreshedOnOpenRef = useRef(false);
  useEffect(() => {
    if (!isCoverFlowOpen) {
      refreshedOnOpenRef.current = false;
      return;
    }
    setSelectedPlaylistId(null);
    if (!isSpotifyConnected || refreshedOnOpenRef.current) return;
    refreshedOnOpenRef.current = true;
    void refreshSpotifyPlaylists();
    if (!isSpotifyQueueDetached()) {
      void refreshSpotifyQueue();
    }
  }, [isCoverFlowOpen, isSpotifyConnected, refreshSpotifyPlaylists, refreshSpotifyQueue]);

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const { lyricsData, activeLineIndex } = useLyrics();

  const [spotifyHistory, setSpotifyHistory] = useState<Track[]>([]);
  const [dominantPalette, setDominantPalette] = useState<{ primary: string; secondary: string }>({
    primary: '#1DB954',
    secondary: '#10281d',
  });

  useEffect(() => {
    return usePlayerStore.subscribe((state, prev) => {
      const tr = state.currentTrack;
      if (!tr || tr === prev.currentTrack || tr.sourceType !== 'spotify') return;
      setSpotifyHistory((list) => {
        const exists = list.some((t) => t.id === tr.id);
        if (exists) return list.map((t) => (t.id === tr.id ? tr : t));
        return [tr, ...list].slice(0, 12);
      });
    });
  }, []);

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

  // Combinación viva en orden ESTABLE:
  // Cuando Spotify está activo, mostrar estrictamente la cola/playlist REAL de Spotify (sin mezclar pistas locales/YouTube)
  // Usando clave canónica (spotifyUri || id) para no duplicar currentTrack cuando su ID es 'spotify_...'
  const sourceTracks = useMemo(() => {
    const map = new Map<string, Track>();
    const push = (t: Track | null | undefined) => {
      if (!t || !t.id) return;
      const key = getTrackCanonicalKey(t);
      if (!map.has(key)) map.set(key, t);
    };

    // 1. Solo si el usuario eligió una playlist explícitamente DENTRO de Cover Flow
    if (
      isSpotifyConnected &&
      selectedPlaylistId &&
      selectedPlaylistId === activeSpotifyPlaylistId
    ) {
      if (spotifyPlaylistTracks.length > 0) {
        spotifyPlaylistTracks.forEach(push);
        return Array.from(map.values());
      }
      spotifyQueue.forEach(push);
      if (currentTrack && !map.has(getTrackCanonicalKey(currentTrack))) {
        return [currentTrack, ...Array.from(map.values())];
      }
      return Array.from(map.values());
    }

    // 2. Si Spotify está sonando activamente, mostrar su cola real + canción en curso siempre presente
    if (spotifyActive) {
      spotifyQueue.forEach(push);
      if (map.size < 3) {
        spotifyHistory.forEach(push);
      }
      if (currentTrack && !map.has(getTrackCanonicalKey(currentTrack))) {
        return [currentTrack, ...Array.from(map.values())];
      }
      return Array.from(map.values());
    }

    // 3. Reproducción local / YouTube / Favoritos (o respaldo de Spotify si no hay cola local)
    queue.forEach(push);
    favorites.forEach(push);
    if (isSpotifyConnected && map.size === 0) {
      spotifyQueue.forEach(push);
    }

    if (currentTrack && !map.has(getTrackCanonicalKey(currentTrack))) {
      return [currentTrack, ...Array.from(map.values())];
    }
    return Array.from(map.values());
  }, [
    spotifyActive,
    currentTrack,
    isSpotifyConnected,
    selectedPlaylistId,
    activeSpotifyPlaylistId,
    spotifyPlaylistTracks,
    spotifyQueue,
    spotifyHistory,
    queue,
    favorites,
  ]);

  const items: CoverFlowItem[] = useMemo(() => {
    if (sourceTracks.length > 0) {
      return sourceTracks.map((t, idx) => {
        const canonicalId = getTrackCanonicalKey(t);
        const isActiveTrack = isSameTrack(currentTrack, t);
        const [fallbackAccent, fallbackSec] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
        const accent = isActiveTrack ? dominantPalette.primary : fallbackAccent;
        const secondary = isActiveTrack ? dominantPalette.secondary : fallbackSec;
        const ytId = t.youtubeId || (t.id.startsWith('yt_') ? t.id.replace(/^yt_/, '') : undefined);
        const directVideo = t.url && VIDEO_EXT_RE.test(t.url) ? t.url : undefined;
        return {
          id: canonicalId,
          title: t.title,
          artist: t.artist || '',
          subtitle:
            ytId || directVideo
              ? 'VIDEO HD'
              : t.album || undefined,
          coverUrl: t.coverUrl,
          accent,
          secondary,
          sourceType: t.sourceType,
          spotifyUri: t.spotifyUri,
          youtubeId: ytId,
          videoUrl: directVideo,
        };
      });
    }

    return RADIO_STATIONS.slice(0, 7).map((st, idx) => {
      const [accent, secondary] = ACCENT_CYCLE[idx % ACCENT_CYCLE.length];
      return {
        id: `radio-${st.id}`,
        title: st.name,
        artist: st.genre || 'Radio 24/7',
        subtitle: 'RADIO',
        accent,
        secondary,
        sourceType: 'radio',
        demoLyrics: [
          st.name,
          st.genre || 'Transmisión continua',
          'Atmósfera sonora sin interrupciones',
          'Sintonía directa · Aura3D Flow',
        ],
      };
    });
  }, [sourceTracks, currentTrack, dominantPalette]);

  // Precarga de portadas vecinas (patrón Liquify: elimina parpadeos al pasar de canción)
  useEffect(() => {
    if (!isCoverFlowOpen || items.length === 0) return;
    const activeIdx = currentTrack?.id ? items.findIndex((it) => it.id === currentTrack.id) : 0;
    const base = activeIdx >= 0 ? activeIdx : 0;
    const neighbors = [items[base - 1], items[base + 1], items[base + 2]];
    for (const item of neighbors) {
      if (!item?.coverUrl) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = item.coverUrl;
    }
  }, [isCoverFlowOpen, items, currentTrack?.id]);

  const lyricsLines = useMemo(
    () => lyricsData.lines.map((l) => ({ time: l.time, text: l.text })),
    [lyricsData.lines]
  );

  const synthRawRef = useRef<Uint8Array>(new Uint8Array(64));
  const spotifySignalRef = useRef({ spotifyActive, isPlaying, bpm: currentTrack?.bpm || 118 });
  useEffect(() => {
    spotifySignalRef.current = {
      spotifyActive,
      isPlaying,
      bpm: currentTrack?.bpm && currentTrack.bpm > 50 ? currentTrack.bpm : 118,
    };
  }, [spotifyActive, isPlaying, currentTrack?.bpm]);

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
    const bass = Math.min(1, 0.24 + kick * 0.68);
    const mids = Math.min(1, 0.22 + groove * 0.38 + 0.14 * Math.sin(nowSec * 3.1));
    const treble = Math.min(1, 0.16 + 0.28 * Math.abs(Math.sin(nowSec * beatHz * Math.PI * 2 + 0.7)));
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
        const track = sourceTracks.find(
          (t) =>
            getTrackCanonicalKey(t) === item.id ||
            t.id === item.id ||
            (Boolean(item.spotifyUri) && t.spotifyUri === item.spotifyUri)
        );
        if (!track) return;
        if (isSameTrack(currentTrack, track)) {
          if (spotifyActive) spotifyTogglePlayPause();
          else localTogglePlayPause();
        } else if (track.sourceType === 'spotify' && track.spotifyUri && isSpotifyConnected) {
          // Conservar SIEMPRE la playlist/contexto activo y pasar el resto de URIs como respaldo
          // para que Spotify nunca borre la lista ni pierda la sincronización.
          const clickedIdx = sourceTracks.findIndex(
            (t) =>
              getTrackCanonicalKey(t) === item.id ||
              t.id === item.id ||
              (Boolean(item.spotifyUri) && t.spotifyUri === item.spotifyUri)
          );
          const orderedUris = (clickedIdx >= 0 ? sourceTracks.slice(clickedIdx) : sourceTracks)
            .map((t) => t.spotifyUri || t.id)
            .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
          const contextToUse = activeSpotifyPlaylistUri || spotifyContextUri;
          void playUri(track.spotifyUri, contextToUse, orderedUris);
        } else {
          const hasDirectSource = Boolean(
            track.file ||
              track.url ||
              track.youtubeId ||
              track.id.startsWith('yt_')
          );
          if (hasDirectSource) {
            void playTrack(track).catch(() => undefined);
          } else {
            void playSavedTrack(track).catch(() => undefined);
          }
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
      isSpotifyConnected,
      activeSpotifyPlaylistUri,
      spotifyContextUri,
      playUri,
      spotifyTogglePlayPause,
      localTogglePlayPause,
      playTrack,
      playSavedTrack,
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

  return (
    <CoverFlowCarousel
      key="studio-cover-flow-modal"
      variant="overlay"
      items={items}
      activeId={currentTrack ? getTrackCanonicalKey(currentTrack) : undefined}
      isPlaying={isPlaying}
      duration={duration}
      onSeekTime={handleSeek}
      onSkipNext={handleSkipNext}
      onSkipPrev={handleSkipPrev}
      sourceInfo={{
        isSpotifyActive: spotifyActive,
        isSpotifyConnected,
        activeMusicPlatform,
        isSpotifyYouTubeFallback: Boolean(isSpotifyYouTubeFallback && currentTrack?.sourceType === 'spotify'),
        onConnectSpotify: connectSpotify,
        playlists: spotifyPlaylists,
        activePlaylistId: selectedPlaylistId,
        activePlaylistName:
          selectedPlaylistId && selectedPlaylistId === activeSpotifyPlaylistId
            ? activeSpotifyPlaylistName
            : null,
        isLoadingPlaylists: isLoadingSpotifyPlaylists,
        isLoadingPlaylistTracks:
          Boolean(selectedPlaylistId) && isLoadingSpotifyPlaylistTracks,
        onSelectPlaylist: (id) => {
          setSelectedPlaylistId(id);
          void selectSpotifyPlaylist(id);
        },
        onRefreshPlaylists: () => {
          void refreshSpotifyPlaylists();
          void refreshSpotifyQueue();
        },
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
