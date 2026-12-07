import React, { useEffect, useState } from 'react';
import { Disc3, Info, Play, User } from 'lucide-react';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { usePlayerStore } from '../../stores/playerStore';
import { catalogCacheService } from '../../services/catalogCacheService';
import type { Track } from '../../types/audio';

export type TrackDetailsTab = 'credits' | 'artist';

interface TrackDetailsModalProps {
  track: Track | null;
  initialTab: TrackDetailsTab;
  onClose: () => void;
}

interface CreditsData {
  found: boolean;
  title?: string;
  artist?: string;
  performers?: string[];
  album?: string;
  releaseDate?: string;
  country?: string;
  label?: string;
  genres?: string[];
  isrc?: string;
}

interface ArtistProfilePayload {
  name: string;
  bio: string;
  avatar: string;
  topTracks: { id: string; title: string; artist: string; duration: number; thumbnail: string }[];
  albums: { id: string; title: string; artist: string; duration: number; thumbnail: string }[];
}

function getBackendUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * TrackDetailsModal — Apartado unificado Liquid Glass para Créditos de la Pista y Página del Artista.
 */
export const TrackDetailsModal: React.FC<TrackDetailsModalProps> = ({
  track,
  initialTab,
  onClose,
}) => {
  if (!track) return null;
  return <TrackDetailsContent track={track} initialTab={initialTab} onClose={onClose} />;
};

