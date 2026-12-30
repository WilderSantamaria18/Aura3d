import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  Heart,
  ListMusic,
  Loader2,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Shuffle,
  Volume2,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore, type MochyCollectionRoute } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { offlineAudioCache } from '../../services/offlineAudioCache';
import { resolveBackendBaseUrl } from '../../services/desktopBridge';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

interface OtherAlbumVersion {
  id: string;
  browseId?: string;
  title: string;
  artist?: string;
  subtitle?: string;
  thumbnail?: string;
}

interface CollectionMeta {
  title?: string;
  subtitle?: string;
  artist?: string;
  author?: string;
  year?: number | null;
  coverUrl?: string;
  description?: string;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function cleanCollectionId(rawId: string): string {
  return String(rawId || '')
    .trim()
    .replace(/^spotify:(playlist|album):/i, '')
    .replace(/^VL/i, '');
}

/**
 * MochyCollectionView — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/collection.rs`:
 *  - Lavado lineal superior de 240px (0 backdrop blurs) con color dominante real
 *  - Botón Volver píldora (`32px`, `radius 16px`), portada 1:1 (`172px` desktop / `116px` compacto)
 *  - Píldora inteligente `Reproducir` / `Pausar`, `Aleatorio` y `Descargar` offline
 *  - Skeleton de 10 filas de 48px durante la carga
 *  - Tabla unificada de filas de `48px` (`26px` #, `40px` thumb con overlay de altavoz, álbum >=720px, `52px` tiempo, `···` Detalles)
 *  - Carga incremental (`continuation`) en playlists largas y carrusel `Otras versiones` en álbumes
 */
export const MochyCollectionView: React.FC<{ route: MochyCollectionRoute }> = React.memo(({ route }) => {
  const { openCollection, openArtist, setSongDetailsTrack } = useMochyStore(
    useShallow((s) => ({
      openCollection: s.openCollection,
      openArtist: s.openArtist,
      setSongDetailsTrack: s.setSongDetailsTrack,
    }))
  );

  const {
    favorites,
    playlists,
    currentTrack,
    isPlaying,
    isSpotifyConnected,
    activeMusicPlatform,
    dominantColors,
    toggleFavorite,
    setQueue,
    setCurrentTrack,
    savePlaylist,
  } = usePlayerStore(
    useShallow((s) => ({
      favorites: s.favorites,
      playlists: s.playlists,
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      activeMusicPlatform: s.activeMusicPlatform,
      dominantColors: s.dominantColors,
      toggleFavorite: s.toggleFavorite,
      setQueue: s.setQueue,
      setCurrentTrack: s.setCurrentTrack,
      savePlaylist: s.savePlaylist,
    }))
  );

  const { loadYouTubeTrack, playTrack, togglePlayPause } = useAudioPlayerActions();
  const {
    playUri,
    playSpotifyAlbum,
    togglePlayPause: spotifyToggle,
  } = useSpotifyActions();

  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [meta, setMeta] = useState<CollectionMeta>({});
  const [continuation, setContinuation] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [otherVersions, setOtherVersions] = useState<OtherAlbumVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [downloadState, setDownloadState] = useState<{
    busy: boolean;
    done: number;
    total: number;
    finished: boolean;
  }>({ busy: false, done: 0, total: 0, finished: false });
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Cargar pistas remotas de Me gusta (Spotify /me/tracks o YouTube LM), YouTube Music o Spotify
  useEffect(() => {
    if (route.kind === 'liked') {
      const ctrl = new AbortController();
      let alive = true;
      setMeta({});
      setContinuation(null);
      setOtherVersions([]);
      setDownloadState({ busy: false, done: 0, total: 0, finished: false });

      if (isSpotifyConnected && activeMusicPlatform === 'spotify') {
        setLoading(true);
        void spotifyFetch('/liked', { signal: ctrl.signal })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!alive || !data) return;
            const raw: Array<Record<string, unknown>> = Array.isArray(data.tracks) ? data.tracks : [];
            const normalized: Track[] = raw
              .map((item, idx): Track | null => {
                const uri = String(item.spotifyUri || item.uri || item.id || '').trim();
                if (!uri) return null;
                return {
                  id: uri,
                  spotifyUri: uri.startsWith('spotify:') ? uri : `spotify:track:${uri}`,
                  title: String(item.title || item.name || `Pista ${idx + 1}`),
                  artist: String(item.artist || 'Spotify'),
                  album: String(item.album || ''),
                  duration: Number(item.duration) || Math.round((Number(item.duration_ms) || 0) / 1000),
                  coverUrl: String(item.coverUrl || ''),
                  sourceType: 'spotify',
                  addedAt: Number(item.addedAt) || Date.now(),
                };
              })
              .filter((t): t is Track => Boolean(t));
            setRemoteTracks(normalized);
          })
          .catch(() => undefined)
          .finally(() => {
            if (alive) setLoading(false);
          });
      } else {
        setLoading(true);
        void youtubeAuthService
          .getStatus(false)
          .then((st) => (st.connected ? youtubeAuthService.getPlaylistTracks('LM', ctrl.signal) : []))
          .then((list) => {
            if (!alive) return;
            const normalized: Track[] = (list || [])
              .map((item, idx): Track | null => {
                const ytId = String(item.youtubeId || item.id || '').replace(/^yt_/, '').trim();
                if (!ytId) return null;
                return {
                  id: item.id || `yt_${ytId}`,
                  youtubeId: ytId,
                  title: item.title || `Pista ${idx + 1}`,
                  artist: item.artist || 'YouTube Music',
                  album: item.album || '',
                  duration: Number(item.duration) || 0,
                  coverUrl: item.coverUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
                  sourceType: 'youtube',
                  addedAt: item.addedAt || Date.now(),
                };
              })
              .filter((t): t is Track => Boolean(t));
            setRemoteTracks(normalized);
          })
          .catch(() => undefined)
          .finally(() => {
            if (alive) setLoading(false);
          });
      }

      return () => {
        alive = false;
        ctrl.abort();
      };
    }

    if (
      route.kind !== 'spotify-playlist' &&
      route.kind !== 'spotify-album' &&
      route.kind !== 'youtube-playlist' &&
      route.kind !== 'youtube-album'
    ) {
      setRemoteTracks([]);
      setMeta({});
      setContinuation(null);
      setOtherVersions([]);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    let alive = true;
    setLoading(true);
    setRemoteTracks([]);
    setMeta({});
    setContinuation(null);
    setOtherVersions([]);
    setDownloadState({ busy: false, done: 0, total: 0, finished: false });

    const base = resolveBackendBaseUrl();

    if (route.kind === 'youtube-album') {
      const cleanId = cleanCollectionId(route.id);
      const params = new URLSearchParams();
      if (cleanId) params.set('browseId', cleanId);
      if (route.title) params.set('title', route.title);
      if (route.artist) params.set('artist', route.artist);

      void fetch(`${base}/api/mochy/album?${params.toString()}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!alive || !data) return;
          const alb = data.album || {};
          const raw: Array<Record<string, unknown>> = Array.isArray(data.tracks) ? data.tracks : [];
          const normalized: Track[] = raw
            .map((item, idx): Track | null => {
              const ytId = String(item.youtubeId || '').trim();
              if (!ytId) return null;
              return {
                id: `yt_${ytId}`,
                youtubeId: ytId,
                title: String(item.title || `Pista ${idx + 1}`),
                artist: String(item.artist || alb.artist || route.artist || 'YouTube Music'),
                album: String(item.album || alb.title || route.title || ''),
                duration: Number(item.duration) || 0,
                coverUrl: String(
                  item.coverUrl ||
                    item.thumbnail ||
                    alb.thumbnail ||
                    route.coverUrl ||
                    `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
                ),
                sourceType: 'youtube',
                addedAt: Date.now(),
              };
            })
            .filter((t): t is Track => Boolean(t));

