import React, { useMemo, useState, useEffect } from 'react';
import { RotateCcw, BarChart2, Download, Sparkles, Calendar } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { sessionStatsService } from '../../services/sessionStatsService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import type { SessionStatsData } from '../../types/audio';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { StudioModal } from './studio/StudioModal';
import { StudioButton } from './studio/StudioButton';

function formatHoursMinutes(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export const SessionStatsModal: React.FC = () => {
  const { isSessionStatsOpen, setSessionStatsOpen, favorites, queue, currentTrack } = usePlayerStore(
    useShallow((s) => ({
      isSessionStatsOpen: s.isSessionStatsOpen,
      setSessionStatsOpen: s.setSessionStatsOpen,
      favorites: s.favorites,
      queue: s.queue,
      currentTrack: s.currentTrack,
    }))
  );
  const [stats, setStats] = useState<SessionStatsData>(sessionStatsService.getStats());
  const [isExporting, setIsExporting] = useState(false);
  const [activeTab, setActiveTab] = useState<'session' | 'monthly'>('session');
  const [historyVersion, setHistoryVersion] = useState(0);

  useEffect(() => {
    const unsubStats = sessionStatsService.subscribe((s) => setStats(s));
    const unsubHist = playbackHistoryService.subscribe(() => setHistoryVersion((v) => v + 1));
    return () => {
      unsubStats();
      unsubHist();
    };
  }, []);

  const monthlyRecaps = useMemo(() => {
    void historyVersion;
    const all = playbackHistoryService.getAll();
    const byMonth = new Map<
      string,
      {
        key: string;
        label: string;
        plays: number;
        totalSec: number;
        artists: Map<string, number>;
        tracks: Map<string, { title: string; artist: string; count: number }>;
      }
    >();

    for (const entry of all) {
      const dt = new Date(entry.playedAt || Date.now());
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      let bucket = byMonth.get(key);
      if (!bucket) {
        const label = dt.toLocaleDateString('es', { month: 'long', year: 'numeric' });
        bucket = {
          key,
          label: label.charAt(0).toUpperCase() + label.slice(1),
          plays: 0,
          totalSec: 0,
          artists: new Map(),
          tracks: new Map(),
        };
        byMonth.set(key, bucket);
      }
      bucket.plays += 1;
      bucket.totalSec += entry.track.duration > 10 ? entry.track.duration : 210;
      const mainArtist = (entry.track.artist || 'Desconocido').split(/[,&]/)[0]?.trim() || 'Desconocido';
      bucket.artists.set(mainArtist, (bucket.artists.get(mainArtist) || 0) + 1);
      const tKey = `${entry.track.title.toLowerCase()}::${mainArtist.toLowerCase()}`;
      const existing = bucket.tracks.get(tKey);
      if (existing) {
        existing.count += 1;
      } else {
        bucket.tracks.set(tKey, { title: entry.track.title, artist: mainArtist, count: 1 });
      }
    }

    return Array.from(byMonth.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [historyVersion]);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const activeMonthRecap =
    monthlyRecaps.find((m) => m.key === selectedMonthKey) || monthlyRecaps[0] || null;

  if (!isSessionStatsOpen) return null;

  const focusPercent =
    stats.totalSeconds > 0 ? Math.round((stats.focusSeconds / stats.totalSeconds) * 100) : 0;

  const sortedKeys = Object.entries(stats.keysDistribution).sort((a, b) => b[1] - a[1]);
  const dominantKey = sortedKeys.length > 0 ? sortedKeys[0][0] : '—';
  const maxKeyCount = sortedKeys.length > 0 ? sortedKeys[0][1] : 1;

  // Derivar Top Artistas (priorizando el resumen mensual activo del historial, con respaldo en sesión)
  const monthlyTopArtists = activeMonthRecap
    ? Array.from(activeMonthRecap.artists.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name]) => name)
    : [];
  const artistCounts = new Map<string, number>();
  [...favorites, ...queue, ...(currentTrack ? [currentTrack] : [])].forEach((t) => {
    const name = (t.artist || '').split(',')[0]?.trim();
    if (!name || name === 'Aura3D Engine') return;
    artistCounts.set(name, (artistCounts.get(name) || 0) + 1);
  });
  const topArtists =
    monthlyTopArtists.length > 0
      ? monthlyTopArtists
      : Array.from(artistCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([name]) => name);

  const listeningVibe =
    focusPercent >= 60
      ? 'Deep Focus & Flow'
      : stats.tracksPlayed >= 15
        ? 'Explorador Musical'
        : 'Sesión Nocturna Liquid';

  const handleDownloadWrappedPng = () => {
    setIsExporting(true);
    try {
      const W = 1080;
      const H = 1350;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Fondo Liquid Glass profundo con auroras
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#040712');
      bg.addColorStop(0.5, '#0b1024');
      bg.addColorStop(1, '#050814');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const orb1 = ctx.createRadialGradient(220, 260, 20, 220, 260, 460);
      orb1.addColorStop(0, 'rgba(0, 229, 255, 0.32)');
      orb1.addColorStop(1, 'rgba(0, 229, 255, 0)');
      ctx.fillStyle = orb1;
      ctx.fillRect(0, 0, W, H);

      const orb2 = ctx.createRadialGradient(860, 980, 20, 860, 980, 500);
      orb2.addColorStop(0, 'rgba(168, 85, 247, 0.34)');
      orb2.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = orb2;
      ctx.fillRect(0, 0, W, H);

      // Tarjeta central de cristal
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(72, 86, W - 144, H - 172, 48);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.font = '600 26px system-ui, -apple-system, sans-serif';
      ctx.fillText('AURA3D WRAPPED · PERFIL DE ESCUCHA', 130, 180);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 96px system-ui, -apple-system, sans-serif';
      ctx.fillText(formatHoursMinutes(stats.totalSeconds), 130, 315);

      ctx.fillStyle = 'rgba(0, 229, 255, 0.9)';
      ctx.font = '600 32px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${listeningVibe}  ·  ${stats.tracksPlayed} pistas`, 130, 375);

      // Métricas
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '600 24px monospace';
      ctx.fillText(`ENFOQUE: ${focusPercent}%   |   CLAVE CAMELOT: ${dominantKey}`, 130, 465);

      // Top Artistas
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 24px system-ui, -apple-system, sans-serif';
      ctx.fillText('TOP ARTISTAS DE TU SESIÓN', 130, 580);

      const list = topArtists.length > 0 ? topArtists : ['Tu música en Aura3D'];
      list.forEach((artist, idx) => {
        const y = 665 + idx * 96;
        ctx.fillStyle = idx === 0 ? '#00e5ff' : 'rgba(255,255,255,0.45)';
        ctx.font = '700 38px monospace';
        ctx.fillText(`0${idx + 1}`, 130, y);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 44px system-ui, -apple-system, sans-serif';
        ctx.fillText(artist.slice(0, 28), 210, y);
      });

      // Footer
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '500 24px monospace';
      ctx.fillText(
        `AURA3D STUDIO · ${new Date().toLocaleDateString('es', { year: 'numeric', month: 'long', day: 'numeric' }).toUpperCase()}`,
        130,
        H - 140
      );

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `Aura3D_Wrapped_${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <StudioModal
      isOpen={isSessionStatsOpen}
      onClose={() => setSessionStatsOpen(false)}
      title="Sesión de Escucha"
      subtitle="Registro local de reproducción y balance armónico"
      icon={<BarChart2 className="w-4 h-4" />}
      maxWidth="md"
    >
      <div className="space-y-5 text-white">
        <IOSSegmentedControl
          options={[
            { id: 'session', label: 'Sesión actual' },
            { id: 'monthly', label: 'Resumen mensual' },
          ]}
          value={activeTab}
          onChange={setActiveTab}
          layoutId="session-stats-tabs"
          ariaLabel="Tipo de estadísticas de escucha"
          className="w-full"
        />

        {activeTab === 'monthly' ? (
          <div className="space-y-4">
            {monthlyRecaps.length === 0 ? (
              <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-6 text-center space-y-2">
                <Calendar className="w-6 h-6 text-white/35 mx-auto" />
                <p className="font-aesthetic text-sm text-white">Sin historial mensual todavía</p>
                <p className="font-editorial-serif italic text-[13px] text-white/55">
                  Escucha algunas canciones para construir tu resumen mensual de artistas y pistas.
                </p>
              </div>
            ) : (
              <>
                {monthlyRecaps.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {monthlyRecaps.slice(0, 6).map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setSelectedMonthKey(m.key)}
                        className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer border transition-colors ${
                          activeMonthRecap?.key === m.key
                            ? 'ios-pill-active border-transparent font-bold'
                            : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                )}

                {activeMonthRecap && (
                  <>
                    <div className="rounded-[20px] bg-white/[0.04] border border-white/[0.09] p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[10.5px] font-mono uppercase tracking-wider text-white/50">
                          {activeMonthRecap.label}
                        </span>
                        <div className="font-aesthetic text-2xl font-bold tabular-nums text-white mt-0.5">
                          {formatHoursMinutes(Math.round(activeMonthRecap.totalSec))}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[10.5px] font-mono uppercase tracking-wider text-white/50">
                          Reproducciones
                        </span>
                        <div className="font-mono text-xl font-semibold tabular-nums text-white mt-0.5">
                          {activeMonthRecap.plays}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                        Top Artistas del Mes
                      </div>
                      <div className="rounded-[18px] bg-white/[0.04] border border-white/[0.08] divide-y divide-white/[0.06]">
                        {Array.from(activeMonthRecap.artists.entries())
                          .sort((a, b) => b[1] - a[1])
                          .slice(0, 5)
                          .map(([artist, count], idx) => (
                            <div key={artist} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono tabular-nums text-white/45 w-5">
                                  0{idx + 1}
                                </span>
                                <span className="font-medium text-white truncate">{artist}</span>
                              </span>
                              <span className="font-mono tabular-nums text-[11px] text-white/55 shrink-0">
                                {count}×
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                        Pistas Más Escuchadas
                      </div>
                      <div className="rounded-[18px] bg-white/[0.04] border border-white/[0.08] divide-y divide-white/[0.06]">
                        {Array.from(activeMonthRecap.tracks.values())
                          .sort((a, b) => b.count - a.count)
                          .slice(0, 5)
                          .map((item, idx) => (
                            <div
                              key={`${item.title}_${idx}`}
                              className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-white truncate">{item.title}</p>
                                <p className="font-editorial-serif italic text-[12px] text-white/55 truncate">
                                  {item.artist}
                                </p>
                              </div>
                              <span className="font-mono tabular-nums text-[11px] text-white/55 shrink-0">
                                {item.count}×
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            <div className="flex justify-end pt-2 border-t border-white/[0.08]">
              <StudioButton variant="primary" size="sm" onClick={() => setSessionStatsOpen(false)}>
                Listo
              </StudioButton>
            </div>
          </div>
        ) : (
        <>
        {/* Cifra protagonista + barra de enfoque */}
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                Tiempo activo
              </div>
              <div className="font-aesthetic text-4xl font-bold tracking-tight tabular-nums text-white mt-0.5">
                {formatHoursMinutes(stats.totalSeconds)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                Enfoque
              </div>
              <div className="font-mono text-lg font-semibold tabular-nums text-white/90 mt-0.5">
                {focusPercent}%
              </div>
            </div>
          </div>

          <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-white/85 transition-[width] duration-300"
              style={{ width: `${Math.min(100, focusPercent)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/50 font-mono tabular-nums">
            <span>Focus / Lo-Fi: {formatHoursMinutes(stats.focusSeconds)}</span>
            <span>Estudio libre: {formatHoursMinutes(Math.max(0, stats.totalSeconds - stats.focusSeconds))}</span>
          </div>
        </div>

        {/* Tabla hairline de métricas clave */}
        <dl className="divide-y divide-white/[0.08] border-y border-white/[0.08] text-xs">
          <div className="py-2.5 flex items-center justify-between">
            <dt className="text-white/60">Pistas reproducidas</dt>
            <dd className="font-mono font-semibold tabular-nums text-white">{stats.tracksPlayed}</dd>
          </div>
          <div className="py-2.5 flex items-center justify-between">
            <dt className="text-white/60">Tonalidad Camelot predominante</dt>
            <dd className="font-mono font-semibold tabular-nums text-white">{dominantKey}</dd>
          </div>
        </dl>

        {/* Distribución armónica */}
        {sortedKeys.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
              Distribución de claves
            </div>
            <div className="space-y-1.5">
              {sortedKeys.slice(0, 6).map(([k, count]) => (
                <div key={k} className="flex items-center gap-3 text-xs">
                  <span className="w-9 font-mono font-semibold text-white/90 tabular-nums">{k}</span>
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white/70"
                      style={{ width: `${Math.max(8, (count / maxKeyCount) * 100)}%` }}
                    />
                  </div>
                  <span className="w-7 text-right font-mono text-[11px] text-white/55 tabular-nums">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tarjeta Aura3D Wrapped (resumen visual exportable Liquid Glass) */}
        <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-aesthetic font-semibold text-white">
                <Sparkles className="w-3.5 h-3.5 text-white/80" />
                Aura3D Wrapped
              </span>
              <p className="font-editorial-serif italic text-[13px] text-white/60 leading-tight">
                {listeningVibe}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadWrappedPng}
              disabled={isExporting}
              className="h-8 px-3.5 rounded-full ios-pill-active text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <Download className="w-3 h-3" />
              <span>Exportar PNG</span>
            </button>
          </div>
          {topArtists.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/[0.08]">
              {topArtists.map((artist, i) => (
                <span
                  key={artist}
                  className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.09] text-[10.5px] font-mono tabular-nums text-white/85"
                >
                  #{i + 1} {artist}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Pie de acciones */}
        <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
          <StudioButton
            variant="ghost"
            size="sm"
            onClick={() => sessionStatsService.resetStats()}
            icon={<RotateCcw className="w-3.5 h-3.5" />}
          >
            Reiniciar
          </StudioButton>
          <StudioButton variant="primary" size="sm" onClick={() => setSessionStatsOpen(false)}>
            Listo
          </StudioButton>
        </div>
        </>
        )}
      </div>
    </StudioModal>
  );
};

export default SessionStatsModal;
