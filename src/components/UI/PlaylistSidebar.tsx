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
  HardDrive,
  Trash2,
  BookmarkPlus,
  Clock,
} from 'lucide-react';
import { offlineAudioCache, type OfflineTrackMeta } from '../../services/offlineAudioCache';
import { streamingPrefsService } from '../../services/streamingPrefsService';
import { playbackHistoryService, type PlaybackHistoryEntry } from '../../services/playbackHistoryService';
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

type SidebarTab = 'queue' | 'history' | 'favorites' | 'playlists' | 'radio';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Ahora';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Hace ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'Ayer' : `Hace ${days}d`;
}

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

  const { loadFile, loadYouTubeTrack, playRadioStation, playTrack, playSavedTrack, error: playbackError } = useAudioPlayerActions();
  const {
    isSpotifyConnected,
    spotifyQueue,
    spotifyQueueSource,
    spotifyContextUri,
    spotifyNeedsReauth,
    isSyncingSpotifyQueue,
    spotifyRecentTracks,
    searchSpotifyTracks,
    refreshSpotifyQueue,
    refreshSpotifyRecent,
    connectSpotify,
    playUri,
  } = useSpotifyPlayer();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const [queueOriginPref, setQueueOriginPref] = useState<'auto' | 'spotify' | 'local'>('auto');
  const [spotifySection, setSpotifySection] = useState<'queue' | 'recent'>('queue');
  const showSpotifyQueue =
    isSpotifyConnected &&
    (queueOriginPref === 'spotify' ||
      (queueOriginPref === 'auto' && (spotifyActive || queue.length === 0)));

  const liveSpotifyTracks = useMemo(() => {
    if (spotifySection === 'recent') return spotifyRecentTracks;
    const base = spotifyQueue;
    if (spotifyActive && currentTrack && !base.some((t) => isSameTrack(t, currentTrack))) {
      return [currentTrack, ...base];
    }
    return base;
  }, [
    spotifySection,
    spotifyRecentTracks,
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
    searchSpotifyTracks(q, 10)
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
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [queueSavedFlash, setQueueSavedFlash] = useState(false);
  const [offlineOnly, setOfflineOnly] = useState<boolean>(() => streamingPrefsService.get().offlineOnly);
  const [historyEntries, setHistoryEntries] = useState<PlaybackHistoryEntry[]>(() => playbackHistoryService.getAll());

  useEffect(() => {
    const unsubStream = streamingPrefsService.subscribe(() => {
      setOfflineOnly(streamingPrefsService.get().offlineOnly);
    });
    const unsubHist = playbackHistoryService.subscribe(() => {
      setHistoryEntries([...playbackHistoryService.getAll()]);
    });
    return () => {
      unsubStream();
      unsubHist();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void offlineAudioCache.listTracks().then((list) => {
        if (alive) setOfflineTracks(list);
      });
    };
    refresh();
    const unsub = offlineAudioCache.subscribe(refresh);
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const handleSaveQueueAsPlaylist = () => {
    if (queue.length === 0) return;
    const name = `Mix ${new Date().toLocaleDateString('es', { day: '2-digit', month: 'short' })} (${queue.length})`;
    createPlaylist(name);
    setTimeout(() => {
      const latest = usePlayerStore.getState().playlists;
      const created = latest.find((p) => p.name === name);
      if (created) {
        queue.forEach((t) => addToPlaylist(created.id, t));
      }
      setQueueSavedFlash(true);
      setTimeout(() => setQueueSavedFlash(false), 1800);
    }, 60);
  };

  const handlePlayOfflineTrack = async (id: string) => {
    const cached = await offlineAudioCache.getTrackFile(id);
    if (cached?.file) {
      loadFile(cached.file);
    }
  };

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
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
        void offlineAudioCache.saveTrackFile(
          {
            id: `offline_${file.name}_${file.size}`,
            title: cleanTitle,
            artist: 'Archivo Local (Offline)',
            duration: 0,
            sourceType: 'local',
            addedAt: Date.now(),
          },
          file
        );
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

  // Tab Definitions — Biblioteca limpia: Cola · Favoritos · Listas locales · Radio (Álbumes/Playlists Spotify y DJ viven en sus propios apartados)
  const activeQueueCount = showSpotifyQueue ? liveSpotifyTracks.length : queue.length;
  const tabs: TabItem<SidebarTab>[] = [
    { id: 'queue', label: 'Cola', count: activeQueueCount, icon: <Music className="w-3 h-3" /> },
    { id: 'history', label: 'Recientes', count: historyEntries.length, icon: <Clock className="w-3 h-3" /> },
    { id: 'favorites', label: 'Favoritos', count: favorites.length, icon: <Heart className="w-3 h-3" /> },
    { id: 'playlists', label: 'Listas', count: playlists.length, icon: <ListMusic className="w-3 h-3" /> },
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

  // Current active track list for telemetry
  const currentTabTracks = useMemo(() => {
    if (activeTab === 'queue') return filteredQueue;
    if (activeTab === 'favorites') return filteredFavorites;
    if (activeTab === 'playlists' && activePlaylist) return filteredPlaylistTracks;
    return [];
  }, [activeTab, filteredQueue, filteredFavorites, activePlaylist, filteredPlaylistTracks]);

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
                    Cola de Reproducción
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-white/[0.09] border border-white/[0.14] text-white/80">
                      {activeQueueCount}
                    </span>
                  </h3>
                  <p className="font-editorial-serif italic text-[14px] text-white/62 mt-0.5 truncate">Arrastra para reordenar tus canciones</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-9 h-9 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Cerrar cola de reproducción"
                title="Cerrar (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Instant Search Bar */}
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Buscar en la cola..."
            />

            {/* Barra de acciones compacta en una sola fila limpia */}
            <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between gap-2">
              <label className="h-9 rounded-full ios-glass-tile ios-press inline-flex items-center gap-1.5 px-3.5 text-[12px] font-semibold text-white cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5 text-white/85 shrink-0" />
                <span>Importar</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac"
                  multiple
                  onChange={handleLocalFilePick}
                  className="hidden"
                />
              </label>

              {activeTab === 'queue' && (
                <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/[0.04] border border-white/[0.09]">
                  {queue.length > 1 && (
                    <button
                      type="button"
                      onClick={handleDjSmartSort}
                      disabled={isDjSorting}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${
                        isDjSorting ? 'ios-pill-active' : 'text-white/75 hover:text-white hover:bg-white/[0.09]'
                      }`}
                      title="DJ Smart Sort: ordenar por BPM y armonía Camelot"
                      aria-label="DJ Smart Sort"
                    >
                      <Disc3 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleInfiniteRadio}
                    aria-pressed={isInfiniteRadioActive}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${
                      isInfiniteRadioActive ? 'ios-pill-active' : 'text-white/75 hover:text-white hover:bg-white/[0.09]'
                    }`}
                    title={isInfiniteRadioActive ? 'Radio Infinita activa' : 'Activar Radio Infinita'}
                    aria-label="Radio Infinita"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </button>

                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSaveQueueAsPlaylist}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press ${
                        queueSavedFlash ? 'ios-pill-active' : 'text-white/75 hover:text-white hover:bg-white/[0.09]'
                      }`}
                      title="Guardar cola actual como playlist"
                      aria-label="Guardar cola como playlist"
                    >
                      {queueSavedFlash ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                    </button>
                  )}

                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearQueueClick}
                      className={`h-8 rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer ios-press ${
                        isConfirmingClear
                          ? 'px-2.5 bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[11px] font-semibold'
                          : 'w-8 text-white/70 hover:text-rose-200 hover:bg-white/[0.09]'
                      }`}
                      title="Limpiar cola de reproducción"
                      aria-label="Limpiar cola"
                    >
                      {isConfirmingClear ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                          <span>Borrar</span>
                        </>
                      ) : (
                        <Eraser className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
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
                  {offlineOnly && (
                    <div className="rounded-2xl bg-amber-500/15 border border-amber-400/30 px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-amber-200">
                      <span>Modo Solo Offline activo</span>
                      <button
                        type="button"
                        onClick={() => streamingPrefsService.setOfflineOnly(false)}
                        className="underline font-semibold cursor-pointer hover:text-white"
                      >
                        Desactivar
                      </button>
                    </div>
                  )}
                  {/* Barra de origen Spotify en vivo vs Cola local */}
                  {isSpotifyConnected && (
                    <div className="liquify-card rounded-[18px] p-2.5 flex flex-col gap-2">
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
                                void refreshSpotifyRecent();
                              }}
                              className="h-7 px-2.5 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                              title="Sincronizar cola de Spotify"
                            >
                              <RefreshCw className={`w-3 h-3 ${isSyncingSpotifyQueue ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Sub-navegación limpia en Cola: En vivo · Recientes */}
                      {showSpotifyQueue && (
                        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar relative z-10">
                          {(
                            [
                              ['queue', 'En vivo'],
                              ['recent', 'Recientes'],
                            ] as const
                          ).map(([id, label]) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => {
                                setSpotifySection(id);
                                if (id === 'recent' && spotifyRecentTracks.length === 0) {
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
                            {spotifySection === 'recent'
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

                  {filteredQueue.length === 0 ? (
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
                                    spotifyContextUri,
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
                  )}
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
