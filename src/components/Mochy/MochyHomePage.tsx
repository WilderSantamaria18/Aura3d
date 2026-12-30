import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { MochyHomeHero, type MochyHeroSlide } from './MochyHomeHero';
import { MochyShelfCarousel } from './MochyShelfCarousel';
import { MochyIcon } from './MochyIcons';
import {
  MochyCollectionCard,
  MochyCoverCard,
  MochySkeletonShelf,
  MochyTrackGrid,
  MochyVideoCard,
  arrangeHomeRows,
  buildCollectionRouteForItem,
  detectShelfLook,
  feedItemToTrack,
  type HomeFeedItem,
  type HomeShelfRow,
} from './MochyHomeShelves';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService, type YouTubePlaylistSummary } from '../../services/youtubeAuthService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { resolveYouTubeIdForTrack } from '../../services/linerRadioService';
import { localProfilesService } from '../../services/localProfilesService';
import type { Track } from '../../types/audio';

interface HomeChip {
  title: string;
  params: string | null;
}

interface ExpandedHomeShelf {
  row: HomeShelfRow;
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

interface YtHomeCacheEntry {
  at: number;
  chips: HomeChip[];
  sections: HomeShelfRow[];
  continuation: string | null;
}

const ytHomeCache = new Map<string, YtHomeCacheEntry>();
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
    ytHomeCache.clear();
    spHomeFeedCache = null;
  });
}

