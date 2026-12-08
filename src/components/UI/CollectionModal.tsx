import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Clock,
  Download,
  FolderHeart,
  FolderPlus,
  HardDrive,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAestheticStore } from '../../stores/aestheticStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { RADIO_STATIONS } from '../../config/radioStations';
import { PresetService } from '../../services/presetService';
import { playbackHistoryService, type PlaybackHistoryEntry } from '../../services/playbackHistoryService';
import { offlineAudioCache, type OfflineTrackMeta } from '../../services/offlineAudioCache';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { TrackItem } from './TrackItem';
import { EmptyState } from '../Common/EmptyState';
import { VirtualTrackList } from '../Common/VirtualTrackList';
import { streamingPrefsService } from '../../services/streamingPrefsService';
import type { Track } from '../../types/audio';

type CollectionTab = 'history' | 'favorites' | 'playlists' | 'radio';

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

export const CollectionModal: React.FC = () => {
  const isCollectionOpen = useAestheticStore((s) => s.isCollectionOpen);
  if (!isCollectionOpen) return null;
  return <CollectionModalContent />;
};

const CollectionModalContent: React.FC = () => {
  const isCollectionOpen = true;
  const setCollectionOpen = useAestheticStore((s) => s.setCollectionOpen);

  const {
    currentTrack,
    isPlaying,
    favorites,
    playlists,
    toggleFavorite,
    createPlaylist,
    addToPlaylist,
    removeFromPlaylist,
    addToQueue,
    playNext,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      favorites: s.favorites,
      playlists: s.playlists,
      toggleFavorite: s.toggleFavorite,
      createPlaylist: s.createPlaylist,
      addToPlaylist: s.addToPlaylist,
      removeFromPlaylist: s.removeFromPlaylist,
      addToQueue: s.addToQueue,
      playNext: s.playNext,
    }))
  );

  const { loadFile, loadYouTubeTrack, playRadioStation, playTrack } = useAudioPlayerActions();
  const { isSpotifyConnected, playUri } = useSpotifyPlayer();

  const [activeTab, setActiveTab] = useState<CollectionTab>('history');
  const [query, setQuery] = useState('');
  const [historyEntries, setHistoryEntries] = useState<PlaybackHistoryEntry[]>(() => playbackHistoryService.getAll());
  const [offlineTracks, setOfflineTracks] = useState<OfflineTrackMeta[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playlistSort, setPlaylistSort] = useState<'recent' | 'alpha' | 'tracks'>('recent');
  const [playlistView, setPlaylistView] = useState<'grid' | 'list'>('grid');
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [batchOfflineState, setBatchOfflineState] = useState<{
    running: boolean;
    done: number;
    total: number;
    note: string | null;
  }>({ running: false, done: 0, total: 0, note: null });
  const importInputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubHist = playbackHistoryService.subscribe(() => {
      setHistoryEntries([...playbackHistoryService.getAll()]);
    });
    let alive = true;
    const refreshOffline = () => {
      void offlineAudioCache.listTracks().then((list) => {
        if (alive) setOfflineTracks(list);
      });
    };
    refreshOffline();
    const unsubOff = offlineAudioCache.subscribe(refreshOffline);
    return () => {
      alive = false;
      unsubHist();
      unsubOff();
    };
  }, []);

  useEffect(() => {
    if (!isCollectionOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCollectionOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCollectionOpen, setCollectionOpen]);

  const q = query.trim().toLowerCase();

  const filteredHistory = useMemo(
    () =>
      activeTab !== 'history'
        ? []
        : !q
          ? historyEntries
          : historyEntries.filter(
              (e) => e.track.title.toLowerCase().includes(q) || e.track.artist.toLowerCase().includes(q)
            ),
    [activeTab, historyEntries, q]
  );

  const filteredFavorites = useMemo(
    () =>
      activeTab !== 'favorites'
        ? []
        : !q
          ? favorites
          : favorites.filter((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)),
    [activeTab, favorites, q]
  );

  const filteredRadio = useMemo(
    () =>
      activeTab !== 'radio'
        ? []
        : !q
          ? RADIO_STATIONS
          : RADIO_STATIONS.filter(
              (s) =>
                s.name.toLowerCase().includes(q) ||
                s.genre.toLowerCase().includes(q) ||
                s.description.toLowerCase().includes(q)
            ),
    [activeTab, q]
  );

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || null,
    [playlists, selectedPlaylistId]
  );

  const sortedPlaylists = useMemo(() => {
    const filtered = !q
      ? playlists
      : playlists.filter(
          (pl) =>
            pl.name.toLowerCase().includes(q) ||
            pl.tracks.some((t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q))
        );
    const copy = [...filtered];
    if (playlistSort === 'alpha') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    } else if (playlistSort === 'tracks') {
      copy.sort((a, b) => b.tracks.length - a.tracks.length);
    }
    return copy;
  }, [playlists, playlistSort, q]);

  const handlePlayOfflineTrack = async (id: string) => {
    const cached = await offlineAudioCache.getTrackFile(id);
    if (cached?.file) {
      loadFile(cached.file);
    }
  };

  const handleSmartPlayTrack = (t: Track) => {
    if (t.spotifyUri && isSpotifyConnected) {
      void playUri(t.spotifyUri);
    } else if (t.youtubeId) {
      void loadYouTubeTrack(t.youtubeId, {
        title: t.title,
        artist: t.artist,
        thumbnail: t.coverUrl,
      });
    } else if (t.sourceType === 'local') {
      void handlePlayOfflineTrack(t.id);
    } else {
      playTrack(t);
    }
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPlaylistName.trim();
    if (!clean) return;
    createPlaylist(clean);
    setNewPlaylistName('');
    setIsCreatingPlaylist(false);
  };

  const handleExportPlaylists = () => {
    if (playlists.length === 0) return;
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(playlists, null, 2));
    const a = document.createElement('a');
    a.setAttribute('href', dataStr);
    a.setAttribute('download', `Aura3D_Listas_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleImportPlaylists = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '[]'));
        if (Array.isArray(parsed)) {
          parsed.forEach((pl: { name?: string; tracks?: Track[] }) => {
            if (pl?.name && Array.isArray(pl.tracks)) {
              createPlaylist(pl.name);
              setTimeout(() => {
                const created = usePlayerStore.getState().playlists.find((p) => p.name === pl.name);
                if (created) {
                  pl.tracks?.forEach((t) => addToPlaylist(created.id, t));
                }
              }, 50);
            }
          });
        }
      } catch {
        /* ignorar archivo inválido */
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleBatchCachePlaylist = async (tracks: Track[]) => {
    if (batchOfflineState.running || tracks.length === 0) return;
    const guard = streamingPrefsService.canDownloadNow();
    if (!guard.allowed) {
      setBatchOfflineState({
        running: false,
        done: 0,
        total: tracks.length,
        note: guard.reason || 'Descarga bloqueada por política de red.',
      });
      return;
    }
    const cacheable = tracks.filter((t) => Boolean(t.file || t.youtubeId));
    if (cacheable.length === 0) {
      setBatchOfflineState({
        running: false,
        done: 0,
        total: 0,
        note: 'Esta lista no contiene pistas locales ni de YouTube descargables.',
      });
      return;
    }
    setBatchOfflineState({ running: true, done: 0, total: cacheable.length, note: null });
    const summary = await offlineAudioCache.cacheTracksBatch(cacheable, {
      onProgress: (done, total) => {
        setBatchOfflineState((prev) => ({ ...prev, done, total }));
      },
    });
    const note = summary.blockedReason
      ? summary.blockedReason
      : `Guardadas ${summary.saved}, omitidas ${summary.skipped}${summary.failed > 0 ? `, fallidas ${summary.failed}` : ''}.`;
    setBatchOfflineState({
      running: false,
      done: summary.saved + summary.skipped,
      total: cacheable.length,
      note,
    });
  };

  const isFav = (id: string) => favorites.some((f) => f.id === id);

  if (!isCollectionOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 pointer-events-auto select-none font-display animate-aura-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCollectionOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Mi Colección"
    >
      <div className="w-full max-w-[740px] ios-glass-chrome liquify-refract rounded-t-[28px] sm:rounded-[28px] relative flex flex-col max-h-[88dvh] sm:max-h-[86vh] overflow-hidden animate-aura-modal shadow-[0_32px_84px_-12px_rgba(0,0,0,0.88)] border border-white/[0.16]">
        {/* Header limpio */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.08] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-white shrink-0">
                <FolderHeart className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="font-aesthetic text-white text-[17px] leading-tight truncate">Mi Colección</h2>
                <p className="font-editorial-serif italic text-[13.5px] text-white/60 truncate">
                  Recientes, Favoritos, Listas Offline y Radio 24/7
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCollectionOpen(false)}
              className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.12] text-white/75 hover:text-white hover:bg-white/[0.14] flex items-center justify-center cursor-pointer"
              aria-label="Cerrar Mi Colección"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <IOSSegmentedControl
            options={[
              { id: 'history', label: `Recientes (${historyEntries.length})` },
              { id: 'favorites', label: `Favoritos (${favorites.length})` },
              { id: 'playlists', label: `Listas (${playlists.length})` },
              { id: 'radio', label: 'Radio 24/7' },
            ]}
            value={activeTab}
            onChange={(tab) => {
              setActiveTab(tab);
              setSelectedPlaylistId(null);
            }}
            layoutId="collection-modal-tabs"
            ariaLabel="Secciones de Mi Colección"
            className="w-full"
          />

          {/* Buscador rápido */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/45 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                activeTab === 'radio'
                  ? 'Buscar emisora 24/7...'
                  : activeTab === 'playlists'
                    ? 'Buscar en tus listas...'
                    : 'Filtrar por canción o artista...'
              }
              className="w-full h-9 pl-9 pr-8 rounded-full bg-white/[0.05] border border-white/[0.10] text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Contenido */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5 liquid-glass-scrollbar"
        >
          {/* TAB 1: RECIENTES (50) */}
          {activeTab === 'history' && (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-white/50">
                  Escuchado recientemente ({filteredHistory.length}/50)
                </span>
                {historyEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => playbackHistoryService.clear()}
                    className="text-[11px] text-white/55 hover:text-rose-300 transition-colors cursor-pointer"
                  >
                    Limpiar historial
                  </button>
                )}
              </div>

              {filteredHistory.length === 0 ? (
                <EmptyState
                  icon={Clock}
                  title="Sin historial todavía"
                  description="Tus últimas 50 canciones de YouTube, Spotify y locales aparecerán aquí automáticamente."
                />
              ) : (
                filteredHistory.map((entry) => {
                  const t = entry.track;
                  const active = currentTrack?.id === t.id;
                  return (
                    <div key={`col_hist_${t.id}_${entry.playedAt}`} className="relative">
                      <TrackItem
                        track={t}
                        isActive={active}
                        isPlaying={isPlaying && active}
                        isFavorite={isFav(t.id)}
                        onPlay={() => handleSmartPlayTrack(t)}
                        onToggleFavorite={toggleFavorite}
                        onPlayNext={playNext}
                      />
                      <span className="absolute top-2 right-11 text-[9.5px] font-mono text-white/40 pointer-events-none">
                        {formatRelativeTime(entry.playedAt)}
                      </span>
                    </div>
                  );
                })
              )}
            </>
          )}

          {/* TAB 2: FAVORITOS */}
          {activeTab === 'favorites' && (
            <>
              {filteredFavorites.length === 0 ? (
                <EmptyState
                  icon={Heart}
                  title="Sin favoritos guardados"
                  description="Pulsa el corazón en cualquier canción para guardarla aquí."
                />
              ) : (
                <VirtualTrackList
                  items={filteredFavorites}
                  scrollContainerRef={scrollContainerRef}
                  getKey={(track) => `col_fav_${track.id}`}
                  renderItem={(track) => {
                    const active = currentTrack?.id === track.id;
                    return (
                      <TrackItem
                        track={track}
                        isActive={active}
                        isPlaying={isPlaying && active}
                        isFavorite={true}
                        onPlay={() => handleSmartPlayTrack(track)}
                        onToggleFavorite={toggleFavorite}
                        onPlayNext={playNext}
                      />
                    );
                  }}
                />
              )}
            </>
          )}

          {/* TAB 3: MIS LISTAS Y CACHÉ OFFLINE */}
          {activeTab === 'playlists' && (
            <div className="space-y-3">
              {!selectedPlaylistId ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-white/50">
                      Listas Locales ({playlists.length})
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {playlists.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPlaylistSort((prev) =>
                              prev === 'recent' ? 'alpha' : prev === 'alpha' ? 'tracks' : 'recent'
                            )
                          }
                          className="h-7 px-2.5 rounded-full ios-glass-tile border border-white/[0.1] text-[10px] font-mono uppercase text-white/75 hover:text-white cursor-pointer"
                          title="Cambiar orden de listas"
                        >
                          {playlistSort === 'recent' ? 'Recientes' : playlistSort === 'alpha' ? 'A–Z' : '+ Pistas'}
                        </button>
                      )}
                      {playlists.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setPlaylistView((v) => (v === 'grid' ? 'list' : 'grid'))}
                          className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                          title={playlistView === 'grid' ? 'Cambiar a vista lista' : 'Cambiar a cuadrícula'}
                          aria-label={playlistView === 'grid' ? 'Vista lista' : 'Vista cuadrícula'}
                        >
                          {playlistView === 'grid' ? (
                            <List className="w-3.5 h-3.5" />
                          ) : (
                            <LayoutGrid className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      {playlists.length > 0 && (
                        <button
                          type="button"
                          onClick={handleExportPlaylists}
                          className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                          title="Exportar listas a JSON"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => importInputRef.current?.click()}
                        className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                        title="Importar listas desde JSON"
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                      <input
                        ref={importInputRef}
                        type="file"
                        accept=".json"
                        className="hidden"
                        onChange={handleImportPlaylists}
                      />
                      <button
                        type="button"
                        onClick={() => setIsCreatingPlaylist(true)}
                        className="h-8 px-3 rounded-full ios-pill-active text-[#05080f] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ml-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Nueva
                      </button>
                    </div>
                  </div>

                  {isCreatingPlaylist && (
                    <form onSubmit={handleCreatePlaylist} className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Nombre de la lista..."
                        value={newPlaylistName}
                        onChange={(e) => setNewPlaylistName(e.target.value)}
                        className="flex-1 h-9 px-3.5 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs text-white focus:outline-none"
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-full ios-pill-active text-[#05080f] text-xs font-bold cursor-pointer"
                      >
                        Crear
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsCreatingPlaylist(false)}
                        className="h-9 px-3 text-xs text-white/55 hover:text-white cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </form>
                  )}

                  {playlists.length === 0 ? (
                    <EmptyState
                      icon={FolderPlus}
                      title="Crea tu primera lista"
                      description="Guarda mezclas de YouTube, Spotify y archivos locales en un solo lugar."
                    />
                  ) : (
                    <div
                      className={
                        playlistView === 'grid'
                          ? 'grid grid-cols-1 sm:grid-cols-2 gap-2'
                          : 'flex flex-col gap-1.5'
                      }
                    >
                      {sortedPlaylists.map((pl) => {
                        const covers = Array.from(
                          new Set(pl.tracks.map((t) => t.coverUrl).filter((u): u is string => Boolean(u)))
                        ).slice(0, 4);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => setSelectedPlaylistId(pl.id)}
                            className="track-item-glass p-3 flex items-center justify-between text-left cursor-pointer group gap-2"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-11 h-11 rounded-xl overflow-hidden bg-white/[0.08] border border-white/[0.1] flex items-center justify-center text-white/70 shrink-0">
                                {covers.length >= 4 ? (
                                  <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                                    {covers.map((src, i) => (
                                      <img
                                        key={`${pl.id}_cov_${i}`}
                                        src={src}
                                        alt=""
                                        loading="lazy"
                                        className="w-full h-full object-cover"
                                      />
                                    ))}
                                  </div>
                                ) : covers.length >= 1 ? (
                                  <img
                                    src={covers[0]}
                                    alt=""
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <ListMusic className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                                <p className="text-[11px] font-mono tabular-nums text-white/50">
                                  {pl.tracks.length} {pl.tracks.length === 1 ? 'pista' : 'pistas'}
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-mono text-white/45 group-hover:text-white shrink-0">
                              Abrir →
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Caché Offline IndexedDB */}
                  {offlineTracks.length > 0 && (
                    <div className="pt-3 mt-2 border-t border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-emerald-300" />
                          Caché Offline ({offlineTracks.length})
                        </span>
                        <span className="text-[10px] text-white/40 font-mono">Disponible sin internet</span>
                      </div>
                      <div className="space-y-1.5">
                        {offlineTracks.map((item) => (
                          <div
                            key={item.id}
                            className="track-item-glass p-2.5 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => void handlePlayOfflineTrack(item.id)}
                              className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                            >
                              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-300 shrink-0">
                                <Play className="w-3.5 h-3.5 fill-current" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">{item.title}</p>
                                <p className="text-[10px] font-mono text-white/50">
                                  {(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB · Offline
                                </p>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => void offlineAudioCache.removeTrack(item.id)}
                              className="p-1.5 rounded-full text-white/45 hover:text-rose-300 hover:bg-white/[0.08] cursor-pointer"
                              title="Eliminar de caché offline"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlaylistId(null);
                        setBatchOfflineState({ running: false, done: 0, total: 0, note: null });
                      }}
                      className="text-xs text-white/75 hover:text-white flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" /> Volver a listas
                    </button>
                    <span className="text-sm font-aesthetic text-white truncate min-w-0">
                      {activePlaylist?.name}
                    </span>
                    {activePlaylist && activePlaylist.tracks.length > 0 && (
                      <button
                        type="button"
                        disabled={batchOfflineState.running}
                        onClick={() => void handleBatchCachePlaylist(activePlaylist.tracks)}
                        className="h-7 px-2.5 rounded-full ios-glass-tile border border-white/[0.12] text-[10.5px] font-medium text-white/85 hover:text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                        title="Guardar todas las pistas compatibles para escuchar sin conexión"
                      >
                        <HardDrive className="w-3 h-3" />
                        <span className="font-mono tabular-nums">
                          {batchOfflineState.running
                            ? `${batchOfflineState.done}/${batchOfflineState.total}`
                            : 'Offline'}
                        </span>
                      </button>
                    )}
                  </div>

                  {batchOfflineState.note && (
                    <p className="font-editorial-serif italic text-[12.5px] text-white/70 px-3 py-1.5 rounded-[14px] bg-white/[0.04] border border-white/[0.08]">
                      {batchOfflineState.note}
                    </p>
                  )}

                  {currentTrack && activePlaylist && (
                    <button
                      type="button"
                      onClick={() => addToPlaylist(activePlaylist.id, currentTrack)}
                      className="w-full h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Añadir canción actual ({currentTrack.title})
                    </button>
                  )}

                  {activePlaylist && activePlaylist.tracks.length > 0 ? (
                    <VirtualTrackList
                      items={activePlaylist.tracks}
                      scrollContainerRef={scrollContainerRef}
                      getKey={(t, idx) => `pl_item_${t.id}_${idx}`}
                      renderItem={(t) => {
                        const active = currentTrack?.id === t.id;
                        return (
                          <TrackItem
                            track={t}
                            isActive={active}
                            isPlaying={isPlaying && active}
                            isFavorite={isFav(t.id)}
                            onPlay={() => {
                              activePlaylist.tracks.forEach((tr) => addToQueue(tr));
                              handleSmartPlayTrack(t);
                            }}
                            onToggleFavorite={toggleFavorite}
                            onPlayNext={playNext}
                            onRemove={() => removeFromPlaylist(activePlaylist.id, t.id)}
                          />
                        );
                      }}
                    />
                  ) : (
                    <p className="text-center py-8 text-xs text-white/45">Esta lista está vacía.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: RADIO 24/7 */}
          {activeTab === 'radio' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredRadio.map((station) => {
                const isLive = currentTrack?.id === station.id && isPlaying;
                return (
                  <div
                    key={station.id}
                    className={`track-item-glass p-4 flex flex-col justify-between gap-3 ${isLive ? 'is-active' : ''}`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-10 h-10 rounded-xl flex items-center justify-center border border-white/15 shrink-0"
                            style={{ backgroundColor: `${station.accentColor}22`, color: station.accentColor }}
                          >
                            <Radio className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold text-white truncate">{station.name}</h4>
                            <span className="text-[11px] font-mono text-white/55">{station.genre}</span>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.08] text-white/70 shrink-0">
                          {station.bitrate}
                        </span>
                      </div>
                      <p className="text-xs text-white/60 leading-snug">{station.description}</p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => {
                          const p = PresetService.getAllPresets().find((item) => item.id === station.suggestedPresetId);
                          if (p) PresetService.applyPreset(p);
                        }}
                        className="text-[11px] text-white/65 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" /> Preset
                      </button>

                      <button
                        type="button"
                        onClick={() => playRadioStation(station)}
                        className={`h-8 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          isLive
                            ? 'bg-emerald-400/25 text-emerald-200 border border-emerald-300/40'
                            : 'ios-pill-active text-[#05080f] font-bold'
                        }`}
                      >
                        {isLive ? <Volume2 className="w-3.5 h-3.5 animate-pulse" /> : <Play className="w-3 h-3 fill-current" />}
                        <span>{isLive ? 'Al Aire' : 'Sintonizar'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CollectionModal;
