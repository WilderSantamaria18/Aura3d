import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Disc3, Loader2, Music, Sparkles, UserRound } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyHomeHero, type MochyHeroSlide } from './MochyHomeHero';
import { MochyShelfCarousel } from './MochyShelfCarousel';
import { MochyIcon } from './MochyIcons';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubePlaylistSummary } from '../../services/youtubeAuthService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { isLetterboxedYouTubeCover, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

interface HomeShelfItem {
  id: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  round?: boolean;
  onActivate: () => void;
}

interface ExpandedHomeShelf {
  title: string;
  label?: string;
  kind: 'covers' | 'collections' | 'tracks' | 'videos';
  items?: HomeShelfItem[];
  tracks?: Track[];
}

interface SpotifyHomeArtist {
  id: string;
  name: string;
  coverUrl: string;
  genres: string[];
  spotifyUri?: string;
}

interface SpotifyHomeAlbum {
  id: string;
  name: string;
  artist: string;
  coverUrl: string;
  total?: number;
  spotifyUri: string;
}

interface SpotifyHomeFeedData {
  topArtistName: string;
  topArtists: SpotifyHomeArtist[];
  followedArtists: SpotifyHomeArtist[];
  newReleases: SpotifyHomeAlbum[];
  likedAlbums: SpotifyHomeAlbum[];
  madeForYou: Track[];
  moreLikeTopArtist: Track[];
}

interface ChartsCache {
  at: number;
  tracks: Track[];
}

let ytChartsCache: ChartsCache | null = null;
let spHomeFeedCache: { at: number; data: SpotifyHomeFeedData } | null = null;

const EMPTY_SP_FEED: SpotifyHomeFeedData = {
  topArtistName: '',
  topArtists: [],
  followedArtists: [],
  newReleases: [],
  likedAlbums: [],
  madeForYou: [],
  moreLikeTopArtist: [],
};

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    ytChartsCache = null;
    spHomeFeedCache = null;
  });
}

function normalizeRawSpotifyTrack(raw: Record<string, unknown>, idx: number): Track | null {
  const title = String(raw.title || raw.name || '').trim();
  if (!title) return null;
  const artist = String(raw.artist || raw.artistName || 'Artista').trim();
  const spotifyUri = typeof raw.spotifyUri === 'string'
    ? raw.spotifyUri
    : typeof raw.uri === 'string'
      ? raw.uri
      : undefined;
  return {
    id: String(raw.id || spotifyUri || `sp-hf-${idx}`),
    spotifyUri,
    title,
    artist,
    album: typeof raw.album === 'string' ? raw.album : '',
    duration: Number(raw.duration) || 0,
    coverUrl: String(raw.coverUrl || raw.imageUrl || ''),
    sourceType: 'spotify',
    addedAt: Date.now(),
  };
}

function greetingText(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Kind::Collections — Tarjeta alta exacta de `shelves.rs` (`COLLECTION_W: 168px`, `COLLECTION_H: 206px`) */
const CollectionCard: React.FC<{ item: HomeShelfItem }> = React.memo(({ item }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = item.coverUrl ? optimizeThumbnailUrl(item.coverUrl, 320) : '';
  const failed = failedSrc === src;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={item.onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.onActivate();
        }
      }}
      className="lg-surface group relative shrink-0 w-[168px] h-[206px] rounded-[12px] overflow-hidden active:scale-[0.97] transition-[transform,border-color] duration-150 hover:border-[var(--lg-border-strong)] cursor-pointer select-none"
    >
      {src && !failed ? (
        <img
          src={src}
          alt={item.title}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <Disc3 className="w-9 h-9 text-white/25" />
        </div>
      )}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/28 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 p-[12px] flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-white truncate leading-tight">{item.title}</p>
          <p className="text-[11.5px] text-white/65 truncate mt-[2px] leading-tight">{item.subtitle}</p>
        </div>
        <span className="w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shrink-0 shadow-md">
          <MochyIcon name="play" size={12} className="translate-x-[0.5px]" />
        </span>
      </div>
    </div>
  );
});
CollectionCard.displayName = 'CollectionCard';

