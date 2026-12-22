import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { spotifyFetch, useSpotifyActions } from '../../hooks/useSpotifyPlayer';
import type { Track } from '../../types/audio';

export type WrappedTimeRange = 'short_term' | 'medium_term' | 'long_term';

interface WrappedArtist {
  id: string;
  name: string;
  coverUrl: string;
  genres: string[];
  popularity: number;
  spotifyUri: string;
}

interface WrappedData {
  range: WrappedTimeRange;
  year: number;
  needsTopScope: boolean;
  user: {
    displayName: string;
    avatarUrl: string;
  };
  stats: {
    estimatedMinutes: number;
    uniqueArtists: number;
    tracksAnalyzed: number;
    peakHourLabel: string;
  };
  aura: {
    title: string;
    subtitle: string;
    colors: [string, string, string] | string[];
  };
  topArtists: WrappedArtist[];
  topTracks: Track[];
  topGenres: Array<{ name: string; percent: number }>;
}

interface SpotifyWrappedModalProps {
  open: boolean;
  onClose: () => void;
}

const SLIDE_COUNT = 6;
const SLIDE_DURATION_MS = 7500;

const RANGE_LABELS: Record<WrappedTimeRange, string> = {
  short_term: 'Último mes',
  medium_term: 'Últimos 6 meses',
  long_term: 'Todo el año',
};

