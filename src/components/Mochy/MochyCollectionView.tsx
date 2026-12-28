import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Heart,
  ListMusic,
  Loader2,
  Music,
  Play,
  Shuffle,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useMochyStore, type MochyCollectionRoute } from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { spotifyFetch, useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';
import type { Track } from '../../types/audio';

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * MochyCollectionView — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/collection.rs`:
 *  - Lavado lineal superior de 240px (0 backdrop blurs)
 *  - Botón Volver píldora (`32px`, `radius 16px`), portada 1:1 (`172px` desktop / `116px` compacto)
 *  - Botones `Reproducir` (`#e4e4e7`) y `Aleatorio` (`34px`)
 *  - Tabla unificada de filas de `48px` (`40px` thumb, `26px` índice, columna álbum en `>= 720px`, `52px` tiempo)
 */
export const MochyCollectionView: React.FC<{ route: MochyCollectionRoute }> = React.memo(({ route }) => {
  const openCollection = useMochyStore((s) => s.openCollection);
  const {
    favorites,
    playlists,
    currentTrack,
    isPlaying,
    isSpotifyConnected,
    activeMusicPlatform,
    toggleFavorite,
    setQueue,
    setCurrentTrack,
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
      setCurrentTrack: s.setCurrentTrack,
    }))
  );

  const { loadYouTubeTrack, playTrack } = useAudioPlayerActions();
  const { playUri, playSpotifyAlbum } = useSpotifyPlayer();

  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Cargar pistas remotas de Spotify (playlist/álbum) o YouTube Music (playlist de cuenta/pública)
  useEffect(() => {
    if (
      route.kind !== 'spotify-playlist' &&
      route.kind !== 'spotify-album' &&
      route.kind !== 'youtube-playlist'
    ) {
      setRemoteTracks([]);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    let alive = true;
    setLoading(true);
    setRemoteTracks([]);

    if (route.kind === 'youtube-playlist') {
      void youtubeAuthService
        .getPlaylistTracks(route.id, ctrl.signal)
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
                album: item.album || route.title || '',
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
      return () => {
        alive = false;
        ctrl.abort();
      };
    }

    const endpoint =
      route.kind === 'spotify-playlist'
        ? `/playlists/${encodeURIComponent(route.id)}/tracks`
        : `/albums/${encodeURIComponent(route.id)}/tracks`;
    void spotifyFetch(endpoint, { signal: ctrl.signal })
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
              album: String(item.album || route.title || ''),
              duration: Number(item.duration) || Math.round((Number(item.duration_ms) || 0) / 1000),
              coverUrl: String(item.coverUrl || route.coverUrl || ''),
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
  }, [route, reloadNonce]);

  const isSpotifyMode = isSpotifyConnected && activeMusicPlatform === 'spotify';

  const tracks = useMemo<Track[]>(() => {
    if (route.kind === 'liked') {
      return favorites.filter((t) => (isSpotifyMode ? t.sourceType === 'spotify' : t.sourceType !== 'spotify'));
    }
    if (route.kind === 'local-playlist') {
      return playlists.find((p) => p.id === route.id)?.tracks || [];
    }
    return remoteTracks;
  }, [route, favorites, playlists, isSpotifyMode, remoteTracks]);

  const coverUrl = route.coverUrl || tracks[0]?.coverUrl || '';
  const eyebrow =
    route.kind === 'spotify-album'
      ? 'Álbum'
      : route.kind === 'liked'
        ? 'Colección'
        : 'Playlist';

  const handlePlayAt = (idx: number, shuffled = false) => {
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
      void playUri(chosen.spotifyUri, route.uri || null, uris, { track: chosen, queueTracks: list });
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

  return (
    <div className="relative w-full min-h-full select-none pb-[36px]">
      {/* Lavado lineal superior de 240px (exacto collection.rs, 0 backdrop blurs) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[240px]"
        style={{
          background:
            'linear-gradient(180deg, rgba(var(--album-primary-rgb, 165, 198, 255), 0.18) 0%, transparent 100%)',
        }}
      />

      <div className="relative z-10 px-[24px] pt-[20px] space-y-[22px]">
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
          <div className="lg-surface w-[116px] h-[116px] sm:w-[172px] sm:h-[172px] rounded-[12px] overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.55)] shrink-0 flex items-center justify-center">
            {route.kind === 'liked' ? (
              <div className="w-full h-full bg-gradient-to-br from-rose-500/80 via-fuchsia-600/65 to-[#18181b] flex items-center justify-center">
                <Heart className="w-12 h-12 text-white fill-white" />
              </div>
            ) : coverUrl ? (
              <img
                src={optimizeThumbnailUrl(coverUrl, 340)}
                alt={route.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <ListMusic className="w-12 h-12 text-white/30" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-[8px]">
            <p className="text-[11.5px] font-semibold uppercase tracking-wider text-white/50">
              {eyebrow}
            </p>
            <h1 className="text-[28px] sm:text-[34px] font-bold tracking-[-0.035em] text-white leading-[1.1] truncate">
              {route.title}
            </h1>
            <p className="text-[12.5px] font-mono tabular-nums text-white/55">
              {loading ? 'Cargando pistas...' : `${tracks.length} canciones`}
            </p>

            <div className="flex items-center gap-[8px] pt-[6px]">
              <button
                type="button"
                onClick={() => handlePlayAt(0, false)}
                className="lg-play-pill h-[34px] px-[18px] rounded-full text-[13px] font-bold inline-flex items-center gap-[6px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                <Play className="w-[13px] h-[13px] fill-current" />
                <span>Reproducir</span>
              </button>
              <button
                type="button"
                onClick={() => handlePlayAt(0, true)}
                className="lg-surface h-[34px] px-[15px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[13px] font-semibold text-white/88 inline-flex items-center gap-[6px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                <Shuffle className="w-[13px] h-[13px]" />
                <span>Aleatorio</span>
              </button>
            </div>
          </div>
        </div>

        {/* Tabla unificada de pistas (`48px` por fila, `40px` thumb, `26px` #, `52px` tiempo) */}
        {loading ? (
          <div className="py-12 flex items-center gap-2.5 text-[13px] text-white/55">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Cargando canciones...</span>
          </div>
        ) : tracks.length === 0 ? (
          <div className="py-14 flex flex-col items-center gap-[10px] text-center text-[13.5px] text-white/55">
            <span>Esta colección aún no tiene canciones visibles.</span>
            {(route.kind === 'youtube-playlist' ||
              route.kind === 'spotify-playlist' ||
              route.kind === 'spotify-album') && (
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="lg-surface h-[30px] px-[14px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white cursor-pointer transition-colors"
              >
                Reintentar carga
              </button>
            )}
          </div>
        ) : (
          <div className="w-full pt-[4px]">
            <div className="grid grid-cols-[26px_1fr_52px] md:grid-cols-[26px_1fr_minmax(130px,0.45fr)_52px] items-center gap-[10px] px-[8px] pb-[8px] border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-white/42">
              <span className="text-right">#</span>
              <span>Título</span>
              <span className="hidden md:block">Álbum</span>
              <span className="text-right">Dur.</span>
            </div>

            <div className="pt-[4px] flex flex-col gap-[2px]">
              {tracks.map((tr, idx) => {
                const active = Boolean(
                  currentTrack &&
                    (currentTrack.id === tr.id ||
                      (tr.spotifyUri && currentTrack.spotifyUri === tr.spotifyUri))
                );
                const isFav = favorites.some((f) => f.id === tr.id);
                const dur = fmtDur(tr.duration);

                return (
                  <div
                    key={`${tr.spotifyUri || tr.id}-${idx}`}
                    data-active={active ? 'true' : undefined}
                    role="button"
                    tabIndex={0}
                    onClick={() => handlePlayAt(idx, false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handlePlayAt(idx, false);
                      }
                    }}
                    className={`group h-[48px] px-[8px] rounded-[8px] grid grid-cols-[26px_1fr_52px] md:grid-cols-[26px_1fr_minmax(130px,0.45fr)_52px] items-center gap-[10px] cursor-pointer transition-colors ${
                      active ? 'lg-pill-active' : 'hover:bg-[var(--lg-surface-hover)]'
                    }`}
                  >
                    <span className="font-mono text-[12px] tabular-nums text-right text-white/42 group-hover:text-white">
                      {active && isPlaying ? '▶' : idx + 1}
                    </span>

                    <div className="flex items-center gap-[10px] min-w-0">
                      <div className="lg-surface w-[40px] h-[40px] rounded-[6px] overflow-hidden shrink-0 flex items-center justify-center">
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
                      </div>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-white truncate leading-tight">
                          {tr.title}
                        </p>
                        <p className="text-[11.5px] text-white/55 truncate mt-[2px] leading-tight">
                          {tr.artist}
                        </p>
                      </div>
                    </div>

                    <span className="hidden md:block text-[12px] text-white/50 truncate">
                      {tr.album || '—'}
                    </span>

                    <div className="flex items-center justify-end gap-[6px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(tr);
                        }}
                        aria-label="Favorito"
                        className={`cursor-pointer ${
                          isFav ? 'text-[#e4e4e7]' : 'text-white/35 opacity-0 group-hover:opacity-100 hover:text-white'
                        }`}
                      >
                        <Heart className={`w-[13px] h-[13px] ${isFav ? 'fill-current' : ''}`} />
                      </button>
                      <span className="font-mono text-[11.5px] tabular-nums text-white/45 min-w-[32px] text-right">
                        {dur || '0:00'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

MochyCollectionView.displayName = 'MochyCollectionView';
export default MochyCollectionView;
