import React, { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  CloudRain,
  Coffee,
  Flame,
  Sparkles,
  Volume2,
  VolumeX,
  Waves,
  X,
  Zap,
  Disc3,
  Trees,
  Radio,
  Sliders,
  RotateCcw,
} from 'lucide-react';
import {
  soundscapeEngine,
  type SoundscapeType,
  type SoundscapesConfig,
  SOUNDSCAPE_PRESETS,
} from '../../services/soundscapeEngine';
import { triggerVisualShockwave } from './VisualFeedbackRipple';

interface SoundscapesHubProps {
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
}

const SOUNDSCAPE_CHANNELS: Array<{
  type: SoundscapeType;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
  bgGlow: string;
}> = [
  {
    type: 'cosmic',
    title: 'Cosmic 432 Hz Drone',
    subtitle: 'Zumbido binaural Theta 4Hz y 108Hz',
    icon: Radio,
    accentColor: 'text-indigo-400',
    bgGlow: 'hover:border-indigo-500/40',
  },
  {
    type: 'vinyl',
    title: 'Vintage Vinyl Crackle',
    subtitle: 'Crujido de aguja 33 RPM y calor analógico',
    icon: Disc3,
    accentColor: 'text-rose-400',
    bgGlow: 'hover:border-rose-500/40',
  },
  {
    type: 'thunder',
    title: 'Thunderstorm & Wind',
    subtitle: 'Truenos lejanos, viento y lluvia fuerte',
    icon: Zap,
    accentColor: 'text-yellow-400',
    bgGlow: 'hover:border-yellow-500/40',
  },
  {
    type: 'forest',
    title: 'Forest Night',
    subtitle: 'Brisa en árboles y grillos nocturnos',
    icon: Trees,
    accentColor: 'text-emerald-400',
    bgGlow: 'hover:border-emerald-500/40',
  },
  {
    type: 'rain',
    title: 'Lluvia en ventana',
    subtitle: 'Ruido rosa 750Hz y gotas suaves',
    icon: CloudRain,
    accentColor: 'text-sky-400',
    bgGlow: 'hover:border-sky-500/40',
  },
  {
    type: 'ocean',
    title: 'Olas del mar',
    subtitle: 'Oleaje sinusoidal 8.5s continuo',
    icon: Waves,
    accentColor: 'text-teal-400',
    bgGlow: 'hover:border-teal-500/40',
  },
  {
    type: 'fire',
    title: 'Fogata',
    subtitle: 'Retumbe 140Hz y chispas Poisson',
    icon: Flame,
    accentColor: 'text-orange-400',
    bgGlow: 'hover:border-orange-500/40',
  },
  {
    type: 'cafe',
    title: 'Cafetería nocturna',
    subtitle: 'Textura acústica formantes 520Hz/1350Hz',
    icon: Coffee,
    accentColor: 'text-amber-400',
    bgGlow: 'hover:border-amber-500/40',
  },
];

