import React, { useEffect, useState } from 'react';
import { Activity, Disc3 } from 'lucide-react';
import { audioEngine } from '../../services/audioEngine';
import { autoMixService } from '../../services/autoMixService';
import type { Track } from '../../types/audio';

interface LoudnessMeterCardProps {
  isNormalized: boolean;
  onToggleNormalize: () => void;
  currentTrack: Track | null;
  nextTrack: Track | null;
}

/**
 * LoudnessMeterCard — Medidor de Sonoridad LUFS / Pico dB en tiempo real + AutoMix DJ Armónico.
 */
export const LoudnessMeterCard: React.FC<LoudnessMeterCardProps> = React.memo(({
  isNormalized,
  onToggleNormalize,
  currentTrack,
  nextTrack,
}) => {
  const [lufs, setLufs] = useState(-60);
  const [peakDb, setPeakDb] = useState(-60);
  const [levelPct, setLevelPct] = useState(0);
  const [autoMix, setAutoMix] = useState(() => autoMixService.getState());

  useEffect(() => autoMixService.subscribe(() => setAutoMix(autoMixService.getState())), []);

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;
    let smoothRms = 0;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (now - lastTick < 80) return; // ~12.5 Hz para mínimo uso de CPU
      lastTick = now;

      const data = audioEngine.getFrequencyData();
      const energy = Math.max(0, Math.min(1, data?.energy || 0));
      const peak = Math.max(energy, data?.bass || 0, data?.mids || 0);
      smoothRms = smoothRms * 0.72 + energy * 0.28;

      const estDb = smoothRms > 0.001 ? Math.max(-60, Math.min(0, 20 * Math.log10(smoothRms))) : -60;
      const estLufs = isNormalized && smoothRms > 0.02
        ? Math.max(-24, Math.min(-10, -14 + (estDb + 16) * 0.22))
        : Math.max(-60, estDb - 2.4);
      const estPeak = peak > 0.001 ? Math.max(-60, Math.min(0, 20 * Math.log10(peak))) : -60;

      setLufs(estLufs);
      setPeakDb(estPeak);
      setLevelPct(Math.round(Math.max(0, Math.min(100, ((estPeak + 60) / 60) * 100))));
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isNormalized]);

  const transition = autoMixService.describeTransition(currentTrack, nextTrack);

  return (
    <div className="space-y-3">
      {/* Medidor ReplayGain / LUFS en tiempo real */}
      <div className="liquify-card rounded-[20px] p-4 space-y-3 border border-white/[0.09]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Activity className="w-4 h-4 text-white/75 shrink-0" />
            <div className="min-w-0">
              <div className="font-aesthetic text-[13.5px] text-white leading-tight">
                ReplayGain · Medidor LUFS
              </div>
              <div className="font-editorial-serif italic text-[12px] text-white/55 truncate">
                Nivelado automático a −14 LUFS entre fuentes
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleNormalize}
            className={`h-7 px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors shrink-0 ${
              isNormalized ? 'ios-pill-active' : 'ios-glass-tile text-white/70 hover:text-white'
            }`}
          >
            {isNormalized ? 'Activo' : 'Desactivado'}
          </button>
        </div>

        {/* Barra de volumen / picos en tiempo real */}
        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${levelPct}%`,
                background:
                  levelPct > 86
                    ? 'linear-gradient(90deg, #34c759 0%, #f59e0b 75%, #f43f5e 100%)'
                    : 'linear-gradient(90deg, rgba(255,255,255,0.65) 0%, #34c759 100%)',
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-white/60">
            <span>LUFS {lufs <= -58 ? '−∞' : lufs.toFixed(1)}</span>
            <span>OBJETIVO −14.0</span>
            <span>PICO {peakDb <= -58 ? '−∞' : `${peakDb.toFixed(1)} dB`}</span>
          </div>
        </div>
      </div>

      {/* AutoMix DJ Inteligente por BPM y Camelot Key */}
      <div className="liquify-card rounded-[20px] p-4 space-y-3 border border-white/[0.09]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Disc3 className="w-4 h-4 text-white/75 shrink-0" />
            <div className="min-w-0">
              <div className="font-aesthetic text-[13.5px] text-white leading-tight">
                AutoMix DJ · Camelot & BPM
              </div>
              <div className="font-editorial-serif italic text-[12px] text-white/55 truncate">
                Elige la siguiente pista armónica y mezcla con fundido suave
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => autoMixService.setEnabled(!autoMix.enabled)}
            className={`h-7 px-3 rounded-full text-[11px] font-semibold cursor-pointer transition-colors shrink-0 ${
              autoMix.enabled ? 'ios-pill-active' : 'ios-glass-tile text-white/70 hover:text-white'
            }`}
          >
            {autoMix.enabled ? 'AutoMix ON' : 'AutoMix OFF'}
          </button>
        </div>

        {autoMix.enabled && (
          <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11.5px] text-white/75">Duración de mezcla</span>
              <span className="text-[11px] font-mono tabular-nums text-white">
                {autoMix.crossfadeSec}s
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              value={autoMix.crossfadeSec}
              onChange={(e) => autoMixService.setCrossfadeSec(Number(e.target.value))}
              className="w-full h-1.5 rounded-full accent-white cursor-pointer"
              aria-label="Duración de mezcla AutoMix"
            />
            {transition && (
              <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-white/65 pt-1">
                <span>{transition.keys}</span>
                <span>
                  {transition.bpmDelta >= 0 ? `+${transition.bpmDelta}` : transition.bpmDelta} BPM
                </span>
                <span className="text-white/90 font-semibold">{transition.score}% match</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

LoudnessMeterCard.displayName = 'LoudnessMeterCard';
export default LoudnessMeterCard;
