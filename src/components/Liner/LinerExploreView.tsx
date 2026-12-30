import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Music,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { hasFramelessWindowControls, resolveBackendBaseUrl } from '../../services/desktopBridge';
import {
  fetchSimilarTracksForSeed,
  resolveYouTubeIdForTrack,
} from '../../services/linerRadioService';
import {
  youtubeAuthService,
  type YouTubeArtistSummary,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import { LinerEntityDetailView, type LinerEntityDetail } from './LinerEntityDetailView';
import {
  LinerArtistPage,
  OPEN_LINER_ARTIST_EVENT,
  consumePendingLinerArtist,
} from './LinerArtistPage';
import { LinerSongRow } from './LinerSongRow';
import { LinerWaveGlyph } from './LinerWaveGlyph';
import { LinerCoverBackdrop } from './LinerCoverBackdrop';
import { triggerPlatformSwitch } from '../UI/PlatformSwitchOverlay';
import type { Track } from '../../types/audio';

type ChartRegionId = 'us' | 'es' | 'mx' | 'co' | 'ar';

const CHART_REGIONS: Array<{ id: ChartRegionId; label: string }> = [
  { id: 'us', label: 'Global' },
  { id: 'es', label: 'España' },
  { id: 'mx', label: 'México' },
  { id: 'co', label: 'Colombia' },
  { id: 'ar', label: 'Argentina' },
];

interface ShelfItem {
  id: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  explicit?: boolean;
  circular?: boolean;
  onPlay: () => void;
}

interface HomeCatalogAlbum {
  id: string;
  collectionId: string;
  title: string;
  artist: string;
  year?: string;
  explicit?: boolean;
  coverUrl?: string;
}

interface HomeCatalogSong {
  id: string;
  youtubeId?: string;
  title: string;
  artist: string;
  duration?: number;
  explicit?: boolean;
  coverUrl?: string;
}

interface HomeCatalogArtist {
  name: string;
  coverUrl?: string;
}

interface HomeCatalogResponse {
  featuredAlbums?: HomeCatalogAlbum[];
  topSongs?: HomeCatalogSong[];
  featuredArtists?: HomeCatalogArtist[];
}

interface SpotifyHomeFeedSnapshot {
  liveContextUri?: string | null;
  liveContext?: {
    type: 'playlist' | 'album' | 'collection';
    id: string;
    uri: string;
    name: string;
    coverUrl: string;
    total?: number;
    artist?: string;
  } | null;
  recentContextPlaylists?: Array<{
    id: string;
    name: string;
    description: string;
    coverUrl: string;
    total: number;
    owner?: string;
    spotifyUri: string;
  }>;
  topArtistName: string;
  topArtists: Array<{ id: string; name: string; coverUrl: string; genres?: string[] }>;
  followedArtists?: Array<{ id: string; name: string; coverUrl: string; genres?: string[] }>;
  newReleases: Array<{ id: string; name: string; artist: string; coverUrl: string; total?: number }>;
  madeForYou: Track[];
  likedAlbums: Array<{ id: string; name: string; artist: string; coverUrl: string; total?: number }>;
  moreLikeTopArtist: Track[];
  podcasts: Array<{
    id: string;
    name: string;
    publisher: string;
    coverUrl: string;
    totalEpisodes?: number;
    spotifyUri?: string;
  }>;
}

let cachedSpotifyHomeFeedSnapshot: SpotifyHomeFeedSnapshot | null = null;
let cachedSpotifyHomeFeedAt = 0;
let cachedSpotifyHomeFeedContextUri: string | null = null;

/** SectionHeading 1:1 de `tryliner/desktop/src/features/home/ui/SectionHeading.tsx` */
const LinerSectionHeading: React.FC<{ title: string; marginTop?: string }> = ({
  title,
  marginTop = 'mt-[28px]',
}) => {
  const spaceIdx = title.indexOf(' ');
  const lead = spaceIdx > 0 ? title.slice(0, spaceIdx) : title;
  const accent = spaceIdx > 0 ? title.slice(spaceIdx + 1) : '';
  return (
    <div className={`${marginTop} px-[24px] flex items-center justify-between`}>
      <h2 className="m-0 text-[26px] sm:text-[30px] font-[700] leading-none tracking-[-0.02em] text-white">
        <span>{lead}</span>
        {accent ? (
          <>
            {' '}
            <span style={{ color: 'var(--liner-accent-brand-text, #dcf4ca)' }}>{accent}</span>
          </>
        ) : null}
      </h2>
    </div>
  );
};

/** Carrusel horizontal 1:1 (cuadradas 175×175 o circulares 152×152 para Artistas) */
const LinerHorizontalShelf: React.FC<{
  title: string;
  items: ShelfItem[];
  marginTop?: string;
}> = ({ title, items, marginTop }) => {
  const rowRef = useRef<HTMLDivElement>(null);

  if (items.length === 0) return null;

  const scrollByAmount = (dir: -1 | 1) => {
    rowRef.current?.scrollBy({ left: dir * 560, behavior: 'smooth' });
  };

  return (
    <div className="w-full">
      <div className="flex items-end justify-between pr-[24px]">
        <LinerSectionHeading title={title} marginTop={marginTop} />
        <div className="hidden sm:flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={`Desplazar ${title} izquierda`}
            className="w-7 h-7 rounded-[7px] bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/65 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={`Desplazar ${title} derecha`}
            className="w-7 h-7 rounded-[7px] bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/65 hover:text-white cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={rowRef}
        className="mt-[16px] flex items-start gap-[14px] overflow-x-auto px-[24px] pb-[4px] scroll-smooth"
      >
        {items.map((item) => {
          const isCircle = Boolean(item.circular);
          const cardSize = isCircle ? 'w-[152px]' : 'w-[175px]';
          const boxSize = isCircle
            ? 'w-[152px] h-[152px] rounded-full'
            : 'w-[175px] h-[175px] rounded-[12px]';
          return (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              onClick={item.onPlay}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  item.onPlay();
                }
              }}
              className={`group shrink-0 ${cardSize} cursor-pointer select-none`}
            >
              <div className={`relative ${boxSize} overflow-hidden bg-[#141414]`}>
                {item.coverUrl ? (
                  <img
                    src={item.coverUrl}
                    alt={item.title}
                    loading="lazy"
                    draggable={false}
                    className="w-full h-full object-cover transition-all duration-300 group-hover:brightness-[1.15] group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1f1f1f] to-[#101010]">
                    {isCircle ? (
                      <UserRound className="w-9 h-9 text-white/25" />
                    ) : (
                      <Music className="w-9 h-9 text-white/25" />
                    )}
                  </div>
                )}

                <span
                  className={`absolute ${
                    isCircle ? 'right-2 bottom-2' : 'right-2.5 bottom-2.5'
                  } w-9 h-9 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 shadow-lg`}
                  style={{
                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                    color: 'var(--liner-btn-primary-text, #10140d)',
                  }}
                >
                  <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                </span>
              </div>

              <div className={`flex flex-col mt-[8px] ${isCircle ? 'items-center text-center' : ''}`}>
                <span className="truncate w-full text-[14px] font-[500] leading-snug text-white">
                  {item.title}
                </span>
                <span className="truncate w-full text-[12.5px] font-normal leading-snug text-white/45 mt-[1px] inline-flex items-center gap-1">
                  {item.explicit && !isCircle && (
                    <span className="inline-flex items-center justify-center w-[14px] h-[14px] rounded-[3px] bg-white/20 text-[9px] font-bold text-white/90 shrink-0">
                      E
                    </span>
                  )}
                  <span className="truncate">{item.subtitle}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Cuadrícula 3×3 1:1 ("Escuchando ahora mismo") con canciones reconocidas del Top Charts */
const LinerListeningNowGrid: React.FC<{
  title: string;
  tracks: Track[];
  currentTrackId?: string;
  isPlaying: boolean;
  favorites: Track[];
  onPlayTrack: (t: Track) => void;
  onToggleFavorite: (t: Track) => void;
  onAddToQueue: (t: Track) => void;
  onStartMix: (t: Track) => void;
}> = ({
  title,
  tracks,
  currentTrackId,
  isPlaying,
  favorites,
  onPlayTrack,
  onToggleFavorite,
  onAddToQueue,
  onStartMix,
}) => {
  if (tracks.length === 0) return null;
  const visible = tracks.slice(0, 9);
  return (
    <div className="w-full">
      <LinerSectionHeading title={title} marginTop="mt-[28px]" />
      <div className="mx-[16px] mt-[14px] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 grid-rows-3 grid-flow-row xl:grid-flow-col gap-x-[10px] gap-y-[2px]">
        {visible.map((track) => (
          <LinerSongRow
            key={track.id}
            track={track}
            isActive={currentTrackId === track.id}
            isPlaying={isPlaying}
            isFavorite={favorites.some((f) => f.id === track.id)}
            onPlay={() => onPlayTrack(track)}
            onToggleFavorite={() => onToggleFavorite(track)}
            onAddToQueue={() => onAddToQueue(track)}
            onStartMix={() => onStartMix(track)}
          />
        ))}
      </div>
    </div>
  );
};

/**
 * LinerExploreView — Inicio 1:1 de Liner Desktop alimentado SOLO por catálogo musical real
 * (`/api/music/home-catalog`: Álbumes de estudio, Top Songs, Artistas reales y Playlists guardadas).
 * Cero mixes basura de YouTube.
 */
export const LinerExploreView: React.FC<{ surface?: 'liner' | 'liquid' }> = React.memo(({ surface = 'liner' }) => {
  const isLiquidSurface = surface === 'liquid';
  const isSpotifyHubOpen = useAestheticStore((s) => s.isSpotifyHubOpen);
  const setSpotifyHubOpen = useAestheticStore((s) => s.setSpotifyHubOpen);

  useEffect(() => {
    if (!isLiquidSurface || !isSpotifyHubOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpotifyHubOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLiquidSurface, isSpotifyHubOpen, setSpotifyHubOpen]);

  const {
    activeMusicPlatform,
    isSpotifyConnected,
    isPlaying,
    currentTrack,
    favorites,
    playlists,
    setQueue,
    addToQueue,
    toggleFavorite,
  } = usePlayerStore(
    useShallow((s) => ({
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      isPlaying: s.isPlaying,
      currentTrack: s.currentTrack,
      favorites: s.favorites,
      playlists: s.playlists,
      setQueue: s.setQueue,
      addToQueue: s.addToQueue,
      toggleFavorite: s.toggleFavorite,
    }))
  );

  const { loadYouTubeTrack, playTrack, togglePlayPause } = useAudioPlayerActions();
  const {
    spotifyPlaylists,
    spotifyAlbums,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylistTracks,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbumTracks,
    spotifyRecentTracks,
    spotifyContextUri,
    spotifyContextName,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    refreshSpotifyPlaylists,
    refreshSpotifyAlbums,
    refreshSpotifyRecent,
    playUri,
    playSpotifyDJ,
    connectSpotify,
    togglePlayPause: spotifyToggle,
  } = useSpotifyPlayer();

  const [region, setRegion] = useState<ChartRegionId>('us');
  const [waveConfigOpen, setWaveConfigOpen] = useState(false);
  const [spotifyHomeTab, setSpotifyHomeTab] = useState<'all' | 'wrapped' | 'for_you' | 'artists' | 'podcasts'>('all');
  const [wrappedTopTracks, setWrappedTopTracks] = useState<Track[]>([]);
  const [wrappedPersonalPlaylists, setWrappedPersonalPlaylists] = useState<
    Array<{ id: string; name: string; description: string; coverUrl: string; total: number; spotifyUri: string }>
  >([]);
  const [wrappedEditorialPlaylists, setWrappedEditorialPlaylists] = useState<
    Array<{ id: string; name: string; description: string; coverUrl: string; total: number; spotifyUri: string }>
  >([]);
  const [wrappedYear, setWrappedYear] = useState<number>(new Date().getFullYear());
  const [loadingWrappedTab, setLoadingWrappedTab] = useState(false);
  const [spotifyHomeFeed, setSpotifyHomeFeed] = useState<SpotifyHomeFeedSnapshot | null>(
    () => cachedSpotifyHomeFeedSnapshot
  );
  const [loadingSpotifyHomeFeed, setLoadingSpotifyHomeFeed] = useState(false);
  const [waveHintHidden, setWaveHintHidden] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('liner_wave_hint_hidden') === '1';
    } catch {
      return false;
    }
  });

  const [catalogAlbums, setCatalogAlbums] = useState<HomeCatalogAlbum[]>([]);
  const [catalogSongs, setCatalogSongs] = useState<HomeCatalogSong[]>([]);
  const [catalogArtists, setCatalogArtists] = useState<HomeCatalogArtist[]>([]);
  const [ytUserPlaylists, setYtUserPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [ytUserArtists, setYtUserArtists] = useState<YouTubeArtistSummary[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(false);

  const [activeEntity, setActiveEntity] = useState<LinerEntityDetail | null>(null);
  const [activeSpotifyPlaylistId, setActiveSpotifyPlaylistId] = useState<string | null>(null);
  const [activeSpotifyAlbumId, setActiveSpotifyAlbumId] = useState<string | null>(null);
  const [activeArtist, setActiveArtist] = useState<{ name: string; coverUrl?: string } | null>(null);

  const resolvedActiveEntity = useMemo<LinerEntityDetail | null>(() => {
    if (!activeEntity) return null;
    if (activeSpotifyPlaylistId) {
      return {
        ...activeEntity,
        tracks: spotifyPlaylistTracks,
        loading: isLoadingSpotifyPlaylistTracks,
      };
    }
    if (activeSpotifyAlbumId) {
      return {
        ...activeEntity,
        tracks: spotifyAlbumTracks,
        loading: isLoadingSpotifyAlbumTracks,
      };
    }
    return activeEntity;
  }, [
    activeEntity,
    activeSpotifyPlaylistId,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylistTracks,
    activeSpotifyAlbumId,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbumTracks,
  ]);

  const isSpotifyEnv = activeMusicPlatform === 'spotify';

  useEffect(() => {
    const pending = consumePendingLinerArtist();
    if (pending?.name) {
      setActiveEntity(null);
      setActiveArtist(pending);
    }
    const onOpenArtist = (ev: Event) => {
      const detail = (ev as CustomEvent<{ name?: string; coverUrl?: string }>).detail;
      if (detail?.name) {
        consumePendingLinerArtist();
        setActiveEntity(null);
        setActiveArtist({ name: detail.name, coverUrl: detail.coverUrl });
      }
    };
    window.addEventListener(OPEN_LINER_ARTIST_EVENT, onOpenArtist);
    return () => window.removeEventListener(OPEN_LINER_ARTIST_EVENT, onOpenArtist);
  }, []);

  useEffect(() => {
    if (!isSpotifyHubOpen) return;
    if (isSpotifyEnv) {
      if (isSpotifyConnected) {
        void refreshSpotifyPlaylists();
        void refreshSpotifyAlbums();
        void refreshSpotifyRecent();
      }
      return;
    }
    const ctrl = new AbortController();
    const base = resolveBackendBaseUrl();
    setLoadingFeed(true);

    void Promise.all([
      fetch(`${base}/api/music/home-catalog?country=${region}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<HomeCatalogResponse>) : null))
        .catch(() => null),
      youtubeAuthService.getPlaylists().catch(() => []),
      youtubeAuthService.getArtists().catch(() => []),
    ])
      .then(([cat, userPls, userArts]) => {
        if (ctrl.signal.aborted) return;
        setCatalogAlbums(Array.isArray(cat?.featuredAlbums) ? cat.featuredAlbums : []);
        setCatalogSongs(Array.isArray(cat?.topSongs) ? cat.topSongs : []);
        setCatalogArtists(Array.isArray(cat?.featuredArtists) ? cat.featuredArtists : []);
        setYtUserPlaylists(Array.isArray(userPls) ? userPls.slice(0, 12) : []);
        setYtUserArtists(Array.isArray(userArts) ? userArts.slice(0, 14) : []);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingFeed(false);
      });

    return () => ctrl.abort();
  }, [
    isSpotifyHubOpen,
    isSpotifyEnv,
    isSpotifyConnected,
    region,
    refreshSpotifyPlaylists,
    refreshSpotifyAlbums,
    refreshSpotifyRecent,
  ]);

  // Reproducir cualquier Track reconocido (resolviendo youtubeId si viene de iTunes/Charts)
  const playResolvedTrack = useCallback(
    async (t: Track) => {
      setSpotifyHubOpen(false);
      if (t.spotifyUri && isSpotifyConnected) {
        void playUri(t.spotifyUri, undefined, undefined, { track: t });
        return;
      }
      if (t.youtubeId) {
        void loadYouTubeTrack(t.youtubeId, {
          title: t.title,
          artist: t.artist,
          thumbnail: t.coverUrl,
        });
        return;
      }
      const ytId = await resolveYouTubeIdForTrack(t.artist, t.title);
      if (ytId) {
        void loadYouTubeTrack(ytId, {
          title: t.title,
          artist: t.artist,
          thumbnail: t.coverUrl,
        });
        void fetchSimilarTracksForSeed({ youtubeId: ytId, title: t.title, artist: t.artist }).then(
          (sim) => {
            if (sim.length > 0) setQueue([{ ...t, id: `yt_${ytId}`, youtubeId: ytId }, ...sim]);
          }
        );
      } else {
        playTrack(t);
      }
    },
    [isSpotifyConnected, loadYouTubeTrack, playTrack, playUri, setQueue, setSpotifyHubOpen]
  );

  // Abrir álbum oficial con su tracklist 1..N desde `/api/music/album`
  const openOfficialAlbum = useCallback((alb: HomeCatalogAlbum) => {
    setActiveArtist(null);
    setActiveSpotifyPlaylistId(null);
    setActiveSpotifyAlbumId(null);
    setActiveEntity({
      kind: 'album',
      title: alb.title,
      subtitle: [alb.artist, alb.year].filter(Boolean).join(' · '),
      coverUrl: alb.coverUrl,
      tracks: [],
      loading: true,
    });
    const params = new URLSearchParams({
      collectionId: alb.collectionId || '',
      artist: alb.artist,
      title: alb.title,
    });
    void fetch(`${resolveBackendBaseUrl()}/api/music/album?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            tracks?: Array<{
              id: string;
              title: string;
              artist: string;
              duration?: number;
              coverUrl?: string;
            }>;
          } | null
        ) => {
          const rows = Array.isArray(data?.tracks) ? data.tracks : [];
          const mapped: Track[] = rows.map((row) => ({
            id: row.id,
            sourceType: 'youtube',
            title: row.title,
            artist: row.artist || alb.artist,
            duration: Number(row.duration) || 0,
            coverUrl: row.coverUrl || alb.coverUrl,
            addedAt: Date.now(),
          }));
          setActiveEntity((prev) =>
            prev && prev.title === alb.title ? { ...prev, tracks: mapped, loading: false } : prev
          );
        }
      )
      .catch(() => {
        setActiveEntity((prev) => (prev ? { ...prev, loading: false } : prev));
      });
  }, []);

  const openArtistDetail = useCallback((artistName: string, coverUrl?: string) => {
    if (!artistName) return;
    setActiveEntity(null);
    setActiveArtist({ name: artistName, coverUrl });
  }, []);

  // 1. Álbumes destacados reales
  const popularAlbumsShelf = useMemo<ShelfItem[]>(() => {
    if (isSpotifyEnv) {
      return spotifyAlbums.slice(0, 14).map((alb) => ({
        id: `sp-alb-${alb.id}`,
        title: alb.name,
        subtitle: alb.artist,
        coverUrl: alb.coverUrl,
        onPlay: () => {
          setActiveArtist(null);
          setActiveSpotifyPlaylistId(null);
          setActiveSpotifyAlbumId(alb.id);
          setActiveEntity({
            kind: 'album',
            title: alb.name,
            subtitle: `${alb.artist} · Álbum de Spotify`,
            contextUri: `spotify:album:${alb.id}`,
            coverUrl: alb.coverUrl || undefined,
            tracks: [],
            loading: true,
          });
          void selectSpotifyAlbum(alb.id);
        },
      }));
    }
    return catalogAlbums.map((alb) => ({
      id: alb.id,
      title: alb.title,
      subtitle: alb.artist,
      coverUrl: alb.coverUrl,
      explicit: alb.explicit,
      onPlay: () => openOfficialAlbum(alb),
    }));
  }, [isSpotifyEnv, spotifyAlbums, catalogAlbums, selectSpotifyAlbum, openOfficialAlbum]);

  // 2. Escuchando ahora mismo (cuadrícula 3×3 con las 9 canciones top reconocidas o recientes de Spotify)
  const listeningNowTracks = useMemo<Track[]>(() => {
    if (isSpotifyEnv) {
      if (spotifyRecentTracks.length > 0) {
        return spotifyRecentTracks.slice(0, 9);
      }
      return playbackHistoryService
        .getAll()
        .slice(0, 9)
        .map((e) => e.track);
    }
    return catalogSongs.slice(0, 9).map((s) => ({
      id: s.id,
      youtubeId: s.youtubeId || undefined,
      sourceType: 'youtube',
      title: s.title,
      artist: s.artist,
      duration: Number(s.duration) || 0,
      coverUrl: s.coverUrl,
      addedAt: Date.now(),
    }));
  }, [isSpotifyEnv, catalogSongs, spotifyRecentTracks]);

  // 3. Vuelve a escuchar (historial real + pista actual en vivo deduplicada)
  const recentShelf = useMemo<ShelfItem[]>(() => {
    if (!isSpotifyHubOpen) return [];
    const seen = new Set<string>();
    const out: ShelfItem[] = [];
    // Si hay una canción activa en la plataforma actual, mostrarla primero en tiempo real
    if (
      currentTrack &&
      ((isSpotifyEnv && currentTrack.sourceType === 'spotify') ||
        (!isSpotifyEnv && currentTrack.sourceType !== 'spotify'))
    ) {
      const liveKey = currentTrack.spotifyUri || currentTrack.id;
      seen.add(liveKey);
      out.push({
        id: `rec-live-${liveKey}`,
        title: currentTrack.title,
        subtitle: `Escuchando ahora · ${currentTrack.artist}`,
        coverUrl:
          currentTrack.coverUrl ||
          (currentTrack.youtubeId
            ? `https://i.ytimg.com/vi/${currentTrack.youtubeId}/hqdefault.jpg`
            : undefined),
        onPlay: () => void playResolvedTrack(currentTrack),
      });
    }
    if (isSpotifyEnv) {
      for (const tr of spotifyRecentTracks) {
        const key = tr.spotifyUri || tr.id;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: `rec-sp-${key}`,
          title: tr.title,
          subtitle: tr.artist,
          coverUrl: tr.coverUrl || undefined,
          onPlay: () => void playResolvedTrack(tr),
        });
        if (out.length >= 12) break;
      }
      return out;
    }
    for (const entry of playbackHistoryService.getAll()) {
      if (seen.has(entry.track.id)) continue;
      seen.add(entry.track.id);
      out.push({
        id: `rec-${entry.track.id}`,
        title: entry.track.title,
        subtitle: entry.track.artist,
        coverUrl:
          entry.track.coverUrl ||
          (entry.track.youtubeId
            ? `https://i.ytimg.com/vi/${entry.track.youtubeId}/hqdefault.jpg`
            : undefined),
        onPlay: () => void playResolvedTrack(entry.track),
      });
      if (out.length >= 12) break;
    }
    return out;
  }, [isSpotifyHubOpen, isSpotifyEnv, currentTrack, spotifyRecentTracks, playResolvedTrack]);

  // 4. Más escuchado en el momento (pistas #10..#22 del Top Charts — 0 duplicados con Escuchando ahora mismo)
  const moreTopShelf = useMemo<ShelfItem[]>(() => {
    if (isSpotifyEnv) return [];
    return catalogSongs.slice(9, 22).map((s) => ({
      id: `top-more-${s.id}`,
      title: s.title,
      subtitle: s.artist,
      coverUrl: s.coverUrl,
      explicit: s.explicit,
      onPlay: () =>
        void playResolvedTrack({
          id: s.id,
          youtubeId: s.youtubeId || undefined,
          sourceType: 'youtube',
          title: s.title,
          artist: s.artist,
          duration: Number(s.duration) || 0,
          coverUrl: s.coverUrl,
          addedAt: Date.now(),
        }),
    }));
  }, [isSpotifyEnv, catalogSongs, playResolvedTrack]);

  // 5. Artistas destacados (tus artistas escuchados + YouTube Music + Top Charts)
  const artistsShelf = useMemo<ShelfItem[]>(() => {
    const seen = new Set<string>();
    const out: ShelfItem[] = [];
    if (!isSpotifyEnv) {
      // Primero artistas del historial del usuario (personalización real)
      for (const entry of playbackHistoryService.getAll()) {
        const name = (entry.track.artist || '').split(/,|&|\bfeat\.?\b/i)[0]?.trim();
        const key = name.toLowerCase();
        if (!name || name === 'YouTube' || seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: `hist-art-${key}`,
          title: name,
          subtitle: 'De tu historial',
          coverUrl: entry.track.coverUrl,
          circular: true,
          onPlay: () => openArtistDetail(name, entry.track.coverUrl),
        });
        if (out.length >= 6) break;
      }
      for (const a of ytUserArtists) {
        const key = a.name.toLowerCase().trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: `yt-art-${a.id}`,
          title: a.name,
          subtitle: a.subtitle || 'Artista',
          coverUrl: a.imageUrl,
          circular: true,
          onPlay: () => openArtistDetail(a.name, a.imageUrl),
        });
      }
      for (const a of catalogArtists) {
        const key = a.name.toLowerCase().trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: `cat-art-${key}`,
          title: a.name,
          subtitle: 'Artista destacado',
          coverUrl: a.coverUrl,
          circular: true,
          onPlay: () => openArtistDetail(a.name, a.coverUrl),
        });
        if (out.length >= 14) break;
      }
      return out;
    }

    // Orden oficial de Spotify: 1) Artistas seguidos en tu biblioteca, 2) Top Artists, 3) Recientes, 4) Álbumes
    for (const a of spotifyHomeFeed?.followedArtists || []) {
      const name = a.name?.trim();
      const key = name?.toLowerCase();
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: `sp-fol-art-${a.id || key}`,
        title: name,
        subtitle: a.genres?.[0] ? `Siguiendo · ${a.genres[0]}` : 'Siguiendo en Spotify',
        coverUrl: a.coverUrl || undefined,
        circular: true,
        onPlay: () => openArtistDetail(name, a.coverUrl),
      });
      if (out.length >= 20) break;
    }
    for (const a of spotifyHomeFeed?.topArtists || []) {
      const name = a.name?.trim();
      const key = name?.toLowerCase();
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: `sp-top-lib-art-${a.id || key}`,
        title: name,
        subtitle: a.genres?.[0] || 'Artista en Spotify',
        coverUrl: a.coverUrl || undefined,
        circular: true,
        onPlay: () => openArtistDetail(name, a.coverUrl),
      });
      if (out.length >= 20) break;
    }
    for (const tr of spotifyRecentTracks) {
      const name = (tr.artist || '').split(/,|&|\bfeat\.?\b/i)[0]?.trim();
      const key = name?.toLowerCase();
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: `sp-rec-art-${key}`,
        title: name,
        subtitle: 'Escuchado en Spotify',
        coverUrl: tr.coverUrl,
        circular: true,
        onPlay: () => openArtistDetail(name, tr.coverUrl),
      });
      if (out.length >= 20) break;
    }
    for (const alb of spotifyAlbums) {
      const name = alb.artist?.split(/,|&|\bfeat\.?\b/i)[0]?.trim();
      const key = name?.toLowerCase();
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: `sp-art-${key}`,
        title: name,
        subtitle: 'De tus álbumes',
        coverUrl: alb.coverUrl,
        circular: true,
        onPlay: () => openArtistDetail(name, alb.coverUrl),
      });
      if (out.length >= 20) break;
    }
    return out;
  }, [isSpotifyEnv, ytUserArtists, catalogArtists, spotifyHomeFeed, spotifyAlbums, spotifyRecentTracks, openArtistDetail]);

  // 6. Tus Playlists guardadas (YouTube Music / Spotify / Locales)
  // Cargar feed completo estilo Square con caché instantánea (0 ms al reabrir My Wave / Inicio)
  // y revalidación silenciosa en segundo plano sin vaciar ni bloquear artistas/álbumes/playlists.
  useEffect(() => {
    if (!isSpotifyHubOpen || !isSpotifyEnv || !isSpotifyConnected) return;
    let cancelled = false;
    const hasWarmCache = Boolean(cachedSpotifyHomeFeedSnapshot);
    const cacheAge = Date.now() - cachedSpotifyHomeFeedAt;
    const contextChanged = Boolean(
      spotifyContextUri && spotifyContextUri !== cachedSpotifyHomeFeedContextUri
    );
    if (hasWarmCache && !contextChanged && cacheAge < 90_000) {
      if (!spotifyHomeFeed) setSpotifyHomeFeed(cachedSpotifyHomeFeedSnapshot);
      return;
    }
    if (!hasWarmCache) {
      setLoadingSpotifyHomeFeed(true);
    }
    const params = new URLSearchParams();
    if (spotifyContextUri) {
      params.set('contextUri', spotifyContextUri);
    }
    if (spotifyContextName) {
      params.set('contextName', spotifyContextName);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    void spotifyFetch(`/home-feed${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: SpotifyHomeFeedSnapshot | null) => {
        if (!cancelled && json) {
          cachedSpotifyHomeFeedSnapshot = json;
          cachedSpotifyHomeFeedAt = Date.now();
          cachedSpotifyHomeFeedContextUri = spotifyContextUri || json.liveContextUri || null;
          setSpotifyHomeFeed(json);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingSpotifyHomeFeed(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isSpotifyHubOpen,
    isSpotifyEnv,
    isSpotifyConnected,
    spotifyContextUri,
    spotifyContextName,
  ]);

  // Cargar datos de la pestaña Wrapped en tiempo real (re-sincroniza cuando cambia la playlist activa en Spotify)
  useEffect(() => {
    if (!isSpotifyHubOpen || !isSpotifyEnv || !isSpotifyConnected || spotifyHomeTab !== 'wrapped') return;
    let cancelled = false;
    setLoadingWrappedTab(true);
    void spotifyFetch('/wrapped?range=long_term')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        if (typeof json.year === 'number') setWrappedYear(json.year);
        if (Array.isArray(json.topTracks)) setWrappedTopTracks(json.topTracks);
        if (Array.isArray(json.personalWrappedPlaylists)) {
          setWrappedPersonalPlaylists(json.personalWrappedPlaylists);
        }
        if (Array.isArray(json.wrappedPlaylists)) {
          setWrappedEditorialPlaylists(json.wrappedPlaylists);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingWrappedTab(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSpotifyHubOpen, isSpotifyEnv, isSpotifyConnected, spotifyHomeTab, spotifyContextUri]);

  const openSpotifyPlaylistById = useCallback(
    (pl: { id: string; name: string; description?: string; coverUrl?: string }) => {
      setActiveArtist(null);
      setActiveSpotifyAlbumId(null);
      setActiveSpotifyPlaylistId(pl.id);
      setActiveEntity({
        kind: 'playlist',
        title: pl.name,
        subtitle: pl.description || 'Playlist de Spotify',
        contextUri: `spotify:playlist:${pl.id}`,
        coverUrl: pl.coverUrl || undefined,
        tracks: [],
        loading: true,
      });
      void selectSpotifyPlaylist(pl.id);
    },
    [selectSpotifyPlaylist]
  );

  // "Tus canciones más escuchadas" (playlists personales de Wrapped de la cuenta del usuario)
  const spotifyYourTopSongsShelf = useMemo<ShelfItem[]>(() => {
    const items: ShelfItem[] = wrappedPersonalPlaylists.map((pl) => ({
      id: `sp-wrap-pers-${pl.id}`,
      title: pl.name,
      subtitle: pl.description || 'Las canciones que más has escuchado',
      coverUrl: pl.coverUrl || undefined,
      onPlay: () => openSpotifyPlaylistById(pl),
    }));

    // Si la cuenta no tiene guardada la playlist oficial "Tus canciones más escuchadas", mostrar la generada de sus top tracks personales
    if (items.length === 0) {
      const topList = wrappedTopTracks.length > 0 ? wrappedTopTracks : spotifyHomeFeed?.madeForYou || [];
      if (topList.length > 0) {
        items.push({
          id: `sp-wrap-top-${wrappedYear}`,
          title: `Tus canciones más escuchadas ${wrappedYear}`,
          subtitle: 'Las canciones que más has escuchado',
          coverUrl: topList[0]?.coverUrl || undefined,
          onPlay: () => {
            setActiveArtist(null);
            setActiveSpotifyPlaylistId(null);
            setActiveSpotifyAlbumId(null);
            setActiveEntity({
              kind: 'playlist',
              title: `Tus canciones más escuchadas ${wrappedYear}`,
              subtitle: 'Las canciones que más has escuchado',
              coverUrl: topList[0]?.coverUrl || undefined,
              tracks: topList,
              loading: false,
            });
          },
        });
      }
    }
    return items;
  }, [wrappedPersonalPlaylists, wrappedTopTracks, spotifyHomeFeed, wrappedYear, openSpotifyPlaylistById]);

  // "Playlists de Wrapped <año>" (Top Tracks of <año> Global, Top Canciones <país>, etc.)
  const spotifyWrappedEditorialShelf = useMemo<ShelfItem[]>(() => {
    return wrappedEditorialPlaylists.map((pl) => ({
      id: `sp-wrap-ed-${pl.id}`,
      title: pl.name,
      subtitle: pl.total ? `${pl.total} canciones · Spotify` : `Wrapped ${wrappedYear}`,
      coverUrl: pl.coverUrl || undefined,
      onPlay: () => openSpotifyPlaylistById(pl),
    }));
  }, [wrappedEditorialPlaylists, wrappedYear, openSpotifyPlaylistById]);

  const openSpotifyAlbumItem = useCallback(
    (alb: { id: string; name: string; artist: string; coverUrl?: string }) => {
      setActiveArtist(null);
      setActiveSpotifyPlaylistId(null);
      setActiveSpotifyAlbumId(alb.id);
      setActiveEntity({
        kind: 'album',
        title: alb.name,
        subtitle: `${alb.artist} · Álbum de Spotify`,
        contextUri: `spotify:album:${alb.id}`,
        coverUrl: alb.coverUrl || undefined,
        tracks: [],
        loading: true,
      });
      void selectSpotifyAlbum(alb.id);
    },
    [selectSpotifyAlbum]
  );

  const spotifyTopArtistsShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.topArtists?.length) return [];
    return spotifyHomeFeed.topArtists.map((a) => ({
      id: `sp-top-art-${a.id}`,
      title: a.name,
      subtitle: a.genres?.[0] || 'Artista más escuchado',
      coverUrl: a.coverUrl || undefined,
      isArtist: true,
      onPlay: () => setActiveArtist({ name: a.name, coverUrl: a.coverUrl || undefined }),
    }));
  }, [spotifyHomeFeed]);

  const spotifyNewReleasesShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.newReleases?.length) return [];
    return spotifyHomeFeed.newReleases.map((alb) => ({
      id: `sp-new-${alb.id}`,
      title: alb.name,
      subtitle: alb.artist || 'Novedad Spotify',
      coverUrl: alb.coverUrl || undefined,
      onPlay: () => openSpotifyAlbumItem(alb),
    }));
  }, [spotifyHomeFeed, openSpotifyAlbumItem]);

  const spotifyLikedAlbumsShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.likedAlbums?.length) return [];
    return spotifyHomeFeed.likedAlbums.map((alb) => ({
      id: `sp-liked-alb-${alb.id}`,
      title: alb.name,
      subtitle: alb.artist || 'Álbum con canciones que te gustan',
      coverUrl: alb.coverUrl || undefined,
      onPlay: () => openSpotifyAlbumItem(alb),
    }));
  }, [spotifyHomeFeed, openSpotifyAlbumItem]);

  const spotifyMadeForYouShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.madeForYou?.length) return [];
    return spotifyHomeFeed.madeForYou.map((t, idx) => ({
      id: `sp-mfy-${t.spotifyUri || t.id}-${idx}`,
      title: t.title,
      subtitle: t.artist,
      coverUrl: t.coverUrl || undefined,
      onPlay: () => {
        if (t.spotifyUri) {
          const uris = spotifyHomeFeed.madeForYou
            .map((x) => x.spotifyUri)
            .filter((u): u is string => Boolean(u));
          void playUri(t.spotifyUri, null, uris, { track: t });
        }
      },
    }));
  }, [spotifyHomeFeed, playUri]);

  const spotifyMoreLikeShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.moreLikeTopArtist?.length) return [];
    return spotifyHomeFeed.moreLikeTopArtist.map((t, idx) => ({
      id: `sp-morelike-${t.spotifyUri || t.id}-${idx}`,
      title: t.title,
      subtitle: t.artist,
      coverUrl: t.coverUrl || undefined,
      onPlay: () => {
        if (t.spotifyUri) {
          const uris = spotifyHomeFeed.moreLikeTopArtist
            .map((x) => x.spotifyUri)
            .filter((u): u is string => Boolean(u));
          void playUri(t.spotifyUri, null, uris, { track: t });
        }
      },
    }));
  }, [spotifyHomeFeed, playUri]);

  const spotifyPodcastsShelf = useMemo<ShelfItem[]>(() => {
    if (!spotifyHomeFeed?.podcasts?.length) return [];
    return spotifyHomeFeed.podcasts.map((p) => ({
      id: `sp-pod-${p.id}`,
      title: p.name,
      subtitle: p.totalEpisodes ? `${p.publisher} · ${p.totalEpisodes} episodios` : p.publisher,
      coverUrl: p.coverUrl || undefined,
      onPlay: () => {
        if (p.spotifyUri) {
          void playUri(p.spotifyUri, p.spotifyUri);
        }
      },
    }));
  }, [spotifyHomeFeed, playUri]);

  const playlistsShelf = useMemo<ShelfItem[]>(() => {
    if (isSpotifyEnv) {
      const seenIds = new Set<string>();
      const merged: ShelfItem[] = [];
      const activeLiveUri = spotifyContextUri || spotifyHomeFeed?.liveContextUri || null;

      // 0) Contexto activo en tiempo real (playlist, álbum o "Tus me gusta") — visible siempre al inicio
      const liveCtx = spotifyHomeFeed?.liveContext;
      const livePlMatch = activeLiveUri?.match(/^spotify:(?:user:[^:]+:)?playlist:([a-zA-Z0-9_-]+)$/);
      const liveAlbMatch = activeLiveUri?.match(/^spotify:(?:user:[^:]+:)?album:([a-zA-Z0-9_-]+)$/);
      const liveIsCollection = Boolean(activeLiveUri && /:collection$/i.test(activeLiveUri));
      const nowPlayingSubtitle =
        currentTrack?.sourceType === 'spotify'
          ? `Escuchando ahora · ${currentTrack.title}`
          : 'Escuchando ahora · Spotify';

      if (livePlMatch || liveCtx?.type === 'playlist') {
        const liveId = livePlMatch?.[1] || liveCtx?.id || '';
        if (liveId) {
          const fromFeed = (spotifyHomeFeed?.recentContextPlaylists || []).find((p) => p.id === liveId);
          const fromLibrary = spotifyPlaylists.find((p) => p.id === liveId);
          const resolvedName =
            liveCtx?.name || fromFeed?.name || fromLibrary?.name || spotifyContextName || 'Playlist de Spotify';
          const resolvedCover =
            liveCtx?.coverUrl ||
            fromFeed?.coverUrl ||
            fromLibrary?.coverUrl ||
            (currentTrack?.sourceType === 'spotify' ? currentTrack.coverUrl : '') ||
            undefined;
          seenIds.add(liveId);
          merged.push({
            id: `sp-live-now-${liveId}`,
            title: resolvedName,
            subtitle: nowPlayingSubtitle,
            coverUrl: resolvedCover,
            onPlay: () =>
              openSpotifyPlaylistById({
                id: liveId,
                name: resolvedName,
                description: fromFeed?.description || 'Escuchando ahora en Spotify',
                coverUrl: resolvedCover,
              }),
          });
        }
      } else if (liveAlbMatch || liveCtx?.type === 'album') {
        const albId = liveAlbMatch?.[1] || liveCtx?.id || '';
        if (albId) {
          const resolvedName =
            liveCtx?.name || spotifyContextName || currentTrack?.album || 'Álbum de Spotify';
          const resolvedCover =
            liveCtx?.coverUrl ||
            (currentTrack?.sourceType === 'spotify' ? currentTrack.coverUrl : '') ||
            undefined;
          const resolvedArtist = liveCtx?.artist || currentTrack?.artist || 'Spotify';
          merged.push({
            id: `sp-live-alb-${albId}`,
            title: resolvedName,
            subtitle: nowPlayingSubtitle,
            coverUrl: resolvedCover,
            onPlay: () => {
              setActiveArtist(null);
              setActiveSpotifyPlaylistId(null);
              setActiveSpotifyAlbumId(albId);
              setActiveEntity({
                kind: 'album',
                title: resolvedName,
                subtitle: `${resolvedArtist} · Spotify`,
                contextUri: `spotify:album:${albId}`,
                coverUrl: resolvedCover,
                tracks: [],
                loading: true,
              });
              void selectSpotifyAlbum(albId);
            },
          });
        }
      } else if (liveIsCollection || liveCtx?.type === 'collection') {
        const resolvedCover =
          liveCtx?.coverUrl ||
          (currentTrack?.sourceType === 'spotify' ? currentTrack.coverUrl : '') ||
          undefined;
        merged.push({
          id: 'sp-live-liked',
          title: 'Tus me gusta',
          subtitle: nowPlayingSubtitle,
          coverUrl: resolvedCover,
          onPlay: () => {
            if (spotifyHomeFeed?.madeForYou?.length) {
              setActiveArtist(null);
              setActiveSpotifyPlaylistId(null);
              setActiveSpotifyAlbumId(null);
              setActiveEntity({
                kind: 'playlist',
                title: 'Tus me gusta',
                subtitle: 'Canciones guardadas en Spotify',
                coverUrl: resolvedCover,
                tracks: spotifyHomeFeed.madeForYou,
                loading: false,
              });
            }
          },
        });
      }

      // 1) Resto de tus playlists guardadas en el ORDEN EXACTO de Spotify (/me/playlists)
      for (const pl of spotifyPlaylists.slice(0, 30)) {
        if (!pl?.id || seenIds.has(pl.id)) continue;
        seenIds.add(pl.id);
        merged.push({
          id: `sp-pl-${pl.id}`,
          title: pl.name,
          subtitle: pl.total ? `${pl.total} canciones · Spotify` : 'Playlist de Spotify',
          coverUrl: pl.coverUrl || undefined,
          onPlay: () => openSpotifyPlaylistById(pl),
        });
      }

      // 2) Otras playlists recientes no guardadas (ej. editoriales/algorítmicas escuchadas recientemente)
      for (const pl of spotifyHomeFeed?.recentContextPlaylists || []) {
        if (!pl?.id || seenIds.has(pl.id)) continue;
        seenIds.add(pl.id);
        merged.push({
          id: `sp-rec-pl-${pl.id}`,
          title: pl.name,
          subtitle: pl.total ? `${pl.total} canciones · Reciente` : 'Reciente en Spotify',
          coverUrl: pl.coverUrl || undefined,
          onPlay: () => openSpotifyPlaylistById(pl),
        });
      }
      return merged;
    }
    const items: ShelfItem[] = [];
    for (const pl of ytUserPlaylists) {
      items.push({
        id: `yt-pl-${pl.id}`,
        title: pl.title,
        subtitle: pl.total ? `${pl.total} canciones` : pl.owner || 'YouTube Music',
        coverUrl: pl.coverUrl,
        onPlay: () => {
          setActiveArtist(null);
          setActiveSpotifyPlaylistId(null);
          setActiveEntity({
            kind: 'playlist',
            title: pl.title,
            subtitle: pl.owner || 'YouTube Music',
            coverUrl: pl.coverUrl,
            tracks: [],
            loading: true,
          });
          void youtubeAuthService.getPlaylistTracks(pl.id).then((tracks) => {
            setActiveEntity((prev) =>
              prev && prev.title === pl.title ? { ...prev, tracks, loading: false } : prev
            );
          });
        },
      });
    }
    for (const pl of playlists) {
      const cover = pl.tracks.find((t) => t.coverUrl)?.coverUrl;
      items.push({
        id: `local-pl-${pl.id}`,
        title: pl.name,
        subtitle: `${pl.tracks.length} pistas`,
        coverUrl: cover,
        onPlay: () => {
          setActiveArtist(null);
          setActiveEntity({
            kind: 'playlist',
            title: pl.name,
            subtitle: 'Playlist guardada',
            coverUrl: cover,
            tracks: pl.tracks,
            loading: false,
          });
        },
      });
    }
    return items.slice(0, 14);
  }, [
    isSpotifyEnv,
    spotifyPlaylists,
    spotifyHomeFeed,
    spotifyContextUri,
    spotifyContextName,
    currentTrack,
    openSpotifyPlaylistById,
    ytUserPlaylists,
    playlists,
    playUri,
    setSpotifyHubOpen,
  ]);

  if (!isSpotifyHubOpen) return null;

  const handleWavePlay = () => {
    if (isPlaying) {
      if (isSpotifyEnv && isSpotifyConnected) void spotifyToggle();
      else void togglePlayPause();
      return;
    }
    if (!isSpotifyEnv && listeningNowTracks[0]) {
      void playResolvedTrack(listeningNowTracks[0]);
      return;
    }
    const first = playlistsShelf[0] || popularAlbumsShelf[0] || recentShelf[0];
    if (first) first.onPlay();
  };

  return (
    <section
      role={isLiquidSurface ? 'dialog' : undefined}
      aria-label={isLiquidSurface ? 'Catálogo Liquid Glass' : 'Inicio y Catálogo Liner'}
      className={
        isLiquidSurface
          ? 'liner-page-enter liner-main-view ios-glass-sheet aura-liquid-surface fixed top-[68px] left-[12px] right-[12px] bottom-[96px] z-[64] rounded-[26px] overflow-y-auto overflow-x-hidden liquid-glass-scrollbar text-white select-none pointer-events-auto'
          : 'liner-page-enter liner-main-view liner-chrome-surface fixed top-[6px] left-[68px] right-[6px] bottom-[78px] z-[58] rounded-[14px] bg-[#0a0a0a] overflow-y-auto overflow-x-hidden text-white select-none pointer-events-auto'
      }
    >
      {!isLiquidSurface && <LinerCoverBackdrop variant="surface" />}
      {/* MyWaveBackdrop 1:1 de Liner */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[500px] overflow-hidden"
        style={{
          maskImage:
            'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.68) 38%, rgba(0,0,0,0.2) 70%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.68) 38%, rgba(0,0,0,0.2) 70%, transparent 100%)',
        }}
      >
        <div className="h-full w-full scale-[1.06] blur-[22px] opacity-50">
          <div
            className="h-full w-full transition-colors duration-300"
            style={{
              backgroundColor: 'var(--liner-accent-brand, #dcf4ca)',
              maskImage: 'url(/liner-wave-backdrop.png)',
              WebkitMaskImage: 'url(/liner-wave-backdrop.png)',
              maskSize: 'cover',
              WebkitMaskSize: 'cover',
              maskPosition: 'top center',
              WebkitMaskPosition: 'top center',
              maskRepeat: 'no-repeat',
              WebkitMaskRepeat: 'no-repeat',
            }}
          />
        </div>
      </div>

      {/* Botón volver al escenario */}
      <button
        type="button"
        onClick={() => setSpotifyHubOpen(false)}
        aria-label="Volver al reproductor"
        title="Volver a Portada y Letras"
        className={`sticky top-3 float-right ${
          !isLiquidSurface && hasFramelessWindowControls() ? 'mr-[108px]' : 'mr-4'
        } z-20 h-8 px-2.5 rounded-[8px] bg-black/55 hover:bg-white/[0.14] inline-flex items-center gap-1.5 text-[12px] font-medium text-white/75 hover:text-white cursor-pointer`}
      >
        <Disc3 className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Reproductor</span>
        <X className="w-3.5 h-3.5" />
      </button>

      <div className="relative z-10 w-full pb-[40px]">
        {activeArtist ? (
          <LinerArtistPage
            artistName={activeArtist.name}
            initialCover={activeArtist.coverUrl}
            onBack={() => setActiveArtist(null)}
            onNavigateArtist={(nextName, nextCover) =>
              setActiveArtist({ name: nextName, coverUrl: nextCover })
            }
          />
        ) : resolvedActiveEntity ? (
          <LinerEntityDetailView
            entity={resolvedActiveEntity}
            onBack={() => {
              setActiveSpotifyPlaylistId(null);
              setActiveSpotifyAlbumId(null);
              setActiveEntity(null);
            }}
          />
        ) : (
          <>
            {/* MyWaveHero 1:1 + WaveGlyph + selector de región de Charts */}
            <div className="px-[24px] pt-[24px] pb-[10px] flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col items-start">
                <h1 className="m-0 flex flex-col items-start font-[800] tracking-[-0.025em] leading-[0.92]">
                  <span className="text-[42px] sm:text-[48px] text-white">My</span>
                  <span
                    className="text-[64px] sm:text-[78px]"
                    style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                  >
                    Wave
                  </span>
                </h1>

                <div className="mt-[20px] flex flex-wrap items-center gap-[8px]">
                  <button
                    type="button"
                    onClick={handleWavePlay}
                    className="h-[40px] min-w-[124px] px-[22px] rounded-[10px] text-[14px] font-[600] inline-flex items-center justify-center gap-[7px] hover:opacity-90 active:scale-[0.97] transition-all cursor-pointer"
                    style={{
                      backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                      color: 'var(--liner-btn-primary-text, #10140d)',
                    }}
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-4 h-4 fill-current" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        <span>Play</span>
                      </>
                    )}
                  </button>

                  {!isSpotifyEnv && (
                    <button
                      type="button"
                      onClick={() => setWaveConfigOpen((v) => !v)}
                      aria-pressed={waveConfigOpen}
                      title="Elegir región de Charts y Álbumes"
                      className={`h-[40px] w-[42px] rounded-[10px] inline-flex items-center justify-center transition-colors cursor-pointer ${
                        waveConfigOpen
                          ? 'bg-white/[0.18] text-white'
                          : 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                    </button>
                  )}

                  {/* Selector de entorno minimalista con iconos oficiales (Spotify / YouTube) */}
                  <button
                    type="button"
                    onClick={() => triggerPlatformSwitch(isSpotifyEnv ? 'youtube' : 'spotify')}
                    title={
                      isSpotifyEnv
                        ? 'Catálogo activo: Spotify · Pulsa para cambiar a YouTube Music'
                        : 'Catálogo activo: YouTube Music · Pulsa para cambiar a Spotify'
                    }
                    className="h-[38px] px-3.5 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-[12.5px] font-[500] text-white/90 inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {isSpotifyEnv ? (
                      <svg viewBox="0 0 24 24" className="w-[15px] h-[15px] shrink-0" aria-hidden="true">
                        <path
                          fill="#1DB954"
                          d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.58 14.43a.62.62 0 0 1-.86.21c-2.36-1.44-5.33-1.77-8.83-.97a.62.62 0 1 1-.28-1.22c3.83-.87 7.11-.5 9.76 1.12.29.18.39.56.21.86Zm1.22-2.72a.78.78 0 0 1-1.07.26c-2.7-1.66-6.82-2.14-10.02-1.17a.78.78 0 1 1-.45-1.5c3.65-1.11 8.19-.57 11.28 1.33.37.23.49.71.26 1.08Zm.11-2.84C14.67 8.95 9.33 8.77 6.24 9.71a.94.94 0 1 1-.55-1.8c3.55-1.08 9.45-.87 13.18 1.34a.94.94 0 0 1-.96 1.62Z"
                        />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 24 24" className="w-[15px] h-[15px] shrink-0" aria-hidden="true">
                        <path
                          fill="#FF0033"
                          d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.4-1.9.5-3.8.5-5.8s-.1-3.9-.5-5.8Z"
                        />
                        <path fill="#FFFFFF" d="M9.75 15.5v-7L15.8 12l-6.05 3.5Z" />
                      </svg>
                    )}
                    <span>{isSpotifyEnv ? 'Spotify' : 'YouTube'}</span>
                  </button>

                  {isSpotifyConnected && isSpotifyEnv && (
                    <button
                      type="button"
                      onClick={() => void playSpotifyDJ()}
                      title="Iniciar DJ Livi en Spotify"
                      className="h-[38px] px-3.5 rounded-[10px] bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-[12.5px] font-[500] text-white/90 inline-flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <svg viewBox="0 0 24 24" className="w-[14px] h-[14px] shrink-0 text-white/80" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M4 10v4" />
                        <path d="M8 7v10" />
                        <path d="M12 4v16" />
                        <path d="M16 7v10" />
                        <path d="M20 10v4" />
                      </svg>
                      <span>DJ Livi</span>
                    </button>
                  )}
                </div>

                {/* Barra superior estilo Square para Spotify: Todo · Wrapped · Para ti · Artistas · Pódcasts */}
                {isSpotifyEnv && isSpotifyConnected && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {(
                      [
                        ['all', 'Todo'],
                        ['wrapped', 'Wrapped'],
                        ['for_you', 'Para ti'],
                        ['artists', 'Artistas'],
                        ['podcasts', 'Pódcasts'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSpotifyHomeTab(id)}
                        className={`h-[32px] px-3.5 rounded-full text-[12.5px] font-[500] cursor-pointer transition-colors border ${
                          spotifyHomeTab === id
                            ? 'bg-white text-black border-white'
                            : 'bg-white/[0.06] text-white/80 border-white/[0.08] hover:bg-white/[0.12] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {!isSpotifyEnv && waveConfigOpen && (
                  <div className="liner-page-enter mt-3 flex flex-wrap items-center gap-1.5">
                    {CHART_REGIONS.map((reg) => {
                      const active = region === reg.id;
                      return (
                        <button
                          key={reg.id}
                          type="button"
                          onClick={() => setRegion(reg.id)}
                          className={`h-[32px] px-3 rounded-[9px] text-[12.5px] font-[500] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/[0.16] text-white'
                              : 'bg-white/[0.06] text-white/65 hover:bg-white/[0.11] hover:text-white'
                          }`}
                        >
                          {active && (
                            <Sparkles
                              className="w-3 h-3"
                              style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                            />
                          )}
                          <span>{reg.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="hidden md:flex flex-col items-center shrink-0 pr-4">
                <button
                  type="button"
                  onClick={() => setWaveConfigOpen((v) => !v)}
                  aria-label="Configurar región de Charts"
                  className="w-[300px] h-[178px] bg-transparent border-0 p-0 cursor-pointer"
                >
                  <LinerWaveGlyph playing={isPlaying} />
                </button>
                {!waveHintHidden && !isSpotifyEnv && (
                  <div className="mt-1 inline-flex items-center gap-2 px-3 py-1 rounded-[8px] bg-black/75 border border-white/[0.08] text-[11.5px] text-white/80">
                    <button
                      type="button"
                      onClick={() => setWaveConfigOpen(true)}
                      className="hover:text-white cursor-pointer bg-transparent border-0 p-0 text-inherit"
                    >
                      ¡Nuevo! Clic para configurar
                    </button>
                    <span className="text-white/25">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        setWaveHintHidden(true);
                        try {
                          localStorage.setItem('liner_wave_hint_hidden', '1');
                        } catch {
                          /* noop */
                        }
                      }}
                      className="text-white/50 hover:text-white cursor-pointer bg-transparent border-0 p-0"
                    >
                      Ocultar
                    </button>
                  </div>
                )}
              </div>
            </div>

            {isSpotifyEnv && !isSpotifyConnected ? (
              <div className="mx-[24px] mt-6 rounded-[14px] bg-white/[0.04] p-7 flex flex-col items-start gap-3">
                <h2 className="m-0 text-[20px] font-[700] text-white">Conecta Spotify</h2>
                <p className="m-0 text-[13px] text-white/55 max-w-md">
                  Inicia sesión con Spotify para ver tus álbumes, artistas y playlists guardadas.
                </p>
                <button
                  type="button"
                  onClick={() => void connectSpotify()}
                  className="h-[36px] px-4 rounded-[8px] text-[13px] font-[600] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                    color: 'var(--liner-btn-primary-text, #10140d)',
                  }}
                >
                  Conectar cuenta
                </button>
              </div>
            ) : loadingFeed ? (
              <div className="px-[24px] mt-6 space-y-7">
                <div className="h-7 w-48 rounded-[8px] liner-skeleton" />
                <div className="flex gap-[14px] overflow-hidden">
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <div key={n} className="w-[175px] shrink-0 space-y-2">
                      <div className="w-[175px] h-[175px] rounded-[12px] liner-skeleton" />
                      <div className="h-4 w-3/4 rounded-[6px] liner-skeleton" />
                      <div className="h-3 w-1/2 rounded-[6px] liner-skeleton" />
                    </div>
                  ))}
                </div>
                <div className="h-7 w-56 rounded-[8px] liner-skeleton" />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <div key={n} className="h-[60px] rounded-[10px] liner-skeleton" />
                  ))}
                </div>
              </div>
            ) : isSpotifyEnv ? (
              <>
                {spotifyHomeTab === 'wrapped' ? (
                  <>
                    {/* Banner limpio estilo Square: Your Wrapped <año> */}
                    <div className="mx-[24px] mt-[10px] rounded-[18px] bg-[#14171d] border border-white/[0.08] px-7 py-8 flex flex-col items-center text-center space-y-2.5">
                      <h2 className="m-0 text-[28px] sm:text-[32px] font-[700] tracking-[-0.025em] text-white">
                        Tu Wrapped {wrappedYear}
                      </h2>
                      <p className="m-0 text-[13.5px] text-white/60">
                        Revive tu año en Spotify con tus playlists personales.
                      </p>
                      {spotifyYourTopSongsShelf[0] && (
                        <button
                          type="button"
                          onClick={spotifyYourTopSongsShelf[0].onPlay}
                          className="mt-2 h-[38px] px-6 rounded-full bg-white text-[#0b0c0e] hover:bg-white/90 text-[13px] font-[600] cursor-pointer transition-colors"
                        >
                          Escuchar ahora
                        </button>
                      )}
                    </div>

                    <LinerHorizontalShelf
                      title="Tus canciones más escuchadas"
                      items={spotifyYourTopSongsShelf}
                    />
                    <LinerHorizontalShelf
                      title={`Playlists de Wrapped ${wrappedYear}`}
                      items={spotifyWrappedEditorialShelf}
                    />
                    {!loadingWrappedTab &&
                      spotifyYourTopSongsShelf.length === 0 &&
                      spotifyWrappedEditorialShelf.length === 0 && (
                        <div className="mx-[24px] mt-4 rounded-[14px] bg-white/[0.04] p-8 text-center text-[13.5px] text-white/50">
                          No se encontraron playlists de Wrapped en tu cuenta de Spotify todavía.
                        </div>
                      )}
                  </>
                ) : spotifyHomeTab === 'podcasts' ? (
                  <>
                    <LinerHorizontalShelf
                      title="Tus Podcasts y Programas"
                      items={spotifyPodcastsShelf}
                      marginTop="mt-[10px]"
                    />
                    {!loadingSpotifyHomeFeed && spotifyPodcastsShelf.length === 0 && (
                      <div className="mx-[24px] mt-4 rounded-[14px] bg-white/[0.04] p-8 text-center text-[13.5px] text-white/50">
                        No se encontraron podcasts disponibles en tu región de Spotify.
                      </div>
                    )}
                  </>
                ) : spotifyHomeTab === 'artists' ? (
                  <>
                    <LinerHorizontalShelf
                      title="Artistas más escuchados"
                      items={spotifyTopArtistsShelf.length > 0 ? spotifyTopArtistsShelf : artistsShelf}
                      marginTop="mt-[10px]"
                    />
                    {spotifyHomeFeed?.topArtistName && (
                      <LinerHorizontalShelf
                        title={`Más como ${spotifyHomeFeed.topArtistName}`}
                        items={spotifyMoreLikeShelf}
                      />
                    )}
                    <LinerHorizontalShelf title="Artistas en tu biblioteca" items={artistsShelf} />
                  </>
                ) : (
                  <>
                    {/* Inicio completo estilo Square para Spotify */}
                    <LinerHorizontalShelf
                      title="Tus listas y playlists"
                      items={playlistsShelf}
                      marginTop="mt-[10px]"
                    />
                    <LinerHorizontalShelf
                      title="Artistas más escuchados"
                      items={spotifyTopArtistsShelf.length > 0 ? spotifyTopArtistsShelf : artistsShelf}
                    />
                    <LinerHorizontalShelf
                      title="Especialmente para ti"
                      items={spotifyMadeForYouShelf}
                    />
                    <LinerHorizontalShelf
                      title="Álbumes con canciones que te gustan"
                      items={spotifyLikedAlbumsShelf.length > 0 ? spotifyLikedAlbumsShelf : popularAlbumsShelf}
                    />
                    {spotifyHomeFeed?.topArtistName && (
                      <LinerHorizontalShelf
                        title={`Más como ${spotifyHomeFeed.topArtistName}`}
                        items={spotifyMoreLikeShelf}
                      />
                    )}
                    <LinerHorizontalShelf
                      title="Novedades"
                      items={spotifyNewReleasesShelf}
                    />
                    <LinerHorizontalShelf title="Vuelve a escuchar" items={recentShelf} />
                    <LinerHorizontalShelf title="Podcasts para ti" items={spotifyPodcastsShelf} />
                  </>
                )}
              </>
            ) : (
              <>
                {/* 1. Álbumes destacados reales */}
                <LinerHorizontalShelf
                  title="Álbumes destacados"
                  items={popularAlbumsShelf}
                  marginTop="mt-[10px]"
                />

                {/* 2. Escuchando ahora mismo (Top Charts individuales 3×3) */}
                <LinerListeningNowGrid
                  title="Escuchando ahora mismo"
                  tracks={listeningNowTracks}
                  currentTrackId={currentTrack?.id}
                  isPlaying={isPlaying}
                  favorites={favorites}
                  onPlayTrack={(t) => void playResolvedTrack(t)}
                  onToggleFavorite={(t) => toggleFavorite(t)}
                  onAddToQueue={(t) => addToQueue(t)}
                  onStartMix={(t) => {
                    void fetchSimilarTracksForSeed({
                      youtubeId: t.youtubeId,
                      title: t.title,
                      artist: t.artist,
                    }).then((sim) => {
                      if (sim.length > 0) setQueue([t, ...sim]);
                    });
                  }}
                />

                {/* 3. Vuelve a escuchar (Historial real deduplicado) */}
                <LinerHorizontalShelf title="Vuelve a escuchar" items={recentShelf} />

                {/* 4. Artistas sugeridos y destacados (Avatares circulares 152×152) */}
                <LinerHorizontalShelf title="Artistas destacados" items={artistsShelf} />

                {/* 5. Más escuchado en el momento (pistas #10..#22 del Top Charts) */}
                <LinerHorizontalShelf title="Más escuchado en el momento" items={moreTopShelf} />

                {/* 6. Tus Playlists guardadas */}
                <LinerHorizontalShelf title="Tus Playlists" items={playlistsShelf} />
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
});

LinerExploreView.displayName = 'LinerExploreView';
export default LinerExploreView;
