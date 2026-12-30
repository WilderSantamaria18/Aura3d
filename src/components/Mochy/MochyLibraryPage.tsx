import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Disc3,
  FolderOpen,
  Heart,
  ListMusic,
  Music,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import {
  youtubeAuthService,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

type LibraryFilter = 'all' | 'playlists' | 'liked' | 'history' | 'local';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyLibraryPage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/library.rs` + `local.rs`:
 *  - Cápsulas de filtro arriba (`Todo · Playlists · Me gusta · Historial · Local`) con `PILL_ACTIVE #2e2e32`
 *  - Mosaico bento compacto exacto: `TILE_W: 152px`, `TILE_PAD: 6px`, `ART_SIZE: 140px`, `ART_RADIUS: 10px`, `TILE_GAP: 12px`
 *  - Tarjeta fija Me gusta + Playlists Spotify/Locales + Álbumes Spotify + Tarjeta `+ Nueva playlist`
 */
export const MochyLibraryPage: React.FC<{ initialFilter?: LibraryFilter }> = React.memo(
  ({ initialFilter = 'all' }) => {
    const openCollection = useMochyStore((s) => s.openCollection);
    const setPlaylistFormOpen = useMochyStore((s) => s.setPlaylistFormOpen);
    const {
      favorites,
      playlists,
      queue,
      isSpotifyConnected,
      activeMusicPlatform,
      deletePlaylist,
    } = usePlayerStore(
      useShallow((s) => ({
        favorites: s.favorites,
        playlists: s.playlists,
        queue: s.queue,
        isSpotifyConnected: s.isSpotifyConnected,
        activeMusicPlatform: s.activeMusicPlatform,
        deletePlaylist: s.deletePlaylist,
      }))
    );

    const { loadFile, loadYouTubeTrack, playTrack } = useAudioPlayerActions();
    const {
      spotifyPlaylists,
      spotifyAlbums,
      spotifyLikedTracks,
      refreshSpotifyLikedTracks,
      playUri,
      playSpotifyAlbum,
    } = useSpotifyPlayer({ subscribeCatalog: true });
    const isSpotifyPlatform = activeMusicPlatform === 'spotify';
    const isSpotifyMode = isSpotifyPlatform && isSpotifyConnected;

    const [filter, setFilter] = useState<LibraryFilter>(initialFilter);
    const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>(() =>
      youtubeAuthService.getCachedPlaylists()
    );
    const [ytLikedTracks, setYtLikedTracks] = useState<Track[]>([]);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
      if (isSpotifyPlatform) {
        if (isSpotifyConnected) {
          void refreshSpotifyLikedTracks(false);
        }
        return;
      }
      void youtubeAuthService.hydrateCachedPlaylists();
      const unsub = youtubeAuthService.subscribePlaylists((list) => setYtPlaylists(list));
      let alive = true;
      void youtubeAuthService
        .getStatus()
        .then((st) => {
          if (st.connected) {
            void youtubeAuthService
              .getPlaylistTracks('LM')
              .then((list) => {
                if (alive && Array.isArray(list)) setYtLikedTracks(list);
              })
              .catch(() => undefined);
            const cached = youtubeAuthService.getCachedPlaylists();
            const needsForce = !cached || cached.length <= 1;
            return youtubeAuthService.getPlaylists(needsForce);
          }
          return youtubeAuthService.getCachedPlaylists();
        })
        .then((list) => {
          if (alive && list) setYtPlaylists(list);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
        unsub();
      };
    }, [isSpotifyPlatform, isSpotifyConnected, refreshSpotifyLikedTracks]);

    const likedTracks = useMemo(() => {
      const localLiked = favorites.filter((t) =>
        isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
      );
      const remoteLiked = isSpotifyMode ? spotifyLikedTracks : ytLikedTracks;
      const seen = new Set<string>();
      const merged: Track[] = [];
      for (const tr of [...localLiked, ...remoteLiked]) {
        const key = tr.spotifyUri || tr.youtubeId || tr.id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(tr);
      }
      return merged;
    }, [favorites, isSpotifyMode, spotifyLikedTracks, ytLikedTracks]);

    const historyTracks = useMemo(
      () =>
        playbackHistoryService
          .getAll()
          .map((e) => e.track)
          .filter((t) => (isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify')),
      [isSpotifyMode]
    );

    const localTracks = useMemo(
      () => queue.filter((t) => t.sourceType === 'local' || Boolean(t.file)),
      [queue]
    );

    const handlePlayTrack = (tr: Track) => {
      if (tr.spotifyUri && isSpotifyConnected) {
        void playUri(tr.spotifyUri, null, undefined, { track: tr });
        return;
      }
      if (tr.youtubeId) {
        void loadYouTubeTrack(tr.youtubeId, {
          title: tr.title,
          artist: tr.artist,
          thumbnail: tr.coverUrl,
        });
        return;
      }
      playTrack(tr);
    };

    const handleLocalFiles = (files: FileList | null) => {
      if (!files || files.length === 0) return;
      Array.from(files).forEach((f) => {
        void loadFile(f);
      });
    };

    return (
      <div className="w-full min-h-full px-[clamp(16px,2.2vw,32px)] py-[clamp(14px,1.8vw,24px)] space-y-[20px] select-none">
        {/* Cabecera + Cápsulas de filtro exactas de library.rs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-[8px] flex-wrap">
            <h1 className="text-[24px] font-bold tracking-[-0.035em] text-white mr-[8px]">
              {initialFilter === 'local' ? 'Archivos Locales' : 'Biblioteca'}
            </h1>
            {initialFilter !== 'local' &&
              (
                [
                  ['all', 'Todo'],
                  ['playlists', 'Playlists'],
                  ['liked', 'Me gusta'],
                  ['history', 'Historial'],
                  ['local', 'Local'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-active={filter === id ? 'true' : undefined}
                  onClick={() => setFilter(id)}
                  className="mochy-filter-capsule cursor-pointer"
                >
                  {label}
                </button>
              ))}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => {
              handleLocalFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {(filter === 'local' || initialFilter === 'local') && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-[34px] px-[14px] rounded-full bg-[#e4e4e7] hover:bg-white text-[#09090b] text-[12.5px] font-bold inline-flex items-center gap-[6px] cursor-pointer"
            >
              <Upload className="w-[14px] h-[14px]" />
              <span>Cargar archivos</span>
            </button>
          )}
        </div>

        {/* Contenido según filtro activo */}
        {filter === 'local' || initialFilter === 'local' ? (
          localTracks.length === 0 ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className="lg-surface py-[56px] rounded-[12px] border-dashed hover:border-[var(--lg-border-strong)] hover:bg-[var(--lg-surface-hover)] flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
            >
              <FolderOpen className="w-9 h-9 text-white/45 mb-3" />
              <p className="text-[14px] font-semibold text-white">Añade tus archivos FLAC, WAV o MP3</p>
              <p className="text-[12.5px] text-white/50 mt-1">
                Haz clic aquí para reproducir audio local directamente en el estudio.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-[2px]">
              {localTracks.map((tr, i) => (
                <div
                  key={`${tr.id}-${i}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handlePlayTrack(tr)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handlePlayTrack(tr);
                  }}
                  className="mochy-track-row px-[8px] flex items-center gap-[10px] cursor-pointer"
                >
                  <div className="lg-surface w-[40px] h-[40px] rounded-[6px] flex items-center justify-center shrink-0">
                    <Music className="w-4 h-4 text-white/45" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white truncate">{tr.title}</p>
                    <p className="text-[11.5px] text-white/55 truncate">{tr.artist}</p>
                  </div>
                  <span className="font-mono text-[11.5px] tabular-nums text-white/45">
                    {fmtDur(tr.duration)}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : filter === 'history' ? (
          historyTracks.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-white/45">
              <Clock className="w-8 h-8 mb-2 opacity-45" />
              <p className="text-[13.5px] font-semibold text-white/75">Sin historial reciente</p>
            </div>
          ) : (
            <div className="flex flex-col gap-[2px]">
              {historyTracks.map((tr, i) => (
                <div
                  key={`${tr.id}-${i}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handlePlayTrack(tr)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handlePlayTrack(tr);
                  }}
                  className="mochy-track-row group px-[8px] flex items-center gap-[10px] cursor-pointer"
                >
                  <div className="lg-surface w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                    {tr.coverUrl ? (
                      <img
                        src={optimizeThumbnailUrl(tr.coverUrl, 100)}
                        alt={tr.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music className="w-4 h-4 text-white/35" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white truncate">{tr.title}</p>
                    <p className="text-[11.5px] text-white/55 truncate">{tr.artist}</p>
                  </div>
                  <span className="font-mono text-[11.5px] tabular-nums text-white/45">
                    {fmtDur(tr.duration)}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : filter === 'liked' ? (
          likedTracks.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-white/45">
              <Heart className="w-8 h-8 mb-2 opacity-45" />
              <p className="text-[13.5px] font-semibold text-white/75">Sin canciones en Me gusta</p>
            </div>
          ) : (
            <div className="flex flex-col gap-[2px]">
              {likedTracks.map((tr, i) => (
                <div
                  key={`${tr.id}-${i}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handlePlayTrack(tr)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') handlePlayTrack(tr);
                  }}
                  className="mochy-track-row px-[8px] flex items-center gap-[10px] cursor-pointer"
                >
                  <div className="lg-surface w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                    {tr.coverUrl ? (
                      <img
                        src={optimizeThumbnailUrl(tr.coverUrl, 100)}
                        alt={tr.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music className="w-4 h-4 text-white/35" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white truncate">{tr.title}</p>
                    <p className="text-[11.5px] text-white/55 truncate">{tr.artist}</p>
                  </div>
                  <span className="font-mono text-[11.5px] tabular-nums text-white/45">
                    {fmtDur(tr.duration)}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : (
          /* Mosaico Bento exacto de library.rs (`TILE_W: 152px`, `TILE_PAD: 6px`, `ART_SIZE: 140px`, `gap: 12px`) */
          <div className="flex flex-wrap gap-[12px]">
            {/* Tarjeta Me gusta */}
            {filter === 'all' && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => openCollection({ kind: 'liked', id: 'liked', title: 'Me gusta' })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ')
                    openCollection({ kind: 'liked', id: 'liked', title: 'Me gusta' });
                }}
                className="mochy-surface group w-[152px] p-[6px] flex flex-col gap-[8px] active:scale-[0.97] cursor-pointer"
              >
                <div className="w-[140px] h-[140px] rounded-[10px] bg-gradient-to-br from-rose-500/80 via-fuchsia-600/60 to-[#18181b] flex items-center justify-center">
                  <Heart className="w-10 h-10 text-white fill-white" />
                </div>
                <div className="px-[2px] pb-[2px]">
                  <p className="text-[13px] font-semibold text-white truncate">Me gusta</p>
                  <p className="text-[11.5px] font-mono tabular-nums text-white/50">
                    {likedTracks.length} pistas
                  </p>
                </div>
              </div>
            )}

            {/* Playlists de YouTube Music conectadas cuando está en modo YouTube */}
            {!isSpotifyMode &&
              ytPlaylists.map((pl) => (
                <div
                  key={`yt-pl-${pl.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openCollection({
                      kind: 'youtube-playlist',
                      id: pl.id,
                      title: pl.title,
                      coverUrl: pl.coverUrl,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ')
                      openCollection({
                        kind: 'youtube-playlist',
                        id: pl.id,
                        title: pl.title,
                        coverUrl: pl.coverUrl,
                      });
                  }}
                  className="mochy-surface group w-[152px] p-[6px] flex flex-col gap-[8px] active:scale-[0.97] cursor-pointer"
                >
                  <div className="lg-surface relative w-[140px] h-[140px] rounded-[10px] overflow-hidden flex items-center justify-center">
                    {pl.coverUrl ? (
                      <img
                        src={optimizeThumbnailUrl(pl.coverUrl, 280)}
                        alt={pl.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ListMusic className="w-8 h-8 text-white/30" />
                    )}
                  </div>
                  <div className="px-[2px] pb-[2px] min-w-0">
                    <p className="text-[13px] font-semibold text-white truncate">{pl.title}</p>
                    <p className="text-[11.5px] font-mono tabular-nums text-white/50">
                      {pl.total > 0 ? `${pl.total} pistas` : 'YouTube Music'}
                    </p>
                  </div>
                </div>
              ))}

            {/* Playlists de Spotify cuando está en modo Spotify */}
            {isSpotifyMode &&
              spotifyPlaylists.map((pl) => (
                <div
                  key={`sp-pl-${pl.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openCollection({
                      kind: 'spotify-playlist',
                      id: pl.id,
                      title: pl.name,
                      coverUrl: pl.coverUrl,
                      uri: pl.uri,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ')
                      openCollection({
                        kind: 'spotify-playlist',
                        id: pl.id,
                        title: pl.name,
                        coverUrl: pl.coverUrl,
                        uri: pl.uri,
                      });
                  }}
                  className="mochy-surface group w-[152px] p-[6px] flex flex-col gap-[8px] active:scale-[0.97] cursor-pointer"
                >
                  <div className="relative w-[140px] h-[140px] rounded-[10px] overflow-hidden bg-[#18181b] flex items-center justify-center">
                    {pl.coverUrl ? (
                      <img
                        src={optimizeThumbnailUrl(pl.coverUrl, 280)}
                        alt={pl.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ListMusic className="w-8 h-8 text-white/30" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void playUri(pl.uri, pl.uri);
                      }}
                      aria-label={`Reproducir ${pl.name}`}
                      className="absolute right-[8px] bottom-[8px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 cursor-pointer"
                    >
                      <Play className="w-[13px] h-[13px] fill-current translate-x-[0.5px]" />
                    </button>
                  </div>
                  <div className="px-[2px] pb-[2px] min-w-0">
                    <p className="text-[13px] font-semibold text-white truncate">{pl.name}</p>
                    <p className="text-[11.5px] font-mono tabular-nums text-white/50">{pl.total} pistas</p>
                  </div>
                </div>
              ))}

            {/* Álbumes guardados de Spotify en filtro 'all' */}
            {isSpotifyMode &&
              filter === 'all' &&
              spotifyAlbums.map((alb) => (
                <div
                  key={`sp-alb-${alb.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openCollection({
                      kind: 'spotify-album',
                      id: alb.id,
                      title: alb.name,
                      coverUrl: alb.coverUrl,
                      uri: alb.uri,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ')
                      openCollection({
                        kind: 'spotify-album',
                        id: alb.id,
                        title: alb.name,
                        coverUrl: alb.coverUrl,
                        uri: alb.uri,
                      });
                  }}
                  className="mochy-surface group w-[152px] p-[6px] flex flex-col gap-[8px] active:scale-[0.97] cursor-pointer"
                >
                  <div className="relative w-[140px] h-[140px] rounded-[10px] overflow-hidden bg-[#18181b] flex items-center justify-center">
                    {alb.coverUrl ? (
                      <img
                        src={optimizeThumbnailUrl(alb.coverUrl, 280)}
                        alt={alb.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Disc3 className="w-8 h-8 text-white/30" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void playSpotifyAlbum(alb.uri);
                      }}
                      aria-label={`Reproducir ${alb.name}`}
                      className="absolute right-[8px] bottom-[8px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 cursor-pointer"
                    >
                      <Play className="w-[13px] h-[13px] fill-current translate-x-[0.5px]" />
                    </button>
                  </div>
                  <div className="px-[2px] pb-[2px] min-w-0">
                    <p className="text-[13px] font-semibold text-white truncate">{alb.name}</p>
                    <p className="text-[11.5px] text-white/50 truncate">{alb.artist}</p>
                  </div>
                </div>
              ))}

            {/* Playlists Locales */}
            {playlists.map((pl) => {
              const cover = pl.tracks[0]?.coverUrl || '';
              return (
                <div
                  key={pl.id}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    openCollection({
                      kind: 'local-playlist',
                      id: pl.id,
                      title: pl.name,
                      coverUrl: cover,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ')
                      openCollection({
                        kind: 'local-playlist',
                        id: pl.id,
                        title: pl.name,
                        coverUrl: cover,
                      });
                  }}
                  className="mochy-surface group w-[152px] p-[6px] flex flex-col gap-[8px] active:scale-[0.97] cursor-pointer"
                >
                  <div className="relative w-[140px] h-[140px] rounded-[10px] overflow-hidden bg-[#18181b] flex items-center justify-center">
                    {cover ? (
                      <img
                        src={optimizeThumbnailUrl(cover, 280)}
                        alt={pl.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ListMusic className="w-8 h-8 text-white/30" />
                    )}
                  </div>
                  <div className="flex items-start justify-between gap-1 px-[2px] pb-[2px] min-w-0">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-white truncate">{pl.name}</p>
                      <p className="text-[11.5px] font-mono tabular-nums text-white/50">
                        {pl.tracks.length} pistas
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deletePlaylist(pl.id);
                      }}
                      aria-label={`Eliminar ${pl.name}`}
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white/35 opacity-0 group-hover:opacity-100 hover:text-rose-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Tarjeta + Nueva playlist (`library.rs`) */}
            <button
              type="button"
              onClick={() => setPlaylistFormOpen(true)}
              className="mochy-surface w-[152px] p-[6px] flex flex-col gap-[8px] text-left active:scale-[0.97] cursor-pointer"
            >
              <div className="w-[140px] h-[140px] rounded-[10px] border border-dashed border-white/[0.14] flex items-center justify-center text-white/50 hover:text-white transition-colors">
                <Plus className="w-8 h-8" />
              </div>
              <div className="px-[2px] pb-[2px]">
                <p className="text-[13px] font-semibold text-white/90">Nueva lista</p>
                <p className="text-[11.5px] text-white/45">Crear colección</p>
              </div>
            </button>
          </div>
        )}
      </div>
    );
  }
);

MochyLibraryPage.displayName = 'MochyLibraryPage';
export default MochyLibraryPage;
