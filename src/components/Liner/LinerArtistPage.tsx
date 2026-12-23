import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Music,
  Play,
  Radio,
  Shuffle,
  UserRound,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import {
  fetchSimilarTracksForSeed,
  resolveYouTubeIdForTrack,
} from '../../services/linerRadioService';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { LinerEntityDetailView, type LinerEntityDetail } from './LinerEntityDetailView';
import type { Track } from '../../types/audio';

export const OPEN_LINER_ARTIST_EVENT = 'aura:open-liner-artist';

let pendingArtistOpen: { name: string; coverUrl?: string } | null = null;

export function consumePendingLinerArtist(): { name: string; coverUrl?: string } | null {
  const next = pendingArtistOpen;
  pendingArtistOpen = null;
  return next;
}

export function openLinerArtistPage(name: string, coverUrl?: string): void {
  if (typeof window === 'undefined' || !name.trim()) return;
  pendingArtistOpen = { name: name.trim(), coverUrl: coverUrl || '' };
  useAestheticStore.getState().setCollectionOpen(false);
  useAestheticStore.getState().setSpotifyHubOpen(true);
  window.dispatchEvent(
    new CustomEvent(OPEN_LINER_ARTIST_EVENT, {
      detail: { name: name.trim(), coverUrl: coverUrl || '' },
    })
  );
}

interface ArtistAlbum {
  id: string;
  collectionId?: string;
  browseId?: string;
  title: string;
  artist: string;
  year?: string;
  trackCount?: number;
  explicit?: boolean;
  thumbnail?: string;
}

interface ArtistTopTrack {
  id: string;
  youtubeId?: string;
  title: string;
  artist: string;
  album?: string;
  collectionId?: string;
  duration?: number;
  explicit?: boolean;
  thumbnail?: string;
}

interface ArtistPlaylist {
  id: string;
  title: string;
  author?: string;
  coverUrl?: string;
}

