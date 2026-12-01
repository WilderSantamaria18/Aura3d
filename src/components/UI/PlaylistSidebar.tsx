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
  Wand2,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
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

type SidebarTab = 'queue' | 'favorites' | 'playlists' | 'radio';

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

  const [activeTab, setActiveTab] = useState<SidebarTab>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 150);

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

  // Tab Definitions
  const tabs: TabItem<SidebarTab>[] = [
    { id: 'queue', label: 'Cola', count: queue.length, icon: <Music className="w-3 h-3" /> },
    { id: 'favorites', label: 'Favoritos', count: favorites.length, icon: <Heart className="w-3 h-3" /> },
    { id: 'playlists', label: 'Listas', count: playlists.length, icon: <ListMusic className="w-3 h-3" /> },
    { id: 'radio', label: 'Radio', icon: <Radio className="w-3 h-3" /> },
  ];

  // Search Filtering
  const filterQuery = debouncedSearch.trim().toLowerCase();

  const filteredQueue = useMemo(() => {
    let list = queue;
    if (filterQuery) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(filterQuery) ||
          t.artist.toLowerCase().includes(filterQuery) ||
          (t.genre && t.genre.toLowerCase().includes(filterQuery))
      );
    }
    if (energyFilter !== 'all') {
      list = camelotWheelService.filterTracksByEnergy(list, energyFilter, currentTrack);
    }
    return list;
  }, [queue, filterQuery, energyFilter, currentTrack]);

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
            className="fixed left-4 top-[80px] bottom-4 w-[clamp(320px,92vw,440px)] ios-glass-sheet rounded-[28px] z-[60] flex flex-col overflow-hidden select-none pointer-events-auto max-sm:inset-x-3 max-sm:bottom-3 max-sm:top-[80px] max-sm:w-auto"
          >
            {/* Drag & Drop Visual Overlay Feedback */}
            {isDragging && (
              <div className="absolute inset-0 z-50 liquid-glass-drawer border-2 border-dashed border-cyan-400/70 flex items-center justify-center bg-cyan-400/[0.08] backdrop-blur-md pointer-events-none animate-in fade-in duration-150">
                <div className="text-center p-6 rounded-3xl bg-black/50 border border-white/20 shadow-2xl">
                  <Upload className="w-12 h-12 text-cyan-400 mx-auto mb-3" />
                  <p className="text-sm font-bold text-white tracking-tight">Suelta para importar a la estación</p>
                  <p className="text-xs text-white/50 mt-1 font-mono">FLAC · WAV · MP3 · AAC · M4A</p>
                </div>
              </div>
            )}

            {/* Header: Dynamic Island Style Studio Title */}
            <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02]">
              <div className="flex items-center gap-3">
                <div className="glass-item is-active !rounded-2xl w-11 h-11 flex items-center justify-center text-cyan-300">
                  <ListMusic className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-aesthetic text-white text-[18px] flex items-center gap-2">
                    Biblioteca
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-cyan-400/10 border border-cyan-400/30 text-cyan-300">
                      STUDIO
                    </span>
                  </h3>
                  <p className="font-editorial-serif italic text-[14.5px] text-white/65 mt-0.5">Cola, favoritos y emisoras 24/7</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="glass-btn w-9 h-9 text-white/70 hover:text-white flex items-center justify-center"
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
              }}
            />

            {/* Instant Search Bar */}
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={
                activeTab === 'radio'
                  ? 'Buscar emisora en vivo...'
                  : activeTab === 'playlists'
                  ? 'Buscar en playlists...'
                  : 'Buscar por título o artista...'
              }
            />

            {/* Action Bar: Local Import Pill */}
            <div className="px-4 pt-3 pb-1 flex items-center gap-2.5">
              <label className="glass-btn flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2 px-4 text-[13px] font-medium text-white">
                <Upload className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                <span className="truncate">Importar Audio Local</span>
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
                  className={`glass-btn min-h-[44px] px-3.5 text-[12px] font-mono tracking-wider flex items-center gap-1.5 transition-all ${
                    isDjSorting
                      ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200 shadow-[0_0_16px_rgba(6,182,212,0.4)]'
                      : 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 hover:border-cyan-400/60 shadow-[0_0_12px_rgba(6,182,212,0.15)]'
                  }`}
                  title="DJ Smart Sort: Reorganizar automáticamente por Rueda de Camelot y progresión de BPM (1 Clic)"
                >
                  <Disc3 className={`w-3.5 h-3.5 text-cyan-300 ${isDjSorting ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline font-semibold">DJ Sort</span>
                </button>
              )}

              {activeTab === 'queue' && (
                <button
                  type="button"
                  onClick={toggleInfiniteRadio}
                  className={`glass-btn min-h-[44px] px-3.5 text-[12px] font-mono tracking-wider flex items-center gap-1.5 transition-all ${
                    isInfiniteRadioActive
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.3)]'
                      : 'text-white/50 hover:text-white/80'
                  }`}
                  title={isInfiniteRadioActive ? 'Radio Infinita activa: reproduce temas similares sin parar' : 'Activar Radio Infinita'}
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isInfiniteRadioActive ? 'text-cyan-300 animate-spin-slow' : 'text-white/40'}`} />
                  <span className="hidden sm:inline">Radio Infinita</span>
                  <span className={`w-1.5 h-1.5 rounded-full ${isInfiniteRadioActive ? 'bg-cyan-400 animate-pulse' : 'bg-white/20'}`} />
                </button>
              )}

              {activeTab === 'queue' && queue.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearQueueClick}
                  className={`glass-btn min-h-[44px] px-4 text-[12px] font-mono tracking-wider flex items-center gap-1.5 ${
                    isConfirmingClear
                      ? 'is-danger text-rose-200 animate-pulse'
                      : 'text-white/70 hover:text-rose-300'
                  }`}
                  title="Limpiar cola de reproducción"
                >
                  {isConfirmingClear ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-rose-400" />
                      <span>¿Confirmar?</span>
                    </>
                  ) : (
                    <>
                      <Eraser className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Limpiar</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Energy & Harmonic Filters Pill Bar (Queue Tab) */}
            {activeTab === 'queue' && queue.length > 0 && (
              <div className="px-4 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'harmonic', label: '✦ Armónicos' },
                  { id: 'high_energy', label: '⚡ Alta Energía' },
                  { id: 'chill', label: '🌊 Chill' },
                  { id: 'peak_time', label: '🔥 Peak Time' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEnergyFilter(f.id as EnergyFilterType)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono whitespace-nowrap transition-all duration-200 border cursor-pointer ${
                      energyFilter === f.id
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.25)] font-semibold'
                        : 'bg-white/[0.04] border-white/10 text-white/50 hover:text-white/80 hover:bg-white/[0.08]'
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
                  {filteredQueue.length === 0 ? (
                    <EmptyState
                      icon={filterQuery ? Music : Upload}
                      title={filterQuery ? 'Sin coincidencias' : 'Cola de reproducción vacía'}
                      description={
                        filterQuery
                          ? `No encontramos pistas con "${filterQuery}".`
                          : 'Arrastra tus archivos de audio aquí o carga pistas desde tu biblioteca.'
                      }
                    />
                  ) : (
                    filteredQueue.map((track, idx) => {
                      const isTrackActive = currentTrack?.id === track.id;
                      const isDragOver = dragOverQueueIndex === idx;
                      const isBeingDragged = draggedQueueIndex === idx;

                      return (
                        <React.Fragment key={`${track.id}_${idx}`}>
                          {idx > 0 && energyFilter === 'all' && !filterQuery && (
                            <HarmonicTrackConnector
                              prevTrack={filteredQueue[idx - 1]}
                              nextTrack={track}
                              index={idx}
                            />
                          )}

                          <div
                            draggable={!debouncedSearch}
                            onDragStart={(e) => {
                              setDraggedQueueIndex(idx);
                              e.dataTransfer.setData('text/plain', String(idx));
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dragOverQueueIndex !== idx) setDragOverQueueIndex(idx);
                            }}
                            onDragLeave={() => {
                              if (dragOverQueueIndex === idx) setDragOverQueueIndex(null);
                            }}
                            onDrop={(e) => {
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
                              isDragOver ? 'ring-2 ring-cyan-400 bg-cyan-500/10 scale-[1.01]' : ''
                            } ${isBeingDragged ? 'opacity-35 scale-95' : 'opacity-100'}`}
                          >
                            <TrackItem
                              track={track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(track.id)}
                              onPlay={() => playTrack(track)}
                              onToggleFavorite={toggleFavorite}
                              onPlayNext={playNext}
                              onRemove={() => removeFromQueue(idx)}
                            />
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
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
                      className="flex items-center gap-2 rounded-xl bg-cyan-400/[0.08] px-3 py-2 text-xs text-cyan-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    >
                      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-cyan-300 motion-reduce:animate-none" aria-hidden="true" />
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
                            className="flex items-center gap-1 text-[12px] text-cyan-300 hover:text-cyan-200 font-semibold cursor-pointer ml-1"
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
                              <div className="glass-item !rounded-xl w-11 h-11 flex items-center justify-center text-white/60 group-hover:text-cyan-300">
                                <ListMusic className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-[14px] font-semibold text-white tracking-tight">{pl.name}</p>
                                <p className="text-[12px] text-white/55 font-mono mt-0.5">
                                  {pl.tracks.length} {pl.tracks.length === 1 ? 'canción' : 'canciones'}
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-cyan-400/60 group-hover:text-cyan-300 transition-colors">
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
                          className="text-xs text-cyan-300 hover:text-cyan-200 font-mono flex items-center gap-1 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" /> Volver a listas
                        </button>
                        <span className="text-xs font-semibold text-white truncate max-w-[180px]">
                          {activePlaylist?.name}
                        </span>
                      </div>

                      {currentTrack && activePlaylist && (
                        <button
                          type="button"
                          onClick={() => addToPlaylist(activePlaylist.id, currentTrack)}
                          className="glass-btn w-full py-2.5 text-xs text-white/90 flex items-center justify-center gap-1.5 font-mono"
                        >
                          <Plus className="w-3.5 h-3.5 text-cyan-400" /> Añadir pista actual ({currentTrack.title})
                        </button>
                      )}

                      {filteredPlaylistTracks.length === 0 ? (
                        <div className="text-center py-8 text-white/40 text-xs font-mono">
                          Esta playlist no tiene canciones aún
                        </div>
                      ) : (
                        filteredPlaylistTracks.map((track) => {
                          const isTrackActive = currentTrack?.id === track.id;
                          return (
                            <TrackItem
                              key={track.id}
                              track={track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(track.id)}
                              onPlay={() => playTrack(track)}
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
                            className="text-[12px] font-mono text-cyan-300 hover:text-cyan-200 flex items-center gap-1.5 cursor-pointer"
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
              <span className="text-cyan-400/80 font-bold">32-BIT FLOAT</span>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};

export default PlaylistSidebar;
