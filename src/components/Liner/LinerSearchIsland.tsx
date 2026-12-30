import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Clock,
  Film,
  ListMusic,
  Loader2,
  Music,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import {
  useSpotifyPlayer,
  type SpotifyAlbumSummary,
  type SpotifyArtistSummary,
  type SpotifyPlaylistSummary,
} from '../../hooks/useSpotifyPlayer';
import { hasFramelessWindowControls, resolveBackendBaseUrl } from '../../services/desktopBridge';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import {
  youtubeAuthService,
  type YouTubeAlbumSummary,
  type YouTubeArtistSummary,
} from '../../services/youtubeAuthService';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';
import { LinerCoverBackdrop } from './LinerCoverBackdrop';
import { LinerEntityDetailView, type LinerEntityDetail } from './LinerEntityDetailView';
import { openLinerArtistPage } from './LinerArtistPage';
import type { Track } from '../../types/audio';

const LINER_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const LINER_FETCH_TIMEOUT_MS = 6500;
const linerYtSearchCache = new Map<
  string,
  {
    ts: number;
    songs: LinerYtItem[];
    videos: LinerYtItem[];
    albums: YouTubeAlbumSummary[];
    playlists: LinerPlaylistHit[];
    artists: Awaited<ReturnType<typeof youtubeAuthService.searchArtists>>;
  }
>();

function fetchJsonWithTimeout<T>(url: string, parentSignal: AbortSignal, fallback: T): Promise<T> {
  const localCtrl = new AbortController();
  const onAbort = () => localCtrl.abort();
  if (parentSignal.aborted) return Promise.resolve(fallback);
  parentSignal.addEventListener('abort', onAbort, { once: true });
  const tid = window.setTimeout(() => localCtrl.abort(), LINER_FETCH_TIMEOUT_MS);
  return fetch(url, { signal: localCtrl.signal })
    .then((r) => (r.ok ? (r.json() as Promise<T>) : fallback))
    .catch(() => fallback)
    .finally(() => {
      window.clearTimeout(tid);
      parentSignal.removeEventListener('abort', onAbort);
    });
}

type SearchTab = 'all' | 'songs' | 'videos' | 'albums' | 'playlists' | 'artists';

interface LinerYtItem {
  id?: string;
  videoId?: string;
  title: string;
  artist?: string;
  album?: string;
  author?: string;
  channel?: string;
  thumbnail?: string;
  duration?: number;
}

interface LinerPlaylistHit {
  id: string;
  title: string;
  author?: string;
  coverUrl?: string;
}

