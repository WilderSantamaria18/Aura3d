import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlignCenter,
  BarChart2,
  EyeOff,
  Gauge,
  Globe,
  Image,
  Keyboard,
  Maximize,
  Minimize,
  Moon,
  ScanLine,
  SlidersHorizontal,
  Speaker,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import i18n, { SUPPORTED_LANGUAGES, changeLanguage, type SupportedLocale } from '../../i18n';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import {
  AUDIO_OUTPUT_PROFILES,
  audioOutputProfiles,
  type AudioOutputProfileId,
} from '../../services/audioOutputProfiles';
import { sleepTimerService } from '../../services/sleepTimerService';
import { streamingPrefsService, type StreamingQualityMode } from '../../services/streamingPrefsService';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { iosPopoverVariants } from '../../motion/iosSprings';

interface IOSControlCenterProps {
  isOpen: boolean;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

type ControlCenterTab = 'glass' | 'output' | 'system';

/**
 * IOSControlCenter — Centro de Estilo y Ajustes iOS Liquid Glass.
 *
 * Tres pestañas coherentes y sin duplicados:
 *  - Cristal: Blur, Tinte, Escarcha, Modo Ligero, OLED, Fondo Canvas, Fondo Vivo, Letras Flotantes, Edge Light.
 *  - Salida y Sueño: Perfil por salida (+ sync de letras), Temporizador de Sueño, Calidad de Streaming y Modo Solo Offline.
 *  - Sistema: 8 Idiomas, Perfil de rendimiento, Estadísticas/Wrapped, Atajos y Pantalla completa.
 */
export const IOSControlCenter: React.FC<IOSControlCenterProps> = ({
  isOpen,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [tab, setTab] = useState<ControlCenterTab>('glass');
  const [glassSettings, setGlassSettings] = useState(() => glassAppearanceService.get());
  const [activeOutput, setActiveOutput] = useState<AudioOutputProfileId>(
    () => audioOutputProfiles.getState().activeOutput
  );
  const [sleepSnap, setSleepSnap] = useState(() => sleepTimerService.getSnapshot());
  const [streamingPrefs, setStreamingPrefs] = useState(() => streamingPrefsService.get());
  const [currentLang, setCurrentLang] = useState<SupportedLocale>(
    () => (i18n.language?.slice(0, 2) as SupportedLocale) || 'es'
  );

  useEffect(() => {
    const u1 = glassAppearanceService.subscribe(() => setGlassSettings(glassAppearanceService.get()));
    const u2 = sleepTimerService.subscribe(() => setSleepSnap(sleepTimerService.getSnapshot()));
    const u3 = streamingPrefsService.subscribe(() => setStreamingPrefs(streamingPrefsService.get()));
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const {
    edgeLightMode,
    setEdgeLightMode,
    livingAlbumBackdrop,
    toggleLivingAlbumBackdrop,
    floatingLyricsStrip,
    toggleFloatingLyricsStrip,
    isCoverFlowOpen,
  } = useAestheticStore(
    useShallow((s) => ({
      edgeLightMode: s.edgeLightMode,
      setEdgeLightMode: s.setEdgeLightMode,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      toggleLivingAlbumBackdrop: s.toggleLivingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
      toggleFloatingLyricsStrip: s.toggleFloatingLyricsStrip,
      isCoverFlowOpen: s.isCoverFlowOpen,
    }))
  );

  const {
    visualizerMode,
    eqBands,
    setEqBandGain,
    lyricsOffset,
    setLyricsOffset,
    performanceTier,
    setPerformanceTier,
    updateBlobSettings,
    toggleShortcutsModal,
    setCommandPaletteOpen,
    setSessionStatsOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      visualizerMode: s.visualizerMode,
      eqBands: s.eqBands,
      setEqBandGain: s.setEqBandGain,
      lyricsOffset: s.lyricsOffset,
      setLyricsOffset: s.setLyricsOffset,
      performanceTier: s.performanceTier,
      setPerformanceTier: s.setPerformanceTier,
      updateBlobSettings: s.updateBlobSettings,
      toggleShortcutsModal: s.toggleShortcutsModal,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setSessionStatsOpen: s.setSessionStatsOpen,
    }))
  );

  const showLivingBackdropSwitch = !isCoverFlowOpen && visualizerMode === 'blob';
  const showFloatingLyricsSwitch = !isCoverFlowOpen && visualizerMode !== 'lyrics_stage';

  const handleSelectOutputProfile = (nextId: AudioOutputProfileId) => {
    if (nextId === activeOutput) return;
    audioOutputProfiles.saveOutputEq(
      activeOutput,
      eqBands.map((b) => b.gain)
    );
    audioOutputProfiles.saveOutputLyricsOffset(activeOutput, lyricsOffset);

    const restored = audioOutputProfiles.setActiveOutput(nextId);
    setActiveOutput(nextId);
    setLyricsOffset(restored.lyricsOffset);
    if (restored.gains && restored.gains.length === eqBands.length) {
      eqBands.forEach((band, idx) => {
        setEqBandGain(band.id, restored.gains?.[idx] ?? 0);
      });
    }
  };

  const handleAdjustLyricsOffset = (nextOffset: number) => {
    const rounded = Math.round(Math.max(-5, Math.min(5, nextOffset)) * 20) / 20;
    setLyricsOffset(rounded);
    audioOutputProfiles.saveOutputLyricsOffset(activeOutput, rounded);
  };

  const formatSleepRemaining = (ms: number) => {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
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
          className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 w-auto sm:w-[392px] max-h-[84dvh] overflow-y-auto liquid-glass-scrollbar ios-glass-sheet rounded-[28px] p-4 z-50 text-white select-none font-sans flex flex-col gap-3.5"
        >
          {/* Cabecera */}
          <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
            <div>
              <h3 className="font-aesthetic text-[17px] text-white leading-tight">Estilo y Ajustes</h3>
              <p className="font-editorial-serif italic text-[13px] text-white/55 leading-snug">
                Cristal, salida de audio y sistema
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(true);
                onClose();
              }}
              className="h-8 px-3 rounded-full ios-glass-tile ios-press text-[11px] font-mono font-semibold text-white/80 hover:text-white cursor-pointer"
              title="Búsqueda rápida de comandos (Ctrl+K)"
            >
              ⌘K
            </button>
          </div>