function fmtDur(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * SpotifyWrappedModal — Experiencia interactiva de historias estilo Square / Spotify Wrapped:
 * 6 slides animados con barras de progreso superiores, Liquid Glass, reproducción directa en Aura Studio
 * y exportación de tarjeta resumen PNG en 1 clic.
 */
export const SpotifyWrappedModal: React.FC<SpotifyWrappedModalProps> = ({ open, onClose }) => {
  const [range, setRange] = useState<WrappedTimeRange>('medium_term');
  const [data, setData] = useState<WrappedData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { playUri, connectSpotify } = useSpotifyActions();
  const slideStartedAtRef = useRef<number>(Date.now());
  const elapsedBeforePauseRef = useRef<number>(0);

  const loadWrapped = useCallback(async (targetRange: WrappedTimeRange) => {
    setLoading(true);
    setError(null);
    try {
      const res = await spotifyFetch(`/wrapped?range=${targetRange}`, undefined, { bypassBackoff: true });
      if (!res.ok) {
        setError('No se pudo cargar tu Spotify Wrapped. Verifica tu conexión con Spotify.');
        return;
      }
      const json = (await res.json()) as WrappedData;
      setData(json);
      setSlide(0);
      setProgressPct(0);
      elapsedBeforePauseRef.current = 0;
      slideStartedAtRef.current = Date.now();
    } catch {
      setError('No se pudo conectar con el servidor para generar tu Wrapped.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadWrapped(range);
  }, [open, range, loadWrapped]);

  const goToSlide = useCallback((nextIdx: number) => {
    const clamped = Math.max(0, Math.min(SLIDE_COUNT - 1, nextIdx));
    setSlide(clamped);
    setProgressPct(0);
    elapsedBeforePauseRef.current = 0;
    slideStartedAtRef.current = Date.now();
  }, []);

  // Auto-avance suave estilo Stories (pausable)
  useEffect(() => {
    if (!open || !data || loading || paused) return;
    slideStartedAtRef.current = Date.now() - elapsedBeforePauseRef.current;
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - slideStartedAtRef.current;
      const pct = Math.min(100, (elapsed / SLIDE_DURATION_MS) * 100);
      setProgressPct(pct);
      if (elapsed >= SLIDE_DURATION_MS) {
        if (slide < SLIDE_COUNT - 1) {
          goToSlide(slide + 1);
        } else {
          setPaused(true);
          setProgressPct(100);
        }
      }
    }, 60);
    return () => {
      elapsedBeforePauseRef.current = Math.min(SLIDE_DURATION_MS, Date.now() - slideStartedAtRef.current);
      window.clearInterval(timer);
    };
  }, [open, data, loading, paused, slide, goToSlide]);

  // Atajos de teclado (←, →, Espacio, Esc)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        goToSlide(slide + 1);
      } else if (e.key === 'ArrowLeft') {
        goToSlide(slide - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, slide, goToSlide]);

  const handlePlayWrappedTrack = (track: Track) => {
    if (!track.spotifyUri) return;
    const uris = (data?.topTracks || [])
      .map((t) => t.spotifyUri)
      .filter((u): u is string => Boolean(u && u.startsWith('spotify:track:')));
    void playUri(track.spotifyUri, null, uris, { track });
  };

  const handleDownloadSummaryPng = async () => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const [c1, c2, c3] = data.aura.colors;
      const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
      bg.addColorStop(0, '#090b10');
      bg.addColorStop(0.35, c1 || '#1db954');
      bg.addColorStop(0.7, c3 || '#7c3aed');
      bg.addColorStop(1, '#090b10');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1920);

      // Velo oscuro editorial
      ctx.fillStyle = 'rgba(7, 9, 14, 0.72)';
      ctx.fillRect(0, 0, 1080, 1920);

      // Cabecera
      ctx.fillStyle = c2 || '#00f2fe';
      ctx.font = '700 32px Inter, system-ui, sans-serif';
      ctx.fillText(`AURALIS STUDIO · SPOTIFY WRAPPED ${data.year}`, 80, 130);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 72px Inter, system-ui, sans-serif';
      ctx.fillText(data.user.displayName.slice(0, 22), 80, 220);

      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = '500 32px Inter, system-ui, sans-serif';
      ctx.fillText(`${RANGE_LABELS[data.range]} · ${data.aura.title}`, 80, 275);

      // Top 5 Artistas
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.font = '700 26px Inter, system-ui, sans-serif';
      ctx.fillText('TOP ARTISTAS', 80, 390);
      data.topArtists.slice(0, 5).forEach((art, idx) => {
        ctx.fillStyle = idx === 0 ? (c1 || '#1db954') : '#ffffff';
        ctx.font = idx === 0 ? '800 44px Inter, system-ui, sans-serif' : '600 36px Inter, system-ui, sans-serif';
        ctx.fillText(`${idx + 1}. ${art.name.slice(0, 28)}`, 80, 455 + idx * 66);
      });

      // Top 5 Canciones
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.font = '700 26px Inter, system-ui, sans-serif';
      ctx.fillText('TOP CANCIONES', 80, 860);
      data.topTracks.slice(0, 5).forEach((tr, idx) => {
        ctx.fillStyle = idx === 0 ? (c2 || '#00f2fe') : '#ffffff';
        ctx.font = idx === 0 ? '800 40px Inter, system-ui, sans-serif' : '600 34px Inter, system-ui, sans-serif';
        ctx.fillText(`${idx + 1}. ${tr.title.slice(0, 30)}`, 80, 922 + idx * 82);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '400 26px Inter, system-ui, sans-serif';
        ctx.fillText(`    ${tr.artist.slice(0, 36)}`, 80, 956 + idx * 82);
      });

      // Métricas inferiores
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(80, 1410, 920, 240);
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '700 24px Inter, system-ui, sans-serif';
      ctx.fillText('MINUTOS ESTIMADOS', 120, 1475);
      ctx.fillText('GÉNERO PRINCIPAL', 560, 1475);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 62px Inter, system-ui, sans-serif';
      ctx.fillText(data.stats.estimatedMinutes.toLocaleString('es-ES'), 120, 1560);
      ctx.font = '800 44px Inter, system-ui, sans-serif';
      ctx.fillText((data.topGenres[0]?.name || data.aura.title).slice(0, 18), 560, 1552);

      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '500 26px Inter, system-ui, sans-serif';
      ctx.fillText('Auralis Studio · Powered by Spotify', 80, 1810);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `Auralis-Spotify-Wrapped-${data.year}.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const auraC1 = data?.aura.colors[0] || '#1db954';
  const auraC2 = data?.aura.colors[1] || '#00f2fe';
  const auraC3 = data?.aura.colors[2] || '#7c3aed';
  const topArtist = data?.topArtists[0] || null;
  const topTrack = data?.topTracks[0] || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Spotify Wrapped en Auralis Studio"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 backdrop-blur-2xl p-3 sm:p-6 select-none pointer-events-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[460px] h-[min(820px,92vh)] rounded-[28px] overflow-hidden border border-white/15 shadow-[0_32px_90px_-16px_rgba(0,0,0,0.95)] flex flex-col text-white"
        style={{
          background: `radial-gradient(circle at 20% 15%, ${auraC1}55 0%, transparent 52%), radial-gradient(circle at 82% 80%, ${auraC3}55 0%, transparent 56%), radial-gradient(circle at 75% 22%, ${auraC2}33 0%, transparent 48%), #090b10`,
        }}
      >
        {/* Barras de progreso de Stories en el borde superior */}
        <div className="relative z-20 px-4 pt-3.5 pb-2 flex items-center gap-1.5">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => {
            const fill = i < slide ? 100 : i === slide ? progressPct : 0;
            return (
              <button
                key={i}
                type="button"
                aria-label={`Ir a historia ${i + 1}`}
                onClick={() => goToSlide(i)}
                className="flex-1 h-[3.5px] rounded-full bg-white/25 overflow-hidden cursor-pointer border-0 p-0"
              >
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-75"
                  style={{ width: `${fill}%` }}
                />
              </button>
            );
          })}
        </div>

        {/* Cabecera: selector de periodo + Pausa/Play + Cerrar */}
        <div className="relative z-20 px-4 pb-2 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-full bg-black/35 backdrop-blur-md border border-white/10 p-0.5">
            {(['short_term', 'medium_term', 'long_term'] as WrappedTimeRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-[600] cursor-pointer transition-colors ${
                  range === r ? 'bg-white text-black' : 'text-white/70 hover:text-white'
                }`}
              >
                {r === 'short_term' ? '1M' : r === 'medium_term' ? '6M' : 'Año'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Reanudar historias' : 'Pausar historias'}
              className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/85 hover:text-white cursor-pointer"
            >
              {paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Wrapped"
              className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/10 flex items-center justify-center text-white/85 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Aviso no intrusivo si falta permiso user-top-read */}
        {data?.needsTopScope && (
          <div className="relative z-20 mx-4 mb-1 px-3 py-1.5 rounded-[12px] bg-black/45 border border-white/15 flex items-center justify-between gap-2 text-[11.5px]">
            <span className="text-white/80 truncate">Mostrando historial reciente</span>
            <button
              type="button"
              onClick={() => void connectSpotify()}
              className="shrink-0 text-[#1ed760] font-[600] hover:underline cursor-pointer bg-transparent border-0 p-0"
            >
              Reconectar Top oficial
            </button>
          </div>
        )}

        {/* Contenido principal de cada slide */}
        <div className="relative z-10 flex-1 min-h-0 px-6 py-4 flex flex-col justify-center overflow-y-auto">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-white/75">
              <Loader2 className="w-8 h-8 animate-spin text-[#1ed760]" />
              <p className="text-[14px] font-[500]">Preparando tu Spotify Wrapped...</p>
            </div>
          ) : error || !data ? (
            <div className="flex flex-col items-center justify-center gap-4 text-center py-12">
              <p className="text-[14px] text-white/75">{error || 'Sin datos disponibles'}</p>
              <button
                type="button"
                onClick={() => void loadWrapped(range)}
                className="h-9 px-4 rounded-full bg-white text-black text-[13px] font-[600] inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar</span>
              </button>
            </div>
          ) : slide === 0 ? (
            /* SLIDE 1: INTRO */
            <div className="flex flex-col items-center text-center space-y-5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11.5px] font-[600] tracking-wide uppercase">
                <Sparkles className="w-3.5 h-3.5 text-[#1ed760]" />
                <span>Spotify Wrapped · {RANGE_LABELS[data.range]}</span>
              </div>
              {data.user.avatarUrl ? (
                <img
                  src={data.user.avatarUrl}
                  alt={data.user.displayName}
                  referrerPolicy="no-referrer"
                  className="w-24 h-24 rounded-full object-cover border-2 border-white/25 shadow-2xl"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-white/10 border border-white/20 flex items-center justify-center">
                  <UserRound className="w-10 h-10 text-white/70" />
                </div>
              )}
              <div>
                <h1 className="m-0 text-[34px] font-[800] tracking-tight leading-[1.08]">
                  Hola, {data.user.displayName}
                </h1>
                <p className="mt-2 text-[14.5px] text-white/72">
                  Así sonó tu música en Auralis Studio durante {RANGE_LABELS[data.range].toLowerCase()}.
                </p>
              </div>
              <div className="w-full grid grid-cols-2 gap-3 pt-2">
                <div className="rounded-[18px] bg-white/[0.08] backdrop-blur-xl border border-white/12 p-4">
                  <div className="text-[28px] font-[800] tabular-nums" style={{ color: auraC2 }}>
                    {data.stats.estimatedMinutes.toLocaleString('es-ES')}
                  </div>
                  <div className="text-[11.5px] text-white/65 mt-0.5">minutos estimados</div>
                </div>
                <div className="rounded-[18px] bg-white/[0.08] backdrop-blur-xl border border-white/12 p-4">
                  <div className="text-[28px] font-[800] tabular-nums" style={{ color: auraC1 }}>
                    {data.stats.uniqueArtists}
                  </div>
                  <div className="text-[11.5px] text-white/65 mt-0.5">artistas escuchados</div>
                </div>
              </div>
            </div>
          ) : slide === 1 ? (
            /* SLIDE 2: TU ARTISTA #1 + PODIO */
            <div className="flex flex-col items-center text-center space-y-5">
              <div className="text-[12px] font-[700] uppercase tracking-[0.14em] text-white/65">
                Tu Artista #1
              </div>
              {topArtist?.coverUrl ? (
                <img
                  src={topArtist.coverUrl}
                  alt={topArtist.name}
                  referrerPolicy="no-referrer"
                  className="w-44 h-44 rounded-full object-cover border-2 border-white/25 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.85)]"
                />
              ) : (
                <div className="w-44 h-44 rounded-full bg-white/10 flex items-center justify-center">
                  <UserRound className="w-16 h-16 text-white/40" />
                </div>
              )}
              <div>
                <h2 className="m-0 text-[32px] font-[800] tracking-tight leading-tight">
                  {topArtist?.name || 'Sin artista aún'}
                </h2>
                {topArtist?.genres && topArtist.genres.length > 0 && (
                  <div className="mt-2 flex flex-wrap justify-center gap-1.5">
                    {topArtist.genres.map((g) => (
                      <span
                        key={g}
                        className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-[500] text-white/80 capitalize"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {data.topArtists.length > 1 && (
                <div className="w-full rounded-[18px] bg-black/35 backdrop-blur-xl border border-white/10 p-3 space-y-2 text-left">
                  {data.topArtists.slice(1, 5).map((art, idx) => (
                    <div key={art.id} className="flex items-center gap-3">
                      <span className="w-5 text-[12px] font-mono text-white/50 text-right">#{idx + 2}</span>
                      {art.coverUrl ? (
                        <img src={art.coverUrl} alt="" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full object-cover" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-white/10" />
                      )}
                      <span className="text-[13.5px] font-[600] truncate">{art.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : slide === 2 ? (
            /* SLIDE 3: TU CANCIÓN #1 (CON PLAY EN VIVO) */
            <div className="flex flex-col items-center text-center space-y-5">
              <div className="text-[12px] font-[700] uppercase tracking-[0.14em] text-white/65">
                Tu Canción Más Escuchada
              </div>
              <div className="relative">
                {topTrack?.coverUrl ? (
                  <img
                    src={topTrack.coverUrl}
                    alt={topTrack.title}
                    referrerPolicy="no-referrer"
                    className="w-56 h-56 rounded-[22px] object-cover border border-white/20 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.9)]"
                  />
                ) : (
                  <div className="w-56 h-56 rounded-[22px] bg-white/10 flex items-center justify-center">
                    <Music2 className="w-16 h-16 text-white/40" />
                  </div>
                )}
              </div>
              <div className="max-w-full">
                <h2 className="m-0 text-[28px] font-[800] tracking-tight leading-tight line-clamp-2">
                  {topTrack?.title || 'Sin canción aún'}
                </h2>
                <p className="mt-1.5 text-[15px] text-white/70 truncate">
                  {topTrack?.artist || ''}
                </p>
              </div>
              {topTrack?.spotifyUri && (
                <button
                  type="button"
                  onClick={() => handlePlayWrappedTrack(topTrack)}
                  className="h-11 px-6 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black font-[700] text-[14px] inline-flex items-center gap-2 cursor-pointer shadow-lg transition-transform active:scale-95"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Reproducir ahora</span>
                </button>
              )}
            </div>
          ) : slide === 3 ? (
            /* SLIDE 4: TOP 5 CANCIONES */
            <div className="flex flex-col space-y-4">
              <div className="text-center">
                <div className="text-[12px] font-[700] uppercase tracking-[0.14em] text-white/65">
                  Tu Banda Sonora
                </div>
                <h2 className="m-0 mt-1 text-[26px] font-[800] tracking-tight">Top 5 Canciones</h2>
              </div>
              <div className="space-y-2">
                {data.topTracks.slice(0, 5).map((tr, idx) => (
                  <button
                    key={tr.spotifyUri || tr.id}
                    type="button"
                    onClick={() => handlePlayWrappedTrack(tr)}
                    className="w-full flex items-center gap-3 p-2.5 rounded-[16px] bg-black/35 hover:bg-white/15 backdrop-blur-xl border border-white/10 text-left cursor-pointer transition-colors"
                  >
                    <span
                      className="w-6 text-center text-[15px] font-[800] tabular-nums shrink-0"
                      style={{ color: idx === 0 ? auraC1 : 'rgba(255,255,255,0.6)' }}
                    >
                      {idx + 1}
                    </span>
                    {tr.coverUrl ? (
                      <img src={tr.coverUrl} alt="" referrerPolicy="no-referrer" className="w-11 h-11 rounded-[9px] object-cover shrink-0" />
                    ) : (
                      <div className="w-11 h-11 rounded-[9px] bg-white/10 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-[600] text-white truncate">{tr.title}</div>
                      <div className="text-[12px] text-white/60 truncate">{tr.artist}</div>
                    </div>
                    <span className="text-[11.5px] font-mono text-white/45 shrink-0">
                      {fmtDur(tr.duration)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : slide === 4 ? (
            /* SLIDE 5: AURA MUSICAL Y GÉNEROS */
            <div className="flex flex-col items-center text-center space-y-5">
              <div className="text-[12px] font-[700] uppercase tracking-[0.14em] text-white/65">
                Tu Aura Musical
              </div>
              <div
                className="w-32 h-32 rounded-full shadow-[0_0_60px_rgba(255,255,255,0.2)] border border-white/25"
                style={{
                  background: `conic-gradient(from 45deg, ${auraC1}, ${auraC2}, ${auraC3}, ${auraC1})`,
                }}
              />
              <div>
                <h2 className="m-0 text-[30px] font-[800] tracking-tight">{data.aura.title}</h2>
                <p className="mt-1.5 text-[13.5px] text-white/75">{data.aura.subtitle}</p>
              </div>
              <div className="w-full rounded-[18px] bg-black/35 backdrop-blur-xl border border-white/10 p-4 space-y-2.5 text-left">
                {(data.topGenres.length > 0
                  ? data.topGenres
                  : [{ name: data.aura.title, percent: 100 }]
                ).map((g, i) => (
                  <div key={g.name} className="space-y-1">
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="font-[600]">{g.name}</span>
                      <span className="font-mono text-white/60">{g.percent}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${g.percent}%`,
                          background: i === 0 ? auraC1 : i === 1 ? auraC2 : auraC3,
                        }}
                      />
                    </div>
                  </div>
                ))}
                <div className="pt-2 border-t border-white/10 flex items-center gap-2 text-[12px] text-white/70">
                  <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: auraC2 }} />
                  <span>Horario pico: <strong className="text-white">{data.stats.peakHourLabel}</strong></span>
                </div>
              </div>
            </div>
          ) : (
            /* SLIDE 6: TARJETA RESUMEN COMPARTIBLE */
            <div className="flex flex-col items-center space-y-4">
              <div className="w-full rounded-[22px] bg-black/45 backdrop-blur-2xl border border-white/15 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10.5px] font-[700] uppercase tracking-[0.14em]" style={{ color: auraC2 }}>
                      Auralis Wrapped {data.year}
                    </div>
                    <div className="text-[18px] font-[800] leading-tight mt-0.5">{data.user.displayName}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-[600]">
                    {RANGE_LABELS[data.range]}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 text-left">
                  <div>
                    <div className="text-[10px] font-[700] uppercase tracking-wider text-white/50 mb-1.5">
                      Top Artistas
                    </div>
                    <ol className="m-0 p-0 list-none space-y-1">
                      {data.topArtists.slice(0, 5).map((a, i) => (
                        <li key={a.id} className="text-[12px] font-[600] truncate">
                          <span className="text-white/45 mr-1">{i + 1}.</span>
                          {a.name}
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <div className="text-[10px] font-[700] uppercase tracking-wider text-white/50 mb-1.5">
                      Top Canciones
                    </div>
                    <ol className="m-0 p-0 list-none space-y-1">
                      {data.topTracks.slice(0, 5).map((t, i) => (
                        <li key={t.spotifyUri || t.id} className="text-[12px] font-[600] truncate">
                          <span className="text-white/45 mr-1">{i + 1}.</span>
                          {t.title}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>

                <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-3 text-left">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-white/50">Minutos</div>
                    <div className="text-[20px] font-[800] tabular-nums" style={{ color: auraC1 }}>
                      {data.stats.estimatedMinutes.toLocaleString('es-ES')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-white/50">Aura</div>
                    <div className="text-[15px] font-[700] truncate mt-1">{data.aura.title}</div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownloadSummaryPng()}
                className="w-full h-11 rounded-full bg-white hover:bg-white/90 text-black font-[700] text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-[0.98] disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span>{exporting ? 'Generando imagen...' : 'Descargar tarjeta PNG'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Navegación inferior Anterior / Siguiente historia */}
        <div className="relative z-20 px-5 pb-4 pt-2 flex items-center justify-between">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => goToSlide(slide - 1)}
            className="h-9 px-3 rounded-full bg-black/35 backdrop-blur-md border border-white/12 text-[12.5px] font-[600] inline-flex items-center gap-1 cursor-pointer disabled:opacity-30"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Anterior</span>
          </button>

          <span className="text-[11.5px] font-mono text-white/55">
            {slide + 1} / {SLIDE_COUNT}
          </span>

          <button
            type="button"
            onClick={() => (slide < SLIDE_COUNT - 1 ? goToSlide(slide + 1) : onClose())}
            className="h-9 px-3.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/15 text-[12.5px] font-[600] inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{slide < SLIDE_COUNT - 1 ? 'Siguiente' : 'Listo'}</span>
            {slide < SLIDE_COUNT - 1 && <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SpotifyWrappedModal;