interface LinerSpItem {
  id: string;
  title: string;
  artist: string;
  coverUrl?: string;
  uri?: string;
  duration?: number;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * LinerSearchIsland — Buscador grande y detallado 1:1 estilo Liner (`SearchPage`)
 * con filtros de Todo, Canciones, Vídeos, Playlists y Artistas, respetando Sidebar y Cola.
 */
export const LinerSearchIsland: React.FC = React.memo(() => {
  const {
    isMiniPlayerOpen,
    setMiniPlayerOpen,
    isSpotifyConnected,
    activeMusicPlatform,
    currentTrack,
    addToQueue,
    setQueue,
  } = usePlayerStore(
    useShallow((s) => ({
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      setMiniPlayerOpen: s.setMiniPlayerOpen,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      currentTrack: s.currentTrack,
      addToQueue: s.addToQueue,
      setQueue: s.setQueue,
    }))
  );

  const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
  const {
    searchSpotifyCatalog,
    playUri,
    playSpotifyAlbum,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    spotifyPlaylistTracks,
    spotifyAlbumTracks,
    isLoadingSpotifyPlaylistTracks,
    isLoadingSpotifyAlbumTracks,
  } = useSpotifyPlayer({ subscribeCatalog: true });

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [loading, setLoading] = useState(false);
  const [ytSongs, setYtSongs] = useState<LinerYtItem[]>([]);
  const [ytVideos, setYtVideos] = useState<LinerYtItem[]>([]);
  const [ytAlbums, setYtAlbums] = useState<YouTubeAlbumSummary[]>([]);
  const [ytPlaylists, setYtPlaylists] = useState<LinerPlaylistHit[]>([]);
  const [ytArtists, setYtArtists] = useState<YouTubeArtistSummary[]>([]);
  const [spResults, setSpResults] = useState<LinerSpItem[]>([]);
  const [spAlbums, setSpAlbums] = useState<SpotifyAlbumSummary[]>([]);
  const [spPlaylists, setSpPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [spArtists, setSpArtists] = useState<SpotifyArtistSummary[]>([]);
  const [spEntityMode, setSpEntityMode] = useState<'playlist' | 'album' | null>(null);
  const [selectedPlaylist, setSelectedPlaylist] = useState<LinerEntityDetail | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (spEntityMode === 'playlist') {
      setSelectedPlaylist((prev) =>
        prev
          ? {
              ...prev,
              tracks: spotifyPlaylistTracks,
              loading: isLoadingSpotifyPlaylistTracks,
            }
          : null
      );
    } else if (spEntityMode === 'album') {
      setSelectedPlaylist((prev) =>
        prev
          ? {
              ...prev,
              tracks: spotifyAlbumTracks,
              loading: isLoadingSpotifyAlbumTracks,
            }
          : null
      );
    }
  }, [
    spEntityMode,
    spotifyPlaylistTracks,
    isLoadingSpotifyPlaylistTracks,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbumTracks,
  ]);

  const recentQueries = useSyncExternalStore(
    (cb) => searchHistoryService.subscribe(cb),
    () => searchHistoryService.getHistory(),
    () => searchHistoryService.getHistory()
  );

  const isSpotifyPlatform =
    activeMusicPlatform === 'spotify' ||
    (currentTrack?.sourceType === 'spotify' && activeMusicPlatform !== 'youtube');
  const useSpotify = isSpotifyPlatform;

  // Limpiar resultados y estado obsoleto al cambiar entre Spotify y YouTube Music
  useEffect(() => {
    setYtSongs([]);
    setYtVideos([]);
    setYtAlbums([]);
    setYtPlaylists([]);
    setYtArtists([]);
    setSpResults([]);
    setSpAlbums([]);
    setSpPlaylists([]);
    setSpArtists([]);
    setSpEntityMode(null);
    setSelectedPlaylist(null);
    setLoading(false);
    if (isSpotifyPlatform) {
      setActiveTab((prev) => (prev === 'videos' ? 'all' : prev));
    }
  }, [isSpotifyPlatform]);

  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedPlaylist) setSelectedPlaylist(null);
        else setMiniPlayerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [isMiniPlayerOpen, selectedPlaylist, setMiniPlayerOpen]);

  useEffect(() => {
    if (!isMiniPlayerOpen) return;
    const q = query.trim();
    if (q.length < 2) {
      setYtSongs([]);
      setYtVideos([]);
      setYtAlbums([]);
      setYtPlaylists([]);
      setYtArtists([]);
      setSpResults([]);
      setSpAlbums([]);
      setSpPlaylists([]);
      setSpArtists([]);
      setLoading(false);
      return;
    }

    // En Spotify nunca consultar endpoints de YouTube
    if (isSpotifyPlatform) {
      setYtSongs([]);
      setYtVideos([]);
      setYtAlbums([]);
      setYtPlaylists([]);
      setYtArtists([]);
      if (!isSpotifyConnected) {
        setSpResults([]);
        setSpAlbums([]);
        setSpPlaylists([]);
        setSpArtists([]);
        setLoading(false);
        return;
      }
    } else {
      setSpResults([]);
      setSpAlbums([]);
      setSpPlaylists([]);
      setSpArtists([]);
    }

    const cacheKey = q.toLowerCase();
    if (!isSpotifyPlatform) {
      const hit = linerYtSearchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < LINER_SEARCH_CACHE_TTL_MS) {
        setYtSongs(hit.songs);
        setYtVideos(hit.videos);
        setYtAlbums(hit.albums);
        setYtPlaylists(hit.playlists);
        setYtArtists(hit.artists);
        setSpResults([]);
        setSpAlbums([]);
        setSpPlaylists([]);
        setSpArtists([]);
        setLoading(false);
        return;
      }
    }

    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        if (isSpotifyPlatform) {
          const catalog = await searchSpotifyCatalog(q, 20, ctrl.signal);
          if (!ctrl.signal.aborted) {
            setSpResults(
              (catalog.tracks || []).slice(0, 20).map((h) => ({
                id: h.id,
                title: h.title,
                artist: h.artist,
                coverUrl: h.coverUrl,
                uri: h.spotifyUri,
                duration: h.duration,
              }))
            );
            setSpAlbums((catalog.albums || []).slice(0, 16));
            setSpPlaylists((catalog.playlists || []).slice(0, 16));
            setSpArtists((catalog.artists || []).slice(0, 16));
            setYtSongs([]);
            setYtVideos([]);
            setYtAlbums([]);
            setYtPlaylists([]);
            setYtArtists([]);
          }
        } else {
          const base = resolveBackendBaseUrl();
          setSpResults([]);
          setSpAlbums([]);
          setSpPlaylists([]);
          setSpArtists([]);

          let songsOut: LinerYtItem[] = [];
          let videosOut: LinerYtItem[] = [];
          let albumsOut: YouTubeAlbumSummary[] = [];
          let playlistsOut: LinerPlaylistHit[] = [];
          let artistsOut: Awaited<ReturnType<typeof youtubeAuthService.searchArtists>> = [];

          const songsP = fetchJsonWithTimeout<{ results?: LinerYtItem[]; items?: LinerYtItem[] }>(
            `${base}/api/youtube/search?q=${encodeURIComponent(q)}&type=songs`,
            ctrl.signal,
            { results: [] }
          ).then((res) => {
            if (ctrl.signal.aborted) return;
            songsOut = ((res?.results || res?.items || []) as LinerYtItem[]).slice(0, 16);
            setYtSongs(songsOut);
            if (songsOut.length > 0) setLoading(false);
          });

          const videosP = fetchJsonWithTimeout<{ results?: LinerYtItem[]; items?: LinerYtItem[] }>(
            `${base}/api/youtube/search?q=${encodeURIComponent(q)}&type=videos`,
            ctrl.signal,
            { results: [] }
          ).then((res) => {
            if (ctrl.signal.aborted) return;
            videosOut = ((res?.results || res?.items || []) as LinerYtItem[]).slice(0, 12);
            setYtVideos(videosOut);
            if (videosOut.length > 0) setLoading(false);
          });

          const albumsP = youtubeAuthService
            .searchAlbums(q, ctrl.signal)
            .catch(() => [] as YouTubeAlbumSummary[])
            .then((list) => {
              if (ctrl.signal.aborted) return;
              albumsOut = Array.isArray(list) ? list.slice(0, 12) : [];
              setYtAlbums(albumsOut);
            });

          const playlistsP = fetchJsonWithTimeout<{ items?: LinerPlaylistHit[] }>(
            `${base}/api/youtube/playlists/search?q=${encodeURIComponent(q)}`,
            ctrl.signal,
            { items: [] }
          ).then((res) => {
            if (ctrl.signal.aborted) return;
            playlistsOut = ((res?.items || []) as LinerPlaylistHit[]).slice(0, 12);
            setYtPlaylists(playlistsOut);
          });

          const artistsP = youtubeAuthService
            .searchArtists(q, ctrl.signal)
            .catch(() => [] as Awaited<ReturnType<typeof youtubeAuthService.searchArtists>>)
            .then((list) => {
              if (ctrl.signal.aborted) return;
              artistsOut = Array.isArray(list) ? list.slice(0, 10) : [];
              setYtArtists(artistsOut);
            });

          await Promise.allSettled([songsP, videosP, albumsP, playlistsP, artistsP]);

          if (
            !ctrl.signal.aborted &&
            (songsOut.length || videosOut.length || albumsOut.length || playlistsOut.length || artistsOut.length)
          ) {
            if (linerYtSearchCache.size >= 50) {
              const oldest = linerYtSearchCache.keys().next().value;
              if (oldest !== undefined) linerYtSearchCache.delete(oldest);
            }
            linerYtSearchCache.set(cacheKey, {
              ts: Date.now(),
              songs: songsOut,
              videos: videosOut,
              albums: albumsOut,
              playlists: playlistsOut,
              artists: artistsOut,
            });
          }
        }
      } catch {
        /* cancelado */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, isMiniPlayerOpen, isSpotifyPlatform, isSpotifyConnected, searchSpotifyCatalog]);

  if (!isMiniPlayerOpen) return null;

  const handlePlayYt = (item: LinerYtItem, options?: { openVideo?: boolean; startMix?: boolean }) => {
    const vid = item.videoId || item.id || '';
    if (!vid) return;
    const artist = (item.artist || item.author || item.channel || 'YouTube')
      .replace(/\s*-\s*Topic$/i, '')
      .trim();
    if (query.trim().length >= 2) searchHistoryService.record(query);
    setMiniPlayerOpen(false);
    void loadYouTubeTrack(vid, {
      title: item.title,
      artist,
      thumbnail: item.thumbnail,
    });
    if (options?.openVideo && typeof window !== 'undefined') {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('aura:liner-open-video'));
      }, 120);
    }
    if (options?.startMix !== false) {
      void fetchSimilarTracksForSeed({ youtubeId: vid, title: item.title, artist }).then((sim) => {
        if (sim.length === 0) return;
        const seedTrack: Track = {
          id: `yt_${vid}`,
          youtubeId: vid,
          sourceType: 'youtube',
          title: item.title,
          artist,
          duration: Number(item.duration) || 0,
          coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          addedAt: Date.now(),
        };
        setQueue([seedTrack, ...sim]);
      });
    }
  };

  const handleQueueYt = (item: LinerYtItem) => {
    const vid = item.videoId || item.id || '';
    if (!vid) return;
    addToQueue({
      id: `yt_${vid}`,
      youtubeId: vid,
      sourceType: 'youtube',
      title: item.title,
      artist: (item.artist || item.author || item.channel || 'YouTube')
        .replace(/\s*-\s*Topic$/i, '')
        .trim(),
      duration: Number(item.duration) || 0,
      coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
      addedAt: Date.now(),
    });
  };

  const handleOpenPlaylist = (pl: LinerPlaylistHit) => {
    setSelectedPlaylist({
      kind: 'playlist',
      title: pl.title,
      subtitle: pl.author || 'Playlist de YouTube Music',
      coverUrl: pl.coverUrl || undefined,
      tracks: [],
      loading: true,
    });
    void youtubeAuthService.getPlaylistTracks(pl.id).then((tracks) => {
      setSelectedPlaylist((prev) =>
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

  const handlePlaySp = (item: LinerSpItem) => {
    if (query.trim().length >= 2) searchHistoryService.record(query);
    setMiniPlayerOpen(false);
    if (!item.uri) return;
    const track: Track = {
      id: item.uri,
      title: item.title,
      artist: item.artist,
      duration: item.duration || 0,
      sourceType: 'spotify',
      spotifyUri: item.uri,
      coverUrl: item.coverUrl,
      addedAt: Date.now(),
    };
    void playUri(item.uri, null, [item.uri], { track });
  };

  const trimmed = query.trim();
  const hasQuery = trimmed.length >= 2;
  const topHit = ytSongs[0];
  const hasActiveResults = isSpotifyPlatform
    ? spResults.length > 0 || spAlbums.length > 0 || spPlaylists.length > 0 || spArtists.length > 0
    : ytSongs.length > 0 ||
      ytVideos.length > 0 ||
      ytAlbums.length > 0 ||
      ytPlaylists.length > 0 ||
      ytArtists.length > 0;

  const handleQueueSp = (item: LinerSpItem) => {
    if (!item.uri) return;
    addToQueue({
      id: item.uri,
      title: item.title,
      artist: item.artist,
      duration: item.duration || 0,
      sourceType: 'spotify',
      spotifyUri: item.uri,
      coverUrl: item.coverUrl,
      addedAt: Date.now(),
    });
  };

  const tabs: Array<{ id: SearchTab; label: string }> = useSpotify
    ? [
        { id: 'all', label: 'Todo' },
        { id: 'songs', label: 'Canciones' },
        { id: 'albums', label: 'Álbumes' },
        { id: 'playlists', label: 'Playlists' },
        { id: 'artists', label: 'Artistas' },
      ]
    : [
        { id: 'all', label: 'Todo' },
        { id: 'songs', label: 'Canciones' },
        { id: 'videos', label: 'Vídeos' },
        { id: 'albums', label: 'Álbumes' },
        { id: 'playlists', label: 'Playlists' },
        { id: 'artists', label: 'Artistas' },
      ];

  const handleOpenYtAlbum = (alb: YouTubeAlbumSummary, autoplay = false) => {
    setSpEntityMode(null);
    if (!autoplay) {
      setSelectedPlaylist({
        kind: 'album',
        title: alb.title,
        subtitle: `${alb.artist || 'YouTube Music'} · Álbum`,
        artistName: alb.artist,
        coverUrl: alb.coverUrl || undefined,
        tracks: [],
        loading: true,
      });
    }
    void youtubeAuthService.getAlbumTracks(alb.id, alb.title).then((tracks) => {
      if (autoplay && tracks.length > 0) {
        setQueue(tracks, 0);
        void playTrack(tracks[0]);
        setMiniPlayerOpen(false);
        return;
      }
      setSelectedPlaylist((prev) =>
        prev && prev.title === alb.title ? { ...prev, tracks, loading: false } : prev
      );
    });
  };

  return (
    <section
      aria-label="Buscador detallado Liner"
      className="liner-page-enter liner-main-view liner-chrome-surface fixed top-[6px] left-[68px] right-[6px] bottom-[78px] z-[62] rounded-[14px] bg-[#0a0a0a] overflow-y-auto overflow-x-hidden text-white select-none pointer-events-auto"
    >
      <LinerCoverBackdrop variant="surface" />

      <div
        className={`relative z-10 max-w-[1180px] mx-auto px-6 ${
          hasFramelessWindowControls() ? 'pt-[48px] pb-6' : 'py-6'
        } space-y-6`}
      >
        {selectedPlaylist ? (
          <LinerEntityDetailView
            entity={selectedPlaylist}
            onBack={() => {
              setSpEntityMode(null);
              setSelectedPlaylist(null);
            }}
          />
        ) : (
          <>
            {/* Cabecera amplia de búsqueda + pestañas de filtro */}
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex-1 h-[46px] rounded-[12px] bg-white/[0.07] border border-white/[0.08] focus-within:border-white/25 px-4 flex items-center gap-3 transition-colors">
                  <Search className="w-[18px] h-[18px] text-white/50 shrink-0" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      useSpotify
                        ? 'Buscar canciones o artistas en Spotify...'
                        : 'Buscar canciones, vídeos musicales, playlists o artistas...'
                    }
                    className="flex-1 bg-transparent border-0 outline-none text-[15px] text-white placeholder:text-white/40"
                  />
                  {loading && <Loader2 className="w-4 h-4 animate-spin text-white/50 shrink-0" />}
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="w-7 h-7 rounded-[7px] hover:bg-white/[0.10] flex items-center justify-center text-white/55 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMiniPlayerOpen(false)}
                  aria-label="Cerrar buscador"
                  className="w-[42px] h-[42px] rounded-[10px] bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/70 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Filtros estilo Liner */}
              <div className="flex flex-wrap items-center gap-2">
                {tabs.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`h-[34px] px-4 rounded-full text-[13px] font-[500] cursor-pointer transition-colors ${
                        active
                          ? 'font-[600]'
                          : 'bg-white/[0.07] text-white/70 hover:bg-white/[0.12] hover:text-white'
                      }`}
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                              color: 'var(--liner-btn-primary-text, #10140d)',
                            }
                          : undefined
                      }
                    >
                      {t.label}
                    </button>
                  );
                })}
                <span
                  className={`ml-auto h-[26px] px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border ${
                    isSpotifyPlatform
                      ? 'bg-[#1DB954]/12 text-[#7ce6a0] border-[#1DB954]/30'
                      : 'bg-white/[0.06] text-white/65 border-white/[0.10]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSpotifyPlatform ? 'bg-[#1DB954]' : 'bg-red-400'
                    }`}
                  />
                  {isSpotifyPlatform ? 'Spotify' : 'YouTube Music'}
                </span>
              </div>
            </div>

            {/* Estado vacío: Búsquedas recientes */}
            {!hasQuery ? (
              <div className="space-y-5 pt-2">
                {recentQueries.length > 0 ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="m-0 text-[16px] font-[600] text-white/90">Búsquedas recientes</h2>
                      <button
                        type="button"
                        onClick={() => searchHistoryService.clear()}
                        className="text-[12px] text-white/45 hover:text-white bg-transparent border-0 cursor-pointer"
                      >
                        Borrar historial
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {recentQueries.map((item) => (
                        <div
                          key={item}
                          className="inline-flex items-center gap-1.5 h-[36px] pl-3.5 pr-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => setQuery(item)}
                            className="inline-flex items-center gap-2 bg-transparent border-0 p-0 text-[13px] text-white/85 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-white/45" />
                            <span>{item}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => searchHistoryService.remove(item)}
                            aria-label={`Quitar ${item}`}
                            className="w-6 h-6 rounded-full hover:bg-white/[0.12] flex items-center justify-center text-white/45 hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[14px] bg-white/[0.04] py-16 text-center space-y-2">
                    <Sparkles
                      className="w-7 h-7 mx-auto opacity-75"
                      style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                    />
                    <div className="text-[15px] font-[600] text-white/85">
                      Explora canciones, vídeos, playlists y artistas
                    </div>
                    <div className="text-[13px] text-white/45">
                      Escribe al menos 2 letras para buscar en tiempo real.
                    </div>
                  </div>
                )}
              </div>
            ) : isSpotifyPlatform && !isSpotifyConnected ? (
              <div className="rounded-[14px] bg-white/[0.04] border border-white/[0.08] py-14 px-6 text-center space-y-3">
                <Music className="w-8 h-8 mx-auto text-[#1DB954]" />
                <div className="text-[15px] font-[600] text-white/90">
                  Conecta tu cuenta de Spotify para buscar en su catálogo
                </div>
                <div className="text-[13px] text-white/50 max-w-[420px] mx-auto">
                  Estás en el entorno Spotify. No se mostrarán resultados de YouTube Music mientras buscas aquí.
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMiniPlayerOpen(false);
                      openAccountConnectModal();
                    }}
                    className="h-[36px] px-5 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-[#0b140e] text-[13px] font-[600] cursor-pointer transition-colors border-0"
                  >
                    Conectar Spotify
                  </button>
                </div>
              </div>
            ) : loading && !hasActiveResults ? (
              <div className="space-y-3 py-4">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-[58px] rounded-[10px] liner-skeleton" />
                ))}
              </div>
            ) : useSpotify ? (
              <div className="space-y-7 pb-6">
                {spResults.length === 0 &&
                spAlbums.length === 0 &&
                spPlaylists.length === 0 &&
                spArtists.length === 0 ? (
                  <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                    Sin resultados en Spotify para «{trimmed}».
                  </div>
                ) : (
                  <>
                    {(activeTab === 'all' || activeTab === 'songs') && spResults.length > 0 && (
                      <div className="space-y-2.5">
                        <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                          Canciones ({spResults.length})
                        </h2>
                        <div className="rounded-[14px] bg-white/[0.04] p-2 space-y-1">
                          {(activeTab === 'all' ? spResults.slice(0, 8) : spResults).map((item) => (
                            <div
                              key={item.id}
                              onClick={() => handlePlaySp(item)}
                              className="group flex items-center gap-3 p-2.5 rounded-[10px] hover:bg-white/[0.08] cursor-pointer transition-colors"
                            >
                              <div className="w-[46px] h-[46px] rounded-[8px] overflow-hidden bg-[#141414] shrink-0 flex items-center justify-center">
                                {item.coverUrl ? (
                                  <img src={item.coverUrl} alt={item.title} className="w-full h-full object-cover" />
                                ) : (
                                  <Music className="w-4 h-4 text-white/30" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[14px] font-[500] text-white truncate">{item.title}</div>
                                <div className="text-[12.5px] text-white/50 truncate">{item.artist}</div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleQueueSp(item);
                                }}
                                title="Añadir a la cola"
                                aria-label={`Añadir ${item.title} a la cola`}
                                className="opacity-0 group-hover:opacity-100 w-8 h-8 rounded-[7px] hover:bg-white/[0.12] flex items-center justify-center text-white/65 hover:text-white transition-all cursor-pointer border-0 bg-transparent shrink-0"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                              {item.duration ? (
                                <span className="text-[12px] font-mono text-white/45 shrink-0">
                                  {fmtDur(item.duration)}
                                </span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(activeTab === 'all' || activeTab === 'albums') && spAlbums.length > 0 && (
                      <div className="space-y-2.5">
                        <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                          Álbumes ({spAlbums.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                          {(activeTab === 'all' ? spAlbums.slice(0, 5) : spAlbums).map((alb) => (
                            <div
                              key={alb.id}
                              onClick={() => {
                                setSpEntityMode('album');
                                setSelectedPlaylist({
                                  kind: 'album',
                                  title: alb.name,
                                  subtitle: `${alb.artist} · Álbum de Spotify`,
                                  contextUri: `spotify:album:${alb.id}`,
                                  coverUrl: alb.coverUrl || undefined,
                                  tracks: [],
                                  loading: true,
                                });
                                void selectSpotifyAlbum(alb.id);
                              }}
                              className="group p-2.5 rounded-[12px] bg-white/[0.04] hover:bg-white/[0.09] cursor-pointer transition-colors flex flex-col gap-2"
                            >
                              <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414]">
                                {alb.coverUrl ? (
                                  <img src={alb.coverUrl} alt={alb.name} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Music className="w-7 h-7 text-white/30" />
                                  </div>
                                )}
                                <button
                                  type="button"
                                  aria-label={`Reproducir ${alb.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void playSpotifyAlbum(alb.uri);
                                    setMiniPlayerOpen(false);
                                  }}
                                  className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-[#1db954] text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg cursor-pointer border-0"
                                >
                                  <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                                </button>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-[600] text-white truncate">{alb.name}</div>
                                <div className="text-[12px] text-white/50 truncate">{alb.artist}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(activeTab === 'all' || activeTab === 'playlists') && spPlaylists.length > 0 && (
                      <div className="space-y-2.5">
                        <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                          Playlists ({spPlaylists.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                          {(activeTab === 'all' ? spPlaylists.slice(0, 5) : spPlaylists).map((pl) => (
                            <div
                              key={pl.id}
                              onClick={() => {
                                setSpEntityMode('playlist');
                                setSelectedPlaylist({
                                  kind: 'playlist',
                                  title: pl.name,
                                  subtitle: pl.description || 'Playlist de Spotify',
                                  contextUri: `spotify:playlist:${pl.id}`,
                                  coverUrl: pl.coverUrl || undefined,
                                  tracks: [],
                                  loading: true,
                                });
                                void selectSpotifyPlaylist(pl.id);
                              }}
                              className="group p-2.5 rounded-[12px] bg-white/[0.04] hover:bg-white/[0.09] cursor-pointer transition-colors flex flex-col gap-2"
                            >
                              <div className="w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414]">
                                {pl.coverUrl ? (
                                  <img src={pl.coverUrl} alt={pl.name} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <ListMusic className="w-7 h-7 text-white/30" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-[600] text-white truncate">{pl.name}</div>
                                <div className="text-[12px] text-white/50 truncate">
                                  {pl.total ? `${pl.total} canciones` : 'Playlist'}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(activeTab === 'all' || activeTab === 'artists') && spArtists.length > 0 && (
                      <div className="space-y-2.5">
                        <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                          Artistas ({spArtists.length})
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3">
                          {(activeTab === 'all' ? spArtists.slice(0, 6) : spArtists).map((art) => (
                            <div
                              key={art.id}
                              onClick={() => {
                                setMiniPlayerOpen(false);
                                openLinerArtistPage(art.name, art.imageUrl);
                              }}
                              className="group p-3 rounded-[12px] bg-white/[0.04] hover:bg-white/[0.09] cursor-pointer transition-colors flex flex-col items-center text-center gap-2"
                            >
                              <div className="w-24 h-24 rounded-full overflow-hidden bg-[#141414]">
                                {art.imageUrl ? (
                                  <img src={art.imageUrl} alt={art.name} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <UserRound className="w-7 h-7 text-white/30" />
                                  </div>
                                )}
                              </div>
                              <div className="text-[13.5px] font-[600] text-white truncate w-full">{art.name}</div>
                              <div className="text-[11.5px] text-white/45 truncate w-full">Artista</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-7 pb-6">
                {/* TAB: TODO (Vista compuesta 1:1 estilo Liner: Mejor resultado + Canciones + Artistas + Playlists + Vídeos) */}
                {activeTab === 'all' && (
                  <>
                    {topHit && (
                      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-5">
                        {/* Mejor resultado */}
                        <div className="space-y-2.5">
                          <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                            Mejor resultado
                          </h2>
                          <div
                            onClick={() => handlePlayYt(topHit)}
                            className="group relative rounded-[14px] bg-white/[0.05] hover:bg-white/[0.09] p-5 cursor-pointer transition-colors flex flex-col gap-4"
                          >
                            <div className="w-[104px] h-[104px] rounded-[10px] overflow-hidden bg-[#141414] shadow-xl">
                              {topHit.thumbnail ? (
                                <img
                                  src={topHit.thumbnail}
                                  alt={topHit.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <Music className="w-8 h-8 text-white/30" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[20px] font-[700] text-white leading-tight line-clamp-2">
                                {topHit.title}
                              </div>
                              <div className="text-[13.5px] text-white/55 mt-1 truncate">
                                Canción · {(topHit.artist || topHit.author || topHit.channel || 'YouTube').replace(/\s*-\s*Topic$/i, '')}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handlePlayYt(topHit)}
                                className="h-[36px] px-4 rounded-full text-[13px] font-[600] inline-flex items-center gap-1.5 cursor-pointer border-0"
                                style={{
                                  backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                  color: 'var(--liner-btn-primary-text, #10140d)',
                                }}
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Reproducir</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePlayYt(topHit, { openVideo: true })}
                                className="h-[36px] px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[13px] font-[500] inline-flex items-center gap-1.5 cursor-pointer border-0"
                              >
                                <Film className="w-3.5 h-3.5" />
                                <span>Ver vídeo</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Top Canciones */}
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">
                              Canciones
                            </h2>
                            {ytSongs.length > 4 && (
                              <button
                                type="button"
                                onClick={() => setActiveTab('songs')}
                                className="text-[12.5px] text-white/55 hover:text-white bg-transparent border-0 cursor-pointer"
                              >
                                Ver todas
                              </button>
                            )}
                          </div>
                          <div className="rounded-[14px] bg-white/[0.04] p-1.5 space-y-0.5">
                            {ytSongs.slice(0, 5).map((item, idx) => {
                              const vid = item.videoId || item.id || String(idx);
                              const artist = (item.artist || item.author || item.channel || 'YouTube').replace(/\s*-\s*Topic$/i, '');
                              return (
                                <div
                                  key={vid}
                                  onClick={() => handlePlayYt(item)}
                                  className="group flex items-center gap-3 p-2 rounded-[9px] hover:bg-white/[0.08] cursor-pointer transition-colors"
                                >
                                  <div className="w-[44px] h-[44px] rounded-[7px] overflow-hidden bg-[#141414] shrink-0">
                                    {item.thumbnail ? (
                                      <img
                                        src={item.thumbnail}
                                        alt={item.title}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center">
                                        <Music className="w-4 h-4 text-white/30" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[14px] font-[500] text-white truncate">{item.title}</div>
                                    <div className="text-[12px] text-white/50 truncate">
                                      {item.album ? `${artist} · ${item.album}` : artist}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    {item.duration ? (
                                      <span className="text-[12px] font-mono text-white/40 mr-1.5">
                                        {fmtDur(item.duration)}
                                      </span>
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => handleQueueYt(item)}
                                      title="Añadir a la cola"
                                      className="w-8 h-8 rounded-[7px] hover:bg-white/[0.12] flex items-center justify-center text-white/60 hover:text-white opacity-0 group-hover:opacity-100 cursor-pointer"
                                    >
                                      <Plus className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Álbumes oficiales (estilo Square / Liner) */}
                    {ytAlbums.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">Álbumes</h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('albums')}
                            className="text-[12.5px] text-white/55 hover:text-white bg-transparent border-0 cursor-pointer"
                          >
                            Ver todos
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                          {ytAlbums.slice(0, 5).map((alb) => (
                            <div
                              key={`all-alb-${alb.id}`}
                              onClick={() => handleOpenYtAlbum(alb, false)}
                              className="group p-2.5 rounded-[12px] hover:bg-white/[0.07] cursor-pointer transition-colors flex flex-col gap-2"
                            >
                              <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center">
                                {alb.coverUrl ? (
                                  <img
                                    src={alb.coverUrl}
                                    alt={alb.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Music className="w-8 h-8 text-white/25" />
                                )}
                                <button
                                  type="button"
                                  aria-label={`Reproducir álbum ${alb.title}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenYtAlbum(alb, true);
                                  }}
                                  className="absolute right-2 bottom-2 w-9 h-9 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg cursor-pointer border-0"
                                  style={{
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }}
                                >
                                  <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                                </button>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-[500] text-white truncate">{alb.title}</div>
                                <div className="text-[12px] text-white/45 truncate">
                                  {alb.artist || 'YouTube Music'}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Artistas */}
                    {ytArtists.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">Artistas</h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('artists')}
                            className="text-[12.5px] text-white/55 hover:text-white bg-transparent border-0 cursor-pointer"
                          >
                            Ver todos
                          </button>
                        </div>
                        <div className="flex items-start gap-4 overflow-x-auto pb-1">
                          {ytArtists.slice(0, 8).map((art) => (
                            <button
                              key={art.id}
                              type="button"
                              onClick={() => {
                                setMiniPlayerOpen(false);
                                openLinerArtistPage(art.name, art.imageUrl);
                              }}
                              className="group shrink-0 w-[132px] flex flex-col items-center text-center bg-transparent border-0 p-0 cursor-pointer"
                            >
                              <div className="w-[128px] h-[128px] rounded-full overflow-hidden bg-[#141414] flex items-center justify-center">
                                {art.imageUrl ? (
                                  <img
                                    src={art.imageUrl}
                                    alt={art.name}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  />
                                ) : (
                                  <UserRound className="w-8 h-8 text-white/30" />
                                )}
                              </div>
                              <span className="mt-2 w-full truncate text-[13.5px] font-[500] text-white group-hover:underline">
                                {art.name}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Playlists */}
                    {ytPlaylists.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">Playlists</h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('playlists')}
                            className="text-[12.5px] text-white/55 hover:text-white bg-transparent border-0 cursor-pointer"
                          >
                            Ver todas
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                          {ytPlaylists.slice(0, 5).map((pl) => (
                            <div
                              key={pl.id}
                              onClick={() => handleOpenPlaylist(pl)}
                              className="group p-2.5 rounded-[12px] hover:bg-white/[0.07] cursor-pointer transition-colors flex flex-col gap-2"
                            >
                              <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center">
                                {pl.coverUrl ? (
                                  <img
                                    src={pl.coverUrl}
                                    alt={pl.title}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <ListMusic className="w-8 h-8 text-white/25" />
                                )}
                                <span
                                  className="absolute right-2 bottom-2 w-9 h-9 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg"
                                  style={{
                                    backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                    color: 'var(--liner-btn-primary-text, #10140d)',
                                  }}
                                >
                                  <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                                </span>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13.5px] font-[500] text-white truncate">{pl.title}</div>
                                <div className="text-[12px] text-white/45 truncate">{pl.author || 'YouTube Music'}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Vídeos relacionados */}
                    {ytVideos.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="m-0 text-[18px] font-[700] tracking-tight text-white">Vídeos relacionados</h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('videos')}
                            className="text-[12.5px] text-white/55 hover:text-white bg-transparent border-0 cursor-pointer"
                          >
                            Ver todos
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
                          {ytVideos.slice(0, 4).map((v, idx) => {
                            const vid = v.videoId || v.id || String(idx);
                            const artist = (v.artist || v.author || v.channel || 'YouTube').replace(/\s*-\s*Topic$/i, '');
                            return (
                              <div
                                key={`vid-${vid}`}
                                onClick={() => handlePlayYt(v, { openVideo: true })}
                                className="group rounded-[12px] p-2 hover:bg-white/[0.07] cursor-pointer transition-colors space-y-2"
                              >
                                <div className="relative w-full aspect-video rounded-[8px] overflow-hidden bg-[#141414]">
                                  <img
                                    src={v.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`}
                                    alt={v.title}
                                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                                  />
                                  {v.duration ? (
                                    <span className="absolute right-1.5 bottom-1.5 px-1.5 py-0.5 rounded-[4px] bg-black/75 text-[10.5px] font-mono text-white">
                                      {fmtDur(v.duration)}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[13.5px] font-[500] text-white line-clamp-2 leading-snug">
                                    {v.title}
                                  </div>
                                  <div className="text-[12px] text-white/45 truncate mt-0.5">{artist}</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}

                {/* TAB: CANCIONES */}
                {activeTab === 'songs' && (
                  <div className="rounded-[14px] bg-white/[0.04] p-2 space-y-0.5">
                    {ytSongs.map((item, idx) => {
                      const vid = item.videoId || item.id || String(idx);
                      const artist = (item.artist || item.author || item.channel || 'YouTube').replace(/\s*-\s*Topic$/i, '');
                      return (
                        <div
                          key={`song-${vid}`}
                          onClick={() => handlePlayYt(item)}
                          className="group flex items-center gap-3 p-2.5 rounded-[10px] hover:bg-white/[0.08] cursor-pointer transition-colors"
                        >
                          <div className="w-[46px] h-[46px] rounded-[8px] overflow-hidden bg-[#141414] shrink-0">
                            <img
                              src={item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[14px] font-[500] text-white truncate">{item.title}</div>
                            <div className="text-[12.5px] text-white/50 truncate">
                              {item.album ? `${artist} · ${item.album}` : artist}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                            {item.duration ? (
                              <span className="text-[12px] font-mono text-white/40 mr-1">
                                {fmtDur(item.duration)}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => handlePlayYt(item, { openVideo: true })}
                              title="Reproducir en vídeo"
                              className="w-8 h-8 rounded-[7px] hover:bg-white/[0.12] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                            >
                              <Film className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayYt(item, { startMix: true })}
                              title="Iniciar Radio similar"
                              className="w-8 h-8 rounded-[7px] hover:bg-white/[0.12] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                            >
                              <Radio className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQueueYt(item)}
                              title="Añadir a la cola"
                              className="w-8 h-8 rounded-[7px] hover:bg-white/[0.12] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TAB: VÍDEOS */}
                {activeTab === 'videos' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {ytVideos.map((v, idx) => {
                      const vid = v.videoId || v.id || String(idx);
                      const artist = (v.artist || v.author || v.channel || 'YouTube').replace(/\s*-\s*Topic$/i, '');
                      return (
                        <div
                          key={`vtab-${vid}`}
                          onClick={() => handlePlayYt(v, { openVideo: true })}
                          className="group rounded-[12px] p-2 hover:bg-white/[0.07] cursor-pointer transition-colors space-y-2"
                        >
                          <div className="relative w-full aspect-video rounded-[9px] overflow-hidden bg-[#141414]">
                            <img
                              src={v.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`}
                              alt={v.title}
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                            />
                            {v.duration ? (
                              <span className="absolute right-2 bottom-2 px-1.5 py-0.5 rounded-[4px] bg-black/75 text-[11px] font-mono text-white">
                                {fmtDur(v.duration)}
                              </span>
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14px] font-[500] text-white line-clamp-2 leading-snug">
                              {v.title}
                            </div>
                            <div className="text-[12.5px] text-white/45 truncate mt-0.5">{artist}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* TAB: ÁLBUMES (YouTube Music) */}
                {activeTab === 'albums' &&
                  (ytAlbums.length === 0 ? (
                    <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                      No se encontraron álbumes para «{trimmed}».
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                      {ytAlbums.map((alb) => (
                        <div
                          key={`ytalb-${alb.id}`}
                          onClick={() => handleOpenYtAlbum(alb, false)}
                          className="group p-2.5 rounded-[12px] hover:bg-white/[0.07] cursor-pointer transition-colors flex flex-col gap-2"
                        >
                          <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center">
                            {alb.coverUrl ? (
                              <img
                                src={alb.coverUrl}
                                alt={alb.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music className="w-8 h-8 text-white/25" />
                            )}
                            <button
                              type="button"
                              aria-label={`Reproducir álbum ${alb.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenYtAlbum(alb, true);
                              }}
                              className="absolute right-2 bottom-2 w-9 h-9 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg cursor-pointer border-0"
                              style={{
                                backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                color: 'var(--liner-btn-primary-text, #10140d)',
                              }}
                            >
                              <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                            </button>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14px] font-[500] text-white truncate">{alb.title}</div>
                            <div className="text-[12px] text-white/45 truncate">{alb.artist || 'YouTube Music'}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}

                {/* TAB: PLAYLISTS */}
                {activeTab === 'playlists' &&
                  (ytPlaylists.length === 0 ? (
                    <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                      No se encontraron playlists para «{trimmed}».
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                      {ytPlaylists.map((pl) => (
                        <div
                          key={`pl-${pl.id}`}
                          onClick={() => handleOpenPlaylist(pl)}
                          className="group p-2.5 rounded-[12px] hover:bg-white/[0.07] cursor-pointer transition-colors flex flex-col gap-2"
                        >
                          <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center">
                            {pl.coverUrl ? (
                              <img
                                src={pl.coverUrl}
                                alt={pl.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ListMusic className="w-8 h-8 text-white/25" />
                            )}
                            <span
                              className="absolute right-2 bottom-2 w-9 h-9 rounded-full flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg"
                              style={{
                                backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                                color: 'var(--liner-btn-primary-text, #10140d)',
                              }}
                            >
                              <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14px] font-[500] text-white truncate">{pl.title}</div>
                            <div className="text-[12px] text-white/45 truncate">{pl.author || 'YouTube Music'}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}

                {/* TAB: ARTISTAS */}
                {activeTab === 'artists' &&
                  (ytArtists.length === 0 ? (
                    <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                      No se encontraron artistas para «{trimmed}».
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-5">
                      {ytArtists.map((art) => (
                        <button
                          key={`art-${art.id}`}
                          type="button"
                          onClick={() => {
                            setMiniPlayerOpen(false);
                            openLinerArtistPage(art.name, art.imageUrl);
                          }}
                          className="group flex flex-col items-center text-center p-3 rounded-[14px] hover:bg-white/[0.06] bg-transparent border-0 cursor-pointer transition-colors"
                        >
                          <div className="w-[132px] h-[132px] rounded-full overflow-hidden bg-[#141414] flex items-center justify-center">
                            {art.imageUrl ? (
                              <img
                                src={art.imageUrl}
                                alt={art.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            ) : (
                              <UserRound className="w-9 h-9 text-white/30" />
                            )}
                          </div>
                          <div className="mt-3 text-[14.5px] font-[600] text-white truncate w-full">
                            {art.name}
                          </div>
                          <div className="text-[12px] text-white/45 truncate w-full">
                            {art.subtitle || 'Artista'}
                          </div>
                        </button>
                      ))}
                    </div>
                  ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
});

LinerSearchIsland.displayName = 'LinerSearchIsland';
export default LinerSearchIsland;
