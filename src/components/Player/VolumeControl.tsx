import React from 'react';
import { Volume2, Volume1, VolumeX } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import {
  fromPerceptualGain,
  stepPerceptualGain,
  toPerceptualGain,
} from '../../utils/volumeCurve';

export const VolumeControl: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const volume = usePlayerStore((s) => s.volume);
  const isMuted = usePlayerStore((s) => s.isMuted);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const perceptualLevel = parseFloat(e.target.value);
    setVolume(toPerceptualGain(perceptualLevel));
  };

  const currentGain = isMuted ? 0 : volume;
  const sliderLevel = isMuted ? 0 : fromPerceptualGain(volume);
  const dbText =
    isMuted || currentGain <= 0.001 ? '-∞ dB' : `${(20 * Math.log10(currentGain)).toFixed(1)} dB`;

  const getIcon = () => {
    if (isMuted || currentGain <= 0.001) {
      return (
        <VolumeX className="w-4 h-4 text-rose-400/80 transition-colors" />
      );
    }
    if (sliderLevel < 0.5) {
      return (
        <Volume1
          className="w-4 h-4 text-white/60 group-hover:text-white transition-colors"
          style={isLucid ? { color: lucidTheme.primary } : undefined}
        />
      );
    }
    return (
      <Volume2
        className="w-4 h-4 text-white/70 group-hover:text-white transition-colors"
        style={isLucid ? { color: lucidTheme.primary } : undefined}
      />
    );
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    setVolume(stepPerceptualGain(isMuted ? 0 : volume, delta));
  };

  return (
    <div
      onWheel={handleWheel}
      className="flex items-center gap-2 group select-none"
      title="Usa la rueda del ratón o desliza para ajustar el volumen (curva perceptual)"
    >
      <button
        type="button"
        onClick={toggleMute}
        className="dock-btn w-8 h-8 text-white/65 hover:text-white"
        title={isMuted ? 'Activar sonido' : 'Silenciar'}
        aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
        aria-pressed={isMuted}
      >
        {getIcon()}
      </button>

      <div className={compact ? "w-14 flex items-center" : "w-16 sm:w-20 flex items-center"}>
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={sliderLevel}
          onChange={handleVolumeChange}
          aria-label="Volumen"
          className="w-full h-1 bg-white/18 rounded-full appearance-none cursor-pointer transition-colors hover:bg-white/28 accent-white"
          style={
            isLucid
              ? { accentColor: lucidTheme.primary }
              : undefined
          }
          title={`Volumen: ${Math.round(sliderLevel * 100)}% (${dbText})`}
        />
      </div>

      <span className={compact ? "hidden" : "hidden sm:inline-block w-12 text-right font-mono text-[10px] tabular-nums text-white/40 group-hover:text-white/70 transition-colors"}>
        {dbText}
      </span>
    </div>
  );
};


