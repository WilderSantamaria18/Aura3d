import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Sparkles,
  Flame,
  ListMusic,
  Loader2,
  Music,
  Pin,
  Play,
  Plus,
  Pencil,
  Trash2,
  Link2,
  Radio,
  RefreshCw,
  Search,
  User,
  X,
  PlayCircle,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAestheticStore } from '../../stores/aestheticStore';
import { usePlayerStore, type MusicPlatform } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import {
  useSpotifyPlayer,
  type SpotifyAlbumSummary,
  type SpotifyArtistSummary,
  type SpotifyPlaylistSummary,
} from '../../hooks/useSpotifyPlayer';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import { useDebounce } from '../../hooks/useDebounce';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { IOS_EASE } from '../../motion/iosSprings';
import { IOSSegmentedControl, type IOSSegmentOption } from './IOSSegmentedControl';
import { TrackItem } from './TrackItem';
import { SwipeableTrackRow } from './SwipeableTrackRow';
import { VirtualTrackList } from '../Common/VirtualTrackList';
import { catalogCacheService } from '../../services/catalogCacheService';
import { followedReleasesService, type ReleaseItem } from '../../services/followedReleasesService';
import { persistentContextCache } from '../../services/persistentContextCache';
import { notifyGlassScrollActivity } from '../../services/glassAppearanceService';
import {
  youtubeAuthService,
  type YouTubeAlbumSummary,
  type YouTubeArtistSummary,
  type YouTubeAuthStatus,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import type { Track } from '../../types/audio';

type HubMode = 'albums' | 'playlists' | 'artists' | 'charts' | 'moods';

const HUB_PLATFORM_OPTIONS: ReadonlyArray<IOSSegmentOption<MusicPlatform>> = [
  { id: 'youtube', label: 'YouTube', icon: PlayCircle },
  { id: 'spotify', label: 'Spotify', icon: Disc3 },
];

const HUB_MODE_OPTIONS_YOUTUBE: ReadonlyArray<IOSSegmentOption<HubMode>> = [
  { id: 'albums', label: 'Álbumes', icon: Disc3 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'artists', label: 'Artistas', icon: User },
  { id: 'charts', label: 'Novedades', icon: Flame },
  { id: 'moods', label: 'Moods', icon: Radio },
];

const HUB_MODE_OPTIONS_SPOTIFY: ReadonlyArray<IOSSegmentOption<HubMode>> = [
  { id: 'albums', label: 'Álbumes', icon: Disc3 },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'artists', label: 'Artistas', icon: User },
];

const PINNED_HUB_KEY = 'aura3d_pinned_hub_cards_v1';
function loadPinnedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PINNED_HUB_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface DiscoverCategory {
  id: string;
  title: string;
  subtitle: string;
  code: string;
  tag: string;
  tint: string;
}

const DEFAULT_CHARTS: DiscoverCategory[] = [
  {
    id: 'followed-radar',
    title: 'Radar de Tus Artistas',
    subtitle: 'Estrenos recientes de tus favoritos',
    code: 'RADAR · 00',
    tag: 'PARA TI',
    tint: 'radial-gradient(circle at 22% 20%, rgba(165,198,255,0.28) 0%, transparent 56%), radial-gradient(circle at 80% 82%, rgba(196,181,253,0.18) 0%, rgba(11,14,24,0.90) 68%, rgba(6,8,14,0.97) 100%)',
  },
  {
    id: 'global-top',
    title: 'Top Global 2026',
    subtitle: 'Éxitos mundiales del momento',
    code: 'CHART · 01',
    tag: 'GLOBAL',
    tint: 'radial-gradient(circle at 20% 18%, rgba(255,244,224,0.24) 0%, transparent 56%), radial-gradient(circle at 82% 84%, rgba(186,204,232,0.16) 0%, rgba(12,15,24,0.88) 68%, rgba(7,9,15,0.96) 100%)',
  },
  {
    id: 'latin-top',
    title: 'Top Latino & Urbano',
    subtitle: 'Lo más escuchado en español',
    code: 'CHART · 02',
    tag: 'LATAM',
    tint: 'radial-gradient(circle at 80% 18%, rgba(244,185,132,0.26) 0%, transparent 54%), radial-gradient(circle at 18% 82%, rgba(212,136,112,0.16) 0%, rgba(20,14,16,0.88) 68%, rgba(9,7,10,0.96) 100%)',
  },
  {
    id: 'new-releases',
    title: 'Novedades de la Semana',
    subtitle: 'Estrenos recién salidos',
    code: 'CHART · 03',
    tag: 'FRESH',
    tint: 'radial-gradient(circle at 26% 78%, rgba(196,224,242,0.23) 0%, transparent 56%), radial-gradient(circle at 78% 22%, rgba(226,236,246,0.14) 0%, rgba(13,18,28,0.88) 66%, rgba(7,10,16,0.96) 100%)',
  },
  {
    id: 'viral-pop',
    title: 'Viral Pop & Indie',
    subtitle: 'Tendencias en streaming',
    code: 'CHART · 04',
    tag: 'VIRAL',
    tint: 'radial-gradient(circle at 74% 76%, rgba(232,202,216,0.24) 0%, transparent 54%), radial-gradient(circle at 24% 20%, rgba(198,186,214,0.15) 0%, rgba(18,16,26,0.88) 68%, rgba(8,8,14,0.96) 100%)',
  },
];

const DEFAULT_MOODS: DiscoverCategory[] = [
  {
    id: 'chill',
    title: 'Chill & Lo-Fi',
    subtitle: 'Beats suaves para relajarte',
    code: 'MOOD · 01',
    tag: 'LO-FI',
    tint: 'radial-gradient(circle at 24% 20%, rgba(206,228,218,0.23) 0%, transparent 56%), radial-gradient(circle at 78% 82%, rgba(164,196,188,0.14) 0%, rgba(14,20,22,0.88) 68%, rgba(7,10,13,0.96) 100%)',
  },
  {
    id: 'focus',
    title: 'Deep Focus & Ambient',
    subtitle: 'Concentración sin distracciones',
    code: 'MOOD · 02',
    tag: 'AMBIENT',
    tint: 'radial-gradient(circle at 74% 22%, rgba(186,210,234,0.22) 0%, transparent 56%), radial-gradient(circle at 22% 80%, rgba(148,176,208,0.14) 0%, rgba(12,17,26,0.88) 68%, rgba(6,8,14,0.96) 100%)',
  },
  {
    id: 'workout',
    title: 'Workout & Energía',
    subtitle: 'Ritmo alto para entrenar',
    code: 'MOOD · 03',
    tag: 'HI-NRG',
    tint: 'radial-gradient(circle at 24% 76%, rgba(240,192,162,0.25) 0%, transparent 54%), radial-gradient(circle at 80% 24%, rgba(214,150,132,0.15) 0%, rgba(22,15,16,0.88) 68%, rgba(9,7,9,0.96) 100%)',
  },
  {
    id: 'party',
    title: 'Party & Club Mix',
    subtitle: 'Electrónica y dancefloor',
    code: 'MOOD · 04',
    tag: 'CLUB',
    tint: 'radial-gradient(circle at 76% 74%, rgba(218,204,236,0.23) 0%, transparent 56%), radial-gradient(circle at 22% 24%, rgba(184,198,228,0.14) 0%, rgba(17,15,26,0.88) 68%, rgba(8,7,13,0.96) 100%)',
  },
  {
    id: 'synthwave',
    title: 'Night Drive Synthwave',
    subtitle: 'Retrowave y pulso nocturno',
    code: 'MOOD · 05',
    tag: 'NIGHT',
    tint: 'radial-gradient(circle at 50% 16%, rgba(204,194,226,0.23) 0%, transparent 54%), radial-gradient(circle at 20% 84%, rgba(216,174,186,0.14) 0%, rgba(14,15,24,0.88) 68%, rgba(7,8,13,0.96) 100%)',
  },
  {
    id: 'acoustic',
    title: 'Acústico & Café',
    subtitle: 'Guitarras y voces íntimas',
    code: 'MOOD · 06',
    tag: 'UNPLUGGED',
    tint: 'radial-gradient(circle at 22% 24%, rgba(234,214,190,0.24) 0%, transparent 54%), radial-gradient(circle at 78% 78%, rgba(196,174,152,0.15) 0%, rgba(20,17,14,0.88) 68%, rgba(9,8,7,0.96) 100%)',
  },
];

interface HubCard {
  id: string;
  kind: HubMode;
  title: string;
  subtitle: string;
  coverUrl: string;
  uri: string;
  total?: number;
  releaseDate?: string;
  hasMixTransitions?: boolean;
  editorialCode?: string;
  editorialTag?: string;
  editorialTint?: string;
  browseId?: string;
  playlistId?: string;
  params?: string;
}

interface LiveDiscoverItem {
  id: string;
  title: string;
  subtitle?: string;
  coverUrl?: string;
  browseId?: string;
  playlistId?: string;
  params?: string;
  colorHex?: string;
  tag?: string;
}

/**
 * SpotifyHubModal — Catálogo Fullscreen con diseño Cover Flow 3D para Álbumes, Playlists y Artistas.
 *
 * Izquierda: Carrusel espacial 3D estilo Cover Flow con reflejo y fondo Kawarp líquido.
 * Derecha: Panel de cristal con únicamente las canciones del álbum/playlist/artista centrado
 * listas para reproducir (las letras viven exclusivamente en los visualizadores).
 */
const SpotifyWrappedModal = lazy(() => import('../Liner/SpotifyWrappedModal'));