export const SoundscapesHub: React.FC<SoundscapesHubProps> = ({ isOpen, onToggle, onClose }) => {
  const panelId = useId();
  const [busyChannel, setBusyChannel] = useState<SoundscapeType | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [soundscapeConfig, setSoundscapeConfig] = useState<SoundscapesConfig>(() =>
    soundscapeEngine.getConfig()
  );

  useEffect(() => soundscapeEngine.subscribe(setSoundscapeConfig), []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const activeSoundscapes = SOUNDSCAPE_CHANNELS.filter(
    ({ type }) => soundscapeConfig[type]?.enabled
  ).length;

  const toggleSoundscape = async (type: SoundscapeType) => {
    if (busyChannel) return;
    setAudioError(null);
    setBusyChannel(type);
    try {
      const didToggle = await soundscapeEngine.toggleChannel(type);
      if (!didToggle)
        setAudioError('No se pudo iniciar el audio. Toca de nuevo o revisa el permiso de reproducción.');
      setActivePreset(null);
    } catch (error) {
      console.warn('[SoundscapesHub] Error al cambiar ambiente.', error);
      setAudioError('El ambiente no pudo activarse. Inténtalo de nuevo.');
    } finally {
      setBusyChannel(null);
    }
  };

  const handleApplyPreset = async (presetId: string) => {
    setAudioError(null);
    setActivePreset(presetId);
    triggerVisualShockwave({ color: '#22d3ee' });
    try {
      const ok = await soundscapeEngine.applyPreset(presetId);
      if (!ok) setAudioError('No se pudo aplicar el preset. Revisa el audio.');
    } catch (err) {
      console.warn('[SoundscapesHub] Error aplicando preset:', err);
      setAudioError('Error al activar preset ambiental.');
    }
  };

  const handleStopAll = () => {
    soundscapeEngine.stopAll();
    setActivePreset(null);
    triggerVisualShockwave({ color: '#f43f5e' });
  };

  return (
    <>
      <div className="relative">
        <button
          type="button"
          onClick={onToggle}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls={panelId}
          className={`flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ios-press ${
            isOpen
              ? 'bg-white text-[#05080f] shadow-[0_6px_16px_-4px_rgba(0,0,0,0.45)]'
              : activeSoundscapes > 0
                ? 'ios-glass-tile text-white'
                : 'text-white/80 hover:text-white hover:bg-white/[0.08]'
          }`}
          title="Soundscapes Hub: 8 ambientes acústicos en tiempo real"
        >
          <Waves className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="hidden xl:inline whitespace-nowrap">Ambientes</span>
          {activeSoundscapes > 0 && (
            <span
              className={`min-w-[17px] h-[17px] px-1 text-[10px] font-mono font-bold tabular-nums rounded-full flex items-center justify-center ${
                isOpen ? 'bg-[#05080f] text-white' : 'bg-[#34c759] text-[#05080f]'
              }`}
            >
              {activeSoundscapes}
            </span>
          )}
        </button>

        {isOpen && (
          <section
            id={panelId}
            role="dialog"
            aria-label="Soundscapes Hub Pro"
            className="fixed inset-x-3 top-14 max-w-[460px] mx-auto sm:mx-0 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2.5 sm:w-[460px] max-h-[min(82vh,740px)] overflow-y-auto custom-scrollbar ios-glass-sheet rounded-[26px] z-50 flex flex-col gap-3 animate-in fade-in zoom-in-95 select-none text-white font-sans p-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-white/[0.08]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-2xl ios-glass-tile flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-white/90" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-aesthetic text-[17px] text-white leading-tight flex items-center gap-2">
                      Soundscapes Hub
                      <span className="text-[10px] font-mono font-semibold tabular-nums px-2 py-0.5 rounded-full bg-white/[0.09] text-white/80 border border-white/[0.12]">
                        8 Ch
                      </span>
                    </h2>
                    <p className="font-editorial-serif italic text-[13.5px] leading-snug text-white/60">
                      Ambientes acústicos procedurales en tiempo real
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full ios-glass-tile ios-press text-white/75 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Cerrar ambientes"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Presets Bar */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[10.5px] text-white/55 uppercase tracking-[0.12em] font-semibold">
                <span className="flex items-center gap-1.5">
                  <Sliders className="w-3 h-3 text-white/70" /> Presets de Mezcla
                </span>
                {activeSoundscapes > 0 && (
                  <button
                    type="button"
                    onClick={handleStopAll}
                    className="text-rose-300 hover:text-rose-200 text-[10.5px] flex items-center gap-1 transition-colors cursor-pointer normal-case tracking-normal font-semibold"
                    title="Detener todos los ambientes activos"
                  >
                    <RotateCcw className="w-3 h-3" /> Detener todo
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {SOUNDSCAPE_PRESETS.map((p) => {
                  const isCurrent = activePreset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => void handleApplyPreset(p.id)}
                      className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap transition-all duration-200 border cursor-pointer ios-press ${
                        isCurrent
                          ? 'bg-white text-[#05080f] border-white shadow-[0_6px_14px_-4px_rgba(0,0,0,0.45)]'
                          : 'ios-glass-tile text-white/70 hover:text-white'
                      }`}
                      title={p.description}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Master Controls & Status */}
            <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-white/[0.06]">
              <div className="text-[11px] font-mono tabular-nums text-white/55">
                {activeSoundscapes > 0
                  ? `${activeSoundscapes} de 8 canales activos`
                  : 'Ningún canal activo'}
              </div>
              <button
                type="button"
                onClick={() => soundscapeEngine.toggleMasterMute()}
                disabled={activeSoundscapes === 0}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-all flex items-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ios-press ${
                  soundscapeConfig.masterMuted
                    ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                    : 'ios-glass-tile text-white/75 hover:text-white'
                }`}
              >
                {soundscapeConfig.masterMuted ? (
                  <VolumeX className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                {soundscapeConfig.masterMuted ? 'Reactivar' : 'Silenciar todo'}
              </button>
            </div>

            {audioError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-100 flex items-start gap-2"
              >
                <AlertCircle className="w-3.5 h-3.5 flex-none mt-0.5" />
                <span>{audioError}</span>
              </div>
            )}

            {/* 8 Procedural Sound Channels List */}
            <div className="flex flex-col gap-2 mt-1" role="tabpanel">
              {SOUNDSCAPE_CHANNELS.map(
                ({ type, title, subtitle, icon: Icon, accentColor }) => {
                  const channel = soundscapeConfig[type] || { volume: 0.4, enabled: false };
                  const isBusy = busyChannel === type;

                  return (
                    <div
                      key={type}
                      className={`rounded-[18px] p-2.5 transition-all duration-200 border ${
                        channel.enabled
                          ? 'bg-white/[0.08] border-white/[0.18]'
                          : 'bg-white/[0.03] border-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 flex-none rounded-2xl ios-glass-tile flex items-center justify-center transition-transform ${
                              channel.enabled ? 'scale-105' : ''
                            }`}
                          >
                            <Icon className={`w-4 h-4 ${accentColor}`} aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold text-white/95 truncate">
                              {title}
                            </div>
                            <div className="text-[11px] text-white/50 truncate">{subtitle}</div>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={channel.enabled}
                          aria-label={channel.enabled ? `Desactivar ${title}` : `Activar ${title}`}
                          onClick={() => void toggleSoundscape(type)}
                          disabled={Boolean(busyChannel)}
                          className={`relative h-[26px] w-[44px] flex-shrink-0 rounded-full p-[2px] transition-colors duration-200 cursor-pointer disabled:opacity-50 ${
                            channel.enabled ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                          }`}
                        >
                          <span
                            className={`block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ${
                              channel.enabled ? 'translate-x-[18px]' : 'translate-x-0'
                            } ${isBusy ? 'opacity-65' : ''}`}
                          />
                        </button>
                      </div>

                      {channel.enabled && (
                        <div className="flex items-center gap-2.5 pt-2 mt-2 border-t border-white/[0.08] animate-in fade-in duration-150">
                          <Volume2
                            className="w-3.5 h-3.5 text-white/75 flex-none"
                            aria-hidden="true"
                          />
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={channel.volume}
                            aria-label={`Volumen de ${title}`}
                            onChange={(event) =>
                              soundscapeEngine.setVolume(
                                type,
                                Number.parseFloat(event.target.value)
                              )
                            }
                            className="flex-1 h-1.5 bg-white/20 rounded-full appearance-none accent-white cursor-pointer"
                          />
                          <span className="text-[11px] text-white/90 font-semibold w-9 text-right font-mono tabular-nums">
                            {Math.round(channel.volume * 100)}%
                          </span>
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          </section>
        )}
      </div>
    </>
  );
};

export default SoundscapesHub;