interface ArtistApiResponse {
  name: string;
  bio: string;
  avatar: string;
  topTracks: ArtistTopTrack[];
  albums: ArtistAlbum[];
  singles?: ArtistAlbum[];
  playlists?: ArtistPlaylist[];
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface LinerArtistPageProps {
  artistName: string;
  initialCover?: string;
  onBack: () => void;
  onNavigateArtist: (name: string, coverUrl?: string) => void;
  onAfterPlay?: () => void;
}

/**
 * LinerArtistPage — Réplica 1:1 de las Capturas 1 y 2 (Perfil de Artista):
 * Banner superior inmersivo con bio desplegable `MÁS`, botones `Aleatorio` y `Mix`,
 * tabla `Canciones más populares` (5 + `Mostrar todo`) con columna de álbum y badge `E`,
 * carrusel `Álbumes` (ordenados por año con `E · Año`), `Sencillos y EPs` y `Artistas similares`.
 */
const artistPageMemoryCache = new Map<string, { data: ArtistApiResponse; ts: number }>();
const ARTIST_CLIENT_CACHE_TTL_MS = 15 * 60 * 1000;

export const LinerArtistPage: React.FC<LinerArtistPageProps> = React.memo(
  ({ artistName, initialCover, onBack, onNavigateArtist, onAfterPlay }) => {
    const [loading, setLoading] = useState(true);
    const [bio, setBio] = useState('');
    const [bioExpanded, setBioExpanded] = useState(false);
    const [showAllTracks, setShowAllTracks] = useState(false);
    const [avatar, setAvatar] = useState(initialCover || '');
    const [topTracks, setTopTracks] = useState<ArtistTopTrack[]>([]);
    const [albums, setAlbums] = useState<ArtistAlbum[]>([]);
    const [singles, setSingles] = useState<ArtistAlbum[]>([]);
    const [artistPlaylists, setArtistPlaylists] = useState<ArtistPlaylist[]>([]);
    const [relatedArtists, setRelatedArtists] = useState<Array<{ name: string; coverUrl?: string }>>(
      []
    );
    const [selectedAlbum, setSelectedAlbum] = useState<LinerEntityDetail | null>(null);
    const albumsRowRef = useRef<HTMLDivElement>(null);
    const playlistsRowRef = useRef<HTMLDivElement>(null);

    const { currentTrack, isPlaying, favorites, toggleFavorite, setQueue, activeMusicPlatform, isSpotifyConnected } =
      usePlayerStore(
        useShallow((s) => ({
          currentTrack: s.currentTrack,
          isPlaying: s.isPlaying,
          favorites: s.favorites,
          toggleFavorite: s.toggleFavorite,
          setQueue: s.setQueue,
          activeMusicPlatform: s.activeMusicPlatform,
          isSpotifyConnected: s.isSpotifyConnected,
        }))
      );

    const { loadYouTubeTrack } = useAudioPlayerActions();
    const { playUri: spotifyPlayUri, searchSpotifyTracks } = useSpotifyActions();

    useEffect(() => {
      setSelectedAlbum(null);
      setShowAllTracks(false);
      setBioExpanded(false);
      setAvatar(initialCover || '');
      const ctrl = new AbortController();
      const base = resolveBackendBaseUrl();
      const cacheKey = artistName.trim().toLowerCase();

      const applyArtistData = (data: ArtistApiResponse | null) => {
        if (data) {
          setBio(data.bio || '');
          setAvatar(data.avatar || initialCover || '');
          setTopTracks(Array.isArray(data.topTracks) ? data.topTracks : []);
          setAlbums(Array.isArray(data.albums) ? data.albums : []);
          setSingles(Array.isArray(data.singles) ? data.singles : []);
          setArtistPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
        } else {
          setTopTracks([]);
          setAlbums([]);
          setSingles([]);
          setArtistPlaylists([]);
        }
      };

      const cached = artistPageMemoryCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < ARTIST_CLIENT_CACHE_TTL_MS) {
        applyArtistData(cached.data);
        setLoading(false);
      } else {
        setLoading(true);
        // Cargar perfil principal SIN bloquear esperando "Artistas similares"
        void fetch(`${base}/api/music/artist?name=${encodeURIComponent(artistName)}`, {
          signal: ctrl.signal,
        })
          .then((r) => (r.ok ? (r.json() as Promise<ArtistApiResponse>) : null))
          .catch(() => null)
          .then((data) => {
            if (ctrl.signal.aborted) return;
            if (
              data &&
              ((data.topTracks?.length || 0) > 0 ||
                (data.albums?.length || 0) > 0 ||
                (data.singles?.length || 0) > 0)
            ) {
              artistPageMemoryCache.set(cacheKey, { data, ts: Date.now() });
              if (artistPageMemoryCache.size > 30) {
                const oldestKey = artistPageMemoryCache.keys().next().value;
                if (oldestKey) artistPageMemoryCache.delete(oldestKey);
              }
            }
            applyArtistData(data);
          })
          .finally(() => {
            if (!ctrl.signal.aborted) setLoading(false);
          });
      }

      // Cargar "Artistas similares" de forma independiente en segundo plano (0 ms de delay al perfil)
      void fetchSimilarTracksForSeed({ title: artistName, artist: artistName }, ctrl.signal)
        .then((simTracks) => {
          if (ctrl.signal.aborted) return;
          const lowerSelf = artistName.toLowerCase();
          const seen = new Set<string>([lowerSelf]);
          const rel: Array<{ name: string; coverUrl?: string }> = [];
          for (const st of simTracks) {
            const cleaned = (st.artist || '')
              .replace(/\s*-\s*Topic$/i, '')
              .split(/,|&|\bfeat\.?\b/i)[0]
              ?.trim();
            const key = (cleaned || '').toLowerCase();
            if (!cleaned || cleaned === 'YouTube' || seen.has(key) || key.includes(lowerSelf)) continue;
            seen.add(key);
            rel.push({ name: cleaned, coverUrl: st.coverUrl });
            if (rel.length >= 10) break;
          }
          setRelatedArtists(rel);
        })
        .catch(() => undefined);

      return () => ctrl.abort();
    }, [artistName, initialCover]);

    const toTrack = (t: ArtistTopTrack): Track => ({
      id: t.id,
      youtubeId: t.youtubeId || undefined,
      sourceType: 'youtube',
      title: t.title,
      artist: t.artist || artistName,
      album: t.album,
      duration: Number(t.duration) || 0,
      coverUrl: t.thumbnail,
      addedAt: Date.now(),
    });

    const playArtistTrack = async (row: ArtistTopTrack, list: ArtistTopTrack[]) => {
      if (activeMusicPlatform === 'spotify' && isSpotifyConnected) {
        const hits = await searchSpotifyTracks(`${row.title} ${row.artist || artistName}`, 5).catch(() => []);
        const match = hits.find((h) => h.spotifyUri);
        if (match?.spotifyUri) {
          await spotifyPlayUri(match.spotifyUri, null, undefined, { track: match });
          onAfterPlay?.();
          return;
        }
        return;
      }
      const startIdx = Math.max(0, list.findIndex((item) => item.id === row.id));
      const ytId = row.youtubeId || (await resolveYouTubeIdForTrack(row.artist || artistName, row.title));
      if (!ytId) return;
      const mapped = list.map((item) =>
        item.id === row.id
          ? { ...toTrack(item), id: `yt_${ytId}`, youtubeId: ytId, isIframePlayback: true }
          : toTrack(item)
      );
      setQueue(mapped, startIdx);
      void loadYouTubeTrack(ytId, {
        title: row.title,
        artist: row.artist || artistName,
        thumbnail: row.thumbnail,
      });
      onAfterPlay?.();
    };

    const handleOpenAlbum = (alb: {
      collectionId?: string;
      browseId?: string;
      title: string;
      artist?: string;
      year?: string;
      explicit?: boolean;
      thumbnail?: string;
    }) => {
      setSelectedAlbum({
        kind: 'album',
        title: alb.title,
        subtitle: [alb.artist || artistName, alb.year].filter(Boolean).join(' · '),
        artistName: alb.artist || artistName,
        year: alb.year,
        explicit: alb.explicit,
        coverUrl: alb.thumbnail,
        tracks: [],
        loading: true,
      });

      const params = new URLSearchParams({
        collectionId: alb.collectionId || '',
        browseId: alb.browseId || '',
        artist: alb.artist || artistName,
        title: alb.title,
      });
      void fetch(`${resolveBackendBaseUrl()}/api/music/album?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              tracks?: Array<{
                id: string;
                youtubeId?: string;
                title: string;
                artist: string;
                duration?: number;
                coverUrl?: string;
              }>;
            } | null
          ) => {
            const rows = Array.isArray(data?.tracks) ? data.tracks : [];
            const tracks: Track[] = rows.map((row) => ({
              id: row.id,
              youtubeId: row.youtubeId || undefined,
              sourceType: 'youtube',
              title: row.title,
              artist: row.artist || artistName,
              album: alb.title,
              duration: Number(row.duration) || 0,
              coverUrl: row.coverUrl || alb.thumbnail,
              addedAt: Date.now(),
            }));
            setSelectedAlbum((prev) =>
              prev && prev.title === alb.title ? { ...prev, tracks, loading: false } : prev
            );
          }
        )
        .catch(() => {
          setSelectedAlbum((prev) => (prev ? { ...prev, loading: false } : prev));
        });
    };

    if (selectedAlbum) {
      return (
        <LinerEntityDetailView
          entity={selectedAlbum}
          onBack={() => setSelectedAlbum(null)}
          onAfterPlay={onAfterPlay}
        />
      );
    }

    const visibleTracks = showAllTracks ? topTracks : topTracks.slice(0, 5);

    return (
      <div className="liner-page-enter relative w-full pb-8">
        {/* Banner superior inmersivo estilo Captura 1 */}
        <div className="relative w-full min-h-[280px] sm:min-h-[320px] flex flex-col justify-between overflow-hidden px-6 sm:px-8 pt-5 pb-6">
          {avatar && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <img
                src={avatar}
                alt=""
                className="w-full h-full object-cover object-center opacity-45 scale-105"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(10,10,10,0.35) 0%, rgba(10,10,10,0.72) 60%, #0a0a0a 100%)',
                }}
              />
            </div>
          )}

          <div className="relative z-10">
            <button
              type="button"
              onClick={onBack}
              className="h-[34px] px-3 rounded-full bg-black/50 hover:bg-white/[0.15] text-[13px] font-[500] text-white/90 inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver</span>
            </button>
          </div>

          <div className="relative z-10 mt-10 max-w-3xl">
            <h1 className="m-0 text-[36px] sm:text-[48px] font-[800] tracking-tight text-white leading-none">
              {artistName}
            </h1>

            {bio && (
              <div className="mt-3">
                <p
                  className={`m-0 text-[13.5px] text-white/75 leading-relaxed ${
                    bioExpanded ? '' : 'line-clamp-2'
                  }`}
                >
                  {bio}
                </p>
                {bio.length > 140 && (
                  <button
                    type="button"
                    onClick={() => setBioExpanded((v) => !v)}
                    className="mt-1 text-[11.5px] font-[700] uppercase tracking-wider text-white/80 hover:text-white bg-transparent border-0 p-0 cursor-pointer"
                  >
                    {bioExpanded ? 'MENOS' : 'MÁS'}
                  </button>
                )}
              </div>
            )}

            {/* Botones píldora estilo Captura 1: Aleatorio + Mix */}
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={loading || topTracks.length === 0}
                onClick={() => {
                  const shuffled = [...topTracks].sort(() => Math.random() - 0.5);
                  if (shuffled[0]) void playArtistTrack(shuffled[0], shuffled);
                }}
                className="h-[38px] px-5 rounded-full text-[13.5px] font-[600] inline-flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--liner-btn-primary-bg, #ffffff)',
                  color: 'var(--liner-btn-primary-text, #0a0a0a)',
                }}
              >
                <Shuffle className="w-4 h-4" />
                <span>Aleatorio</span>
              </button>

              <button
                type="button"
                disabled={loading || topTracks.length === 0}
                onClick={() => {
                  const seed = topTracks[0];
                  if (!seed) return;
                  void fetchSimilarTracksForSeed({
                    youtubeId: seed.youtubeId,
                    title: seed.title,
                    artist: artistName,
                  }).then((sim) => {
                    if (sim.length > 0 && sim[0].youtubeId) {
                      setQueue(sim);
                      void loadYouTubeTrack(sim[0].youtubeId, {
                        title: sim[0].title,
                        artist: sim[0].artist,
                        thumbnail: sim[0].coverUrl,
                      });
                      onAfterPlay?.();
                    }
                  });
                }}
                className="h-[38px] px-5 rounded-full bg-white/[0.14] hover:bg-white/[0.22] text-[13.5px] font-[600] text-white inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-40"
              >
                <Radio className="w-4 h-4" />
                <span>Mix</span>
              </button>
            </div>
          </div>
        </div>

        {/* Contenido principal */}
        <div className="max-w-[1220px] mx-auto px-6 sm:px-8 space-y-9">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2.5 text-[13.5px] text-white/55">
              <Loader2
                className="w-4 h-4 animate-spin"
                style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
              />
              <span>Cargando canciones y álbumes de {artistName}...</span>
            </div>
          ) : (
            <>
              {/* 1. Canciones más populares (Tabla estilo Captura 1) */}
              {topTracks.length > 0 && (
                <div className="space-y-3">
                  <h2 className="m-0 text-[22px] font-[700] tracking-tight text-white">
                    Canciones más populares
                  </h2>

                  <div className="divide-y divide-white/[0.06]">
                    {visibleTracks.map((row) => {
                      const trackObj = toTrack(row);
                      const isActive =
                        currentTrack?.title.toLowerCase() === row.title.toLowerCase() &&
                        currentTrack?.artist.toLowerCase().includes(artistName.toLowerCase());
                      const isFav = favorites.some((f) => f.id === trackObj.id);
                      return (
                        <div
                          key={row.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => void playArtistTrack(row, topTracks)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void playArtistTrack(row, topTracks);
                            }
                          }}
                          className={`group grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 rounded-[8px] cursor-pointer transition-colors ${
                            isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.06]'
                          }`}
                        >
                          {/* Miniatura + Título + Badge E */}
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="relative w-[42px] h-[42px] rounded-[6px] overflow-hidden bg-[#141414] shrink-0 flex items-center justify-center">
                              {row.thumbnail ? (
                                <img
                                  src={row.thumbnail}
                                  alt={row.title}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:brightness-75 transition-all"
                                />
                              ) : (
                                <Music className="w-4 h-4 text-white/30" />
                              )}
                              {isActive && isPlaying ? (
                                <span className="absolute inset-0 flex items-end justify-center gap-[2px] pb-[10px] bg-black/40">
                                  <span className="liner-eq-bar liner-eq-bar-1" />
                                  <span className="liner-eq-bar liner-eq-bar-2" />
                                  <span className="liner-eq-bar liner-eq-bar-3" />
                                </span>
                              ) : (
                                <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/30 transition-opacity">
                                  <Play className="w-4 h-4 text-white fill-white" />
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex items-center gap-2">
                              <span
                                className="text-[14px] font-[500] truncate"
                                style={
                                  isActive
                                    ? { color: 'var(--liner-accent-brand, #dcf4ca)' }
                                    : { color: '#ffffff' }
                                }
                              >
                                {row.title}
                              </span>
                              {row.explicit && (
                                <span className="inline-flex items-center justify-center w-[15px] h-[15px] rounded-[3px] bg-white/20 text-[9.5px] font-bold text-white/90 shrink-0">
                                  E
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Artista */}
                          <div className="text-[13px] text-white/55 truncate">{row.artist}</div>

                          {/* Álbum (clickeable en desktop) */}
                          <div
                            className="hidden md:block text-[13px] text-white/50 truncate"
                            onClick={(e) => {
                              if (!row.album) return;
                              e.stopPropagation();
                              handleOpenAlbum({
                                collectionId: row.collectionId,
                                title: row.album,
                                artist: row.artist,
                                thumbnail: row.thumbnail,
                              });
                            }}
                          >
                            <span className={row.album ? 'hover:text-white hover:underline' : ''}>
                              {row.album || ''}
                            </span>
                          </div>

                          {/* Favorito + Duración */}
                          <div
                            className="flex items-center gap-2 justify-end shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => toggleFavorite(trackObj)}
                              aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                              className={`w-7 h-7 rounded-[6px] inline-flex items-center justify-center hover:bg-white/[0.10] cursor-pointer ${
                                isFav
                                  ? 'text-[var(--liner-accent-brand,#dcf4ca)]'
                                  : 'opacity-0 group-hover:opacity-100 text-white/55 hover:text-white'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                            <span className="text-[12px] font-mono tabular-nums text-white/45 w-10 text-right">
                              {fmtDur(row.duration)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {topTracks.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllTracks((v) => !v)}
                      className="h-[34px] px-4 rounded-full border border-white/[0.18] hover:bg-white/[0.08] text-[12.5px] font-[500] text-white/90 cursor-pointer transition-colors bg-transparent"
                    >
                      {showAllTracks ? 'Mostrar menos' : 'Mostrar todo'}
                    </button>
                  )}
                </div>
              )}