/** Kind::Covers — Tarjeta compacta exacta de `shelves.rs` (`COVER_CARD: 138px`, `COVER_PAD: 6px`, `COVER_ART: 126px`) */
const CoverCard: React.FC<{ item: HomeShelfItem }> = React.memo(({ item }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = item.coverUrl ? optimizeThumbnailUrl(item.coverUrl, 260) : '';
  const failed = failedSrc === src;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={item.onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          item.onActivate();
        }
      }}
      className="group shrink-0 w-[138px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.97] transition-[transform,background-color] duration-150 cursor-pointer select-none"
    >
      <div
        className={`lg-surface relative w-[126px] h-[126px] overflow-hidden flex items-center justify-center ${
          item.round ? 'rounded-full' : 'rounded-[10px]'
        }`}
      >
        {src && !failed ? (
          <img
            src={src}
            alt={item.title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setFailedSrc(src)}
            className="w-full h-full object-cover"
          />
        ) : item.round ? (
          <UserRound className="w-8 h-8 text-white/30" />
        ) : (
          <Disc3 className="w-8 h-8 text-white/25" />
        )}
        {!item.round && (
          <span className="absolute right-[8px] bottom-[8px] w-[32px] h-[32px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-150 shadow-md">
            <MochyIcon name="play" size={12} className="translate-x-[0.5px]" />
          </span>
        )}
      </div>
      <div className={`mt-[8px] min-w-0 ${item.round ? 'text-center' : ''}`}>
        <p className="text-[13px] font-semibold text-white truncate leading-snug">{item.title}</p>
        <p className="text-[11.5px] text-white/55 truncate leading-snug mt-[2px]">{item.subtitle}</p>
      </div>
    </div>
  );
});
CoverCard.displayName = 'CoverCard';

/** Kind::Videos — Tarjeta 16:9 exacta de `shelves.rs` (`VIDEO_W: 240px`, `VIDEO_H: 135px`) */
const VideoCard: React.FC<{ track: Track; onPlay: () => void }> = React.memo(({ track, onPlay }) => {
  const thumb = track.youtubeId
    ? `https://i.ytimg.com/vi/${track.youtubeId}/mqdefault.jpg`
    : track.coverUrl
      ? optimizeThumbnailUrl(track.coverUrl, 360)
      : '';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onPlay}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay();
        }
      }}
      className="group shrink-0 w-[240px] flex flex-col gap-[8px] active:scale-[0.98] transition-transform duration-150 cursor-pointer select-none"
    >
      <div className="lg-surface relative w-[240px] h-[135px] rounded-[10px] overflow-hidden flex items-center justify-center">
        {thumb ? (
          <img
            src={thumb}
            alt={track.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
          />
        ) : (
          <Music className="w-8 h-8 text-white/25" />
        )}
        <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <span className="w-[38px] h-[38px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center shadow-lg">
            <MochyIcon name="play" size={14} className="translate-x-[1px]" />
          </span>
        </span>
      </div>
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-white truncate leading-tight">{track.title}</p>
        <p className="text-[11.5px] text-white/55 truncate mt-[2px] leading-tight">{track.artist}</p>
      </div>
    </div>
  );
});
VideoCard.displayName = 'VideoCard';

/**
 * MochyHomePage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/home.rs` + `hero.rs` + `shelves.rs`.
 */
