import React, { useState, useEffect } from 'react';
import { RotateCcw, BarChart2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { sessionStatsService } from '../../services/sessionStatsService';
import type { SessionStatsData } from '../../types/audio';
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
  const { isSessionStatsOpen, setSessionStatsOpen } = usePlayerStore(
    useShallow((s) => ({
      isSessionStatsOpen: s.isSessionStatsOpen,
      setSessionStatsOpen: s.setSessionStatsOpen,
    }))
  );
  const [stats, setStats] = useState<SessionStatsData>(sessionStatsService.getStats());

  useEffect(() => {
    return sessionStatsService.subscribe((s) => setStats(s));
  }, []);

  if (!isSessionStatsOpen) return null;

  const focusPercent =
    stats.totalSeconds > 0 ? Math.round((stats.focusSeconds / stats.totalSeconds) * 100) : 0;

  const sortedKeys = Object.entries(stats.keysDistribution).sort((a, b) => b[1] - a[1]);
  const dominantKey = sortedKeys.length > 0 ? sortedKeys[0][0] : '—';
  const maxKeyCount = sortedKeys.length > 0 ? sortedKeys[0][1] : 1;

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
      </div>
    </StudioModal>
  );
};

export default SessionStatsModal;
