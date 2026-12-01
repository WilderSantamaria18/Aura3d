import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Headphones,
  Waves,
  Sparkles,
  Sun,
  Moon,
  Monitor,
  Camera,
  Piano,
  Image,
  Maximize,
  Minimize,
  Mic,
  Cast,
  Disc3,
  Keyboard,
  Clock,
  SlidersHorizontal,
  Gauge,
  Layers,
  AlignCenter,
  ScanLine,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useWallpaperStore } from '../../stores/wallpaperStore';
import { useRecorderStore } from '../../store/recorderStore';
import { useThemeManager } from '../../services/themeService';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { IOS_SPRING, iosPopoverVariants } from '../../motion/iosSprings';

interface IOSControlCenterProps {
  isOpen: boolean;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

/**
 * IOSControlCenter — Centro de Control modular estilo iOS 18 / 26 Liquid Glass.
 *
 * Agrupa DSP espacial, tema/apariencia, entradas de audio y herramientas de estudio
 * en una cuadrícula Bento táctil sin `backdrop-filter` anidados.
 */
export const IOSControlCenter: React.FC<IOSControlCenterProps> = ({
  isOpen,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const { mode: themeMode, setThemeMode, accent: currentAccent, setAccentColor, availableAccents } = useThemeManager();
  const {
    edgeLightMode,
    cycleEdgeLightMode,
    isCoverFlowOpen,
    toggleCoverFlow,
    livingAlbumBackdrop,
    toggleLivingAlbumBackdrop,
    floatingLyricsStrip,
    toggleFloatingLyricsStrip,
  } = useAestheticStore(
    useShallow((s) => ({
      edgeLightMode: s.edgeLightMode,
      cycleEdgeLightMode: s.cycleEdgeLightMode,
      isCoverFlowOpen: s.isCoverFlowOpen,
      toggleCoverFlow: s.toggleCoverFlow,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      toggleLivingAlbumBackdrop: s.toggleLivingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
      toggleFloatingLyricsStrip: s.toggleFloatingLyricsStrip,
    }))
  );
  const { toggleMicrophone, startSystemCapture, isCapturing } = useAudioPlayerActions();
  const { connectSpotify, disconnectSpotify } = useSpotifyPlayer();

  const {
    is8DAudioActive,
    toggle8DAudio,
    isCrossfadeActive,
    toggleCrossfade,
    reverbPreset,
    setReverbPreset,
    masteringPreset,
    setMasteringPreset,
    isMicActive,
    isSpotifyConnected,
    isCameraStudioOpen,
    toggleCameraStudio,
    isAirInstrumentsActive,
    setAirInstrumentsActive,
    sleepTimerMinutes,
    setSleepTimer,
    performanceTier,
    cyclePerformanceTier,
    updateBlobSettings,
    toggleShortcutsModal,
    setCommandPaletteOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      is8DAudioActive: s.is8DAudioActive,
      toggle8DAudio: s.toggle8DAudio,
      isCrossfadeActive: s.isCrossfadeActive,
      toggleCrossfade: s.toggleCrossfade,
      reverbPreset: s.reverbPreset,
      setReverbPreset: s.setReverbPreset,
      masteringPreset: s.masteringPreset,
      setMasteringPreset: s.setMasteringPreset,
      isMicActive: s.isMicActive,
      isSpotifyConnected: s.isSpotifyConnected,
      isCameraStudioOpen: s.isCameraStudioOpen,
      toggleCameraStudio: s.toggleCameraStudio,
      isAirInstrumentsActive: s.isAirInstrumentsActive,
      setAirInstrumentsActive: s.setAirInstrumentsActive,
      sleepTimerMinutes: s.sleepTimerMinutes,
      setSleepTimer: s.setSleepTimer,
      performanceTier: s.performanceTier,
      cyclePerformanceTier: s.cyclePerformanceTier,
      updateBlobSettings: s.updateBlobSettings,
      toggleShortcutsModal: s.toggleShortcutsModal,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
    }))
  );

  const cycleReverb = () => {
    const order = ['off', 'studio', 'club', 'concert', 'cathedral'] as const;
    const idx = order.indexOf(reverbPreset);
    setReverbPreset(order[(idx + 1) % order.length]);
  };

  const cycleMastering = () => {
    const order = ['off', 'smart_loudness', 'punchy_club', 'warm_tape', 'vocal_clarity'] as const;
    const idx = order.indexOf(masteringPreset);
    setMasteringPreset(order[(idx + 1) % order.length]);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-label="Centro de Control iOS"
          variants={iosPopoverVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-3 w-auto sm:w-[344px] ios-glass-sheet rounded-[28px] p-3.5 z-50 text-white select-none font-sans flex flex-col gap-3"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
              <span className="font-aesthetic text-[15px] text-white">Centro de Control</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(true);
                onClose();
              }}
              className="ios-glass-tile rounded-full px-2.5 py-1 text-[11px] font-mono text-white/75 hover:text-white flex items-center gap-1 cursor-pointer"
              title="Abrir Spotlight / Paleta de comandos (⌘K)"
            >
              <span>⌘K</span>
            </button>
          </div>

          {/* Bloque 1: Cuadrícula Bento 2×2 — DSP Rápido */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={toggle8DAudio}
              aria-pressed={is8DAudioActive}
              className={`ios-glass-tile rounded-[18px] p-3 min-h-[60px] flex items-center gap-2.5 text-left cursor-pointer ${
                is8DAudioActive ? 'is-active' : ''
              }`}
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                  is8DAudioActive ? 'bg-cyan-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Headphones className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold leading-tight text-white truncate">Audio 8D</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5">
                  {is8DAudioActive ? 'Activo' : 'Desactivado'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={cycleReverb}
              aria-pressed={reverbPreset !== 'off'}
              className={`ios-glass-tile rounded-[18px] p-3 min-h-[60px] flex items-center gap-2.5 text-left cursor-pointer ${
                reverbPreset !== 'off' ? 'is-active' : ''
              }`}
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                  reverbPreset !== 'off' ? 'bg-cyan-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Waves className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold leading-tight text-white truncate">Reverb</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5 capitalize truncate">
                  {reverbPreset === 'off' ? 'Directo' : reverbPreset}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={cycleMastering}
              aria-pressed={masteringPreset !== 'off'}
              className={`ios-glass-tile rounded-[18px] p-3 min-h-[60px] flex items-center gap-2.5 text-left cursor-pointer ${
                masteringPreset !== 'off' ? 'is-active' : ''
              }`}
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                  masteringPreset !== 'off' ? 'bg-emerald-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold leading-tight text-white truncate">Mastering</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5 truncate">
                  {masteringPreset === 'off' ? 'Bypass' : masteringPreset.replace('_', ' ')}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleCrossfade}
              aria-pressed={isCrossfadeActive}
              className={`ios-glass-tile rounded-[18px] p-3 min-h-[60px] flex items-center gap-2.5 text-left cursor-pointer ${
                isCrossfadeActive ? 'is-active' : ''
              }`}
            >
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                  isCrossfadeActive ? 'bg-violet-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Disc3 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold leading-tight text-white truncate">Crossfade</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5">
                  {isCrossfadeActive ? 'Suave' : 'Apagado'}
                </div>
              </div>
            </button>
          </div>

          {/* Bloque 1b: Experiencia Visual iBaila (Edge Light 25, Cover Flow, Portada Viva, Letras Strip) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={cycleEdgeLightMode}
              aria-pressed={edgeLightMode !== 'off'}
              className={`ios-glass-tile rounded-[18px] p-2.5 min-h-[54px] flex items-center gap-2.5 text-left cursor-pointer ${
                edgeLightMode !== 'off' ? 'is-active' : ''
              }`}
              title="Cambiar modo de iluminación perimetral de 25 nodos"
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  edgeLightMode !== 'off' ? 'bg-cyan-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <ScanLine className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight text-white truncate">Edge Light 25</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5 capitalize truncate">
                  {edgeLightMode === 'perimeter25' ? '25 Nodos' : edgeLightMode === 'orbit' ? 'Órbita' : edgeLightMode === 'pulse' ? 'Pulso' : 'Off'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                toggleCoverFlow();
                onClose();
              }}
              aria-pressed={isCoverFlowOpen}
              className={`ios-glass-tile rounded-[18px] p-2.5 min-h-[54px] flex items-center gap-2.5 text-left cursor-pointer ${
                isCoverFlowOpen ? 'is-active' : ''
              }`}
              title="Abrir carrusel 3D Cover Flow (Atajo: C)"
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  isCoverFlowOpen ? 'bg-amber-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Layers className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight text-white truncate">Cover Flow 3D</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5 truncate">Atajo C</div>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleLivingAlbumBackdrop}
              aria-pressed={livingAlbumBackdrop}
              className={`ios-glass-tile rounded-[18px] p-2.5 min-h-[54px] flex items-center gap-2.5 text-left cursor-pointer ${
                livingAlbumBackdrop ? 'is-active' : ''
              }`}
              title="Activar fondo vivo con la carátula en movimiento"
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  livingAlbumBackdrop ? 'bg-emerald-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <Image className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight text-white truncate">Portada Viva</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5">
                  {livingAlbumBackdrop ? 'Activa' : 'Apagada'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={toggleFloatingLyricsStrip}
              aria-pressed={floatingLyricsStrip}
              className={`ios-glass-tile rounded-[18px] p-2.5 min-h-[54px] flex items-center gap-2.5 text-left cursor-pointer ${
                floatingLyricsStrip ? 'is-active' : ''
              }`}
              title="Mostrar franja flotante minimalista de letras sobre la escena"
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                  floatingLyricsStrip ? 'bg-cyan-400 text-black' : 'bg-white/10 text-white/80'
                }`}
              >
                <AlignCenter className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold leading-tight text-white truncate">Letras Strip</div>
                <div className="text-[11px] text-white/60 leading-tight mt-0.5">
                  {floatingLyricsStrip ? 'Flotando' : 'Ocultas'}
                </div>
              </div>
            </button>
          </div>

          {/* Bloque 2: Apariencia iOS (Dark / Auto / Light) + Acentos */}
          <div className="ios-glass-tile rounded-[20px] p-2.5 flex flex-col gap-2.5">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-black/25">
              {(
                [
                  { id: 'dark', label: 'Oscuro', icon: Moon },
                  { id: 'auto', label: 'Auto', icon: Monitor },
                  { id: 'light', label: 'Claro', icon: Sun },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = themeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setThemeMode(opt.id)}
                    className={`relative h-8 rounded-full flex items-center justify-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
                      active ? 'text-white' : 'text-white/60 hover:text-white/90'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="ios-cc-theme-pill"
                        transition={IOS_SPRING.snappy}
                        className="absolute inset-0 rounded-full bg-white/16 border border-white/20"
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 relative z-10" />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between px-1">
              <span className="text-[11.5px] text-white/65 font-medium">Acento</span>
              <div className="flex items-center gap-2">
                {availableAccents.map((acc) => {
                  const selected = currentAccent === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setAccentColor(acc.id)}
                      aria-label={`Color de acento ${acc.label}`}
                      className={`w-6 h-6 rounded-full ios-press cursor-pointer border-2 ${
                        selected ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: acc.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bloque 3: Entradas y Estudio (Botones circulares 44px tipo iOS) */}
          <div className="grid grid-cols-5 gap-2">
            {[
              {
                label: 'Mic',
                icon: Mic,
                active: isMicActive,
                onClick: () => toggleMicrophone(),
              },
              {
                label: 'Sistema',
                icon: Cast,
                active: isCapturing,
                onClick: () => startSystemCapture(),
              },
              {
                label: 'Spotify',
                icon: Disc3,
                active: isSpotifyConnected,
                onClick: () => (isSpotifyConnected ? disconnectSpotify() : connectSpotify()),
              },
              {
                label: 'Cámara',
                icon: Camera,
                active: isCameraStudioOpen,
                onClick: () => {
                  toggleCameraStudio();
                  onClose();
                },
              },
              {
                label: 'Air',
                icon: Piano,
                active: isAirInstrumentsActive,
                onClick: () => {
                  setAirInstrumentsActive(!isAirInstrumentsActive);
                  onClose();
                },
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  aria-pressed={item.active}
                  className="flex flex-col items-center gap-1 cursor-pointer group"
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center ios-glass-tile ${
                      item.active ? 'is-active text-cyan-300' : 'text-white/80 group-hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="text-[11px] text-white/70 font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Bloque 4: Accesos rápidos inferiores */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                useWallpaperStore.getState().togglePanel();
                onClose();
              }}
              className="ios-glass-tile rounded-[16px] px-3 h-11 flex items-center gap-2 text-[12px] font-medium text-white/85 hover:text-white cursor-pointer"
            >
              <Image className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="truncate">Wallpapers</span>
            </button>

            <button
              type="button"
              onClick={() => {
                useRecorderStore.getState().openModal('cards');
                onClose();
              }}
              className="ios-glass-tile rounded-[16px] px-3 h-11 flex items-center gap-2 text-[12px] font-medium text-white/85 hover:text-white cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="truncate">Social 9:16</span>
            </button>

            <button
              type="button"
              onClick={cyclePerformanceTier}
              className="ios-glass-tile rounded-[16px] px-3 h-11 flex items-center justify-between text-[12px] font-medium text-white/85 hover:text-white cursor-pointer"
              title="Cambiar nivel gráfico GPU"
            >
              <span className="flex items-center gap-2 truncate">
                <Gauge className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>GPU</span>
              </span>
              <span className="text-[11px] font-mono uppercase text-cyan-300">{performanceTier}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = sleepTimerMinutes === 0 ? 15 : sleepTimerMinutes === 15 ? 30 : 0;
                setSleepTimer(next);
              }}
              className="ios-glass-tile rounded-[16px] px-3 h-11 flex items-center justify-between text-[12px] font-medium text-white/85 hover:text-white cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Sleep</span>
              </span>
              <span className="text-[11px] font-mono text-amber-300">
                {sleepTimerMinutes === 0 ? 'Off' : `${sleepTimerMinutes}m`}
              </span>
            </button>
          </div>

          {/* Footer: Modo Galería, Pantalla Completa, Atajos */}
          <div className="flex items-center justify-between pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                updateBlobSettings({ isUiHidden: true });
                onClose();
              }}
              className="text-[12px] font-medium text-white/75 hover:text-cyan-300 ios-press px-2 py-1 rounded-lg cursor-pointer"
            >
              Modo Galería (G)
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  toggleShortcutsModal();
                  onClose();
                }}
                aria-label="Atajos de teclado"
                className="w-9 h-9 rounded-full ios-glass-tile flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
              >
                <Keyboard className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleFullscreen();
                  onClose();
                }}
                aria-label="Pantalla completa"
                className="w-9 h-9 rounded-full ios-glass-tile flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
              >
                {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default IOSControlCenter;
