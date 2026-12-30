import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Disc3,
  Heart,
  Library,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Play,
  Search,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { useDebounce } from '../../hooks/useDebounce';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

const MOCHY_SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const MOCHY_FETCH_TIMEOUT_MS = 8500;
type MochySpotifyCatalogPayload = Awaited<
  ReturnType<ReturnType<typeof useSpotifyPlayer>['searchSpotifyCatalog']>
>;
const mochyYtSearchCache = new Map<string, { ts: number; data: MochySearchResponse }>();
const mochySpotifyCatalogCache = new Map<string, { ts: number; data: MochySpotifyCatalogPayload }>();

type MochyFilterKey = 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists';

interface MochySearchItem {
  kind: 'song' | 'video' | 'album' | 'artist' | 'playlist';
  id: string;
  youtubeId?: string;
  spotifyUri?: string;
  browseId?: string;
  playlistId?: string;
  title: string;
  artist?: string;
  author?: string;
  album?: string;
  subtitle?: string;
  duration?: number;
  year?: number | null;
  explicit?: boolean;
  isVideo?: boolean;
  thumbnail?: string;
}

interface MochySearchSection {
  key: MochyFilterKey;
  title: string;
  items: MochySearchItem[];
}

interface MochySearchResponse {
  top: MochySearchItem | null;
  sections: MochySearchSection[];
  items: MochySearchItem[];
  correctedQuery: string | null;
  didYouMean: string | null;
  continuation: string | null;
}

interface MochyMoodItem {
  title: string;
  browseId: string;
  params: string | null;
  color: string;
}

interface MochyMoodSection {
  title: string;
  items: MochyMoodItem[];
}

interface OpenCategoryState {
  title: string;
  color: string;
  browseId: string;
  params: string | null;
  items: MochySearchItem[];
  loading: boolean;
}

const YT_FILTERS: ReadonlyArray<{ key: MochyFilterKey; label: string }> = [
  { key: 'all', label: 'Todo' },
  { key: 'songs', label: 'Canciones' },
  { key: 'videos', label: 'Vídeos' },
  { key: 'albums', label: 'Álbumes' },
  { key: 'artists', label: 'Artistas' },
  { key: 'playlists', label: 'Playlists' },
];

const SPOTIFY_FILTERS: ReadonlyArray<{ key: MochyFilterKey; label: string }> = [
  { key: 'all', label: 'Todo' },
  { key: 'songs', label: 'Canciones' },
  { key: 'albums', label: 'Álbumes' },
  { key: 'artists', label: 'Artistas' },
  { key: 'playlists', label: 'Playlists' },
];

const SECTION_PREVIEW_LIMIT = 5;

function foldText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function kindLabel(kind: MochySearchItem['kind']): string {
  switch (kind) {
    case 'video':
      return 'Vídeo';
    case 'song':
      return 'Canción';
    case 'album':
      return 'Álbum';
    case 'artist':
      return 'Artista';
    case 'playlist':
      return 'Playlist';
  }
}

