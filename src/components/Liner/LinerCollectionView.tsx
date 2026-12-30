import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Clock,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Pin,
  Play,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { VirtualTrackList } from '../Common/VirtualTrackList';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer, type SpotifyPlaylistSummary } from '../../hooks/useSpotifyPlayer';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { pinnedPlaylistService } from '../../services/pinnedAndSearchHistoryService';
import { fetchSimilarTracksForSeed } from '../../services/linerRadioService';
import { hasFramelessWindowControls } from '../../services/desktopBridge';
import {
  youtubeAuthService,
  type YouTubePlaylistSummary,
} from '../../services/youtubeAuthService';
import { importAppleMusicUrl } from '../../services/appleMusicService';
import { LinerSongRow } from './LinerSongRow';
import { LinerEntityDetailView, type LinerEntityDetail } from './LinerEntityDetailView';
import { LinerCoverBackdrop } from './LinerCoverBackdrop';
import type { Track } from '../../types/audio';

type CollectionTab = 'favorites' | 'playlists' | 'recent';

export interface LinerOpenCollectionDetail {
  tab?: CollectionTab;
  localPlaylistId?: string;
  ytPlaylist?: YouTubePlaylistSummary;
}

let pendingCollectionOpenDetail: LinerOpenCollectionDetail | null = null;

export function openLinerCollection(detail?: LinerOpenCollectionDetail): void {
  pendingCollectionOpenDetail = detail || null;
  useAestheticStore.getState().setSpotifyHubOpen(false);
  useAestheticStore.getState().setCollectionOpen(true);
  if (typeof window !== 'undefined' && detail) {
    window.dispatchEvent(new CustomEvent('aura:liner-open-collection', { detail }));
  }
}

interface UnifiedPlaylistCard {
  key: string;
  pinId: string;
  source: 'youtube' | 'spotify' | 'local';
  title: string;
  subtitle: string;
  coverUrl?: string;
  trackCount: number;
  ytPlaylist?: YouTubePlaylistSummary;
  spotifyPlaylist?: SpotifyPlaylistSummary;
  spotifyAlbum?: { id: string; name: string; artist: string; coverUrl?: string };
  localTracks?: Track[];
}

/**
 * LinerCollectionView — Port 1:1 de `LibraryPage.tsx` + `LibraryGrid.tsx` + `EntityHero.tsx`
 * de `tryliner/desktop`. Unifica playlists de YouTube Music, Spotify y Locales + creación e importación por URL.
 */
