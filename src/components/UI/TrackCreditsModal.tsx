import React, { useEffect, useState } from 'react';
import { Disc3, Info, Loader2 } from 'lucide-react';
import type { Track } from '../../types/audio';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';

interface CreditsData {
  found: boolean;
  title?: string;
  artist?: string;
  performers?: string[];
  album?: string;
  releaseDate?: string;
  country?: string;
  genres?: string[];
  isrc?: string;
}

interface TrackCreditsModalProps {
  track: Track | null;
  onClose: () => void;
}

export const TrackCreditsModal: React.FC<TrackCreditsModalProps> = ({ track, onClose }) => {
  const [data, setData] = useState<CreditsData | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const backendUrl =
      (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
      (typeof window !== 'undefined'
        ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
        : 'http://localhost:4000');
    fetch(
      `${backendUrl}/api/music/credits?artist=${encodeURIComponent(track.artist || '')}&title=${encodeURIComponent(track.title || '')}`,
      { signal: ctrl.signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!ctrl.signal.aborted) setData(res || { found: false });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setData({ found: false });
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [track]);

  if (!track) return null;

  const performersText =
    data?.performers && data.performers.length > 0 ? data.performers.join(', ') : track.artist;

  return (
    <StudioModal
      isOpen={Boolean(track)}
      onClose={onClose}
      title="Créditos de la Pista"
      subtitle="Metadatos, fecha de lanzamiento y ficha musical"
      icon={<Info className="w-4 h-4" />}
      maxWidth="md"
    >
      <div className="space-y-5 text-white">
        {/* Cabecera editorial con portada y fondo difuminado */}
        <div className="relative overflow-hidden rounded-[22px] border border-white/[0.10] bg-white/[0.03] p-4 flex items-center gap-4">
          {track.coverUrl && (
            <img
              src={track.coverUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-20 blur-2xl scale-125 pointer-events-none"
            />
          )}
          <div className="relative z-10 w-16 h-16 rounded-2xl overflow-hidden bg-white/[0.08] border border-white/[0.15] shrink-0 flex items-center justify-center shadow-lg">
            {track.coverUrl ? (
              <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
            ) : (
              <Disc3 className="w-7 h-7 text-white/45" />
            )}
          </div>
          <div className="relative z-10 min-w-0 flex-1">
            <h3 className="font-aesthetic text-lg font-semibold text-white leading-tight truncate">
              {track.title}
            </h3>
            <p className="font-editorial-serif italic text-[15px] text-white/70 truncate mt-0.5">
              {performersText}
            </p>
            {data?.releaseDate && (
              <span className="inline-block mt-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.09] border border-white/[0.12] text-[10px] font-mono text-white/80">
                {data.releaseDate}
              </span>
            )}
          </div>
        </div>

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2.5 text-xs text-white/65">
            <Loader2 className="w-4 h-4 animate-spin text-white/80" />
            <span>Consultando ficha y fecha de lanzamiento...</span>
          </div>
        ) : (
          <>
            {/* Tabla hairline idéntica a SessionStatsModal */}
            <dl className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-white/55 shrink-0">Intérpretes</dt>
                <dd className="font-medium text-white text-right truncate">{performersText}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-white/55 shrink-0">Álbum</dt>
                <dd className="font-medium text-white/90 text-right truncate">
                  {data?.album || track.album || 'Sencillo / Stream'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-white/55 shrink-0">Fecha de lanzamiento</dt>
                <dd className="font-mono font-semibold tabular-nums text-white">
                  {data?.releaseDate || 'No disponible'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-white/55 shrink-0">ISRC / Región</dt>
                <dd className="font-mono text-white/80">{data?.isrc || data?.country || 'Global'}</dd>
              </div>
            </dl>

            {data?.genres && data.genres.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                  Géneros y etiquetas
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {data.genres.map((g) => (
                    <span
                      key={g}
                      className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/[0.10] text-[11px] text-white/85 capitalize"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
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

export default TrackCreditsModal;
