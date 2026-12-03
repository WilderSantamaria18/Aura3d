import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Headphones,
  Waves,
  Sliders,
  Image,
  Maximize,
  Minimize,
  Disc3,
  Keyboard,
  Clock,
  Gauge,
  Globe,
  AlignCenter,
  ScanLine,
  EyeOff,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from 'react-i18next';
import { changeLanguage } from '../../i18n';
import { usePlayerStore } from '../../stores/playerStore';
import {
  STUDIO_MOODS,
  useAestheticStore,
  type EdgeLightMode,
} from '../../stores/aestheticStore';
import { IOS_SPRING, iosPopoverVariants } from '../../motion/iosSprings';

interface IOSControlCenterProps {
  isOpen: boolean;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

/**
 * IOSControlCenter — Centro de Estilo y Ajustes iOS Liquid Glass.
 *
 * Reemplaza el antiguo Modo Lúcido con 6 Studio Moods curados + modo adaptativo por
 * portada, controles directos de Edge Light 25, Portada Viva Kawarp, Letras Flotantes,
 * DSP de audio (Audio 8D / Reverb / Crossfade / Ecualizador 10 bandas) y sistema.
 */
export const IOSControlCenter: React.FC<IOSControlCenterProps> = ({
  isOpen,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const { i18n } = useTranslation();
  const currentLang = i18n.language?.startsWith('en') ? 'en' : 'es';

  const {
    edgeLightMode,
    setEdgeLightMode,
    studioMood,
    setStudioMood,
    livingAlbumBackdrop,
    toggleLivingAlbumBackdrop,
    floatingLyricsStrip,
    toggleFloatingLyricsStrip,
    isCoverFlowOpen,
  } = useAestheticStore(
    useShallow((s) => ({
      edgeLightMode: s.edgeLightMode,
      setEdgeLightMode: s.setEdgeLightMode,
      studioMood: s.studioMood,
      setStudioMood: s.setStudioMood,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      toggleLivingAlbumBackdrop: s.toggleLivingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
      toggleFloatingLyricsStrip: s.toggleFloatingLyricsStrip,
      isCoverFlowOpen: s.isCoverFlowOpen,
    }))
  );

  const {
    visualizerMode,
    is8DAudioActive,
    toggle8DAudio,
    isCrossfadeActive,
    toggleCrossfade,
    isEqualizerOpen,
    setEqualizerOpen,
    reverbPreset,
    setReverbPreset,
    sleepTimerMinutes,
    setSleepTimer,
    performanceTier,
    setPerformanceTier,
    updateBlobSettings,
    toggleShortcutsModal,
    setCommandPaletteOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      visualizerMode: s.visualizerMode,
      is8DAudioActive: s.is8DAudioActive,
      toggle8DAudio: s.toggle8DAudio,
      isCrossfadeActive: s.isCrossfadeActive,
      toggleCrossfade: s.toggleCrossfade,
      isEqualizerOpen: s.isEqualizerOpen,
      setEqualizerOpen: s.setEqualizerOpen,
      reverbPreset: s.reverbPreset,
      setReverbPreset: s.setReverbPreset,
      sleepTimerMinutes: s.sleepTimerMinutes,
      setSleepTimer: s.setSleepTimer,
      performanceTier: s.performanceTier,
      setPerformanceTier: s.setPerformanceTier,
      updateBlobSettings: s.updateBlobSettings,
      toggleShortcutsModal: s.toggleShortcutsModal,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
    }))
  );

  const showLivingBackdropSwitch = !isCoverFlowOpen && visualizerMode === 'blob';
  const showFloatingLyricsSwitch = !isCoverFlowOpen && visualizerMode !== 'lyrics_stage';

  const cycleReverb = () => {
    const order = ['off', 'studio', 'club', 'concert', 'cathedral'] as const;
    const idx = order.indexOf(reverbPreset);
    setReverbPreset(order[(idx + 1) % order.length]);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-label="Estilo y ajustes del estudio"
          variants={iosPopoverVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 w-auto sm:w-[368px] max-h-[84dvh] overflow-y-auto custom-scrollbar ios-glass-sheet rounded-[28px] p-4 z-50 text-white select-none font-sans flex flex-col gap-3.5"
        >
          {/* Cabecera */}
          <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
            <div>
              <h3 className="font-aesthetic text-[17px] text-white leading-tight">Estilo y Ajustes</h3>
              <p className="font-editorial-serif italic text-[13.5px] text-white/60 leading-snug">
                Color, atmósfera y reproducción
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(true);
                onClose();
              }}
              className="h-8 px-3 rounded-full ios-glass-tile ios-press text-[11px] font-mono font-semibold text-white/80 hover:text-white cursor-pointer"
              title="Abrir búsqueda rápida de comandos (Ctrl+K)"
            >
              ⌘K
            </button>
          </div>

          {/* 1. Paleta Editorial (Reemplaza Lucid con opciones curadas + Adaptativo por Portada) */}
          <div className="rounded-[22px] liquify-card p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-white/60">
                Ambiente de color
              </span>
              <span className="text-[11px] font-editorial-serif italic text-white/75">
                {STUDIO_MOODS.find((m) => m.id === studioMood)?.label}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {STUDIO_MOODS.map((mood) => {
                const selected = studioMood === mood.id;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    onClick={() => setStudioMood(mood.id)}
                    title={mood.desc}
                    className={`min-h-[42px] px-2.5 py-1.5 rounded-2xl flex items-center gap-2 text-left transition-all cursor-pointer ios-press ${
                      selected
                        ? 'ios-pill-active'
                        : 'ios-glass-tile text-white/82 hover:text-white'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/25"
                      style={{
                        background:
                          mood.id === 'cover'
                            ? 'conic-gradient(#ffb340, #fb7185, #38bdf8, #34c759, #ffb340)'
                            : `linear-gradient(135deg, ${mood.primary}, ${mood.secondary})`,
                      }}
                    />
                    <span className="text-[11.5px] font-semibold truncate">{mood.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Escenario Visual: Switches Verdes Apple + Selector Edge Light */}
          <div className="rounded-[22px] liquify-card p-3 space-y-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-white/60 block">
              Escenario visual
            </span>

            {/* Fondo Vivo (Kawarp) — solo cuando el visualizador activo no trae su propio Kawarp */}
            {showLivingBackdropSwitch && (
              <button
                type="button"
                role="switch"
                aria-checked={livingAlbumBackdrop}
                onClick={toggleLivingAlbumBackdrop}
                className="w-full min-h-[42px] px-2 py-1 rounded-2xl flex items-center justify-between gap-3 hover:bg-white/[0.05] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Image className="w-4 h-4 text-white/75 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-white">Fondo vivo de portada</div>
                    <div className="text-[11px] text-white/50 truncate">Kawarp detrás de Rainbow Void</div>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`relative h-[26px] w-[44px] shrink-0 rounded-full p-[2px] transition-colors duration-200 ${
                    livingAlbumBackdrop ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                  }`}
                >
                  <span
                    className={`block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ${
                      livingAlbumBackdrop ? 'translate-x-[18px]' : 'translate-x-0'
                    }`}
                  />
                </span>
              </button>
            )}

            {/* Letras Flotantes — oculto en Letras Líquidas y Cover Flow para evitar superposición */}
            {showFloatingLyricsSwitch && (
              <button
                type="button"
                role="switch"
                aria-checked={floatingLyricsStrip}
                onClick={toggleFloatingLyricsStrip}
                className="w-full min-h-[42px] px-2 py-1 rounded-2xl flex items-center justify-between gap-3 hover:bg-white/[0.05] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlignCenter className="w-4 h-4 text-white/75 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold text-white">Letras flotantes</div>
                    <div className="text-[11px] text-white/50 truncate">Muestra el verso actual sobre la escena</div>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`relative h-[26px] w-[44px] shrink-0 rounded-full p-[2px] transition-colors duration-200 ${
                    floatingLyricsStrip ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                  }`}
                >
                  <span
                    className={`block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ${
                      floatingLyricsStrip ? 'translate-x-[18px]' : 'translate-x-0'
                    }`}
                  />
                </span>
              </button>
            )}

            {/* Edge Light 25 Nodos */}
            <div className={`${showLivingBackdropSwitch || showFloatingLyricsSwitch ? 'pt-1.5 border-t border-white/[0.08]' : ''} space-y-1.5`}>
              <div className="flex items-center gap-2 px-1 text-[12px] font-semibold text-white/85">
                <ScanLine className="w-3.5 h-3.5 text-white/70" />
                <span>Luces de borde (Edge Light)</span>
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-full liquify-segment-track">
                {(
                  [
                    { id: 'perimeter25', label: '25 Nodos' },
                    { id: 'orbit', label: 'Órbita' },
                    { id: 'pulse', label: 'Pulso' },
                    { id: 'off', label: 'Off' },
                  ] as { id: EdgeLightMode; label: string }[]
                ).map((mode) => {
                  const active = edgeLightMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setEdgeLightMode(mode.id)}
                      className={`relative h-7 px-1 rounded-full text-[10.5px] sm:text-[11px] font-semibold cursor-pointer transition-colors truncate ${
                        active ? 'text-[#05080f] font-bold' : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="ios-cc-edgelight-pill"
                          transition={IOS_SPRING.snappy}
                          className="absolute inset-0 rounded-full ios-pill-active"
                        />
                      )}
                      <span className="relative z-10">{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3. Audio Espacial & Acciones Rápidas */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={toggle8DAudio}
              aria-pressed={is8DAudioActive}
              className={`min-h-[54px] rounded-2xl px-3 py-2 flex items-center gap-2.5 text-left transition-all cursor-pointer ios-press ${
                is8DAudioActive
                  ? 'ios-pill-active'
                  : 'ios-glass-tile text-white/85 hover:text-white'
              }`}
            >
              <Headphones className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight">Audio 8D</div>
                <div className={`text-[10.5px] leading-tight mt-0.5 ${is8DAudioActive ? 'text-[#05080f]/65' : 'text-white/55'}`}>
                  {is8DAudioActive ? 'Activo' : 'Apagado'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={cycleReverb}
              aria-pressed={reverbPreset !== 'off'}
              className={`min-h-[54px] rounded-2xl px-3 py-2 flex items-center gap-2.5 text-left transition-all cursor-pointer ios-press ${
                reverbPreset !== 'off'
                  ? 'ios-pill-active'
                  : 'ios-glass-tile text-white/85 hover:text-white'
              }`}
            >
              <Waves className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight">Reverb</div>
                <div className={`text-[10.5px] leading-tight mt-0.5 capitalize truncate ${reverbPreset !== 'off' ? 'text-[#05080f]/65' : 'text-white/55'}`}>
                  {reverbPreset === 'off' ? 'Directo' : reverbPreset}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleCrossfade}
              aria-pressed={isCrossfadeActive}
              className={`min-h-[54px] rounded-2xl px-3 py-2 flex items-center gap-2.5 text-left transition-all cursor-pointer ios-press ${
                isCrossfadeActive
                  ? 'ios-pill-active'
                  : 'ios-glass-tile text-white/85 hover:text-white'
              }`}
            >
              <Disc3 className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight">Crossfade</div>
                <div className={`text-[10.5px] leading-tight mt-0.5 ${isCrossfadeActive ? 'text-[#05080f]/65' : 'text-white/55'}`}>
                  {isCrossfadeActive ? 'Suave' : 'Apagado'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setEqualizerOpen(true);
                onClose();
              }}
              aria-pressed={isEqualizerOpen}
              className={`min-h-[54px] rounded-2xl px-3 py-2 flex items-center gap-2.5 text-left transition-all cursor-pointer ios-press ${
                isEqualizerOpen
                  ? 'ios-pill-active'
                  : 'ios-glass-tile text-white/85 hover:text-white'
              }`}
            >
              <Sliders className="w-4 h-4 shrink-0" />
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight">Ecualizador</div>
                <div className={`text-[10.5px] leading-tight mt-0.5 ${isEqualizerOpen ? 'text-[#05080f]/65' : 'text-white/55'}`}>
                  10 bandas DSP
                </div>
              </div>
            </button>
          </div>

          {/* 4. Calidad Gráfica y Temporizador */}
          <div className="rounded-[22px] liquify-card p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                <Gauge className="w-3.5 h-3.5 text-white/70" />
                Calidad
              </span>
              <div className="flex gap-1 p-0.5 rounded-full liquify-segment-track">
                {(['high', 'medium', 'eco'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setPerformanceTier(tier)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition-all ${
                      performanceTier === tier ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {tier === 'high' ? 'Alta' : tier === 'medium' ? 'Media' : 'Eco'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-white/85">
                <Clock className="w-3.5 h-3.5 text-white/70" />
                Temporizador
              </span>
              <div className="flex gap-1 p-0.5 rounded-full liquify-segment-track">
                {[0, 15, 30].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setSleepTimer(mins)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold cursor-pointer transition-all ${
                      sleepTimerMinutes === mins ? 'ios-pill-active' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {mins === 0 ? 'Off' : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 5. Pie de utilidades rápidas */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => {
                updateBlobSettings({ isUiHidden: true });
                onClose();
              }}
              className="h-10 rounded-2xl ios-glass-tile ios-press flex flex-col items-center justify-center gap-0.5 text-white/80 hover:text-white cursor-pointer"
              title="Ocultar interfaz (G)"
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold">Ocultar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleFullscreen();
                onClose();
              }}
              className="h-10 rounded-2xl ios-glass-tile ios-press flex flex-col items-center justify-center gap-0.5 text-white/80 hover:text-white cursor-pointer"
              title="Pantalla completa (F)"
            >
              {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
              <span className="text-[10px] font-semibold">Pantalla</span>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleShortcutsModal();
                onClose();
              }}
              className="h-10 rounded-2xl ios-glass-tile ios-press flex flex-col items-center justify-center gap-0.5 text-white/80 hover:text-white cursor-pointer"
              title="Atajos de teclado (?)"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span className="text-[10px] font-semibold">Atajos</span>
            </button>

            <button
              type="button"
              onClick={() => changeLanguage(currentLang === 'es' ? 'en' : 'es')}
              className="h-10 rounded-2xl ios-glass-tile ios-press flex flex-col items-center justify-center gap-0.5 text-white/80 hover:text-white cursor-pointer"
              title="Cambiar idioma"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="text-[10px] font-mono font-semibold uppercase">{currentLang}</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default IOSControlCenter;