              {/* 2. Álbumes (Carrusel exacto Captura 2 con flechas < >, E · Año) */}
              {albums.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="m-0 text-[22px] font-[700] tracking-tight text-white">Álbumes</h2>
                    <div className="hidden sm:flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => albumsRowRef.current?.scrollBy({ left: -540, behavior: 'smooth' })}
                        aria-label="Álbumes izquierda"
                        className="w-8 h-8 rounded-full border border-white/[0.12] hover:bg-white/[0.10] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => albumsRowRef.current?.scrollBy({ left: 540, behavior: 'smooth' })}
                        aria-label="Álbumes derecha"
                        className="w-8 h-8 rounded-full border border-white/[0.12] hover:bg-white/[0.10] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={albumsRowRef}
                    className="flex items-start gap-[16px] overflow-x-auto pb-2 scroll-smooth"
                  >
                    {albums.map((alb) => (
                      <div
                        key={alb.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenAlbum(alb)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpenAlbum(alb);
                          }
                        }}
                        className="group shrink-0 w-[178px] cursor-pointer select-none"
                      >
                        <div className="relative w-[178px] h-[178px] rounded-[10px] overflow-hidden bg-[#141414] flex items-center justify-center">
                          {alb.thumbnail ? (
                            <img
                              src={alb.thumbnail}
                              alt={alb.title}
                              loading="lazy"
                              className="w-full h-full object-cover transition-all duration-300 group-hover:brightness-110 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <Disc3 className="w-9 h-9 text-white/25" />
                          )}
                          <span className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 shadow-lg">
                            <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                          </span>
                        </div>
                        <div className="mt-2.5">
                          <div className="text-[14px] font-[500] text-white leading-snug line-clamp-2">
                            {alb.title}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-white/50">
                            {alb.explicit && (
                              <span className="inline-flex items-center justify-center w-[14px] h-[14px] rounded-[3px] bg-white/20 text-[9px] font-bold text-white/90">
                                E
                              </span>
                            )}
                            <span>{alb.year || 'Álbum'}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2B. Playlists del artista (YouTube Music InnerTube `VL<playlistId>`) */}
              {artistPlaylists.length > 0 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="m-0 text-[22px] font-[700] tracking-tight text-white">
                      Playlists
                    </h2>
                    <div className="hidden sm:flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => playlistsRowRef.current?.scrollBy({ left: -540, behavior: 'smooth' })}
                        aria-label="Playlists izquierda"
                        className="w-8 h-8 rounded-full border border-white/[0.12] hover:bg-white/[0.10] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => playlistsRowRef.current?.scrollBy({ left: 540, behavior: 'smooth' })}
                        aria-label="Playlists derecha"
                        className="w-8 h-8 rounded-full border border-white/[0.12] hover:bg-white/[0.10] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={playlistsRowRef}
                    className="flex items-start gap-[16px] overflow-x-auto pb-2 scroll-smooth"
                  >
                    {artistPlaylists.map((pl) => {
                      const openArtistPlaylist = () => {
                        setSelectedAlbum({
                          kind: 'playlist',
                          title: pl.title,
                          subtitle: pl.author || `Playlist de ${artistName}`,
                          artistName,
                          coverUrl: pl.coverUrl || undefined,
                          tracks: [],
                          loading: true,
                        });
                        void youtubeAuthService.getPlaylistTracks(pl.id).then((tracks) => {
                          setSelectedAlbum((prev) =>
                            prev && prev.title === pl.title
                              ? {
                                  ...prev,
                                  coverUrl: prev.coverUrl || tracks[0]?.coverUrl,
                                  tracks,
                                  loading: false,
                                }
                              : prev
                          );
                        });
                      };
                      return (
                        <div
                          key={pl.id}
                          role="button"
                          tabIndex={0}
                          onClick={openArtistPlaylist}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openArtistPlaylist();
                            }
                          }}
                          className="group shrink-0 w-[168px] cursor-pointer select-none"
                        >
                          <div className="relative w-[168px] h-[168px] rounded-[10px] overflow-hidden bg-[#141414] flex items-center justify-center">
                            {pl.coverUrl ? (
                              <img
                                src={pl.coverUrl}
                                alt={pl.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover transition-all duration-300 group-hover:brightness-110 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <ListMusic className="w-9 h-9 text-white/25" />
                            )}
                            <span className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 shadow-lg">
                              <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                            </span>
                          </div>
                          <div className="mt-2.5">
                            <div className="text-[14px] font-[500] text-white leading-snug line-clamp-2">
                              {pl.title}
                            </div>
                            <div className="mt-1 text-[12px] text-white/50 truncate">
                              {pl.author || 'YouTube Music'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Sencillos y EPs */}
              {singles.length > 0 && (
                <div className="space-y-4">
                  <h2 className="m-0 text-[22px] font-[700] tracking-tight text-white">
                    Sencillos y EPs
                  </h2>
                  <div className="flex items-start gap-[16px] overflow-x-auto pb-2 scroll-smooth">
                    {singles.map((s) => (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenAlbum(s)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpenAlbum(s);
                          }
                        }}
                        className="group shrink-0 w-[162px] cursor-pointer select-none"
                      >
                        <div className="relative w-[162px] h-[162px] rounded-[10px] overflow-hidden bg-[#141414]">
                          {s.thumbnail ? (
                            <img
                              src={s.thumbnail}
                              alt={s.title}
                              loading="lazy"
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Disc3 className="w-8 h-8 text-white/25" />
                            </div>
                          )}
                        </div>
                        <div className="mt-2">
                          <div className="text-[13.5px] font-[500] text-white truncate">{s.title}</div>
                          <div className="text-[12px] text-white/45 mt-0.5">{s.year || 'Single'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 4. Artistas similares */}
              {relatedArtists.length > 0 && (
                <div className="space-y-4">
                  <h2 className="m-0 text-[22px] font-[700] tracking-tight text-white">
                    Artistas similares
                  </h2>
                  <div className="flex items-start gap-[16px] overflow-x-auto pb-2 scroll-smooth">
                    {relatedArtists.map((rel) => (
                      <button
                        key={rel.name}
                        type="button"
                        onClick={() => onNavigateArtist(rel.name, rel.coverUrl)}
                        className="group shrink-0 w-[136px] flex flex-col items-center text-center bg-transparent border-0 p-0 cursor-pointer"
                      >
                        <div className="w-[136px] h-[136px] rounded-full overflow-hidden bg-[#141414] flex items-center justify-center">
                          {rel.coverUrl ? (
                            <img
                              src={rel.coverUrl}
                              alt={rel.name}
                              loading="lazy"
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <UserRound className="w-8 h-8 text-white/25" />
                          )}
                        </div>
                        <span className="mt-2 w-full truncate text-[13.5px] font-[500] text-white group-hover:underline">
                          {rel.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }
);

LinerArtistPage.displayName = 'LinerArtistPage';
export default LinerArtistPage;
