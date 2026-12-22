import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Heart,
  Loader2,
  Music,
  Play,
  Radio,
  Search,
  Shuffle,
  UserRound,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import {
  fetchSimilarTracksForSeed,
  resolveYouTubeIdForTrack,
} from '../../services/linerRadioService';
import { LinerSongRow } from './LinerSongRow';
import type { Track } from '../../types/audio';

export interface LinerEntityDetail {
  kind: 'playlist' | 'album' | 'artist';
  title: string;
  subtitle: string;
  contextUri?: string;
  artistName?: string;
  year?: string;
  explicit?: boolean;
  coverUrl?: string;
  tracks: Track[];
  loading?: boolean;
}

interface LinerEntityDetailViewProps {
  entity: LinerEntityDetail;
  onBack: () => void;
  onAfterPlay?: () => void;
}

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatTotalAlbumDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce((acc, t) => acc + (t.duration && t.duration > 0 ? t.duration : 0), 0);
  if (totalSec <= 0) return '';
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h} ${h === 1 ? 'hora' : 'horas'} y ${m} minutos` : `${h} ${h === 1 ? 'hora' : 'horas'}`;
}

/**
 * LinerEntityDetailView — Vista oficial 1:1:
 * - Para `kind === 'album'`: Layout exacto de 2 columnas de la Captura 3
 *   (columna izquierda sticky con portada 260×260, metadatos y 3 botones circulares;
 *   columna derecha con tracklist oficial numerado 1..N y resolución instantánea de audio).
 * - Para `playlist` / `artist`: `EntityHero` + filtro + `LinerSongRow`.
 */
export const LinerEntityDetailView: React.FC<LinerEntityDetailViewProps> = React.memo(
  ({ entity, onBack, onAfterPlay }) => {
    const [filter, setFilter] = useState('');
    const [sortMode, setSortMode] = useState<'original' | 'recent' | 'alpha'>('original');
    const [resolvingId, setResolvingId] = useState<string | null>(null);
    const [savedNotice, setSavedNotice] = useState(false);

    const {
      currentTrack,
      isPlaying,
      favorites,
      isSpotifyConnected,
      toggleFavorite,
      setQueue,
      addToQueue,
      createPlaylist,
    } = usePlayerStore(
      useShallow((s) => ({
        currentTrack: s.currentTrack,
        isPlaying: s.isPlaying,
        favorites: s.favorites,
        isSpotifyConnected: s.isSpotifyConnected,
        toggleFavorite: s.toggleFavorite,
        setQueue: s.setQueue,
        addToQueue: s.addToQueue,
        createPlaylist: s.createPlaylist,
      }))
    );

    const { playTrack } = useAudioPlayerActions();
    const { playUri } = useSpotifyActions();

    const filteredTracks = useMemo(() => {
      const q = filter.trim().toLowerCase();
      const base = q
        ? entity.tracks.filter(
            (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
          )
        : entity.tracks;
      if (sortMode === 'original') return base;
      if (sortMode === 'recent') {
        const hasAddedAt = base.some((t) => Number(t.addedAt || 0) > 0);
        if (hasAddedAt) {
          return [...base].sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0));
        }
        return [...base].reverse();
      }
      return [...base].sort((a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' }));
    }, [entity.tracks, filter, sortMode]);

    const playSingleTrack = async (t: Track, list: Track[]) => {
      const startIdx = Math.max(
        0,
        list.findIndex((item) => item.id === t.id || (t.spotifyUri && item.spotifyUri === t.spotifyUri))
      );
      if (t.spotifyUri && isSpotifyConnected) {
        void playUri(t.spotifyUri, entity.contextUri ?? undefined, undefined, { track: t });
        onAfterPlay?.();
        return;
      }
      if (t.youtubeId) {
        setQueue(list, startIdx);
        void playTrack(t);
        onAfterPlay?.();
        return;
      }
      // Pista oficial de álbum (iTunes): resolver youtubeId oficial limpio y mantener toda la cola con índice exacto
      setResolvingId(t.id);
      try {
        const ytId = await resolveYouTubeIdForTrack(t.artist, t.title);
        if (ytId) {
          const resolved: Track = { ...t, id: `yt_${ytId}`, youtubeId: ytId, sourceType: 'youtube', isIframePlayback: true };
          const updatedList = list.map((item) => (item.id === t.id ? resolved : item));
          setQueue(updatedList, startIdx);
          void playTrack(resolved);
          onAfterPlay?.();
        } else {
          setQueue(list, startIdx);
          void playTrack(t);
        }
      } finally {
        setResolvingId(null);
      }
    };

    const handlePlayAll = (shuffle = false) => {
      if (entity.tracks.length === 0) {
        if (entity.contextUri && isSpotifyConnected) {
          void playUri(entity.contextUri, entity.contextUri);
          onAfterPlay?.();
        }
        return;
      }
      const list = shuffle
        ? [...entity.tracks].sort(() => Math.random() - 0.5)
        : entity.tracks;
      void playSingleTrack(list[0], list);
    };

    const handleStartMix = () => {
      const seed = entity.tracks[0];
      if (!seed) return;
      void fetchSimilarTracksForSeed({
        youtubeId: seed.youtubeId,
        title: seed.title,
        artist: seed.artist,
      }).then((sim) => {
        if (sim.length > 0) void playSingleTrack(sim[0], sim);
      });
    };

    const handleSaveAlbumAsPlaylist = () => {
      if (entity.tracks.length === 0) return;
      createPlaylist(entity.title);
      const st = usePlayerStore.getState();
      const created = [...st.playlists].reverse().find((p) => p.name === entity.title);
      if (created) {
        for (const tr of entity.tracks) {
          st.addToPlaylist(created.id, tr);
        }
      }
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    };

    // ── LAYOUT OFICIAL DE ÁLBUM DE 2 COLUMNAS (CAPTURA 3) ──
    if (entity.kind === 'album') {
      const totalDurLabel = formatTotalAlbumDuration(entity.tracks);
      const artistLabel = entity.artistName || entity.subtitle.split('·')[0]?.trim() || '';
      const yearLabel = entity.year || entity.subtitle.split('·')[1]?.trim() || '';

      return (
        <div className="liner-page-enter relative w-full min-h-full px-6 sm:px-10 py-6">
          {/* Fondo atmosférico suave de la portada del álbum */}
          {entity.coverUrl && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden">
              <img
                src={entity.coverUrl}
                alt=""
                className="w-full h-full object-cover scale-125 opacity-[0.18] blur-[80px] saturate-150"
              />
              <div
                className="absolute inset-0"
                style={{
                  background: 'linear-gradient(180deg, rgba(10,10,10,0.25) 0%, #0a0a0a 100%)',
                }}
              />
            </div>
          )}

          <div className="relative z-10 max-w-[1220px] mx-auto space-y-6">
            <button
              type="button"
              onClick={onBack}
              className="h-[34px] px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[13px] font-[500] text-white/90 inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Volver</span>
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-10 items-start">
              {/* Columna izquierda sticky estilo Captura 3 */}
              <div className="lg:sticky lg:top-6 flex flex-col items-center text-center">
                {artistLabel && (
                  <div className="mb-3 inline-flex items-center gap-2 text-[13.5px] font-[500] text-white/85">
                    {entity.coverUrl && (
                      <img
                        src={entity.coverUrl}
                        alt=""
                        className="w-5 h-5 rounded-full object-cover"
                      />
                    )}
                    <span>{artistLabel}</span>
                  </div>
                )}

                <div className="w-[248px] h-[248px] sm:w-[264px] sm:h-[264px] rounded-[14px] overflow-hidden bg-[#141414] shadow-[0_24px_64px_-14px_rgba(0,0,0,0.9)] flex items-center justify-center">
                  {entity.coverUrl ? (
                    <img
                      src={entity.coverUrl}
                      alt={entity.title}
                      draggable={false}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Music className="w-14 h-14 text-white/25" />
                  )}
                </div>

                <h1 className="m-0 mt-5 text-[24px] sm:text-[28px] font-[800] tracking-tight text-white leading-tight max-w-[270px]">
                  {entity.title}
                </h1>

                <div className="mt-2 flex items-center justify-center gap-1.5 text-[13px] text-white/60">
                  {entity.explicit && (
                    <span className="inline-flex items-center justify-center w-[15px] h-[15px] rounded-[3px] bg-white/20 text-[9.5px] font-bold text-white/90">
                      E
                    </span>
                  )}
                  <span>Álbum{yearLabel ? ` · ${yearLabel}` : ''}</span>
                </div>

                {!entity.loading && entity.tracks.length > 0 && (
                  <div className="mt-1 text-[12.5px] text-white/45">
                    {entity.tracks.length} {entity.tracks.length === 1 ? 'canción' : 'canciones'}
                    {totalDurLabel ? ` · ${totalDurLabel}` : ''}
                  </div>
                )}

                {/* 3 botones circulares grandes estilo Captura 3 */}
                <div className="mt-6 flex items-center justify-center gap-4">
                  <button
                    type="button"
                    disabled={entity.loading || entity.tracks.length === 0}
                    onClick={handleSaveAlbumAsPlaylist}
                    title={savedNotice ? 'Guardado en tus playlists' : 'Guardar álbum en biblioteca'}
                    aria-label="Guardar álbum en biblioteca"
                    className="w-[44px] h-[44px] rounded-full bg-white/[0.10] hover:bg-white/[0.18] flex items-center justify-center text-white cursor-pointer transition-colors disabled:opacity-40"
                    style={savedNotice ? { color: 'var(--liner-accent-brand, #dcf4ca)' } : undefined}
                  >
                    <Bookmark className={`w-5 h-5 ${savedNotice ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    disabled={entity.loading || entity.tracks.length === 0}
                    onClick={() => handlePlayAll(false)}
                    aria-label="Reproducir álbum"
                    className="w-[58px] h-[58px] rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer shadow-xl disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--liner-btn-primary-bg, #ffffff)',
                      color: 'var(--liner-btn-primary-text, #0a0a0a)',
                    }}
                  >
                    <Play className="w-6 h-6 fill-current translate-x-[1px]" />
                  </button>

                  <button
                    type="button"
                    disabled={entity.loading || entity.tracks.length === 0}
                    onClick={() => handlePlayAll(true)}
                    title="Reproducir álbum en aleatorio"
                    aria-label="Reproducir en aleatorio"
                    className="w-[44px] h-[44px] rounded-full bg-white/[0.10] hover:bg-white/[0.18] flex items-center justify-center text-white cursor-pointer transition-colors disabled:opacity-40"
                  >
                    <Shuffle className="w-5 h-5" />
                  </button>
                </div>

                {savedNotice && (
                  <div
                    className="mt-2.5 text-[12px] font-medium"
                    style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                  >
                    Guardado en tus playlists
                  </div>
                )}
              </div>

              {/* Columna derecha: Tracklist oficial numerado 1..N (Captura 3) */}
              <div className="min-w-0">
                {entity.loading ? (
                  <div className="py-20 flex items-center justify-center gap-2.5 text-[13.5px] text-white/55">
                    <Loader2
                      className="w-4 h-4 animate-spin"
                      style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                    />
                    <span>Cargando tracklist oficial del álbum...</span>
                  </div>
                ) : entity.tracks.length === 0 ? (
                  <div className="rounded-[14px] bg-white/[0.04] py-16 text-center text-[13.5px] text-white/45">
                    No se pudo obtener el listado oficial de pistas de este álbum.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {entity.tracks.map((t, idx) => {
                      const isActive =
                        currentTrack?.title.toLowerCase() === t.title.toLowerCase() &&
                        currentTrack?.artist.toLowerCase().includes((t.artist || '').toLowerCase().slice(0, 6));
                      const isFav = favorites.some((f) => f.id === t.id);
                      const isBusy = resolvingId === t.id;
                      return (
                        <div
                          key={`${t.id}-${idx}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => void playSingleTrack(t, entity.tracks)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void playSingleTrack(t, entity.tracks);
                            }
                          }}
                          className={`group flex items-center gap-4 px-3 py-3 rounded-[9px] cursor-pointer transition-colors ${
                            isActive ? 'bg-white/[0.09]' : 'hover:bg-white/[0.06]'
                          }`}
                        >
                          {/* Número 1..N / Play / Loader / Ecualizador */}
                          <div className="w-7 flex items-center justify-center shrink-0">
                            {isBusy ? (
                              <Loader2
                                className="w-4 h-4 animate-spin"
                                style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                              />
                            ) : isActive && isPlaying ? (
                              <span className="flex items-end gap-[2px] h-4">
                                <span className="liner-eq-bar liner-eq-bar-1" />
                                <span className="liner-eq-bar liner-eq-bar-2" />
                                <span className="liner-eq-bar liner-eq-bar-3" />
                              </span>
                            ) : (
                              <>
                                <span className="text-[13.5px] font-mono tabular-nums text-white/45 group-hover:hidden">
                                  {idx + 1}
                                </span>
                                <Play className="hidden group-hover:block w-4 h-4 text-white fill-white" />
                              </>
                            )}
                          </div>

                          {/* Título + Artista */}
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-[15px] font-[500] leading-snug truncate"
                              style={
                                isActive
                                  ? { color: 'var(--liner-accent-brand, #dcf4ca)' }
                                  : { color: '#ffffff' }
                              }
                            >
                              {t.title}
                            </div>
                            <div className="mt-0.5 text-[12.5px] text-white/50 truncate">
                              {t.artist}
                            </div>
                          </div>

                          {/* Favorito + Estado Reproduciendo + Duración exacta */}
                          <div
                            className="flex items-center gap-3 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isActive && isPlaying && (
                              <span
                                className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-[600] tracking-tight"
                                style={{
                                  backgroundColor:
                                    'color-mix(in srgb, var(--liner-accent-brand, #dcf4ca) 15%, transparent)',
                                  color: 'var(--liner-accent-brand, #dcf4ca)',
                                }}
                              >
                                <span className="inline-flex items-end gap-[2px] h-[11px]">
                                  <span className="liner-eq-bar liner-eq-bar-1" />
                                  <span className="liner-eq-bar liner-eq-bar-2" />
                                  <span className="liner-eq-bar liner-eq-bar-3" />
                                </span>
                                <span>Reproduciendo</span>
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleFavorite(t)}
                              aria-label={isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                              className={`w-7 h-7 rounded-[6px] inline-flex items-center justify-center hover:bg-white/[0.10] cursor-pointer ${
                                isFav
                                  ? 'text-[var(--liner-accent-brand,#dcf4ca)]'
                                  : 'opacity-0 group-hover:opacity-100 text-white/55 hover:text-white'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${isFav ? 'fill-current' : ''}`} />
                            </button>
                            <span className="text-[13px] font-mono tabular-nums text-white/50 w-11 text-right">
                              {fmtDur(t.duration)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // ── LAYOUT ESTÁNDAR DE PLAYLIST / ARTISTA (`EntityHero` + `LinerSongRow`) ──
    const kindLabel = entity.kind === 'artist' ? 'Artista' : 'Playlist';
    const isCircle = entity.kind === 'artist';

    return (
      <div className="liner-page-enter max-w-[1160px] mx-auto px-6 py-5 space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="h-[34px] px-3 rounded-[9px] bg-white/[0.07] hover:bg-white/[0.13] text-[13px] font-[500] text-white/85 hover:text-white inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
          <div
            className={`w-[172px] h-[172px] shrink-0 overflow-hidden bg-[#141414] shadow-[0_20px_50px_-14px_rgba(0,0,0,0.85)] flex items-center justify-center ${
              isCircle ? 'rounded-full' : 'rounded-[14px]'
            }`}
          >
            {entity.coverUrl ? (
              <img
                src={entity.coverUrl}
                alt={entity.title}
                draggable={false}
                className="w-full h-full object-cover"
              />
            ) : isCircle ? (
              <UserRound className="w-12 h-12 text-white/25" />
            ) : (
              <Music className="w-12 h-12 text-white/25" />
            )}
          </div>

          <div className="flex-1 min-w-0 text-center sm:text-left">
            <div className="text-[11.5px] font-[600] uppercase tracking-[0.08em] text-white/45">
              {kindLabel}
            </div>
            <h1 className="m-0 mt-1 text-[28px] sm:text-[34px] font-[700] tracking-tight text-white leading-tight truncate">
              {entity.title}
            </h1>
            <p className="m-0 mt-1 text-[13.5px] text-white/50 truncate">
              {entity.subtitle}
              {!entity.loading && entity.tracks.length > 0
                ? ` · ${entity.tracks.length} ${entity.tracks.length === 1 ? 'pista' : 'pistas'}`
                : ''}
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <button
                type="button"
                disabled={entity.loading || (entity.tracks.length === 0 && !(entity.contextUri && isSpotifyConnected))}
                onClick={() => handlePlayAll(false)}
                className="h-[38px] px-5 rounded-[9px] text-[13.5px] font-[600] inline-flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--liner-btn-primary-bg, #dcf4ca)',
                  color: 'var(--liner-btn-primary-text, #10140d)',
                }}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Reproducir</span>
              </button>

              <button
                type="button"
                disabled={entity.loading || entity.tracks.length === 0}
                onClick={() => handlePlayAll(true)}
                className="h-[38px] px-4 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] text-[13px] font-[500] text-white inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-40"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Aleatorio</span>
              </button>

              <button
                type="button"
                disabled={entity.loading || entity.tracks.length === 0}
                onClick={handleStartMix}
                className="h-[38px] px-4 rounded-[9px] bg-white/[0.08] hover:bg-white/[0.14] text-[13px] font-[500] text-white inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-40"
              >
                <Radio
                  className="w-3.5 h-3.5"
                  style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
                />
                <span>Mix</span>
              </button>
            </div>
          </div>
        </div>

        {!entity.loading && entity.tracks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 h-[38px] w-full max-w-[360px] px-3 rounded-[9px] bg-[#141414] border border-white/[0.06]">
              <Search className="w-3.5 h-3.5 text-white/40 shrink-0" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filtrar canciones..."
                className="flex-1 bg-transparent border-0 outline-none text-[13px] text-white placeholder:text-white/35"
              />
              {filter && (
                <button
                  type="button"
                  onClick={() => setFilter('')}
                  aria-label="Limpiar filtro"
                  className="text-white/45 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-[9px] bg-[#141414] border border-white/[0.06]">
              {(
                [
                  { id: 'original', label: 'Orden original' },
                  { id: 'recent', label: 'Recientes' },
                  { id: 'alpha', label: 'A–Z' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortMode(opt.id)}
                  className={`h-[28px] px-2.5 rounded-[7px] text-[12px] font-[500] transition-colors cursor-pointer ${
                    sortMode === opt.id
                      ? 'bg-white/[0.14] text-white'
                      : 'text-white/55 hover:text-white/85'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {entity.loading ? (
          <div className="py-14 flex items-center justify-center gap-2.5 text-[13.5px] text-white/55">
            <Loader2
              className="w-4 h-4 animate-spin"
              style={{ color: 'var(--liner-accent-brand, #dcf4ca)' }}
            />
            <span>Cargando canciones...</span>
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="rounded-[14px] bg-white/[0.04] py-14 text-center text-[13.5px] text-white/45">
            {filter ? 'Ninguna canción coincide con el filtro.' : 'No se encontraron canciones para esta selección.'}
          </div>
        ) : (
          <div className="rounded-[14px] bg-white/[0.04] p-[4px] space-y-0.5">
            {filteredTracks.map((t, idx) => {
              const isRowActive = Boolean(
                currentTrack &&
                  (currentTrack.id === t.id ||
                    (t.spotifyUri && currentTrack.spotifyUri === t.spotifyUri) ||
                    (t.youtubeId && currentTrack.youtubeId === t.youtubeId) ||
                    (currentTrack.title.toLowerCase() === t.title.toLowerCase() &&
                      currentTrack.artist.toLowerCase().includes((t.artist || '').toLowerCase().slice(0, 6))))
              );
              return (
                <LinerSongRow
                  key={`${t.id}-${idx}`}
                  track={t}
                  isActive={isRowActive}
                  isPlaying={isPlaying}
                  isFavorite={favorites.some((f) => f.id === t.id)}
                  onPlay={() => void playSingleTrack(t, filteredTracks)}
                  onToggleFavorite={() => toggleFavorite(t)}
                  onAddToQueue={() => addToQueue(t)}
                  onStartMix={() => {
                    void fetchSimilarTracksForSeed({
                      youtubeId: t.youtubeId,
                      title: t.title,
                      artist: t.artist,
                    }).then((sim) => {
                      if (sim.length > 0) void playSingleTrack(sim[0], sim);
                    });
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

LinerEntityDetailView.displayName = 'LinerEntityDetailView';
export default LinerEntityDetailView;