export const MochyHomePage: React.FC = React.memo(() => {
  const { setTab, openCollection, openArtist } = useMochyStore(
    useShallow((s) => ({
      setTab: s.setTab,
      openCollection: s.openCollection,
      openArtist: s.openArtist,
    }))
  );

  const { activeMusicPlatform, isSpotifyConnected, currentTrack, queue } = usePlayerStore(
    useShallow((s) => ({
      activeMusicPlatform: s.activeMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      currentTrack: s.currentTrack,
      queue: s.queue,
    }))
  );

  const { loadYouTubeTrack, loadYouTubePlaylist, playTrack } = useAudioPlayerActions();
  const {
    spotifyPlaylists,
    spotifyAlbums,
    spotifyRecentTracks,
    isLoadingSpotifyPlaylists,
    playUri,
    playSpotifyAlbum,
    playSpotifyDJ,
  } = useSpotifyPlayer();

  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [chartTracks, setChartTracks] = useState<Track[]>(() => ytChartsCache?.tracks || []);
  const [spFeed, setSpFeed] = useState<SpotifyHomeFeedData>(
    () => spHomeFeedCache?.data || EMPTY_SP_FEED
  );
  const [loadingFeed, setLoadingFeed] = useState(
    () => !isSpotifyMode && (!ytChartsCache || ytChartsCache.tracks.length === 0)
  );
  const [expandedShelf, setExpandedShelf] = useState<ExpandedHomeShelf | null>(null);

  useEffect(() => {
    if (!expandedShelf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpandedShelf(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedShelf]);

  // Cargar feed real del entorno activo (con caché 0 ms en memoria e hidratación completa de Spotify)
  useEffect(() => {
    let alive = true;
    if (isSpotifyMode) {
      if (!spHomeFeedCache || Date.now() - spHomeFeedCache.at > 120_000) {
        void spotifyFetch('/home-feed')
          .then((r) => (r.ok ? r.json() : null))
          .then((json) => {
            if (!alive || !json) return;

            const mapArtist = (
              a: {
                id?: string;
                name?: string;
                coverUrl?: string;
                imageUrl?: string;
                images?: Array<{ url?: string }>;
                genres?: string[];
                spotifyUri?: string;
              },
              idx: number
            ): SpotifyHomeArtist | null => {
              const name = (a?.name || '').trim();
              if (!name) return null;
              const coverUrl =
                (a.coverUrl || a.imageUrl || a.images?.[0]?.url || '').trim();
              return {
                id: a.id || `sp-art-${idx}`,
                name,
                coverUrl,
                genres: Array.isArray(a.genres) ? a.genres.slice(0, 2) : [],
                spotifyUri: a.spotifyUri,
              };
            };

            const followedArtists = (Array.isArray(json.followedArtists) ? json.followedArtists : [])
              .map(mapArtist)
              .filter((x: SpotifyHomeArtist | null): x is SpotifyHomeArtist => Boolean(x));

            const followedCoverByName = new Map<string, string>();
            for (const fa of followedArtists) {
              if (fa.coverUrl) followedCoverByName.set(fa.name.toLowerCase(), fa.coverUrl);
            }

            const topArtists = (Array.isArray(json.topArtists) ? json.topArtists : [])
              .map(mapArtist)
              .filter((x: SpotifyHomeArtist | null): x is SpotifyHomeArtist => Boolean(x))
              .map((a: SpotifyHomeArtist) => ({
                ...a,
                coverUrl: a.coverUrl || followedCoverByName.get(a.name.toLowerCase()) || '',
              }));

            const mapAlbum = (
              alb: {
                id?: string;
                name?: string;
                artist?: string;
                coverUrl?: string;
                total?: number;
                spotifyUri?: string;
                uri?: string;
              },
              idx: number
            ): SpotifyHomeAlbum | null => {
              const name = (alb?.name || '').trim();
              if (!name) return null;
              const id = alb.id || `sp-alb-${idx}`;
              return {
                id,
                name,
                artist: (alb.artist || 'Álbum').trim(),
                coverUrl: (alb.coverUrl || '').trim(),
                total: alb.total,
                spotifyUri: alb.spotifyUri || alb.uri || `spotify:album:${id}`,
              };
            };

            const newReleases = (Array.isArray(json.newReleases) ? json.newReleases : [])
              .map(mapAlbum)
              .filter((x: SpotifyHomeAlbum | null): x is SpotifyHomeAlbum => Boolean(x));

            const likedAlbums = (Array.isArray(json.likedAlbums) ? json.likedAlbums : [])
              .map(mapAlbum)
              .filter((x: SpotifyHomeAlbum | null): x is SpotifyHomeAlbum => Boolean(x));

            const madeForYou = (Array.isArray(json.madeForYou) ? json.madeForYou : [])
              .map((raw: Record<string, unknown>, idx: number) => normalizeRawSpotifyTrack(raw, idx))
              .filter((t: Track | null): t is Track => Boolean(t));

            const moreLikeTopArtist = (
              Array.isArray(json.moreLikeTopArtist) ? json.moreLikeTopArtist : []
            )
              .map((raw: Record<string, unknown>, idx: number) => normalizeRawSpotifyTrack(raw, idx))
              .filter((t: Track | null): t is Track => Boolean(t));

            const hydrated: SpotifyHomeFeedData = {
              topArtistName: typeof json.topArtistName === 'string' ? json.topArtistName : topArtists[0]?.name || '',
              topArtists,
              followedArtists,
              newReleases,
              likedAlbums,
              madeForYou,
              moreLikeTopArtist,
            };
            spHomeFeedCache = { at: Date.now(), data: hydrated };
            setSpFeed(hydrated);
          })
          .catch(() => undefined);
      }
      return () => {
        alive = false;
      };
    }

    void youtubeAuthService
      .getPlaylists()
      .then((list) => {
        if (alive) setYtPlaylists(list);
      })
      .catch(() => undefined);

    if (!ytChartsCache || Date.now() - ytChartsCache.at > 180_000) {
      const baseUrl = resolveBackendBaseUrl();
      void fetch(`${baseUrl}/api/music/charts?country=us&limit=18`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!alive || !data) return;
          const items: Array<Record<string, unknown>> = Array.isArray(data.tracks)
            ? data.tracks
            : Array.isArray(data.items)
              ? data.items
              : [];
          const mapped: Track[] = items
            .map((raw, i): Track | null => {
              const title = String(raw.title || raw.name || '').trim();
              if (!title) return null;
              const artist = String(raw.artist || raw.artistName || 'Artista').trim();
              const ytId = typeof raw.youtubeId === 'string' ? raw.youtubeId : undefined;
              return {
                id: String(raw.id || ytId || `chart-${i}`),
                youtubeId: ytId,
                title,
                artist,
                album: typeof raw.album === 'string' ? raw.album : '',
                duration: Number(raw.duration) || 0,
                coverUrl: String(raw.coverUrl || raw.thumbnail || raw.artworkUrl || ''),
                sourceType: 'youtube',
                addedAt: Date.now(),
              };
            })
            .filter((t): t is Track => Boolean(t));
          ytChartsCache = { at: Date.now(), tracks: mapped };
          setChartTracks(mapped);
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoadingFeed(false);
        });
    }
    return () => {
      alive = false;
    };
  }, [isSpotifyMode]);

  const handlePlayTrack = useCallback(
    async (tr: Track) => {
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
      if (tr.sourceType === 'youtube') {
        const resolvedId = await resolveYouTubeIdForTrack(tr.title, tr.artist);
        if (resolvedId) {
          void loadYouTubeTrack(resolvedId, {
            title: tr.title,
            artist: tr.artist,
            thumbnail: tr.coverUrl,
          });
          return;
        }
      }
      playTrack(tr);
    },
    [isSpotifyConnected, playUri, loadYouTubeTrack, playTrack]
  );

  // Selección rápida (3 filas × columnas de 48px)
  const quickTracks = useMemo<Track[]>(() => {
    const history = playbackHistoryService
      .getAll()
      .map((e) => e.track)
      .filter((t) => (isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'));
    const pool = isSpotifyMode
      ? [...spotifyRecentTracks, ...history, ...queue.filter((t) => t.sourceType === 'spotify')]
      : [...history, ...chartTracks, ...queue.filter((t) => t.sourceType !== 'spotify')];
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of pool) {
      const key = t.spotifyUri || t.youtubeId || `${t.title}|${t.artist}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(t);
      if (out.length >= 15) break;
    }
    return out;
  }, [isSpotifyMode, spotifyRecentTracks, chartTracks, queue]);

  const trackColumns = useMemo(() => {
    const cols: Track[][] = [];
    for (let i = 0; i < quickTracks.length; i += 3) {
      cols.push(quickTracks.slice(i, i + 3));
    }
    return cols;
  }, [quickTracks]);

  const videoTracks = useMemo(
    () => (isSpotifyMode ? [] : quickTracks.filter((t) => Boolean(t.youtubeId)).slice(0, 10)),
    [isSpotifyMode, quickTracks]
  );

  const playlistItems = useMemo<HomeShelfItem[]>(() => {
    if (isSpotifyMode) {
      return spotifyPlaylists.map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.total} pistas`,
        coverUrl: p.coverUrl,
        onActivate: () =>
          openCollection({
            kind: 'spotify-playlist',
            id: p.id,
            title: p.name,
            coverUrl: p.coverUrl,
            uri: p.uri,
          }),
      }));
    }
    return ytPlaylists.map((p) => ({
      id: p.id,
      title: p.title,
      subtitle: `${p.total || 0} pistas`,
      coverUrl: p.coverUrl,
      onActivate: () => {
        void loadYouTubePlaylist(p.id, p.title);
      },
    }));
  }, [isSpotifyMode, spotifyPlaylists, ytPlaylists, openCollection, loadYouTubePlaylist]);

  const albumItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode) return [];
    const merged: SpotifyHomeAlbum[] = [
      ...spotifyAlbums.map((a) => ({
        id: a.id,
        name: a.name,
        artist: a.artist,
        coverUrl: a.coverUrl || '',
        spotifyUri: a.uri,
      })),
      ...spFeed.likedAlbums,
      ...spFeed.newReleases,
    ];
    const seen = new Set<string>();
    const out: HomeShelfItem[] = [];
    for (const a of merged) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      out.push({
        id: a.id,
        title: a.name,
        subtitle: a.artist,
        coverUrl: a.coverUrl,
        onActivate: () => void playSpotifyAlbum(a.spotifyUri),
      });
    }
    return out;
  }, [isSpotifyMode, spotifyAlbums, spFeed.likedAlbums, spFeed.newReleases, playSpotifyAlbum]);

  const artistItems = useMemo<HomeShelfItem[]>(() => {
    if (isSpotifyMode && (spFeed.topArtists.length > 0 || spFeed.followedArtists.length > 0)) {
      const trackCoverByArtist = new Map<string, string>();
      for (const tr of [...spotifyRecentTracks, ...spFeed.madeForYou, ...spFeed.moreLikeTopArtist]) {
        const primary = tr.artist.split(',')[0]?.trim().toLowerCase();
        if (primary && tr.coverUrl && !trackCoverByArtist.has(primary)) {
          trackCoverByArtist.set(primary, tr.coverUrl);
        }
      }
      const combined = [...spFeed.topArtists, ...spFeed.followedArtists];
      const seen = new Set<string>();
      const out: HomeShelfItem[] = [];
      for (const a of combined) {
        const k = a.name.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        const photo = a.coverUrl || trackCoverByArtist.get(k) || '';
        out.push({
          id: a.id,
          title: a.name,
          subtitle: a.genres[0] || 'Artista',
          coverUrl: photo,
          round: true,
          onActivate: () => openArtist({ name: a.name, imageUrl: photo }),
        });
        if (out.length >= 20) break;
      }
      return out;
    }
    const seen = new Set<string>();
    const out: HomeShelfItem[] = [];
    for (const tr of quickTracks) {
      const name = tr.artist.split(',')[0]?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({
        id: `artist-${name}`,
        title: name,
        subtitle: 'Artista',
        coverUrl: tr.coverUrl,
        round: true,
        onActivate: () => openArtist({ name, imageUrl: tr.coverUrl }),
      });
      if (out.length >= 16) break;
    }
    return out;
  }, [
    isSpotifyMode,
    spFeed.topArtists,
    spFeed.followedArtists,
    spFeed.madeForYou,
    spFeed.moreLikeTopArtist,
    spotifyRecentTracks,
    quickTracks,
    openArtist,
  ]);

  const newReleaseItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode) return [];
    return spFeed.newReleases.map((a) => ({
      id: `nr-${a.id}`,
      title: a.name,
      subtitle: a.artist,
      coverUrl: a.coverUrl,
      onActivate: () => void playSpotifyAlbum(a.spotifyUri),
    }));
  }, [isSpotifyMode, spFeed.newReleases, playSpotifyAlbum]);

  const madeForYouItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode) return [];
    return spFeed.madeForYou.map((tr) => ({
      id: `mfy-${tr.spotifyUri || tr.id}`,
      title: tr.title,
      subtitle: tr.artist,
      coverUrl: tr.coverUrl,
      onActivate: () => void handlePlayTrack(tr),
    }));
  }, [isSpotifyMode, spFeed.madeForYou, handlePlayTrack]);

  const moreLikeItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode) return [];
    return spFeed.moreLikeTopArtist.map((tr) => ({
      id: `ml-${tr.spotifyUri || tr.id}`,
      title: tr.title,
      subtitle: tr.artist,
      coverUrl: tr.coverUrl,
      onActivate: () => void handlePlayTrack(tr),
    }));
  }, [isSpotifyMode, spFeed.moreLikeTopArtist, handlePlayTrack]);

  const followedArtistItems = useMemo<HomeShelfItem[]>(() => {
    if (!isSpotifyMode || spFeed.followedArtists.length === 0) return [];
    const topIds = new Set(spFeed.topArtists.slice(0, 8).map((a) => a.name.toLowerCase()));
    return spFeed.followedArtists
      .filter((a) => !topIds.has(a.name.toLowerCase()))
      .slice(0, 18)
      .map((a) => ({
        id: `fol-${a.id}`,
        title: a.name,
        subtitle: a.genres[0] || 'Siguiendo',
        coverUrl: a.coverUrl,
        round: true,
        onActivate: () => openArtist({ name: a.name, imageUrl: a.coverUrl }),
      }));
  }, [isSpotifyMode, spFeed.followedArtists, spFeed.topArtists, openArtist]);

  const topArtistSeedCover = spFeed.topArtists[0]?.coverUrl || artistItems[0]?.coverUrl || '';

  // Hero slides 1:1 (`hero.rs`: Greeting + Gacha Surprise + Featured Playlist / Top Artist)
  const heroSlides = useMemo<MochyHeroSlide[]>(() => {
    const slides: MochyHeroSlide[] = [
      {
        id: 'greeting',
        kind: 'greeting',
        reason: isSpotifyMode ? 'Spotify Connect · Aura Studio' : 'YouTube Music · Estudio',
        title: greetingText(),
        subtitle: currentTrack
          ? `Escuchando ahora: ${currentTrack.title} — ${currentTrack.artist}`
          : 'Tu música, tus listas y tus artistas listos en un clic.',
        coverUrl: currentTrack?.coverUrl || quickTracks[0]?.coverUrl || playlistItems[0]?.coverUrl,
        primaryLabel: 'Reproducir',
        onPrimary: () => {
          if (isSpotifyMode) void playSpotifyDJ();
          else if (quickTracks[0]) void handlePlayTrack(quickTracks[0]);
          else setTab('search');
        },
        secondaryLabel: 'Buscar',
        onSecondary: () => setTab('search'),
      },
    ];

    if (quickTracks.length > 1) {
      slides.push({
        id: 'gacha-surprise',
        kind: 'gacha',
        reason: 'Sorpresa · Selección aleatoria',
        title: '¿Qué suena ahora?',
        subtitle: 'Gira la ruleta y lanza una pista sorpresa de tu rotación reciente.',
        coverUrl: quickTracks[1]?.coverUrl || quickTracks[0]?.coverUrl,
        primaryLabel: 'Sorpréndeme',
        onPrimary: () => {
          const pick = quickTracks[Math.floor(Math.random() * quickTracks.length)];
          if (pick) void handlePlayTrack(pick);
        },
        secondaryLabel: 'Biblioteca',
        onSecondary: () => setTab('library'),
      });
    }

    if (playlistItems[0]) {
      slides.push({
        id: `hero-pl-${playlistItems[0].id}`,
        kind: 'regular',
        reason: 'Destacado de tu biblioteca',
        title: playlistItems[0].title,
        subtitle: playlistItems[0].subtitle,
        coverUrl: playlistItems[0].coverUrl,
        primaryLabel: 'Escuchar lista',
        onPrimary: playlistItems[0].onActivate,
      });
    }

    if (artistItems[0]) {
      slides.push({
        id: `hero-art-${artistItems[0].id}`,
        kind: 'regular',
        reason: 'Tu artista destacado',
        title: artistItems[0].title,
        subtitle: artistItems[0].subtitle,
        coverUrl: artistItems[0].coverUrl,
        seedCoverUrl: artistItems[0].coverUrl,
        seedRound: true,
        primaryLabel: 'Ver artista',
        onPrimary: artistItems[0].onActivate,
      });
    }
    return slides;
  }, [
    isSpotifyMode,
    currentTrack,
    quickTracks,
    playlistItems,
    artistItems,
    playSpotifyDJ,
    handlePlayTrack,
    setTab,
  ]);

  const gachaCovers = useMemo(
    () => quickTracks.map((t) => t.coverUrl).filter((u): u is string => Boolean(u)).slice(0, 10),
    [quickTracks]
  );

  // Vista expandida «Ver todo» dentro de Inicio (volver con botón `arrowLeft` oficial de Mochy o Escape)
  if (expandedShelf) {
    const totalCount =
      expandedShelf.kind === 'tracks' || expandedShelf.kind === 'videos'
        ? expandedShelf.tracks?.length || 0
        : expandedShelf.items?.length || 0;

    return (
      <div className="w-full min-h-full px-[24px] py-[22px] pb-[36px] select-none">
        <header className="mb-[20px] flex items-center gap-[14px]">
          <button
            type="button"
            onClick={() => setExpandedShelf(null)}
            aria-label="Volver a Inicio"
            className="lg-surface w-[34px] h-[34px] rounded-full hover:bg-[var(--lg-surface-hover)] active:scale-[0.92] flex items-center justify-center text-white/85 hover:text-white transition-[background-color,transform] duration-150 cursor-pointer shrink-0"
          >
            <MochyIcon name="arrowLeft" size={16} />
          </button>
          <div className="min-w-0">
            {expandedShelf.label && (
              <p className="text-[11.5px] font-semibold text-white/48 leading-tight">
                {expandedShelf.label}
              </p>
            )}
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-white leading-tight truncate">
              {expandedShelf.title}
            </h1>
            <p className="text-[12px] text-white/50 mt-[2px] tabular-nums">
              {totalCount} {totalCount === 1 ? 'elemento' : 'elementos'}
            </p>
          </div>
        </header>

        {expandedShelf.kind === 'tracks' && expandedShelf.tracks ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-[18px] gap-y-[6px]">
            {expandedShelf.tracks.map((tr) => {
              const dur = fmtDur(tr.duration);
              const thumb = tr.coverUrl ? optimizeThumbnailUrl(tr.coverUrl, 120) : '';
              return (
                <div
                  key={`exp-tr-${tr.spotifyUri || tr.youtubeId || tr.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => void handlePlayTrack(tr)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handlePlayTrack(tr);
                    }
                  }}
                  className="group h-[52px] px-[8px] rounded-[10px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.99] flex items-center gap-[12px] transition-[transform,background-color] duration-150 cursor-pointer"
                >
                  <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={tr.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover ${
                          isLetterboxedYouTubeCover(thumb) ? 'scale-[1.36]' : ''
                        }`}
                      />
                    ) : (
                      <Music className="w-4 h-4 text-white/35" />
                    )}
                    <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <MochyIcon name="play" size={12} className="text-white translate-x-[0.5px]" />
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-white truncate leading-tight">
                      {tr.title}
                    </p>
                    <p className="text-[12px] text-white/55 truncate mt-[2px] leading-tight">
                      {tr.artist}
                    </p>
                  </div>
                  {dur && (
                    <span className="font-mono text-[11.5px] tabular-nums text-white/45 shrink-0">
                      {dur}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : expandedShelf.kind === 'videos' && expandedShelf.tracks ? (
          <div className="flex flex-wrap gap-[16px]">
            {expandedShelf.tracks.map((tr) => (
              <VideoCard
                key={`exp-vid-${tr.youtubeId || tr.id}`}
                track={tr}
                onPlay={() => void handlePlayTrack(tr)}
              />
            ))}
          </div>
        ) : expandedShelf.kind === 'collections' && expandedShelf.items ? (
          <div className="flex flex-wrap gap-[16px]">
            {expandedShelf.items.map((item) => (
              <CollectionCard key={`exp-col-${item.id}`} item={item} />
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-[14px]">
            {(expandedShelf.items || []).map((item) => (
              <CoverCard key={`exp-cov-${item.id}`} item={item} />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full min-h-full pb-[32px] select-none">
      {/* 1. Frameless Full-Bleed Ambient Hero Banner (`hero.rs`) */}
      <MochyHomeHero slides={heroSlides} gachaCovers={gachaCovers} />

      {/* 2. Estanterías Mochy-Desktop (`home.rs` + `shelves.rs` sin scrollbars horizontales) */}
      <div className="space-y-[26px]">
        {/* Shelf 1: Kind::Tracks — Selección rápida / Escucha de nuevo (3 filas × columnas 48px) */}
        {loadingFeed && trackColumns.length === 0 ? (
          <div className="px-[24px] py-6 flex items-center gap-2 text-[13px] text-white/55">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Cargando canciones...</span>
          </div>
        ) : trackColumns.length === 0 ? (
          <div className="px-[24px] py-4 flex items-center gap-2 text-[13px] text-white/45">
            <Sparkles className="w-4 h-4" />
            <span>Busca o reproduce una canción para poblar tu inicio.</span>
          </div>
        ) : (
          <MochyShelfCarousel
            title="Selección rápida"
            label="Para empezar ahora"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Selección rápida',
                label: 'Para empezar ahora',
                kind: 'tracks',
                tracks: quickTracks,
              })
            }
          >
            {trackColumns.map((col, colIdx) => (
              <div key={colIdx} className="shrink-0 w-[290px] sm:w-[316px] flex flex-col gap-[6px]">
                {col.map((tr) => {
                  const dur = fmtDur(tr.duration);
                  const thumb = tr.coverUrl ? optimizeThumbnailUrl(tr.coverUrl, 120) : '';
                  return (
                    <div
                      key={tr.spotifyUri || tr.youtubeId || tr.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handlePlayTrack(tr)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handlePlayTrack(tr);
                        }
                      }}
                      className="group h-[48px] px-[6px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] active:scale-[0.98] flex items-center gap-[10px] transition-[transform,background-color] duration-150 cursor-pointer"
                    >
                      <div className="lg-surface relative w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={tr.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover ${
                              isLetterboxedYouTubeCover(thumb) ? 'scale-[1.36]' : ''
                            }`}
                          />
                        ) : (
                          <Music className="w-4 h-4 text-white/35" />
                        )}
                        <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <MochyIcon name="play" size={12} className="text-white translate-x-[0.5px]" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold text-white truncate leading-tight">
                          {tr.title}
                        </p>
                        <p className="text-[11.5px] text-white/55 truncate mt-[2px] leading-tight">
                          {tr.artist}
                        </p>
                      </div>
                      {dur && (
                        <span className="font-mono text-[11px] tabular-nums text-white/42 pr-[4px] shrink-0">
                          {dur}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 2: Kind::Collections — Tus Playlists (`168 × 206 px`) */}
        {isSpotifyMode && isLoadingSpotifyPlaylists && playlistItems.length === 0 ? (
          <div className="px-[24px] py-4 flex items-center gap-2 text-[13px] text-white/55">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Sincronizando playlists...</span>
          </div>
        ) : playlistItems.length > 0 ? (
          <MochyShelfCarousel
            title="Tus Playlists"
            label={isSpotifyMode ? 'Spotify' : 'YouTube Music'}
            onViewAll={() =>
              setExpandedShelf({
                title: 'Tus Playlists',
                label: isSpotifyMode ? 'Spotify' : 'YouTube Music',
                kind: 'collections',
                items: playlistItems,
              })
            }
          >
            {playlistItems.map((item) => (
              <CollectionCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        ) : null}

        {/* Shelf 3: Kind::Covers (round) — Tus artistas favoritos con fotos reales */}
        {artistItems.length > 0 && (
          <MochyShelfCarousel
            title="Tus artistas favoritos"
            label="Escuchados por ti"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Tus artistas favoritos',
                label: 'Escuchados por ti',
                kind: 'covers',
                items: artistItems,
              })
            }
          >
            {artistItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 4: Más como <Tu artista principal> con foto circular `30×30px` (`HEADER_COVER`) */}
        {moreLikeItems.length > 0 && (
          <MochyShelfCarousel
            title={spFeed.topArtistName ? `Más como ${spFeed.topArtistName}` : 'Recomendados para ti'}
            label="Basado en tu escucha"
            seedCoverUrl={topArtistSeedCover}
            seedRound
            onViewAll={() =>
              setExpandedShelf({
                title: spFeed.topArtistName ? `Más como ${spFeed.topArtistName}` : 'Recomendados para ti',
                label: 'Basado en tu escucha',
                kind: 'covers',
                items: moreLikeItems,
              })
            }
          >
            {moreLikeItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 5: Especialmente para ti (`madeForYou`) */}
        {madeForYouItems.length > 0 && (
          <MochyShelfCarousel
            title="Especialmente para ti"
            label="Tu mezcla personal"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Especialmente para ti',
                label: 'Tu mezcla personal',
                kind: 'covers',
                items: madeForYouItems,
              })
            }
          >
            {madeForYouItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 6: Novedades (`newReleases`) */}
        {newReleaseItems.length > 0 && (
          <MochyShelfCarousel
            title="Novedades"
            label="Lanzamientos recientes"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Novedades',
                label: 'Lanzamientos recientes',
                kind: 'covers',
                items: newReleaseItems,
              })
            }
          >
            {newReleaseItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 7: Álbumes guardados */}
        {albumItems.length > 0 && (
          <MochyShelfCarousel
            title="Álbumes guardados"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Álbumes guardados',
                label: 'Tu colección',
                kind: 'covers',
                items: albumItems,
              })
            }
          >
            {albumItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {/* Shelf 8: Artistas que sigues (Spotify) o Vídeos musicales (YouTube HD) */}
        {followedArtistItems.length > 0 && (
          <MochyShelfCarousel
            title="Artistas que sigues"
            label="Tu radar"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Artistas que sigues',
                label: 'Tu radar',
                kind: 'covers',
                items: followedArtistItems,
              })
            }
          >
            {followedArtistItems.map((item) => (
              <CoverCard key={item.id} item={item} />
            ))}
          </MochyShelfCarousel>
        )}

        {videoTracks.length > 0 && (
          <MochyShelfCarousel
            title="Vídeos musicales"
            label="YouTube HD"
            onViewAll={() =>
              setExpandedShelf({
                title: 'Vídeos musicales',
                label: 'YouTube HD',
                kind: 'videos',
                tracks: videoTracks,
              })
            }
          >
            {videoTracks.map((tr) => (
              <VideoCard key={tr.youtubeId || tr.id} track={tr} onPlay={() => void handlePlayTrack(tr)} />
            ))}
          </MochyShelfCarousel>
        )}
      </div>
    </div>
  );
});

MochyHomePage.displayName = 'MochyHomePage';
export default MochyHomePage;
