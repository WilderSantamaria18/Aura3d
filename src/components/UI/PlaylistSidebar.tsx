import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import {
  X,
  Music,
  Heart,
  ListMusic,
  Plus,
  Upload,
  Download,
  FolderPlus,
  Radio,
  Sparkles,
  Play,
  Volume2,
  Eraser,
  Check,
  ChevronLeft,
  Disc3,
  RefreshCw,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSameTrack, isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { useDebounce } from '../../hooks/useDebounce';
import { useLiquidGlassScrollbar } from '../../hooks/useLiquidGlassScrollbar';
import { RADIO_STATIONS } from '../../config/radioStations';
import { PresetService } from '../../services/presetService';
import { EmptyState } from '../Common/EmptyState';
import { SearchBar } from './SearchBar';
import { SegmentedTabs } from './SegmentedTabs';
import type { TabItem } from './SegmentedTabs';
import { TrackItem } from './TrackItem';
import { HarmonicTrackConnector } from './HarmonicTrackConnector';
import { triggerVisualShockwave } from './VisualFeedbackRipple';
import { camelotWheelService, type EnergyFilterType } from '../../services/camelotWheelService';
import type { Track } from '../../types/audio';
import { useShallow } from 'zustand/react/shallow';

type SidebarTab = 'queue' | 'albums' | 'dj' | 'favorites' | 'playlists' | 'radio';

function formatTotalDuration(tracks: Track[]): string {
  const totalSecs = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  if (totalSecs <= 0) return '0 MIN';
  const mins = Math.round(totalSecs / 60);
  return `${mins} MIN`;
}

export const PlaylistSidebar: React.FC = () => {
  const {
    isSidebarOpen,
    setSidebarOpen,
    queue,
    favorites,
    playlists,
    currentTrack,
    isPlaying,
    playNext,
    clearQueue,
    removeFromQueue,
    reorderQueue,
    toggleFavorite,
    createPlaylist,
    addToPlaylist,
    removeFromPlaylist,
    playbackStatus,
    playbackMessage,
    isInfiniteRadioActive,
    toggleInfiniteRadio,
    smartDjSortQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      isSidebarOpen: s.isSidebarOpen,
      setSidebarOpen: s.setSidebarOpen,
      queue: s.queue,
      favorites: s.favorites,
      playlists: s.playlists,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      playNext: s.playNext,
      clearQueue: s.clearQueue,
      removeFromQueue: s.removeFromQueue,
      reorderQueue: s.reorderQueue,
      toggleFavorite: s.toggleFavorite,
      createPlaylist: s.createPlaylist,
      addToPlaylist: s.addToPlaylist,
      removeFromPlaylist: s.removeFromPlaylist,
      playbackStatus: s.playbackStatus,
      playbackMessage: s.playbackMessage,
      isInfiniteRadioActive: s.isInfiniteRadioActive,
      toggleInfiniteRadio: s.toggleInfiniteRadio,
      smartDjSortQueue: s.smartDjSortQueue,
    }))
  );

  const { loadFile, playRadioStation, playTrack, playSavedTrack, error: playbackError } = useAudioPlayerActions();
  const {
    isSpotifyConnected,
    isSpotifyPremium,
    spotifyQueue,
    spotifyQueueSource,
    spotifyContextUri,
    spotifyNeedsReauth,
    isSyncingSpotifyQueue,
    spotifyPlaylists,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistName,
    activeSpotifyPlaylistUri,
    activeSpotifyPlaylistHasMix,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylistTracks,
    spotifyAlbums,
    activeSpotifyAlbumId,
    activeSpotifyAlbumName,
    activeSpotifyAlbumUri,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbums,
    isLoadingSpotifyAlbumTracks,
    spotifyRecentTracks,
    mixMonographEnabled,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    playSpotifyAlbum,
    playSpotifyDJ,
    searchSpotifyTracks,
    setMixMonographEnabled,
    refreshSpotifyQueue,
    refreshSpotifyPlaylists,
    refreshSpotifyAlbums,
    refreshSpotifyRecent,
    connectSpotify,
    playUri,
    next: nextSpotify,
  } = useSpotifyPlayer();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const [queueOriginPref, setQueueOriginPref] = useState<'auto' | 'spotify' | 'local'>('auto');
  const [spotifySection, setSpotifySection] = useState<'queue' | 'playlists' | 'recent'>('queue');
  const showSpotifyQueue =
    isSpotifyConnected &&
    (queueOriginPref === 'spotify' ||
      (queueOriginPref === 'auto' && (spotifyActive || queue.length === 0)));

  const liveSpotifyTracks = useMemo(() => {
    if (spotifySection === 'recent') return spotifyRecentTracks;
    if (activeSpotifyPlaylistId) return spotifyPlaylistTracks;
    const base = spotifyQueue;
    if (spotifyActive && currentTrack && !base.some((t) => isSameTrack(t, currentTrack))) {
      return [currentTrack, ...base];
    }
    return base;
  }, [
    spotifySection,
    spotifyRecentTracks,
    activeSpotifyPlaylistId,
    spotifyPlaylistTracks,
    spotifyQueue,
    spotifyActive,
    currentTrack,
  ]);

  const [activeTab, setActiveTab] = useState<SidebarTab>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 200);
  const [spotifySearchResults, setSpotifySearchResults] = useState<Track[]>([]);
  const [isSearchingSpotifyCatalog, setIsSearchingSpotifyCatalog] = useState(false);

  // Buscar directamente en el catálogo real de Spotify cuando el usuario escribe en el buscador de la Biblioteca
  useEffect(() => {
    const q = debouncedSearch.trim();
    if (!isSpotifyConnected || q.length < 2 || (activeTab !== 'queue' && activeTab !== 'playlists')) {
      setSpotifySearchResults([]);
      setIsSearchingSpotifyCatalog(false);
      return;
    }
    let cancelled = false;
    setIsSearchingSpotifyCatalog(true);
    searchSpotifyTracks(q, 12)
      .then((tracks) => {
        if (!cancelled) setSpotifySearchResults(tracks);
      })
      .finally(() => {
        if (!cancelled) setIsSearchingSpotifyCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, isSpotifyConnected, activeTab, searchSpotifyTracks]);

  // Si la cuenta deja de ser Premium o desconecta Spotify mientras estaba en la pestaña DJ, volver a Cola
  useEffect(() => {
    if (activeTab === 'dj' && (!isSpotifyConnected || !isSpotifyPremium)) {
      setActiveTab('queue');
    }
  }, [activeTab, isSpotifyConnected, isSpotifyPremium]);

  const [energyFilter, setEnergyFilter] = useState<EnergyFilterType>('all');
  const [isDjSorting, setIsDjSorting] = useState(false);

  const handleDjSmartSort = () => {
    if (queue.length <= 1) return;
    setIsDjSorting(true);
    triggerVisualShockwave({ color: '#22d3ee' });
    smartDjSortQueue();
    setTimeout(() => {
      setIsDjSorting(false);
    }, 600);
  };

  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  const [resolvingTrackId, setResolvingTrackId] = useState<string | null>(null);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [draggedQueueIndex, setDraggedQueueIndex] = useState<number | null>(null);
  const [dragOverQueueIndex, setDragOverQueueIndex] = useState<number | null>(null);
  const playlistFileInputRef = useRef<HTMLInputElement>(null);

  const handleExportPlaylists = () => {
    if (playlists.length === 0) return;
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(playlists, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `Aura3D_Playlists_${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportPlaylists = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        if (Array.isArray(imported)) {
          imported.forEach((pl) => {
            if (pl.name && Array.isArray(pl.tracks)) {
              createPlaylist(pl.name);
              setTimeout(() => {
                const currentPls = usePlayerStore.getState().playlists;
                const created = currentPls.find((p) => p.name === pl.name);
                if (created) {
                  pl.tracks.forEach((t: Track) => addToPlaylist(created.id, t));
                }
              }, 60);
            }
          });
        }
      } catch (err) {
        console.warn('Error importando playlist JSON:', err);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useLiquidGlassScrollbar(scrollContainerRef);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isSidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSidebarOpen, setSidebarOpen]);

  // Clean confirm timer on unmount
  useEffect(() => {
    return () => {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, []);

  const handleClearQueueClick = () => {
    if (isConfirmingClear) {
      clearQueue();
      setIsConfirmingClear(false);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    } else {
      setIsConfirmingClear(true);
      clearTimerRef.current = setTimeout(() => {
        setIsConfirmingClear(false);
      }, 3500);
    }
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPlaylistName.trim()) {
      createPlaylist(newPlaylistName.trim());
      setNewPlaylistName('');
      setIsCreatingPlaylist(false);
    }
  };

  const handlePlayFavorite = async (track: Track) => {
    setResolvingTrackId(track.id);
    try {
      await playSavedTrack(track);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      console.error('[PlaylistSidebar] Error playing favorite:', err);
    } finally {
      setResolvingTrackId(null);
    }
  };

  const handleLocalFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      Array.from(files).forEach((file) => {
        loadFile(file);
      });
    }
  };

  // Drag and Drop Handling
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      setIsDragging(false);
      dragCounterRef.current = 0;
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    dragCounterRef.current = 0;
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      Array.from(files).forEach((file) => {
        if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(file.name)) {
          loadFile(file);
        }
      });
    }
  };

  // Tab Definitions (DJ aparece exclusivamente para cuentas Spotify Premium)
  const activeQueueCount = showSpotifyQueue ? liveSpotifyTracks.length : queue.length;
  const tabs: TabItem<SidebarTab>[] = [
    { id: 'queue', label: 'Cola', count: activeQueueCount, icon: <Music className="w-3 h-3" /> },
    { id: 'albums', label: 'Álbumes', count: spotifyAlbums.length, icon: <Disc3 className="w-3 h-3" /> },
    ...(isSpotifyConnected && isSpotifyPremium
      ? [{ id: 'dj' as const, label: 'DJ', icon: <Sparkles className="w-3 h-3" /> }]
      : []),
    { id: 'favorites', label: 'Favoritos', count: favorites.length, icon: <Heart className="w-3 h-3" /> },
    { id: 'playlists', label: 'Listas', count: playlists.length, icon: <ListMusic className="w-3 h-3" /> },
    { id: 'radio', label: 'Radio', icon: <Radio className="w-3 h-3" /> },
  ];

  // Search Filtering
  const filterQuery = debouncedSearch.trim().toLowerCase();

  const filteredQueue = useMemo(() => {
    let list = showSpotifyQueue ? liveSpotifyTracks : queue;
    if (filterQuery) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(filterQuery) ||
          t.artist.toLowerCase().includes(filterQuery) ||
          (t.genre && t.genre.toLowerCase().includes(filterQuery))
      );
    }
    if (!showSpotifyQueue && energyFilter !== 'all') {
      list = camelotWheelService.filterTracksByEnergy(list, energyFilter, currentTrack);
    }
    return list;
  }, [showSpotifyQueue, liveSpotifyTracks, queue, filterQuery, energyFilter, currentTrack]);

  const filteredFavorites = useMemo(() => {
    if (!filterQuery) return favorites;
    return favorites.filter(
      (t) =>
        t.title.toLowerCase().includes(filterQuery) ||
        t.artist.toLowerCase().includes(filterQuery) ||
        (t.genre && t.genre.toLowerCase().includes(filterQuery))
    );
  }, [favorites, filterQuery]);

  const activePlaylist = playlists.find((p) => p.id === selectedPlaylistId);

  const filteredPlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    if (!filterQuery) return activePlaylist.tracks;
    return activePlaylist.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(filterQuery) ||
        t.artist.toLowerCase().includes(filterQuery)
    );
  }, [activePlaylist, filterQuery]);

  const filteredRadio = useMemo(() => {
    if (!filterQuery) return RADIO_STATIONS;
    return RADIO_STATIONS.filter(
      (s) =>
        s.name.toLowerCase().includes(filterQuery) ||
        s.genre.toLowerCase().includes(filterQuery) ||
        s.description.toLowerCase().includes(filterQuery)
    );
  }, [filterQuery]);

  const filteredSpotifyAlbums = useMemo(() => {
    if (!filterQuery) return spotifyAlbums;
    return spotifyAlbums.filter(
      (a) =>
        a.name.toLowerCase().includes(filterQuery) ||
        a.artist.toLowerCase().includes(filterQuery)
    );
  }, [spotifyAlbums, filterQuery]);

  const filteredSpotifyAlbumTracks = useMemo(() => {
    if (!filterQuery) return spotifyAlbumTracks;
    return spotifyAlbumTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(filterQuery) ||
        t.artist.toLowerCase().includes(filterQuery)
    );
  }, [spotifyAlbumTracks, filterQuery]);

  // Current active track list for telemetry
  const currentTabTracks = useMemo(() => {
    if (activeTab === 'queue') return filteredQueue;
    if (activeTab === 'albums') return activeSpotifyAlbumId ? filteredSpotifyAlbumTracks : [];
    if (activeTab === 'favorites') return filteredFavorites;
    if (activeTab === 'playlists' && activePlaylist) return filteredPlaylistTracks;
    return [];
  }, [activeTab, filteredQueue, activeSpotifyAlbumId, filteredSpotifyAlbumTracks, filteredFavorites, activePlaylist, filteredPlaylistTracks]);

  const isFavTrack = (trackId: string) => favorites.some((f) => f.id === trackId);

  return (
    <AnimatePresence>
      {isSidebarOpen && (
        <>
          {/* Backdrop Scrim (sin backdrop-blur para evitar doble capa GPU sobre WebGL) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-x-0 bottom-0 top-[72px] bg-black/45 z-[59]"
            aria-hidden="true"
          />

          {/* Floating Suspended iOS Liquid Glass Sheet */}
          <motion.aside
            initial={{ x: '-104%', opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '-104%', opacity: 0 }}
            transition={IOS_SPRING.sheet}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={{ left: 0.28, right: 0.04 }}
            onDragEnd={(_, info) => {
              if (info.offset.x < -80 || info.velocity.x < -360) {
                setSidebarOpen(false);
              }
            }}
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            role="dialog"
            aria-modal="true"
            aria-label="Biblioteca de Audio de Estudio"
            className="fixed left-4 top-[76px] bottom-4 w-[clamp(308px,92vw,440px)] ios-glass-sheet rounded-[28px] z-[60] flex flex-col overflow-hidden select-none pointer-events-auto max-sm:inset-x-2.5 max-sm:bottom-3 max-sm:top-[68px] max-sm:w-auto"
          >
            {/* Drag & Drop Visual Overlay Feedback (sin backdrop-blur anidado) */}
            {isDragging && (
              <div className="absolute inset-0 z-50 border-2 border-dashed border-white/60 flex items-center justify-center bg-black/82 pointer-events-none">
                <div className="text-center p-6 rounded-3xl bg-white/[0.06] border border-white/20">
                  <Upload className="w-10 h-10 text-white mx-auto mb-3" />
                  <p className="font-aesthetic text-[16px] text-white">Suelta para importar a la estación</p>
                  <p className="text-xs text-white/55 mt-1 font-mono">FLAC · WAV · MP3 · AAC · M4A</p>
                </div>
              </div>
            )}

            {/* Header: iOS Editorial Sheet Title */}
            <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="ios-glass-tile rounded-2xl w-10 h-10 flex items-center justify-center text-white shrink-0">
                  <ListMusic className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-aesthetic text-white text-[18px] leading-tight flex items-center gap-2">
                    Biblioteca
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-white/[0.09] border border-white/[0.14] text-white/80">
                      STUDIO
                    </span>
                  </h3>
                  <p className="font-editorial-serif italic text-[14px] text-white/62 mt-0.5 truncate">Cola, favoritos y emisoras 24/7</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-9 h-9 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Cerrar biblioteca"
                title="Cerrar (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* iOS Segmented Control Tabs */}
            <SegmentedTabs
              tabs={tabs}
              activeTab={activeTab}
              onChange={(tab) => {
                setActiveTab(tab);
                if (tab !== 'playlists') setSelectedPlaylistId(null);
                if (tab === 'albums' && isSpotifyConnected && spotifyAlbums.length === 0) {
                  void refreshSpotifyAlbums();
                }
              }}
            />

            {/* Instant Search Bar */}
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={
                activeTab === 'radio'
                  ? 'Buscar emisora en vivo...'
                  : activeTab === 'albums'
                  ? 'Buscar álbum o artista...'
                  : activeTab === 'playlists'
                  ? 'Buscar en playlists...'
                  : 'Buscar por título o artista...'
              }
            />

            {/* Action Bar: Balanced Responsive iOS Action Pills */}
            <div className="px-3 sm:px-4 pt-3 pb-1 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <label className="col-span-2 sm:col-span-1 sm:flex-1 min-w-0 sm:min-w-[140px] min-h-[40px] rounded-full ios-glass-tile ios-press flex items-center justify-center gap-2 py-2 px-3.5 text-[12px] sm:text-[12.5px] font-semibold text-white cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-white/85 shrink-0" />
                <span className="truncate">Importar audio</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac"
                  multiple
                  onChange={handleLocalFilePick}
                  className="hidden"
                />
              </label>

              {activeTab === 'queue' && queue.length > 1 && (
                <button
                  type="button"
                  onClick={handleDjSmartSort}
                  disabled={isDjSorting}
                  className={`min-h-[40px] px-3 rounded-full text-[11.5px] sm:text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ios-press ${
                    isDjSorting
                      ? 'ios-pill-active'
                      : 'ios-glass-tile text-white/85 hover:text-white'
                  }`}
                  title="DJ Smart Sort: Reorganizar por armonía Camelot y BPM"
                >
                  <Disc3 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">DJ Sort</span>
                </button>
              )}

              {activeTab === 'queue' && (
                <button
                  type="button"
                  onClick={toggleInfiniteRadio}
                  aria-pressed={isInfiniteRadioActive}
                  className={`min-h-[40px] px-3 rounded-full text-[11.5px] sm:text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ios-press ${
                    isInfiniteRadioActive
                      ? 'ios-pill-active'
                      : 'ios-glass-tile text-white/75 hover:text-white'
                  }`}
                  title={isInfiniteRadioActive ? 'Radio Infinita activa: reproduce temas similares sin parar' : 'Activar Radio Infinita'}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Radio Infinita</span>
                </button>
              )}

              {activeTab === 'queue' && queue.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearQueueClick}
                  className={`min-h-[40px] px-3 rounded-full text-[11.5px] sm:text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ios-press ${
                    isConfirmingClear
                      ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200'
                      : 'ios-glass-tile text-white/75 hover:text-rose-200'
                  }`}
                  title="Limpiar cola de reproducción"
                >
                  {isConfirmingClear ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                      <span className="truncate">Confirmar</span>
                    </>
                  ) : (
                    <>
                      <Eraser className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Limpiar</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Energy & Harmonic Filters Pill Bar (Queue Tab — sin emojis) */}
            {activeTab === 'queue' && queue.length > 0 && (
              <div className="px-4 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'harmonic', label: 'Armónicos' },
                  { id: 'high_energy', label: 'Alta Energía' },
                  { id: 'chill', label: 'Chill' },
                  { id: 'peak_time', label: 'Peak Time' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEnergyFilter(f.id as EnergyFilterType)}
                    className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap transition-colors border cursor-pointer ios-press ${
                      energyFilter === f.id
                        ? 'ios-pill-active border-white'
                        : 'ios-glass-tile text-white/70 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {/* Scrollable Track Content List */}
            <div
              ref={scrollContainerRef}
              id={`tabpanel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              className="flex-1 overflow-y-auto liquid-glass-scrollbar px-4 py-3 space-y-2"
            >
              {/* TAB 1: QUEUE */}
              {activeTab === 'queue' && (
                <div className="space-y-2">
                  {/* Barra de origen Spotify en vivo vs Cola local */}
                  {isSpotifyConnected && (
                    <div
                      className={`liquify-card rounded-[18px] p-2.5 flex flex-col gap-2 ${
                        showSpotifyQueue && activeSpotifyPlaylistHasMix && mixMonographEnabled
                          ? 'spotify-mix-monograph'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 relative z-10">
                        <div className="flex items-center gap-1 p-0.5 rounded-full liquify-segment-track">
                          <button
                            type="button"
                            onClick={() => setQueueOriginPref('spotify')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                              showSpotifyQueue ? 'ios-pill-active' : 'text-white/70 hover:text-white'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                            <span>Spotify</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQueueOriginPref('local')}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                              !showSpotifyQueue ? 'ios-pill-active' : 'text-white/70 hover:text-white'
                            }`}
                          >
                            Local ({queue.length})
                          </button>
                        </div>

                        {showSpotifyQueue && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void refreshSpotifyQueue();
                                void refreshSpotifyPlaylists();
                                void refreshSpotifyRecent();
                              }}
                              className="h-7 px-2.5 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                              title="Sincronizar biblioteca de Spotify"
                            >
                              <RefreshCw className={`w-3 h-3 ${isSyncingSpotifyQueue ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Sub-navegación Spotify: En vivo · Playlists · Recientes */}
                      {showSpotifyQueue && (
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar relative z-10">
                          {(
                            [
                              ['queue', 'En vivo'],
                              ['playlists', `Playlists (${spotifyPlaylists.length})`],
                              ['recent', 'Recientes'],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setSpotifySection(id);
                                if (id === 'queue') {
                                  void selectSpotifyPlaylist(null);
                                } else if (id === 'playlists' && spotifyPlaylists.length === 0) {
                                  void refreshSpotifyPlaylists();
                                } else if (id === 'recent' && spotifyRecentTracks.length === 0) {
                                  void refreshSpotifyRecent();
                                }
                              }}
                              className={`px-2.5 py-1 rounded-full text-[10.5px] font-medium whitespace-nowrap cursor-pointer transition-all ${
                                spotifySection === id
                                  ? 'ios-pill-active'
                                  : 'bg-white/[0.05] text-white/70 hover:text-white'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}

                      {showSpotifyQueue && (
                        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-white/65 relative z-10">
                          <span className="truncate">
                            {activeSpotifyPlaylistName
                              ? `Playlist: ${activeSpotifyPlaylistName}`
                              : spotifySection === 'playlists'
                                ? 'Selecciona una playlist de Spotify'
                                : spotifySection === 'recent'
                                  ? 'Escuchado recientemente en Spotify'
                                  : spotifyQueueSource === 'queue'
                                    ? 'Cola en reproducción de Spotify'
                                    : spotifyQueueSource === 'context'
                                      ? 'Contexto actual (playlist / álbum)'
                                      : spotifyQueueSource === 'recent'
                                        ? 'Historial reciente de Spotify'
                                        : 'Sincronizando reproducción de Spotify...'}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            {activeSpotifyPlaylistHasMix && (
                              <button
                                type="button"
                                onClick={() => setMixMonographEnabled(!mixMonographEnabled)}
                                className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-semibold cursor-pointer transition-all ${
                                  mixMonographEnabled
                                    ? 'bg-white text-[#05080f]'
                                    : 'bg-white/10 text-white/75 hover:text-white'
                                }`}
                                title="Activar o desactivar diseño monográfico con textura para playlists con mezclas"
                              >
                                {mixMonographEnabled ? 'MIX MONO ON' : 'MIX MONO OFF'}
                              </button>
                            )}
                            {spotifyNeedsReauth && (
                              <button
                                type="button"
                                onClick={() => void connectSpotify()}
                                className="text-[#1DB954] font-semibold hover:underline shrink-0 cursor-pointer"
                              >
                                Reconectar
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Resultados directos del catálogo global de Spotify cuando el usuario busca en la Biblioteca */}
                  {isSpotifyConnected && filterQuery.length >= 2 && (
                    <div className="liquify-card rounded-2xl p-2.5 space-y-2 border border-[#1DB954]/20">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[10.5px] font-mono font-semibold text-[#1DB954] flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954]" />
                          CATÁLOGO SPOTIFY
                        </span>
                        <span className="text-[10px] font-mono text-white/50">
                          {isSearchingSpotifyCatalog
                            ? 'Buscando...'
                            : `${spotifySearchResults.length} resultados`}
                        </span>
                      </div>
                      {spotifySearchResults.length > 0 && (
                        <div className="space-y-1">
                          {spotifySearchResults.map((track, idx) => {
                            const isTrackActive = currentTrack?.id === track.id;
                            return (
                              <TrackItem
                                key={`sp_search_${track.id}_${idx}`}
                                track={track}
                                isActive={isTrackActive}
                                isPlaying={isPlaying && isTrackActive}
                                isFavorite={isFavTrack(track.id)}
                                onPlay={() => {
                                  const orderedUris = spotifySearchResults
                                    .slice(idx)
                                    .map((t) => t.spotifyUri || t.id)
                                    .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                  void playUri(track.spotifyUri || track.id, null, orderedUris);
                                }}
                                onToggleFavorite={toggleFavorite}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Vista de Playlists de Spotify (con badge MIX para playlists con transiciones) */}
                  {showSpotifyQueue && spotifySection === 'playlists' && !activeSpotifyPlaylistId && (
                    <div className="grid grid-cols-2 gap-2">
                      {spotifyPlaylists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => void selectSpotifyPlaylist(pl.id)}
                          className={`group rounded-2xl p-2 text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                            pl.hasMixTransitions && mixMonographEnabled
                              ? 'spotify-mix-monograph'
                              : 'liquify-card hover:bg-white/[0.08]'
                          }`}
                        >
                          <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-white/[0.06]">
                            {pl.coverUrl ? (
                              <img src={pl.coverUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <ListMusic className="w-6 h-6 text-white/35" />
                              </div>
                            )}
                            {pl.hasMixTransitions && (
                              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/80 text-white text-[9px] font-mono font-bold border border-white/25">
                                MIX
                              </span>
                            )}
                          </div>
                          <div className="relative z-10 min-w-0">
                            <p className="text-[12px] font-semibold text-white truncate">{pl.name}</p>
                            <p className="text-[10px] font-mono text-white/50">
                              {pl.total > 0 ? `${pl.total} canciones` : 'Abrir playlist'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Botón volver cuando se inspecciona una playlist de Spotify */}
                  {showSpotifyQueue && activeSpotifyPlaylistId && (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <button
                        type="button"
                        onClick={() => void selectSpotifyPlaylist(null)}
                        className="text-[11px] font-semibold text-white/75 hover:text-white cursor-pointer flex items-center gap-1"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Volver a Playlists</span>
                      </button>
                      <span className="text-[10px] font-mono text-white/50">
                        {isLoadingSpotifyPlaylistTracks
                          ? 'Cargando...'
                          : `${spotifyPlaylistTracks.length} canciones`}
                      </span>
                    </div>
                  )}

                  {/* No mostrar la cola de pistas mientras el usuario explora la grilla de playlists */}
                  {!(showSpotifyQueue && spotifySection === 'playlists' && !activeSpotifyPlaylistId) &&
                    (showSpotifyQueue && activeSpotifyPlaylistId && isLoadingSpotifyPlaylistTracks ? (
                      <div className="liquify-card rounded-2xl p-6 flex items-center justify-center gap-2.5 text-xs text-white/75">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Cargando canciones de la playlist...</span>
                      </div>
                    ) : filteredQueue.length === 0 ? (
                    <EmptyState
                      icon={filterQuery ? Music : showSpotifyQueue ? Disc3 : Upload}
                      title={
                        filterQuery
                          ? 'Sin coincidencias'
                          : showSpotifyQueue
                            ? 'Sin canciones en la cola de Spotify'
                            : 'Cola de reproducción vacía'
                      }
                      description={
                        filterQuery
                          ? `No encontramos pistas con "${filterQuery}".`
                          : showSpotifyQueue
                            ? 'Reproduce una canción en Spotify y pulsa «Sincronizar» para ver la cola real.'
                            : 'Arrastra tus archivos de audio aquí o carga pistas desde tu biblioteca.'
                      }
                    />
                  ) : (
                    filteredQueue.map((track, idx) => {
                      const isTrackActive = currentTrack?.id === track.id;
                      const isDragOver = !showSpotifyQueue && dragOverQueueIndex === idx;
                      const isBeingDragged = !showSpotifyQueue && draggedQueueIndex === idx;

                      return (
                        <React.Fragment key={`${track.id}_${idx}`}>
                          {!showSpotifyQueue && idx > 0 && energyFilter === 'all' && !filterQuery && (
                            <HarmonicTrackConnector
                              prevTrack={filteredQueue[idx - 1]}
                              nextTrack={track}
                              index={idx}
                            />
                          )}

                          <div
                            draggable={!showSpotifyQueue && !debouncedSearch}
                            onDragStart={(e) => {
                              if (showSpotifyQueue) return;
                              setDraggedQueueIndex(idx);
                              e.dataTransfer.setData('text/plain', String(idx));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              if (showSpotifyQueue) return;
                              e.preventDefault();
                              if (dragOverQueueIndex !== idx) setDragOverQueueIndex(idx);
                            }}
                            onDragLeave={() => {
                              if (dragOverQueueIndex === idx) setDragOverQueueIndex(null);
                            }}
                            onDrop={(e) => {
                              if (showSpotifyQueue) return;
                              e.preventDefault();
                              if (draggedQueueIndex !== null && draggedQueueIndex !== idx) {
                                reorderQueue(draggedQueueIndex, idx);
                              }
                              setDraggedQueueIndex(null);
                              setDragOverQueueIndex(null);
                            }}
                            onDragEnd={() => {
                              setDraggedQueueIndex(null);
                              setDragOverQueueIndex(null);
                            }}
                            className={`transition-all duration-200 rounded-2xl ${
                              isDragOver ? 'ring-2 ring-white/60 bg-white/10 scale-[1.01]' : ''
                            } ${isBeingDragged ? 'opacity-35 scale-95' : 'opacity-100'}`}
                          >
                            <TrackItem
                              track={track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(track.id)}
                              onPlay={() => {
                                if (track.sourceType === 'spotify' && (track.spotifyUri || track.id) && isSpotifyConnected) {
                                  const orderedUris = filteredQueue
                                    .slice(idx)
                                    .map((t) => t.spotifyUri || t.id)
                                    .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                  void playUri(
                                    track.spotifyUri || track.id,
                                    activeSpotifyPlaylistUri || spotifyContextUri,
                                    orderedUris
                                  );
                                } else {
                                  void playTrack(track);
                                }
                              }}
                              onToggleFavorite={toggleFavorite}
                              onPlayNext={showSpotifyQueue ? undefined : playNext}
                              onRemove={showSpotifyQueue ? undefined : () => removeFromQueue(idx)}
                            />
                          </div>
                        </React.Fragment>
                      );
                    })
                  ))}
                </div>
              )}

              {/* TAB: ÁLBUMES DE SPOTIFY (Sección dedicada aparte con sus canciones) */}
              {activeTab === 'albums' && (
                <div className="space-y-3">
                  {!isSpotifyConnected ? (
                    <div className="liquify-card rounded-2xl p-6 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-white/[0.06] border border-white/10 mx-auto flex items-center justify-center">
                        <Disc3 className="w-6 h-6 text-white/60" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">Tus Álbumes de Spotify</p>
                        <p className="text-xs text-white/55 mt-1">
                          Conecta tu cuenta de Spotify para ver y reproducir todos tus álbumes guardados y sus canciones.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void connectSpotify()}
                        className="px-4 py-2 rounded-full bg-[#1DB954] text-[#05080f] text-xs font-bold cursor-pointer hover:brightness-110 transition-all"
                      >
                        Conectar Spotify
                      </button>
                    </div>
                  ) : activeSpotifyAlbumId ? (
                    <div className="space-y-2.5">
                      <div className="liquify-card rounded-2xl p-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => void selectSpotifyAlbum(null)}
                          className="text-xs font-semibold text-white/80 hover:text-white flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <ChevronLeft className="w-4 h-4" />
                          <span>Álbumes</span>
                        </button>
                        <div className="min-w-0 flex-1 text-center px-1">
                          <p className="text-xs font-semibold text-white truncate">{activeSpotifyAlbumName}</p>
                          <p className="text-[10px] font-mono text-white/50">
                            {isLoadingSpotifyAlbumTracks
                              ? 'Cargando pistas...'
                              : `${filteredSpotifyAlbumTracks.length} canciones`}
                          </p>
                        </div>
                        {activeSpotifyAlbumUri && (
                          <button
                            type="button"
                            onClick={() => void playSpotifyAlbum(activeSpotifyAlbumUri)}
                            className="px-3 py-1.5 rounded-full bg-white text-[#05080f] text-[11px] font-bold flex items-center gap-1 shrink-0 cursor-pointer hover:bg-white/90 transition-all"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>Reproducir</span>
                          </button>
                        )}
                      </div>

                      {isLoadingSpotifyAlbumTracks ? (
                        <div className="liquify-card rounded-2xl p-6 flex items-center justify-center gap-2.5 text-xs text-white/75">
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Cargando canciones del álbum...</span>
                        </div>
                      ) : filteredSpotifyAlbumTracks.length === 0 ? (
                        <EmptyState
                          icon={Disc3}
                          title="Sin canciones disponibles"
                          description="No se pudieron cargar las pistas de este álbum. Intenta reconectar Spotify."
                        />
                      ) : (
                        filteredSpotifyAlbumTracks.map((track, idx) => {
                          const isTrackActive = currentTrack?.id === track.id;
                          return (
                            <TrackItem
                              key={`${track.id}_${idx}`}
                              track={track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(track.id)}
                              onPlay={() => {
                                const orderedUris = filteredSpotifyAlbumTracks
                                  .slice(idx)
                                  .map((t) => t.spotifyUri || t.id)
                                  .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                void playUri(
                                  track.spotifyUri || track.id,
                                  activeSpotifyAlbumUri,
                                  orderedUris
                                );
                              }}
                              onToggleFavorite={toggleFavorite}
                            />
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="liquify-card rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white">Álbumes guardados</p>
                          <p className="text-[10.5px] text-white/55">
                            {spotifyAlbums.length > 0
                              ? `${spotifyAlbums.length} álbumes en tu biblioteca Spotify`
                              : 'Sincroniza o reconecta para ver tus álbumes'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {spotifyNeedsReauth && (
                            <button
                              type="button"
                              onClick={() => void connectSpotify()}
                              className="px-2.5 py-1 rounded-full bg-[#1DB954] text-[#05080f] text-[10.5px] font-bold cursor-pointer"
                            >
                              Reconectar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void refreshSpotifyAlbums()}
                            className="h-7 px-2.5 rounded-full ios-glass-tile ios-press flex items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                            title="Actualizar álbumes de Spotify"
                          >
                            <RefreshCw className={`w-3 h-3 ${isLoadingSpotifyAlbums ? 'animate-spin' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {isLoadingSpotifyAlbums && spotifyAlbums.length === 0 ? (
                        <div className="liquify-card rounded-2xl p-6 flex items-center justify-center gap-2.5 text-xs text-white/75">
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Cargando tus álbumes de Spotify...</span>
                        </div>
                      ) : filteredSpotifyAlbums.length === 0 ? (
                        <EmptyState
                          icon={Disc3}
                          title={filterQuery ? 'Sin álbumes coincidentes' : 'Sin álbumes guardados'}
                          description={
                            spotifyNeedsReauth
                              ? 'Pulsa «Reconectar» para autorizar el acceso a tu biblioteca de álbumes.'
                              : 'Guarda álbumes en Spotify o pulsa actualizar para verlos aquí.'
                          }
                        />
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5">
                          {filteredSpotifyAlbums.map((alb) => (
                            <div
                              key={alb.id}
                              className="liquify-card rounded-2xl p-2.5 flex flex-col gap-2 group hover:bg-white/[0.07] transition-colors"
                            >
                              <button
                                type="button"
                                onClick={() => void selectSpotifyAlbum(alb.id)}
                                className="relative aspect-square w-full rounded-xl overflow-hidden bg-white/[0.06] cursor-pointer"
                              >
                                {alb.coverUrl ? (
                                  <img src={alb.coverUrl} alt="" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" loading="lazy" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Disc3 className="w-7 h-7 text-white/35" />
                                  </div>
                                )}
                                {alb.total > 0 && (
                                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/75 text-white text-[9px] font-mono border border-white/15">
                                    {alb.total} canciones
                                  </span>
                                )}
                              </button>
                              <div className="flex items-center justify-between gap-1.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => void selectSpotifyAlbum(alb.id)}
                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <p className="text-[12px] font-semibold text-white truncate">{alb.name}</p>
                                  <p className="text-[10.5px] text-white/55 truncate">{alb.artist}</p>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void playSpotifyAlbum(alb.uri)}
                                  className="w-7 h-7 rounded-full bg-white text-[#05080f] flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
                                  title={`Reproducir álbum ${alb.name}`}
                                  aria-label={`Reproducir álbum ${alb.name}`}
                                >
                                  <Play className="w-3.5 h-3.5 fill-current translate-x-0.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: SPOTIFY AI DJ (Exclusivo para cuentas Spotify Premium) */}
              {activeTab === 'dj' && isSpotifyConnected && isSpotifyPremium && (
                <div className="space-y-3">
                  {/* Cabina AI DJ — diseño editorial con textura monográfica y pulso en vivo */}
                  <div className="spotify-mix-monograph rounded-[22px] p-4 space-y-3.5 relative overflow-hidden">
                    <div className="relative z-10 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-white text-[#05080f] flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(255,255,255,0.35)]">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-mono tracking-[0.14em] uppercase text-white/60">
                            SPOTIFY PREMIUM · AI DJ
                          </p>
                          <h4 className="font-aesthetic text-[17px] text-white leading-tight truncate">
                            DJ Fabi / X
                          </h4>
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[9.5px] font-mono font-bold tracking-wider border ${
                          spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq'
                            ? 'bg-[#1DB954]/20 border-[#1DB954]/50 text-[#1DB954]'
                            : 'bg-white/10 border-white/20 text-white/80'
                        }`}
                      >
                        {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq'
                          ? 'EN VIVO'
                          : 'LISTO'}
                      </span>
                    </div>

                    <p className="relative z-10 text-xs text-white/70 leading-relaxed">
                      Sesión inteligente personalizada con mezclas y bloques aleatorios según tu historial. Todos los visualizadores (Void, Cristal y Letras) siguen activos en tiempo real.
                    </p>

                    <div className="relative z-10 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void playSpotifyDJ()}
                        className="flex-1 h-10 rounded-full bg-white text-[#05080f] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer hover:bg-white/90 active:scale-[0.98] transition-all"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {spotifyContextUri === 'spotify:playlist:37i9dQZF1EYkqdzj48dyYq'
                            ? 'Reiniciar sesión DJ'
                            : 'Iniciar DJ'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void nextSpotify()}
                        className="h-10 px-4 rounded-full bg-white/10 hover:bg-white/18 border border-white/15 text-white text-xs font-semibold cursor-pointer active:scale-[0.98] transition-all"
                        title="Cambiar de canción o vibra en el DJ"
                      >
                        Siguiente vibra
                      </button>
                    </div>
                  </div>

                  {/* Pista actual sonando en la sesión DJ */}
                  {spotifyActive && currentTrack && (
                    <div className="liquify-card rounded-2xl p-3 space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-[0.12em] text-white/50">
                        Sonando en cabina
                      </span>
                      <TrackItem
                        track={currentTrack}
                        isActive
                        isPlaying={isPlaying}
                        isFavorite={isFavTrack(currentTrack.id)}
                        onPlay={() => void playSpotifyDJ()}
                        onToggleFavorite={toggleFavorite}
                      />
                    </div>
                  )}

                  {/* Siguientes canciones aleatorias generadas por el DJ */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-white/75">
                        Selección aleatoria del DJ
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshSpotifyQueue()}
                        className="text-[10.5px] font-mono text-white/60 hover:text-white flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSyncingSpotifyQueue ? 'animate-spin' : ''}`} />
                        <span>Actualizar</span>
                      </button>
                    </div>
                    {spotifyQueue.length === 0 ? (
                      <EmptyState
                        icon={Sparkles}
                        title="Inicia tu sesión DJ"
                        description="Pulsa «Iniciar DJ» para que Spotify mezcle bloques personalizados."
                      />
                    ) : (
                      spotifyQueue.slice(0, 15).map((track, idx) => {
                        const isTrackActive = currentTrack?.id === track.id;
                        return (
                          <TrackItem
                            key={`dj_q_${track.id}_${idx}`}
                            track={track}
                            isActive={isTrackActive}
                            isPlaying={isPlaying && isTrackActive}
                            isFavorite={isFavTrack(track.id)}
                            onPlay={() => {
                              const orderedUris = spotifyQueue
                                .slice(idx)
                                .map((t) => t.spotifyUri || t.id)
                                .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                              void playUri(track.spotifyUri || track.id, spotifyContextUri, orderedUris);
                            }}
                            onToggleFavorite={toggleFavorite}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: FAVORITES */}
              {activeTab === 'favorites' && (
                <div className="space-y-2">
                  {(playbackStatus === 'searching' ||
                    playbackStatus === 'loading' ||
                    playbackStatus === 'retrying') &&
                    playbackMessage && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex items-center gap-2 liquify-card px-3 py-2 text-xs text-white/90"
                    >
                      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-white motion-reduce:animate-none" aria-hidden="true" />
                      <span className="min-w-0 truncate">{playbackMessage}</span>
                    </div>
                  )}
                  {(playbackError || playbackStatus === 'error' || playbackStatus === 'unavailable') && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    >
                      {playbackError || playbackMessage || 'No se pudo reproducir la canción. Inténtalo otra vez.'}
                    </div>
                  )}
                  {filteredFavorites.length === 0 ? (
                    <EmptyState
                      icon={Heart}
                      title={filterQuery ? 'Sin coincidencias' : 'Sin favoritos guardados'}
                      description={
                        filterQuery
                          ? `No encontramos canciones favoritas con "${filterQuery}".`
                          : 'Haz clic en el icono de corazón en cualquier canción para guardarla aquí.'
                      }
                    />
                  ) : (
                    filteredFavorites.map((track) => {
                      const isTrackActive = currentTrack?.id === track.id;
                      return (
                        <TrackItem
                          key={track.id}
                          track={track}
                          isActive={isTrackActive}
                          isPlaying={isPlaying && isTrackActive}
                          isFavorite={true}
                          onPlay={() => handlePlayFavorite(track)}
                          isLoading={resolvingTrackId === track.id}
                          onToggleFavorite={toggleFavorite}
                          onPlayNext={playNext}
                        />
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 3: PLAYLISTS */}
              {activeTab === 'playlists' && (
                <div className="space-y-3">
                  {!selectedPlaylistId ? (
                    <>
                      <div className="flex items-center justify-between pb-1 pt-1">
                        <span className="text-[12px] text-white/60 font-mono uppercase tracking-wider">
                          Tus Listas ({playlists.length})
                        </span>
                        <div className="flex items-center gap-1.5">
                          {playlists.length > 0 && (
                            <button
                              type="button"
                              onClick={handleExportPlaylists}
                              className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                              title="Exportar listas a JSON"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => playlistFileInputRef.current?.click()}
                            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                            title="Importar listas desde archivo JSON"
                          >
                            <Upload className="w-3.5 h-3.5" />
                          </button>
                          <input
                            ref={playlistFileInputRef}
                            type="file"
                            accept=".json"
                            className="hidden"
                            onChange={handleImportPlaylists}
                          />
                          <button
                            type="button"
                            onClick={() => setIsCreatingPlaylist(true)}
                            className="flex items-center gap-1 text-[12px] text-white/80 hover:text-white font-semibold cursor-pointer ml-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> Nueva
                          </button>
                        </div>
                      </div>

                      {isCreatingPlaylist && (
                        <form onSubmit={handleCreatePlaylist} className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Nombre de la playlist..."
                            value={newPlaylistName}
                            onChange={(e) => setNewPlaylistName(e.target.value)}
                            className="flex-1 px-3 py-1.5 glass-input !rounded-xl text-xs text-white focus:outline-none font-mono"
                            autoFocus
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 bg-white text-black font-semibold rounded-xl text-xs hover:bg-neutral-200 transition-colors cursor-pointer"
                          >
                            Crear
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsCreatingPlaylist(false)}
                            className="px-2 py-1.5 text-white/50 hover:text-white text-xs"
                          >
                            Cancelar
                          </button>
                        </form>
                      )}

                      {playlists.length === 0 ? (
                        <div className="text-center py-10 space-y-2">
                          <FolderPlus className="w-8 h-8 text-white/20 mx-auto" />
                          <p className="text-white/40 text-xs font-mono">Crea tu primera lista de reproducción</p>
                        </div>
                      ) : (
                        playlists.map((pl) => (
                          <div
                            key={pl.id}
                            onClick={() => setSelectedPlaylistId(pl.id)}
                            className="track-item-glass p-3.5 min-h-[68px] flex items-center justify-between cursor-pointer group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="glass-item !rounded-xl w-11 h-11 flex items-center justify-center text-white/60 group-hover:text-white">
                                <ListMusic className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-[14px] font-aesthetic font-semibold text-white tracking-tight">{pl.name}</p>
                                <p className="text-[12px] text-white/55 font-mono mt-0.5">
                                  {pl.tracks.length} {pl.tracks.length === 1 ? 'canción' : 'canciones'}
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-white/50 group-hover:text-white transition-colors">
                              Abrir →
                            </span>
                          </div>
                        ))
                      )}
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between pb-1">
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(null)}
                          className="text-xs text-white/75 hover:text-white font-mono flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" /> Volver a listas
                        </button>
                        <span className="text-xs font-aesthetic font-semibold text-white truncate max-w-[180px]">
                          {activePlaylist?.name}
                        </span>
                      </div>

                      {currentTrack && activePlaylist && (
                        <button
                          type="button"
                          onClick={() => addToPlaylist(activePlaylist.id, currentTrack)}
                          className="glass-btn w-full py-2.5 text-xs text-white/90 flex items-center justify-center gap-1.5 font-mono"
                        >
                          <Plus className="w-3.5 h-3.5 text-white/80" /> Añadir pista actual ({currentTrack.title})
                        </button>
                      )}

                      {filteredPlaylistTracks.length === 0 ? (
                        <div className="text-center py-8 text-white/40 text-xs font-mono">
                          Esta playlist no tiene canciones aún
                        </div>
                      ) : (
                        filteredPlaylistTracks.map((track, plIdx) => {
                          const isTrackActive = isSameTrack(currentTrack, track);
                          return (
                            <TrackItem
                              key={track.id}
                              track={track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(track.id)}
                              onPlay={() => {
                                if (track.sourceType === 'spotify' && (track.spotifyUri || track.id) && isSpotifyConnected) {
                                  const orderedUris = filteredPlaylistTracks
                                    .slice(plIdx)
                                    .map((t) => t.spotifyUri || t.id)
                                    .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                  void playUri(track.spotifyUri || track.id, undefined, orderedUris);
                                } else {
                                  void playTrack(track);
                                }
                              }}
                              onToggleFavorite={toggleFavorite}
                              onPlayNext={playNext}
                              onRemove={() => removeFromPlaylist(activePlaylist!.id, track.id)}
                            />
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: LIVE RADIO 24/7 */}
              {activeTab === 'radio' && (
                <div className="space-y-2.5 animate-in fade-in duration-200">
                  <div className="glass-card p-4">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                      </span>
                      <span className="text-[11px] font-mono tracking-widest uppercase text-emerald-400 font-bold">
                        EMISORAS EN VIVO 24/7
                      </span>
                    </div>
                    <p className="text-[13px] text-white/70 leading-relaxed">
                      Transmisiones de audio continuas procesadas por el motor cuántico de Aura3D.
                    </p>
                  </div>

                  {filteredRadio.map((station) => {
                    const isCurrentPlaying = currentTrack?.id === station.id && isPlaying;

                    return (
                      <div
                        key={station.id}
                        className={`track-item-glass p-4 flex flex-col gap-3 ${
                          isCurrentPlaying ? 'is-active' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-11 h-11 rounded-xl flex items-center justify-center border border-white/15 flex-shrink-0"
                              style={{
                                backgroundColor: `${station.accentColor}22`,
                                color: station.accentColor,
                              }}
                            >
                              <Radio className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-[15px] font-semibold text-white tracking-tight truncate">
                                {station.name}
                              </h4>
                              <span className="text-[12px] font-mono text-white/60">{station.genre}</span>
                            </div>
                          </div>

                          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/[0.08] text-white/70 border border-white/10 flex-shrink-0">
                            {station.bitrate}
                          </span>
                        </div>

                        <p className="text-[13px] text-white/65 leading-snug">
                          {station.description}
                        </p>

                        <div className="flex items-center justify-between pt-2 border-t border-white/[0.04]">
                          <button
                            type="button"
                            onClick={() => {
                              const presets = PresetService.getAllPresets();
                              const p = presets.find((item) => item.id === station.suggestedPresetId);
                              if (p) PresetService.applyPreset(p);
                            }}
                            className="text-[12px] font-mono text-white/75 hover:text-white flex items-center gap-1.5 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" /> Preset Visual
                          </button>

                          <button
                            type="button"
                            onClick={() => playRadioStation(station)}
                            className={`px-5 py-2 min-h-[38px] rounded-full text-[13px] font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                              isCurrentPlaying
                                ? 'bg-emerald-400/25 text-emerald-200 border border-emerald-300/40'
                                : 'glass-btn text-white'
                            }`}
                          >
                            {isCurrentPlaying ? (
                              <>
                                <Volume2 className="w-3.5 h-3.5 animate-pulse text-emerald-400" />
                                <span>Al Aire</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Sintonizar</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Studio Telemetry Footer */}
            <div className="px-5 py-3.5 border-t border-white/[0.08] bg-white/[0.02] flex items-center justify-between font-mono text-[11px] text-white/55 tracking-wider">
              <span>{currentTabTracks.length} PISTAS</span>
              <span className="text-white/20">•</span>
              <span>{formatTotalDuration(currentTabTracks)}</span>
              <span className="text-white/20">•</span>
              <span className="text-white/80 font-bold">32-BIT FLOAT</span>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};

export default PlaylistSidebar;
