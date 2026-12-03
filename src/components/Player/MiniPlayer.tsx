/**
 * Aura Player (MiniPlayer) — Hoja Flotante iOS Liquid Glass sin redundancias.
 *
 * El transporte principal (Play/Pause, Anterior/Siguiente, Progreso, Volumen y Zen)
 * vive en `LiquidPlaybackDock`. Aura Player se enfoca en lo que el dock no ofrece:
 *  1. Ahora: Escenario de Video HD (YouTube 16:9) o Carátula / Vinilo Liquify + accesos directos.
 *  2. Buscar: Buscador Spotlight de canciones y playlists en YouTube Music.
 *  3. Cola: Cola activa (Spotify o local) con salto directo y subida rápida de archivos.
 *  4. Tono: Balance de 3 bandas (Bajos/Medios/Agudos), acceso al Ecualizador 10 bandas y respaldo JSON.
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Search,
  ListMusic,
  Disc3,
  X,
  Loader2,
  ExternalLink,
  Music,
  Radio,
  Upload,
  Sparkles,
  Heart,
  Maximize2,
  Download,
  SlidersHorizontal,
  RotateCw,
  Image as ImageIcon,
  Layers,
  AlignLeft,
  Sliders,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayer, type YouTubeSearchResult } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSameTrack, isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { StorageService } from '../../services/storageService';
import { GlobalYouTubePlayer } from './GlobalYouTubePlayer';
import { HolographicAlbumSleeve } from './HolographicAlbumSleeve';
import { LiquifyCoverArt } from './LiquifyCoverArt';
import { IOS_SPRING } from '../../motion/iosSprings';

type AuraPlayerTab = 'player' | 'search' | 'queue' | 'tone';

const formatTime = (seconds: number): string => {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

const YouTubeIcon: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const TONE_PRESETS = [
  { name: 'Flat', bass: 0, mids: 0, treble: 0 },
  { name: 'Bass', bass: 5, mids: -1, treble: 1 },
  { name: 'Vocal', bass: -2, mids: 4, treble: 3 },
  { name: 'Club', bass: 6, mids: 1, treble: 4 },
] as const;

export const MiniPlayer: React.FC = () => {
  const {
    currentTrack,
    isPlaying,
    queue,
    queueIndex,
    loadYouTubeTrack,
    loadAudioFile,
    playTrack,
    searchYouTube,
    loadYouTubePlaylist,
    fetchRelatedTracks,
    isSearching,
    searchResults,
    error: audioError,
  } = useAudioPlayer();

  const {
    isLucid,
    lucidTheme,
    setQueue,
    favorites,
    toggleFavorite,
    threeBandEQ,
    setThreeBandGain,
    isMiniPlayerOpen,
    setMiniPlayerOpen,
    isVideoTheaterOpen,
    setVideoTheaterOpen,
    setEqualizerOpen,
    setLyricsOpen,
    setSidebarOpen,
    isUiIdle,
    isUiHidden,
    playbackStatus,
    playbackMessage,
  } = usePlayerStore(
    useShallow((s) => ({
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      setQueue: s.setQueue,
      favorites: s.favorites,
      toggleFavorite: s.toggleFavorite,
      threeBandEQ: s.threeBandEQ,
      setThreeBandGain: s.setThreeBandGain,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
      setVideoTheaterOpen: s.setVideoTheaterOpen,
      setEqualizerOpen: s.setEqualizerOpen,
      setLyricsOpen: s.setLyricsOpen,
      setSidebarOpen: s.setSidebarOpen,
      isUiIdle: s.isUiIdle,
      isUiHidden: s.blobSettings?.isUiHidden ?? false,
      playbackStatus: s.playbackStatus,
      playbackMessage: s.playbackMessage,
    }))
  );

  const { liquifyVinylMode, setLiquifyVinylMode, setCoverFlowOpen } = useAestheticStore(
    useShallow((s) => ({
      liquifyVinylMode: s.liquifyVinylMode,
      setLiquifyVinylMode: s.setLiquifyVinylMode,
      setCoverFlowOpen: s.setCoverFlowOpen,
    }))
  );

  const [activeTab, setActiveTab] = useState<AuraPlayerTab>('player');
  const [prefersArtwork, setPrefersArtwork] = useState(false);
  const [searchFilter, setSearchFilter] = useState<'video' | 'playlist'>('video');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    isSpotifyConnected,
    spotifyQueue,
    spotifyPlaylistTracks,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistUri,
    spotifyContextUri,
    playUri,
  } = useSpotifyPlayer();

  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const visibleQueue = spotifyActive
    ? activeSpotifyPlaylistId && spotifyPlaylistTracks.length > 0
      ? spotifyPlaylistTracks
      : spotifyQueue.length > 0
        ? spotifyQueue
        : queue
    : queue;

  // Cerrar con Escape
  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMiniPlayerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMiniPlayerOpen, setMiniPlayerOpen]);

  // Búsqueda con debounce en YouTube Music
  useEffect(() => {
    if (isMiniPlayerOpen && activeTab === 'search') {
      searchYouTube(searchQuery, false, searchFilter);
    }
  }, [isMiniPlayerOpen, searchQuery, activeTab, searchFilter, searchYouTube]);

  const showNotice = (msg: string) => {
    setBackupNotice(msg);
    window.setTimeout(() => setBackupNotice(null), 2600);
  };

  const handleExportJSON = () => {
    try {
      const data = {
        version: 'aura3d_v1',
        exportedAt: new Date().toISOString(),
        favorites,
        playlists: StorageService.getPlaylists(),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Aura3D_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showNotice('Respaldo exportado');
    } catch {
      showNotice('No se pudo exportar el respaldo');
    }
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (Array.isArray(parsed.favorites)) {
          usePlayerStore.setState({ favorites: parsed.favorites });
          StorageService.saveFavorites(parsed.favorites);
        }
        if (Array.isArray(parsed.playlists)) {
          StorageService.savePlaylists(parsed.playlists);
        }
        showNotice('Respaldo restaurado');
      } catch {
        showNotice('Archivo JSON no válido');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSelectYouTubeTrack = async (item: YouTubeSearchResult) => {
    setLoadingTrackId(item.id);
    try {
      if (item.type === 'playlist') {
        setActiveTab('player');
        await loadYouTubePlaylist(item.id, item.title, item.artist);
        return;
      }

      const track = await loadYouTubeTrack(item.id, {
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
      });
      setActiveTab('player');

      // Cola limpia anclada a la pista elegida + historial inmediato (máx 10 previas)
      const liveState = usePlayerStore.getState();
      const prevHistory = liveState.queue
        .slice(Math.max(0, liveState.queueIndex - 10), liveState.queueIndex + 1)
        .filter((t) => t.id !== track.id && t.youtubeId !== item.id);
      const baseQueue = [...prevHistory, track];
      const anchorIndex = baseQueue.length - 1;
      setQueue(baseQueue, anchorIndex);

      // Cargar el Mix oficial de YouTube (`RD<videoId>`) verificando que siga siendo la canción activa
      fetchRelatedTracks(item.id, item.title, item.artist, item.duration).then((mixTracks) => {
        if (!mixTracks || mixTracks.length === 0) return;
        const latest = usePlayerStore.getState();
        const active = latest.currentTrack;
        // Evitar desincronización si el usuario ya cambió a otra canción mientras cargaba el Mix
        if (!active || (active.id !== track.id && active.youtubeId !== item.id)) return;

        const currentIdx = latest.queue.findIndex(
          (t) => t.id === active.id || (Boolean(active.youtubeId) && t.youtubeId === active.youtubeId)
        );
        const prefix =
          currentIdx >= 0
            ? latest.queue.slice(0, currentIdx + 1)
            : [active];
        const existingIds = new Set(prefix.flatMap((t) => [t.id, t.youtubeId].filter(Boolean)));
        const freshMix = mixTracks.filter(
          (r) => !existingIds.has(r.id) && !(r.youtubeId && existingIds.has(r.youtubeId))
        );
        if (freshMix.length > 0) {
          usePlayerStore.setState({
            queue: [...prefix, ...freshMix],
            queueIndex: prefix.length - 1,
          });
        }
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.error('[MiniPlayer] Error playing search result:', err);
    } finally {
      setLoadingTrackId(null);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await loadAudioFile(e.target.files[0]);
      setActiveTab('player');
    }
    e.target.value = '';
  };

  const isCurrentFav = currentTrack
    ? favorites.some(
        (t) =>
          t.id === currentTrack.id ||
          (Boolean(currentTrack.youtubeId) && t.youtubeId === currentTrack.youtubeId)
      )
    : false;

  const title = currentTrack?.title || 'Sin reproducción';
  const artist = currentTrack?.artist || 'Aura3D Studio';
  const coverUrl = currentTrack?.coverUrl;
  const sourceType = currentTrack?.sourceType || 'local';
  const isVideoTrack = Boolean(
    currentTrack &&
      (sourceType === 'youtube' ||
        Boolean(currentTrack.youtubeId) ||
        currentTrack.id?.startsWith('yt_'))
  );
  const showVideoView = isVideoTrack && !prefersArtwork;

  const palette = useChameleonPalette();
  const accentColor = isLucid ? lucidTheme?.primary || palette.primary : palette.primary;
  const isEffectivelyHidden = isUiHidden || (isUiIdle && isPlaying);
  const hasToneBoost =
    threeBandEQ.bass !== 0 || threeBandEQ.mids !== 0 || threeBandEQ.treble !== 0;

  const sourceBadge = useMemo(() => {
    switch (sourceType) {
      case 'youtube':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-red-500/15 text-red-200 border border-red-400/25">
            <YouTubeIcon className="w-2.5 h-2.5 text-red-400" />
            YouTube
          </span>
        );
      case 'spotify':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 text-emerald-200 border border-emerald-400/25">
            <Music className="w-2.5 h-2.5 text-emerald-400" />
            Spotify
          </span>
        );
      case 'mic':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium ios-glass-tile text-white/85">
            <Radio className="w-2.5 h-2.5 text-white/80" />
            Mic
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium ios-glass-tile text-white/80">
            <Disc3 className="w-2.5 h-2.5 text-white/75" />
            Local
          </span>
        );
    }
  }, [sourceType]);

  if (!isMiniPlayerOpen) return null;

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac"
        onChange={handleFileSelect}
        className="hidden"
      />
      <input
        ref={jsonImportInputRef}
        type="file"
        accept=".json"
        onChange={handleImportJSON}
        className="hidden"
      />

      <AnimatePresence>
        {!isEffectivelyHidden && (
          <motion.aside
            role="dialog"
            aria-label="Aura Player"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={IOS_SPRING.sheet}
            className="fixed bottom-[114px] sm:bottom-[104px] inset-x-2.5 sm:inset-x-auto sm:left-5 z-50 sm:w-[372px] max-h-[calc(100dvh-11.5rem)] flex flex-col rounded-[28px] overflow-hidden ios-glass-sheet pointer-events-auto select-none font-sans text-white"
            style={{
              borderColor: isLucid ? lucidTheme.borderColor : palette.border,
            }}
          >
            {/* Cabecera iOS Editorial */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5 border-b border-white/[0.08] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: accentColor }}
                />
                <span className="font-aesthetic text-[15px] text-white tracking-tight truncate">
                  Aura Player
                </span>
                {sourceBadge}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => toggleFavorite(currentTrack)}
                    className={`w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center cursor-pointer ${
                      isCurrentFav ? 'text-rose-400' : 'text-white/70 hover:text-white'
                    }`}
                    aria-label={isCurrentFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                    title={isCurrentFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                  >
                    <Heart className={`w-3.5 h-3.5 ${isCurrentFav ? 'fill-rose-400' : ''}`} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMiniPlayerOpen(false)}
                  className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                  aria-label="Cerrar Aura Player"
                  title="Cerrar (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Navegación segmentada iOS (4 pestañas claras sin redundancias) */}
            <div className="px-3.5 pt-2.5 pb-2 shrink-0">
              <div
                role="tablist"
                aria-label="Secciones de Aura Player"
                className="relative grid grid-cols-4 items-center gap-0.5 p-1 rounded-[18px] liquify-segment-track"
              >
                {(
                  [
                    { id: 'player', label: 'Reproductor', shortLabel: 'Ahora', icon: Disc3, badge: 0 },
                    { id: 'search', label: 'Buscar canciones', shortLabel: 'Buscar', icon: Search, badge: 0 },
                    { id: 'queue', label: `Cola (${visibleQueue.length})`, shortLabel: 'Cola', icon: ListMusic, badge: visibleQueue.length },
                    { id: 'tone', label: 'Tono y sonido', shortLabel: 'Tono', icon: SlidersHorizontal, badge: 0, dot: hasToneBoost },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={tab.label}
                      title={tab.label}
                      onClick={() => {
                        setActiveTab(tab.id);
                        if (tab.id === 'search') {
                          window.setTimeout(() => searchInputRef.current?.focus(), 100);
                        }
                      }}
                      className={`relative py-1.5 px-1 min-h-[42px] transition-colors flex flex-col items-center justify-center gap-0.5 rounded-[14px] z-10 cursor-pointer ${
                        isActive ? 'text-[#05080f] font-bold' : 'text-white/65 hover:text-white font-medium'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="miniplayer-tab"
                          className="absolute inset-0 rounded-[14px] ios-pill-active"
                          transition={IOS_SPRING.snappy}
                        />
                      )}
                      <span className="relative flex items-center justify-center z-10">
                        <Icon className="w-3.5 h-3.5" />
                        {tab.badge > 0 && (
                          <span
                            className={`absolute -top-1.5 -right-3 min-w-[14px] h-[14px] px-1 rounded-full text-[9px] font-mono font-bold tabular-nums flex items-center justify-center pointer-events-none ${
                              isActive ? 'bg-[#05080f] text-white' : 'bg-white/20 text-white'
                            }`}
                          >
                            {tab.badge > 99 ? '99+' : tab.badge}
                          </span>
                        )}
                        {'dot' in tab && tab.dot && (
                          <span
                            className={`absolute -top-0.5 -right-1.5 w-1.5 h-1.5 rounded-full ${
                              isActive ? 'bg-[#05080f]' : 'bg-[#34c759]'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                      </span>
                      <span className="relative z-10 text-[10px] leading-none tracking-tight truncate max-w-full">
                        {tab.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Contenido de pestaña */}
            <div className="px-4 pb-4 pt-1 flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3">
              {/* ── TAB 1: AHORA (Video HD o Carátula + Accesos de Escenario) ── */}
              {activeTab === 'player' && (
                <div className="flex flex-col gap-3">
                  {isVideoTrack && showVideoView ? (
                    <div className="flex flex-col gap-2.5">
                      {/* Contenedor 16:9 exacto separado del borde para alineación del portal YouTube */}
                      <div className="rounded-2xl overflow-hidden border border-white/15 bg-black shadow-xl">
                        <div data-youtube-host="mini" className="relative w-full aspect-video bg-black">
                          <GlobalYouTubePlayer
                            showVideoInPlayer={isMiniPlayerOpen && activeTab === 'player' && showVideoView && !isVideoTheaterOpen}
                            borderRadius="15px"
                            interactive={true}
                            className="absolute inset-0 w-full h-full"
                          />
                        </div>
                      </div>

                      {/* Barra limpia de acciones de video */}
                      <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-2xl liquify-card">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPrefersArtwork(true)}
                            className="h-7 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-semibold text-white/85 hover:text-white flex items-center gap-1 cursor-pointer"
                            title="Cambiar a vista de carátula"
                          >
                            <ImageIcon className="w-3 h-3" />
                            <span>Carátula</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setVideoTheaterOpen(true)}
                            className="h-7 px-2.5 rounded-full ios-pill-active ios-press text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            title="Abrir video en Modo Teatro (T)"
                          >
                            <Maximize2 className="w-3 h-3" />
                            <span>Teatro</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => window.dispatchEvent(new CustomEvent('aura:youtube-reload'))}
                            className="w-7 h-7 rounded-full hover:bg-white/10 text-white/65 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                            title="Recargar video"
                            aria-label="Recargar video"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>

                          {currentTrack?.youtubeId && (
                            <a
                              href={`https://www.youtube.com/watch?v=${currentTrack.youtubeId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-7 h-7 rounded-full hover:bg-white/10 text-white/65 hover:text-white flex items-center justify-center transition-colors"
                              title="Abrir en YouTube"
                              aria-label="Abrir en YouTube"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="text-center px-1">
                        <h3 className="font-aesthetic text-[17px] text-white tracking-[-0.025em] truncate">
                          {title}
                        </h3>
                        <p className="font-editorial-serif italic text-[14.5px] text-white/70 truncate mt-0.5">
                          {artist}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5 pt-1">
                      {liquifyVinylMode ? (
                        <div className="relative flex items-center justify-center py-1">
                          <LiquifyCoverArt
                            trackKey={currentTrack?.id || title}
                            coverUrl={coverUrl}
                            alt={title}
                            isPlaying={isPlaying}
                            allowVinyl={true}
                            showTonearm={true}
                            className="w-[188px] h-[188px] sm:w-[204px] sm:h-[204px]"
                            iconSizeClass="w-9 h-9"
                          />
                        </div>
                      ) : (
                        <HolographicAlbumSleeve
                          coverUrl={coverUrl}
                          title={title}
                          artist={artist}
                          isPlaying={isPlaying}
                          accentColor={accentColor}
                          palette={palette}
                          isVideoTrack={isVideoTrack}
                          onShowVideo={() => setPrefersArtwork(false)}
                        />
                      )}

                      {/* Selector limpio Carátula / Vinilo / Video */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLiquifyVinylMode(!liquifyVinylMode)}
                          className={`h-7 px-3 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer ios-press ${
                            liquifyVinylMode
                              ? 'ios-pill-active'
                              : 'ios-glass-tile text-white/75 hover:text-white'
                          }`}
                        >
                          <Disc3 className={`w-3 h-3 ${liquifyVinylMode && isPlaying ? 'animate-spin' : ''}`} />
                          <span>{liquifyVinylMode ? 'Vinilo activo' : 'Ver vinilo'}</span>
                        </button>

                        {isVideoTrack && (
                          <button
                            type="button"
                            onClick={() => setPrefersArtwork(false)}
                            className="h-7 px-3 rounded-full ios-glass-tile ios-press text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                          >
                            Ver video
                          </button>
                        )}
                      </div>

                      <div className="text-center w-full px-2">
                        <h3 className="font-aesthetic text-[17px] sm:text-[18px] text-white tracking-[-0.025em] truncate">
                          {title}
                        </h3>
                        <p className="font-editorial-serif italic text-[14.5px] text-white/70 truncate mt-0.5">
                          {artist}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Accesos rápidos del estudio (sin repetir transporte ni volumen del dock) */}
                  <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => {
                        setMiniPlayerOpen(false);
                        setCoverFlowOpen(true);
                      }}
                      className="min-h-[38px] px-3 rounded-2xl ios-glass-tile ios-press flex items-center justify-center gap-2 text-[11.5px] font-semibold text-white/85 hover:text-white cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5 text-white/75 shrink-0" />
                      <span>Cover Flow</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMiniPlayerOpen(false);
                        setLyricsOpen(true);
                      }}
                      className="min-h-[38px] px-3 rounded-2xl ios-glass-tile ios-press flex items-center justify-center gap-2 text-[11.5px] font-semibold text-white/85 hover:text-white cursor-pointer"
                    >
                      <AlignLeft className="w-3.5 h-3.5 text-white/75 shrink-0" />
                      <span>Letras</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMiniPlayerOpen(false);
                        setEqualizerOpen(true);
                      }}
                      className="min-h-[38px] px-3 rounded-2xl ios-glass-tile ios-press flex items-center justify-center gap-2 text-[11.5px] font-semibold text-white/85 hover:text-white cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5 text-white/75 shrink-0" />
                      <span>Ecualizador</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMiniPlayerOpen(false);
                        setSidebarOpen(true);
                      }}
                      className="min-h-[38px] px-3 rounded-2xl ios-glass-tile ios-press flex items-center justify-center gap-2 text-[11.5px] font-semibold text-white/85 hover:text-white cursor-pointer"
                    >
                      <ListMusic className="w-3.5 h-3.5 text-white/75 shrink-0" />
                      <span>Biblioteca</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ── TAB 2: BUSCAR (YouTube Music Spotlight) ── */}
              {activeTab === 'search' && (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-1 p-1 liquify-segment-track rounded-full">
                    <button
                      type="button"
                      onClick={() => {
                        setSearchFilter('video');
                        if (searchQuery.trim().length >= 2) searchYouTube(searchQuery, true, 'video');
                      }}
                      className={`flex-1 py-1.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                        searchFilter === 'video' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      Canciones
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchFilter('playlist');
                        if (searchQuery.trim().length >= 2) searchYouTube(searchQuery, true, 'playlist');
                      }}
                      className={`flex-1 py-1.5 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                        searchFilter === 'playlist' ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      Playlists
                    </button>
                  </div>

                  <div className="relative flex items-center">
                    <Search className="absolute left-3.5 w-3.5 h-3.5 text-white/45 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar en YouTube Music..."
                      className="w-full pl-9 pr-8 py-2 rounded-full liquify-card text-xs text-white placeholder-white/45 focus:outline-none focus:ring-1 focus:ring-white/35 transition-all"
                    />
                    {isSearching ? (
                      <Loader2 className="absolute right-3.5 w-3.5 h-3.5 text-white/80 animate-spin" />
                    ) : searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Limpiar búsqueda"
                        className="absolute right-3 text-white/45 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5 max-h-[260px] overflow-y-auto custom-scrollbar pr-0.5">
                    {isSearching && searchResults.length === 0 && (
                      <div className="py-8 flex flex-col items-center justify-center gap-2 text-white/55 text-xs">
                        <Loader2 className="w-5 h-5 text-white/75 animate-spin" />
                        <span>Buscando…</span>
                      </div>
                    )}

                    {!isSearching && searchQuery.length >= 2 && searchResults.length === 0 && (
                      <div className="py-8 text-center text-xs text-white/45">
                        Sin resultados para «{searchQuery}»
                      </div>
                    )}

                    {!searchQuery && (
                      <div className="py-8 text-center text-xs text-white/40 flex flex-col items-center gap-1.5">
                        <Sparkles className="w-5 h-5 text-white/25" />
                        <span>Busca canciones o playlists de YouTube Music</span>
                      </div>
                    )}

                    {searchResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectYouTubeTrack(item)}
                        className="group w-full text-left flex items-center justify-between p-2 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.05] hover:border-white/15 transition-all cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="relative w-9 h-9 rounded-xl overflow-hidden bg-black/40 shrink-0 border border-white/10">
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`;
                              }}
                            />
                            {loadingTrackId === item.id ? (
                              <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
                                <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                              </div>
                            ) : (
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Play className="w-3 h-3 text-white fill-current" />
                              </div>
                            )}
                          </div>

                          <div className="flex flex-col min-w-0 pr-1">
                            <span className="font-aesthetic text-[12.5px] text-white truncate">
                              {item.title}
                            </span>
                            <span className="font-editorial-serif italic text-[12px] text-white/60 truncate">
                              {item.artist}
                            </span>
                          </div>
                        </div>

                        <span className="text-[10.5px] font-mono tabular-nums text-white/45 group-hover:text-white/75 ml-2 shrink-0">
                          {item.type === 'playlist' ? item.videoCount || 'Lista' : formatTime(item.duration)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ── TAB 3: COLA ACTIVA ── */}
              {activeTab === 'queue' && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between pb-1.5 border-b border-white/[0.08]">
                    <span className="font-aesthetic text-xs text-white/90 flex items-center gap-1.5">
                      <ListMusic className="w-3.5 h-3.5 text-white/75" />
                      {spotifyActive ? `Spotify (${visibleQueue.length})` : `Cola (${visibleQueue.length})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full ios-glass-tile ios-press text-[11px] font-semibold text-white/80 hover:text-white cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Subir audio</span>
                    </button>
                  </div>

                  {visibleQueue.length === 0 ? (
                    <div className="py-8 text-center text-xs text-white/45 flex flex-col items-center gap-2">
                      <Music className="w-6 h-6 text-white/25" />
                      <span>No hay pistas en la cola</span>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 max-h-[270px] overflow-y-auto custom-scrollbar pr-0.5">
                      {visibleQueue.map((track, idx) => {
                        const isCurrent = currentTrack ? isSameTrack(currentTrack, track) : idx === queueIndex;
                        return (
                          <button
                            key={track.id || `${idx}_${track.title}`}
                            type="button"
                            onClick={async () => {
                              if (track.sourceType === 'spotify' && (track.spotifyUri || track.id) && isSpotifyConnected) {
                                const orderedUris = visibleQueue
                                  .slice(idx)
                                  .map((t) => t.spotifyUri || t.id)
                                  .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                await playUri(
                                  track.spotifyUri || track.id,
                                  activeSpotifyPlaylistUri || spotifyContextUri,
                                  orderedUris
                                );
                              } else {
                                usePlayerStore.setState({ queueIndex: idx });
                                await playTrack(track);
                              }
                            }}
                            className={`w-full text-left flex items-center justify-between p-2 rounded-2xl transition-all cursor-pointer ios-press ${
                              isCurrent
                                ? 'bg-white/14 border border-white/30 text-white'
                                : 'liquify-card hover:bg-white/[0.08] text-white/80'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-xl overflow-hidden bg-black/40 shrink-0 border border-white/10 flex items-center justify-center">
                                {track.coverUrl || track.youtubeId ? (
                                  <img
                                    src={track.coverUrl || `https://img.youtube.com/vi/${track.youtubeId}/hqdefault.jpg`}
                                    alt={track.title}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Music className="w-3.5 h-3.5 text-white/45" />
                                )}
                              </div>
                              <div className="flex flex-col min-w-0 pr-1">
                                <span className="font-aesthetic text-[12.5px] text-white truncate">
                                  {track.title}
                                </span>
                                <span className="font-editorial-serif italic text-[12px] text-white/60 truncate">
                                  {track.artist}
                                </span>
                              </div>
                            </div>
                            <span className="text-[10.5px] font-mono tabular-nums text-white/45 ml-2 shrink-0">
                              {formatTime(track.duration)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 4: TONO & SONIDO ── */}
              {activeTab === 'tone' && (
                <div className="flex flex-col gap-3">
                  <div className="rounded-2xl liquify-card p-3 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/55">
                        Balance tonal
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setThreeBandGain('bass', 0);
                          setThreeBandGain('mids', 0);
                          setThreeBandGain('treble', 0);
                        }}
                        className="text-[11px] font-medium text-white/60 hover:text-white cursor-pointer transition-colors"
                      >
                        Restablecer
                      </button>
                    </div>

                    {/* Presets rápidos */}
                    <div className="grid grid-cols-4 gap-1 p-1 rounded-full liquify-segment-track">
                      {TONE_PRESETS.map((p) => {
                        const isActive =
                          threeBandEQ.bass === p.bass &&
                          threeBandEQ.mids === p.mids &&
                          threeBandEQ.treble === p.treble;
                        return (
                          <button
                            key={p.name}
                            type="button"
                            onClick={() => {
                              setThreeBandGain('bass', p.bass);
                              setThreeBandGain('mids', p.mids);
                              setThreeBandGain('treble', p.treble);
                            }}
                            className={`py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
                              isActive ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                            }`}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                    </div>

                    {/* Deslizadores de 3 bandas */}
                    <div className="space-y-2.5 pt-1">
                      {(['bass', 'mids', 'treble'] as const).map((band) => (
                        <div key={band} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-white/80 font-medium">
                              {band === 'bass' ? 'Bajos' : band === 'mids' ? 'Medios' : 'Agudos'}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-white/75">
                              {threeBandEQ[band] > 0 ? `+${threeBandEQ[band]}` : threeBandEQ[band]} dB
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-12}
                            max={12}
                            step={1}
                            value={threeBandEQ[band]}
                            onChange={(e) => setThreeBandGain(band, parseFloat(e.target.value))}
                            className="w-full h-1.5 bg-white/12 rounded-full appearance-none accent-white cursor-pointer"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Acceso directo al Ecualizador Paramétrico 10 bandas */}
                  <button
                    type="button"
                    onClick={() => {
                      setMiniPlayerOpen(false);
                      setEqualizerOpen(true);
                    }}
                    className="w-full min-h-[42px] px-4 rounded-full ios-pill-active ios-press text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Abrir Ecualizador de 10 bandas</span>
                  </button>

                  {/* Respaldo de biblioteca local */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08] text-xs">
                    <span className="text-white/55 text-[11px]">
                      {backupNotice || 'Respaldo de favoritos y listas'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleExportJSON}
                        className="h-8 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-medium text-white/80 hover:text-white flex items-center gap-1 cursor-pointer"
                        title="Exportar respaldo JSON"
                      >
                        <Download className="w-3 h-3" />
                        <span>Exportar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => jsonImportInputRef.current?.click()}
                        className="h-8 px-2.5 rounded-full ios-glass-tile ios-press text-[11px] font-medium text-white/80 hover:text-white flex items-center gap-1 cursor-pointer"
                        title="Importar respaldo JSON"
                      >
                        <Upload className="w-3 h-3" />
                        <span>Importar</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Estado de reproducción / errores */}
              {(playbackStatus === 'searching' ||
                playbackStatus === 'loading' ||
                playbackStatus === 'retrying' ||
                playbackMessage?.startsWith('Versión encontrada')) &&
                playbackMessage && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-2 rounded-2xl liquify-card px-3 py-2 text-[11px] text-white/85"
                  >
                    {(playbackStatus === 'searching' ||
                      playbackStatus === 'loading' ||
                      playbackStatus === 'retrying') && (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    )}
                    <span className="min-w-0 truncate">{playbackMessage}</span>
                  </div>
                )}

              {(audioError || playbackStatus === 'error' || playbackStatus === 'unavailable') && (
                <div role="alert" className="p-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/25 text-[11px] text-rose-200">
                  {audioError || playbackMessage || 'No se pudo reproducir la canción.'}
                </div>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};

export default MiniPlayer;