const TrackDetailsContent: React.FC<{
  track: Track;
  initialTab: TrackDetailsTab;
  onClose: () => void;
}> = ({ track, initialTab, onClose }) => {
  const [tab, setTab] = useState<TrackDetailsTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, track.id]);

  const cleanArtist =
    (track.artist || '').split(/[,&]|feat\.|ft\./i)[0]?.trim() || track.artist || '';

  const creditsKey = `track:credits:${(track.artist || '').toLowerCase()}::${(track.title || '').toLowerCase()}`;
  const artistKey = `artist:profile:${cleanArtist.toLowerCase()}`;

  const [credits, setCredits] = useState<CreditsData | null>(
    () => catalogCacheService.get<CreditsData>(creditsKey)
  );
  const [loadingCredits, setLoadingCredits] = useState(() => !catalogCacheService.get(creditsKey));

  const [artistData, setArtistData] = useState<ArtistProfilePayload | null>(
    () => catalogCacheService.get<ArtistProfilePayload>(artistKey)
  );
  const [loadingArtist, setLoadingArtist] = useState(() => !catalogCacheService.get(artistKey));

  const { loadYouTubeTrack } = useAudioPlayerActions();
  const setQueue = usePlayerStore((s) => s.setQueue);

  // Cargar créditos
  useEffect(() => {
    const cached = catalogCacheService.get<CreditsData>(creditsKey);
    if (cached) {
      setCredits(cached);
      setLoadingCredits(false);
      return;
    }
    const ctrl = new AbortController();
    setLoadingCredits(true);
    fetch(
      `${getBackendUrl()}/api/music/credits?artist=${encodeURIComponent(track.artist || '')}&title=${encodeURIComponent(track.title || '')}`,
      { signal: ctrl.signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!ctrl.signal.aborted) {
          const payload = res || { found: false };
          catalogCacheService.set(creditsKey, payload, 20 * 60 * 1000);
          setCredits(payload);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setCredits({ found: false });
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingCredits(false);
      });
    return () => ctrl.abort();
  }, [creditsKey, track.artist, track.title]);

  // Cargar perfil del artista bajo demanda
  useEffect(() => {
    if (tab !== 'artist' || !cleanArtist) return;
    const cached = catalogCacheService.get<ArtistProfilePayload>(artistKey);
    if (cached) {
      setArtistData(cached);
      setLoadingArtist(false);
      return;
    }
    let cancelled = false;
    setLoadingArtist(true);
    fetch(`${getBackendUrl()}/api/music/artist?name=${encodeURIComponent(cleanArtist)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: ArtistProfilePayload | null) => {
        if (cancelled) return;
        if (payload) {
          catalogCacheService.set(artistKey, payload, 15 * 60 * 1000);
          setArtistData(payload);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingArtist(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, artistKey, cleanArtist]);

  const performersText =
    credits?.performers && credits.performers.length > 0 ? credits.performers.join(', ') : track.artist;

  const handlePlayTop = (idx = 0) => {
    if (!artistData?.topTracks?.length) return;
    const list: Track[] = artistData.topTracks.map((v) => ({
      id: `yt_${v.id}`,
      youtubeId: v.id,
      title: v.title,
      artist: v.artist || cleanArtist,
      album: cleanArtist,
      duration: v.duration || 0,
      coverUrl: v.thumbnail,
      sourceType: 'youtube',
      addedAt: Date.now(),
    }));
    const chosen = list[idx] || list[0];
    if (!chosen?.youtubeId) return;
    setQueue(list, idx);
    void loadYouTubeTrack(chosen.youtubeId, {
      title: chosen.title,
      artist: chosen.artist,
      thumbnail: chosen.coverUrl,
    });
    onClose();
  };

  return (
    <StudioModal
      isOpen={true}
      onClose={onClose}
      title={tab === 'credits' ? 'Ficha y Créditos' : cleanArtist || 'Artista'}
      subtitle={tab === 'credits' ? track.title : 'Biografía, canciones destacadas y álbumes'}
      icon={tab === 'credits' ? <Info className="w-4 h-4" /> : <User className="w-4 h-4" />}
      maxWidth="2xl"
    >
      <div className="space-y-5 text-white">
        {/* Selector de apartado: Créditos · Artista */}
        <IOSSegmentedControl
          options={[
            { id: 'credits' as const, label: 'Créditos', icon: Info },
            { id: 'artist' as const, label: 'Artista', icon: User },
          ]}
          value={tab}
          onChange={setTab}
          layoutId="track-details-tabs"
          ariaLabel="Secciones de la ficha musical"
          className="w-full"
        />

        {tab === 'credits' ? (
          <div className="space-y-5">
            {/* Cabecera editorial con portada y fondo difuminado */}
            <div className="relative overflow-hidden rounded-[22px] border border-white/[0.10] bg-white/[0.03] p-4 flex items-center gap-4">
              {track.coverUrl && (
                <img
                  src={track.coverUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-125 pointer-events-none"
                />
              )}
              <div className="relative z-10 w-16 h-16 rounded-2xl overflow-hidden bg-white/[0.08] border border-white/[0.15] shrink-0 flex items-center justify-center shadow-lg">
                {track.coverUrl ? (
                  <img
                    src={track.coverUrl}
                    alt={track.title}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Disc3 className="w-7 h-7 text-white/45" />
                )}
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <h3 className="font-aesthetic text-lg font-semibold text-white leading-tight truncate">
                  {track.title}
                </h3>
                {performersText && (
                  <button
                    type="button"
                    onClick={() => setTab('artist')}
                    className="font-editorial-serif italic text-[15px] text-white/70 hover:text-white truncate mt-0.5 block max-w-full text-left cursor-pointer hover:underline decoration-white/35 underline-offset-2"
                  >
                    {performersText}
                  </button>
                )}
                {credits?.releaseDate && (
                  <span className="inline-block mt-1.5 px-2.5 py-0.5 rounded-full ios-glass-tile text-[10px] font-mono tabular-nums text-white/80">
                    {credits.releaseDate}
                  </span>
                )}
              </div>
            </div>

            {loadingCredits ? (
              <div className="space-y-2.5 animate-pulse">
                {[0, 1, 2, 3].map((n) => (
                  <div key={n} className="h-9 rounded-[14px] bg-white/[0.04]" />
                ))}
              </div>
            ) : (
              <>
                <dl className="liquify-card rounded-[20px] px-4 border border-white/[0.09] divide-y divide-white/[0.08] text-xs">
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/55 shrink-0">Intérpretes</dt>
                    <dd className="font-medium text-white text-right truncate">
                      {performersText || '—'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/55 shrink-0">Álbum</dt>
                    <dd className="font-medium text-white/90 text-right truncate">
                      {credits?.album || track.album || 'Sencillo'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/55 shrink-0">Lanzamiento</dt>
                    <dd className="font-mono font-semibold tabular-nums text-white">
                      {credits?.releaseDate || 'No disponible'}
                    </dd>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <dt className="text-white/55 shrink-0">ISRC / Región</dt>
                    <dd className="font-mono tabular-nums text-white/80">
                      {credits?.isrc || credits?.country || 'Global'}
                    </dd>
                  </div>
                  {credits?.label && (
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-white/55 shrink-0">Discográfica</dt>
                      <dd className="text-white/80 text-right truncate max-w-[65%]">
                        {credits.label}
                      </dd>
                    </div>
                  )}
                  {(track.bpm || track.camelotKey) && (
                    <div className="py-3 flex items-center justify-between gap-4">
                      <dt className="text-white/55 shrink-0">Tempo / Tonalidad</dt>
                      <dd className="font-mono tabular-nums text-white/85">
                        {[
                          track.bpm ? `${Math.round(track.bpm)} BPM` : null,
                          track.camelotKey || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                </dl>

                {credits?.genres && credits.genres.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-white/45 px-1">
                      Géneros y etiquetas
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {credits.genres.map((g) => (
                        <span
                          key={g}
                          className="px-3 py-1 rounded-full ios-glass-tile text-[11px] text-white/85 capitalize"
                        >
                          {g}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {/* Cabecera editorial del artista */}
            <div className="liquify-card rounded-[22px] p-4 flex flex-col sm:flex-row items-center sm:items-start gap-4 border border-white/[0.09]">
              <div className="w-20 h-20 rounded-full overflow-hidden bg-white/[0.06] border border-white/[0.14] shrink-0 flex items-center justify-center">
                {artistData?.avatar ? (
                  <img
                    src={artistData.avatar}
                    alt={cleanArtist}
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-8 h-8 text-white/35" />
                )}
              </div>
              <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <h3 className="font-aesthetic text-xl text-white truncate">{cleanArtist}</h3>
                  {artistData && artistData.topTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handlePlayTop(0)}
                      className="h-8 px-4 rounded-full ios-pill-active text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Reproducir Top</span>
                    </button>
                  )}
                </div>
                {loadingArtist ? (
                  <div className="space-y-1.5 animate-pulse">
                    <div className="h-3 w-full rounded-full bg-white/[0.09]" />
                    <div className="h-3 w-4/5 rounded-full bg-white/[0.06]" />
                  </div>
                ) : artistData?.bio ? (
                  <p className="font-editorial-serif italic text-[13.5px] text-white/70 leading-relaxed line-clamp-3">
                    {artistData.bio}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Canciones destacadas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="font-aesthetic text-sm text-white">Canciones destacadas</span>
                <span className="font-mono tabular-nums text-[11px] text-white/50">
                  {loadingArtist ? '...' : `${artistData?.topTracks.length || 0} pistas`}
                </span>
              </div>

              {loadingArtist ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-14 rounded-[18px] bg-white/[0.04] border border-white/[0.07] animate-pulse"
                    />
                  ))}
                </div>
              ) : (artistData?.topTracks.length || 0) === 0 ? (
                <div className="liquify-card rounded-[20px] p-6 text-center text-xs text-white/55">
                  No se encontraron canciones para este artista.
                </div>
              ) : (
                <div className="liquify-card rounded-[20px] border border-white/[0.09] divide-y divide-white/[0.07] overflow-hidden">
                  {artistData!.topTracks.map((t, idx) => (
                    <button
                      key={`${t.id}_${idx}`}
                      type="button"
                      onClick={() => handlePlayTop(idx)}
                      className="cv-track-row w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <span className="w-5 text-[11px] font-mono tabular-nums text-white/40 text-right shrink-0">
                        {idx + 1}
                      </span>
                      <div className="w-10 h-10 rounded-xl overflow-hidden bg-white/[0.06] shrink-0">
                        {t.thumbnail ? (
                          <img
                            src={t.thumbnail}
                            alt={t.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Disc3 className="w-4 h-4 text-white/30" />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-aesthetic text-[13px] text-white truncate">{t.title}</p>
                        <p className="font-editorial-serif italic text-[12px] text-white/55 truncate">
                          {t.artist}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-white/45 shrink-0">
                        {formatClock(t.duration)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Álbumes y sesiones */}
            {!loadingArtist && artistData && artistData.albums.length > 0 && (
              <div className="space-y-2">
                <span className="font-aesthetic text-sm text-white px-1 block">
                  Álbumes y sesiones
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {artistData.albums.map((alb, idx) => (
                    <button
                      key={`alb_${alb.id}_${idx}`}
                      type="button"
                      onClick={() => {
                        void loadYouTubeTrack(alb.id, {
                          title: alb.title,
                          artist: alb.artist || cleanArtist,
                          thumbnail: alb.thumbnail,
                        });
                        onClose();
                      }}
                      className="liquify-card rounded-[18px] p-2.5 text-left border border-white/[0.08] hover:border-white/[0.2] transition-colors cursor-pointer space-y-2"
                    >
                      <div className="w-full aspect-square rounded-xl overflow-hidden bg-white/[0.05]">
                        {alb.thumbnail ? (
                          <img
                            src={alb.thumbnail}
                            alt={alb.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <Disc3 className="w-6 h-6 text-white/30" />
                          </div>
                        )}
                      </div>
                      <p className="font-aesthetic text-xs text-white truncate">{alb.title}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <StudioButton variant="primary" size="sm" onClick={onClose}>
            Listo
          </StudioButton>
        </div>
      </div>
    </StudioModal>
  );
};

export default TrackDetailsModal;