export const SpotifyHubModal: React.FC = () => {
  const isSpotifyHubOpen = useAestheticStore((s) => s.isSpotifyHubOpen);
  if (!isSpotifyHubOpen) return null;
  return <SpotifyHubContent />;
};

const SpotifyHubContent: React.FC = () => {
  const isSpotifyHubOpen = true;
  const setSpotifyHubOpen = useAestheticStore((s) => s.setSpotifyHubOpen);

  const { activeMusicPlatform, currentTrack, isPlaying, favorites, toggleFavorite, setQueue } =
    usePlayerStore(
      useShallow((s) => ({
        activeMusicPlatform: s.activeMusicPlatform,
        currentTrack: s.currentTrack,
        isPlaying: s.isPlaying,
        favorites: s.favorites,
        toggleFavorite: s.toggleFavorite,
        setQueue: s.setQueue,
      }))
    );
  const [searchedSpAlbums, setSearchedSpAlbums] = useState<SpotifyAlbumSummary[]>([]);
  const [trackFilter, setTrackFilter] = useState('');
  const [loadingQuickMix, setLoadingQuickMix] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const { loadYouTubeTrack, loadYouTubePlaylist, playTrack } = useAudioPlayerActions();

  const {
    isSpotifyConnected,
    spotifyNeedsReauth,
    spotifyAlbums,
    activeSpotifyAlbumId,
    spotifyAlbumTracks,
    isLoadingSpotifyAlbums,
    isLoadingSpotifyAlbumTracks,
    spotifyPlaylists,
    activeSpotifyPlaylistId,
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
    playSpotifyDJ,
    searchSpotifyCatalog,
    searchSpotifyTracks,
    playUri,
    connectSpotify,
  } = useSpotifyPlayer();

  const palette = useChameleonPalette();

  const [hubPlatform, setHubPlatform] = useState<MusicPlatform>(() =>
    activeMusicPlatform === 'spotify' && isSpotifyConnected ? 'spotify' : 'youtube'
  );
  const [mode, setMode] = useState<HubMode>(() =>
    activeMusicPlatform === 'spotify' && isSpotifyConnected ? 'albums' : 'charts'
  );

  useEffect(() => {
    const target: MusicPlatform =
      activeMusicPlatform === 'spotify' && isSpotifyConnected ? 'spotify' : 'youtube';
    setHubPlatform(target);
    setCenterIdx(0);
    setQuery('');
    setMode((prev) =>
      target === 'spotify' && (prev === 'charts' || prev === 'moods')
        ? 'albums'
        : target === 'youtube' && prev !== 'charts' && prev !== 'moods' && prev !== 'albums' && prev !== 'playlists' && prev !== 'artists'
          ? 'charts'
          : prev
    );
  }, [activeMusicPlatform, isSpotifyConnected]);
  const modeOptions =
    hubPlatform === 'spotify' ? HUB_MODE_OPTIONS_SPOTIFY : HUB_MODE_OPTIONS_YOUTUBE;
  const [centerIdx, setCenterIdx] = useState(0);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 280);

  const [searchedPlaylists, setSearchedPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [searchedArtists, setSearchedArtists] = useState<SpotifyArtistSummary[]>([]);
  const [searchedYtArtists, setSearchedYtArtists] = useState<YouTubeArtistSummary[]>([]);
  const [ytAlbums, setYtAlbums] = useState<YouTubeAlbumSummary[]>(
    () => catalogCacheService.get<YouTubeAlbumSummary[]>('yt:albums:featured') ?? []
  );
  const [searchedYtAlbums, setSearchedYtAlbums] = useState<YouTubeAlbumSummary[]>([]);
  const [ytAlbumTracks, setYtAlbumTracks] = useState<Track[]>([]);
  const [isLoadingYtAlbumTracks, setIsLoadingYtAlbumTracks] = useState(false);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [isLoadingArtistTracks, setIsLoadingArtistTracks] = useState(false);
  const [isSearching, setIsSearching] = useState(false);

  // Descubrimiento real InnerTube (Novedades / Moods estilo Lelonio/Square) + Pinned Favorites
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedIds());
  const [liveCharts, setLiveCharts] = useState<LiveDiscoverItem[]>(
    () => catalogCacheService.get<LiveDiscoverItem[]>('discover:list:charts') ?? []
  );
  const [liveMoods, setLiveMoods] = useState<LiveDiscoverItem[]>(
    () => catalogCacheService.get<LiveDiscoverItem[]>('discover:list:moods') ?? []
  );
  const [discoverTracks, setDiscoverTracks] = useState<Track[]>([]);
  const [isLoadingDiscover, setIsLoadingDiscover] = useState(false);
  const [ytAuth, setYtAuth] = useState<YouTubeAuthStatus>({
    configured: false,
    connected: false,
    user: null,
  });
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistSummary[]>(
    () => catalogCacheService.get<YouTubePlaylistSummary[]>('yt:user:playlists') ?? []
  );
  const [ytArtists, setYtArtists] = useState<YouTubeArtistSummary[]>(
    () => catalogCacheService.get<YouTubeArtistSummary[]>('yt:user:artists') ?? []
  );
  const [ytPlaylistTracks, setYtPlaylistTracks] = useState<Track[]>([]);
  const [isLoadingYtTracks, setIsLoadingYtTracks] = useState(false);
  const [ytNotice, setYtNotice] = useState<string | null>(null);
  const [isMutatingPlaylist, setIsMutatingPlaylist] = useState(false);
  const [inlineDialog, setInlineDialog] = useState<
    | null
    | { kind: 'create' }
    | { kind: 'rename'; id: string; currentName: string }
    | { kind: 'delete'; id: string; currentName: string }
    | { kind: 'import_yt' }
  >(null);
  const [dialogInput, setDialogInput] = useState('');

  const getBackendUrl = () =>
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000');

  const getAuthHeaders = (): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('aura3d_auth_token') : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const openInlineDialog = (
    next:
      | { kind: 'create' }
      | { kind: 'rename'; id: string; currentName: string }
      | { kind: 'delete'; id: string; currentName: string }
      | { kind: 'import_yt' }
  ) => {
    setInlineDialog(next);
    setDialogInput(next.kind === 'rename' ? next.currentName : '');
  };

  const handleConfirmInlineDialog = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inlineDialog) return;
    const dialog = inlineDialog;
    const value = dialogInput.trim();

    if (dialog.kind === 'import_yt') {
      const match = value.match(/[?&]list=([a-zA-Z0-9_-]+)/);
      const listId = match?.[1] || (value.length > 10 ? value : '');
      setInlineDialog(null);
      if (!listId) return;
      void loadYouTubePlaylist(listId, 'Playlist de YouTube Music', 'YouTube Music').then(() => {
        setSpotifyHubOpen(false);
      });
      return;
    }

    if ((dialog.kind === 'create' || dialog.kind === 'rename') && !value) return;

    setIsMutatingPlaylist(true);
    try {
      if (dialog.kind === 'create') {
        const res = await fetch(`${getBackendUrl()}/api/spotify/playlists`, {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ name: value }),
        });
        if (res.ok) {
          catalogCacheService.invalidatePrefix('spotify:playlist:');
          await refreshSpotifyPlaylists();
        }
      } else if (dialog.kind === 'rename') {
        const res = await fetch(`${getBackendUrl()}/api/spotify/playlists/${encodeURIComponent(dialog.id)}`, {
          method: 'PUT',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: JSON.stringify({ name: value }),
        });
        if (res.ok) {
          catalogCacheService.invalidatePrefix('spotify:playlist:');
          await refreshSpotifyPlaylists();
        }
      } else if (dialog.kind === 'delete') {
        const res = await fetch(`${getBackendUrl()}/api/spotify/playlists/${encodeURIComponent(dialog.id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: getAuthHeaders(),
        });
        if (res.ok) {
          catalogCacheService.invalidatePrefix('spotify:playlist:');
          setCenterIdx(0);
          await refreshSpotifyPlaylists();
        }
      }
    } finally {
      setIsMutatingPlaylist(false);
      setInlineDialog(null);
    }
  };

  const togglePinCard = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, 20);
      try {
        localStorage.setItem(PINNED_HUB_KEY, JSON.stringify(next));
      } catch {
        /* ignorar */
      }
      return next;
    });
  }, []);

  const wheelLockRef = useRef(0);

  // Cargar biblioteca Spotify y categorías reales de Novedades / Moods (YouTube Music InnerTube)
  useEffect(() => {
    if (!isSpotifyHubOpen) return;
    if (isSpotifyConnected) {
      if (spotifyAlbums.length === 0) void refreshSpotifyAlbums();
      if (spotifyPlaylists.length === 0) void refreshSpotifyPlaylists();
    }
    const backendUrl = getBackendUrl();
    const fetchSection = async (section: 'charts' | 'moods') => {
      const cacheKey = `discover:list:${section}`;
      if (catalogCacheService.get<LiveDiscoverItem[]>(cacheKey)) return;
      try {
        const res = await fetch(`${backendUrl}/api/youtube/discover?section=${section}`);
        if (!res.ok) return;
        const data = await res.json();
        const items: LiveDiscoverItem[] = Array.isArray(data?.items) ? data.items : [];
        if (items.length > 0) {
          catalogCacheService.set(cacheKey, items, 15 * 60 * 1000);
          if (section === 'charts') setLiveCharts(items);
          else setLiveMoods(items);
        }
      } catch {
        /* fallback a categorías por defecto */
      }
    };
    if (mode === 'charts' && liveCharts.length === 0) void fetchSection('charts');
    if (mode === 'moods' && liveMoods.length === 0) void fetchSection('moods');
  }, [
    isSpotifyHubOpen,
    isSpotifyConnected,
    mode,
    liveCharts.length,
    liveMoods.length,
    spotifyAlbums.length,
    spotifyPlaylists.length,
    refreshSpotifyAlbums,
    refreshSpotifyPlaylists,
    playSpotifyDJ,
  ]);

  // Búsqueda estrictamente separada por plataforma activa del Hub (YouTube Music vs Spotify)
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!isSpotifyHubOpen || q.length < 2) {
      setSearchedPlaylists([]);
      setSearchedArtists([]);
      setSearchedYtArtists([]);
      setSearchedYtAlbums([]);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    setIsSearching(true);
    const tasks: Promise<void>[] = [];

    if (hubPlatform === 'youtube') {
      setSearchedPlaylists([]);
      setSearchedArtists([]);
      if (mode === 'artists') {
        tasks.push(
          youtubeAuthService.searchArtists(q, ctrl.signal).then((items) => {
            if (!cancelled) setSearchedYtArtists(items);
          })
        );
      } else {
        setSearchedYtArtists([]);
      }

      if (mode === 'albums') {
        tasks.push(
          youtubeAuthService.searchAlbums(q, ctrl.signal).then((items) => {
            if (!cancelled) setSearchedYtAlbums(items);
          })
        );
      } else {
        setSearchedYtAlbums([]);
      }
    } else {
      setSearchedYtArtists([]);
      setSearchedYtAlbums([]);
      if (isSpotifyConnected) {
        tasks.push(
          searchSpotifyCatalog(q, 20).then((res) => {
            if (cancelled) return;
            setSearchedSpAlbums(res.albums);
            setSearchedPlaylists(res.playlists);
            setSearchedArtists(res.artists);
          })
        );
      } else {
        setSearchedSpAlbums([]);
        setSearchedPlaylists([]);
        setSearchedArtists([]);
      }
    }

    void Promise.all(tasks).finally(() => {
      if (!cancelled) setIsSearching(false);
    });
    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [debouncedQuery, hubPlatform, mode, isSpotifyHubOpen, isSpotifyConnected, searchSpotifyCatalog]);

  // Construir tarjetas del Cover Flow estrictamente puras por plataforma (cero mezcla YouTube + Spotify)
  const cards: HubCard[] = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();

    if (hubPlatform === 'spotify') {
      if (mode === 'albums') {
        const spList =
          q.length >= 2 && searchedSpAlbums.length > 0
            ? searchedSpAlbums
            : q
              ? spotifyAlbums.filter(
                  (a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
                )
              : spotifyAlbums;
        return spList.map((a) => ({
          id: a.id,
          kind: 'albums',
          title: a.name,
          subtitle: a.artist,
          coverUrl: a.coverUrl,
          uri: a.uri,
          total: a.total,
          releaseDate: a.releaseDate,
        }));
      }

      if (mode === 'playlists') {
        const source = q.length >= 2 && searchedPlaylists.length > 0 ? searchedPlaylists : spotifyPlaylists;
        const filtered =
          q && searchedPlaylists.length === 0
            ? source.filter((p) => p.name.toLowerCase().includes(q))
            : source;
        const spotifyMapped: HubCard[] = filtered.map((p) => ({
          id: p.id,
          kind: 'playlists',
          title: p.name,
          subtitle: p.hasMixTransitions ? 'Mezclas · MIX' : '',
          coverUrl: p.coverUrl,
          uri: p.uri,
          total: p.total,
          hasMixTransitions: p.hasMixTransitions,
        }));
        return spotifyMapped.sort(
          (a, b) => Number(pinnedIds.includes(b.id)) - Number(pinnedIds.includes(a.id))
        );
      }

      // Artistas de Spotify exclusivamente
      if (searchedArtists.length > 0) {
        return searchedArtists.map((ar) => ({
          id: ar.id,
          kind: 'artists',
          title: ar.name,
          subtitle: ar.genres.length > 0 ? ar.genres.join(' · ') : 'Spotify',
          coverUrl: ar.imageUrl,
          uri: ar.uri,
        }));
      }
      const seen = new Set<string>();
      const derived: HubCard[] = [];
      for (const alb of spotifyAlbums) {
        const mainArtist = alb.artist.split(',')[0]?.trim();
        if (!mainArtist || seen.has(mainArtist.toLowerCase())) continue;
        if (q && !mainArtist.toLowerCase().includes(q)) continue;
        seen.add(mainArtist.toLowerCase());
        derived.push({
          id: `artist_${mainArtist}`,
          kind: 'artists',
          title: mainArtist,
          subtitle: 'Spotify',
          coverUrl: alb.coverUrl,
          uri: alb.uri,
        });
      }
      return derived;
    }

    // ── Plataforma YouTube Music exclusivamente ─────────────────────────────
    if (mode === 'albums') {
      const ytSource = q.length >= 2 && searchedYtAlbums.length > 0 ? searchedYtAlbums : ytAlbums;
      const ytFiltered =
        q && searchedYtAlbums.length === 0
          ? ytSource.filter(
              (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
            )
          : ytSource;
      return ytFiltered.map((a) => ({
        id: `ytal:${a.id}`,
        kind: 'albums',
        title: a.title,
        subtitle: a.artist,
        coverUrl: a.coverUrl,
        uri: `youtube:album:${a.id}`,
        editorialTag: 'YOUTUBE',
      }));
    }

    if (mode === 'charts' || mode === 'moods') {
      const liveItems = mode === 'charts' ? liveCharts : liveMoods;
      const fallbackDefs = mode === 'charts' ? DEFAULT_CHARTS : DEFAULT_MOODS;
      const knownArtists = new Set<string>();
      if (mode === 'charts') {
        for (const f of favorites) {
          if (f.sourceType === 'spotify') continue;
          const a = (f.artist || '').split(/[,&]/)[0]?.trim().toLowerCase();
          if (a && a.length >= 2) knownArtists.add(a);
        }
        for (const yAlb of ytAlbums) {
          const a = (yAlb.artist || '').split(/[,&]/)[0]?.trim().toLowerCase();
          if (a && a.length >= 2) knownArtists.add(a);
        }
        for (const yAr of ytArtists) {
          const a = (yAr.name || '').trim().toLowerCase();
          if (a && a.length >= 2) knownArtists.add(a);
        }
      }

      const list: HubCard[] =
        liveItems.length > 0
          ? liveItems
              .filter(
                (d) =>
                  !q ||
                  d.title.toLowerCase().includes(q) ||
                  (d.subtitle || '').toLowerCase().includes(q) ||
                  (d.tag || '').toLowerCase().includes(q)
              )
              .map((d, idx) => {
                const fallbackTint = fallbackDefs[idx % fallbackDefs.length]?.tint;
                const tint = d.colorHex
                  ? `radial-gradient(circle at 24% 20%, ${d.colorHex}38 0%, rgba(16,20,30,0.78) 62%, rgba(8,10,16,0.94) 100%)`
                  : fallbackTint;
                const subLower = (d.subtitle || '').toLowerCase();
                const isFollowedArtistRelease =
                  mode === 'charts' &&
                  d.id !== 'top-charts' &&
                  Array.from(knownArtists).some((a) => subLower.includes(a));
                return {
                  id: `${mode}:${d.id}`,
                  kind: mode,
                  title: d.title,
                  subtitle: d.subtitle || '',
                  coverUrl: d.coverUrl || '',
                  uri: `discover:${mode}:${d.id}`,
                  editorialCode: `${mode === 'charts' ? 'NEW' : 'MOOD'} · ${String(idx + 1).padStart(2, '0')}`,
                  editorialTag: isFollowedArtistRelease
                    ? 'TU ARTISTA'
                    : d.tag || (mode === 'charts' ? 'ESTRENO' : 'MOOD'),
                  editorialTint: tint,
                  browseId: d.browseId,
                  playlistId: d.playlistId,
                  params: d.params,
                };
              })
          : fallbackDefs
              .filter(
                (d) =>
                  !q ||
                  d.title.toLowerCase().includes(q) ||
                  d.subtitle.toLowerCase().includes(q) ||
                  d.tag.toLowerCase().includes(q)
              )
              .map((d) => ({
                id: `${mode}:${d.id}`,
                kind: mode,
                title: d.title,
                subtitle: d.subtitle,
                coverUrl: '',
                uri: `discover:${mode}:${d.id}`,
                editorialCode: d.code,
                editorialTag: d.tag,
                editorialTint: d.tint,
              }));
      return [...list].sort((a, b) => {
        const pinDiff = Number(pinnedIds.includes(b.id)) - Number(pinnedIds.includes(a.id));
        if (pinDiff !== 0) return pinDiff;
        return (
          Number(b.editorialTag === 'TU ARTISTA') - Number(a.editorialTag === 'TU ARTISTA')
        );
      });
    }

    if (mode === 'playlists') {
      const ytFiltered = q
        ? ytPlaylists.filter((p) => p.title.toLowerCase().includes(q))
        : ytPlaylists;
      const ytMapped: HubCard[] = ytFiltered.map((p) => ({
        id: `ytpl:${p.id}`,
        kind: 'playlists',
        title: p.title,
        subtitle: p.owner || 'YouTube Music',
        coverUrl: p.coverUrl,
        uri: `youtube:playlist:${p.id}`,
        total: p.total,
        editorialTag: 'YOUTUBE',
      }));
      return ytMapped.sort(
        (a, b) => Number(pinnedIds.includes(b.id)) - Number(pinnedIds.includes(a.id))
      );
    }

    // Artistas de YouTube exclusivamente
    if (searchedYtArtists.length > 0) {
      return searchedYtArtists.map((ar) => ({
        id: `ytar:${ar.id}`,
        kind: 'artists',
        title: ar.name,
        subtitle: ar.subtitle || 'YouTube Music',
        coverUrl: ar.imageUrl,
        uri: `youtube:artist:${ar.id}`,
        editorialTag: 'YOUTUBE',
      }));
    }
    const ytArFiltered = q
      ? ytArtists.filter((ar) => ar.name.toLowerCase().includes(q))
      : ytArtists;
    return ytArFiltered.map((ar) => ({
      id: `ytar:${ar.id}`,
      kind: 'artists',
      title: ar.name,
      subtitle: 'YouTube',
      coverUrl: ar.imageUrl,
      uri: `youtube:artist:${ar.id}`,
      editorialTag: 'YOUTUBE',
    }));
  }, [hubPlatform, mode, debouncedQuery, spotifyAlbums, searchedSpAlbums, spotifyPlaylists, ytAlbums, searchedYtAlbums, ytPlaylists, ytArtists, searchedPlaylists, searchedArtists, searchedYtArtists, pinnedIds, liveCharts, liveMoods, favorites]);

  const safeIdx = cards.length > 0 ? Math.min(centerIdx, cards.length - 1) : 0;
  const centeredCard = cards[safeIdx] || null;

  const goTo = useCallback(
    (idx: number) => {
      if (cards.length === 0) return;
      setCenterIdx(Math.max(0, Math.min(cards.length - 1, idx)));
    },
    [cards.length]
  );

  // Cargar álbumes destacados de YouTube Music (100 % gratis, sin requerir Spotify)
  useEffect(() => {
    if (!isSpotifyHubOpen || ytAlbums.length > 0) return;
    let cancelled = false;
    void youtubeAuthService.searchAlbums('').then((list) => {
      if (cancelled || list.length === 0) return;
      catalogCacheService.set('yt:albums:featured', list, 15 * 60 * 1000);
      setYtAlbums(list);
    });
    return () => {
      cancelled = true;
    };
  }, [isSpotifyHubOpen, ytAlbums.length]);

  // Cargar estado gratuito de cuenta YouTube / Google OAuth, playlists y artistas suscritos
  useEffect(() => {
    if (!isSpotifyHubOpen) return;
    let cancelled = false;
    void youtubeAuthService.getStatus().then((status) => {
      if (cancelled) return;
      setYtAuth(status);
      if (status.connected) {
        if (!isSpotifyConnected) {
          setMode((prev) => (prev === 'albums' || prev === 'charts' ? 'playlists' : prev));
        }
        void youtubeAuthService.getPlaylists().then((list) => {
          if (cancelled) return;
          if (list.length > 0) {
            catalogCacheService.set('yt:user:playlists', list, 5 * 60 * 1000);
            setYtPlaylists(list);
          }
        });
        void youtubeAuthService.getArtists().then((artists) => {
          if (cancelled) return;
          if (artists.length > 0) {
            catalogCacheService.set('yt:user:artists', artists, 10 * 60 * 1000);
            setYtArtists(artists);
          }
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSpotifyHubOpen, isSpotifyConnected]);

  const handleConnectYouTube = useCallback(async () => {
    setYtNotice(null);
    const res = await youtubeAuthService.connect();
    if (!res.ok && res.error) {
      setYtNotice(res.error);
    }
  }, []);

  const playTrackWithFreeFallback = useCallback(
    async (
      track: Track,
      idx: number,
      tracksList: Track[],
      contextUri: string | null,
      orderedUris: string[]
    ) => {
      if (track.sourceType === 'youtube' || Boolean(track.youtubeId) || !track.spotifyUri) {
        setQueue(tracksList, idx);
        void playTrack(track);
        return;
      }
      const ok = await playUri(track.spotifyUri || track.id, contextUri, orderedUris, {
        track,
        queueTracks: tracksList,
      });
      if (!ok) {
        usePlayerStore
          .getState()
          .setAudioError(
            'No se pudo iniciar la reproducción directa de esta pista de Spotify. Intenta otra canción.'
          );
      }
    },
    [playUri, playTrack, setQueue]
  );

  // Cargar automáticamente las canciones del elemento centrado en el Cover Flow 3D
  useEffect(() => {
    if (!isSpotifyHubOpen || !centeredCard) return;

    // Álbum de YouTube Music (FILTER_ALBUM / New Releases estilo Square) con caché L1/L2 IndexedDB
    if (centeredCard.id.startsWith('ytal:')) {
      const ytAlbumId = centeredCard.id.slice(5);
      const cacheKey = `yt:al:${ytAlbumId}`;
      const uriKey = `youtube:album:${ytAlbumId}`;
      const cached = catalogCacheService.get<Track[]>(cacheKey);
      if (cached) {
        setYtAlbumTracks(cached);
        setIsLoadingYtAlbumTracks(false);
        return;
      }
      let cancelled = false;
      const ctrl = new AbortController();
      setIsLoadingYtAlbumTracks(true);
      const timer = window.setTimeout(() => {
        void (async () => {
          const persisted = await persistentContextCache.read(uriKey);
          if (!cancelled && persisted && persisted.tracks.length > 0) {
            catalogCacheService.set(cacheKey, persisted.tracks, 15 * 60 * 1000);
            setYtAlbumTracks(persisted.tracks);
            setIsLoadingYtAlbumTracks(false);
            return;
          }
          const tracks = await youtubeAuthService.getAlbumTracks(ytAlbumId, centeredCard.title, ctrl.signal);
          if (cancelled) return;
          if (tracks.length > 0) {
            catalogCacheService.set(cacheKey, tracks, 15 * 60 * 1000);
            void persistentContextCache.write(uriKey, tracks, null);
          }
          setYtAlbumTracks(tracks);
          setIsLoadingYtAlbumTracks(false);
        })();
      }, 160);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        ctrl.abort();
      };
    }

    // Playlist personal de YouTube / YouTube Music (OAuth 2.0 gratuito) con caché L1/L2 IndexedDB
    if (centeredCard.id.startsWith('ytpl:')) {
      const ytPlId = centeredCard.id.slice(5);
      const cacheKey = `yt:pl:${ytPlId}`;
      const uriKey = `youtube:playlist:${ytPlId}`;
      const cached = catalogCacheService.get<Track[]>(cacheKey);
      if (cached) {
        setYtPlaylistTracks(cached);
        setIsLoadingYtTracks(false);
        return;
      }
      let cancelled = false;
      const ctrl = new AbortController();
      setIsLoadingYtTracks(true);
      const timer = window.setTimeout(() => {
        void (async () => {
          const persisted = await persistentContextCache.read(uriKey);
          if (!cancelled && persisted && persisted.tracks.length > 0) {
            catalogCacheService.set(cacheKey, persisted.tracks, 5 * 60 * 1000);
            setYtPlaylistTracks(persisted.tracks);
            setIsLoadingYtTracks(false);
            return;
          }
          const tracks = await youtubeAuthService.getPlaylistTracks(ytPlId, ctrl.signal);
          if (cancelled) return;
          if (tracks.length > 0) {
            catalogCacheService.set(cacheKey, tracks, 5 * 60 * 1000);
            void persistentContextCache.write(uriKey, tracks, null);
          }
          setYtPlaylistTracks(tracks);
          setIsLoadingYtTracks(false);
        })();
      }, 160);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        ctrl.abort();
      };
    }

    // Artista / canal suscrito de YouTube (OAuth 2.0 gratuito) con cancelación + settle 160ms
    if (centeredCard.id.startsWith('ytar:')) {
      const cacheKey = `yt:ar:${centeredCard.id}`;
      const cached = catalogCacheService.get<Track[]>(cacheKey);
      if (cached) {
        setArtistTracks(cached);
        setIsLoadingArtistTracks(false);
        return;
      }
      let cancelled = false;
      const ctrl = new AbortController();
      setIsLoadingArtistTracks(true);
      const ytBrowseId = centeredCard.id.slice(5);
      const timer = window.setTimeout(() => {
        void youtubeAuthService.getArtistTopTracks(ytBrowseId, centeredCard.title, ctrl.signal).then((tracks) => {
          if (cancelled) return;
          if (tracks.length > 0) catalogCacheService.set(cacheKey, tracks, 10 * 60 * 1000);
          setArtistTracks(tracks);
          setIsLoadingArtistTracks(false);
        });
      }, 160);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
        ctrl.abort();
      };
    }

    // Descubrimiento YouTube Music InnerTube (Novedades / Moods): con caché TTL de 10 min
    if (centeredCard.kind === 'charts' || centeredCard.kind === 'moods') {
      const categoryId = centeredCard.id.slice(centeredCard.id.indexOf(':') + 1);
      const cacheKey = `discover:${centeredCard.kind}:${categoryId}`;
      const cached = catalogCacheService.get<Track[]>(cacheKey);
      if (cached) {
        setDiscoverTracks(cached);
        setIsLoadingDiscover(false);
        return;
      }
      let cancelled = false;
      setIsLoadingDiscover(true);

      // Radar de estrenos de artistas seguidos/favoritos (followedReleasesService, semáforo ×5 + caché 24h)
      if (categoryId === 'followed-radar') {
        const st = usePlayerStore.getState();
        const artistSet = new Map<string, { id: string; name: string }>();
        for (const tr of [...st.favorites, ...st.queue]) {
          const clean = (tr.artist || '').split(/[,&]|feat\.|ft\./i)[0]?.trim();
          if (clean && clean.length >= 2 && !/desconocido|unknown|youtube/i.test(clean)) {
            const k = clean.toLowerCase();
            if (!artistSet.has(k)) artistSet.set(k, { id: k, name: clean });
          }
          if (artistSet.size >= 8) break;
        }
        const artists =
          artistSet.size > 0
            ? Array.from(artistSet.values())
            : [
                { id: 'the weeknd', name: 'The Weeknd' },
                { id: 'bad bunny', name: 'Bad Bunny' },
                { id: 'dua lipa', name: 'Dua Lipa' },
                { id: 'billie eilish', name: 'Billie Eilish' },
              ];
        const todayIso = new Date().toISOString().slice(0, 10);
        void followedReleasesService
          .loadForArtists(
            artists,
            'youtube',
            async (art): Promise<ReleaseItem[]> => {
              const r = await fetch(
                `${getBackendUrl()}/api/youtube/search?q=${encodeURIComponent(`${art.name} official audio new`)}&type=video`
              );
              if (!r.ok) return [];
              const d = await r.json().catch(() => null);
              const items = Array.isArray(d?.results) ? d.results.slice(0, 3) : [];
              return items.map(
                (v: { id: string; title: string; artist?: string; thumbnail?: string }): ReleaseItem => ({
                  id: v.id,
                  title: v.title,
                  artist: v.artist || art.name,
                  coverUrl: v.thumbnail || '',
                  releaseDate: todayIso,
                  platform: 'youtube',
                  uri: `yt_${v.id}`,
                })
              );
            },
            { months: 12 }
          )
          .then(({ releases }) => {
            if (cancelled) return;
            const mapped: Track[] = releases.map((rel) => ({
              id: `yt_${rel.id}`,
              youtubeId: rel.id,
              title: rel.title,
              artist: rel.artist,
              album: 'Radar de Estrenos',
              duration: 0,
              coverUrl: rel.coverUrl,
              sourceType: 'youtube',
              addedAt: Date.now(),
            }));
            if (mapped.length > 0) {
              catalogCacheService.set(cacheKey, mapped, 10 * 60 * 1000);
            }
            setDiscoverTracks(mapped);
          })
          .catch(() => {
            if (!cancelled) setDiscoverTracks([]);
          })
          .finally(() => {
            if (!cancelled) setIsLoadingDiscover(false);
          });
        return () => {
          cancelled = true;
        };
      }

      const qs = new URLSearchParams({
        section: centeredCard.kind,
        id: categoryId,
        title: centeredCard.title,
      });
      if (centeredCard.browseId) qs.set('browseId', centeredCard.browseId);
      if (centeredCard.playlistId) qs.set('playlistId', centeredCard.playlistId);
      if (centeredCard.params) qs.set('params', centeredCard.params);

      fetch(`${getBackendUrl()}/api/youtube/discover?${qs.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled) return;
          const items = Array.isArray(data?.tracks) ? data.tracks : [];
          const mapped: Track[] = items.map(
            (v: { id: string; title: string; artist: string; duration: number; thumbnail: string }) => ({
              id: `yt_${v.id}`,
              youtubeId: v.id,
              title: v.title,
              artist: v.artist,
              album: centeredCard.title,
              duration: v.duration || 0,
              coverUrl: v.thumbnail,
              sourceType: 'youtube',
            })
          );
          if (mapped.length > 0) {
            catalogCacheService.set(cacheKey, mapped, 10 * 60 * 1000);
          }
          setDiscoverTracks(mapped);
        })
        .catch(() => {
          if (!cancelled) setDiscoverTracks([]);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingDiscover(false);
        });
      return () => {
        cancelled = true;
      };
    }

    if (!isSpotifyConnected) return;

    if (centeredCard.kind === 'albums') {
      if (activeSpotifyAlbumId !== centeredCard.id) {
        void selectSpotifyAlbum(centeredCard.id);
      }
      return;
    }

    if (centeredCard.kind === 'playlists') {
      if (activeSpotifyPlaylistId !== centeredCard.id) {
        void selectSpotifyPlaylist(centeredCard.id);
      }
      return;
    }

    // Modo Artistas: buscar canciones top del artista centrado
    let cancelled = false;
    setIsLoadingArtistTracks(true);
    searchSpotifyTracks(centeredCard.title, 20)
      .then((tracks) => {
        if (!cancelled) setArtistTracks(tracks);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingArtistTracks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isSpotifyHubOpen,
    isSpotifyConnected,
    centeredCard?.id,
    centeredCard?.kind,
    centeredCard?.title,
    activeSpotifyAlbumId,
    activeSpotifyPlaylistId,
    selectSpotifyAlbum,
    selectSpotifyPlaylist,
    searchSpotifyTracks,
  ]);

  // Navegación con teclado (Esc, ←, →)
  useEffect(() => {
    if (!isSpotifyHubOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSpotifyHubOpen(false);
      } else if (
        document.activeElement?.tagName !== 'INPUT' &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        goTo(safeIdx + (e.key === 'ArrowRight' ? 1 : -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSpotifyHubOpen, setSpotifyHubOpen, goTo, safeIdx]);

  const handleWheel = (e: React.WheelEvent) => {
    const now = Date.now();
    if (now - wheelLockRef.current < 160) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(delta) < 12) return;
    wheelLockRef.current = now;
    goTo(safeIdx + (delta > 0 ? 1 : -1));
  };

  const displayedTracks: Track[] = useMemo(() => {
    if (!centeredCard) return [];
    if (centeredCard.id.startsWith('ytal:')) return ytAlbumTracks;
    if (centeredCard.id.startsWith('ytpl:')) return ytPlaylistTracks;
    if (centeredCard.kind === 'charts' || centeredCard.kind === 'moods') return discoverTracks;
    if (centeredCard.kind === 'albums') return spotifyAlbumTracks;
    if (centeredCard.kind === 'playlists') return spotifyPlaylistTracks;
    return artistTracks;
  }, [centeredCard, ytAlbumTracks, ytPlaylistTracks, discoverTracks, spotifyAlbumTracks, spotifyPlaylistTracks, artistTracks]);

  const isLoadingTracks =
    centeredCard?.id.startsWith('ytal:')
      ? isLoadingYtAlbumTracks
      : centeredCard?.id.startsWith('ytpl:')
        ? isLoadingYtTracks
        : centeredCard?.kind === 'charts' || centeredCard?.kind === 'moods'
          ? isLoadingDiscover
          : centeredCard?.kind === 'albums'
            ? isLoadingSpotifyAlbumTracks
            : centeredCard?.kind === 'playlists'
              ? isLoadingSpotifyPlaylistTracks
              : isLoadingArtistTracks;

  const isFav = (id: string) => favorites.some((f) => f.id === id);

  const handlePlayCentered = () => {
    if (!centeredCard) return;
    if (
      centeredCard.id.startsWith('ytal:') ||
      centeredCard.id.startsWith('ytpl:') ||
      centeredCard.kind === 'charts' ||
      centeredCard.kind === 'moods'
    ) {
      const first = displayedTracks[0];
      if (first) {
        setQueue(displayedTracks, 0);
        void playTrack(first);
      } else if (centeredCard.id.startsWith('ytal:')) {
        const browseId = centeredCard.id.slice(5);
        void youtubeAuthService.getAlbumTracks(browseId, centeredCard.title).then((tracks) => {
          if (tracks.length > 0) {
            setYtAlbumTracks(tracks);
            setQueue(tracks, 0);
            void playTrack(tracks[0]);
          }
        });
      }
      return;
    }
    if (centeredCard.kind === 'albums') {
      void playSpotifyAlbum(centeredCard.uri).then((ok) => {
        if (!ok && displayedTracks[0]) {
          void playTrackWithFreeFallback(displayedTracks[0], 0, displayedTracks, null, []);
        }
      });
      return;
    }
    const first = displayedTracks[0];
    if (first) {
      const uris = displayedTracks
        .map((t) => t.spotifyUri || t.id)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      void playTrackWithFreeFallback(
        first,
        0,
        displayedTracks,
        centeredCard.kind === 'playlists' ? centeredCard.uri : null,
        uris
      );
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Catálogo Cover Flow de Álbumes, Playlists y Artistas"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: IOS_EASE.out }}
      className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#05070e] text-white select-none pointer-events-auto"
    >
          {/* Fondo ambiental ligero GPU-friendly derivado de la paleta del álbum centrado (cero rAF/blur pesado) */}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none transition-[background] duration-500 ease-out"
            style={{
              background: `radial-gradient(circle at 28% 42%, ${palette.primary || '#1DB954'}38 0%, transparent 56%), radial-gradient(circle at 76% 62%, ${palette.secondary || '#1e293b'}42 0%, transparent 58%), linear-gradient(180deg, rgba(6,9,18,0.84) 0%, rgba(5,7,14,0.96) 100%)`,
            }}
          />

          {/* Barra superior Liquid Glass */}
          <header className="relative z-20 px-4 sm:px-7 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
            {/* Secciones exclusivas del servicio activo (sin mezclar YouTube y Spotify) */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto max-w-full">
              <IOSSegmentedControl
                options={modeOptions}
                value={mode}
                onChange={(nextMode) => {
                  setMode(nextMode);
                  setCenterIdx(0);
                }}
                layoutId="hub-mode-pill"
                ariaLabel="Secciones del catálogo"
                className="ios-glass-chrome"
              />
            </div>

            {/* Buscador aislado para la plataforma activa */}
            <div className="relative flex-1 min-w-[190px] max-w-[340px]">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/50 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCenterIdx(0);
                }}
                placeholder={
                  hubPlatform === 'spotify'
                    ? mode === 'albums'
                      ? 'Buscar álbumes en Spotify...'
                      : mode === 'playlists'
                        ? 'Buscar playlists en Spotify...'
                        : 'Buscar artistas en Spotify...'
                    : mode === 'albums'
                      ? 'Buscar álbumes en YouTube Music...'
                      : mode === 'playlists'
                        ? 'Filtrar playlists de YouTube...'
                        : mode === 'artists'
                          ? 'Buscar artistas en YouTube Music...'
                          : mode === 'charts'
                            ? 'Filtrar novedades de YouTube...'
                            : 'Filtrar moods de YouTube...'
                }
                className="w-full h-9 pl-9 pr-8 rounded-full ios-glass-chrome text-xs text-white placeholder-white/45 focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              {isSearching ? (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/75 animate-spin" />
              ) : query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {/* Acciones derecha */}
            <div className="flex items-center gap-2">
              {hubPlatform === 'youtube' && (currentTrack || displayedTracks.length > 0) && (
                <button
                  type="button"
                  disabled={loadingQuickMix}
                  onClick={() => {
                    const seed = currentTrack || displayedTracks[0];
                    if (!seed || loadingQuickMix) return;
                    setLoadingQuickMix(true);
                    void fetchSimilarTracksForSeed({
                      youtubeId: seed.youtubeId,
                      title: seed.title,
                      artist: seed.artist,
                    })
                      .then((sim) => {
                        if (sim.length > 0) {
                          setQueue([seed, ...sim]);
                          if (seed.youtubeId) {
                            void loadYouTubeTrack(seed.youtubeId, {
                              title: seed.title,
                              artist: seed.artist,
                              thumbnail: seed.coverUrl,
                            });
                          }
                          setSpotifyHubOpen(false);
                        }
                      })
                      .finally(() => setLoadingQuickMix(false));
                  }}
                  className="h-9 px-3 rounded-full ios-glass-chrome ios-press flex items-center gap-1.5 text-[11.5px] font-semibold text-white/85 hover:text-white cursor-pointer disabled:opacity-50"
                  title="Iniciar Mix Inteligente por estilo"
                >
                  {loadingQuickMix ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Radio className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">Mix</span>
                </button>
              )}
              {hubPlatform === 'spotify' && isSpotifyConnected && spotifyNeedsReauth && (
                <button
                  type="button"
                  onClick={() => void connectSpotify()}
                  className="h-9 px-3.5 rounded-full bg-[#1DB954] text-[#05080f] text-xs font-bold cursor-pointer"
                >
                  Reconectar
                </button>
              )}
              {hubPlatform === 'spotify' && isSpotifyConnected && (
                <>
                  <button
                    type="button"
                    onClick={() => setWrappedOpen(true)}
                    className="h-9 px-3 rounded-full text-[11.5px] font-bold text-white inline-flex items-center gap-1.5 cursor-pointer border border-white/20 transition-transform hover:scale-[1.03]"
                    style={{
                      background: 'linear-gradient(135deg, #1db954 0%, #0ea5e9 55%, #7c3aed 100%)',
                    }}
                    title="Abrir tu Spotify Wrapped"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Wrapped</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void playSpotifyDJ()}
                    className="h-9 px-3 rounded-full ios-glass-chrome ios-press flex items-center gap-1.5 text-[11.5px] font-semibold text-white/90 hover:text-white cursor-pointer"
                    title="Iniciar DJ Livi / Spotify AI DJ"
                  >
                    <Disc3 className="w-3.5 h-3.5 text-[#1ed760]" />
                    <span className="hidden sm:inline">DJ Livi</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void refreshSpotifyAlbums();
                      void refreshSpotifyPlaylists();
                    }}
                    className="w-9 h-9 rounded-full ios-glass-chrome ios-press flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                    title="Sincronizar biblioteca de Spotify"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${
                        isLoadingSpotifyAlbums || isLoadingSpotifyPlaylists ? 'animate-spin' : ''
                      }`}
                    />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSpotifyHubOpen(false)}
                className="w-9 h-9 rounded-full ios-glass-chrome ios-press flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                aria-label="Cerrar catálogo"
                title="Cerrar (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {ytNotice && (
            <div className="relative z-20 mx-4 sm:mx-8 mb-1 px-4 py-2 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-[11.5px] text-amber-100 flex items-center justify-between gap-3">
              <span>{ytNotice}</span>
              <button
                type="button"
                onClick={() => setYtNotice(null)}
                className="text-amber-200 hover:text-white cursor-pointer shrink-0"
                aria-label="Cerrar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Cuerpo principal estrictamente aislado por plataforma */}
          {hubPlatform === 'spotify' && !isSpotifyConnected ? (
            <div className="relative z-20 flex-1 flex items-center justify-center px-6">
              <div className="ios-glass-sheet rounded-[28px] p-8 max-w-md text-center space-y-4">
                <Disc3 className="w-11 h-11 text-[#1DB954] mx-auto" />
                <h2 className="font-aesthetic text-xl text-white">Catálogo de Spotify</h2>
                <p className="font-editorial-serif italic text-sm text-white/65 leading-relaxed">
                  Conecta tu cuenta de Spotify para explorar tus álbumes, playlists y artistas en su propia cola independiente sin mezclarse con YouTube.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void connectSpotify()}
                    className="px-5 py-2.5 rounded-full bg-[#1DB954] text-[#05080f] text-xs font-bold cursor-pointer hover:brightness-110 transition-all"
                  >
                    Conectar Spotify
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHubPlatform('youtube');
                      setMode('charts');
                      setCenterIdx(0);
                    }}
                    className="px-5 py-2.5 rounded-full ios-glass-tile text-white text-xs font-semibold cursor-pointer hover:bg-white/15 transition-all"
                  >
                    Ir a YouTube
                  </button>
                </div>
              </div>
            </div>
          ) : hubPlatform === 'youtube' && mode === 'playlists' && !ytAuth.connected && ytPlaylists.length === 0 ? (
            <div className="relative z-20 flex-1 flex items-center justify-center px-6">
              <div className="ios-glass-sheet rounded-[28px] p-8 max-w-md text-center space-y-4">
                <PlayCircle className="w-11 h-11 text-rose-400 mx-auto" />
                <h2 className="font-aesthetic text-xl text-white">Playlists de YouTube</h2>
                <p className="font-editorial-serif italic text-sm text-white/65 leading-relaxed">
                  Conecta tu cuenta de YouTube o pega el enlace de cualquier playlist para cargarla directamente en tu cola de YouTube.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleConnectYouTube()}
                    className="px-5 py-2.5 rounded-full ios-pill-active text-xs font-bold cursor-pointer transition-all"
                  >
                    Conectar YouTube
                  </button>
                  <button
                    type="button"
                    onClick={() => openInlineDialog({ kind: 'import_yt' })}
                    className="px-5 py-2.5 rounded-full ios-glass-tile text-white text-xs font-semibold cursor-pointer hover:bg-white/15 transition-all"
                  >
                    Importar por enlace
                  </button>
                </div>
                {inlineDialog?.kind === 'import_yt' && (
                  <form
                    onSubmit={(e) => void handleConfirmInlineDialog(e)}
                    className="pt-2 space-y-2.5 text-left"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={dialogInput}
                      onChange={(e) => setDialogInput(e.target.value)}
                      placeholder="https://music.youtube.com/playlist?list=..."
                      className="w-full h-9 px-3.5 rounded-[16px] bg-white/[0.06] border border-white/[0.12] text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setInlineDialog(null)}
                        className="h-8 px-3.5 rounded-full ios-glass-tile text-[11px] text-white/75 hover:text-white cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={!dialogInput.trim()}
                        className="h-8 px-4 rounded-full ios-pill-active text-[11px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        Importar
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          ) : (
            <div className="relative z-20 flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 px-4 sm:px-8 pb-6 pt-2 items-center">
              {/* ── COLUMNA IZQUIERDA: Escenario Cover Flow 3D ── */}
              <div
                onWheel={handleWheel}
                className="flex flex-col items-center justify-center min-h-[300px] lg:h-full"
              >
                {cards.length === 0 ? (
                  <div className="liquify-card rounded-3xl p-8 text-center text-xs text-white/60 max-w-sm">
                    {isLoadingSpotifyAlbums || isLoadingSpotifyPlaylists || isSearching
                      ? `Cargando catálogo de ${hubPlatform === 'spotify' ? 'Spotify' : 'YouTube'}...`
                      : `Sin elementos en ${hubPlatform === 'spotify' ? 'Spotify' : 'YouTube'}. Prueba buscando arriba.`}
                  </div>
                ) : (
                  <>
                    {/* Escenario 3D con perspectiva */}
                    <div
                      className="relative w-full h-[250px] sm:h-[310px] lg:h-[350px] flex items-center justify-center overflow-visible"
                      style={{ perspective: '1200px', contain: 'layout style' }}
                    >
                      {cards.map((card, idx) => {
                        const offset = idx - safeIdx;
                        if (Math.abs(offset) > 3) return null;
                        const isCenter = offset === 0;
                        const sign = offset > 0 ? 1 : -1;
                        const translateX = isCenter ? 0 : sign * (135 + (Math.abs(offset) - 1) * 74);
                        const rotateY = isCenter ? 0 : -sign * 40;
                        const scale = isCenter ? 1 : Math.max(0.68, 0.82 - Math.abs(offset) * 0.06);
                        const opacity = isCenter ? 1 : Math.max(0.3, 0.72 - Math.abs(offset) * 0.16);

                        const isEditorialSleeve =
                          (card.kind === 'charts' || card.kind === 'moods') && !card.coverUrl;
                        const activeDiscoverThumb = isCenter && isEditorialSleeve ? discoverTracks[0]?.coverUrl : '';

                        return (
                          <motion.button
                            key={card.id}
                            type="button"
                            onClick={() => {
                              if (isCenter) handlePlayCentered();
                              else goTo(idx);
                            }}
                            initial={false}
                            animate={{
                              x: translateX,
                              y: 0,
                              rotateY,
                              scale,
                              opacity,
                            }}
                            whileHover={
                              isCenter
                                ? { y: -5, scale: 1.02 }
                                : { opacity: Math.min(1, opacity + 0.18) }
                            }
                            whileTap={{ scale: scale * 0.97 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            style={{
                              zIndex: 30 - Math.abs(offset),
                              backfaceVisibility: 'hidden',
                              WebkitBackfaceVisibility: 'hidden',
                              willChange: 'transform, opacity',
                            }}
                            className={`absolute w-[196px] h-[196px] sm:w-[238px] sm:h-[238px] lg:w-[266px] lg:h-[266px] rounded-[26px] overflow-hidden cursor-pointer border text-left bg-[#0c101b] ${
                              isCenter
                                ? 'border-white/28 shadow-[0_22px_48px_rgba(0,0,0,0.72)]'
                                : 'border-white/12 shadow-[0_14px_30px_rgba(0,0,0,0.55)]'
                            } ${
                              card.hasMixTransitions && mixMonographEnabled
                                ? 'spotify-mix-monograph'
                                : ''
                            }`}
                          >
                            {isEditorialSleeve ? (
                              /* Funda Editorial Liquid Glass única por categoría (Novedades / Moods) */
                              <div
                                className="relative w-full h-full flex flex-col justify-between p-5 sm:p-6"
                                style={{ background: card.editorialTint }}
                              >
                                {activeDiscoverThumb && (
                                  <img
                                    src={activeDiscoverThumb}
                                    alt=""
                                    aria-hidden="true"
                                    className="absolute inset-0 w-full h-full object-cover opacity-[0.22] mix-blend-luminosity scale-105 pointer-events-none"
                                  />
                                )}
                                <div className="relative z-10 flex items-center justify-between gap-2">
                                  <span className="font-mono tabular-nums text-[10px] tracking-[0.2em] text-white/60">
                                    {card.editorialCode}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full ios-glass-tile text-[9.5px] font-mono tracking-[0.14em] text-white/80">
                                    {card.editorialTag}
                                  </span>
                                </div>

                                <div className="relative z-10 pt-3 border-t border-white/[0.14] space-y-1.5">
                                  <p className="font-aesthetic text-[20px] sm:text-[24px] leading-[1.06] tracking-[-0.02em] text-white line-clamp-2">
                                    {card.title}
                                  </p>
                                  <p className="font-editorial-serif italic text-[12.5px] sm:text-[13.5px] text-white/65 line-clamp-2 leading-snug">
                                    {card.subtitle}
                                  </p>
                                </div>
                              </div>
                            ) : card.coverUrl ? (
                              <img
                                src={card.coverUrl}
                                alt={card.title}
                                className={`w-full h-full object-cover ${
                                  card.kind === 'artists' ? 'scale-[1.02]' : ''
                                }`}
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-white/[0.04]">
                                {card.kind === 'artists' ? (
                                  <User className="w-14 h-14 text-white/30" />
                                ) : (
                                  <Disc3 className="w-14 h-14 text-white/30" />
                                )}
                              </div>
                            )}

                            {/* Brillo óptico de cristal */}
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                background:
                                  'linear-gradient(150deg, rgba(255,255,255,0.2) 0%, transparent 44%, rgba(0,0,0,0.3) 100%)',
                              }}
                            />

                            {card.hasMixTransitions && (
                              <span className="absolute top-3 left-3 px-2 py-0.5 rounded-full bg-black/65 border border-white/20 text-white text-[10px] font-mono tabular-nums font-semibold">
                                MIX
                              </span>
                            )}
                          </motion.button>
                        );
                      })}
                      {/* Reflejo óptico de suelo bajo la portada centrada (gradiente puro, sin filter:blur) */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-2 left-1/2 -translate-x-1/2 w-[260px] sm:w-[320px] h-10 rounded-full opacity-55"
                        style={{
                          background: `radial-gradient(ellipse at center, ${palette.primary || 'rgba(255,255,255,0.28)'}50 0%, transparent 70%)`,
                        }}
                      />
                    </div>

                    {/* Metadatos del elemento centrado + Controles Cover Flow */}
                    {centeredCard && (
                      <div className="mt-2 flex flex-col items-center text-center gap-3 max-w-md px-4">
                        <div className="min-w-0">
                          <h3 className="font-aesthetic text-[20px] sm:text-[24px] text-white leading-tight truncate max-w-[340px]">
                            {centeredCard.title}
                          </h3>
                          {(centeredCard.subtitle || (centeredCard.total && centeredCard.total > 0)) && (
                            <p className="font-editorial-serif italic text-[15px] text-white/65 truncate max-w-[320px]">
                              {centeredCard.subtitle}
                              {centeredCard.subtitle && centeredCard.total && centeredCard.total > 0 ? ' · ' : ''}
                              {centeredCard.total && centeredCard.total > 0
                                ? `${centeredCard.total} canciones`
                                : ''}
                            </p>
                          )}
                        </div>

                        {/* Fila principal limpia: Anterior · Reproducir · Fijar · Siguiente */}
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => goTo(safeIdx - 1)}
                            disabled={safeIdx <= 0}
                            className="w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/85 hover:text-white disabled:opacity-30 cursor-pointer"
                            aria-label="Anterior"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={handlePlayCentered}
                            className="h-9 px-5 rounded-full ios-pill-active text-xs font-bold flex items-center gap-2 cursor-pointer ios-press"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>Reproducir</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => togglePinCard(centeredCard.id)}
                            className={`w-9 h-9 rounded-full ios-press flex items-center justify-center transition-all cursor-pointer ${
                              pinnedIds.includes(centeredCard.id)
                                ? 'ios-pill-active'
                                : 'ios-glass-tile text-white/75 hover:text-white'
                            }`}
                            title={pinnedIds.includes(centeredCard.id) ? 'Quitar fijado' : 'Fijar favorito al inicio'}
                            aria-label="Fijar favorito"
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => goTo(safeIdx + 1)}
                            disabled={safeIdx >= cards.length - 1}
                            className="w-9 h-9 rounded-full ios-glass-tile ios-press flex items-center justify-center text-white/85 hover:text-white disabled:opacity-30 cursor-pointer"
                            aria-label="Siguiente"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Acciones contextuales secundarias (discretas) */}
                        {(centeredCard.kind === 'playlists' && isSpotifyConnected) ||
                        centeredCard.kind === 'charts' ||
                        centeredCard.kind === 'moods' ||
                        centeredCard.hasMixTransitions ? (
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            {centeredCard.kind === 'playlists' && isSpotifyConnected && (
                              <>
                                <button
                                  type="button"
                                  disabled={isMutatingPlaylist}
                                  onClick={() => openInlineDialog({ kind: 'create' })}
                                  className="h-7 px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] text-white/75 hover:text-white cursor-pointer disabled:opacity-40"
                                  title="Crear nueva playlist en Spotify"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Nueva</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isMutatingPlaylist}
                                  onClick={() =>
                                    openInlineDialog({
                                      kind: 'rename',
                                      id: centeredCard.id,
                                      currentName: centeredCard.title,
                                    })
                                  }
                                  className="h-7 px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] text-white/75 hover:text-white cursor-pointer disabled:opacity-40"
                                  title="Renombrar esta playlist en Spotify"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>Renombrar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isMutatingPlaylist}
                                  onClick={() =>
                                    openInlineDialog({
                                      kind: 'delete',
                                      id: centeredCard.id,
                                      currentName: centeredCard.title,
                                    })
                                  }
                                  className="h-7 px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] text-white/70 hover:text-rose-300 cursor-pointer disabled:opacity-40"
                                  title="Eliminar playlist de tu biblioteca de Spotify"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Eliminar</span>
                                </button>
                              </>
                            )}

                            {(centeredCard.kind === 'charts' || centeredCard.kind === 'moods') && (
                              <button
                                type="button"
                                onClick={() => openInlineDialog({ kind: 'import_yt' })}
                                className="h-7 px-3 rounded-full ios-glass-tile ios-press flex items-center gap-1.5 text-[11px] text-white/75 hover:text-white cursor-pointer"
                                title="Importar playlist de YouTube Music por enlace"
                              >
                                <Link2 className="w-3 h-3" />
                                <span>Importar playlist YT</span>
                              </button>
                            )}

                            {centeredCard.hasMixTransitions && (
                              <button
                                type="button"
                                onClick={() => setMixMonographEnabled(!mixMonographEnabled)}
                                className={`h-7 px-3 rounded-full text-[10.5px] font-mono tabular-nums font-semibold cursor-pointer transition-all ${
                                  mixMonographEnabled
                                    ? 'ios-pill-active'
                                    : 'ios-glass-tile text-white/75 hover:text-white'
                                }`}
                              >
                                {mixMonographEnabled ? 'MONO ON' : 'MONO OFF'}
                              </button>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Mini-diálogo Liquid Glass inline (reemplaza prompt/confirm nativos) */}
                    {inlineDialog && (
                      <form
                        onSubmit={(e) => void handleConfirmInlineDialog(e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setInlineDialog(null);
                          }
                        }}
                        className="mt-3 w-full max-w-[380px] ios-glass-chrome rounded-[22px] p-4 space-y-3 border border-white/[0.14]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-aesthetic text-sm text-white">
                            {inlineDialog.kind === 'create'
                              ? 'Nueva playlist en Spotify'
                              : inlineDialog.kind === 'rename'
                                ? 'Renombrar playlist'
                                : inlineDialog.kind === 'delete'
                                  ? 'Eliminar playlist'
                                  : 'Importar playlist de YouTube'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setInlineDialog(null)}
                            className="w-7 h-7 rounded-full ios-glass-tile flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                            aria-label="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {inlineDialog.kind === 'delete' ? (
                          <p className="font-editorial-serif italic text-[13.5px] text-white/70 leading-snug">
                            ¿Quitar «{inlineDialog.currentName}» de tu biblioteca de Spotify?
                          </p>
                        ) : (
                          <input
                            type="text"
                            autoFocus
                            value={dialogInput}
                            onChange={(e) => setDialogInput(e.target.value)}
                            placeholder={
                              inlineDialog.kind === 'import_yt'
                                ? 'https://music.youtube.com/playlist?list=...'
                                : 'Nombre de la playlist...'
                            }
                            className="w-full h-9 px-3.5 rounded-[16px] bg-white/[0.06] border border-white/[0.12] text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                          />
                        )}

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setInlineDialog(null)}
                            className="h-8 px-3.5 rounded-full ios-glass-tile text-xs font-medium text-white/75 hover:text-white cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="submit"
                            disabled={isMutatingPlaylist}
                            className="h-8 px-4 rounded-full ios-pill-active text-xs font-bold cursor-pointer disabled:opacity-45"
                          >
                            {inlineDialog.kind === 'delete' ? 'Eliminar' : 'Confirmar'}
                          </button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </div>

              {/* ── COLUMNA DERECHA: Lista de canciones del elemento centrado ── */}
              <div
                className="rounded-[28px] h-[300px] lg:h-[min(74vh,580px)] flex flex-col overflow-hidden border border-white/[0.11] bg-[#0a0f1d]/82 shadow-[0_24px_60px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)]"
                style={{ contain: 'layout style paint' }}
              >
                <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <Music className="w-3.5 h-3.5 text-white/70 shrink-0" />
                      <span className="font-aesthetic text-sm text-white truncate">
                        {centeredCard ? centeredCard.title : 'Canciones'}
                      </span>
                      {centeredCard && (
                        <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full ios-glass-tile text-[9px] font-mono tabular-nums tracking-[0.12em] text-white/65 shrink-0">
                          {centeredCard.editorialTag ||
                            (centeredCard.kind === 'albums'
                              ? 'ÁLBUM'
                              : centeredCard.kind === 'playlists'
                                ? 'PLAYLIST'
                                : centeredCard.kind === 'artists'
                                  ? 'ARTISTA'
                                  : centeredCard.kind === 'charts'
                                    ? 'ESTRENO'
                                    : 'MOOD')}
                        </span>
                      )}
                    </div>
                    {centeredCard?.subtitle && (
                      <p className="font-editorial-serif italic text-[12px] text-white/55 truncate mt-0.5">
                        {centeredCard.subtitle}
                        {centeredCard.releaseDate ? ` · ${centeredCard.releaseDate.slice(0, 4)}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {displayedTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const st = usePlayerStore.getState();
                          for (const tr of displayedTracks.slice(0, 25)) {
                            st.addToQueue(tr);
                          }
                        }}
                        className="h-7 px-2.5 rounded-full ios-glass-tile ios-press text-[10.5px] font-semibold text-white/80 hover:text-white cursor-pointer"
                        title="Añadir pistas a la cola"
                      >
                        + Cola
                      </button>
                    )}
                    <span className="text-[11px] font-mono tabular-nums text-white/55">
                      {isLoadingTracks ? 'Cargando...' : `${displayedTracks.length} pistas`}
                    </span>
                  </div>
                </div>

                {displayedTracks.length > 5 && (
                  <div className="px-4 py-2 border-b border-white/[0.06] shrink-0">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={trackFilter}
                        onChange={(e) => setTrackFilter(e.target.value)}
                        placeholder="Filtrar canciones en esta lista..."
                        className="w-full h-8 pl-8 pr-7 rounded-full bg-white/[0.05] border border-white/[0.08] text-[11.5px] text-white placeholder-white/40 focus:outline-none focus:border-white/25"
                      />
                      {trackFilter && (
                        <button
                          type="button"
                          onClick={() => setTrackFilter('')}
                          aria-label="Limpiar filtro"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/45 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div
                  onScroll={() => notifyGlassScrollActivity(140)}
                  className="flex-1 overflow-y-auto liquid-glass-scrollbar px-3.5 py-2.5 divide-y divide-white/[0.06]"
                >
                  {isLoadingTracks ? (
                    <div className="space-y-2 py-1" aria-label="Cargando pistas">
                      {[0, 1, 2, 3, 4, 5].map((n) => (
                        <div
                          key={`sk_${n}`}
                          className="flex items-center gap-3 p-2.5 rounded-[18px] bg-white/[0.035] border border-white/[0.06] animate-pulse"
                          style={{ animationDelay: `${n * 65}ms` }}
                        >
                          <div className="w-11 h-11 rounded-xl bg-white/[0.08] shrink-0" />
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="h-3 w-3/5 rounded-full bg-white/[0.11]" />
                            <div className="h-2.5 w-2/5 rounded-full bg-white/[0.06]" />
                          </div>
                          <div className="h-2.5 w-8 rounded-full bg-white/[0.07] shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : displayedTracks.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 gap-2 text-xs text-white/55">
                      <Disc3 className="w-7 h-7 text-white/25" />
                      <span>No hay canciones disponibles para mostrar aquí.</span>
                    </div>
                  ) : (
                    <VirtualTrackList
                      items={
                        trackFilter.trim()
                          ? displayedTracks.filter((tr) => {
                              const qf = trackFilter.trim().toLowerCase();
                              return (
                                tr.title.toLowerCase().includes(qf) ||
                                (tr.artist || '').toLowerCase().includes(qf)
                              );
                            })
                          : displayedTracks
                      }
                      itemHeight={66}
                      gapPx={6}
                      getKey={(track, idx) => `cf_hub_${track.id}_${idx}`}
                      renderItem={(track, idx) => {
                        const isActive = currentTrack?.id === track.id;
                        return (
                          <div className="cv-track-row py-0.5">
                            <SwipeableTrackRow
                              onQueue={() => usePlayerStore.getState().playNext(track)}
                            >
                              <TrackItem
                                track={track}
                                isActive={isActive}
                                isPlaying={isPlaying && isActive}
                                isFavorite={isFav(track.id)}
                                onPlay={() => {
                                  const orderedUris = displayedTracks
                                    .slice(idx)
                                    .map((t) => t.spotifyUri || t.id)
                                    .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
                                  void playTrackWithFreeFallback(
                                    track,
                                    idx,
                                    displayedTracks,
                                    centeredCard && centeredCard.kind !== 'artists' ? centeredCard.uri : null,
                                    orderedUris
                                  );
                                }}
                                onToggleFavorite={toggleFavorite}
                                onPlayNext={(t) => usePlayerStore.getState().playNext(t)}
                              />
                            </SwipeableTrackRow>
                          </div>
                        );
                      }}
                    />
                  )}
                </div>

                {/* Navegación rápida / Playlists similares al pie del panel (misma plataforma) */}
                {cards.length > 1 && (() => {
                  const seedTokens = new Set(
                    `${centeredCard?.title || ''} ${centeredCard?.subtitle || ''} ${displayedTracks[0]?.artist || ''}`
                      .toLowerCase()
                      .split(/[^a-z0-9áéíóúñ]+/)
                      .filter((w) => w.length >= 3)
                  );
                  const rankedSimilar = cards
                    .map((card, idx) => {
                      if (idx === safeIdx) return { card, idx, score: -1 };
                      const hay = `${card.title} ${card.subtitle}`.toLowerCase();
                      let score = 0;
                      seedTokens.forEach((tok) => {
                        if (hay.includes(tok)) score += 2;
                      });
                      return { card, idx, score };
                    })
                    .filter((item) => item.idx !== safeIdx)
                    .sort((a, b) => b.score - a.score)
                    .slice(0, 6);

                  return (
                    <div className="px-4 py-2.5 border-t border-white/[0.08] flex items-center gap-1.5 overflow-x-auto scrollbar-none shrink-0">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-white/45 shrink-0 mr-1">
                        Similares
                      </span>
                      {rankedSimilar.map(({ card, idx }) => (
                        <button
                          key={`chip_${card.id}`}
                          type="button"
                          onClick={() => goTo(idx)}
                          className="h-7 pl-1.5 pr-3 rounded-full text-[11px] shrink-0 transition-colors cursor-pointer ios-glass-tile text-white/75 hover:text-white inline-flex items-center gap-1.5"
                        >
                          {card.coverUrl ? (
                            <img
                              src={card.coverUrl}
                              alt=""
                              aria-hidden="true"
                              className="w-4 h-4 rounded-full object-cover shrink-0 border border-white/15"
                              loading="lazy"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="w-4 h-4 rounded-full shrink-0 border border-white/15"
                              style={{ background: card.editorialTint || 'rgba(255,255,255,0.14)' }}
                            />
                          )}
                          <span className="max-w-[132px] truncate">{card.title}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          {wrappedOpen && (
            <Suspense fallback={null}>
              <SpotifyWrappedModal open={wrappedOpen} onClose={() => setWrappedOpen(false)} />
            </Suspense>
          )}
        </motion.div>
  );
};

export default SpotifyHubModal;