export const LinerCollectionView: React.FC<{ surface?: 'liner' | 'liquid' }> = React.memo(({ surface = 'liner' }) => {
  const isLiquidSurface = surface === 'liquid';
  const isCollectionOpen = useAestheticStore((s) => s.isCollectionOpen);
  const setCollectionOpen = useAestheticStore((s) => s.setCollectionOpen);

  useEffect(() => {
    if (!isLiquidSurface || !isCollectionOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCollectionOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLiquidSurface, isCollectionOpen, setCollectionOpen]);
  const [tab, setTab] = useState<CollectionTab>('favorites');
  const [selectedEntity, setSelectedEntity] = useState<LinerEntityDetail | null>(null);
  const [activeSpotifyPlaylistKey, setActiveSpotifyPlaylistKey] = useState<string | null>(null);

  // Playlists de YouTube Music (hidratadas desde caché local y re-sincronizadas en segundo plano)
  const ytPlaylists = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribePlaylists(cb),
    () => youtubeAuthService.getCachedPlaylists(),
    () => youtubeAuthService.getCachedPlaylists()
  );
  const [loadingYtPlaylists, setLoadingYtPlaylists] = useState(false);
  const [ytLikedTracks, setYtLikedTracks] = useState<Track[]>([]);
  const [loadingYtLiked, setLoadingYtLiked] = useState(false);

  // Formularios inline: + Nueva playlist, Importar URL de YouTube e Importar Apple Music
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [showImportForm, setShowImportForm] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [showAppleImportForm, setShowAppleImportForm] = useState(false);
  const [appleImportUrl, setAppleImportUrl] = useState('');
  const [importingApple, setImportingApple] = useState(false);
  const [appleImportError, setAppleImportError] = useState<string | null>(null);

  const entityAbortRef = useRef<AbortController | null>(null);

  const pinnedIds = useSyncExternalStore(
    (cb) => pinnedPlaylistService.subscribe(cb),
    () => pinnedPlaylistService.getPinnedIds(),
    () => pinnedPlaylistService.getPinnedIds()
  );

  const ytStatus = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribe(cb),
    () => youtubeAuthService.getCachedStatus(),
    () => youtubeAuthService.getCachedStatus()
  );

  const {
    favorites,
    playlists,
    currentTrack,
    isPlaying,
    isSpotifyConnected,
    activeMusicPlatform,
    toggleFavorite,
    setQueue,
    addToQueue,
    setCurrentTrack,
    createPlaylist,
    addToPlaylist,
  } = usePlayerStore(
    useShallow((s) => ({
      favorites: s.favorites,
      playlists: s.playlists,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      toggleFavorite: s.toggleFavorite,
      setQueue: s.setQueue,
      addToQueue: s.addToQueue,
      setCurrentTrack: s.setCurrentTrack,
      createPlaylist: s.createPlaylist,
      addToPlaylist: s.addToPlaylist,
    }))
  );
  const isSpotifyMode = activeMusicPlatform === 'spotify';

  const { playTrack, loadYouTubeTrack } = useAudioPlayerActions();
  const {
    playUri,
    spotifyPlaylists,
    spotifyAlbums,
    spotifyPlaylistTracks,
    spotifyAlbumTracks,
    spotifyRecentTracks,
    spotifyLikedTracks,
    isLoadingSpotifyPlaylists,
    isLoadingSpotifyPlaylistTracks,
    isLoadingSpotifyAlbumTracks,
    isLoadingSpotifyLikedTracks,
    selectSpotifyPlaylist,
    selectSpotifyAlbum,
    refreshSpotifyPlaylists,
    refreshSpotifyAlbums,
    refreshSpotifyRecent,
    refreshSpotifyLikedTracks,
  } = useSpotifyPlayer({ subscribeCatalog: true });
  const [activeSpotifyAlbumKey, setActiveSpotifyAlbumKey] = useState<string | null>(null);

  const loadYouTubePlaylists = useCallback(async () => {
    setLoadingYtPlaylists(true);
    try {
      await youtubeAuthService.hydrateCachedPlaylists();
      await youtubeAuthService.getPlaylists(true);
    } finally {
      setLoadingYtPlaylists(false);
    }
  }, []);

  const openYouTubePlaylist = useCallback((pl: YouTubePlaylistSummary) => {
    entityAbortRef.current?.abort();
    const ac = new AbortController();
    entityAbortRef.current = ac;
    setActiveSpotifyPlaylistKey(null);
    setSelectedEntity({
      kind: 'playlist',
      title: pl.title,
      subtitle: pl.description || pl.owner || 'Playlist de YouTube Music',
      coverUrl: pl.coverUrl || undefined,
      tracks: [],
      loading: true,
    });
    void youtubeAuthService.getPlaylistTracks(pl.id, ac.signal).then((tracks) => {
      if (ac.signal.aborted) return;
      setSelectedEntity((prev) =>
        prev
          ? {
              ...prev,
              coverUrl: prev.coverUrl || tracks[0]?.coverUrl,
              tracks,
              loading: false,
            }
          : null
      );
    });
  }, []);

  const openSpotifyPlaylist = useCallback(
    (pl: SpotifyPlaylistSummary) => {
      entityAbortRef.current?.abort();
      setActiveSpotifyAlbumKey(null);
      setActiveSpotifyPlaylistKey(pl.id);
      setSelectedEntity({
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

  const openSpotifyAlbum = useCallback(
    (alb: { id: string; name: string; artist: string; coverUrl?: string }) => {
      entityAbortRef.current?.abort();
      setActiveSpotifyPlaylistKey(null);
      setActiveSpotifyAlbumKey(alb.id);
      setSelectedEntity({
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

  // Sincronizar pistas de Spotify cuando termina selectSpotifyPlaylist
  useEffect(() => {
    if (!activeSpotifyPlaylistKey) return;
    setSelectedEntity((prev) =>
      prev
        ? {
            ...prev,
            tracks: spotifyPlaylistTracks,
            loading: isLoadingSpotifyPlaylistTracks,
          }
        : null
    );
  }, [activeSpotifyPlaylistKey, spotifyPlaylistTracks, isLoadingSpotifyPlaylistTracks]);

  // Sincronizar pistas de álbum de Spotify cuando termina selectSpotifyAlbum
  useEffect(() => {
    if (!activeSpotifyAlbumKey) return;
    setSelectedEntity((prev) =>
      prev
        ? {
            ...prev,
            tracks: spotifyAlbumTracks,
            loading: isLoadingSpotifyAlbumTracks,
          }
        : null
    );
  }, [activeSpotifyAlbumKey, spotifyAlbumTracks, isLoadingSpotifyAlbumTracks]);

  // Cerrar detalle abierto si el usuario cambia de plataforma (YouTube ↔ Spotify)
  useEffect(() => {
    entityAbortRef.current?.abort();
    setActiveSpotifyPlaylistKey(null);
    setActiveSpotifyAlbumKey(null);
    setSelectedEntity(null);
  }, [activeMusicPlatform]);

  const loadYouTubeLikedTracks = useCallback(async () => {
    setLoadingYtLiked(true);
    try {
      const tracks = await youtubeAuthService.getPlaylistTracks('LM');
      if (Array.isArray(tracks)) setYtLikedTracks(tracks);
    } finally {
      setLoadingYtLiked(false);
    }
  }, []);

  // Cargar playlists remotas solo de la plataforma activa
  useEffect(() => {
    if (!isCollectionOpen) return;
    let active = true;
    if (!isSpotifyMode) {
      void youtubeAuthService.getStatus(false).then((st) => {
        if (active && st.connected) {
          void loadYouTubePlaylists();
          void loadYouTubeLikedTracks();
        }
      });
    } else if (isSpotifyConnected) {
      void refreshSpotifyPlaylists();
      void refreshSpotifyAlbums();
      void refreshSpotifyRecent();
      void refreshSpotifyLikedTracks(false);
    }
    const onOAuth = () => {
      if (!isSpotifyMode) {
        void youtubeAuthService.getStatus(true).then((st) => {
          if (active && st.connected) {
            void loadYouTubePlaylists();
            void loadYouTubeLikedTracks();
          }
        });
      }
    };
    window.addEventListener('aura:oauth-completed', onOAuth);
    return () => {
      active = false;
      window.removeEventListener('aura:oauth-completed', onOAuth);
    };
  }, [isCollectionOpen, isSpotifyMode, ytStatus.connected, isSpotifyConnected, loadYouTubePlaylists, loadYouTubeLikedTracks, refreshSpotifyPlaylists, refreshSpotifyAlbums, refreshSpotifyRecent, refreshSpotifyLikedTracks, spotifyPlaylists.length]);

  // Escuchar eventos directos desde LinerSidebarRail (cambiar pestaña o abrir playlist)
  useEffect(() => {
    const applyDetail = (detail?: LinerOpenCollectionDetail) => {
      if (!detail) return;
      if (detail.tab) {
        setTab(detail.tab);
        if (!detail.ytPlaylist && !detail.localPlaylistId) {
          setSelectedEntity(null);
        }
      }
      if (detail.ytPlaylist) {
        setTab('playlists');
        openYouTubePlaylist(detail.ytPlaylist);
      } else if (detail.localPlaylistId) {
        const found = usePlayerStore
          .getState()
          .playlists.find((p) => p.id === detail.localPlaylistId);
        if (found) {
          setTab('playlists');
          setActiveSpotifyPlaylistKey(null);
          setSelectedEntity({
            kind: 'playlist',
            title: found.name,
            subtitle: 'Playlist de tu biblioteca',
            coverUrl: found.tracks.find((t) => t.coverUrl)?.coverUrl,
            tracks: found.tracks,
            loading: false,
          });
        }
      }
    };
    // Si la vista se montó de forma condicional tras pulsar un acceso directo, consumir detalle pendiente
    if (pendingCollectionOpenDetail) {
      const pending = pendingCollectionOpenDetail;
      pendingCollectionOpenDetail = null;
      applyDetail(pending);
    }
    const onOpen = (ev: Event) => {
      pendingCollectionOpenDetail = null;
      applyDetail((ev as CustomEvent<LinerOpenCollectionDetail>).detail);
    };
    window.addEventListener('aura:liner-open-collection', onOpen);
    return () => window.removeEventListener('aura:liner-open-collection', onOpen);
  }, [openYouTubePlaylist]);

  const mergedFavorites = useMemo<Track[]>(() => {
    const localLiked = favorites.filter((t) =>
      isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
    );
    const remoteLiked = isSpotifyMode ? spotifyLikedTracks : ytLikedTracks;
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const tr of [...localLiked, ...remoteLiked]) {
      const key = tr.spotifyUri || tr.youtubeId || tr.id;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(tr);
    }
    return out;
  }, [favorites, isSpotifyMode, spotifyLikedTracks, ytLikedTracks]);

  const isLoadingMergedFavorites = isSpotifyMode
    ? isLoadingSpotifyLikedTracks
    : loadingYtLiked;

  const recentEntries = useMemo(() => {
    if (!isCollectionOpen) return [];
    if (isSpotifyMode) {
      if (!isSpotifyConnected) return [];
      return spotifyRecentTracks.slice(0, 50).map((track) => ({ track, playedAt: Date.now() }));
    }
    return playbackHistoryService
      .getAll()
      .filter((e) => e.track.sourceType !== 'spotify')
      .slice(0, 40);
  }, [isCollectionOpen, isSpotifyMode, isSpotifyConnected, spotifyRecentTracks]);

  const unifiedPlaylists = useMemo<UnifiedPlaylistCard[]>(() => {
    const cards: UnifiedPlaylistCard[] = [];

    if (isSpotifyMode) {
      if (isSpotifyConnected) {
        for (const pl of spotifyPlaylists) {
          cards.push({
            key: `sp:${pl.id}`,
            pinId: `sp:${pl.id}`,
            source: 'spotify',
            title: pl.name,
            subtitle: `${pl.total} pistas · Spotify`,
            coverUrl: pl.coverUrl || undefined,
            trackCount: pl.total,
            spotifyPlaylist: pl,
          });
        }
        for (const alb of spotifyAlbums) {
          cards.push({
            key: `sp-alb:${alb.id}`,
            pinId: `sp-alb:${alb.id}`,
            source: 'spotify',
            title: alb.name,
            subtitle: `${alb.artist} · Álbum Spotify`,
            coverUrl: alb.coverUrl || undefined,
            trackCount: alb.total || 0,
            spotifyAlbum: alb,
          });
        }
      }
    } else {
      for (const pl of ytPlaylists) {
        cards.push({
          key: `yt:${pl.id}`,
          pinId: `yt:${pl.id}`,
          source: 'youtube',
          title: pl.title,
          subtitle: pl.total > 0 ? `${pl.total} pistas · YouTube Music` : pl.description || 'YouTube Music',
          coverUrl: pl.coverUrl || undefined,
          trackCount: pl.total,
          ytPlaylist: pl,
        });
      }

      for (const pl of playlists) {
        const cover = pl.tracks.find((t) => t.coverUrl)?.coverUrl;
        cards.push({
          key: `local:${pl.id}`,
          pinId: pl.id,
          source: 'local',
          title: pl.name,
          subtitle: `${pl.tracks.length} ${pl.tracks.length === 1 ? 'pista' : 'pistas'} · Local`,
          coverUrl: cover,
          trackCount: pl.tracks.length,
          localTracks: pl.tracks,
        });
      }
    }

    return cards.sort((a, b) => {
      const aPin = pinnedIds.indexOf(a.pinId);
      const bPin = pinnedIds.indexOf(b.pinId);
      if (aPin !== -1 && bPin !== -1) return aPin - bPin;
      if (aPin !== -1) return -1;
      if (bPin !== -1) return 1;
      return 0;
    });
  }, [isSpotifyMode, ytPlaylists, spotifyPlaylists, spotifyAlbums, isSpotifyConnected, playlists, pinnedIds]);

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    createPlaylist(name);
    setNewPlaylistName('');
    setShowCreateForm(false);
  };

  const handleImportYouTubePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = importUrl.trim();
    if (!raw || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const imported = await youtubeAuthService.importPublicPlaylist(raw);
      if (!imported || imported.tracks.length === 0) {
        setImportError('No se encontraron canciones. Verifica que la playlist de YouTube sea pública.');
        return;
      }
      // Guardar también en tu biblioteca local para tenerla siempre a mano
      createPlaylist(imported.playlist.title);
      const latestPlaylists = usePlayerStore.getState().playlists;
      const created = latestPlaylists[latestPlaylists.length - 1];
      if (created) {
        for (const tr of imported.tracks) {
          addToPlaylist(created.id, tr);
        }
      }
      setImportUrl('');
      setShowImportForm(false);
      setActiveSpotifyPlaylistKey(null);
      setSelectedEntity({
        kind: 'playlist',
        title: imported.playlist.title,
        subtitle: `${imported.playlist.owner || 'YouTube'} · Importada a tu biblioteca`,
        coverUrl: imported.playlist.coverUrl || imported.tracks[0]?.coverUrl,
        tracks: imported.tracks,
        loading: false,
      });
    } finally {
      setImporting(false);
    }
  };

  const handleImportAppleMusicPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = appleImportUrl.trim();
    if (!raw || importingApple) return;
    setImportingApple(true);
    setAppleImportError(null);
    try {
      const { data: imported, error } = await importAppleMusicUrl(raw);
      if (!imported || imported.tracks.length === 0) {
        setAppleImportError(
          error || 'No se encontraron canciones. Verifica que la playlist de Apple Music sea pública.'
        );
        return;
      }
      createPlaylist(imported.playlist.title);
      const latestPlaylists = usePlayerStore.getState().playlists;
      const created = latestPlaylists[latestPlaylists.length - 1];
      if (created) {
        for (const tr of imported.tracks) {
          addToPlaylist(created.id, tr);
        }
      }
      setAppleImportUrl('');
      setShowAppleImportForm(false);
      setActiveSpotifyPlaylistKey(null);
      setActiveSpotifyAlbumKey(null);
      setSelectedEntity({
        kind: imported.playlist.kind === 'album' ? 'album' : 'playlist',
        title: imported.playlist.title,
        subtitle: `${imported.playlist.owner || 'Apple Music'} · Importada de Apple Music`,
        coverUrl: imported.playlist.coverUrl || imported.tracks[0]?.coverUrl,
        tracks: imported.tracks,
        loading: false,
      });
    } finally {
      setImportingApple(false);
    }
  };

  if (!isCollectionOpen) return null;

  const handlePlayTrack = (t: Track, list?: Track[]) => {
    const startIdx = list && list.length > 0
      ? Math.max(0, list.findIndex((item) => item.id === t.id || (t.spotifyUri && item.spotifyUri === t.spotifyUri)))
      : 0;
    if (t.spotifyUri && isSpotifyConnected) {
      const spUris = list
        ?.map((item) => item.spotifyUri)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      if (list && list.length > 0) setQueue(list, startIdx);
      void playUri(t.spotifyUri, undefined, spUris, { track: t, queueTracks: list });
      return;
    }
    if (list && list.length > 0) {
      setQueue(list, startIdx);
    }
    void playTrack(t);
  };

  const renderSongRow = (t: Track, key: string, sourceList?: Track[]) => {
    const isActive = Boolean(
      currentTrack &&
        (currentTrack.id === t.id ||
          (t.spotifyUri && currentTrack.spotifyUri === t.spotifyUri) ||
          (t.youtubeId && currentTrack.youtubeId === t.youtubeId))
    );
    const isFav = favorites.some((f) => f.id === t.id);
    return (
      <LinerSongRow
        key={key}
        track={t}
        isActive={isActive}
        isPlaying={isPlaying}
        isFavorite={isFav}
        onPlay={() => handlePlayTrack(t, sourceList)}
        onToggleFavorite={() => toggleFavorite(t)}
        onAddToQueue={() => addToQueue(t)}
        onStartMix={() => {
          void fetchSimilarTracksForSeed({
            youtubeId: t.youtubeId,
            title: t.title,
            artist: t.artist,
          }).then((sim) => {
            if (sim.length > 0) setQueue([t, ...sim]);
          });
        }}
      />
    );
  };

  return (
    <section
      role={isLiquidSurface ? 'dialog' : undefined}
      aria-label={isLiquidSurface ? 'Colección Liquid Glass' : 'Biblioteca Liner'}
      className={
        isLiquidSurface
          ? 'liner-page-enter liner-main-view ios-glass-sheet aura-liquid-surface fixed top-[68px] left-[12px] right-[12px] bottom-[96px] z-[64] rounded-[26px] overflow-y-auto liquid-glass-scrollbar text-white select-none pointer-events-auto'
          : 'liner-page-enter liner-main-view liner-chrome-surface fixed top-[6px] left-[68px] right-[6px] bottom-[78px] z-[58] rounded-[14px] bg-[#0a0a0a] overflow-y-auto text-white select-none pointer-events-auto'
      }
    >
      {!isLiquidSurface && <LinerCoverBackdrop variant="surface" />}
      <div
        className={`relative z-10 max-w-[1180px] mx-auto px-6 ${
          !isLiquidSurface && hasFramelessWindowControls() ? 'pt-[48px] pb-6' : 'py-6'
        } space-y-6`}
      >
        {selectedEntity ? (
          <LinerEntityDetailView
            entity={selectedEntity}
            onBack={() => {
              entityAbortRef.current?.abort();
              setActiveSpotifyPlaylistKey(null);
              setSelectedEntity(null);
            }}
          />
        ) : (
        <>
        {/* Cabecera superior + SegmentedControl */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <h1 className="m-0 text-[20px] font-[700] tracking-tight text-white">Biblioteca</h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-[600] tracking-tight ${
                isSpotifyMode
                  ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/30'
                  : 'bg-[#ff0033]/20 text-[#ff4d6d] border border-[#ff0033]/30'
              }`}
            >
              {isSpotifyMode ? 'Spotify' : 'YouTube Music'}
            </span>
            <div className="inline-flex h-[34px] rounded-[12px] bg-white/[0.07] p-[3px]">
              {(
                [
                  ['favorites', 'Favoritos'],
                  ['playlists', 'Playlists'],
                  ['recent', 'Recientes'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`h-full px-3 rounded-[8px] text-[13px] font-[500] cursor-pointer transition-colors ${
                    tab === id ? 'bg-white/[0.12] text-white' : 'text-white/55 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCollectionOpen(false)}
            aria-label="Cerrar biblioteca"
            className="w-8 h-8 rounded-[8px] bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* TAB 1: Favoritos (EntityHero + ListPanel) */}
        {tab === 'favorites' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
              <div
                className="w-[144px] h-[144px] rounded-[12px] flex items-center justify-center shrink-0"
                style={{
                  background:
                    'linear-gradient(135deg, color-mix(in srgb, var(--liner-accent-brand, #dcf4ca) 22%, #141414), #121212)',
                }}
              >
                <Heart className="w-12 h-12 text-[var(--liner-accent-brand,#dcf4ca)] fill-current" />
              </div>
              <div className="flex-1 min-w-0 text-center sm:text-left">
                <div className="text-[12px] text-white/45 uppercase tracking-wider font-medium">
                  Colección
                </div>
                <h2 className="m-0 mt-1 text-[28px] font-[700] tracking-tight text-white">
                  Tus Favoritos
                </h2>
                <p className="m-0 mt-1 text-[13px] text-white/50">
                  {isLoadingMergedFavorites && mergedFavorites.length === 0
                    ? 'Cargando tus Me gusta…'
                    : `${mergedFavorites.length} ${mergedFavorites.length === 1 ? 'canción guardada' : 'canciones guardadas'}`}
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  {mergedFavorites.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setQueue(mergedFavorites);
                        setCurrentTrack(mergedFavorites[0]);
                        handlePlayTrack(mergedFavorites[0], mergedFavorites);
                      }}
                      className="h-[36px] px-4 rounded-[8px] bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] text-[13px] font-[600] inline-flex items-center gap-2 cursor-pointer hover:opacity-90"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Reproducir todo</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isSpotifyMode && isSpotifyConnected) void refreshSpotifyLikedTracks(true);
                      else if (!isSpotifyMode && ytStatus.connected) void loadYouTubeLikedTracks();
                    }}
                    disabled={isLoadingMergedFavorites}
                    className="h-[36px] px-3 rounded-[8px] bg-white/[0.08] hover:bg-white/[0.14] text-white/80 hover:text-white text-[12.5px] font-[500] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMergedFavorites ? 'animate-spin' : ''}`} />
                    <span>Actualizar</span>
                  </button>
                </div>
              </div>
            </div>

            {mergedFavorites.length === 0 ? (
              <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                {isLoadingMergedFavorites
                  ? 'Sincronizando todas tus canciones con Me gusta…'
                  : 'Aún no tienes canciones en favoritos. Pulsa el corazón en cualquier pista.'}
              </div>
            ) : (
              <VirtualTrackList
                items={mergedFavorites}
                itemHeight={58}
                className="rounded-[14px] bg-white/[0.04] p-[4px] space-y-0.5"
                renderItem={(t, i) => renderSongRow(t, `fav-${t.id}-${i}`, mergedFavorites)}
              />
            )}
          </div>
        )}

        {/* TAB 2: Playlists unificadas (YouTube Music + Spotify + Locales + Crear + Importar URL) */}
        {tab === 'playlists' && (
          <div className="space-y-4">
            {/* Barra de acciones */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateForm((v) => !v);
                    setShowImportForm(false);
                  }}
                  className="h-[34px] px-3.5 rounded-[9px] bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] text-[13px] font-[600] inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nueva playlist</span>
                </button>
                {!isSpotifyMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportForm((v) => !v);
                        setShowAppleImportForm(false);
                        setShowCreateForm(false);
                        setImportError(null);
                      }}
                      className="h-[34px] px-3.5 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.13] text-white text-[13px] font-[500] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Importar de YouTube</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAppleImportForm((v) => !v);
                        setShowImportForm(false);
                        setShowCreateForm(false);
                        setAppleImportError(null);
                      }}
                      className="h-[34px] px-3.5 rounded-[9px] bg-[#fa233b]/20 hover:bg-[#fa233b]/30 border border-[#fa233b]/35 text-[#ff6b7d] hover:text-white text-[13px] font-[500] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Importar de Apple Music</span>
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isSpotifyMode) {
                    if (isSpotifyConnected) {
                      void refreshSpotifyPlaylists();
                      void refreshSpotifyAlbums();
                    }
                  } else if (ytStatus.connected) {
                    void loadYouTubePlaylists();
                  }
                }}
                disabled={isSpotifyMode ? isLoadingSpotifyPlaylists : loadingYtPlaylists}
                title={isSpotifyMode ? 'Recargar playlists de Spotify' : 'Recargar playlists de YouTube Music'}
                className="h-[34px] px-3 rounded-[9px] bg-white/[0.06] hover:bg-white/[0.12] text-white/75 hover:text-white text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${(isSpotifyMode ? isLoadingSpotifyPlaylists : loadingYtPlaylists) ? 'animate-spin' : ''}`}
                />
                <span>Actualizar</span>
              </button>
            </div>

            {/* Formulario inline: Nueva playlist */}
            {showCreateForm && (
              <form
                onSubmit={handleCreatePlaylist}
                className="flex items-center gap-2 p-3 rounded-[12px] bg-white/[0.05] border border-white/[0.08]"
              >
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="Nombre de tu nueva playlist..."
                  autoFocus
                  className="flex-1 h-[36px] px-3 rounded-[8px] bg-[#141414] border border-white/[0.08] text-[13.5px] text-white placeholder:text-white/35 outline-none focus:border-white/25"
                />
                <button
                  type="submit"
                  className="h-[36px] px-4 rounded-[8px] bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] text-[13px] font-[600] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Crear</span>
                </button>
              </form>
            )}

            {/* Formulario inline: Importar URL pública de YouTube */}
            {showImportForm && (
              <form
                onSubmit={(e) => void handleImportYouTubePlaylist(e)}
                className="space-y-2 p-3 rounded-[12px] bg-white/[0.05] border border-white/[0.08]"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={importUrl}
                    onChange={(e) => {
                      setImportUrl(e.target.value);
                      setImportError(null);
                    }}
                    placeholder="Pega enlace o ID de playlist de YouTube / YouTube Music (ej. https://music.youtube.com/playlist?list=...)"
                    autoFocus
                    className="flex-1 h-[36px] px-3 rounded-[8px] bg-[#141414] border border-white/[0.08] text-[13.5px] text-white placeholder:text-white/35 outline-none focus:border-white/25"
                  />
                  <button
                    type="submit"
                    disabled={importing || !importUrl.trim()}
                    className="h-[36px] px-4 rounded-[8px] bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] text-[13px] font-[600] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                    <span>{importing ? 'Cargando...' : 'Importar'}</span>
                  </button>
                </div>
                {importError && <div className="text-[12px] text-red-400">{importError}</div>}
              </form>
            )}

            {/* Formulario inline: Importar playlist o álbum público de Apple Music */}
            {showAppleImportForm && (
              <form
                onSubmit={(e) => void handleImportAppleMusicPlaylist(e)}
                className="space-y-2 p-3 rounded-[12px] bg-[#fa233b]/[0.07] border border-[#fa233b]/25"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={appleImportUrl}
                    onChange={(e) => {
                      setAppleImportUrl(e.target.value);
                      setAppleImportError(null);
                    }}
                    placeholder="Pega enlace público de Apple Music (ej. https://music.apple.com/es/playlist/... o /album/...)"
                    autoFocus
                    className="flex-1 h-[36px] px-3 rounded-[8px] bg-[#141414] border border-white/[0.08] text-[13.5px] text-white placeholder:text-white/35 outline-none focus:border-[#fa233b]/50"
                  />
                  <button
                    type="submit"
                    disabled={importingApple || !appleImportUrl.trim()}
                    className="h-[36px] px-4 rounded-[8px] bg-[#fa233b] hover:bg-[#e11d34] text-white text-[13px] font-[600] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {importingApple ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                    <span>{importingApple ? 'Importando...' : 'Importar'}</span>
                  </button>
                </div>
                {appleImportError && <div className="text-[12px] text-red-400">{appleImportError}</div>}
              </form>
            )}

            {/* Estado de carga o rejilla filtrada por plataforma activa */}
            {(isSpotifyMode ? isLoadingSpotifyPlaylists : loadingYtPlaylists) && unifiedPlaylists.length === 0 ? (
              <div className="rounded-[14px] bg-white/[0.04] py-14 flex items-center justify-center gap-2 text-[13.5px] text-white/50">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Cargando tus playlists de {isSpotifyMode ? 'Spotify' : 'YouTube Music'}...</span>
              </div>
            ) : unifiedPlaylists.length === 0 ? (
              <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
                {isSpotifyMode
                  ? isSpotifyConnected
                    ? 'No tienes playlists o álbumes guardados en tu cuenta de Spotify.'
                    : 'Inicia sesión con Spotify desde la barra lateral para ver tus playlists de Spotify.'
                  : 'No tienes playlists de YouTube Music todavía. Crea una nueva, importa una URL o conecta YouTube.'}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {unifiedPlaylists.map((card) => {
                  const isPinned = pinnedIds.includes(card.pinId);
                  const badge =
                    card.source === 'youtube'
                      ? { label: 'YT Music', cls: 'bg-[#ff0033]/85 text-white' }
                      : card.source === 'spotify'
                        ? { label: 'Spotify', cls: 'bg-[#1db954]/85 text-black' }
                        : null;
                  return (
                    <div
                      key={card.key}
                      onClick={() => {
                        if (card.ytPlaylist) {
                          openYouTubePlaylist(card.ytPlaylist);
                        } else if (card.spotifyPlaylist) {
                          openSpotifyPlaylist(card.spotifyPlaylist);
                        } else if (card.spotifyAlbum) {
                          openSpotifyAlbum(card.spotifyAlbum);
                        } else if (card.localTracks) {
                          setActiveSpotifyPlaylistKey(null);
                          setActiveSpotifyAlbumKey(null);
                          setSelectedEntity({
                            kind: 'playlist',
                            title: card.title,
                            subtitle: 'Playlist de tu biblioteca',
                            coverUrl: card.coverUrl,
                            tracks: card.localTracks,
                            loading: false,
                          });
                        }
                      }}
                      className="group p-[10px] rounded-[12px] bg-transparent hover:bg-white/[0.07] transition-colors cursor-pointer flex flex-col gap-2.5"
                    >
                      <div className="relative w-full aspect-square rounded-[8px] overflow-hidden bg-[#141414] flex items-center justify-center">
                        {card.coverUrl ? (
                          <img
                            src={card.coverUrl}
                            alt={card.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ListMusic className="w-8 h-8 text-white/30" />
                        )}
                        <span className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-[var(--liner-btn-primary-bg,#dcf4ca)] text-[var(--liner-btn-primary-text,#10140d)] flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-lg">
                          <Play className="w-4 h-4 fill-current translate-x-[0.5px]" />
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            pinnedPlaylistService.togglePin(card.pinId);
                          }}
                          aria-label={isPinned ? 'Desfijar' : 'Fijar'}
                          className={`absolute left-2 top-2 w-7 h-7 rounded-[7px] bg-black/55 flex items-center justify-center cursor-pointer transition-opacity ${
                            isPinned
                              ? 'opacity-100 text-[var(--liner-accent-brand,#dcf4ca)]'
                              : 'opacity-0 group-hover:opacity-100 text-white/75 hover:text-white'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        {badge && (
                          <span
                            className={`absolute right-2 top-2 px-1.5 py-0.5 rounded-[5px] text-[10px] font-[700] tracking-tight ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] font-[500] text-white truncate">{card.title}</div>
                        <div className="text-[12px] text-white/45 mt-0.5 truncate">{card.subtitle}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Recientes (ListPanel) */}
        {tab === 'recent' &&
          (recentEntries.length === 0 ? (
            <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45 flex flex-col items-center gap-2">
              <Clock className="w-6 h-6 opacity-45" />
              <span>Sin reproducciones recientes todavía.</span>
            </div>
          ) : (
            <div className="rounded-[14px] bg-white/[0.04] p-[4px] space-y-0.5">
              {recentEntries.map((entry, idx) =>
                renderSongRow(entry.track, `rec-${entry.track.id}-${idx}`)
              )}
            </div>
          ))}
        </>
        )}
      </div>
    </section>
  );
});

LinerCollectionView.displayName = 'LinerCollectionView';
export default LinerCollectionView;