          setMeta({
            title: alb.title || route.title,
            artist: alb.artist || route.artist,
            year: alb.year ?? null,
            subtitle: alb.subtitle || '',
            coverUrl: alb.thumbnail || route.coverUrl || '',
            description: alb.description || '',
          });
          setRemoteTracks(normalized);
          setOtherVersions(Array.isArray(data.otherVersions) ? data.otherVersions : []);
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoading(false);
        });

      return () => {
        alive = false;
        ctrl.abort();
      };
    }

    if (route.kind === 'youtube-playlist') {
      const cleanId = cleanCollectionId(route.id);
      const isPersonal = /^(?:LM|LL|WL|SE|SS)$/i.test(cleanId);

      const loadViaAuth = () =>
        youtubeAuthService.getPlaylistTracks(cleanId, ctrl.signal).then((list) => {
          if (!alive) return [];
          return (list || [])
            .map((item, idx): Track | null => {
              const ytId = String(item.youtubeId || item.id || '').replace(/^yt_/, '').trim();
              if (!ytId) return null;
              return {
                id: item.id || `yt_${ytId}`,
                youtubeId: ytId,
                title: item.title || `Pista ${idx + 1}`,
                artist: item.artist || 'YouTube Music',
                album: item.album || route.title || '',
                duration: Number(item.duration) || 0,
                coverUrl: item.coverUrl || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
                sourceType: 'youtube',
                addedAt: item.addedAt || Date.now(),
              };
            })
            .filter((t): t is Track => Boolean(t));
        });

      const run = isPersonal
        ? loadViaAuth().then((list) => ({ tracks: list, playlist: null, continuation: null }))
        : fetch(`${base}/api/mochy/playlist?id=${encodeURIComponent(cleanId)}`, {
            signal: ctrl.signal,
          })
            .then((r) => (r.ok ? r.json() : null))
            .then(async (data) => {
              const raw: Array<Record<string, unknown>> = Array.isArray(data?.tracks)
                ? data.tracks
                : [];
              const parsed: Track[] = raw
                .map((item, idx): Track | null => {
                  const ytId = String(item.youtubeId || '').trim();
                  if (!ytId) return null;
                  return {
                    id: `yt_${ytId}`,
                    youtubeId: ytId,
                    title: String(item.title || `Pista ${idx + 1}`),
                    artist: String(item.artist || 'YouTube Music'),
                    album: String(item.album || ''),
                    duration: Number(item.duration) || 0,
                    coverUrl: String(
                      item.coverUrl ||
                        item.thumbnail ||
                        `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
                    ),
                    sourceType: 'youtube',
                    addedAt: Date.now(),
                  };
                })
                .filter((t): t is Track => Boolean(t));

              if (parsed.length > 0) {
                return {
                  tracks: parsed,
                  playlist: data?.playlist || null,
                  continuation: typeof data?.continuation === 'string' ? data.continuation : null,
                };
              }
              const fallback = await loadViaAuth();
              return { tracks: fallback, playlist: data?.playlist || null, continuation: null };
            })
            .catch(async () => {
              const fallback = await loadViaAuth();
              return { tracks: fallback, playlist: null, continuation: null };
            });

      void run
        .then((res) => {
          if (!alive) return;
          if (res.playlist) {
            setMeta({
              title: res.playlist.title || route.title,
              author: res.playlist.author || '',
              subtitle: res.playlist.songCountText || '',
              coverUrl: res.playlist.thumbnail || route.coverUrl || '',
              description: res.playlist.description || '',
            });
          }
          setRemoteTracks(res.tracks);
          setContinuation(res.continuation);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });

      return () => {
        alive = false;
        ctrl.abort();
      };
    }

    // Spotify playlist or album
    const cleanId = cleanCollectionId(route.id);
    const endpoint =
      route.kind === 'spotify-playlist'
        ? `/playlists/${encodeURIComponent(cleanId)}/tracks?name=${encodeURIComponent(route.title || '')}`
        : `/albums/${encodeURIComponent(cleanId)}/tracks`;

    void spotifyFetch(endpoint, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        const albMeta = data.album || null;
        if (albMeta) {
          setMeta({
            title: albMeta.name || route.title,
            artist: albMeta.artist || route.artist,
            year: albMeta.year ? Number(albMeta.year) : null,
            coverUrl: albMeta.coverUrl || route.coverUrl || '',
          });
        }
        const raw: Array<Record<string, unknown>> = Array.isArray(data.tracks) ? data.tracks : [];
        const normalized: Track[] = raw
          .map((item, idx): Track | null => {
            const uri = String(item.spotifyUri || item.uri || item.id || '').trim();
            if (!uri) return null;
            return {
              id: uri,
              spotifyUri: uri.startsWith('spotify:') ? uri : `spotify:track:${uri}`,
              title: String(item.title || item.name || `Pista ${idx + 1}`),
              artist: String(item.artist || albMeta?.artist || 'Spotify'),
              album: String(item.album || albMeta?.name || route.title || ''),
              duration:
                Number(item.duration) || Math.round((Number(item.duration_ms) || 0) / 1000),
              coverUrl: String(item.coverUrl || albMeta?.coverUrl || route.coverUrl || ''),
              sourceType: 'spotify',
              addedAt: Date.now(),
            };
          })
          .filter((t): t is Track => Boolean(t));
        setRemoteTracks(normalized);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [route, reloadNonce, isSpotifyConnected, activeMusicPlatform]);

  const loadMoreContinuation = useCallback(async () => {
    if (!continuation || loadingMore || route.kind !== 'youtube-playlist') return;
    setLoadingMore(true);
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(
        `${base}/api/mochy/playlist?continuation=${encodeURIComponent(continuation)}`
      );
      if (!r.ok) return;
      const data = await r.json();
      const raw: Array<Record<string, unknown>> = Array.isArray(data?.tracks) ? data.tracks : [];
      setRemoteTracks((prev) => {
        const seen = new Set(prev.map((t) => t.youtubeId || t.id));
        const next = [...prev];
        for (const item of raw) {
          const ytId = String(item.youtubeId || '').trim();
          if (!ytId || seen.has(ytId)) continue;
          seen.add(ytId);
          next.push({
            id: `yt_${ytId}`,
            youtubeId: ytId,
            title: String(item.title || 'Pista'),
            artist: String(item.artist || 'YouTube Music'),
            album: String(item.album || ''),
            duration: Number(item.duration) || 0,
            coverUrl: String(
              item.coverUrl || item.thumbnail || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
            ),
            sourceType: 'youtube',
            addedAt: Date.now(),
          });
        }
        return next;
      });
      setContinuation(typeof data?.continuation === 'string' ? data.continuation : null);
    } finally {
      setLoadingMore(false);
    }
  }, [continuation, loadingMore, route.kind]);

  // Auto-cargar siguiente página de playlist al llegar al final
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !continuation || loadingMore || route.kind !== 'youtube-playlist') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadMoreContinuation();
        }
      },
      { rootMargin: '220px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [continuation, loadingMore, route.kind, loadMoreContinuation]);

  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const tracks = useMemo<Track[]>(() => {
    if (route.kind === 'liked') {
      const localLiked = favorites.filter((t) =>
        isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'
      );
      const seen = new Set<string>();
      const merged: Track[] = [];
      for (const tr of [...localLiked, ...remoteTracks]) {
        const key = tr.spotifyUri || tr.youtubeId || tr.id;
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(tr);
      }
      return merged;
    }
    if (route.kind === 'local-playlist') {
      return playlists.find((p) => p.id === route.id)?.tracks || [];
    }
    return remoteTracks;
  }, [route, favorites, playlists, isSpotifyMode, remoteTracks]);

  const displayTitle = meta.title || route.title;
  const coverUrl = meta.coverUrl || route.coverUrl || tracks[0]?.coverUrl || '';
  const eyebrow =
    route.kind === 'spotify-album' || route.kind === 'youtube-album'
      ? 'Álbum'
      : route.kind === 'liked'
        ? 'Colección'
        : 'Playlist';

  const subtitleText = useMemo(() => {
    if (loading) return 'Cargando canciones...';
    const parts: string[] = [];
    if (meta.artist) parts.push(meta.artist);
    else if (meta.author && route.kind !== 'liked') parts.push(meta.author);
    if (meta.year) parts.push(String(meta.year));
    parts.push(`${tracks.length} ${tracks.length === 1 ? 'canción' : 'canciones'}`);
    return parts.join(' · ');
  }, [loading, meta.artist, meta.author, meta.year, route.kind, tracks.length]);

  const matchesCurrentTrack = useCallback(
    (tr: Track) => {
      if (!currentTrack) return false;
      return (
        currentTrack.id === tr.id ||
        (Boolean(tr.spotifyUri) && currentTrack.spotifyUri === tr.spotifyUri) ||
        (Boolean(tr.youtubeId) && currentTrack.youtubeId === tr.youtubeId)
      );
    },
    [currentTrack]
  );

  const isCollectionActive = useMemo(
    () => tracks.length > 0 && tracks.some(matchesCurrentTrack),
    [tracks, matchesCurrentTrack]
  );
  const soundingHere = isCollectionActive && isPlaying;
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });

  const handlePlayAt = (idx: number, shuffled = false) => {
    if (!shuffled && idx === 0 && soundingHere) {
      if (spotifyActive) void spotifyToggle();
      else togglePlayPause();
      return;
    }

    const list = shuffled ? [...tracks].sort(() => Math.random() - 0.5) : tracks;
    const chosen = list[idx] || list[0];
    if (!chosen) {
      if (route.kind === 'spotify-album' && route.uri) void playSpotifyAlbum(route.uri);
      else if (route.kind === 'spotify-playlist' && route.uri) void playUri(route.uri, route.uri);
      return;
    }

    if (chosen.spotifyUri && isSpotifyConnected) {
      const uris = list
        .map((x) => x.spotifyUri)
        .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
      void playUri(chosen.spotifyUri, route.uri || null, uris, {
        track: chosen,
        queueTracks: list,
      });
      return;
    }

    setQueue(list);
    if (chosen.youtubeId) {
      void loadYouTubeTrack(chosen.youtubeId, {
        title: chosen.title,
        artist: chosen.artist,
        thumbnail: chosen.coverUrl,
      });
      return;
    }
    setCurrentTrack(chosen);
    playTrack(chosen);
  };

  const [savedNotice, setSavedNotice] = useState(false);
  const canSaveAsLocalPlaylist =
    tracks.length > 0 &&
    (route.kind === 'youtube-playlist' ||
      route.kind === 'youtube-album' ||
      route.kind === 'spotify-playlist' ||
      route.kind === 'spotify-album');

  const handleSaveAsPlaylist = () => {
    if (!canSaveAsLocalPlaylist) return;
    savePlaylist(displayTitle, tracks);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2400);
  };

  const canDownload =
    tracks.length > 0 &&
    (route.kind === 'youtube-playlist' ||
      route.kind === 'youtube-album' ||
      route.kind === 'local-playlist' ||
      (route.kind === 'liked' && !isSpotifyMode));

  const handleDownloadCollection = async () => {
    if (!canDownload || downloadState.busy) return;
    setDownloadState({ busy: true, done: 0, total: tracks.length, finished: false });
    try {
      await offlineAudioCache.cacheTracksBatch(tracks, {
        ignoreWifiCheck: true,
        onProgress: (done, total) => {
          setDownloadState({ busy: true, done, total, finished: false });
        },
      });
      setDownloadState({ busy: false, done: tracks.length, total: tracks.length, finished: true });
    } catch {
      setDownloadState({ busy: false, done: 0, total: 0, finished: false });
    }
  };

  const washColor = dominantColors?.primary || 'rgba(165, 198, 255, 0.20)';

  return (
    <div className="relative w-full min-h-full select-none pb-[40px]">
      {/* Lavado lineal superior de 240px exacto de `collection.rs` (0 backdrop blurs) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[240px]"
        style={{
          background: `linear-gradient(180deg, ${washColor.startsWith('#') ? `${washColor}33` : 'rgba(var(--lg-tint-primary, 165, 198, 255), 0.20)'} 0%, transparent 100%)`,
        }}
      />

      <div className="relative z-10 px-[clamp(16px,2.2vw,32px)] pt-[20px] space-y-[20px]">
        {/* Botón Volver (`h 32px`, `px 12px`, `radius 16px`) */}
        <button
          type="button"
          onClick={() => openCollection(null)}
          className="lg-surface h-[32px] px-[12px] rounded-[16px] hover:bg-[var(--lg-surface-hover)] inline-flex items-center gap-[6px] text-[13px] font-bold text-white active:scale-[0.96] transition-[transform,background-color] duration-150 cursor-pointer"
        >
          <ArrowLeft className="w-[13px] h-[13px]" />
          <span>Volver</span>
        </button>

        {/* Cabecera compacta 1:1 (`116px` móvil / `172px` desktop) */}
        <div className="flex flex-col sm:flex-row items-start sm:items-end gap-[20px]">
          <div className="lg-surface w-[116px] h-[116px] sm:w-[172px] sm:h-[172px] rounded-[12px] overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.55)] shrink-0 flex items-center justify-center border border-white/[0.06]">
            {route.kind === 'liked' ? (
              <div className="w-full h-full bg-gradient-to-br from-rose-500/80 via-fuchsia-600/65 to-[#18181b] flex items-center justify-center">
                <Heart className="w-12 h-12 text-white fill-white" />
              </div>
            ) : coverUrl ? (
              <img
                src={optimizeThumbnailUrl(coverUrl, 360)}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <ListMusic className="w-12 h-12 text-white/30" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-[6px]">
            <p className="text-[12px] font-medium text-white/55">{eyebrow}</p>
            <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-white leading-[1.1] line-clamp-2">
              {displayTitle}
            </h1>
            <p className="text-[13px] text-white/58 tabular-nums">{subtitleText}</p>
            {meta.description && (
              <p className="text-[12px] text-white/42 line-clamp-2 max-w-[600px]">
                {meta.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-[8px] pt-[6px]">
              <button
                type="button"
                disabled={loading || tracks.length === 0}
                onClick={() => handlePlayAt(0, false)}
                className="lg-play-pill h-[34px] px-[16px] rounded-full text-[13px] font-bold inline-flex items-center gap-[7px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-default"
              >
                {soundingHere ? (
                  <>
                    <Pause className="w-[13px] h-[13px] fill-current" />
                    <span>Pausar</span>
                  </>
                ) : (
                  <>
                    <Play className="w-[13px] h-[13px] fill-current" />
                    <span>Reproducir</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={loading || tracks.length === 0}
                onClick={() => handlePlayAt(0, true)}
                className="lg-surface h-[34px] px-[14px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[13px] font-bold text-white/90 inline-flex items-center gap-[6px] active:scale-[0.94] transition-[transform,background-color] duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-default"
              >
                <Shuffle className="w-[14px] h-[14px]" />
                <span>Aleatorio</span>
              </button>

              {canSaveAsLocalPlaylist && (
                <button
                  type="button"
                  onClick={handleSaveAsPlaylist}
                  title="Guardar como playlist local permanente"
                  className="lg-surface h-[34px] px-[14px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12.5px] font-semibold text-white/85 inline-flex items-center gap-[6px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer"
                >
                  {savedNotice ? (
                    <>
                      <Check className="w-[14px] h-[14px] text-emerald-400" />
                      <span>Guardada</span>
                    </>
                  ) : (
                    <>
                      <ListMusic className="w-[14px] h-[14px]" />
                      <span>Guardar playlist</span>
                    </>
                  )}
                </button>
              )}

              {canDownload && (
                <button
                  type="button"
                  disabled={downloadState.busy}
                  onClick={() => void handleDownloadCollection()}
                  className="lg-surface h-[34px] px-[14px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12.5px] font-semibold text-white/82 inline-flex items-center gap-[6px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer disabled:opacity-65"
                >
                  {downloadState.busy ? (
                    <>
                      <Loader2 className="w-[13px] h-[13px] animate-spin" />
                      <span>
                        Guardando {downloadState.done}/{downloadState.total}
                      </span>
                    </>
                  ) : downloadState.finished ? (
                    <>
                      <Check className="w-[13px] h-[13px] text-emerald-300" />
                      <span>Guardado</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-[13px] h-[13px]" />
                      <span>Descargar</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tabla unificada de pistas (`48px` por fila, `40px` thumb, `26px` #, `52px` tiempo, `28px` más) */}
        {loading ? (
          <div className="w-full pt-[4px] space-y-[2px]">
            <div className="grid grid-cols-[26px_40px_1fr_52px_28px] items-center gap-[10px] px-[6px] h-[30px] text-[11.5px] text-white/40">
              <span className="text-center">#</span>
              <span />
              <span>Título</span>
              <span className="text-right">Dur.</span>
              <span />
            </div>
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={`sk-${idx}`}
                className="h-[48px] px-[6px] flex items-center gap-[10px] animate-pulse"
                style={{ opacity: 1 - idx * 0.06 }}
              >
                <div className="w-[26px] shrink-0" />
                <div className="w-[40px] h-[40px] rounded-[8px] bg-white/[0.06] shrink-0" />
                <div className="flex-1 space-y-[6px]">
                  <div className="h-[12px] w-[180px] max-w-[60%] rounded-[6px] bg-white/[0.06]" />
                  <div className="h-[10px] w-[110px] max-w-[35%] rounded-[6px] bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : tracks.length === 0 ? (
          <div className="py-14 flex flex-col items-center gap-[10px] text-center text-[13.5px] text-white/55">
            <span>No se encontraron canciones para esta colección.</span>
            {(route.kind === 'youtube-playlist' ||
              route.kind === 'youtube-album' ||
              route.kind === 'spotify-playlist' ||
              route.kind === 'spotify-album') && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="lg-surface h-[32px] px-[16px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12.5px] font-semibold text-white cursor-pointer transition-colors"
              >
                Reintentar
              </button>
            )}
          </div>
        ) : (
          <div className="w-full pt-[4px]">
            <div className="grid grid-cols-[26px_1fr_52px_28px] md:grid-cols-[26px_1fr_minmax(130px,0.42fr)_52px_28px] items-center gap-[10px] px-[6px] h-[30px] border-b border-white/[0.06] text-[11.5px] font-medium text-white/42">
              <span className="text-center">#</span>
              <span>Título</span>
              <span className="hidden md:block">Álbum</span>
              <span className="text-right">Tiempo</span>
              <span />
            </div>

            <div className="pt-[2px] flex flex-col gap-[2px]">
              {tracks.map((tr, idx) => {
                const active = matchesCurrentTrack(tr);
                const isFav = favorites.some((f) => f.id === tr.id);
                const dur = fmtDur(tr.duration);

                return (
                  <div
                    key={`${tr.spotifyUri || tr.youtubeId || tr.id}-${idx}`}
                    data-active={active ? 'true' : undefined}
                    role="button"
                    tabIndex={0}
                    onClick={() => handlePlayAt(idx, false)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSongDetailsTrack(tr);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handlePlayAt(idx, false);
                      }
                    }}
                    className={`group h-[48px] px-[6px] rounded-[10px] grid grid-cols-[26px_1fr_52px_28px] md:grid-cols-[26px_1fr_minmax(130px,0.42fr)_52px_28px] items-center gap-[10px] cursor-pointer transition-colors ${
                      active ? 'lg-pill-active' : 'hover:bg-[var(--lg-surface-hover)]'
                    }`}
                  >
                    <span className="font-mono text-[11.5px] tabular-nums text-center text-white/42">
                      {idx + 1}
                    </span>

                    <div className="flex items-center gap-[10px] min-w-0">
                      <div className="lg-surface relative w-[40px] h-[40px] rounded-[8px] overflow-hidden shrink-0 flex items-center justify-center">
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
                        {active && (
                          <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
                            <Volume2 className="w-[15px] h-[15px] text-white" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium text-white truncate leading-tight">
                          {tr.title}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const primary = tr.artist.split(',')[0]?.trim();
                            if (primary) openArtist({ name: primary, imageUrl: tr.coverUrl });
                          }}
                          className="block max-w-full text-[12px] text-white/58 hover:text-white hover:underline truncate mt-[2px] leading-tight text-left cursor-pointer"
                        >
                          {tr.artist}
                        </button>
                      </div>
                    </div>

                    <span className="hidden md:block text-[12px] text-white/52 truncate">
                      {tr.album || '—'}
                    </span>

                    <div className="flex items-center justify-end gap-[5px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(tr);
                        }}
                        aria-label="Favorito"
                        className={`cursor-pointer ${
                          isFav
                            ? 'text-white'
                            : 'text-white/35 opacity-0 group-hover:opacity-100 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-[13px] h-[13px] ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <span className="font-mono text-[11px] tabular-nums text-white/45 min-w-[30px] text-right">
                        {dur || ''}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSongDetailsTrack(tr);
                      }}
                      aria-label={`Más opciones para ${tr.title}`}
                      className="w-[28px] h-[28px] rounded-[8px] flex items-center justify-center text-white/40 group-hover:text-white/85 hover:bg-white/[0.1] cursor-pointer"
                    >
                      <MoreHorizontal className="w-[14px] h-[14px]" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Paginación automática de playlists largas (`continuation`) */}
            {continuation && (
              <div ref={sentinelRef} className="pt-[16px] flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMoreContinuation()}
                  className="lg-surface h-[32px] px-[16px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12.5px] font-semibold text-white/82 inline-flex items-center gap-[6px] cursor-pointer"
                >
                  {loadingMore && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
                  <span>{loadingMore ? 'Cargando más...' : 'Cargar más canciones'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Otras versiones del álbum (`otherVersions` de InnerTube::album) */}
        {otherVersions.length > 0 && (
          <section className="pt-[14px] space-y-[10px]">
            <h2 className="text-[17px] font-bold tracking-[-0.015em] text-white/92">
              Otras versiones
            </h2>
            <div className="flex gap-[14px] overflow-x-auto no-scrollbar pb-1">
              {otherVersions.map((ver) => (
                <button
                  key={ver.id}
                  type="button"
                  onClick={() =>
                    openCollection({
                      kind: 'youtube-album',
                      id: ver.browseId || ver.id,
                      title: ver.title,
                      artist: ver.artist || meta.artist,
                      coverUrl: ver.thumbnail,
                    })
                  }
                  className="group shrink-0 w-[138px] p-[6px] rounded-[12px] hover:bg-[var(--lg-surface-hover)] text-left transition-colors cursor-pointer"
                >
                  <div className="lg-surface w-[126px] h-[126px] rounded-[10px] overflow-hidden flex items-center justify-center">
                    {ver.thumbnail ? (
                      <img
                        src={optimizeThumbnailUrl(ver.thumbnail, 260)}
                        alt={ver.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music className="w-7 h-7 text-white/25" />
                    )}
                  </div>
                  <p className="mt-[8px] text-[13px] font-semibold text-white truncate">
                    {ver.title}
                  </p>
                  <p className="text-[11.5px] text-white/55 truncate mt-[2px]">
                    {ver.subtitle || ver.artist || 'Álbum'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
});

MochyCollectionView.displayName = 'MochyCollectionView';
export default MochyCollectionView;