          {/* 3 Pestañas claras */}
          <IOSSegmentedControl
            options={[
              { id: 'glass', label: 'Cristal' },
              { id: 'output', label: 'Salida y Sueño' },
              { id: 'system', label: 'Sistema' },
            ]}
            value={tab}
            onChange={setTab}
            layoutId="control-center-tabs"
            ariaLabel="Secciones de Estilo y Ajustes"
            className="w-full"
          />

          {/* ── TAB 1: CRISTAL Y ESCENA ── */}
          {tab === 'glass' && (
            <div className="space-y-3">
              {/* Sliders reales de Liquid Glass */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Liquid Glass
                  </span>
                  <button
                    type="button"
                    onClick={() => glassAppearanceService.reset()}
                    className="text-[11px] text-white/55 hover:text-white transition-colors cursor-pointer"
                  >
                    Restablecer
                  </button>
                </div>

                <div className="space-y-2.5">
                  <label className="block space-y-1">
                    <span className="flex justify-between text-[11.5px] text-white/75">
                      <span>Desenfoque (Blur)</span>
                      <span className="font-mono text-white">{glassSettings.blurPx}px</span>
                    </span>
                    <input
                      type="range"
                      min={8}
                      max={44}
                      step={2}
                      value={glassSettings.blurPx}
                      onChange={(e) => glassAppearanceService.update({ blurPx: Number(e.target.value) })}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex justify-between text-[11.5px] text-white/75">
                      <span>Tinte oscuro</span>
                      <span className="font-mono text-white">{Math.round(glassSettings.tintOpacity * 100)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0.02}
                      max={0.32}
                      step={0.02}
                      value={glassSettings.tintOpacity}
                      onChange={(e) => glassAppearanceService.update({ tintOpacity: Number(e.target.value) })}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex justify-between text-[11.5px] text-white/75">
                      <span>Saturación / Escarcha</span>
                      <span className="font-mono text-white">{glassSettings.frostLevel.toFixed(1)}x</span>
                    </span>
                    <input
                      type="range"
                      min={0.8}
                      max={2.0}
                      step={0.1}
                      value={glassSettings.frostLevel}
                      onChange={(e) => glassAppearanceService.update({ frostLevel: Number(e.target.value) })}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => glassAppearanceService.update({ liteMode: !glassSettings.liteMode })}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      glassSettings.liteMode
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Modo Ligero
                  </button>
                  <button
                    type="button"
                    onClick={() => glassAppearanceService.update({ oledBlack: !glassSettings.oledBlack })}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      glassSettings.oledBlack
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Negro OLED
                  </button>
                  <button
                    type="button"
                    onClick={() => glassAppearanceService.update({ canvasBackdrop: !glassSettings.canvasBackdrop })}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      glassSettings.canvasBackdrop
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Fondo Canvas
                  </button>
                </div>
              </div>

              {/* Escenario Visual */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65 block">
                  Escenario Visual
                </span>

                {showLivingBackdropSwitch && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={livingAlbumBackdrop}
                    onClick={toggleLivingAlbumBackdrop}
                    className="w-full min-h-[40px] px-2 py-1 rounded-2xl flex items-center justify-between gap-3 hover:bg-white/[0.05] cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Image className="w-4 h-4 text-white/75 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-white">Fondo vivo de portada</div>
                        <div className="text-[10.5px] text-white/50 truncate">Kawarp detrás de Rainbow Void</div>
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`relative h-[24px] w-[42px] shrink-0 rounded-full p-[2px] transition-colors ${
                        livingAlbumBackdrop ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                      }`}
                    >
                      <span
                        className={`block h-[20px] w-[20px] rounded-full bg-white shadow transition-transform ${
                          livingAlbumBackdrop ? 'translate-x-[18px]' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                )}

                {showFloatingLyricsSwitch && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={floatingLyricsStrip}
                    onClick={toggleFloatingLyricsStrip}
                    className="w-full min-h-[40px] px-2 py-1 rounded-2xl flex items-center justify-between gap-3 hover:bg-white/[0.05] cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AlignCenter className="w-4 h-4 text-white/75 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold text-white">Letras flotantes</div>
                        <div className="text-[10.5px] text-white/50 truncate">Verso actual sobre la escena</div>
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`relative h-[24px] w-[42px] shrink-0 rounded-full p-[2px] transition-colors ${
                        floatingLyricsStrip ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                      }`}
                    >
                      <span
                        className={`block h-[20px] w-[20px] rounded-full bg-white shadow transition-transform ${
                          floatingLyricsStrip ? 'translate-x-[18px]' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                )}

                {/* Edge Light */}
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="flex items-center gap-1.5 text-[11.5px] text-white/75">
                      <ScanLine className="w-3.5 h-3.5" />
                      Borde luminoso (Edge Light)
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ['off', 'Off'],
                        ['subtle', 'Sutil'],
                        ['reactive', 'Reactivo'],
                        ['studio', 'Studio'],
                      ] as ReadonlyArray<[EdgeLightMode, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setEdgeLightMode(id)}
                        className={`h-8 rounded-full text-[11px] font-medium transition-all cursor-pointer border ${
                          edgeLightMode === id
                            ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                            : 'bg-white/[0.05] text-white/70 border-white/[0.09] hover:bg-white/[0.11]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 2: SALIDA, SUEÑO Y STREAMING ── */}
          {tab === 'output' && (
            <div className="space-y-3">
              {/* Perfil por Salida + Compensación de letras */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65">
                    <Speaker className="w-3.5 h-3.5" />
                    Perfil por Salida
                  </span>
                  <span className="text-[10px] text-white/45">Guarda EQ + Letras</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {AUDIO_OUTPUT_PROFILES.map((profile) => (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handleSelectOutputProfile(profile.id)}
                      className={`h-8 rounded-full text-[11.5px] font-medium border transition-all cursor-pointer ${
                        activeOutput === profile.id
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                      }`}
                    >
                      {profile.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
                  <span className="text-[11.5px] text-white/70">Sync de letras</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(lyricsOffset - 0.1)}
                      className="h-7 px-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-mono text-white cursor-pointer"
                    >
                      −0.1s
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(0)}
                      className="h-7 px-2.5 rounded-full bg-white/[0.11] text-[11px] font-mono tabular-nums text-white min-w-[54px] text-center cursor-pointer"
                    >
                      {lyricsOffset > 0 ? `+${lyricsOffset.toFixed(2)}s` : `${lyricsOffset.toFixed(2)}s`}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(lyricsOffset + 0.1)}
                      className="h-7 px-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-[11px] font-mono text-white cursor-pointer"
                    >
                      +0.1s
                    </button>
                  </div>
                </div>
              </div>

              {/* Temporizador de Sueño */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65">
                    <Moon className="w-3.5 h-3.5" />
                    Temporizador de Sueño
                  </span>
                  {sleepSnap.active && (
                    <span className="text-[11px] font-mono font-semibold text-emerald-300 tabular-nums">
                      {sleepSnap.mode === 'end_of_track'
                        ? 'Fin de pista'
                        : formatSleepRemaining(sleepSnap.remainingMs)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[5, 15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => sleepTimerService.startMinutes(mins)}
                      className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        sleepSnap.mode === 'minutes' && sleepSnap.requestedMinutes === mins
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => sleepTimerService.startEndOfTrack()}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      sleepSnap.mode === 'end_of_track'
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Fin de canción
                  </button>
                  {sleepSnap.active && (
                    <button
                      type="button"
                      onClick={() => sleepTimerService.cancel()}
                      className="h-8 px-3 rounded-full text-[11px] font-medium bg-rose-500/20 text-rose-200 border border-rose-400/35 cursor-pointer"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>

              {/* Calidad de Streaming y Modo Solo Offline */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65 block">
                  Streaming y Offline
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['auto', 'Auto'],
                      ['high', 'Alta (HD)'],
                      ['saver', 'Ahorro'],
                    ] as ReadonlyArray<[StreamingQualityMode, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => streamingPrefsService.setQualityMode(id)}
                      className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        streamingPrefs.qualityMode === id
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => streamingPrefsService.setOfflineOnly(!streamingPrefs.offlineOnly)}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                      streamingPrefs.offlineOnly
                        ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                        : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                    }`}
                  >
                    Solo Offline
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 3: SISTEMA ── */}
          {tab === 'system' && (
            <div className="space-y-3">
              {/* 8 Idiomas */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65">
                    <Globe className="w-3.5 h-3.5" />
                    Idioma
                  </span>
                  <span className="text-[11px] text-white/55">
                    {SUPPORTED_LANGUAGES.find((l) => l.id === currentLang)?.native}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => {
                        changeLanguage(lang.id);
                        setCurrentLang(lang.id);
                      }}
                      title={lang.native}
                      className={`h-8 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        currentLang === lang.id
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rendimiento gráfico */}
              <div className="rounded-[22px] liquify-card p-3.5 space-y-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/65">
                  <Gauge className="w-3.5 h-3.5" />
                  Rendimiento GPU
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['eco', 'Eco'],
                      ['medium', 'Normal'],
                      ['high', 'Alta'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPerformanceTier(id)}
                      className={`h-8 rounded-full text-[11px] font-medium border transition-all cursor-pointer ${
                        performanceTier === id
                          ? 'ios-pill-active text-[#05080f] font-bold border-transparent'
                          : 'bg-white/[0.05] text-white/75 border-white/[0.09] hover:bg-white/[0.11]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Acciones rápidas del sistema */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSessionStatsOpen(true);
                    onClose();
                  }}
                  className="h-10 px-3 rounded-2xl ios-glass-tile text-white/85 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <BarChart2 className="w-3.5 h-3.5" />
                  <span>Wrapped</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleShortcutsModal();
                    onClose();
                  }}
                  className="h-10 px-3 rounded-2xl ios-glass-tile text-white/85 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>Atajos</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleFullscreen();
                    onClose();
                  }}
                  className="h-10 px-3 rounded-2xl ios-glass-tile text-white/85 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                  <span>{isFullscreen ? 'Salir' : 'Pantalla'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateBlobSettings({ isUiHidden: true });
                    onClose();
                  }}
                  className="h-10 px-3 rounded-2xl ios-glass-tile text-white/85 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Ocultar UI</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default IOSControlCenter;