function hexToDarkWash(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 'rgba(36, 36, 42, 0.72)';
  const r = Math.round(parseInt(clean.slice(0, 2), 16) * 0.24 + 14);
  const g = Math.round(parseInt(clean.slice(2, 4), 16) * 0.24 + 14);
  const b = Math.round(parseInt(clean.slice(4, 6), 16) * 0.24 + 16);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * MochySearchPage — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/search.rs`:
 *  - Búsqueda completa por categorías: Todo, Canciones, Vídeos, Álbumes, Artistas y Playlists.
 *  - Sugerencias en vivo (140 ms), corrección ortográfica ("¿Quisiste decir...?"),
 *    resolución directa de enlaces de YouTube/YT Music, coincidencias instantáneas de tu biblioteca,
 *    bento grid de Moods & Géneros en estado vacío y paginación "Cargar más".
 */
export const MochySearchPage: React.FC = React.memo(() => {
  const openArtist = useMochyStore((s) => s.openArtist);
  const openCollection = useMochyStore((s) => s.openCollection);
  const hideExplicitSongs = useMochyStore((s) => s.hideExplicitSongs);

  const { activeMusicPlatform, isSpotifyConnected, favorites, playlists, toggleFavorite, addToQueue } =
    usePlayerStore(
      useShallow((s) => ({
        activeMusicPlatform: s.activeMusicPlatform,
        isSpotifyConnected: s.isSpotifyConnected,
        favorites: s.favorites,
        playlists: s.playlists,
        toggleFavorite: s.toggleFavorite,
        addToQueue: s.addToQueue,
      }))
    );

  const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
  const { searchSpotifyCatalog, playUri } = useSpotifyPlayer();
  const isSpotifyPlatform = activeMusicPlatform === 'spotify';
  const isSpotifyMode = isSpotifyPlatform && isSpotifyConnected;
  const activeFilters = isSpotifyPlatform ? SPOTIFY_FILTERS : YT_FILTERS;

  const [query, setQuery] = useState('');
  const debouncedSuggestQuery = useDebounce(query, 140);
  const debouncedQuery = useDebounce(query, 190);
  const [filter, setFilter] = useState<MochyFilterKey>('all');
  const [history, setHistory] = useState<string[]>(() => searchHistoryService.getHistory());

  const [suggestions, setSuggestions] = useState<{ queries: string[]; items: MochySearchItem[] }>({
    queries: [],
    items: [],
  });
  const [outcome, setOutcome] = useState<MochySearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [moods, setMoods] = useState<MochyMoodSection[]>([]);
  const [openCategory, setOpenCategory] = useState<OpenCategoryState | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return searchHistoryService.subscribe(() => setHistory(searchHistoryService.getHistory()));
  }, []);

  // Si cambiamos a Spotify mientras estábamos en "Vídeos", volver a "Todo"
  useEffect(() => {
    searchAbortRef.current?.abort();
    setOutcome(null);
    setSuggestions({ queries: [], items: [] });
    setOpenCategory(null);
    setErrorMsg(null);
    setLoading(false);
    setLoadingMore(false);
    if (isSpotifyPlatform) {
      setFilter((prev) => (prev === 'videos' ? 'all' : prev));
    }
  }, [isSpotifyPlatform]);

  // Cargar grid de Moods & Géneros (FEmusic_moods_and_genres) una sola vez en modo YouTube
  useEffect(() => {
    if (isSpotifyPlatform || moods.length > 0) return;
    let cancelled = false;
    const base = resolveBackendBaseUrl();
    void fetch(`${base}/api/mochy/moods`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.sections)) {
          setMoods(data.sections);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isSpotifyPlatform, moods.length]);

  // Sugerencias en vivo (140 ms) en YouTube Music
  useEffect(() => {
    const q = debouncedSuggestQuery.trim();
    if (isSpotifyPlatform || q.length < 2 || /youtu\.be|youtube\.com/i.test(q)) {
      setSuggestions({ queries: [], items: [] });
      return;
    }
    const ctrl = new AbortController();
    const base = resolveBackendBaseUrl();
    void fetch(`${base}/api/mochy/search/suggestions?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!ctrl.signal.aborted && data) {
          setSuggestions({
            queries: Array.isArray(data.queries) ? data.queries.slice(0, 6) : [],
            items: Array.isArray(data.items) ? data.items.slice(0, 5) : [],
          });
        }
      })
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [debouncedSuggestQuery, isSpotifyPlatform]);

  // Búsqueda principal (YouTube Music InnerTube 1:1 Mochy o Catálogo completo Spotify)
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      setOutcome(null);
      setLoading(false);
      setErrorMsg(null);
      return;
    }

    searchAbortRef.current?.abort();

    // Aislamiento estricto: en entorno Spotify nunca caer a endpoints de YouTube
    if (isSpotifyPlatform && !isSpotifyConnected) {
      setOutcome(null);
      setLoading(false);
      setLoadingMore(false);
      setErrorMsg('Conecta tu cuenta de Spotify para buscar en su catálogo.');
      return;
    }

    const buildSpotifyOutcome = (cat: MochySpotifyCatalogPayload): MochySearchResponse => {
      const songs: MochySearchItem[] = (cat.tracks || [])
        .filter((t) => !(hideExplicitSongs && t.explicit))
        .map((t) => ({
          kind: 'song',
          id: t.spotifyUri || t.id,
          spotifyUri: t.spotifyUri,
          title: t.title,
          artist: t.artist,
          album: t.album,
          subtitle: [t.artist, t.album].filter(Boolean).join(' · '),
          duration: t.duration,
          explicit: t.explicit,
          thumbnail: t.coverUrl,
        }));
      const artists: MochySearchItem[] = (cat.artists || []).map((a) => ({
        kind: 'artist',
        id: a.id,
        spotifyUri: a.uri,
        title: a.name,
        subtitle: a.followers
          ? `Artista · ${a.followers.toLocaleString('es-ES')} seguidores`
          : 'Artista',
        thumbnail: a.imageUrl || '',
      }));
      const albums: MochySearchItem[] = (cat.albums || []).map((a) => ({
        kind: 'album',
        id: a.id,
        spotifyUri: a.uri,
        title: a.name,
        artist: a.artist,
        subtitle: [a.artist, a.total ? `${a.total} canciones` : ''].filter(Boolean).join(' · '),
        thumbnail: a.coverUrl,
      }));
      const pls: MochySearchItem[] = (cat.playlists || []).map((p) => ({
        kind: 'playlist',
        id: p.id,
        playlistId: p.id,
        spotifyUri: p.uri,
        title: p.name,
        subtitle: p.total ? `${p.total} canciones` : 'Playlist de Spotify',
        thumbnail: p.coverUrl,
      }));

      if (filter === 'all') {
        const qFold = foldText(q);
        const exactArtist = artists.find((a) => foldText(a.title) === qFold);
        const top = exactArtist || songs[0] || artists[0] || albums[0] || pls[0] || null;
        const topId = top ? `${top.kind}:${top.id}` : null;
        const sections: MochySearchSection[] = [];
        const songsRem = songs.filter((x) => `${x.kind}:${x.id}` !== topId);
        const artistsRem = artists.filter((x) => `${x.kind}:${x.id}` !== topId);
        const albumsRem = albums.filter((x) => `${x.kind}:${x.id}` !== topId);
        const plsRem = pls.filter((x) => `${x.kind}:${x.id}` !== topId);
        if (songsRem.length) sections.push({ key: 'songs', title: 'Canciones', items: songsRem });
        if (artistsRem.length) sections.push({ key: 'artists', title: 'Artistas', items: artistsRem });
        if (albumsRem.length) sections.push({ key: 'albums', title: 'Álbumes', items: albumsRem });
        if (plsRem.length) sections.push({ key: 'playlists', title: 'Playlists', items: plsRem });
        return { top, sections, items: [], correctedQuery: null, didYouMean: null, continuation: null };
      }

      const map: Record<MochyFilterKey, MochySearchItem[]> = {
        all: songs,
        songs,
        videos: [],
        albums,
        artists,
        playlists: pls,
      };
      return {
        top: null,
        sections: [],
        items: map[filter] || [],
        correctedQuery: null,
        didYouMean: null,
        continuation: null,
      };
    };

    const cleanYtOutcome = (data: MochySearchResponse): MochySearchResponse => {
      const cleanItem = (it: MochySearchItem) => !(hideExplicitSongs && it.explicit);
      return {
        top: data.top && cleanItem(data.top) ? data.top : null,
        sections: (data.sections || [])
          .map((sec) => ({ ...sec, items: (sec.items || []).filter(cleanItem) }))
          .filter((sec) => sec.items.length > 0),
        items: (data.items || []).filter(cleanItem),
        correctedQuery: data.correctedQuery || null,
        didYouMean: data.didYouMean || null,
        continuation: data.continuation || null,
      };
    };

    if (isSpotifyMode) {
      const spKey = q.toLowerCase();
      const spHit = mochySpotifyCatalogCache.get(spKey);
      if (spHit && Date.now() - spHit.ts < MOCHY_SEARCH_CACHE_TTL_MS) {
        setOutcome(buildSpotifyOutcome(spHit.data));
        setLoading(false);
        setLoadingMore(false);
        setErrorMsg(null);
        return;
      }

      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      setLoading(true);
      setLoadingMore(false);
      setErrorMsg(null);

      void searchSpotifyCatalog(q, 20, ctrl.signal)
        .then((cat) => {
          if (ctrl.signal.aborted) return;
          if (mochySpotifyCatalogCache.size >= 50) {
            const oldest = mochySpotifyCatalogCache.keys().next().value;
            if (oldest !== undefined) mochySpotifyCatalogCache.delete(oldest);
          }
          mochySpotifyCatalogCache.set(spKey, { ts: Date.now(), data: cat });
          setOutcome(buildSpotifyOutcome(cat));
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setErrorMsg('No se pudo buscar en Spotify.');
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
      return () => ctrl.abort();
    }

    const ytKey = `${filter}:${q.toLowerCase()}`;
    const ytHit = mochyYtSearchCache.get(ytKey);
    if (ytHit && Date.now() - ytHit.ts < MOCHY_SEARCH_CACHE_TTL_MS) {
      setOutcome(cleanYtOutcome(ytHit.data));
      setLoading(false);
      setLoadingMore(false);
      setErrorMsg(null);
      return;
    }

    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setLoading(true);
    setLoadingMore(false);
    setErrorMsg(null);

    const timeoutId = window.setTimeout(() => ctrl.abort(), MOCHY_FETCH_TIMEOUT_MS);
    const base = resolveBackendBaseUrl();
    void fetch(`${base}/api/mochy/search?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`, {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: MochySearchResponse) => {
        if (ctrl.signal.aborted) return;
        if (mochyYtSearchCache.size >= 60) {
          const oldest = mochyYtSearchCache.keys().next().value;
          if (oldest !== undefined) mochyYtSearchCache.delete(oldest);
        }
        mochyYtSearchCache.set(ytKey, { ts: Date.now(), data });
        setOutcome(cleanYtOutcome(data));
      })
      .catch((err) => {
        if (searchAbortRef.current === ctrl && !ctrl.signal.aborted && err?.name !== 'AbortError') {
          setErrorMsg('No se pudieron cargar los resultados. Intenta de nuevo.');
        } else if (searchAbortRef.current === ctrl && ctrl.signal.aborted) {
          setErrorMsg('La búsqueda tardó demasiado. Intenta de nuevo.');
        }
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (searchAbortRef.current === ctrl) setLoading(false);
      });

    return () => {
      window.clearTimeout(timeoutId);
      ctrl.abort();
    };
  }, [debouncedQuery, filter, isSpotifyPlatform, isSpotifyMode, isSpotifyConnected, hideExplicitSongs, searchSpotifyCatalog]);

  // Coincidencias instantáneas de tu biblioteca (accent-folded como en search.rs)
  const libraryHits = useMemo<MochySearchItem[]>(() => {
    const q = query.trim();
    if (q.length < 2 || /youtu\.be|youtube\.com/i.test(q)) return [];
    const qFold = foldText(q);
    const words = qFold.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];

    const wantSongs = filter === 'all' || filter === 'songs' || filter === 'videos';
    const wantPlaylists = filter === 'all' || filter === 'playlists';
    const scored: Array<{ score: number; item: MochySearchItem }> = [];
    const seen = new Set<string>();

    if (wantSongs) {
      const pool = [...favorites, ...playlists.flatMap((p) => p.tracks)].filter((t) =>
        isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
      );
      for (const tr of pool) {
        if (hideExplicitSongs && tr.explicit) continue;
        const key = tr.spotifyUri || tr.youtubeId || tr.id;
        if (seen.has(key)) continue;
        const hay = foldText(`${tr.title} ${tr.artist} ${tr.album || ''}`);
        if (!words.every((w) => hay.includes(w))) continue;
        seen.add(key);
        const titleF = foldText(tr.title);
        let score = 40;
        if (titleF === qFold) score += 200;
        else if (titleF.startsWith(qFold)) score += 120;
        else if (titleF.includes(qFold)) score += 80;
        if (favorites.some((f) => f.id === tr.id)) score += 30;
        scored.push({
          score,
          item: {
            kind: 'song',
            id: key,
            youtubeId: tr.youtubeId,
            spotifyUri: tr.spotifyUri,
            title: tr.title,
            artist: tr.artist,
            album: tr.album,
            subtitle: [tr.artist, tr.album].filter(Boolean).join(' · '),
            duration: tr.duration,
            explicit: tr.explicit,
            thumbnail: tr.coverUrl,
          },
        });
      }
    }

    if (wantPlaylists) {
      for (const pl of playlists) {
        const hay = foldText(pl.name);
        if (!words.every((w) => hay.includes(w))) continue;
        scored.push({
          score: hay === qFold ? 230 : hay.startsWith(qFold) ? 150 : 90,
          item: {
            kind: 'playlist',
            id: `local:${pl.id}`,
            playlistId: pl.id,
            title: pl.name,
            subtitle: `Tu playlist · ${pl.tracks.length} ${pl.tracks.length === 1 ? 'canción' : 'canciones'}`,
            thumbnail: pl.tracks.find((t) => t.coverUrl)?.coverUrl,
          },
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 4).map((x) => x.item);
  }, [query, filter, favorites, playlists, isSpotifyMode, hideExplicitSongs]);

  const toTrack = useCallback((it: MochySearchItem): Track => {
    if (it.spotifyUri) {
      return {
        id: it.spotifyUri,
        spotifyUri: it.spotifyUri,
        title: it.title,
        artist: it.artist || 'Spotify',
        album: it.album || '',
        duration: it.duration || 0,
        coverUrl: it.thumbnail || '',
        explicit: it.explicit,
        sourceType: 'spotify',
        addedAt: Date.now(),
      };
    }
    const ytId = it.youtubeId || it.id;
    return {
      id: `yt_${ytId}`,
      youtubeId: ytId,
      title: it.title,
      artist: it.artist || 'YouTube Music',
      album: it.album || '',
      duration: it.duration || 0,
      coverUrl: it.thumbnail || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      explicit: it.explicit,
      sourceType: 'youtube',
      addedAt: Date.now(),
    };
  }, []);

  const activateItem = useCallback(
    (it: MochySearchItem, siblingList?: MochySearchItem[]) => {
      if (query.trim().length >= 2) searchHistoryService.record(query.trim());

      if (it.kind === 'artist') {
        openArtist({ name: it.title, imageUrl: it.thumbnail });
        return;
      }
      if (it.kind === 'album') {
        if (it.spotifyUri || isSpotifyMode) {
          openCollection({
            kind: 'spotify-album',
            id: it.id,
            title: it.title,
            coverUrl: it.thumbnail,
            uri: it.spotifyUri || `spotify:album:${it.id}`,
          });
        } else {
          openCollection({
            kind: 'youtube-album',
            id: it.browseId || it.id,
            title: it.title,
            artist: it.artist,
            coverUrl: it.thumbnail,
          });
        }
        return;
      }
      if (it.kind === 'playlist') {
        if (it.id.startsWith('local:')) {
          openCollection({
            kind: 'local-playlist',
            id: it.playlistId || it.id.slice(6),
            title: it.title,
            coverUrl: it.thumbnail,
          });
        } else if (it.spotifyUri || isSpotifyMode) {
          openCollection({
            kind: 'spotify-playlist',
            id: it.playlistId || it.id,
            title: it.title,
            coverUrl: it.thumbnail,
            uri: it.spotifyUri || `spotify:playlist:${it.playlistId || it.id}`,
          });
        } else {
          openCollection({
            kind: 'youtube-playlist',
            id: it.playlistId || it.id,
            title: it.title,
            coverUrl: it.thumbnail,
          });
        }
        return;
      }

      // Song or Video
      const tr = toTrack(it);
      if (tr.spotifyUri && isSpotifyConnected) {
        const listTracks = (siblingList || [])
          .filter((x) => x.kind === 'song' && x.spotifyUri)
          .map(toTrack);
        const uris = listTracks.map((x) => x.spotifyUri).filter((u): u is string => Boolean(u));
        void playUri(tr.spotifyUri, null, uris.length > 0 ? uris : undefined, {
          track: tr,
          queueTracks: listTracks.length > 0 ? listTracks : undefined,
        });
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
      playTrack(tr);
    },
    [query, isSpotifyMode, isSpotifyConnected, openArtist, openCollection, toTrack, playUri, loadYouTubeTrack, playTrack]
  );

  const handleLoadMore = async () => {
    if (!outcome?.continuation || loadingMore || isSpotifyMode) return;
    setLoadingMore(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(
        `${base}/api/mochy/search?q=${encodeURIComponent(query.trim())}&filter=${encodeURIComponent(filter)}&continuation=${encodeURIComponent(outcome.continuation)}`
      );
      if (!r.ok) return;
      const more = (await r.json()) as MochySearchResponse;
      setOutcome((prev) => {
        if (!prev) return prev;
        const seen = new Set(prev.items.map((x) => `${x.kind}:${x.id}`));
        const nextItems = [...prev.items];
        for (const it of more.items || []) {
          if (hideExplicitSongs && it.explicit) continue;
          const k = `${it.kind}:${it.id}`;
          if (!seen.has(k)) {
            seen.add(k);
            nextItems.push(it);
          }
        }
        return { ...prev, items: nextItems, continuation: more.continuation || null };
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleOpenMoodCategory = (m: MochyMoodItem) => {
    setOpenCategory({
      title: m.title,
      color: m.color,
      browseId: m.browseId,
      params: m.params,
      items: [],
      loading: true,
    });
    const base = resolveBackendBaseUrl();
    const qs = new URLSearchParams({ browseId: m.browseId });
    if (m.params) qs.set('params', m.params);
    void fetch(`${base}/api/mochy/moods/category?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        setOpenCategory((prev) =>
          prev && prev.browseId === m.browseId
            ? { ...prev, items: Array.isArray(data?.items) ? data.items : [], loading: false }
            : prev
        );
      })
      .catch(() => {
        setOpenCategory((prev) => (prev && prev.browseId === m.browseId ? { ...prev, loading: false } : prev));
      });
  };

  const renderPlaceholderIcon = (kind: MochySearchItem['kind'], size = 'w-4 h-4') => {
    switch (kind) {
      case 'artist':
        return <UserRound className={`${size} text-white/38`} />;
      case 'album':
        return <Disc3 className={`${size} text-white/38`} />;
      case 'playlist':
        return <ListMusic className={`${size} text-white/38`} />;
      case 'video':
        return <Video className={`${size} text-white/38`} />;
      default:
        return <Music className={`${size} text-white/38`} />;
    }
  };

  const renderResultRow = (it: MochySearchItem, siblingList?: MochySearchItem[], keyPrefix = 'row') => {
    const isPlayable = it.kind === 'song' || it.kind === 'video';
    const trackObj = isPlayable ? toTrack(it) : null;
    const isFav = trackObj ? favorites.some((f) => f.id === trackObj.id) : false;
    const dur = isPlayable ? fmtDur(it.duration) : '';
    const isArtist = it.kind === 'artist';

    return (
      <div
        key={`${keyPrefix}-${it.kind}-${it.id}`}
        role="button"
        tabIndex={0}
        onClick={() => activateItem(it, siblingList)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateItem(it, siblingList);
          }
        }}
        className="mochy-track-row group h-[48px] px-[8px] rounded-[10px] flex items-center gap-[10px] cursor-pointer"
      >
        <div
          className={`lg-surface relative w-[40px] h-[40px] ${isArtist ? 'rounded-full' : 'rounded-[8px]'} overflow-hidden shrink-0 flex items-center justify-center`}
        >
          {it.thumbnail ? (
            <img
              src={optimizeThumbnailUrl(it.thumbnail, 120)}
              alt={it.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            renderPlaceholderIcon(it.kind)
          )}
          {isPlayable && (
            <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <Play className="w-3.5 h-3.5 text-white fill-white translate-x-[0.5px]" />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-white truncate leading-tight">{it.title}</p>
          <div className="flex items-center gap-[6px] mt-[2px]">
            {it.explicit && (
              <span className="w-[15px] h-[15px] rounded-[4px] bg-white/[0.14] text-[9.5px] font-bold text-white/70 flex items-center justify-center shrink-0">
                E
              </span>
            )}
            {it.kind === 'video' && (
              <span className="px-[5px] py-[0.5px] rounded-[4px] bg-white/[0.1] text-[9.5px] font-semibold text-white/75 shrink-0">
                Vídeo
              </span>
            )}
            <p className="text-[12px] text-white/55 truncate">
              {it.subtitle || it.artist || it.author || kindLabel(it.kind)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-[6px] shrink-0">
          {isPlayable && it.artist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openArtist({ name: it.artist!.split(',')[0].trim(), imageUrl: it.thumbnail });
              }}
              aria-label={`Ver artista ${it.artist}`}
              className="w-7 h-7 rounded-[7px] opacity-0 group-hover:opacity-100 hover:bg-white/[0.1] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
            >
              <UserRound className="w-3.5 h-3.5" />
            </button>
          )}
          {trackObj && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  addToQueue(trackObj);
                }}
                aria-label="Añadir a la cola"
                className="w-7 h-7 rounded-[7px] opacity-0 group-hover:opacity-100 hover:bg-white/[0.1] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavorite(trackObj);
                }}
                aria-label="Favorito"
                className={`w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer ${
                  isFav ? 'text-[#e4e4e7]' : 'text-white/40 opacity-0 group-hover:opacity-100 hover:text-white'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
              </button>
            </>
          )}
          {dur && (
            <span className="font-mono text-[11px] tabular-nums text-white/42 min-w-[34px] text-right">
              {dur}
            </span>
          )}
        </div>
      </div>
    );
  };

  // ── Vista de Categoría abierta desde el grid de Moods & Géneros ──────────────────────
  if (openCategory) {
    return (
      <div className="relative w-full min-h-full px-[24px] py-[20px] select-none overflow-x-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[200px]"
          style={{
            background: `linear-gradient(180deg, ${hexToDarkWash(openCategory.color)} 0%, transparent 100%)`,
          }}
        />
        <div className="relative z-10 space-y-[16px]">
          <button
            type="button"
            onClick={() => setOpenCategory(null)}
            className="lg-surface h-[32px] px-[12px] rounded-full hover:bg-[var(--lg-surface-hover)] inline-flex items-center gap-[6px] text-[13px] font-semibold text-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Buscar</span>
          </button>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-white">{openCategory.title}</h1>
          {openCategory.loading ? (
            <div className="py-12 flex items-center gap-2 text-[13.5px] text-white/55">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Abriendo categoría...</span>
            </div>
          ) : openCategory.items.length === 0 ? (
            <p className="py-10 text-[13.5px] text-white/50">No se encontraron playlists en esta categoría.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-[14px]">
              {openCategory.items.map((it) => (
                <div
                  key={`cat-${it.kind}-${it.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => activateItem(it, openCategory.items)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') activateItem(it, openCategory.items);
                  }}
                  className="group p-[8px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer space-y-[8px]"
                >
                  <div className="lg-surface aspect-square w-full rounded-[10px] overflow-hidden flex items-center justify-center">
                    {it.thumbnail ? (
                      <img
                        src={optimizeThumbnailUrl(it.thumbnail, 320)}
                        alt={it.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                      />
                    ) : (
                      renderPlaceholderIcon(it.kind, 'w-7 h-7')
                    )}
                  </div>
                  <p className="text-[13px] font-medium text-white line-clamp-2 leading-snug">{it.title}</p>
                  {it.subtitle && <p className="text-[11.5px] text-white/52 truncate">{it.subtitle}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const trimmedQuery = query.trim();
  const songsSection =
    filter === 'all' ? outcome?.sections.find((s) => s.key === 'songs' && s.items.length > 0) || null : null;
  const topKey = outcome?.top ? `${outcome.top.kind}:${outcome.top.id}` : null;

  return (
    <div className="w-full min-h-full px-[24px] py-[20px] space-y-[16px] select-none">
      {/* Título + Barra de búsqueda cápsula 42px exacta de Mochy */}
      <h1 className="text-[26px] font-bold tracking-[-0.02em] text-white leading-tight">Buscar</h1>

      <div className="w-full max-w-[560px]">
        <div className="lg-surface relative flex items-center h-[42px] px-[16px] rounded-full focus-within:border-[var(--lg-border-strong)] focus-within:bg-[var(--lg-surface-hover)] transition-colors">
          <Search className="w-[16px] h-[16px] text-white/50 mr-[10px] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && trimmedQuery.length >= 2) {
                searchHistoryService.record(trimmedQuery);
              } else if (e.key === 'Escape' && query) {
                setQuery('');
              }
            }}
            placeholder={
              isSpotifyMode
                ? 'Canciones, artistas, álbumes o playlists en Spotify'
                : 'Canciones, artistas, álbumes, playlists o un enlace de YouTube'
            }
            aria-label="Buscar música"
            autoFocus
            className="flex-1 bg-transparent outline-none text-[14.5px] font-normal text-white placeholder:text-white/42"
          />
          {loading ? (
            <Loader2 className="w-[16px] h-[16px] text-white/65 animate-spin shrink-0 ml-2" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="w-6 h-6 rounded-full hover:bg-white/[0.1] flex items-center justify-center text-white/55 hover:text-white cursor-pointer ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {/* Estado vacío: Búsquedas recientes + Bento Grid de Moods & Géneros */}
      {trimmedQuery.length < 2 ? (
        <div className="space-y-[22px] pt-[4px]">
          {history.length > 0 && (
            <div className="space-y-[8px]">
              <h2 className="text-[13.5px] font-bold text-white/58">Búsquedas recientes</h2>
              <div className="flex flex-wrap gap-[8px]">
                {history.slice(0, 12).map((term) => (
                  <div
                    key={term}
                    className="lg-surface h-[32px] pl-[12px] pr-[6px] rounded-full inline-flex items-center gap-[6px] hover:bg-[var(--lg-surface-hover)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(term)}
                      className="inline-flex items-center gap-[6px] text-[12.5px] text-white cursor-pointer"
                    >
                      <Clock className="w-[12px] h-[12px] text-white/50" />
                      <span>{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => searchHistoryService.remove(term)}
                      aria-label={`Quitar ${term}`}
                      className="w-[20px] h-[20px] rounded-full hover:bg-white/[0.12] flex items-center justify-center text-white/48 hover:text-white cursor-pointer"
                    >
                      <X className="w-[10px] h-[10px]" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!isSpotifyPlatform && moods.length > 0 ? (
            <div className="space-y-[22px]">
              {moods.map((sec) => (
                <section key={sec.title} className="space-y-[10px]">
                  <h2 className="text-[16px] font-bold text-white/62">{sec.title}</h2>
                  <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-[12px]">
                    {sec.items.map((m) => (
                      <button
                        key={`${m.browseId}-${m.params || m.title}`}
                        type="button"
                        onClick={() => handleOpenMoodCategory(m)}
                        className="relative h-[84px] rounded-[14px] border border-white/[0.08] overflow-hidden text-left px-[16px] py-[14px] hover:brightness-115 active:scale-[0.98] transition-all cursor-pointer"
                        style={{
                          background: `linear-gradient(90deg, ${hexToDarkWash(m.color)} 0%, rgba(22, 22, 26, 0.85) 100%)`,
                        }}
                      >
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-0 bottom-0 w-[3px]"
                          style={{ backgroundColor: m.color }}
                        />
                        <span className="text-[14.5px] font-bold text-white line-clamp-2 leading-snug block pr-3">
                          {m.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            history.length === 0 && (
              <p className="py-12 text-center text-[13.5px] text-white/48">
                Escribe una canción, vídeo, artista, álbum o playlist para buscar en{' '}
                {isSpotifyMode ? 'Spotify' : 'YouTube Music'}.
              </p>
            )
          )}
        </div>
      ) : (
        <div className="space-y-[14px]">
          {/* Sugerencias en vivo (chips 30px Mochy) */}
          {suggestions.queries.length > 0 && (
            <div className="flex flex-wrap gap-[8px]">
              {suggestions.queries.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => {
                    setQuery(sq);
                    searchHistoryService.record(sq);
                  }}
                  className="lg-surface h-[30px] px-[12px] rounded-full inline-flex items-center gap-[6px] text-[12.5px] text-white hover:bg-[var(--lg-surface-hover)] active:scale-[0.97] transition-all cursor-pointer"
                >
                  <Search className="w-[12px] h-[12px] text-white/50" />
                  <span className="truncate max-w-[220px]">{sq}</span>
                </button>
              ))}
            </div>
          )}

          {/* 6 Cápsulas de filtro Mochy: Todo · Canciones · Vídeos · Álbumes · Artistas · Playlists */}
          <div className="flex items-center gap-[8px] flex-wrap">
            {activeFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                data-active={filter === f.key ? 'true' : undefined}
                onClick={() => setFilter(f.key)}
                className="mochy-filter-capsule cursor-pointer"
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Banner de corrección ortográfica ("Mostrando resultados para..." / "¿Quisiste decir...?") */}
          {(outcome?.correctedQuery || outcome?.didYouMean) &&
            (outcome.correctedQuery || outcome.didYouMean)!.toLowerCase() !== trimmedQuery.toLowerCase() && (
              <div className="flex items-center gap-2 text-[13.5px] text-white/60">
                <span>{outcome.correctedQuery ? 'Mostrando resultados para' : '¿Quisiste decir'}</span>
                <button
                  type="button"
                  onClick={() => setQuery((outcome.correctedQuery || outcome.didYouMean)!)}
                  className="px-[12px] py-[4px] rounded-full bg-white/[0.1] hover:bg-white/[0.16] text-white font-semibold cursor-pointer transition-colors"
                >
                  {outcome.correctedQuery || outcome.didYouMean}
                </button>
              </div>
            )}

          {/* Resultados */}
          {errorMsg ? (
            <p className="py-8 text-[13.5px] text-white/55">{errorMsg}</p>
          ) : !outcome ? (
            <div className="space-y-[10px]">
              {libraryHits.length > 0 && (
                <section className="space-y-[4px]">
                  <div className="flex items-center gap-[7px] text-[16px] font-bold text-white/62 px-1">
                    <Library className="w-[14px] h-[14px]" />
                    <span>De tu biblioteca</span>
                  </div>
                  {libraryHits.map((it) => renderResultRow(it, libraryHits, 'lib-pre'))}
                </section>
              )}
              {suggestions.items.length > 0 && (
                <section className="space-y-[4px]">
                  <h2 className="text-[16px] font-bold text-white/62 px-1">Coincidencias instantáneas</h2>
                  {suggestions.items.map((it) => renderResultRow(it, suggestions.items, 'inst'))}
                </section>
              )}
              <p className="text-[13.5px] text-white/50 pt-2 px-1 animate-pulse">Buscando...</p>
            </div>
          ) : (
            <div className={`space-y-[16px] transition-opacity duration-200 ${loading ? 'opacity-60' : 'opacity-100'}`}>
              {/* En modo Todo: Hero 2 columnas (38% Mejor resultado | 62% Canciones 4 filas) */}
              {outcome.top && songsSection ? (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(260px,38%)_minmax(0,62%)] gap-[16px] items-start">
                  <div className="space-y-[8px]">
                    <h2 className="text-[16px] font-bold text-white/62 px-1">Mejor resultado</h2>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => activateItem(outcome.top!, songsSection.items)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') activateItem(outcome.top!, songsSection.items);
                      }}
                      className="mochy-surface group p-[16px] rounded-[16px] flex items-center gap-[16px] cursor-pointer"
                    >
                      <div
                        className={`lg-surface w-[88px] h-[88px] ${
                          outcome.top.kind === 'artist' ? 'rounded-full' : 'rounded-[12px]'
                        } overflow-hidden shrink-0 flex items-center justify-center`}
                      >
                        {outcome.top.thumbnail ? (
                          <img
                            src={optimizeThumbnailUrl(outcome.top.thumbnail, 240)}
                            alt={outcome.top.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          renderPlaceholderIcon(outcome.top.kind, 'w-8 h-8')
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-[6px]">
                        <p className="text-[20px] font-bold text-white line-clamp-2 leading-tight">
                          {outcome.top.title}
                        </p>
                        <div className="flex items-center gap-[6px] flex-wrap">
                          <span className="px-[8px] py-[2px] rounded-full bg-white/[0.14] text-[11px] font-bold text-white shrink-0">
                            {kindLabel(outcome.top.kind)}
                          </span>
                          {outcome.top.explicit && (
                            <span className="w-[16px] h-[16px] rounded-[4px] bg-white/[0.14] text-[10px] font-bold text-white/75 flex items-center justify-center shrink-0">
                              E
                            </span>
                          )}
                          <span className="text-[12.5px] text-white/60 truncate">
                            {outcome.top.subtitle || outcome.top.artist || ''}
                          </span>
                        </div>
                      </div>
                      {outcome.top.kind !== 'artist' && (
                        <span className="w-[40px] h-[40px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center shrink-0 group-hover:scale-[1.05] transition-transform">
                          <Play className="w-[15px] h-[15px] fill-current translate-x-[1px]" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-[4px]">
                    <div className="flex items-center justify-between px-1 mb-[4px]">
                      <h2 className="text-[16px] font-bold text-white/62">Canciones</h2>
                      <button
                        type="button"
                        onClick={() => setFilter('songs')}
                        className="inline-flex items-center gap-1 px-[10px] py-[4px] rounded-full text-[12.5px] font-bold text-white/60 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
                      >
                        <span>{songsSection.items.length > 4 ? 'Ver todo' : 'Más'}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {songsSection.items.slice(0, 4).map((it) => renderResultRow(it, songsSection.items, 'hero-song'))}
                  </div>
                </div>
              ) : outcome.top ? (
                <div className="space-y-[8px]">
                  <h2 className="text-[16px] font-bold text-white/62 px-1">Mejor resultado</h2>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => activateItem(outcome.top!)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') activateItem(outcome.top!);
                    }}
                    className="mochy-surface group p-[16px] max-w-[460px] rounded-[16px] flex items-center gap-[16px] cursor-pointer"
                  >
                    <div
                      className={`lg-surface w-[88px] h-[88px] ${
                        outcome.top.kind === 'artist' ? 'rounded-full' : 'rounded-[12px]'
                      } overflow-hidden shrink-0 flex items-center justify-center`}
                    >
                      {outcome.top.thumbnail ? (
                        <img
                          src={optimizeThumbnailUrl(outcome.top.thumbnail, 240)}
                          alt={outcome.top.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        renderPlaceholderIcon(outcome.top.kind, 'w-8 h-8')
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-[6px]">
                      <p className="text-[20px] font-bold text-white line-clamp-2 leading-tight">{outcome.top.title}</p>
                      <div className="flex items-center gap-[6px]">
                        <span className="px-[8px] py-[2px] rounded-full bg-white/[0.14] text-[11px] font-bold text-white">
                          {kindLabel(outcome.top.kind)}
                        </span>
                        <span className="text-[12.5px] text-white/60 truncate">
                          {outcome.top.subtitle || outcome.top.artist || ''}
                        </span>
                      </div>
                    </div>
                    {outcome.top.kind !== 'artist' && (
                      <span className="w-[40px] h-[40px] rounded-full bg-[#e4e4e7] text-[#09090b] flex items-center justify-center shrink-0">
                        <Play className="w-[15px] h-[15px] fill-current translate-x-[1px]" />
                      </span>
                    )}
                  </div>
                </div>
              ) : null}

              {/* Bloque "De tu biblioteca" */}
              {libraryHits.filter((x) => `${x.kind}:${x.id}` !== topKey).length > 0 && (
                <section className="space-y-[4px]">
                  <div className="flex items-center gap-[7px] text-[16px] font-bold text-white/62 px-1">
                    <Library className="w-[14px] h-[14px]" />
                    <span>De tu biblioteca</span>
                  </div>
                  {libraryHits
                    .filter((x) => `${x.kind}:${x.id}` !== topKey)
                    .map((it) => renderResultRow(it, libraryHits, 'lib'))}
                </section>
              )}

              {/* Secciones agrupadas en modo Todo (Artistas, Álbumes, Vídeos, Playlists) */}
              {outcome.sections
                .filter((s) => !(outcome.top && songsSection && s.key === 'songs'))
                .map((sec) => (
                  <section key={sec.key} className="space-y-[4px]">
                    <div className="flex items-center justify-between px-1 pt-1">
                      <h2 className="text-[17px] font-bold text-white/62">{sec.title}</h2>
                      <button
                        type="button"
                        onClick={() => setFilter(sec.key)}
                        className="inline-flex items-center gap-1 px-[10px] py-[4px] rounded-full text-[12.5px] font-bold text-white/60 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
                      >
                        <span>{sec.items.length > SECTION_PREVIEW_LIMIT ? 'Ver todo' : 'Más'}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {sec.items
                      .slice(0, SECTION_PREVIEW_LIMIT)
                      .map((it) => renderResultRow(it, sec.items, `sec-${sec.key}`))}
                  </section>
                ))}

              {/* Lista completa en modos filtrados (Canciones, Vídeos, Álbumes, Artistas, Playlists) */}
              {outcome.items.length > 0 && (
                <section className="space-y-[2px]">
                  {outcome.items.map((it) => renderResultRow(it, outcome.items, `filt-${filter}`))}
                </section>
              )}

              {/* Botón "Cargar más" (paginación continuation) */}
              {filter !== 'all' && outcome.continuation && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                    className="lg-surface h-[34px] px-[16px] rounded-full text-[13px] font-bold text-white hover:bg-[var(--lg-surface-hover)] disabled:opacity-55 cursor-pointer transition-colors"
                  >
                    {loadingMore ? 'Cargando más...' : 'Cargar más'}
                  </button>
                </div>
              )}

              {!outcome.top &&
                outcome.sections.length === 0 &&
                outcome.items.length === 0 &&
                libraryHits.length === 0 && (
                  <p className="py-10 text-[14px] text-white/50">
                    No apareció nada para «{trimmedQuery}». Prueba con otras palabras.
                  </p>
                )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

MochySearchPage.displayName = 'MochySearchPage';
export default MochySearchPage;
