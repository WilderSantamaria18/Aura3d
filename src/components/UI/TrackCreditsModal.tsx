import React, { useEffect, useState } from 'react';
import { Calendar, Disc3, Globe, Info, Loader2, Music, Tag, X } from 'lucide-react';
import type { Track } from '../../types/audio';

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

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center p-0 sm:p-5 bg-black/55 backdrop-blur-sm pointer-events-auto select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Créditos de la canción"
    >
      <div className="w-full max-w-[440px] ios-glass-chrome liquify-refract rounded-t-[28px] sm:rounded-[28px] p-5 space-y-4 shadow-[0_32px_80px_rgba(0,0,0,0.88)] border border-white/[0.16]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-cyan-300 shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-aesthetic text-base text-white truncate">{track.title}</h2>
              <p className="text-[11px] text-white/55 truncate">Créditos y fecha de lanzamiento</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/[0.12] text-white/75 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Cerrar créditos"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/70">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
            <span>Consultando créditos musicales...</span>
          </div>
        ) : (
          <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 space-y-3 text-xs">
            <div className="flex items-start gap-2.5">
              <Music className="w-4 h-4 text-white/50 mt-0.5 shrink-0" />
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-white/45">Intérpretes</p>
                <p className="text-white font-semibold mt-0.5">
                  {data?.performers && data.performers.length > 0 ? data.performers.join(', ') : track.artist}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-2 border-t border-white/[0.06]">
              <Disc3 className="w-4 h-4 text-white/50 mt-0.5 shrink-0" />
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-white/45">Álbum / Lanzamiento</p>
                <p className="text-white/90 mt-0.5">{data?.album || track.album || 'Sencillo / Stream'}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-white/[0.06]">
              <div className="flex items-start gap-2">
                <Calendar className="w-4 h-4 text-cyan-300/80 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-white/45">Fecha</p>
                  <p className="text-white font-mono mt-0.5">{data?.releaseDate || 'No disponible'}</p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Globe className="w-4 h-4 text-white/50 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-white/45">Región / ISRC</p>
                  <p className="text-white/85 font-mono mt-0.5 truncate">
                    {data?.isrc || data?.country || 'Global'}
                  </p>
                </div>
              </div>
            </div>

            {data?.genres && data.genres.length > 0 && (
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <p className="text-[10px] font-mono uppercase tracking-wider text-white/45 flex items-center gap-1">
                  <Tag className="w-3 h-3" /> Géneros y etiquetas
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {data.genres.map((g) => (
                    <span
                      key={g}
                      className="px-2.5 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.10] text-[10.5px] text-white/85 capitalize"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default TrackCreditsModal;
