import React, { useState, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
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
  Pin,
  PlayCircle,
  Repeat,
  Repeat1,
  Shuffle,
} from 'lucide-react';
import { pinnedPlaylistService } from '../../services/pinnedAndSearchHistoryService';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { offlineAudioCache, type OfflineTrackMeta } from '../../services/offlineAudioCache';
import { streamingPrefsService } from '../../services/streamingPrefsService';
import { playbackHistoryService, type PlaybackHistoryEntry } from '../../services/playbackHistoryService';
import { infiniteRadioService } from '../../services/infiniteRadioService';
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
import { SwipeableTrackRow } from './SwipeableTrackRow';
import { HarmonicTrackConnector } from './HarmonicTrackConnector';
import { notifyGlassScrollActivity } from '../../services/glassAppearanceService';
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
    activeMusicPlatform,
    youtubeSession,
    spotifySession,
    switchMusicPlatform,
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
    isShuffled,
    repeatMode,
    toggleShuffle,
    setRepeatMode,
    createPlaylist,
    deletePlaylist,
    addToPlaylist,
    removeFromPlaylist,
    setQueue,
    playbackStatus,
    playbackMessage,
    isInfiniteRadioActive,
    toggleInfiniteRadio,
    smartDjSortQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      isSidebarOpen: s.isSidebarOpen,
      setSidebarOpen: s.setSidebarOpen,
      activeMusicPlatform: s.activeMusicPlatform,
      youtubeSession: s.youtubeSession,
      spotifySession: s.spotifySession,
      switchMusicPlatform: s.switchMusicPlatform,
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
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      createPlaylist: s.createPlaylist,
      deletePlaylist: s.deletePlaylist,
      addToPlaylist: s.addToPlaylist,
      removeFromPlaylist: s.removeFromPlaylist,
      setQueue: s.setQueue,
      playbackStatus: s.playbackStatus,
      playbackMessage: s.playbackMessage,
      isInfiniteRadioActive: s.isInfiniteRadioActive,
      toggleInfiniteRadio: s.toggleInfiniteRadio,
      smartDjSortQueue: s.smartDjSortQueue,
    }))
  );

  const { loadFile, loadAudioFiles, loadYouTubeTrack, playRadioStation, playTrack, playSavedTrack, error: playbackError } = useAudioPlayerActions();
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

  const [spotifySection, setSpotifySection] = useState<'queue' | 'recent'>('queue');
  // Ocultar Spotify hasta que el usuario haya conectado su cuenta
  const showSpotifyQueue = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const youtubeQueue = useMemo(() => {
    const raw = activeMusicPlatform === 'youtube' ? queue : youtubeSession.queue;
    return raw.filter((t) => t.sourceType !== 'spotify');
  }, [activeMusicPlatform, queue, youtubeSession.queue]);

  const liveSpotifyTracks = useMemo(() => {
    if (!isSpotifyConnected) return [];
    if (spotifySection === 'recent') return spotifyRecentTracks;
    const base = spotifyQueue.length > 0 ? spotifyQueue : spotifySession.queue;
    const activeSpTrack =
      spotifyActive && currentTrack
        ? currentTrack
        : spotifySession.currentTrack;
    if (activeSpTrack && !base.some((t) => isSameTrack(t, activeSpTrack))) {
      return [activeSpTrack, ...base];
    }
    return base;
  }, [
    isSpotifyConnected,
    spotifySection,
    spotifyRecentTracks,
    spotifyQueue,
    spotifySession.queue,
    spotifySession.currentTrack,
    spotifyActive,
    currentTrack,
  ]);

  const [activeTab, setActiveTab] = useState<SidebarTab>('queue');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 200);
  const [spotifySearchResults, setSpotifySearchResults] = useState<Track[]>([]);
  const [isSearchingSpotifyCatalog, setIsSearchingSpotifyCatalog] = useState(false);

  // Buscar directamente en el catálogo de Spotify SOLO cuando el usuario está en la plataforma Spotify
  useEffect(() => {
    const q = debouncedSearch.trim();
    if (!showSpotifyQueue || !isSpotifyConnected || q.length < 2 || activeTab !== 'queue') {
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
  }, [debouncedSearch, showSpotifyQueue, isSpotifyConnected, activeTab, searchSpotifyTracks]);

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
  const uiStyle = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get().uiStyle,
    () => glassAppearanceService.get().uiStyle
  );
  const isLinerStyle = uiStyle === 'liner';

  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [pinnedPlaylistIds, setPinnedPlaylistIds] = useState<string[]>(() =>
    pinnedPlaylistService.getPinnedIds()
  );
  useEffect(() => {
    return pinnedPlaylistService.subscribe(() => {
      setPinnedPlaylistIds(pinnedPlaylistService.getPinnedIds());
    });
  }, []);
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [queueSavedFlash, setQueueSavedFlash] = useState(false);
  const [offlineOnly, setOfflineOnly] = useState<boolean>(() => streamingPrefsService.get().offlineOnly);
  const [historyEntries, setHistoryEntries] = useState<PlaybackHistoryEntry[]>(() => playbackHistoryService.getAll());
  const [historySourceFilter, setHistorySourceFilter] = useState<'all' | 'youtube' | 'spotify' | 'local'>('all');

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

  const [offlineBatch, setOfflineBatch] = useState<{
    playlistId: string;
    done: number;
    total: number;
    note?: string;
  } | null>(null);

  const handleDownloadPlaylistOffline = async (playlistId: string, tracks: Track[]) => {
    if (!tracks.length || offlineBatch?.playlistId === playlistId) return;
    setOfflineBatch({ playlistId, done: 0, total: tracks.length });
    const res = await offlineAudioCache.cacheTracksBatch(tracks, {
      onProgress: (done, total) => {
        setOfflineBatch({ playlistId, done, total });
      },
    });
    const note = res.blockedReason
      ? res.blockedReason
      : `Listo: ${res.saved} nuevas · ${res.skipped} ya guardadas`;
    setOfflineBatch({ playlistId, done: tracks.length, total: tracks.length, note });
    setTimeout(() => {
      setOfflineBatch((cur) => (cur?.playlistId === playlistId ? null : cur));
    }, 3200);
  };

  const handleSaveQueueAsPlaylist = () => {
    const sourceTracks = showSpotifyQueue ? liveSpotifyTracks : youtubeQueue;
    if (sourceTracks.length === 0) return;
    const name = `Mix ${new Date().toLocaleDateString('es', { day: '2-digit', month: 'short' })} (${sourceTracks.length})`;
    createPlaylist(name);
    const latest = usePlayerStore.getState().playlists;
    const created = latest[latest.length - 1];
    if (created) {
      sourceTracks.forEach((t) => addToPlaylist(created.id, t));
      setSelectedPlaylistId(created.id);
    }
    setQueueSavedFlash(true);
    setTimeout(() => setQueueSavedFlash(false), 1800);
  };

  const handlePlayLocalPlaylist = (tracks: Track[], startIndex = 0) => {
    if (!tracks.length) return;
    const target = tracks[startIndex] || tracks[0];
    if (!target) return;
    setQueue(tracks, startIndex);
    void playSavedTrack(target);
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
      void loadAudioFiles(Array.from(files));
    }
  };

  // Tab Definitions — estrictamente contextuales según la plataforma activa
  const activeQueueCount = showSpotifyQueue ? liveSpotifyTracks.length : youtubeQueue.length;
  const spotifyHistoryCount = useMemo(
    () => historyEntries.filter((e) => e.track.sourceType === 'spotify').length,
    [historyEntries]
  );
  const spotifyFavoritesCount = useMemo(
    () => favorites.filter((f) => f.sourceType === 'spotify').length,
    [favorites]
  );
  const tabs: TabItem<SidebarTab>[] = showSpotifyQueue
    ? [
        { id: 'queue', label: 'Cola', count: activeQueueCount, icon: <Music className="w-3 h-3" /> },
        { id: 'history', label: 'Recientes', count: spotifyHistoryCount, icon: <Clock className="w-3 h-3" /> },
        { id: 'favorites', label: 'Favoritos', count: spotifyFavoritesCount, icon: <Heart className="w-3 h-3" /> },
      ]
    : [
        { id: 'queue', label: 'Cola', count: activeQueueCount, icon: <Music className="w-3 h-3" /> },
        { id: 'history', label: 'Recientes', count: historyEntries.length, icon: <Clock className="w-3 h-3" /> },
        { id: 'favorites', label: 'Favoritos', count: favorites.length, icon: <Heart className="w-3 h-3" /> },
        { id: 'playlists', label: 'Listas', count: playlists.length, icon: <ListMusic className="w-3 h-3" /> },
      ];

  // Si el usuario cambia a Spotify estando en la pestaña "Listas locales", regresar suavemente a "Cola"
  useEffect(() => {
    if (showSpotifyQueue && activeTab === 'playlists') {
      setActiveTab('queue');
      setSelectedPlaylistId(null);
    }
  }, [showSpotifyQueue, activeTab]);

  // Search Filtering
  const filterQuery = debouncedSearch.trim().toLowerCase();

  const offlineIdSet = useMemo(() => new Set(offlineTracks.map((o) => o.id)), [offlineTracks]);

  const filteredQueue = useMemo(() => {
    let list = showSpotifyQueue ? liveSpotifyTracks : youtubeQueue;
    if (!showSpotifyQueue && offlineOnly) {
      list = list.filter((t) => Boolean(t.file) || t.sourceType === 'local' || offlineIdSet.has(t.id));
    }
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
  }, [showSpotifyQueue, liveSpotifyTracks, youtubeQueue, offlineOnly, offlineIdSet, filterQuery, energyFilter, currentTrack]);

  const [autoplayEnabled, setAutoplayEnabled] = useState(() => infiniteRadioService.isEnabled());
  const [activeRadioSeed, setActiveRadioSeed] = useState(() => infiniteRadioService.getActiveRadioSeed());
  const [isLoadingRadioMix, setIsLoadingRadioMix] = useState(false);
  useEffect(
    () =>
      infiniteRadioService.subscribe(() => {
        setAutoplayEnabled(infiniteRadioService.isEnabled());
        setActiveRadioSeed(infiniteRadioService.getActiveRadioSeed());
      }),
    []
  );

  const handleToggleRadioMix = async () => {
    const nextEnabled = !autoplayEnabled;
    infiniteRadioService.setEnabled(nextEnabled);
    if (isInfiniteRadioActive !== nextEnabled) {
      toggleInfiniteRadio();
    }
    if (!nextEnabled) {
      infiniteRadioService.clearActiveRadio();
      return;
    }
    const st = usePlayerStore.getState();
    const seed = st.currentTrack;
    if (!seed || isLoadingRadioMix) return;
    // Solo generar cola si está vacía o tiene <= 2 pistas para no pisar una cola ya armada
    if (st.queue.length <= 2) {
      setIsLoadingRadioMix(true);
      try {
        await infiniteRadioService.startRadioFromTrack(seed);
      } finally {
        setIsLoadingRadioMix(false);
      }
    }
  };

  const handleRefreshRadioMix = async () => {
    const seed = usePlayerStore.getState().currentTrack;
    if (!seed || isLoadingRadioMix) return;
    setIsLoadingRadioMix(true);
    try {
      await infiniteRadioService.startRadioFromTrack(seed);
    } finally {
      setIsLoadingRadioMix(false);
    }
  };

  const currentTabTracks = filteredQueue;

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
            className="aura-playlist-scrim fixed inset-x-0 bottom-0 top-[72px] bg-black/45 z-[59]"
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
            onDragEnter={!showSpotifyQueue ? handleDragEnter : undefined}
            onDragLeave={!showSpotifyQueue ? handleDragLeave : undefined}
            onDragOver={!showSpotifyQueue ? handleDragOver : undefined}
            onDrop={!showSpotifyQueue ? handleDrop : undefined}
            role="dialog"
            aria-modal="true"
            aria-label="Biblioteca de Audio de Estudio"
            className="aura-playlist-sidebar fixed left-4 top-[76px] bottom-4 w-[clamp(308px,92vw,440px)] ios-glass-sheet rounded-[28px] z-[60] flex flex-col overflow-hidden select-none pointer-events-auto max-sm:inset-x-2.5 max-sm:bottom-3 max-sm:top-[68px] max-sm:w-auto"
          >
            {/* Drag & Drop Visual Overlay Feedback (solo en modo YouTube / Local) */}
            {!showSpotifyQueue && isDragging && (
              <div className="absolute inset-0 z-50 border-2 border-dashed border-white/60 flex items-center justify-center bg-black/82 pointer-events-none">
                <div className="text-center p-6 rounded-3xl bg-white/[0.06] border border-white/20">
                  <Upload className="w-10 h-10 text-white mx-auto mb-3" />
                  <p className="font-aesthetic text-[16px] text-white">Suelta para importar a la estación</p>
                  <p className="text-xs text-white/55 mt-1 font-mono">FLAC · WAV · MP3 · AAC · M4A</p>
                </div>
              </div>
            )}

            {/* Header: RightDrawerHeader 1:1 de Liner o iOS Editorial Sheet */}
            {isLinerStyle ? (
              <div className="relative shrink-0 z-20 flex items-center gap-[10px] px-[14px] pt-[12px] pb-[8px] select-none">
                <div className="flex min-w-0 flex-1 flex-col">
                  <h2 className="m-0 truncate text-[16px] font-[600] leading-tight tracking-tight text-white">
                    {showSpotifyQueue ? 'Cola de Spotify' : 'Cola'}
                  </h2>
                  <span className="truncate text-[12px] leading-tight text-white/45">
                    {activeQueueCount} {activeQueueCount === 1 ? 'pista' : 'pistas'}
                  </span>
                </div>
                <div className="flex h-[36px] shrink-0 items-center gap-[2px]">
                  <button
                    type="button"
                    onClick={() => toggleShuffle()}
                    aria-label="Aleatorio"
                    aria-pressed={isShuffled}
                    title="Aleatorio"
                    className={`inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.94] ${
                      isShuffled
                        ? 'bg-white/[0.10] text-[#dcf4ca]'
                        : 'bg-transparent text-white/65 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <Shuffle className="w-[16px] h-[16px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRepeatMode(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off')
                    }
                    aria-label="Repetir"
                    aria-pressed={repeatMode !== 'off'}
                    title="Repetir"
                    className={`inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.94] ${
                      repeatMode !== 'off'
                        ? 'bg-white/[0.10] text-[#dcf4ca]'
                        : 'bg-transparent text-white/65 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-[16px] h-[16px]" />
                    ) : (
                      <Repeat className="w-[16px] h-[16px]" />
                    )}
                  </button>
                  {!showSpotifyQueue && (
                    <button
                      type="button"
                      disabled={activeQueueCount === 0}
                      onClick={handleClearQueueClick}
                      aria-label="Limpiar cola"
                      title="Limpiar cola"
                      className="inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 bg-transparent text-white/65 hover:bg-white/[0.07] hover:text-white disabled:opacity-35 cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[0.94]"
                    >
                      <Trash2 className="w-[16px] h-[16px]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    aria-label="Cerrar cola de reproducción"
                    title="Cerrar (Esc)"
                    className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[7px] border-0 bg-transparent text-white/55 hover:bg-white/[0.07] hover:text-white cursor-pointer transition-colors"
                  >
                    <X className="w-[16px] h-[16px]" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-5 pt-5 pb-4 flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="ios-glass-tile rounded-2xl w-10 h-10 flex items-center justify-center text-white shrink-0">
                    <ListMusic className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-aesthetic text-white text-[18px] leading-tight flex items-center gap-2">
                      {showSpotifyQueue ? 'Cola de Spotify' : 'Cola de Reproducción'}
                      <span className="text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-full bg-white/[0.09] border border-white/[0.14] text-white/80">
                        {activeQueueCount}
                      </span>
                    </h3>
                    <p className="font-editorial-serif italic text-[14px] text-white/62 mt-0.5 truncate">
                      {showSpotifyQueue
                        ? 'Selección autónoma en Auralis · Sin sobrescritura remota'
                        : 'Arrastra para reordenar tus canciones'}
                    </p>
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
            )}

            {/* Instant Search Bar */}
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder={
                activeTab === 'playlists'
                  ? 'Buscar en listas locales...'
                  : activeTab === 'favorites'
                    ? 'Buscar en favoritos...'
                    : activeTab === 'history'
                      ? 'Buscar en recientes...'
                      : showSpotifyQueue
                        ? 'Buscar en Spotify...'
                        : 'Buscar en cola de YouTube / Local...'
              }
            />

            {/* Pestañas principales: Cola · Recientes · Favoritos · Listas locales */}
            <div className="px-3.5 pt-2">
              <SegmentedTabs
                tabs={tabs}
                activeTab={activeTab}
                onChange={(nextTab) => {
                  setActiveTab(nextTab);
                  if (nextTab !== 'playlists') setSelectedPlaylistId(null);
                }}
              />
            </div>

            {/* Barra de acciones compacta (solo YouTube / Local) */}
            {!showSpotifyQueue && (
              <div className="px-3.5 pt-2.5 pb-1 flex items-center justify-between gap-2">
                <label className="h-9 rounded-full ios-glass-tile ios-press inline-flex items-center gap-1.5 px-3.5 text-[12px] font-semibold text-white cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5 text-white/85 shrink-0" />
                  <span>Importar</span>
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.lrc"
                    multiple
                    onChange={handleLocalFilePick}
                    className="hidden"
                  />
                </label>

                {activeTab === 'queue' && (
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/[0.04] border border-white/[0.09]">
                    {youtubeQueue.length > 1 && (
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
                      disabled={isLoadingRadioMix || !currentTrack}
                      onClick={() => void handleRefreshRadioMix()}
                      aria-pressed={Boolean(activeRadioSeed)}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ios-press disabled:opacity-40 ${
                        activeRadioSeed || isLoadingRadioMix
                          ? 'ios-pill-active'
                          : 'text-white/75 hover:text-white hover:bg-white/[0.09]'
                      }`}
                      title="Generar Mix de YouTube basado en la canción actual"
                      aria-label="Generar Mix de YouTube"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${isLoadingRadioMix ? 'animate-spin' : ''}`} />
                    </button>

                    {youtubeQueue.length > 0 && (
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

                    {youtubeQueue.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearQueueClick}
                        className={`h-8 rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer ios-press ${
                          isConfirmingClear
                            ? 'px-2.5 bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[11px] font-semibold'
                            : 'w-8 text-white/70 hover:text-rose-200 hover:bg-white/[0.09]'
                        }`}
                        title="Limpiar cola de YouTube"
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
            )}

            {/* Scrollable Track Content List — transición suave al alternar Spotify ↔ YouTube */}
            <motion.div
              key={`sidebar-platform-${activeMusicPlatform}`}
              ref={scrollContainerRef}
              id={`tabpanel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
              initial={{ opacity: 0.45, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onScroll={() => notifyGlassScrollActivity(140)}
              className="flex-1 overflow-y-auto liquid-glass-scrollbar px-4 py-3 space-y-2"
            >
              {/* TAB 1: QUEUE */}
              {activeTab === 'queue' && (
                <div className="space-y-2">
                  {!showSpotifyQueue && offlineOnly && (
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
                  {!showSpotifyQueue && activeRadioSeed && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-2xl liquify-card px-3 py-2 flex items-center justify-between gap-2 border border-white/[0.14]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-white/[0.10] flex items-center justify-center shrink-0">
                          <Radio className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-white truncate">
                            Radio Mix · {activeRadioSeed.title}
                          </div>
                          <div className="text-[10px] text-white/55 truncate">
                            {youtubeQueue.length} pistas en cola automática
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isLoadingRadioMix}
                          onClick={() => void handleRefreshRadioMix()}
                          title="Renovar recomendaciones de esta radio"
                          aria-label="Renovar radio"
                          className="w-7 h-7 rounded-full ios-glass-tile flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRadioMix ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => infiniteRadioService.clearActiveRadio()}
                          title="Ocultar aviso de radio"
                          aria-label="Ocultar aviso de radio"
                          className="w-7 h-7 rounded-full ios-glass-tile flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </motion.div>
                  )}
                  {/* Cabecera exclusiva de Spotify cuando el entorno activo es Spotify */}
                  {showSpotifyQueue && isSpotifyConnected && (
                  <div className="liquify-card rounded-[18px] p-2.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 relative z-10">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-white">
                        <span className="w-2 h-2 rounded-full bg-[#1DB954]" />
                        <span>Spotify</span>
                        <span className="font-mono tabular-nums text-[10px] text-white/60">
                          ({liveSpotifyTracks.length})
                        </span>
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setSpotifySection((prev) => (prev === 'queue' ? 'recent' : 'queue'))
                          }
                          className="h-7 px-2.5 rounded-full ios-glass-tile ios-press text-[10.5px] font-semibold text-white/80 hover:text-white cursor-pointer"
                          title="Alternar entre cola activa y recientes de Spotify"
                        >
                          {spotifySection === 'queue' ? 'Cola' : 'Recientes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void refreshSpotifyQueue();
                            void refreshSpotifyRecent();
                          }}
                          className="h-7 px-2 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                          title="Sincronizar cola de Spotify"
                        >
                          <RefreshCw className={`w-3 h-3 ${isSyncingSpotifyQueue ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-white/65 relative z-10">
                      <span className="truncate">
                        {spotifySection === 'recent'
                          ? 'Escuchadas recientemente en Spotify'
                          : spotifyQueueSource === 'queue'
                            ? 'Cola aislada de Spotify'
                            : spotifyQueueSource === 'context'
                              ? 'Contexto actual de Spotify'
                              : 'Sincronizando sesión de Spotify...'}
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
                  </div>
                  )}

                  {/* Estado de Spotify no conectado dentro de la pestaña Spotify */}
                  {showSpotifyQueue && !isSpotifyConnected && (
                    <div className="liquify-card rounded-2xl p-5 text-center space-y-3 border border-white/[0.08]">
                      <Disc3 className="w-8 h-8 text-[#1DB954] mx-auto" />
                      <div className="space-y-1">
                        <p className="font-aesthetic text-sm text-white">Spotify separado de YouTube</p>
                        <p className="font-editorial-serif italic text-xs text-white/65">
                          Conecta tu cuenta para reproducir tu cola de Spotify de forma independiente.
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
                  )}

                  {/* Resultados directos del catálogo global de Spotify (SOLO en modo Spotify) */}
                  {showSpotifyQueue && isSpotifyConnected && filterQuery.length >= 2 && (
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
                                  void playUri(track.spotifyUri || track.id, null, orderedUris, {
                                    track,
                                    queueTracks: spotifySearchResults.slice(idx),
                                  });
                                }}
                                onToggleFavorite={toggleFavorite}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {showSpotifyQueue && !isSpotifyConnected ? null : filteredQueue.length === 0 ? (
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
                          <SwipeableTrackRow
                            disabled={showSpotifyQueue}
                            onQueue={() => playNext(track)}
                            onRemove={() => {
                              const realIdx = queue.findIndex((q) => q.id === track.id);
                              removeFromQueue(realIdx >= 0 ? realIdx : idx);
                            }}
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
                                    orderedUris,
                                    { track, queueTracks: filteredQueue }
                                  );
                                } else {
                                  void playTrack(track);
                                }
                              }}
                              onToggleFavorite={toggleFavorite}
                              onPlayNext={showSpotifyQueue ? undefined : playNext}
                              onRemove={
                                showSpotifyQueue
                                  ? undefined
                                  : () => {
                                      const realIdx = queue.findIndex((q) => q.id === track.id);
                                      removeFromQueue(realIdx >= 0 ? realIdx : idx);
                                    }
                              }
                            />
                          </SwipeableTrackRow>
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 2: RECIENTES */}
              {activeTab === 'history' && (
                <div className="space-y-2">
                  {historyEntries.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 px-1 pb-1">
                      <div className="flex items-center gap-1">
                        {(
                          [
                            ['all', 'Todos'],
                            ['youtube', 'YT'],
                            ['spotify', 'Spotify'],
                            ['local', 'Local'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setHistorySourceFilter(id)}
                            className={`h-6 px-2 rounded-full text-[10px] font-semibold cursor-pointer transition-colors border ${
                              historySourceFilter === id
                                ? 'ios-pill-active border-transparent'
                                : 'ios-glass-tile text-white/65 hover:text-white border-white/[0.08]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => playbackHistoryService.clear()}
                        className="text-[10.5px] font-medium text-white/50 hover:text-rose-300 transition-colors cursor-pointer px-1.5"
                        title="Limpiar historial reciente"
                      >
                        Limpiar
                      </button>
                    </div>
                  )}

                  {historyEntries.length === 0 ? (
                    <EmptyState
                      icon={Clock}
                      title="Sin historial reciente"
                      description="Las canciones que reproduzcas aparecerán aquí para volver a ellas al instante."
                    />
                  ) : (
                    historyEntries
                      .filter((e) => {
                        if (historySourceFilter !== 'all') {
                          const src = e.track.sourceType || (e.track.youtubeId ? 'youtube' : e.track.spotifyUri ? 'spotify' : 'local');
                          if (src !== historySourceFilter) return false;
                        }
                        return (
                          !filterQuery ||
                          e.track.title.toLowerCase().includes(filterQuery) ||
                          e.track.artist.toLowerCase().includes(filterQuery)
                        );
                      })
                      .map((entry, idx) => {
                        const isTrackActive = currentTrack?.id === entry.track.id;
                        const srcBadge =
                          entry.track.sourceType === 'spotify' || entry.track.spotifyUri
                            ? 'Spotify'
                            : entry.track.sourceType === 'youtube' || entry.track.youtubeId
                              ? 'YouTube'
                              : 'Local';
                        return (
                          <div key={`hist_${entry.track.id}_${idx}`} className="space-y-0.5">
                            <div className="px-2 flex items-center justify-between">
                              <span className="text-[9.5px] font-mono uppercase tracking-wider text-white/38">
                                {srcBadge}
                              </span>
                              <span className="text-[10px] font-mono text-white/40">
                                {formatRelativeTime(entry.playedAt)}
                              </span>
                            </div>
                            <TrackItem
                              track={entry.track}
                              isActive={isTrackActive}
                              isPlaying={isPlaying && isTrackActive}
                              isFavorite={isFavTrack(entry.track.id)}
                              isLoading={resolvingTrackId === entry.track.id}
                              onPlay={() => void handlePlayFavorite(entry.track)}
                              onToggleFavorite={toggleFavorite}
                              onPlayNext={playNext}
                            />
                          </div>
                        );
                      })
                  )}
                </div>
              )}

              {/* TAB 3: FAVORITOS */}
              {activeTab === 'favorites' && (
                <div className="space-y-2">
                  {favorites.length > 0 && (
                    <div className="flex items-center justify-between gap-2 px-1 pb-1">
                      <span className="text-[11px] font-mono text-white/55">
                        {favorites.length} canciones guardadas
                      </span>
                      <button
                        type="button"
                        onClick={() => handlePlayLocalPlaylist(favorites, 0)}
                        className="h-7 px-3 rounded-full ios-pill-active text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Reproducir todo</span>
                      </button>
                    </div>
                  )}

                  {favorites.length === 0 ? (
                    <EmptyState
                      icon={Heart}
                      title="Sin favoritos aún"
                      description="Pulsa el corazón en cualquier canción para guardarla en tu colección."
                    />
                  ) : (
                    favorites
                      .filter(
                        (t) =>
                          !filterQuery ||
                          t.title.toLowerCase().includes(filterQuery) ||
                          t.artist.toLowerCase().includes(filterQuery)
                      )
                      .map((track, idx) => {
                        const isTrackActive = currentTrack?.id === track.id;
                        return (
                          <TrackItem
                            key={`fav_${track.id}_${idx}`}
                            track={track}
                            isActive={isTrackActive}
                            isPlaying={isPlaying && isTrackActive}
                            isFavorite={true}
                            isLoading={resolvingTrackId === track.id}
                            onPlay={() => void handlePlayFavorite(track)}
                            onToggleFavorite={toggleFavorite}
                            onPlayNext={playNext}
                          />
                        );
                      })
                  )}
                </div>
              )}

              {/* TAB 4: LISTAS LOCALES */}
              {activeTab === 'playlists' && (() => {
                const selectedPl = selectedPlaylistId
                  ? playlists.find((p) => p.id === selectedPlaylistId) || null
                  : null;

                if (selectedPl) {
                  return (
                    <div className="space-y-2.5">
                      <div className="liquify-card rounded-[20px] p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedPlaylistId(null)}
                            className="h-8 px-2.5 rounded-full ios-glass-tile inline-flex items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>Listas</span>
                          </button>

                          <div className="flex items-center gap-1.5">
                            {currentTrack && (
                              <button
                                type="button"
                                onClick={() => addToPlaylist(selectedPl.id, currentTrack)}
                                className="h-8 px-2.5 rounded-full ios-glass-tile inline-flex items-center gap-1 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
                                title="Añadir la canción actual a esta lista"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Añadir actual</span>
                              </button>
                            )}
                            {selectedPl.tracks.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handlePlayLocalPlaylist(selectedPl.tracks, 0)}
                                className="h-8 px-3 rounded-full ios-pill-active inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Reproducir</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="px-1">
                          <h4 className="font-aesthetic text-[15px] font-bold text-white truncate">
                            {selectedPl.name}
                          </h4>
                          <p className="text-[11px] font-mono text-white/50">
                            {selectedPl.tracks.length} pistas · {formatTotalDuration(selectedPl.tracks)}
                          </p>
                        </div>
                      </div>

                      {selectedPl.tracks.length === 0 ? (
                        <EmptyState
                          icon={ListMusic}
                          title="Lista vacía"
                          description="Usa «Añadir actual» o el menú ••• en cualquier canción de la cola para agregarla aquí."
                        />
                      ) : (
                        selectedPl.tracks
                          .filter(
                            (t) =>
                              !filterQuery ||
                              t.title.toLowerCase().includes(filterQuery) ||
                              t.artist.toLowerCase().includes(filterQuery)
                          )
                          .map((track, idx) => {
                            const isTrackActive = currentTrack?.id === track.id;
                            return (
                              <TrackItem
                                key={`pl_${selectedPl.id}_${track.id}_${idx}`}
                                track={track}
                                isActive={isTrackActive}
                                isPlaying={isPlaying && isTrackActive}
                                isFavorite={isFavTrack(track.id)}
                                isLoading={resolvingTrackId === track.id}
                                onPlay={() => handlePlayLocalPlaylist(selectedPl.tracks, idx)}
                                onToggleFavorite={toggleFavorite}
                                onPlayNext={playNext}
                                onRemove={() => removeFromPlaylist(selectedPl.id, track.id)}
                              />
                            );
                          })
                      )}
                    </div>
                  );
                }

                return (
                  <div className="space-y-2.5">
                    {/* Barra de gestión de listas locales */}
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setIsCreatingPlaylist((v) => !v)}
                        className="h-8 px-3 rounded-full ios-pill-active inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Nueva lista</span>
                      </button>

                      <div className="flex items-center gap-1">
                        <input
                          ref={playlistFileInputRef}
                          type="file"
                          accept=".json,application/json"
                          onChange={handleImportPlaylists}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => playlistFileInputRef.current?.click()}
                          className="h-8 px-2.5 rounded-full ios-glass-tile inline-flex items-center gap-1 text-[11px] font-semibold text-white/80 hover:text-white cursor-pointer"
                          title="Importar listas desde archivo JSON"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Importar</span>
                        </button>
                        {playlists.length > 0 && (
                          <button
                            type="button"
                            onClick={handleExportPlaylists}
                            className="h-8 px-2.5 rounded-full ios-glass-tile inline-flex items-center gap-1 text-[11px] font-semibold text-white/80 hover:text-white cursor-pointer"
                            title="Exportar listas a JSON"
                          >
                            <Download className="w-3 h-3" />
                            <span>Exportar</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {isCreatingPlaylist && (
                      <form
                        onSubmit={handleCreatePlaylist}
                        className="liquify-card rounded-[18px] p-2.5 flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={newPlaylistName}
                          onChange={(e) => setNewPlaylistName(e.target.value)}
                          placeholder="Nombre de la lista local..."
                          autoFocus
                          className="flex-1 h-8 px-3 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                        />
                        <button
                          type="submit"
                          disabled={!newPlaylistName.trim()}
                          className="h-8 px-3 rounded-full ios-pill-active text-[11px] font-bold disabled:opacity-40 cursor-pointer shrink-0"
                        >
                          Crear
                        </button>
                      </form>
                    )}

                    {playlists.length === 0 ? (
                      <EmptyState
                        icon={ListMusic}
                        title="Sin listas locales"
                        description="Crea tu primera lista o guarda la cola actual con el icono de marcador."
                      />
                    ) : (
                      [...playlists]
                        .filter(
                          (pl) =>
                            !filterQuery || pl.name.toLowerCase().includes(filterQuery)
                        )
                        .sort((a, b) => {
                          const aPin = pinnedPlaylistIds.indexOf(a.id);
                          const bPin = pinnedPlaylistIds.indexOf(b.id);
                          if (aPin !== -1 && bPin !== -1) return aPin - bPin;
                          if (aPin !== -1) return -1;
                          if (bPin !== -1) return 1;
                          return 0;
                        })
                        .map((pl) => {
                          const cover = pl.tracks.find((t) => t.coverUrl)?.coverUrl;
                          const isPinned = pinnedPlaylistIds.includes(pl.id);
                          return (
                            <div
                              key={pl.id}
                              onClick={() => setSelectedPlaylistId(pl.id)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setSelectedPlaylistId(pl.id);
                                }
                              }}
                              className="liquify-card rounded-[20px] p-2.5 flex items-center gap-3 hover:bg-white/[0.07] transition-colors cursor-pointer group"
                            >
                              <div className="w-12 h-12 rounded-xl overflow-hidden bg-white/[0.07] border border-white/[0.12] flex items-center justify-center shrink-0">
                                {cover ? (
                                  <img
                                    src={cover}
                                    alt={pl.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <ListMusic className="w-5 h-5 text-white/55" />
                                )}
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="font-aesthetic text-[13.5px] font-semibold text-white truncate flex items-center gap-1.5">
                                  <span className="truncate">{pl.name}</span>
                                  {isPinned && (
                                    <Pin className="w-3 h-3 text-sky-300 shrink-0" aria-label="Fijada" />
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-white/50">
                                  {pl.tracks.length} pistas · {formatTotalDuration(pl.tracks)}
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => pinnedPlaylistService.togglePin(pl.id)}
                                  title={isPinned ? 'Desfijar lista' : 'Fijar lista arriba'}
                                  aria-label={isPinned ? 'Desfijar lista' : 'Fijar lista arriba'}
                                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                    isPinned
                                      ? 'bg-sky-400/20 text-sky-300 border border-sky-400/35'
                                      : 'text-white/45 hover:text-white hover:bg-white/10'
                                  }`}
                                >
                                  <Pin className="w-3.5 h-3.5" />
                                </button>
                                {pl.tracks.length > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleDownloadPlaylistOffline(pl.id, pl.tracks)}
                                      disabled={Boolean(offlineBatch && !offlineBatch.note)}
                                      title={
                                        offlineBatch?.playlistId === pl.id && offlineBatch.note
                                          ? offlineBatch.note
                                          : `Guardar "${pl.name}" en caché offline (deduplicado)`
                                      }
                                      aria-label={`Guardar lista ${pl.name} offline`}
                                      className={`h-8 px-2 rounded-full ios-glass-tile flex items-center justify-center gap-1 text-[10px] font-mono cursor-pointer transition-colors ${
                                        offlineBatch?.playlistId === pl.id
                                          ? 'text-emerald-200 border border-emerald-300/30 bg-emerald-400/15'
                                          : 'text-white/75 hover:text-white'
                                      }`}
                                    >
                                      <Download className="w-3.5 h-3.5 shrink-0" />
                                      {offlineBatch?.playlistId === pl.id && (
                                        <span>
                                          {offlineBatch.note
                                            ? 'OK'
                                            : `${offlineBatch.done}/${offlineBatch.total}`}
                                        </span>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handlePlayLocalPlaylist(pl.tracks, 0)}
                                      title={`Reproducir ${pl.name}`}
                                      aria-label={`Reproducir ${pl.name}`}
                                      className="w-8 h-8 rounded-full ios-glass-tile flex items-center justify-center text-white/85 hover:text-white cursor-pointer"
                                    >
                                      <Play className="w-3.5 h-3.5 fill-current translate-x-0.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => deletePlaylist(pl.id)}
                                  title={`Eliminar lista ${pl.name}`}
                                  aria-label={`Eliminar lista ${pl.name}`}
                                  className="w-8 h-8 rounded-full hover:bg-rose-500/20 flex items-center justify-center text-white/50 hover:text-rose-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                    )}
                  </div>
                );
              })()}
            </motion.div>

            {/* Studio Telemetry Footer + Radio Infinita toggle (solo YouTube) */}
            <div className="px-4 py-3 border-t border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-2 font-mono tabular-nums text-[11px] text-white/55">
              <div className="flex items-center gap-2 min-w-0">
                <span>{showSpotifyQueue ? 'SPOTIFY' : 'YOUTUBE'}</span>
                <span className="text-white/20">·</span>
                <span>{currentTabTracks.length} PISTAS</span>
                <span className="text-white/20">·</span>
                <span>{formatTotalDuration(currentTabTracks)}</span>
              </div>
              {!showSpotifyQueue && (
                <button
                  type="button"
                  onClick={() => void handleToggleRadioMix()}
                  aria-pressed={autoplayEnabled}
                  title="Mix de YouTube: agrega recomendaciones basadas en la canción actual y encadena reproducción infinita"
                  className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold tracking-normal transition-colors cursor-pointer shrink-0 ${
                    autoplayEnabled
                      ? 'ios-pill-active'
                      : 'ios-glass-tile text-white/65 hover:text-white'
                  }`}
                >
                  {isLoadingRadioMix
                    ? 'Generando Mix…'
                    : autoplayEnabled
                      ? 'Mix YT ON'
                      : 'Mix YT OFF'}
                </button>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
};

export default PlaylistSidebar;
