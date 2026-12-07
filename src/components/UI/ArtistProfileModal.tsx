import React, { useEffect, useState } from 'react';
import { Disc3, Play, User } from 'lucide-react';
import { StudioModal } from './studio/StudioModal';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { usePlayerStore } from '../../stores/playerStore';
import { catalogCacheService } from '../../services/catalogCacheService';
import type { Track } from '../../types/audio';

interface ArtistProfileModalProps {
  isOpen: boolean;
  artistName: string | null;
  onClose: () => void;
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

export const ArtistProfileModal: React.FC<ArtistProfileModalProps> = ({
  isOpen,
  artistName,
  onClose,
}) => {
  if (!isOpen || !artistName) return null;
  return <ArtistProfileContent artistName={artistName} onClose={onClose} />;
};

const ArtistProfileContent: React.FC<{ artistName: string; onClose: () => void }> = ({
  artistName,
  onClose,
}) => {
  const cleanName = artistName.split(/[,&]|feat\.|ft\./i)[0]?.trim() || artistName.trim();
  const cacheKey = `artist:profile:${cleanName.toLowerCase()}`;

  const [data, setData] = useState<ArtistProfilePayload | null>(
    () => catalogCacheService.get<ArtistProfilePayload>(cacheKey)
  );
  const [loading, setLoading] = useState(() => !catalogCacheService.get(cacheKey));
  const { loadYouTubeTrack } = useAudioPlayerActions();
  const setQueue = usePlayerStore((s) => s.setQueue);

  useEffect(() => {
    const cached = catalogCacheService.get<ArtistProfilePayload>(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`${getBackendUrl()}/api/music/artist?name=${encodeURIComponent(cleanName)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: ArtistProfilePayload | null) => {
        if (cancelled) return;
        if (payload) {
          catalogCacheService.set(cacheKey, payload, 15 * 60 * 1000);
          setData(payload);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey, cleanName]);

  const toTracks = (items: ArtistProfilePayload['topTracks']): Track[] =>
    items.map((v) => ({
      id: `yt_${v.id}`,
      youtubeId: v.id,
      title: v.title,
      artist: v.artist || cleanName,
      album: cleanName,
      duration: v.duration || 0,
      coverUrl: v.thumbnail,
      sourceType: 'youtube',
      addedAt: Date.now(),
    }));

  const handlePlayTop = (idx = 0) => {
    if (!data?.topTracks?.length) return;
    const list = toTracks(data.topTracks);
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
      title={cleanName}
      subtitle="Perfil de artista"
      maxWidth="2xl"
    >
      <div className="space-y-5">
        {/* Cabecera editorial del artista */}
        <div className="liquify-card rounded-[22px] p-4 flex flex-col sm:flex-row items-center sm:items-start gap-4 border border-white/[0.09]">
          <div className="w-24 h-24 rounded-full overflow-hidden bg-white/[0.06] border border-white/[0.14] shrink-0 flex items-center justify-center">
            {data?.avatar ? (
              <img
                src={data.avatar}
                alt={cleanName}
                decoding="async"
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-9 h-9 text-white/35" />
            )}
          </div>
          <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="font-aesthetic text-xl text-white truncate">{cleanName}</h3>
              {data && data.topTracks.length > 0 && (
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
            {loading ? (
              <div className="space-y-1.5 animate-pulse">
                <div className="h-3 w-full rounded-full bg-white/[0.09]" />
                <div className="h-3 w-4/5 rounded-full bg-white/[0.06]" />
              </div>
            ) : data?.bio ? (
              <p className="font-editorial-serif italic text-[13.5px] text-white/70 leading-relaxed line-clamp-3">
                {data.bio}
              </p>
            ) : null}
          </div>
        </div>

        {/* Top Canciones */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="font-aesthetic text-sm text-white">Canciones destacadas</span>
            <span className="font-mono tabular-nums text-[11px] text-white/50">
              {loading ? '...' : `${data?.topTracks.length || 0} pistas`}
            </span>
          </div>

          {loading ? (
            <div className="space-y-2">
              {[0, 1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-14 rounded-[18px] bg-white/[0.04] border border-white/[0.07] animate-pulse"
                />
              ))}
            </div>
          ) : (data?.topTracks.length || 0) === 0 ? (
            <div className="liquify-card rounded-[20px] p-6 text-center text-xs text-white/55">
              No se encontraron canciones para este artista.
            </div>
          ) : (
            <div className="liquify-card rounded-[20px] border border-white/[0.09] divide-y divide-white/[0.07] overflow-hidden">
              {data!.topTracks.map((t, idx) => (
                <button
                  key={`${t.id}_${idx}`}
                  type="button"
                  onClick={() => handlePlayTop(idx)}
                  className="cv-track-row w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.06] transition-colors cursor-pointer group"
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

        {/* Álbumes / Sesiones */}
        {!loading && data && data.albums.length > 0 && (
          <div className="space-y-2">
            <span className="font-aesthetic text-sm text-white px-1 block">
              Álbumes y sesiones
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {data.albums.map((alb, idx) => (
                <button
                  key={`alb_${alb.id}_${idx}`}
                  type="button"
                  onClick={() => {
                    void loadYouTubeTrack(alb.id, {
                      title: alb.title,
                      artist: alb.artist || cleanName,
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
    </StudioModal>
  );
};

export default ArtistProfileModal;