function normalizeRawSpotifyTrack(raw: Record<string, unknown>, idx: number): Track | null {
  const title = String(raw.title || raw.name || '').trim();
  if (!title) return null;
  const artist = String(raw.artist || raw.artistName || 'Artista').trim();
  const spotifyUri =
    typeof raw.spotifyUri === 'string'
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

function trackToFeedItem(tr: Track): HomeFeedItem {
  return {
    kind: 'song',
    id: tr.spotifyUri || tr.youtubeId || tr.id,
    title: tr.title,
    subtitle: tr.artist,
    artist: tr.artist,
    album: tr.album,
    duration: tr.duration,
    coverUrl: tr.coverUrl,
    youtubeId: tr.youtubeId,
    spotifyUri: tr.spotifyUri,
    sourceType: tr.sourceType === 'spotify' ? 'spotify' : tr.sourceType === 'local' ? 'local' : 'youtube',
  };
}

function greetingText(profileName?: string): string {
  const clean = (profileName || '').trim();
  if (clean && clean.toLowerCase() !== 'principal' && clean.toLowerCase() !== 'perfil') {
    return `Hola, ${clean.split(/\s+/)[0]}`;
  }
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

function mapRawHomeSection(raw: Record<string, unknown>, idx: number): HomeShelfRow | null {
  const title = String(raw.title || '').trim();
  const rawItems = Array.isArray(raw.items) ? (raw.items as Array<Record<string, unknown>>) : [];
  if (!title || rawItems.length === 0) return null;

  const items: HomeFeedItem[] = rawItems
    .map((it): HomeFeedItem | null => {
      const kind = String(it.kind || 'song') as HomeFeedItem['kind'];
      const id = String(it.id || it.youtubeId || it.browseId || it.playlistId || '').trim();
      const itTitle = String(it.title || '').trim();
      if (!id || !itTitle) return null;
      return {
        kind,
        id,
        title: itTitle,
        subtitle: typeof it.subtitle === 'string' ? it.subtitle : undefined,
        artist: typeof it.artist === 'string' ? it.artist : undefined,
        author: typeof it.author === 'string' ? it.author : undefined,
        album: typeof it.album === 'string' ? it.album : undefined,
        year: typeof it.year === 'number' ? it.year : null,
        duration: Number(it.duration) || 0,
        explicit: Boolean(it.explicit),
        isVideo: Boolean(it.isVideo),
        isRadio: Boolean(it.isRadio),
        musicVideoType: typeof it.musicVideoType === 'string' ? it.musicVideoType : undefined,
        thumbnail: typeof it.thumbnail === 'string' ? it.thumbnail : undefined,
        coverUrl: typeof it.coverUrl === 'string' ? it.coverUrl : typeof it.thumbnail === 'string' ? it.thumbnail : undefined,
        browseId: typeof it.browseId === 'string' ? it.browseId : undefined,
        playlistId: typeof it.playlistId === 'string' ? it.playlistId : undefined,
        youtubeId: typeof it.youtubeId === 'string' ? it.youtubeId : undefined,
        sourceType: 'youtube',
      };
    })
    .filter((x): x is HomeFeedItem => Boolean(x));

  if (items.length === 0) return null;
  return {
    key: `yt-sec-${idx}-${title.toLowerCase().replace(/\s+/g, '-')}`,
    title,
    label: typeof raw.label === 'string' ? raw.label : undefined,
    seedCoverUrl: typeof raw.thumbnail === 'string' ? raw.thumbnail : undefined,
    seedRound: typeof raw.moreBrowseId === 'string' && raw.moreBrowseId.startsWith('UC'),
    look: 'auto',
    moreBrowseId: typeof raw.moreBrowseId === 'string' ? raw.moreBrowseId : null,
    moreParams: typeof raw.moreParams === 'string' ? raw.moreParams : null,
    items,
  };
}

/**
 * MochyHomePage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/home.rs` + `hero.rs` + `shelves.rs` + `sections.rs`:
 *  - Feed real `FEmusic_home` (YouTube Music) con `chips` en vivo y paginación `continuation`.
 *  - Feed real `home-feed` (Spotify) con chips (`Todo · Para ti · Álbumes · Artistas · Podcasts`) + **DJ Fabi** (solo Premium).
 *  - TODA tarjeta de álbum, playlist o Mix abre **`MochyCollectionView`** con todas sus canciones cargadas.
 */
export const MochyHomePage: React.FC = React.memo(() => {
  const { setTab, openCollection, openArtist, setSongDetailsTrack, homeHiddenSections, hideExplicitSongs } =
    useMochyStore(
      useShallow((s) => ({
        setTab: s.setTab,
        openCollection: s.openCollection,
        openArtist: s.openArtist,
        setSongDetailsTrack: s.setSongDetailsTrack,
        homeHiddenSections: s.homeHiddenSections,
        hideExplicitSongs: s.hideExplicitSongs,
      }))
    );

  const { activeMusicPlatform, isSpotifyConnected, currentTrack, favorites, playlists } =
    usePlayerStore(
      useShallow((s) => ({
        activeMusicPlatform: s.activeMusicPlatform,
        isSpotifyConnected: s.isSpotifyConnected,
        currentTrack: s.currentTrack,
        favorites: s.favorites,
        playlists: s.playlists,
      }))
    );

  const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
  const {
    isSpotifyPremium,
    spotifyProfileName,
    spotifyPlaylists,
    spotifyAlbums,
    spotifyRecentTracks,
    isLoadingSpotifyPlaylists,
    playUri,
    playSpotifyAlbum,
    playSpotifyDJ,
  } = useSpotifyPlayer();

  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const [ytChips, setYtChips] = useState<HomeChip[]>([]);
  const [activeYtChipParams, setActiveYtChipParams] = useState<string>('');
  const [activeSpChip, setActiveSpChip] = useState<'all' | 'foryou' | 'albums' | 'artists' | 'podcasts'>('all');
  const [ytSections, setYtSections] = useState<HomeShelfRow[]>([]);
  const [ytContinuation, setYtContinuation] = useState<string | null>(null);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>([]);
  const [ytUserName, setYtUserName] = useState<string>('');
  const [spFeed, setSpFeed] = useState<SpotifyHomeFeedData>(() => spHomeFeedCache?.data || EMPTY_SP_FEED);
  const [spPodcasts, setSpPodcasts] = useState<
    Array<{ id: string; name: string; publisher: string; coverUrl: string; spotifyUri?: string }>
  >([]);
  const [homeMoods, setHomeMoods] = useState<Array<{ title: string; color: string }>>([]);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [expandedShelf, setExpandedShelf] = useState<ExpandedHomeShelf | null>(null);
  const moreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!expandedShelf) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpandedShelf(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedShelf]);

  // Cargar nombre y playlists de YouTube Music si está conectado
  useEffect(() => {
    if (isSpotifyMode) return;
    let alive = true;
    void youtubeAuthService
      .getStatus()
      .then((st) => {
        if (!alive) return;
        if (st.connected && st.user?.name) setYtUserName(st.user.name);
        if (st.connected) return youtubeAuthService.getPlaylists();
        return [];
      })
      .then((list) => {
        if (alive && Array.isArray(list)) setYtPlaylists(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [isSpotifyMode]);

  // Cargar feed real FEmusic_home (YouTube) o home-feed (Spotify)
  useEffect(() => {
    let alive = true;

    if (isSpotifyMode) {
      if (!spHomeFeedCache || Date.now() - spHomeFeedCache.at > 120_000) {
        setLoadingFeed(true);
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
              return {
                id: a.id || `sp-art-${idx}`,
                name,
                coverUrl: (a.coverUrl || a.imageUrl || a.images?.[0]?.url || '').trim(),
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
              const id = String(alb.id || `sp-alb-${idx}`).replace(/^spotify:album:/i, '');
              return {
                id,
                name,
                artist: (alb.artist || 'Álbum').trim(),
                coverUrl: (alb.coverUrl || '').trim(),
                total: alb.total,
                spotifyUri: alb.spotifyUri || alb.uri || `spotify:album:${id}`,
              };
            };

            const hydrated: SpotifyHomeFeedData = {
              topArtistName: typeof json.topArtistName === 'string' ? json.topArtistName : topArtists[0]?.name || '',
              topArtists,
              followedArtists,
              newReleases: (Array.isArray(json.newReleases) ? json.newReleases : [])
                .map(mapAlbum)
                .filter((x: SpotifyHomeAlbum | null): x is SpotifyHomeAlbum => Boolean(x)),
              likedAlbums: (Array.isArray(json.likedAlbums) ? json.likedAlbums : [])
                .map(mapAlbum)
                .filter((x: SpotifyHomeAlbum | null): x is SpotifyHomeAlbum => Boolean(x)),
              madeForYou: (Array.isArray(json.madeForYou) ? json.madeForYou : [])
                .map((raw: Record<string, unknown>, idx: number) => normalizeRawSpotifyTrack(raw, idx))
                .filter((t: Track | null): t is Track => Boolean(t)),
              moreLikeTopArtist: (Array.isArray(json.moreLikeTopArtist) ? json.moreLikeTopArtist : [])
                .map((raw: Record<string, unknown>, idx: number) => normalizeRawSpotifyTrack(raw, idx))
                .filter((t: Track | null): t is Track => Boolean(t)),
            };

            spHomeFeedCache = { at: Date.now(), data: hydrated };
            setSpFeed(hydrated);
            if (Array.isArray(json.podcasts)) {
              setSpPodcasts(
                json.podcasts.slice(0, 14).map((p: Record<string, unknown>, idx: number) => ({
                  id: String(p.id || `pod-${idx}`),
                  name: String(p.name || 'Podcast'),
                  publisher: String(p.publisher || 'Spotify'),
                  coverUrl: String(p.coverUrl || ''),
                  spotifyUri: typeof p.spotifyUri === 'string' ? p.spotifyUri : undefined,
                }))
              );
            }
          })
          .catch(() => undefined)
          .finally(() => {
            if (alive) setLoadingFeed(false);
          });
      }
      return () => {
        alive = false;
      };
    }

    // YouTube Music FEmusic_home (1:1 Mochy-Desktop)
    const key = activeYtChipParams || '__all__';
    const hit = ytHomeCache.get(key);
    if (hit && Date.now() - hit.at < 180_000) {
      if (hit.chips.length > 0) setYtChips(hit.chips);
      setYtSections(hit.sections);
      setYtContinuation(hit.continuation);
      setLoadingFeed(false);
      return () => {
        alive = false;
      };
    }

    setLoadingFeed(true);
    const base = resolveBackendBaseUrl();
    const qs = activeYtChipParams ? `?params=${encodeURIComponent(activeYtChipParams)}` : '';
    void fetch(`${base}/api/mochy/home${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        const chips: HomeChip[] = Array.isArray(data.chips) ? data.chips : [];
        const sections: HomeShelfRow[] = (Array.isArray(data.sections) ? data.sections : [])
          .map((s: Record<string, unknown>, i: number) => mapRawHomeSection(s, i))
          .filter((x: HomeShelfRow | null): x is HomeShelfRow => Boolean(x));
        const cont = typeof data.continuation === 'string' ? data.continuation : null;

        if (!activeYtChipParams && chips.length > 0) setYtChips(chips);
        setYtSections(sections);
        setYtContinuation(cont);
        if (sections.length > 0) {
          ytHomeCache.set(key, { at: Date.now(), chips, sections, continuation: cont });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoadingFeed(false);
      });

    return () => {
      alive = false;
    };
  }, [isSpotifyMode, activeYtChipParams]);

  // Cargar más estantes de FEmusic_home al bajar (continuation)
  const loadMoreYtHome = useCallback(async () => {
    if (isSpotifyMode || !ytContinuation || loadingMore) return;
    setLoadingMore(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(`${base}/api/mochy/home?continuation=${encodeURIComponent(ytContinuation)}`);
      if (!r.ok) return;
      const data = await r.json();
      const extra: HomeShelfRow[] = (Array.isArray(data?.sections) ? data.sections : [])
        .map((s: Record<string, unknown>, i: number) => mapRawHomeSection(s, ytSections.length + i))
        .filter((x: HomeShelfRow | null): x is HomeShelfRow => Boolean(x));
      if (extra.length > 0) {
        setYtSections((prev) => {
          const seen = new Set(prev.map((s) => s.title.toLowerCase()));
          return [...prev, ...extra.filter((s) => !seen.has(s.title.toLowerCase()))];
        });
      }
      setYtContinuation(typeof data?.continuation === 'string' ? data.continuation : null);
    } finally {
      setLoadingMore(false);
    }
  }, [isSpotifyMode, ytContinuation, loadingMore, ytSections.length]);

  useEffect(() => {
    const el = moreSentinelRef.current;
    if (!el || isSpotifyMode || !ytContinuation || loadingMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMoreYtHome();
      },
      { rootMargin: '320px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [isSpotifyMode, ytContinuation, loadingMore, loadMoreYtHome]);

  // Cápsulas de géneros y estados de ánimo
  useEffect(() => {
    let alive = true;
    const base = resolveBackendBaseUrl();
    void fetch(`${base}/api/mochy/moods`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !Array.isArray(data?.sections)) return;
        const flat: Array<{ title: string; color: string }> = [];
        for (const sec of data.sections) {
          for (const it of sec.items || []) {
            if (it?.title) flat.push({ title: String(it.title), color: String(it.color || '#6366f1') });
            if (flat.length >= 12) break;
          }
          if (flat.length >= 12) break;
        }
        setHomeMoods(flat);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Reproducción directa de canción/vídeo
  const handlePlayTrack = useCallback(
    async (tr: Track) => {
      if (tr.spotifyUri && isSpotifyConnected) {
        void playUri(tr.spotifyUri, null, undefined, { track: tr });
        return;
      }
      if (tr.youtubeId) {
        usePlayerStore.getState().setQueue([tr], 0);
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
          const resolvedTrack = { ...tr, youtubeId: resolvedId, id: `yt_${resolvedId}` };
          usePlayerStore.getState().setQueue([resolvedTrack], 0);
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

  // Acción unificada 1:1 (`mod.rs::activate` + `opens`):
  //   - Álbum / Playlist / Mix -> SIEMPRE abre `MochyCollectionView` con todas sus pistas
  //   - Artista -> abre `MochyArtistPage`
  //   - Canción / Vídeo -> reproduce de inmediato
  const handleOpenItem = useCallback(
    (item: HomeFeedItem) => {
      if (item.onOpen) {
        item.onOpen();
        return;
      }
      if (item.kind === 'artist') {
        openArtist({ name: item.title, imageUrl: item.coverUrl || item.thumbnail });
        return;
      }
      if (item.kind === 'album' || item.kind === 'playlist') {
        const route = buildCollectionRouteForItem(item, isSpotifyMode);
        if (route) {
          openCollection(route);
          return;
        }
      }
      void handlePlayTrack(feedItemToTrack(item));
    },
    [isSpotifyMode, openArtist, openCollection, handlePlayTrack]
  );

  const handlePlayDirectItem = useCallback(
    (item: HomeFeedItem) => {
      if (item.onPlayDirect) {
        item.onPlayDirect();
        return;
      }
      if (item.kind === 'album' && item.spotifyUri) {
        void playSpotifyAlbum(item.spotifyUri);
        return;
      }
      if (item.kind === 'playlist' && item.spotifyUri) {
        void playUri(item.spotifyUri, item.spotifyUri);
        return;
      }
      if (item.kind === 'album' || item.kind === 'playlist') {
        // Para YouTube Music, abrimos la colección completa al pulsar si aún no hay lista en memoria
        handleOpenItem(item);
        return;
      }
      void handlePlayTrack(feedItemToTrack(item));
    },
    [playSpotifyAlbum, playUri, handleOpenItem, handlePlayTrack]
  );

  const handleMoreItem = useCallback(
    (item: HomeFeedItem) => {
      if (item.kind === 'song' || item.kind === 'video') {
        setSongDetailsTrack(feedItemToTrack(item));
      } else {
        handleOpenItem(item);
      }
    },
    [setSongDetailsTrack, handleOpenItem]
  );

  // Construir secciones personales (`sections.rs`)
  const historyTracks = useMemo<Track[]>(() => {
    const raw = playbackHistoryService
      .getAll()
      .map((e) => e.track)
      .filter((t) => (isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'));
    return isSpotifyMode ? [...spotifyRecentTracks, ...raw] : raw;
  }, [isSpotifyMode, spotifyRecentTracks]);

  const yourPlaylistsItems = useMemo<HomeFeedItem[]>(() => {
    if (isSpotifyMode) {
      return spotifyPlaylists.map((p) => ({
        kind: 'playlist' as const,
        id: p.id,
        playlistId: p.id,
        title: p.name,
        author: 'Spotify',
        subtitle:
          p.total > 0 ? `${p.total} ${p.total === 1 ? 'canción' : 'canciones'}` : 'Playlist',
        coverUrl: p.coverUrl,
        spotifyUri: p.uri,
        sourceType: 'spotify' as const,
      }));
    }
    const ytMapped: HomeFeedItem[] = ytPlaylists.map((p) => ({
      kind: 'playlist',
      id: p.id,
      playlistId: p.id,
      title: p.title,
      author: p.owner || 'YouTube Music',
      subtitle:
        p.total > 0 ? `${p.total} ${p.total === 1 ? 'canción' : 'canciones'}` : 'Playlist',
      coverUrl: p.coverUrl,
      sourceType: 'youtube',
    }));
    const localMapped: HomeFeedItem[] = playlists.map((pl) => ({
      kind: 'playlist',
      id: pl.id,
      playlistId: pl.id,
      title: pl.name,
      author: 'Local',
      subtitle: `${pl.tracks.length} ${pl.tracks.length === 1 ? 'canción' : 'canciones'}`,
      coverUrl: pl.tracks[0]?.coverUrl || '',
      sourceType: 'local',
      onOpen: () =>
        openCollection({
          kind: 'local-playlist',
          id: pl.id,
          title: pl.name,
          coverUrl: pl.tracks[0]?.coverUrl || '',
        }),
    }));
    return [...ytMapped, ...localMapped];
  }, [isSpotifyMode, spotifyPlaylists, ytPlaylists, playlists, openCollection]);

  const recentlyPlayedItems = useMemo<HomeFeedItem[]>(() => {
    const out: HomeFeedItem[] = [];
    const likedFiltered = favorites.filter((t) =>
      isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
    );
    if (likedFiltered.length > 0 && !homeHiddenSections.includes('favorites')) {
      out.push({
        kind: 'playlist',
        id: 'liked',
        title: 'Me gusta',
        subtitle: `${likedFiltered.length} canciones`,
        coverUrl: likedFiltered[0]?.coverUrl || '',
        onOpen: () => openCollection({ kind: 'liked', id: 'liked', title: 'Me gusta' }),
      });
    }
    const recent = historyTracks.slice(0, 8).map(trackToFeedItem);
    const pls = yourPlaylistsItems.slice(0, 4);
    const rounds = Math.max(recent.length, pls.length);
    for (let i = 0; i < rounds; i++) {
      if (recent[i]) out.push(recent[i]);
      if (pls[i]) out.push(pls[i]);
    }
    return out;
  }, [favorites, isSpotifyMode, homeHiddenSections, historyTracks, yourPlaylistsItems, openCollection]);

  // Secciones de Spotify formateadas en `HomeShelfRow`
  const spotifyFeedSections = useMemo<HomeShelfRow[]>(() => {
    if (!isSpotifyMode) return [];
    const rows: HomeShelfRow[] = [];

    if (
      (activeSpChip === 'all' || activeSpChip === 'artists') &&
      (spFeed.topArtists.length > 0 || spFeed.followedArtists.length > 0)
    ) {
      const seen = new Set<string>();
      const items: HomeFeedItem[] = [];
      for (const a of [...spFeed.topArtists, ...spFeed.followedArtists]) {
        const k = a.name.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        items.push({
          kind: 'artist',
          id: a.id,
          title: a.name,
          subtitle: a.genres[0] || 'Artista',
          coverUrl: a.coverUrl,
          sourceType: 'spotify',
        });
      }
      rows.push({
        key: 'sp-top-artists',
        title: 'Tus artistas favoritos',
        label: 'Escuchados por ti',
        look: 'covers',
        items,
      });
    }

    if ((activeSpChip === 'all' || activeSpChip === 'foryou') && spFeed.moreLikeTopArtist.length > 0) {
      rows.push({
        key: 'sp-more-like',
        title: spFeed.topArtistName ? `Más como ${spFeed.topArtistName}` : 'Recomendados para ti',
        label: 'Basado en tu escucha',
        seedCoverUrl: spFeed.topArtists[0]?.coverUrl || '',
        seedRound: true,
        look: 'covers',
        items: spFeed.moreLikeTopArtist.map(trackToFeedItem),
      });
    }

    if ((activeSpChip === 'all' || activeSpChip === 'foryou') && spFeed.madeForYou.length > 0) {
      rows.push({
        key: 'sp-made-for-you',
        title: 'Especialmente para ti',
        label: 'Tu mezcla personal',
        look: 'covers',
        items: spFeed.madeForYou.map(trackToFeedItem),
      });
    }

    if ((activeSpChip === 'all' || activeSpChip === 'albums') && spFeed.newReleases.length > 0) {
      rows.push({
        key: 'sp-new-releases',
        title: 'Novedades',
        label: 'Lanzamientos recientes',
        look: 'covers',
        items: spFeed.newReleases.map((a) => ({
          kind: 'album',
          id: a.id,
          title: a.name,
          artist: a.artist,
          subtitle: a.artist,
          coverUrl: a.coverUrl,
          spotifyUri: a.spotifyUri,
          sourceType: 'spotify',
        })),
      });
    }

    if ((activeSpChip === 'all' || activeSpChip === 'albums') && (spotifyAlbums.length > 0 || spFeed.likedAlbums.length > 0)) {
      const merged = [
        ...spotifyAlbums.map((a) => ({
          id: a.id,
          name: a.name,
          artist: a.artist,
          coverUrl: a.coverUrl || '',
          spotifyUri: a.uri,
        })),
        ...spFeed.likedAlbums,
      ];
      rows.push({
        key: 'sp-saved-albums',
        title: 'Álbumes guardados',
        label: 'Tu colección',
        look: 'covers',
        items: merged.map((a) => ({
          kind: 'album',
          id: String(a.id).replace(/^spotify:album:/i, ''),
          title: a.name,
          artist: a.artist,
          subtitle: a.artist,
          coverUrl: a.coverUrl,
          spotifyUri: a.spotifyUri,
          sourceType: 'spotify',
        })),
      });
    }

    if (
      (activeSpChip === 'all' || activeSpChip === 'podcasts') &&
      !homeHiddenSections.includes('podcasts') &&
      spPodcasts.length > 0
    ) {
      rows.push({
        key: 'sp-podcasts',
        title: 'Podcasts y programas',
        label: 'Spotify',
        look: 'covers',
        items: spPodcasts.map((pod) => ({
          kind: 'playlist',
          id: pod.id,
          title: pod.name,
          subtitle: pod.publisher,
          coverUrl: pod.coverUrl,
          spotifyUri: pod.spotifyUri,
          sourceType: 'spotify',
          onOpen: () => {
            if (pod.spotifyUri) void playUri(pod.spotifyUri, pod.spotifyUri);
          },
        })),
      });
    }

    return rows;
  }, [isSpotifyMode, activeSpChip, spFeed, spotifyAlbums, spPodcasts, homeHiddenSections, playUri]);

  // Orden exacto de `sections.rs::arrange`
  const arrangedRows = useMemo<HomeShelfRow[]>(() => {
    const showAll = !isSpotifyMode || activeSpChip === 'all';
    const historyItems = historyTracks.map(trackToFeedItem);
    const ranked = historyTracks.slice(0, 18).map(trackToFeedItem);

    return arrangeHomeRows({
      recentlyPlayed: showAll ? recentlyPlayedItems : [],
      mostPlayed: showAll ? ranked : [],
      history: showAll && !activeYtChipParams ? historyItems : [],
      yourPlaylists: showAll && !activeYtChipParams ? yourPlaylistsItems : [],
      feedSections: isSpotifyMode ? spotifyFeedSections : ytSections,
      hideExplicit: hideExplicitSongs,
      hiddenSections: homeHiddenSections,
    });
  }, [
    isSpotifyMode,
    activeSpChip,
    activeYtChipParams,
    recentlyPlayedItems,
    historyTracks,
    yourPlaylistsItems,
    spotifyFeedSections,
    ytSections,
    hideExplicitSongs,
    homeHiddenSections,
  ]);

  // Pool rápido para el Hero + Ruleta Gacha: priorizar descubrimientos frescos fuera del historial reciente
  const quickHeroTracks = useMemo<HomeFeedItem[]>(() => {
    const recentIds = new Set(
      historyTracks.slice(0, 15).flatMap((t) => [t.id, t.youtubeId, t.spotifyUri].filter(Boolean) as string[])
    );
    const fromFeed = arrangedRows
      .flatMap((r) => r.items)
      .filter((i) => (i.kind === 'song' || i.kind === 'video') && !recentIds.has(i.id) && !(i.youtubeId && recentIds.has(i.youtubeId)) && !(i.spotifyUri && recentIds.has(i.spotifyUri)))
      .slice(0, 12);
    if (fromFeed.length >= 6) return fromFeed;
    const fromHistory = historyTracks.slice(0, 10).map(trackToFeedItem);
    return [...fromFeed, ...fromHistory].slice(0, 12);
  }, [historyTracks, arrangedRows]);

  const gachaCovers = useMemo(
    () =>
      quickHeroTracks
        .map((t) => t.coverUrl || t.thumbnail || '')
        .filter(Boolean)
        .slice(0, 10),
    [quickHeroTracks]
  );

  const profileGreetingName = isSpotifyMode
    ? spotifyProfileName
    : ytUserName || localProfilesService.getActive().name;

  const heroSlides = useMemo<MochyHeroSlide[]>(() => {
    const slides: MochyHeroSlide[] = [
      {
        id: 'greeting',
        kind: 'greeting',
        reason: isSpotifyMode ? 'Spotify Connect · Aura Studio' : 'YouTube Music · Inicio',
        title: greetingText(profileGreetingName),
        subtitle: currentTrack
          ? `Escuchando ahora: ${currentTrack.title} — ${currentTrack.artist}`
          : 'Tus listas, álbumes y recomendaciones listos en un clic.',
        coverUrl:
          currentTrack?.coverUrl ||
          quickHeroTracks[0]?.coverUrl ||
          yourPlaylistsItems[0]?.coverUrl,
        primaryLabel: 'Reproducir',
        onPrimary: () => {
          if (isSpotifyMode) void playSpotifyDJ();
          else if (quickHeroTracks[0]) void handlePlayTrack(feedItemToTrack(quickHeroTracks[0]));
          else setTab('search');
        },
        secondaryLabel: 'Buscar',
        onSecondary: () => setTab('search'),
      },
    ];

    if (quickHeroTracks.length > 1) {
      slides.push({
        id: 'gacha-surprise',
        kind: 'gacha',
        reason: 'Sorpresa · Selección aleatoria',
        title: '¿Qué suena ahora?',
        subtitle: 'Gira la ruleta y lanza una pista sorpresa de tu rotación.',
        coverUrl: quickHeroTracks[1]?.coverUrl || quickHeroTracks[0]?.coverUrl,
        primaryLabel: 'Sorpréndeme',
        onPrimary: () => {
          const pick = quickHeroTracks[Math.floor(Math.random() * quickHeroTracks.length)];
          if (pick) void handlePlayTrack(feedItemToTrack(pick));
        },
        secondaryLabel: 'Biblioteca',
        onSecondary: () => setTab('library'),
      });
    }

    const featPl = yourPlaylistsItems[0];
    if (featPl) {
      slides.push({
        id: `hero-pl-${featPl.id}`,
        kind: 'regular',
        reason: 'De tu biblioteca',
        title: featPl.title,
        subtitle: featPl.subtitle || 'Playlist',
        coverUrl: featPl.coverUrl,
        primaryLabel: 'Abrir lista',
        onPrimary: () => handleOpenItem(featPl),
      });
    }

    const featAlbum = arrangedRows.flatMap((r) => r.items).find((i) => i.kind === 'album');
    if (featAlbum) {
      slides.push({
        id: `hero-alb-${featAlbum.id}`,
        kind: 'regular',
        reason: 'Álbum destacado',
        title: featAlbum.title,
        subtitle: featAlbum.artist || featAlbum.subtitle || 'Álbum',
        coverUrl: featAlbum.coverUrl || featAlbum.thumbnail,
        primaryLabel: 'Abrir álbum',
        onPrimary: () => handleOpenItem(featAlbum),
      });
    }

    return slides;
  }, [
    isSpotifyMode,
    profileGreetingName,
    currentTrack,
    quickHeroTracks,
    yourPlaylistsItems,
    arrangedRows,
    playSpotifyDJ,
    handlePlayTrack,
    handleOpenItem,
    setTab,
  ]);

  // Vista expandida «Ver todo» dentro de Inicio
  if (expandedShelf) {
    const { row } = expandedShelf;
    const look = detectShelfLook(row.items, row.look);
    return (
      <div className="w-full min-h-full px-[clamp(16px,2.2vw,32px)] py-[22px] pb-[38px] select-none">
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
            {row.label && (
              <p className="text-[11.5px] font-semibold text-white/48 leading-tight">{row.label}</p>
            )}
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-white leading-tight truncate">
              {row.title}
            </h1>
            <p className="text-[12px] text-white/50 mt-[2px] tabular-nums">
              {row.items.length} {row.items.length === 1 ? 'elemento' : 'elementos'}
            </p>
          </div>
        </header>

        {look === 'videos' ? (
          <div className="flex flex-wrap gap-[16px]">
            {row.items.map((it) => (
              <MochyVideoCard
                key={`exp-v-${it.id}`}
                item={it}
                onPlay={() => void handlePlayTrack(feedItemToTrack(it))}
              />
            ))}
          </div>
        ) : look === 'collections' ? (
          <div className="flex flex-wrap gap-[16px]">
            {row.items.map((it) => (
              <MochyCollectionCard
                key={`exp-c-${it.id}`}
                item={it}
                onOpen={() => handleOpenItem(it)}
                onPlayDirect={it.spotifyUri ? () => handlePlayDirectItem(it) : undefined}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-[14px]">
            {row.items.map((it) => (
              <MochyCoverCard
                key={`exp-cv-${it.kind}-${it.id}`}
                item={it}
                onOpen={() => handleOpenItem(it)}
                onPlayDirect={() => handlePlayDirectItem(it)}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full min-h-full pb-[36px] select-none">
      {/* 1. Frameless Full-Bleed Ambient Hero Banner (`hero.rs`) */}
      <MochyHomeHero slides={heroSlides} gachaCovers={gachaCovers} />

      {/* 2. Chips de filtro rápido (`FEmusic_home` en YouTube / Pestañas en Spotify) */}
      <div className="px-[clamp(16px,2.2vw,32px)] mb-[18px] flex items-center gap-[8px] overflow-x-auto no-scrollbar">
        {isSpotifyMode ? (
          (
            [
              ['all', 'Todo'],
              ['foryou', 'Para ti'],
              ['albums', 'Álbumes'],
              ['artists', 'Artistas'],
              ['podcasts', 'Podcasts'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={activeSpChip === id ? 'true' : undefined}
              onClick={() => setActiveSpChip(id)}
              className="mochy-filter-capsule shrink-0 cursor-pointer"
            >
              {label}
            </button>
          ))
        ) : (
          <>
            <button
              type="button"
              data-active={!activeYtChipParams ? 'true' : undefined}
              onClick={() => setActiveYtChipParams('')}
              className="mochy-filter-capsule shrink-0 cursor-pointer"
            >
              Todo
            </button>
            {ytChips.map((chip) => {
              const p = chip.params || '';
              if (!p) return null;
              return (
                <button
                  key={p}
                  type="button"
                  data-active={activeYtChipParams === p ? 'true' : undefined}
                  onClick={() => setActiveYtChipParams(p)}
                  className="mochy-filter-capsule shrink-0 cursor-pointer"
                >
                  {chip.title}
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* 3. Tarjeta dedicada DJ Fabi (solo cuando Spotify está conectado con cuenta Premium) */}
      {isSpotifyMode && isSpotifyPremium && activeSpChip === 'all' && (
        <div className="px-[clamp(16px,2.2vw,32px)] mb-[22px]">
          <div
            role="button"
            tabIndex={0}
            onClick={() => void playSpotifyDJ()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') void playSpotifyDJ();
            }}
            className="mochy-surface group p-[15px] rounded-[16px] flex items-center justify-between gap-[16px] cursor-pointer hover:bg-[var(--lg-surface-hover)] transition-colors"
          >
            <div className="flex items-center gap-[14px] min-w-0">
              <div className="w-[46px] h-[46px] rounded-full bg-[#1DB954]/18 border border-[#1DB954]/40 flex items-center justify-center shrink-0">
                <MochyIcon name="radio" size={19} className="text-[#1DB954]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-[8px]">
                  <p className="text-[15.5px] font-bold text-white truncate">DJ Fabi</p>
                  <span className="px-[7px] py-[1px] rounded-full bg-[#1DB954]/18 text-[#1DB954] text-[10.5px] font-bold">
                    Spotify Premium
                  </span>
                </div>
                <p className="text-[12.5px] text-white/58 truncate mt-[2px]">
                  Sesión continua personalizada en tiempo real con tus gustos y novedades
                </p>
              </div>
            </div>
            <span className="lg-play-pill h-[34px] px-[15px] rounded-full text-[12.5px] font-bold inline-flex items-center gap-[6px] shrink-0">
              <MochyIcon name="play" size={12} className="translate-x-[0.5px]" />
              <span>Iniciar DJ Fabi</span>
            </span>
          </div>
        </div>
      )}

      {/* 4. Estanterías 1:1 Mochy-Desktop (`home.rs` + `sections.rs` + `shelves.rs`) */}
      <div className="space-y-[26px]">
        {loadingFeed && arrangedRows.length === 0 ? (
          <>
            <MochySkeletonShelf index={0} />
            <MochySkeletonShelf index={1} />
            <MochySkeletonShelf index={2} />
          </>
        ) : arrangedRows.length === 0 ? (
          <div className="px-[clamp(16px,2.2vw,32px)] py-8 flex items-center gap-2 text-[13px] text-white/48">
            <Sparkles className="w-4 h-4" />
            <span>
              {isSpotifyMode && isLoadingSpotifyPlaylists
                ? 'Sincronizando tu biblioteca de Spotify...'
                : 'Busca o reproduce una canción para poblar tu inicio.'}
            </span>
          </div>
        ) : (
          arrangedRows.map((row) => {
            const look = detectShelfLook(row.items, row.look);
            return (
              <MochyShelfCarousel
                key={row.key}
                title={row.title}
                label={row.label}
                seedCoverUrl={row.seedCoverUrl}
                seedRound={row.seedRound}
                onViewAll={row.items.length > 4 ? () => setExpandedShelf({ row }) : undefined}
              >
                {look === 'collections' ? (
                  row.items.map((it) => (
                    <MochyCollectionCard
                      key={`${row.key}-${it.id}`}
                      item={it}
                      onOpen={() => handleOpenItem(it)}
                      onPlayDirect={it.spotifyUri ? () => handlePlayDirectItem(it) : undefined}
                    />
                  ))
                ) : look === 'videos' ? (
                  row.items.map((it) => (
                    <MochyVideoCard
                      key={`${row.key}-${it.id}`}
                      item={it}
                      onPlay={() => void handlePlayTrack(feedItemToTrack(it))}
                    />
                  ))
                ) : look === 'tracks' || look === 'ranked' ? (
                  <MochyTrackGrid
                    items={row.items}
                    ranked={look === 'ranked'}
                    onPlay={(it) => void handlePlayTrack(feedItemToTrack(it))}
                    onMore={handleMoreItem}
                  />
                ) : (
                  row.items.map((it) => (
                    <MochyCoverCard
                      key={`${row.key}-${it.kind}-${it.id}`}
                      item={it}
                      onOpen={() => handleOpenItem(it)}
                      onPlayDirect={() => handlePlayDirectItem(it)}
                    />
                  ))
                )}
              </MochyShelfCarousel>
            );
          })
        )}

        {/* Paginación automática de FEmusic_home (continuation) */}
        {!isSpotifyMode && ytContinuation && (
          <div ref={moreSentinelRef} className="pt-[6px] flex justify-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMoreYtHome()}
              className="lg-surface h-[32px] px-[16px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12.5px] font-semibold text-white/80 inline-flex items-center gap-[6px] cursor-pointer"
            >
              {loadingMore && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
              <span>{loadingMore ? 'Cargando más...' : 'Explorar más'}</span>
            </button>
          </div>
        )}

        {/* Cápsulas de géneros y estados de ánimo */}
        {!homeHiddenSections.includes('moods') && homeMoods.length > 0 && (
          <section className="px-[clamp(16px,2.2vw,32px)] space-y-[10px]">
            <div>
              <p className="text-[11px] font-semibold text-white/45 leading-tight">Descubre</p>
              <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white/92">
                Explorar por género y estado de ánimo
              </h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-[10px]">
              {homeMoods.map((m) => (
                <button
                  key={m.title}
                  type="button"
                  onClick={() => setTab('search')}
                  className="relative h-[54px] rounded-[12px] border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] px-[14px] text-left overflow-hidden transition-colors cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-[3px]"
                    style={{ backgroundColor: m.color }}
                  />
                  <span className="text-[13.5px] font-bold text-white truncate block">
                    {m.title}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
});

MochyHomePage.displayName = 'MochyHomePage';
export default MochyHomePage;
