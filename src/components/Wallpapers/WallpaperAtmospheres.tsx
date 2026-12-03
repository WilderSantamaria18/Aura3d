import React from 'react';
import { Gauge, SunMedium, RotateCcw, Check } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { ATMOSPHERE_CATALOG, getAtmosphereMeta } from '../../config/vizAtmosphere';
import type { BackgroundAtmosphere } from '../../types/audio';

const BLEND_IDS: BackgroundAtmosphere[] = [
  'none',
  'light_beams',
  'quantum_waves',
  'stardust_drift',
  'rain',
  'stars',
  'radial_burst',
];

export const WallpaperAtmospheres: React.FC = () => {
  const { blobSettings, updateBlobSettings } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
    }))
  );

  const currentAtmosphere = (blobSettings?.backgroundAtmosphere || 'none') as BackgroundAtmosphere;
  const currentBlend = (blobSettings?.atmosphereBlend || 'none') as BackgroundAtmosphere;
  const speed = blobSettings?.atmosphereSpeed || 1.0;
  const glow = blobSettings?.atmosphereGlow || 1.0;

  const handleResetAtmosphere = () => {
    updateBlobSettings({
      backgroundAtmosphere: 'none',
      atmosphereBlend: 'none',
      atmosphereSpeed: 1.0,
      atmosphereGlow: 1.0,
      atmosphereSmoothing: 0.2,
    });
  };

  return (
    <div className="flex flex-col gap-4 text-white">
      {/* Selector óptico principal */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-white/55">
            Atmósfera óptica
          </span>
          <span className="font-semibold text-white truncate">
            {getAtmosphereMeta(currentAtmosphere).label}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ATMOSPHERE_CATALOG.map((mode) => {
            const isActive = currentAtmosphere === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => updateBlobSettings({ backgroundAtmosphere: mode.id })}
                className={`p-2 rounded-2xl border text-left transition-all cursor-pointer ios-press flex flex-col gap-1.5 ${
                  isActive
                    ? 'bg-white/14 text-white border-white/45 shadow-[var(--liquify-shadow-soft)]'
                    : 'liquify-card text-white/75 border-white/[0.08] hover:text-white hover:bg-white/[0.06] hover:border-white/20'
                }`}
              >
                <div
                  aria-hidden="true"
                  className="w-full h-9 rounded-xl border border-white/10 relative overflow-hidden"
                  style={{ background: mode.swatch }}
                >
                  {isActive && (
                    <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white text-[#05080f] flex items-center justify-center shadow">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 px-0.5">
                  <div className="font-aesthetic text-[12px] font-bold leading-tight truncate text-white">
                    {mode.label}
                  </div>
                  <p className="text-[10px] text-white/50 leading-snug line-clamp-2 mt-0.5">
                    {mode.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Controles de dinámica y mezcla secundaria */}
      {currentAtmosphere !== 'none' && (
        <div className="flex flex-col gap-3 p-3.5 rounded-2xl liquify-card">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white/90">Dinámica del efecto</span>
            <button
              type="button"
              onClick={handleResetAtmosphere}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full ios-glass-tile text-[10.5px] font-medium text-white/70 hover:text-white transition-colors cursor-pointer ios-press"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Desactivar</span>
            </button>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px] text-white/70">
              <div className="flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-white/75" />
                <span>Velocidad de deriva</span>
              </div>
              <span className="text-white font-mono font-semibold tabular-nums">{speed.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min="0.25"
              max="2.5"
              step="0.10"
              value={speed}
              onChange={(e) => updateBlobSettings({ atmosphereSpeed: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px] text-white/70">
              <div className="flex items-center gap-1.5">
                <SunMedium className="w-3.5 h-3.5 text-white/75" />
                <span>Luminancia óptica</span>
              </div>
              <span className="text-white font-mono font-semibold tabular-nums">{glow.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min="0.30"
              max="1.80"
              step="0.10"
              value={Math.min(1.8, glow)}
              onChange={(e) => updateBlobSettings({ atmosphereGlow: parseFloat(e.target.value) })}
              className="w-full h-1.5 bg-white/10 rounded-lg cursor-pointer accent-white"
            />
          </div>

          {/* Mezcla secundaria */}
          <div className="flex flex-col gap-2 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-white/65">
              <span>Superponer segunda capa</span>
              <span className="text-white font-semibold truncate">
                {currentBlend === 'none' ? 'Ninguna' : getAtmosphereMeta(currentBlend).shortLabel}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {BLEND_IDS.map((id) => {
                const meta = getAtmosphereMeta(id);
                const selected = currentBlend === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => updateBlobSettings({ atmosphereBlend: id })}
                    className={`min-h-[32px] px-2 py-1 rounded-xl text-[10.5px] font-semibold transition-all cursor-pointer ios-press truncate ${
                      selected
                        ? 'ios-pill-active'
                        : 'ios-glass-tile text-white/65 hover:text-white'
                    }`}
                  >
                    {id === 'none' ? 'Ninguna' : meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WallpaperAtmospheres;
