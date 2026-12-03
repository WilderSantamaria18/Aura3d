import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  ListMusic,
  Loader2,
  Play,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAestheticStore } from '../../stores/aestheticStore';
import { usePlayerStore } from '../../stores/playerStore';
import {
  useSpotifyPlayer,
  type SpotifyArtistSummary,
  type SpotifyPlaylistSummary,
} from '../../hooks/useSpotifyPlayer';
import { useDebounce } from '../../hooks/useDebounce';
import { IOS_EASE } from '../../motion/iosSprings';
import { TrackItem } from './TrackItem';
import type { Track } from '../../types/audio';

/**
 * SpotifyHubModal — Apartado independiente para Álbumes (carrusel horizontal),
 * Playlists de Spotify y Buscador de Artistas / Playlists.
 * Vive separado de la Biblioteca principal y se abre desde el botón junto a DJ en HeaderBar.
 */
export const SpotifyHubModal: React.FC = () => {
  const isSpotifyHubOpen = useAestheticStore((s) => s.isSpotifyHubOpen);
  const setSpotifyHubOpen = useAestheticStore((s) => s.setSpotifyHubOpen);

  const { currentTrack, isPlaying, favorites, toggleFavorite } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      favorites: s.favorites,
      toggleFavorite: s.toggleFavorite,
    }))
  );

  const {
    isSpotifyConnected,
    spotifyNeedsReauth,
    spotifyAlbums,
    activeSpotifyAlbumId,
    activeSpotifyAlbumName,
    activeSpotifyAlbumUri,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbums,
    isLoadingSpotifyAlbumTracks,
    spotifyPlaylists,
    activeSpotifyPlaylistId,
    activeSpotifyPlaylistName,
    activeSpotifyPlaylistUri,
    activeSpotifyPlaylistHasMix,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylists,
    isLoadingSpotifyPlaylistTracks,
    mixMonographEnabled,
    setMixMonographEnabled,
    selectSpotifyAlbum,
    playSpotifyAlbum,
    selectSpotifyPlaylist,
    refreshSpotifyAlbums,
    refreshSpotifyPlaylists,
    searchSpotifyCatalog,
    playUri,
    connectSpotify,
  } = useSpotifyPlayer();

  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 280);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchPlaylists, setSearchPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [searchArtists, setSearchArtists] = useState<SpotifyArtistSummary[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const carouselRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isSpotifyHubOpen || !isSpotifyConnected) return;
    if (spotifyAlbums.length === 0) void refreshSpotifyAlbums();
    if (spotifyPlaylists.length === 0) void refreshSpotifyPlaylists();
  }, [
    isSpotifyHubOpen,
    isSpotifyConnected,
    spotifyAlbums.length,
    spotifyPlaylists.length,
    refreshSpotifyAlbums,
    refreshSpotifyPlaylists,
  ]);

  useEffect(() => {
    if (!isSpotifyHubOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpotifyHubOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSpotifyHubOpen, setSpotifyHubOpen]);

  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!isSpotifyHubOpen || !isSpotifyConnected || q.length < 2) {
      setSearchTracks([]);
      setSearchPlaylists([]);
      setSearchArtists([]);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    searchSpotifyCatalog(q, 8)
      .then((res) => {
        if (cancelled) return;
        setSearchTracks(res.tracks);
        setSearchPlaylists(res.playlists);
        setSearchArtists(res.artists);
      })
      .finally(() => {
        if (!cancelled) setIsSearching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, isSpotifyHubOpen, isSpotifyConnected, searchSpotifyCatalog]);

  const scrollCarousel = (dir: -1 | 1) => {
    carouselRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const isFav = (id: string) => favorites.some((f) => f.id === id);
  const isInspectingDetail = Boolean(activeSpotifyAlbumId || activeSpotifyPlaylistId);

  return (
    <AnimatePresence>
      {isSpotifyHubOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: IOS_EASE.out }}
            onClick={() => setSpotifyHubOpen(false)}
            className="fixed inset-0 bg-black/55 z-[68]"
            aria-hidden="true"
          />

          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label="Explorar Álbumes, Playlists y Artistas"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.18, ease: IOS_EASE.out }}
            className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 top-[76px] bottom-5 w-auto sm:w-[min(92vw,860px)] ios-glass-sheet rounded-[30px] z-[70] flex flex-col overflow-hidden text-white select-none pointer-events-auto"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0 bg-white/[0.02]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl ios-glass-tile flex items-center justify-center shrink-0">
                  <Disc3 className="w-5 h-5 text-[#1DB954]" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-aesthetic text-[18px] leading-tight text-white truncate">
                    Álbumes &amp; Playlists
                  </h2>
                  <p className="font-editorial-serif italic text-[13.5px] text-white/60 truncate">
                    Carrusel de álbumes, playlists y buscador de artistas
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isSpotifyConnected && (
                  <button
                    type="button"
                    onClick={() => {
                      void refreshSpotifyAlbums();
                      void refreshSpotifyPlaylists();
                    }}
                    className="h-9 px-3 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/80 hover:text-white flex items-center gap-1.5 cursor-pointer"
                    title="Actualizar álbumes y playlists"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        isLoadingSpotifyAlbums || isLoadingSpotifyPlaylists ? 'animate-spin' : ''
                      }`}
                    />
                    <span className="hidden sm:inline">Sincronizar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSpotifyHubOpen(false)}
                  className="w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                  aria-label="Cerrar catálogo"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Buscador de Playlists, Artistas y Canciones */}
            {isSpotifyConnected && (
              <div className="px-5 pt-3.5 pb-2 shrink-0">
                <div className="relative flex items-center">
                  <Search className="absolute left-4 w-4 h-4 text-white/45 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar playlists, artistas o canciones en Spotify…"
                    className="w-full pl-10 pr-10 py-2.5 rounded-full liquify-card text-[13.5px] text-white placeholder-white/45 focus:outline-none focus:ring-1 focus:ring-white/35"
                  />
                  {isSearching ? (
                    <Loader2 className="absolute right-4 w-4 h-4 text-[#1DB954] animate-spin" />
                  ) : query ? (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-3.5 text-white/50 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {/* Contenido principal scrollable */}
            <div className="flex-1 overflow-y-auto liquid-glass-scrollbar px-5 py-3 space-y-6">
              {!isSpotifyConnected ? (
                <div className="liquify-card rounded-3xl p-8 text-center space-y-4 my-6">
                  <Disc3 className="w-10 h-10 text-[#1DB954] mx-auto" />
                  <div>
                    <p className="font-aesthetic text-lg text-white">Conecta tu cuenta de Spotify</p>
                    <p className="text-xs text-white/60 mt-1 max-w-md mx-auto">
                      Explora tus álbumes en carrusel, abre tus playlists y busca cualquier artista o playlist directamente desde aquí.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void connectSpotify()}
                    className="px-5 py-2.5 rounded-full bg-[#1DB954] text-[#05080f] text-xs font-bold cursor-pointer hover:brightness-110 transition-all"
                  >
                    Conectar Spotify
                  </button>
                </div>
              ) : isInspectingDetail ? (
                /* ── Vista Detalle de Álbum o Playlist seleccionada ── */
                <div className="space-y-3">
                  <div
                    className={`rounded-2xl p-3.5 flex items-center justify-between gap-3 ${
                      activeSpotifyPlaylistId && activeSpotifyPlaylistHasMix && mixMonographEnabled
                        ? 'spotify-mix-monograph'
                        : 'liquify-card'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        void selectSpotifyAlbum(null);
                        void selectSpotifyPlaylist(null);
                      }}
                      className="text-xs font-semibold text-white/85 hover:text-white flex items-center gap-1 cursor-pointer relative z-10 shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Volver</span>
                    </button>

                    <div className="min-w-0 flex-1 text-center relative z-10">
                      <p className="font-aesthetic text-sm text-white truncate">
                        {activeSpotifyAlbumName || activeSpotifyPlaylistName}
                      </p>
                      <p className="text-[10.5px] font-mono text-white/55">
                        {activeSpotifyAlbumId
                          ? isLoadingSpotifyAlbumTracks
                            ? 'Cargando pistas...'
                            : `${spotifyAlbumTracks.length} canciones`
                          : isLoadingSpotifyPlaylistTracks
                            ? 'Cargando pistas...'
                            : `${spotifyPlaylistTracks.length} canciones`}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 relative z-10 shrink-0">
                      {activeSpotifyPlaylistId && activeSpotifyPlaylistHasMix && (
                        <button
                          type="button"
                          onClick={() => setMixMonographEnabled(!mixMonographEnabled)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold cursor-pointer ${
                            mixMonographEnabled
                              ? 'bg-white text-[#05080f]'
                              : 'bg-white/12 text-white/80 hover:text-white'
                          }`}
                        >
                          {mixMonographEnabled ? 'MIX MONO ON' : 'MIX MONO OFF'}
                        </button>
                      )}
                      {activeSpotifyAlbumUri && (
                        <button
                          type="button"
                          onClick={() => void playSpotifyAlbum(activeSpotifyAlbumUri)}
                          className="px-3.5 py-1.5 rounded-full bg-white text-[#05080f] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-white/90"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Reproducir</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(activeSpotifyAlbumId ? isLoadingSpotifyAlbumTracks : isLoadingSpotifyPlaylistTracks) ? (
                    <div className="liquify-card rounded-2xl p-8 flex items-center justify-center gap-2.5 text-xs text-white/75">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1DB954]" />
                      <span>Cargando canciones...</span>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {(activeSpotifyAlbumId ? spotifyAlbumTracks : spotifyPlaylistTracks).map((track, idx, arr) => {
                        const isActive = currentTrack?.id === track.id;
                        return (
                          <TrackItem
                            key={`hub_tr_${track.id}_${idx}`}
                            track={track}
                            isActive={isActive}
                            isPlaying={isPlaying && isActive}
                            isFavorite={isFav(track.id)}
                            onPlay={() => {
                              const orderedUris = arr
                                .slice(idx)
                                .map((t) => t.spotifyUri || t.id)
                                .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                              void playUri(
                                track.spotifyUri || track.id,
                                activeSpotifyAlbumUri || activeSpotifyPlaylistUri,
                                orderedUris
                              );
                            }}
                            onToggleFavorite={toggleFavorite}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* ── Resultados del Buscador de Artistas, Playlists y Canciones ── */}
                  {debouncedQuery.trim().length >= 2 && (
                    <div className="space-y-4">
                      {searchArtists.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-[11px] font-mono uppercase tracking-wider text-white/55">
                            Artistas encontrados
                          </h3>
                          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
                            {searchArtists.map((art) => (
                              <button
                                key={art.id}
                                type="button"
                                onClick={() => setQuery(art.name)}
                                className="liquify-card hover:bg-white/[0.09] rounded-full pl-1.5 pr-3.5 py-1.5 flex items-center gap-2.5 shrink-0 cursor-pointer transition-colors"
                              >
                                <div className="w-8 h-8 rounded-full overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
                                  {art.imageUrl ? (
                                    <img src={art.imageUrl} alt={art.name} className="w-full h-full object-cover" />
                                  ) : (
                                    <User className="w-4 h-4 text-white/50" />
                                  )}
                                </div>
                                <span className="text-xs font-semibold text-white whitespace-nowrap">{art.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchPlaylists.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-[11px] font-mono uppercase tracking-wider text-white/55">
                            Playlists encontradas
                          </h3>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            {searchPlaylists.map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                onClick={() => void selectSpotifyPlaylist(pl.id)}
                                className="liquify-card hover:bg-white/[0.09] rounded-2xl p-2 text-left flex flex-col gap-1.5 cursor-pointer transition-colors"
                              >
                                <div className="aspect-square w-full rounded-xl overflow-hidden bg-white/[0.06]">
                                  {pl.coverUrl ? (
                                    <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" loading="lazy" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <ListMusic className="w-6 h-6 text-white/35" />
                                    </div>
                                  )}
                                </div>
                                <p className="text-xs font-semibold text-white truncate">{pl.name}</p>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchTracks.length > 0 && (
                        <div className="space-y-1.5">
                          <h3 className="text-[11px] font-mono uppercase tracking-wider text-white/55">
                            Canciones en Spotify
                          </h3>
                          {searchTracks.slice(0, 6).map((track, idx) => {
                            const isActive = currentTrack?.id === track.id;
                            return (
                              <TrackItem
                                key={`hub_sr_${track.id}_${idx}`}
                                track={track}
                                isActive={isActive}
                                isPlaying={isPlaying && isActive}
                                isFavorite={isFav(track.id)}
                                onPlay={() => {
                                  const orderedUris = searchTracks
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

                  {/* ── Carrusel Horizontal de Álbumes Guardados ── */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-aesthetic text-[15px] text-white">
                          Tus Álbumes ({spotifyAlbums.length})
                        </h3>
                        <p className="text-[11px] text-white/55">
                          Desliza el carrusel para elegir un álbum y ver todas sus canciones
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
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
                          onClick={() => scrollCarousel(-1)}
                          className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                          aria-label="Álbumes anteriores"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollCarousel(1)}
                          className="w-8 h-8 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                          aria-label="Siguientes álbumes"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {spotifyAlbums.length === 0 ? (
                      <div className="liquify-card rounded-2xl p-5 text-center text-xs text-white/55">
                        {isLoadingSpotifyAlbums
                          ? 'Cargando tus álbumes...'
                          : 'No se encontraron álbumes guardados. Pulsa Reconectar si acabas de activar permisos.'}
                      </div>
                    ) : (
                      <div
                        ref={carouselRef}
                        className="flex items-stretch gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2"
                      >
                        {spotifyAlbums.map((alb) => (
                          <div
                            key={alb.id}
                            className="snap-start shrink-0 w-[164px] sm:w-[178px] liquify-card rounded-[22px] p-2.5 flex flex-col gap-2 group hover:bg-white/[0.08] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => void selectSpotifyAlbum(alb.id)}
                              className="relative aspect-square w-full rounded-2xl overflow-hidden bg-white/[0.06] cursor-pointer"
                            >
                              {alb.coverUrl ? (
                                <img
                                  src={alb.coverUrl}
                                  alt={alb.name}
                                  className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Disc3 className="w-8 h-8 text-white/30" />
                                </div>
                              )}
                              {alb.total > 0 && (
                                <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/75 text-white text-[9.5px] font-mono border border-white/15">
                                  {alb.total} pistas
                                </span>
                              )}
                            </button>

                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => void selectSpotifyAlbum(alb.id)}
                                className="min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <p className="text-[12.5px] font-semibold text-white truncate">{alb.name}</p>
                                <p className="text-[11px] text-white/55 truncate">{alb.artist}</p>
                              </button>
                              <button
                                type="button"
                                onClick={() => void playSpotifyAlbum(alb.uri)}
                                className="w-8 h-8 rounded-full bg-white text-[#05080f] flex items-center justify-center shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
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

                  {/* ── Tus Playlists de Spotify ── */}
                  <div className="space-y-2.5">
                    <h3 className="font-aesthetic text-[15px] text-white">
                      Tus Playlists de Spotify ({spotifyPlaylists.length})
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {spotifyPlaylists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => void selectSpotifyPlaylist(pl.id)}
                          className={`group rounded-2xl p-2.5 text-left transition-all cursor-pointer flex flex-col gap-1.5 ${
                            pl.hasMixTransitions && mixMonographEnabled
                              ? 'spotify-mix-monograph'
                              : 'liquify-card hover:bg-white/[0.08]'
                          }`}
                        >
                          <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-white/[0.06]">
                            {pl.coverUrl ? (
                              <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" loading="lazy" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <ListMusic className="w-7 h-7 text-white/35" />
                              </div>
                            )}
                            {pl.hasMixTransitions && (
                              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/80 text-white text-[9px] font-mono font-bold border border-white/25">
                                MIX
                              </span>
                            )}
                          </div>
                          <div className="relative z-10 min-w-0">
                            <p className="text-[12.5px] font-semibold text-white truncate">{pl.name}</p>
                            <p className="text-[10.5px] font-mono text-white/50">
                              {pl.total > 0 ? `${pl.total} canciones` : 'Abrir playlist'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
};

export default SpotifyHubModal;
