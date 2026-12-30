import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Heart,
  ListMusic,
  Loader2,
  Music,
  Pin,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { VirtualTrackList } from '../Common/VirtualTrackList';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { pinnedPlaylistService } from '../../services/pinnedAndSearchHistoryService';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import { hasFramelessWindowControls } from '../../services/desktopBridge';
import { LinerSongRow } from './LinerSongRow';
import type { Track } from '../../types/audio';

type LinerDrawerTab = 'queue' | 'favorites' | 'playlists';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * LinerRightDrawer — Port 1:1 de `tryliner/desktop/src/features/navigation/ui/RightDrawer.tsx`
 * + `RightDrawerHeader.tsx` + `SongCard.tsx`.
 *
 * Reemplaza completamente `PlaylistSidebar` cuando `uiStyle === 'liner'`.
 */
export const LinerRightDrawer: React.FC<{ surface?: 'liner' | 'liquid' }> = React.memo(({ surface = 'liner' }) => {
  const isLiquidSurface = surface === 'liquid';
  const [tab, setTab] = useState<LinerDrawerTab>('queue');
  const [filter, setFilter] = useState('');
  const [loadingSimilar, setLoadingSimilar] = useState(false);

  useEffect(() => {
    if (!isLiquidSurface) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') usePlayerStore.getState().setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLiquidSurface]);

  const pinnedIds = useSyncExternalStore(
    (cb) => pinnedPlaylistService.subscribe(cb),
    () => pinnedPlaylistService.getPinnedIds(),
    () => pinnedPlaylistService.getPinnedIds()
  );

  const {
    queue,
    favorites,
    playlists,
    currentTrack,
    isPlaying,
    isShuffled,
    repeatMode,
    isSpotifyConnected,
    activeMusicPlatform,
    toggleShuffle,
    setRepeatMode,
    clearQueue,
    removeFromQueue,
    toggleFavorite,
    setSidebarOpen,
    setQueue,
    addToQueue,
    setCurrentTrack,
  } = usePlayerStore(
    useShallow((s) => ({
      queue: s.queue,
      favorites: s.favorites,
      playlists: s.playlists,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isShuffled: s.isShuffled,
      repeatMode: s.repeatMode,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      toggleShuffle: s.toggleShuffle,
      setRepeatMode: s.setRepeatMode,
      clearQueue: s.clearQueue,
      removeFromQueue: s.removeFromQueue,
      toggleFavorite: s.toggleFavorite,
      setSidebarOpen: s.setSidebarOpen,
      setQueue: s.setQueue,
      addToQueue: s.addToQueue,
      setCurrentTrack: s.setCurrentTrack,
    }))
  );

  const { playTrack, loadYouTubeTrack } = useAudioPlayerActions();
  const {
    playUri,
    setSpotifyShuffle,
    setSpotifyRepeat,
    addToSpotifyQueue,
    spotifyContextUri,
    isSpotifyDjActive,
  } = useSpotifyActions();
  const isSpotifyQueueMode = isSpotifyConnected && activeMusicPlatform === 'spotify';
  const djManagesQueue = isSpotifyQueueMode && isSpotifyDjActive;

  const q = filter.trim().toLowerCase();

  const filteredQueue = useMemo(
    () =>
      !q
        ? queue
        : queue.filter(
            (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
          ),
    [queue, q]
  );

  const filteredFavorites = useMemo(
    () =>
      !q
        ? favorites
        : favorites.filter(
            (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
          ),
    [favorites, q]
  );

  const sortedPlaylists = useMemo(() => {
    const base = !q ? playlists : playlists.filter((p) => p.name.toLowerCase().includes(q));
    return [...base].sort((a, b) => {
      const aPin = pinnedIds.indexOf(a.id);
      const bPin = pinnedIds.indexOf(b.id);
      if (aPin !== -1 && bPin !== -1) return aPin - bPin;
      if (aPin !== -1) return -1;
      if (bPin !== -1) return 1;
      return 0;
    });
  }, [playlists, pinnedIds, q]);

  const handleStartTrackMix = async (seed: Track) => {
    if (loadingSimilar) return;
    setLoadingSimilar(true);
    try {
      const sim = await fetchSimilarTracksForSeed({
        youtubeId: seed.youtubeId,
        title: seed.title,
        artist: seed.artist,
      });
      if (sim.length > 0) {
        const nextList = isShuffled
          ? [...sim].sort(() => Math.random() - 0.5)
          : sim;
        setQueue([seed, ...nextList]);
        usePlayerStore.setState({ queueIndex: 0 });
      }
    } finally {
      setLoadingSimilar(false);
    }
  };

  const handleSelectTrack = (track: Track) => {
    if (track.spotifyUri && isSpotifyConnected) {
      const spUris = queue
        .map((item) => item.spotifyUri)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      void playUri(track.spotifyUri, spotifyContextUri ?? undefined, spUris, { track });
      return;
    }
    if (track.youtubeId) {
      void loadYouTubeTrack(track.youtubeId, {
        title: track.title,
        artist: track.artist,
        thumbnail: track.coverUrl,
      });
      return;
    }
    playTrack(track);
  };

  const renderSongRow = (track: Track, allowRemove: boolean) => {
    const isActive = Boolean(
      currentTrack &&
        (currentTrack.id === track.id ||
          (track.spotifyUri && currentTrack.spotifyUri === track.spotifyUri) ||
          (track.youtubeId && currentTrack.youtubeId === track.youtubeId))
    );
    const isFav = favorites.some((f) => f.id === track.id);
    return (
      <LinerSongRow
        key={track.spotifyUri || track.id}
        track={track}
        compact
        isActive={isActive}
        isPlaying={isPlaying}
        isFavorite={isFav}
        allowRemove={allowRemove && !isSpotifyQueueMode}
        onPlay={() => handleSelectTrack(track)}
        onToggleFavorite={() => toggleFavorite(track)}
        onStartMix={isSpotifyQueueMode ? undefined : () => void handleStartTrackMix(track)}
        onAddToQueue={() => {
          if (isSpotifyQueueMode && track.spotifyUri) {
            void addToSpotifyQueue(track.spotifyUri);
          } else {
            addToQueue(track);
          }
        }}
        onRemove={
          allowRemove
            ? () => {
                const idx = queue.findIndex((x) => x.id === track.id);
                if (idx >= 0) removeFromQueue(idx);
              }
            : undefined
        }
      />
    );
  };

  return (
    <>
      {isLiquidSurface && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-[63] bg-black/30 pointer-events-auto"
        />
      )}
      <aside
        aria-label={isLiquidSurface ? 'Cola de reproducción Liquid Glass' : 'Cola de reproducción Liner'}
        className={
          isLiquidSurface
            ? 'liner-drawer-enter ios-glass-sheet aura-liquid-surface fixed top-[68px] right-[12px] bottom-[96px] w-[min(420px,calc(100vw-24px))] z-[65] rounded-[24px] flex flex-col overflow-hidden select-none pointer-events-auto text-white'
            : 'liner-drawer-enter liner-chrome-surface fixed top-[6px] right-[6px] bottom-[78px] w-[min(440px,calc(100vw-68px))] z-[60] rounded-[14px] bg-[#0a0a0a] flex flex-col overflow-hidden select-none pointer-events-auto text-white'
        }
      >
      {/* Cabecera exacta RightDrawerHeader.tsx */}
      <div
        className={`shrink-0 flex items-center gap-[10px] px-[14px] ${
          !isLiquidSurface && hasFramelessWindowControls() ? 'pt-[44px]' : 'pt-[12px]'
        } pb-[8px]`}
      >
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[16px] font-[600] leading-tight tracking-tight text-white truncate">
            {tab === 'queue' ? 'Cola' : tab === 'favorites' ? 'Favoritos' : 'Playlists'}
          </h2>
          <span className="text-[12px] text-white/45 leading-tight">
            {tab === 'queue'
              ? djManagesQueue
                ? `${currentTrack ? '1 pista' : '0 pistas'} · DJ Fabi`
                : `${queue.length} pistas`
              : tab === 'favorites'
                ? `${favorites.length} guardadas`
                : `${playlists.length} listas`}
          </span>
        </div>

        <div className="flex h-[36px] shrink-0 items-center gap-[2px]">
          {currentTrack && !isSpotifyQueueMode && (
            <button
              type="button"
              disabled={loadingSimilar}
              onClick={() => void handleStartTrackMix(currentTrack)}
              title="Llenar cola con canciones similares (Mix)"
              aria-label="Llenar cola con canciones similares"
              className="inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 bg-transparent text-white/60 hover:bg-white/[0.07] hover:text-[var(--liner-accent-brand,#dcf4ca)] disabled:opacity-40 cursor-pointer transition-colors"
            >
              {loadingSimilar ? (
                <Loader2 className="w-[15px] h-[15px] animate-spin" />
              ) : (
                <Radio className="w-[16px] h-[16px]" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const nextShuffled = !isShuffled;
              toggleShuffle();
              if (isSpotifyQueueMode) void setSpotifyShuffle(nextShuffled);
            }}
            aria-label="Aleatorio"
            aria-pressed={isShuffled}
            className={`inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 cursor-pointer transition-colors ${
              isShuffled
                ? 'bg-white/[0.10] text-[var(--liner-accent-brand,#dcf4ca)]'
                : 'bg-transparent text-white/60 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            <Shuffle className="w-[16px] h-[16px]" />
          </button>
          <button
            type="button"
            onClick={() => {
              const nextRep = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
              setRepeatMode(nextRep);
              if (isSpotifyQueueMode) void setSpotifyRepeat(nextRep);
            }}
            aria-label="Repetir"
            aria-pressed={repeatMode !== 'off'}
            className={`inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 cursor-pointer transition-colors ${
              repeatMode !== 'off'
                ? 'bg-white/[0.10] text-[var(--liner-accent-brand,#dcf4ca)]'
                : 'bg-transparent text-white/60 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-[16px] h-[16px]" />
            ) : (
              <Repeat className="w-[16px] h-[16px]" />
            )}
          </button>
          <button
            type="button"
            disabled={queue.length === 0 || djManagesQueue}
            onClick={() => clearQueue()}
            aria-label="Limpiar cola"
            className="inline-flex h-[32px] w-[36px] items-center justify-center rounded-[7px] border-0 bg-transparent text-white/60 hover:bg-white/[0.07] hover:text-white disabled:opacity-30 cursor-pointer transition-colors"
          >
            <Trash2 className="w-[16px] h-[16px]" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Cerrar panel"
            className="inline-flex h-[32px] w-[32px] items-center justify-center rounded-[7px] border-0 bg-transparent text-white/55 hover:bg-white/[0.07] hover:text-white cursor-pointer transition-colors"
          >
            <X className="w-[16px] h-[16px]" />
          </button>
        </div>
      </div>

      {/* SegmentedControl 1:1 de Liner (34px, rounded-[12px], bg-white/[0.07]) */}
      <div className="px-[12px] pb-[8px] flex flex-col gap-[8px] shrink-0">
        <div className="grid grid-cols-3 h-[34px] rounded-[12px] bg-white/[0.07] p-[3px]">
          {(
            [
              ['queue', 'Cola'],
              ['favorites', 'Favoritos'],
              ['playlists', 'Playlists'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`h-full rounded-[8px] text-[12.5px] font-[500] transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-white/[0.12] text-white'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Filtro rápido */}
        <div className="flex items-center gap-2 h-[36px] px-3 rounded-[8px] bg-[#141414]">
          <Search className="w-3.5 h-3.5 text-white/40 shrink-0" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filtrar pistas o listas..."
            className="flex-1 bg-transparent border-0 outline-none text-[13px] text-white placeholder:text-white/35"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="text-white/45 hover:text-white cursor-pointer"
              aria-label="Limpiar filtro"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Lista scrollable estilo ListPanel */}
      <div className="flex-1 min-h-0 overflow-y-auto px-[8px] pb-[12px]">
        {tab === 'queue' &&
          (filteredQueue.length === 0 && !currentTrack ? (
            <div className="h-40 flex flex-col items-center justify-center text-white/40 text-[13px]">
              <ListMusic className="w-6 h-6 mb-2 opacity-50" />
              <span>La cola está vacía</span>
            </div>
          ) : q ? (
            <VirtualTrackList
              items={filteredQueue}
              itemHeight={58}
              renderItem={(t) => renderSongRow(t, true)}
            />
          ) : (
            (() => {
              const activeIdx = currentTrack
                ? queue.findIndex(
                    (t) =>
                      t.id === currentTrack.id ||
                      (currentTrack.spotifyUri && t.spotifyUri === currentTrack.spotifyUri) ||
                      (currentTrack.youtubeId && t.youtubeId === currentTrack.youtubeId)
                  )
                : -1;
              const upNext = djManagesQueue ? [] : activeIdx >= 0 ? queue.slice(activeIdx + 1) : queue;
              const previousTracks = djManagesQueue ? [] : activeIdx > 0 ? queue.slice(0, activeIdx) : [];
              return (
                <div className="space-y-3">
                  {currentTrack && (
                    <div className="space-y-1">
                      <div className="px-2 pt-1 text-[11px] font-[600] uppercase tracking-wider text-white/45">
                        Sonando ahora
                      </div>
                      {renderSongRow(currentTrack, false)}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="px-2 pt-1 flex items-center justify-between">
                      <span className="text-[11px] font-[600] uppercase tracking-wider text-white/45">
                        A continuación {upNext.length > 0 ? `· ${upNext.length}` : ''}
                      </span>
                      {currentTrack && !isSpotifyQueueMode && (
                        <button
                          type="button"
                          disabled={loadingSimilar}
                          onClick={() => void handleStartTrackMix(currentTrack)}
                          className="text-[11px] font-[500] text-[var(--liner-accent-brand,#dcf4ca)] hover:underline cursor-pointer bg-transparent border-0 p-0 disabled:opacity-40"
                        >
                          {loadingSimilar ? 'Generando...' : 'Renovar radio'}
                        </button>
                      )}
                    </div>
                    {upNext.length === 0 ? (
                      <div className="px-3 py-6 text-center text-[12.5px] text-white/40 rounded-[10px] bg-white/[0.03]">
                        {djManagesQueue
                          ? 'DJ Fabi está gestionando la cola en Spotify'
                          : 'Se añadirán canciones del mismo estilo automáticamente.'}
                      </div>
                    ) : (
                      <VirtualTrackList
                        items={upNext}
                        itemHeight={58}
                        renderItem={(t) => renderSongRow(t, true)}
                      />
                    )}
                  </div>

                  {previousTracks.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                      <div className="px-2 pt-1 text-[11px] font-[600] uppercase tracking-wider text-white/35">
                        Anteriores · {previousTracks.length}
                      </div>
                      <div className="space-y-0.5 opacity-75">
                        {previousTracks.map((t) => renderSongRow(t, true))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ))}

        {tab === 'favorites' &&
          (filteredFavorites.length === 0 ? (
            <div className="h-40 flex flex-col items-center justify-center text-white/40 text-[13px]">
              <Heart className="w-6 h-6 mb-2 opacity-50" />
              <span>Sin canciones favoritas</span>
            </div>
          ) : (
            <VirtualTrackList
              items={filteredFavorites}
              itemHeight={58}
              renderItem={(t) => renderSongRow(t, false)}
            />
          ))}

        {tab === 'playlists' &&
          (sortedPlaylists.length === 0 ? (
            <div className="h-40 flex flex-col items-center justify-center text-white/40 text-[13px]">
              <ListMusic className="w-6 h-6 mb-2 opacity-50" />
              <span>No hay playlists guardadas</span>
            </div>
          ) : (
            <div className="space-y-1">
              {sortedPlaylists.map((pl) => {
                const isPinned = pinnedIds.includes(pl.id);
                const cover = pl.tracks.find((t) => t.coverUrl)?.coverUrl;
                return (
                  <div
                    key={pl.id}
                    onClick={() => {
                      if (pl.tracks.length > 0) {
                        setQueue(pl.tracks);
                        setCurrentTrack(pl.tracks[0]);
                      }
                    }}
                    className="group flex items-center gap-[12px] p-[8px] rounded-[8px] hover:bg-white/[0.07] cursor-pointer transition-colors"
                  >
                    <div className="w-[44px] h-[44px] rounded-[6px] overflow-hidden bg-[#141414] shrink-0 flex items-center justify-center">
                      {cover ? (
                        <img src={cover} alt={pl.name} className="w-full h-full object-cover" />
                      ) : (
                        <ListMusic className="w-4 h-4 text-white/35" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-[500] text-white truncate flex items-center gap-1.5">
                        <span className="truncate">{pl.name}</span>
                        {isPinned && <Pin className="w-3 h-3 text-[var(--liner-accent-brand,#dcf4ca)] shrink-0" />}
                      </div>
                      <div className="text-[12px] text-white/45">{pl.tracks.length} pistas</div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => pinnedPlaylistService.togglePin(pl.id)}
                        aria-label={isPinned ? 'Desfijar playlist' : 'Fijar playlist'}
                        className={`w-[28px] h-[28px] rounded-[6px] inline-flex items-center justify-center hover:bg-white/[0.10] cursor-pointer ${
                          isPinned ? 'text-[var(--liner-accent-brand,#dcf4ca)]' : 'text-white/45 hover:text-white'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      {pl.tracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setQueue(pl.tracks);
                            setCurrentTrack(pl.tracks[0]);
                          }}
                          aria-label={`Reproducir ${pl.name}`}
                          className="w-[28px] h-[28px] rounded-full bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current translate-x-[0.5px]" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
      </aside>
    </>
  );
});

LinerRightDrawer.displayName = 'LinerRightDrawer';
export default LinerRightDrawer;
