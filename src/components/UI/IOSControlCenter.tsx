import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { motion } from 'framer-motion';
import {
  AlignCenter,
  BarChart2,
  Clock,
  Eye,
  EyeOff,
  Film,
  Gauge,
  Image,
  Info,
  Keyboard,
  LayoutTemplate,
  Maximize,
  Minimize,
  Moon,
  Palette,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Speaker,
  Trash2,
  UserRound,
  Wifi,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import {
  glassAppearanceService,
  GLASS_MATERIAL_PRESETS,
  GLASS_BUTTON_STYLES,
  GLASS_CORNER_STYLES,
  notifyGlassMotionActivity,
  profileToPerformanceTier,
  type GlassMaterialPreset,
} from '../../services/glassAppearanceService';
import {
  MINI_ISLAND_POSITIONS,
  MINI_ISLAND_PRESETS,
  miniIslandService,
} from '../../services/miniIslandService';
import {
  AUDIO_OUTPUT_PROFILES,
  audioOutputProfiles,
  type AudioOutputProfileId,
} from '../../services/audioOutputProfiles';
import {
  audioOutputDeviceService,
  SYSTEM_DEFAULT_DEVICE_ID,
} from '../../services/audioOutputDeviceService';
import { AudioEngine } from '../../services/audioEngine';
import { sleepTimerService } from '../../services/sleepTimerService';
import { streamingPrefsService, type StreamingQualityMode } from '../../services/streamingPrefsService';
import { ambientLightsService } from '../../services/ambientLightsService';
import { getAppVersion, getDesktopApi, isDesktopApp } from '../../services/desktopBridge';
import { appUpdaterService, parseReleaseNotes } from '../../services/appUpdaterService';
import { sponsorBlockService } from '../../services/sponsorBlockService';
import { adGuardService } from '../../services/adGuardService';
import { openAccountConnectModal } from './AccountOnboardingModal';
import { openStatsForNerdsModal } from './StatsForNerdsModal';
import {
  clearAppCache,
  formatBytes,
  getAppCacheStats,
  type AppCacheStats,
} from '../../services/appCleanupService';
import {
  collectDiagnosticsSnapshot,
  formatDiagnosticsReport,
} from '../../services/diagnosticsReportService';
import { standbyClockService } from '../Player/StandbyClockOverlay';
import { IOSSegmentedControl } from './IOSSegmentedControl';
import { iosPopoverVariants } from '../../motion/iosSprings';
import { getVizSchema, matchPreset, presetSettings } from '../../config/vizControls';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { ReactiveBackgroundsSection } from './ReactiveBackgroundsSection';

interface IOSControlCenterProps {
  isOpen: boolean;
  onClose: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

const STUDIO_LOOK_PRESETS = [
  {
    id: 'obsidian_studio',
    label: 'Obsidiana Cáustica',
    desc: 'Bisel óptico y fondo reactivo equilibrado',
    swatch: 'radial-gradient(circle at 30% 30%, #38bdf8, #070910 72%)',
    apply: (updateBlob: (p: Record<string, unknown>) => void) => {
      glassAppearanceService.setProfile('balanced');
      glassAppearanceService.update({
        oledBlack: false,
        rainbowEdge: true,
        materialPreset: 'caustic',
        causticBevel: true,
      });
      updateBlob({
        backgroundAtmosphere: 'obsidian_caustic',
        atmosphereBlur: 14,
        atmosphereContrastMode: 'balanced',
      });
    },
  },
  {
    id: 'frosted_apple',
    label: 'Cristal Difuminado',
    desc: 'Atmósfera suave tipo Apple Music',
    swatch: 'radial-gradient(circle at 30% 30%, #e2e8f0, #1e293b 70%)',
    apply: (updateBlob: (p: Record<string, unknown>) => void) => {
      glassAppearanceService.setProfile('balanced');
      glassAppearanceService.update({
        oledBlack: false,
        rainbowEdge: false,
        causticBevel: false,
      });
      updateBlob({
        backgroundAtmosphere: 'obsidian_caustic',
        atmosphereBlur: 32,
        atmosphereContrastMode: 'soft_atmosphere',
      });
    },
  },
  {
    id: 'liquid_chrome',
    label: 'Cromo Líquido',
    desc: 'Máxima calidad con reflejos de cromo',
    swatch: 'linear-gradient(135deg, #f8fafc 0%, #64748b 45%, #020617 100%)',
    apply: (updateBlob: (p: Record<string, unknown>) => void) => {
      glassAppearanceService.setProfile('quality');
      glassAppearanceService.update({
        oledBlack: false,
        rainbowEdge: true,
        materialPreset: 'mercury',
        causticBevel: false,
      });
      updateBlob({
        backgroundAtmosphere: 'liquid_mercury',
        atmosphereBlur: 12,
        atmosphereContrastMode: 'balanced',
      });
    },
  },
  {
    id: 'high_contrast_lyrics',
    label: 'Alto Contraste',
    desc: 'Máxima legibilidad para letras sincronizadas',
    swatch: 'radial-gradient(circle at 30% 30%, #94a3b8, #020307 65%)',
    apply: (updateBlob: (p: Record<string, unknown>) => void) => {
      glassAppearanceService.setProfile('balanced');
      glassAppearanceService.update({
        oledBlack: false,
        rainbowEdge: true,
        materialPreset: 'titanium',
        causticBevel: false,
      });
      updateBlob({
        backgroundAtmosphere: 'obsidian_caustic',
        atmosphereBlur: 28,
        atmosphereContrastMode: 'high_contrast',
      });
    },
  },
  {
    id: 'oled_zen',
    label: 'OLED Puro',
    desc: 'Negro #000000 y mínimo consumo GPU',
    swatch: '#000000',
    apply: (updateBlob: (p: Record<string, unknown>) => void) => {
      glassAppearanceService.setProfile('performance');
      glassAppearanceService.update({
        oledBlack: true,
        rainbowEdge: false,
        causticBevel: false,
      });
      updateBlob({
        backgroundAtmosphere: 'none',
      });
    },
  },
] as const;

type ControlCenterTab = 'glass' | 'output' | 'system';

const AppleSwitchRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onToggle: () => void;
}> = ({ icon, title, description, checked, disabled, onToggle }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={onToggle}
    className={`w-full py-2.5 px-3 flex items-center justify-between gap-3 text-left transition-colors ${
      disabled ? 'opacity-45 cursor-not-allowed' : 'hover:bg-white/[0.04] cursor-pointer'
    }`}
  >
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <div className="w-8 h-8 rounded-xl bg-white/[0.06] border border-white/[0.09] flex items-center justify-center text-white/80 shrink-0">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-semibold text-white leading-tight truncate">{title}</div>
        <div className="text-[11px] text-white/50 leading-snug mt-0.5 truncate">{description}</div>
      </div>
    </div>
    <span
      aria-hidden="true"
      data-checked={checked ? 'true' : 'false'}
      className={`liner-switch-track relative h-[24px] w-[42px] shrink-0 rounded-full p-[2px] transition-colors duration-200 ${
        checked ? 'bg-[#34c759]' : 'bg-white/[0.16]'
      }`}
    >
      <span
        className={`liner-switch-knob block h-[20px] w-[20px] rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

export const IOSControlCenter: React.FC<IOSControlCenterProps> = ({
  isOpen,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}) => {
  if (!isOpen) return null;
  return (
    <IOSControlCenterContent
      isOpen={isOpen}
      onClose={onClose}
      isFullscreen={isFullscreen}
      onToggleFullscreen={onToggleFullscreen}
    />
  );
};

const IOSControlCenterContent: React.FC<IOSControlCenterProps> = ({
  isOpen,
  onClose,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [tab, setTab] = useState<ControlCenterTab>('glass');
  const [glassSettings, setGlassSettings] = useState(() => glassAppearanceService.get());
  const [miniIslandCfg, setMiniIslandCfg] = useState(() => miniIslandService.get());
  const [activeOutput, setActiveOutput] = useState<AudioOutputProfileId>(
    () => audioOutputProfiles.getState().activeOutput
  );
  const [hwOutputSnap, setHwOutputSnap] = useState(() => audioOutputDeviceService.getSnapshot());
  const [speedState, setSpeedState] = useState(() => AudioEngine.getInstance().getPlaybackSpeed());
  useEffect(() => {
    const unsub = audioOutputDeviceService.subscribe(() => {
      setHwOutputSnap(audioOutputDeviceService.getSnapshot());
    });
    void audioOutputDeviceService.refresh();
    return unsub;
  }, []);
  const [sleepSnap, setSleepSnap] = useState(() => sleepTimerService.getSnapshot());
  const [streamingPrefs, setStreamingPrefs] = useState(() => streamingPrefsService.get());
  const [standbyEnabled, setStandbyEnabled] = useState(() => standbyClockService.isEnabled());
  const [lightsCfg, setLightsCfg] = useState(() => ambientLightsService.get());
  const [sponsorBlockOn, setSponsorBlockOn] = useState(() => sponsorBlockService.isEnabled());
  const [adGuardSnap, setAdGuardSnap] = useState(() => adGuardService.getSnapshot());
  const [cacheStats, setCacheStats] = useState<AppCacheStats | null>(null);
  const [isCleaningCache, setIsCleaningCache] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [diagNotice, setDiagNotice] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  useEffect(() => {
    const api = getDesktopApi();
    if (api?.windowControls?.getZoom) {
      void api.windowControls
        .getZoom()
        .then((z) => {
          if (Number.isFinite(z)) setZoomPercent(Math.round(z * 100));
        })
        .catch(() => undefined);
    }
  }, []);

  const handleZoomChange = (action: 'in' | 'out' | 'reset') => {
    const api = getDesktopApi();
    if (api?.windowControls?.setZoom) {
      void api.windowControls
        .setZoom(action)
        .then((z) => {
          if (Number.isFinite(z)) setZoomPercent(Math.round(z * 100));
        })
        .catch(() => undefined);
      return;
    }
    setZoomPercent((prev) => {
      const next =
        action === 'reset'
          ? 100
          : Math.max(70, Math.min(150, prev + (action === 'in' ? 10 : -10)));
      if (typeof document !== 'undefined') {
        document.documentElement.style.zoom = `${next}%`;
      }
      return next;
    });
  };
  const updaterSnap = useSyncExternalStore(
    appUpdaterService.subscribe,
    appUpdaterService.getSnapshot,
    appUpdaterService.getSnapshot
  );
  const hasPendingUpdate =
    updaterSnap.status === 'available' || updaterSnap.status === 'ready_to_install';

  useEffect(() => {
    if (tab !== 'system') return;
    let active = true;
    void getAppCacheStats().then((stats) => {
      if (active) setCacheStats(stats);
    });
    return () => {
      active = false;
    };
  }, [tab]);

  const handleClearCache = async (includeOfflineAudio: boolean) => {
    if (isCleaningCache) return;
    setIsCleaningCache(true);
    setCleanupNotice(null);
    try {
      const res = await clearAppCache({ includeOfflineAudio });
      const nextStats = await getAppCacheStats();
      setCacheStats(nextStats);
      const freedParts: string[] = [];
      if (res.clearedEntries > 0) freedParts.push(`${res.clearedEntries} entradas`);
      if (res.freedOfflineBytes > 0) freedParts.push(formatBytes(res.freedOfflineBytes));
      if (res.clearedSwCaches > 0) freedParts.push(`${res.clearedSwCaches} cachés web`);
      if (res.freedHeapMB > 0) freedParts.push(`-${res.freedHeapMB} MB RAM`);
      setCleanupNotice(
        freedParts.length > 0
          ? `Optimizado (${freedParts.join(' · ')})`
          : 'Memoria y caché optimizadas al máximo'
      );
    } finally {
      setIsCleaningCache(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    const u1 = glassAppearanceService.subscribe(() => setGlassSettings(glassAppearanceService.get()));
    const u2 = sleepTimerService.subscribe(() => setSleepSnap(sleepTimerService.getSnapshot()));
    const u3 = streamingPrefsService.subscribe(() => setStreamingPrefs(streamingPrefsService.get()));
    const u4 = standbyClockService.subscribe(() => setStandbyEnabled(standbyClockService.isEnabled()));
    const u5 = ambientLightsService.subscribe(() => setLightsCfg(ambientLightsService.get()));
    const u6 = sponsorBlockService.subscribe(() => setSponsorBlockOn(sponsorBlockService.isEnabled()));
    const u7 = miniIslandService.subscribe(() => setMiniIslandCfg(miniIslandService.get()));
    const u8 = adGuardService.subscribe(() => setAdGuardSnap(adGuardService.getSnapshot()));
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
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
    currentTrack,
    visualizerMode,
    blobSettings,
    cameraPreset,
    setCameraPreset,
    setVisualizerSettingsOpen,
    eqBands,
    setEqBandGain,
    lyricsOffset,
    setLyricsOffset,
    audioSpeed,
    dspSpeedMode,
    setDspSpeedMode,
    reverbPreset,
    setReverbPreset,
    vocalMode,
    setVocalMode,
    performanceTier,
    setPerformanceTier,
    updateBlobSettings,
    toggleShortcutsModal,
    setCommandPaletteOpen,
    setSessionStatsOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      visualizerMode: s.visualizerMode,
      blobSettings: s.blobSettings,
      cameraPreset: s.cameraPreset,
      setCameraPreset: s.setCameraPreset,
      setVisualizerSettingsOpen: s.setVisualizerSettingsOpen,
      eqBands: s.eqBands,
      setEqBandGain: s.setEqBandGain,
      lyricsOffset: s.lyricsOffset,
      setLyricsOffset: s.setLyricsOffset,
      audioSpeed: s.audioSpeed,
      dspSpeedMode: s.dspSpeedMode,
      setDspSpeedMode: s.setDspSpeedMode,
      reverbPreset: s.reverbPreset,
      setReverbPreset: s.setReverbPreset,
      vocalMode: s.vocalMode,
      setVocalMode: s.setVocalMode,
      performanceTier: s.performanceTier,
      setPerformanceTier: s.setPerformanceTier,
      updateBlobSettings: s.updateBlobSettings,
      toggleShortcutsModal: s.toggleShortcutsModal,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setSessionStatsOpen: s.setSessionStatsOpen,
    }))
  );

  // Bloque 1A: congelar blur pesado mientras el panel viaja al abrir/cerrar
  useEffect(() => {
    notifyGlassMotionActivity(190);
  }, [isOpen]);

  const showLivingBackdropSwitch = !isCoverFlowOpen && visualizerMode === 'blob';
  const showFloatingLyricsSwitch = !isCoverFlowOpen && visualizerMode !== 'lyrics_stage';
  const hasYouTubeVideo = Boolean(currentTrack?.youtubeId);
  const coverPalette = useChameleonPalette();
  const activeVizSchema = !isCoverFlowOpen ? getVizSchema(visualizerMode) : null;
  const activeVizPreset = activeVizSchema
    ? matchPreset(
        activeVizSchema,
        blobSettings as unknown as Record<string, unknown>,
        cameraPreset
      )
    : null;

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
    <motion.div
      role="dialog"
      aria-label="Estilo y ajustes del estudio"
      variants={iosPopoverVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className="aura-control-center-dialog absolute right-0 top-full mt-2.5 w-[min(calc(100vw-24px),410px)] max-h-[min(76dvh,calc(100dvh-196px))] overflow-y-auto liquid-glass-scrollbar ios-glass-sheet rounded-[28px] p-4 z-50 text-white select-none font-sans flex flex-col gap-3.5"
    >
          {/* Cabecera */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
            <div className="min-w-0">
              <h3 className="font-aesthetic text-[17px] text-white leading-tight truncate">Estilos y Escena</h3>
              <p className="font-editorial-serif italic text-[13.5px] text-white/60 mt-0.5 truncate">
                Personaliza el cristal, los presets y el fondo
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCommandPaletteOpen(true);
                onClose();
              }}
              className="h-8 px-3 rounded-full ios-glass-tile ios-press text-[11px] font-mono font-semibold text-white/80 hover:text-white cursor-pointer shrink-0"
              title="Búsqueda rápida de comandos (Ctrl+K)"
            >
              ⌘K
            </button>
          </div>

          {/* 3 Pestañas claras */}
          <IOSSegmentedControl
            options={[
              { id: 'glass', label: 'Apariencia' },
              { id: 'output', label: 'Salida y Sueño' },
              { id: 'system', label: 'Sistema' },
            ]}
            value={tab}
            onChange={setTab}
            layoutId="control-center-tabs"
            ariaLabel="Secciones de Estilo y Ajustes"
            className="w-full"
          />

          {/* ── TAB 1: APARIENCIA (Perfil GPU de Cristal · Ajuste fino · Escena) ── */}
          {tab === 'glass' && (() => {
            const glassProfile = glassSettings.profile;
            const profileDesc =
              glassProfile === 'performance'
                ? 'Sin blur pesado: vidrio tintado ligero para mantener 60+ fps en GPU integrada.'
                : glassProfile === 'quality'
                  ? 'Refracción profunda, escarcha 1.8x y mayor contraste especular Liquid Glass.'
                  : 'Diseño equilibrado de Aura3D: cristal líquido fluido con desenfoque adaptativo.';

            return (
              <div className="space-y-3">
                {/* -1. Selector de Arquitectura Visual: Liquid Glass vs Minimalista Uniforme (estilo Liner) */}
                <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-aesthetic text-[13.5px] text-white leading-tight">
                      Estilo de Interfaz
                    </span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-white/50">
                      {glassSettings.uiStyle === 'liner' ? 'MINIMALISTA' : 'LIQUID GLASS'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'liquid_glass' as const,
                          label: 'Liquid Glass',
                          desc: 'Cristal difuminado y dock flotante',
                        },
                        {
                          id: 'liner' as const,
                          label: 'Liner Minimal',
                          desc: 'Riel lateral uniforme y barra plana',
                        },
                      ]
                    ).map((opt) => {
                      const active = glassSettings.uiStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => glassAppearanceService.update({ uiStyle: opt.id })}
                          aria-pressed={active}
                          className={`group relative rounded-2xl p-2.5 text-left transition-all duration-200 cursor-pointer ios-press border ${
                            active
                              ? 'border-white/55 bg-white/[0.13] shadow-[0_8px_24px_-10px_rgba(255,255,255,0.28),inset_0_1px_0_rgba(255,255,255,0.25)]'
                              : 'border-white/[0.10] bg-white/[0.035] hover:bg-white/[0.07] hover:border-white/25'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute top-2 right-2 z-10 h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                            />
                          )}
                          {/* Miniatura visual inspirada en Liner ThemePicker.tsx */}
                          <div
                            aria-hidden="true"
                            className="relative h-14 w-full rounded-xl overflow-hidden border border-white/[0.08] mb-2 flex p-1.5 gap-1"
                            style={{
                              background:
                                opt.id === 'liner'
                                  ? '#070709'
                                  : 'radial-gradient(circle at 25% 25%, rgba(56,189,248,0.28), #07080f 75%)',
                            }}
                          >
                            {opt.id === 'liner' ? (
                              <>
                                <span className="w-2.5 rounded-[4px] bg-[#141416] border border-white/[0.08] flex flex-col items-center py-1 gap-1">
                                  <span className="w-1 h-1 rounded-full bg-white/80" />
                                  <span className="w-1 h-1 rounded-full bg-white/30" />
                                  <span className="w-1 h-1 rounded-full bg-white/30 mt-auto" />
                                </span>
                                <span className="flex-1 flex flex-col gap-1">
                                  <span className="flex-1 rounded-[5px] bg-[#121214] border border-white/[0.08]" />
                                  <span className="h-2.5 rounded-[4px] bg-[#161618] border border-white/[0.08]" />
                                </span>
                              </>
                            ) : (
                              <span className="flex-1 flex flex-col items-center justify-between py-0.5">
                                <span className="w-12 h-1.5 rounded-full bg-white/25" />
                                <span className="w-5 h-5 rounded-full bg-white/20 border border-white/35" />
                                <span className="w-16 h-2.5 rounded-full bg-white/20 border border-white/30" />
                              </span>
                            )}
                          </div>
                          <span className="block text-[11.5px] font-semibold text-white leading-tight">
                            {opt.label}
                          </span>
                          <span className="block text-[9.5px] text-white/55 leading-snug mt-0.5 line-clamp-1">
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 0. Presets Integrales 1-Clic (combinan Cristal + Fondo + Contraste al instante) */}
                <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-aesthetic text-[13.5px] text-white leading-tight">
                      Estilos Rápidos de Estudio
                    </span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-white/48">
                      1 clic
                    </span>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
                    {STUDIO_LOOK_PRESETS.map((look) => (
                      <button
                        key={look.id}
                        type="button"
                        onClick={() => look.apply(updateBlobSettings as (p: Record<string, unknown>) => void)}
                        title={look.desc}
                        className="shrink-0 flex items-center gap-2 rounded-full pl-2 pr-3 py-1.5 ios-glass-tile ios-press border border-white/[0.10] hover:border-white/25 text-white/88 hover:text-white transition-[transform,background-color,border-color] duration-150 cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                          style={{ background: look.swatch }}
                        />
                        <span className="text-[11px] font-semibold whitespace-nowrap">{look.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* A. Perfil GPU de Cristal (estilo Square: Rendimiento | Equilibrado | Calidad) */}
                <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-aesthetic text-[13.5px] text-white leading-tight">
                      Perfil de Cristal GPU
                    </span>
                    <span className="font-mono tabular-nums text-[10px] uppercase tracking-wider text-white/50">
                      {glassProfile === 'performance' ? 'GPU LITE' : glassProfile === 'quality' ? 'ULTRA GLASS' : 'BALANCED'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['performance', 'Optimizado', Zap],
                        ['balanced', 'Equilibrado', SlidersHorizontal],
                        ['quality', 'Calidad', Sparkles],
                      ] as const
                    ).map(([id, label, Icon]) => {
                      const active = glassProfile === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            glassAppearanceService.setProfile(id);
                            const ps = usePlayerStore.getState();
                            ps.setAutoQuality(false);
                            ps.setPerformanceTier(profileToPerformanceTier(id));
                          }}
                          aria-pressed={active}
                          className={`h-9 px-2 rounded-full text-[11px] font-semibold flex items-center justify-center gap-1.5 border transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press ${
                            active
                              ? 'ios-pill-active border-transparent'
                              : 'ios-glass-tile text-white/75 hover:text-white border-white/[0.09]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <p className="font-editorial-serif italic text-[12.5px] text-white/60 leading-snug">
                    {profileDesc}
                  </p>

                  <div className="pt-1 border-t border-white/[0.08] divide-y divide-white/[0.08]">
                    <AppleSwitchRow
                      icon={<Sparkles className="w-4 h-4" />}
                      title="Bordes de Cristal"
                      description="Aplica bisel óptico en tarjetas, reproductor, portadas y vídeos"
                      checked={glassSettings.rainbowEdge}
                      disabled={glassSettings.liteMode}
                      onToggle={() =>
                        glassAppearanceService.update({ rainbowEdge: !glassSettings.rainbowEdge })
                      }
                    />
                    {glassSettings.rainbowEdge && !glassSettings.liteMode && (
                      <div className="pt-1.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-white/75 font-medium">Acabado de interfaz</span>
                          <span className="text-white/55">
                            {GLASS_MATERIAL_PRESETS.find((p) => p.id === glassSettings.materialPreset)?.label || 'Obsidiana Cáustica'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {GLASS_MATERIAL_PRESETS.map((preset) => {
                            const selected = glassSettings.materialPreset === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  glassAppearanceService.update({
                                    materialPreset: preset.id as GlassMaterialPreset,
                                    causticBevel: preset.id === 'caustic',
                                    rainbowEdge: true,
                                  })
                                }
                                title={preset.desc}
                                className={`flex items-center gap-2 rounded-2xl px-2.5 py-2 text-left transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press border ${
                                  selected
                                    ? 'ios-pill-active border-transparent'
                                    : 'ios-glass-tile text-white/85 hover:text-white border-white/[0.08]'
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className="w-5 h-5 rounded-full shrink-0 border border-white/25"
                                  style={{ background: preset.swatch }}
                                />
                                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">
                                  {preset.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <AppleSwitchRow
                      icon={<Moon className="w-4 h-4" />}
                      title="Negro Puro OLED"
                      description="Fondo #000000 para pantallas AMOLED"
                      checked={glassSettings.oledBlack}
                      onToggle={() => glassAppearanceService.update({ oledBlack: !glassSettings.oledBlack })}
                    />
                  </div>
                </div>

                {/* A1. Personalización Liquid (inspirada en Mochy-Music: Botones, Esquinas, Tinte y Pulso Táctil) */}
                {glassSettings.uiStyle !== 'liner' && (
                  <div className="liquify-card rounded-[20px] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-aesthetic text-[13.5px] text-white leading-tight">
                        Personalización Liquid
                      </span>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-white/50">
                        Botones · Esquinas
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-white/70 block">
                        Estilo de botones
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {GLASS_BUTTON_STYLES.map((opt) => {
                          const selected = glassSettings.buttonStyle === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => glassAppearanceService.update({ buttonStyle: opt.id })}
                              aria-pressed={selected}
                              title={opt.desc}
                              className={`h-8 px-2.5 rounded-xl text-[11px] font-semibold border transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press text-left truncate ${
                                selected
                                  ? 'ios-pill-active border-transparent'
                                  : 'ios-glass-tile text-white/80 hover:text-white border-white/[0.08]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-medium text-white/70 block">
                        Geometría de esquinas
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {GLASS_CORNER_STYLES.map((opt) => {
                          const selected = glassSettings.cornerStyle === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => glassAppearanceService.update({ cornerStyle: opt.id })}
                              aria-pressed={selected}
                              title={opt.desc}
                              className={`h-8 px-2 rounded-full text-[11px] font-semibold border transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press truncate ${
                                selected
                                  ? 'ios-pill-active border-transparent'
                                  : 'ios-glass-tile text-white/80 hover:text-white border-white/[0.08]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-1 border-t border-white/[0.08] divide-y divide-white/[0.08]">
                      <AppleSwitchRow
                        icon={<Palette className="w-4 h-4" />}
                        title="Tinte de Portada"
                        description="Tiñe botones activos, buscadores y foco con la carátula"
                        checked={glassSettings.coverTint}
                        onToggle={() => glassAppearanceService.update({ coverTint: !glassSettings.coverTint })}
                      />
                      <AppleSwitchRow
                        icon={<Zap className="w-4 h-4" />}
                        title="Respuesta Táctil Líquida"
                        description="Compresión física elástica GPU al pulsar controles e ítems"
                        checked={glassSettings.liquidPress}
                        onToggle={() => glassAppearanceService.update({ liquidPress: !glassSettings.liquidPress })}
                      />
                    </div>
                  </div>
                )}

                {/* A2. Personalización de Escena y Presets del visualizador activo */}
                {activeVizSchema && activeVizSchema.presets.length > 0 && (
                  <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-aesthetic text-[13.5px] text-white leading-tight block truncate">
                          Escena · {activeVizSchema.title}
                        </span>
                        <span className="text-[11px] text-white/55 block truncate">
                          {activeVizPreset ? activeVizPreset.name : 'Personalizado'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          setVisualizerSettingsOpen(true);
                        }}
                        className="h-7 px-2.5 rounded-full ios-glass-tile ios-press inline-flex items-center gap-1 text-[10.5px] font-semibold text-white/85 hover:text-white cursor-pointer shrink-0"
                        title="Abrir panel completo de personalización"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>Avanzado</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {activeVizSchema.presets.map((preset) => {
                        const selected = activeVizPreset?.id === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              updateBlobSettings({
                                ...presetSettings(activeVizSchema, preset),
                                backgroundAtmosphere: 'none',
                              } as never);
                              if (preset.camera) setCameraPreset(preset.camera);
                            }}
                            title={preset.desc}
                            className={`rounded-2xl px-2.5 py-2 text-left transition-[transform,background-color,border-color,color] duration-150 cursor-pointer ios-press border ${
                              selected
                                ? 'ios-pill-active border-transparent'
                                : 'ios-glass-tile text-white/82 hover:text-white border-white/[0.08]'
                            }`}
                          >
                            <span className="block text-[11.5px] font-semibold leading-tight truncate">
                              {preset.name}
                            </span>
                            <span
                              className={`block text-[10px] leading-snug mt-0.5 line-clamp-1 ${
                                selected ? 'text-[#05080f]/65' : 'text-white/48'
                              }`}
                            >
                              {preset.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* A3. Fondos Reactivos desplegables + Estudio de Personalización */}
                {!isCoverFlowOpen && (
                  <ReactiveBackgroundsSection
                    blobSettings={blobSettings}
                    updateBlobSettings={updateBlobSettings}
                    coverPrimary={coverPalette.primary}
                    coverSecondary={coverPalette.secondary}
                  />
                )}

                {/* B. Ajuste fino de Cristal */}
                <div className="liquify-card rounded-[20px] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-aesthetic text-[13.5px] text-white leading-tight">
                      Ajuste fino de Cristal
                    </span>
                    <button
                      type="button"
                      onClick={() => glassAppearanceService.reset()}
                      className="h-7 px-2.5 rounded-full ios-glass-tile inline-flex items-center gap-1 text-[10.5px] font-semibold text-white/80 hover:text-white cursor-pointer ios-press shrink-0"
                      title="Volver a los valores por defecto"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restablecer</span>
                    </button>
                  </div>

                  {glassSettings.liteMode && (
                    <p className="font-editorial-serif italic text-[12px] text-white/55 px-2.5 py-1.5 rounded-[14px] bg-white/[0.04] border border-white/[0.08]">
                      Modo Ligero GPU fija el desenfoque para priorizar fluidez. Cambia a Normal para ajustar.
                    </p>
                  )}

                  <div
                    className={`divide-y divide-white/[0.08] transition-opacity ${
                      glassSettings.liteMode ? 'opacity-45 pointer-events-none' : ''
                    }`}
                  >
                    <label className="block py-2 first:pt-0 space-y-1.5">
                      <span className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-white/80 font-medium">Blur (Desenfoque)</span>
                        <span className="font-mono tabular-nums text-[11px] text-white/90">
                          {glassSettings.blurPx}px
                        </span>
                      </span>
                      <input
                        type="range"
                        min={8}
                        max={44}
                        step={2}
                        disabled={glassSettings.liteMode}
                        value={glassSettings.blurPx}
                        onChange={(e) => glassAppearanceService.update({ blurPx: Number(e.target.value) })}
                        className="w-full h-1.5 cursor-pointer"
                      />
                    </label>

                    <label className="block py-2 space-y-1.5">
                      <span className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-white/80 font-medium">Tinte (Opacidad)</span>
                        <span className="font-mono tabular-nums text-[11px] text-white/90">
                          {Math.round(glassSettings.tintOpacity * 100)}%
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.02}
                        max={0.32}
                        step={0.02}
                        disabled={glassSettings.liteMode}
                        value={glassSettings.tintOpacity}
                        onChange={(e) => glassAppearanceService.update({ tintOpacity: Number(e.target.value) })}
                        className="w-full h-1.5 cursor-pointer"
                      />
                    </label>

                    <label className="block py-2 last:pb-0 space-y-1.5">
                      <span className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-white/80 font-medium">Escarcha (Saturación)</span>
                        <span className="font-mono tabular-nums text-[11px] text-white/90">
                          {glassSettings.frostLevel.toFixed(1)}x
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.8}
                        max={2.0}
                        step={0.1}
                        disabled={glassSettings.liteMode}
                        value={glassSettings.frostLevel}
                        onChange={(e) => glassAppearanceService.update({ frostLevel: Number(e.target.value) })}
                        className="w-full h-1.5 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* C. Escena y Borde Luminoso */}
                <div className="liquify-card rounded-[20px] overflow-hidden divide-y divide-white/[0.08]">
                  <AppleSwitchRow
                    icon={<Film className="w-4 h-4" />}
                    title="Fondo Canvas (Video)"
                    description={
                      hasYouTubeVideo
                        ? 'Video ambiental en bucle detrás de la escena'
                        : 'Disponible al reproducir una pista de YouTube'
                    }
                    checked={glassSettings.canvasBackdrop}
                    disabled={!hasYouTubeVideo && !glassSettings.canvasBackdrop}
                    onToggle={() =>
                      glassAppearanceService.update({ canvasBackdrop: !glassSettings.canvasBackdrop })
                    }
                  />

                  {showLivingBackdropSwitch && (
                    <AppleSwitchRow
                      icon={<Image className="w-4 h-4" />}
                      title="Fondo vivo de portada"
                      description="Carátula difuminada detrás de Rainbow Void"
                      checked={livingAlbumBackdrop}
                      onToggle={toggleLivingAlbumBackdrop}
                    />
                  )}

                  {showFloatingLyricsSwitch && (
                    <AppleSwitchRow
                      icon={<AlignCenter className="w-4 h-4" />}
                      title="Letras flotantes"
                      description="Muestra el verso actual sobre el visualizador"
                      checked={floatingLyricsStrip}
                      onToggle={toggleFloatingLyricsStrip}
                    />
                  )}

                  <div className="p-3.5 space-y-2">
                    <span className="flex items-center gap-1.5 font-aesthetic text-[13px] text-white">
                      <ScanLine className="w-3.5 h-3.5 text-white/75" />
                      Borde luminoso
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          ['off', 'Off'],
                          ['perimeter25', 'Perímetro'],
                          ['orbit', 'Órbita'],
                          ['pulse', 'Pulso'],
                        ] as ReadonlyArray<[EdgeLightMode, string]>
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setEdgeLightMode(id)}
                          className={`h-8 rounded-full text-[11px] font-medium transition-all cursor-pointer border ${
                            edgeLightMode === id
                              ? 'ios-pill-active border-transparent font-bold'
                              : 'ios-glass-tile text-white/70 border-white/[0.09] hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* D. Barra Flotante al Minimizar (Presets de diseño y posición) */}
                <div className="liquify-card rounded-[20px] p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white leading-tight">
                      <LayoutTemplate className="w-3.5 h-3.5 text-white/75" />
                      Diseño al Minimizar
                    </span>
                    {isDesktopApp() && miniIslandCfg.enabled && (
                      <button
                        type="button"
                        onClick={() => miniIslandService.preview()}
                        className="h-7 px-2.5 rounded-full ios-glass-tile ios-press inline-flex items-center gap-1 text-[10.5px] font-semibold text-white/85 hover:text-white cursor-pointer shrink-0"
                        title="Ver vista previa de la barra flotante durante 3.5 s"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Probar</span>
                      </button>
                    )}
                  </div>

                  <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] overflow-hidden">
                    <AppleSwitchRow
                      icon={<Minimize className="w-4 h-4" />}
                      title="Barra flotante al minimizar"
                      description="Muestra controles Liquid Glass sobre el escritorio"
                      checked={miniIslandCfg.enabled}
                      onToggle={() => miniIslandService.update({ enabled: !miniIslandCfg.enabled })}
                    />
                  </div>

                  {miniIslandCfg.enabled && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        {MINI_ISLAND_PRESETS.map((preset) => {
                          const active = miniIslandCfg.preset === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => miniIslandService.update({ preset: preset.id })}
                              aria-pressed={active}
                              className={`rounded-2xl px-3 py-2 text-left border transition-all cursor-pointer ios-press ${
                                active
                                  ? 'ios-pill-active border-transparent'
                                  : 'ios-glass-tile text-white/80 hover:text-white border-white/[0.09]'
                              }`}
                            >
                              <div className="text-[11.5px] font-semibold leading-tight truncate">
                                {preset.label}
                              </div>
                              <div
                                className={`text-[10px] leading-snug mt-0.5 line-clamp-1 ${
                                  active ? 'text-[#05080f]/70' : 'text-white/48'
                                }`}
                              >
                                {preset.description}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.08]">
                        <span className="text-[11px] font-medium text-white/65">Posición</span>
                        <div className="grid grid-cols-3 gap-1">
                          {MINI_ISLAND_POSITIONS.map((pos) => {
                            const active = miniIslandCfg.position === pos.id;
                            return (
                              <button
                                key={pos.id}
                                type="button"
                                onClick={() => miniIslandService.update({ position: pos.id })}
                                aria-pressed={active}
                                className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold transition-all cursor-pointer border ${
                                  active
                                    ? 'ios-pill-active border-transparent'
                                    : 'ios-glass-tile text-white/70 hover:text-white border-white/[0.09]'
                                }`}
                              >
                                {pos.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ── TAB 2: SALIDA, SUEÑO Y STREAMING ── */}
          {tab === 'output' && (
            <div className="space-y-3">
              {/* 1. Perfil por salida */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                    <Speaker className="w-3.5 h-3.5 text-white/75" />
                    Dispositivo de salida
                  </span>
                  <span className="text-[10.5px] text-white/50">Guarda EQ y sync</span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {AUDIO_OUTPUT_PROFILES.map((profile) => (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => handleSelectOutputProfile(profile.id)}
                      className={`h-9 rounded-full text-xs font-semibold border transition-all cursor-pointer ios-press ${
                        activeOutput === profile.id
                          ? 'ios-pill-active border-transparent'
                          : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                      }`}
                    >
                      {profile.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                  <div>
                    <div className="text-xs font-semibold text-white">Compensación de letras</div>
                    <div className="text-[10.5px] text-white/48">Útil para latencia Bluetooth</div>
                  </div>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(lyricsOffset - 0.1)}
                      className="h-7 px-2 rounded-full hover:bg-white/[0.12] text-[11px] font-mono text-white cursor-pointer"
                    >
                      −0.1s
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(0)}
                      className="h-7 px-2 rounded-full bg-white/[0.10] text-[11px] font-mono tabular-nums text-white min-w-[50px] text-center cursor-pointer"
                    >
                      {lyricsOffset > 0 ? `+${lyricsOffset.toFixed(2)}s` : `${lyricsOffset.toFixed(2)}s`}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustLyricsOffset(lyricsOffset + 0.1)}
                      className="h-7 px-2 rounded-full hover:bg-white/[0.12] text-[11px] font-mono text-white cursor-pointer"
                    >
                      +0.1s
                    </button>
                  </div>
                </div>

                {/* Presets rápidos de audio en 1 clic (estilo Square AudioEffects) */}
                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-white font-semibold">Estilos rápidos de audio</span>
                    <span className="text-white/50 tabular-nums">{audioSpeed.toFixed(2)}×</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        {
                          id: 'normal',
                          label: 'Normal',
                          active: dspSpeedMode === 'normal' && reverbPreset === 'off' && vocalMode === 'off',
                          apply: () => {
                            setDspSpeedMode('normal');
                            setReverbPreset('off');
                            setVocalMode('off');
                          },
                        },
                        {
                          id: 'slowed',
                          label: 'Slowed + Reverb',
                          active: dspSpeedMode === 'slowed',
                          apply: () => {
                            setDspSpeedMode('slowed');
                            setReverbPreset('cathedral');
                            setVocalMode('off');
                          },
                        },
                        {
                          id: 'spedup',
                          label: 'Sped Up',
                          active: dspSpeedMode === 'nightcore',
                          apply: () => {
                            setDspSpeedMode('nightcore');
                            setReverbPreset('off');
                            setVocalMode('off');
                          },
                        },
                        {
                          id: 'karaoke',
                          label: 'Karaoke (Sin voz)',
                          active: vocalMode === 'karaoke',
                          apply: () => {
                            setDspSpeedMode('normal');
                            setVocalMode('karaoke');
                          },
                        },
                      ] as const
                    ).map((fx) => (
                      <button
                        key={fx.id}
                        type="button"
                        onClick={fx.apply}
                        className={`h-8 rounded-full text-[11px] font-semibold border transition-all cursor-pointer ios-press ${
                          fx.active
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/78 border-white/[0.09] hover:text-white'
                        }`}
                      >
                        {fx.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Salida física de audio (setSinkId: Auriculares Bluetooth / DAC USB / Altavoces / HDMI) */}
                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-white/62">
                      Dispositivo de salida (Hardware)
                    </span>
                    <button
                      type="button"
                      onClick={() => void audioOutputDeviceService.refresh()}
                      className="text-[10.5px] font-semibold text-white/60 hover:text-white cursor-pointer"
                    >
                      Actualizar
                    </button>
                  </div>
                  <select
                    aria-label="Dispositivo de salida de audio"
                    value={hwOutputSnap.selectedDeviceId}
                    onChange={(e) => void audioOutputDeviceService.selectDevice(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-white/[0.06] border border-white/[0.12] text-[12px] text-white outline-none focus:border-white/35 cursor-pointer"
                  >
                    <option value={SYSTEM_DEFAULT_DEVICE_ID} className="bg-[#0b0d14] text-white">
                      {hwOutputSnap.defaultDeviceLabel
                        ? `Predeterminado (${hwOutputSnap.defaultDeviceLabel})`
                        : 'Predeterminado del sistema'}
                    </option>
                    {hwOutputSnap.devices.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId} className="bg-[#0b0d14] text-white">
                        {dev.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Velocidad precisa + Conservar tono (inspirado en Liner SpeedPitchPicker) */}
                <div className="pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-white/62">
                      Velocidad de estudio ({speedState.rate.toFixed(2)}×)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextPitch = !speedState.preservePitch;
                        AudioEngine.getInstance().setPlaybackSpeed(speedState.rate, nextPitch);
                        setSpeedState({ rate: speedState.rate, preservePitch: nextPitch });
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                        speedState.preservePitch
                          ? 'bg-white/14 border-white/25 text-white'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                      }`}
                      title="Activa para mantener la afinación original; desactiva para efecto vinilo/slowed"
                    >
                      {speedState.preservePitch ? 'Tono original' : 'Tono libre (Vinilo)'}
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[0.75, 0.85, 1.0, 1.15, 1.25].map((rate) => {
                      const active = Math.abs(speedState.rate - rate) < 0.01;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            AudioEngine.getInstance().setPlaybackSpeed(rate, speedState.preservePitch);
                            setSpeedState({ rate, preservePitch: speedState.preservePitch });
                          }}
                          className={`h-7 rounded-full text-[10.5px] font-mono font-semibold border cursor-pointer ios-press ${
                            active
                              ? 'ios-pill-active border-transparent'
                              : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                          }`}
                        >
                          {rate}×
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 2. Temporizador de sueño (grilla ordenada 3 columnas) */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                    <Moon className="w-3.5 h-3.5 text-white/75" />
                    Temporizador de Sueño
                  </span>
                  {sleepSnap.active ? (
                    <span className="text-xs font-mono font-semibold text-emerald-300 tabular-nums">
                      {sleepSnap.mode === 'end_of_track'
                        ? 'Al terminar pista'
                        : `Apaga en ${formatSleepRemaining(sleepSnap.remainingMs)}`}
                    </span>
                  ) : (
                    <span className="text-[10.5px] text-white/48">Fade-out 6s</span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[5, 15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => sleepTimerService.startMinutes(mins)}
                      className={`h-8 rounded-full text-[11px] font-semibold border transition-all cursor-pointer ios-press ${
                        sleepSnap.mode === 'minutes' && sleepSnap.requestedMinutes === mins
                          ? 'ios-pill-active border-transparent'
                          : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => sleepTimerService.startEndOfTrack()}
                    className={`h-8 rounded-full text-[11px] font-semibold border transition-all cursor-pointer ios-press ${
                      sleepSnap.mode === 'end_of_track'
                        ? 'ios-pill-active border-transparent'
                        : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                    }`}
                  >
                    Fin pista
                  </button>
                </div>

                {sleepSnap.active && (
                  <button
                    type="button"
                    onClick={() => sleepTimerService.cancel()}
                    className="w-full h-8 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-200 border border-rose-400/35 hover:bg-rose-500/30 transition-colors cursor-pointer"
                  >
                    Cancelar temporizador
                  </button>
                )}
              </div>

              {/* 3. Calidad de video YouTube + Streaming y Offline */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                    <Film className="w-3.5 h-3.5 text-white/75" />
                    Calidad de video YouTube
                  </span>
                  <span className="text-[10.5px] font-mono text-white/60">
                    {(() => {
                      const prefLabel = streamingPrefsService.getYouTubeQualityPreference(true).label;
                      const liveQ = streamingPrefsService.getActivePlaybackQuality().label;
                      return liveQ ? `${prefLabel} · ${liveQ}` : prefLabel;
                    })()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['high', 'Más alta'],
                      ['medium', 'Medio'],
                      ['saver', 'Ahorro datos'],
                    ] as ReadonlyArray<[StreamingQualityMode, string]>
                  ).map(([id, label]) => {
                    const activeQuality =
                      streamingPrefs.qualityMode === 'auto' ? 'medium' : streamingPrefs.qualityMode;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => streamingPrefsService.setQualityMode(id)}
                        aria-pressed={activeQuality === id}
                        className={`h-8 rounded-full text-[11px] font-semibold border transition-all cursor-pointer ios-press ${
                          activeQuality === id
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-white/55 leading-snug">
                  {streamingPrefsService.getYouTubeQualityPreference(true).description}
                </p>

                <div className="pt-1 border-t border-white/[0.08] divide-y divide-white/[0.06]">
                  <AppleSwitchRow
                    icon={<Sparkles className="w-4 h-4" />}
                    title="Bloqueador de anuncios (Spotify Free y YT)"
                    description={
                      adGuardSnap.blockedCount > 0
                        ? `Activo por defecto · ${adGuardSnap.blockedCount} anuncios bloqueados`
                        : 'Activo por defecto · Reproduce Spotify Free y YouTube sin anuncios'
                    }
                    checked={adGuardSnap.enabled}
                    onToggle={() => adGuardService.setEnabled(!adGuardSnap.enabled)}
                  />
                  <AppleSwitchRow
                    icon={<Zap className="w-4 h-4" />}
                    title="SponsorBlock en YouTube"
                    description="Salta intros mudas, anuncios y secciones sin música"
                    checked={sponsorBlockOn}
                    onToggle={() => sponsorBlockService.setEnabled(!sponsorBlockOn)}
                  />
                  <AppleSwitchRow
                    icon={<Wifi className="w-4 h-4" />}
                    title="Modo Solo Offline"
                    description="Muestra solo pistas locales y guardadas sin conexión"
                    checked={streamingPrefs.offlineOnly}
                    onToggle={() => streamingPrefsService.setOfflineOnly(!streamingPrefs.offlineOnly)}
                  />
                  <AppleSwitchRow
                    icon={<Wifi className="w-4 h-4" />}
                    title="Solo descargas por Wi-Fi"
                    description="Evita guardar audio offline en datos móviles"
                    checked={streamingPrefs.wifiOnlyDownloads}
                    onToggle={() =>
                      streamingPrefsService.setWifiOnlyDownloads(!streamingPrefs.wifiOnlyDownloads)
                    }
                  />
                  <AppleSwitchRow
                    icon={<Sparkles className="w-4 h-4" />}
                    title="Auto-cachear favoritos"
                    description="Guarda tus canciones con corazón sin duplicar espacio"
                    checked={streamingPrefs.autoCacheFavorites}
                    onToggle={() =>
                      streamingPrefsService.setAutoCacheFavorites(!streamingPrefs.autoCacheFavorites)
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* ── TAB 3: SISTEMA (Ordenado: Ventana y GPU · Acciones Rápidas · Modos · Mantenimiento) ── */}
          {tab === 'system' && (
            <div className="space-y-3">
              {/* 1. Ventana y Rendimiento GPU */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                      <Maximize className="w-3.5 h-3.5 text-white/75" />
                      Zoom de interfaz
                    </span>
                    <p className="text-[11px] text-white/50 mt-0.5 truncate">
                      Ctrl + / − / 0 o Ctrl + rueda
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] shrink-0">
                    <button
                      type="button"
                      onClick={() => handleZoomChange('out')}
                      aria-label="Alejar interfaz"
                      className="w-7 h-7 rounded-full text-xs font-bold text-white/80 hover:text-white hover:bg-white/[0.12] cursor-pointer"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => handleZoomChange('reset')}
                      title="Restablecer zoom al 100%"
                      className="h-7 px-2 rounded-full text-[11px] font-mono tabular-nums font-semibold text-white hover:bg-white/[0.10] cursor-pointer"
                    >
                      {zoomPercent}%
                    </button>
                    <button
                      type="button"
                      onClick={() => handleZoomChange('in')}
                      aria-label="Acercar interfaz"
                      className="w-7 h-7 rounded-full text-xs font-bold text-white/80 hover:text-white hover:bg-white/[0.12] cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-white/[0.08] space-y-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Gauge className="w-3.5 h-3.5 text-white/75" />
                    Rendimiento de Visualizadores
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
                        className={`h-8 rounded-full text-xs font-semibold border transition-all cursor-pointer ios-press ${
                          performanceTier === id
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/75 border-white/[0.09] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 2. Acciones Rápidas (grilla 2×2 simétrica y ordenada) */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                <span className="font-aesthetic text-[13.5px] text-white block">Acciones Rápidas</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSessionStatsOpen(true);
                      onClose();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <BarChart2 className="w-4 h-4 text-white/80 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Estadísticas</div>
                      <div className="text-[10px] text-white/48 truncate">Wrapped PNG</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      toggleShortcutsModal();
                      onClose();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Keyboard className="w-4 h-4 text-white/80 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Atajos</div>
                      <div className="text-[10px] text-white/48 truncate">Teclado rápido</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleFullscreen();
                      onClose();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize className="w-4 h-4 text-white/80 shrink-0" />
                    ) : (
                      <Maximize className="w-4 h-4 text-white/80 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">
                        {isFullscreen ? 'Salir Pantalla' : 'Pantalla Full'}
                      </div>
                      <div className="text-[10px] text-white/48 truncate">Expandir vista</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      updateBlobSettings({ isUiHidden: true });
                      onClose();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4 text-white/80 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Modo Galería</div>
                      <div className="text-[10px] text-white/48 truncate">Ocultar UI (Tecla H)</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openAccountConnectModal();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <UserRound className="w-4 h-4 text-white/80 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Conectar cuenta</div>
                      <div className="text-[10px] text-white/48 truncate">YouTube / Spotify</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openStatsForNerdsModal();
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Gauge className="w-4 h-4 text-sky-300 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Stats para Nerds</div>
                      <div className="text-[10px] text-white/48 truncate">Audio, DRM y latencia</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      usePlayerStore.getState().setHasStarted(false);
                    }}
                    className="rounded-2xl ios-glass-tile ios-press p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <Info className="w-4 h-4 text-white/80 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white truncate">Info de Auralis</div>
                      <div className="text-[10px] text-white/48 truncate">Ver presentación</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* 3. Modos Ambientales (StandBy + WLED) */}
              <div className="liquify-card rounded-[20px] px-3 py-1.5 divide-y divide-white/[0.08]">
                <AppleSwitchRow
                  icon={<Clock className="w-4 h-4" />}
                  title="Modo Reloj StandBy (en Zen)"
                  description="Reloj editorial difuminado y portada en reposo"
                  checked={standbyEnabled}
                  onToggle={() => standbyClockService.setEnabled(!standbyEnabled)}
                />

                <div className="py-1 space-y-2">
                  <AppleSwitchRow
                    icon={<Sparkles className="w-4 h-4" />}
                    title="Luces Ambientales (WLED)"
                    description="Proyecta el color de la portada a tiras LED"
                    checked={lightsCfg.enabled}
                    onToggle={() => ambientLightsService.update({ enabled: !lightsCfg.enabled })}
                  />
                  {lightsCfg.enabled && (
                    <div className="space-y-2 px-3 pb-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={lightsCfg.endpoint}
                          onChange={(e) => ambientLightsService.update({ endpoint: e.target.value })}
                          placeholder="192.168.1.50 o URL webhook..."
                          className="flex-1 h-8 px-3 rounded-[14px] bg-white/[0.06] border border-white/[0.12] text-[11.5px] font-mono text-white placeholder:text-white/35 focus:outline-none focus:border-white/35"
                        />
                        <button
                          type="button"
                          onClick={() => void ambientLightsService.syncColor('#ffffff', true)}
                          className="h-8 px-3 rounded-full ios-glass-tile text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer shrink-0"
                        >
                          Probar
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-white/55">
                        <span>Brillo LED</span>
                        <span>{Math.round((lightsCfg.brightness / 255) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={255}
                        step={5}
                        value={lightsCfg.brightness}
                        onChange={(e) =>
                          ambientLightsService.update({ brightness: Number(e.target.value) })
                        }
                        className="w-full h-1.5 rounded-full accent-white cursor-pointer"
                        aria-label="Brillo de luces ambientales"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Actualizaciones OTA */}
              {(() => {
                const parsedNotes = hasPendingUpdate
                  ? parseReleaseNotes(updaterSnap.releaseNotes, updaterSnap.latestVersion)
                  : null;
                return (
                  <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                          <Sparkles className="w-3.5 h-3.5 text-white/75" />
                          Actualizaciones de Aura3D
                        </span>
                        <p className="text-[11px] font-mono tabular-nums text-white/55 mt-0.5 truncate">
                          {updaterSnap.status === 'ready_to_install' && updaterSnap.latestVersion
                            ? `v${updaterSnap.latestVersion} lista para instalar`
                            : updaterSnap.status === 'downloading' && updaterSnap.latestVersion
                              ? `Descargando v${updaterSnap.latestVersion} (${updaterSnap.progressPercent}%)`
                              : updaterSnap.status === 'available' && updaterSnap.latestVersion
                                ? `Nueva v${updaterSnap.latestVersion} disponible`
                                : `v${getAppVersion()} · ${isDesktopApp() ? 'Escritorio OTA' : 'Web / PWA'}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          appUpdaterService.openSheet(true);
                        }}
                        className={`h-9 px-4 rounded-full text-xs font-semibold shrink-0 cursor-pointer ios-press ${
                          hasPendingUpdate
                            ? 'ios-pill-active font-bold'
                            : 'ios-glass-tile text-white/90 hover:text-white'
                        }`}
                      >
                        {updaterSnap.status === 'ready_to_install'
                          ? 'Instalar'
                          : updaterSnap.status === 'available'
                            ? 'Actualizar'
                            : updaterSnap.status === 'downloading'
                              ? 'Ver progreso'
                              : 'Buscar'}
                      </button>
                    </div>

                    {hasPendingUpdate && parsedNotes && (
                      <div
                        role="status"
                        className="rounded-[14px] ios-glass-tile p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-white">
                            {updaterSnap.status === 'ready_to_install'
                              ? `Actualización v${updaterSnap.latestVersion} lista`
                              : `Hay una nueva actualización (v${updaterSnap.latestVersion})`}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-white/55">
                            Novedades
                          </span>
                        </div>
                        <ul className="space-y-1 text-[11px] text-white/75 leading-snug">
                          {parsedNotes.items.slice(0, 3).map((item, idx) => (
                            <li key={idx} className="flex items-start gap-1.5">
                              <span
                                aria-hidden="true"
                                className="mt-1.5 w-1 h-1 rounded-full bg-white/60 shrink-0"
                              />
                              <span className="line-clamp-2">{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 5. Limpieza de Caché y Memoria RAM */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                      <Trash2 className="w-3.5 h-3.5 text-white/75" />
                      Limpieza y Memoria RAM
                    </span>
                    <p className="text-[11px] text-white/50 mt-0.5">
                      Libera caché sin cerrar tu sesión
                    </p>
                  </div>
                  {cacheStats?.jsHeapMB !== null && cacheStats?.jsHeapMB !== undefined && (
                    <span className="px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/[0.10] text-[10px] font-mono tabular-nums text-white/75 shrink-0">
                      {cacheStats.jsHeapMB} MB RAM
                    </span>
                  )}
                </div>

                {cacheStats && (
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] py-1.5 px-2">
                      <div className="text-xs font-mono tabular-nums font-semibold text-white">
                        {cacheStats.catalogEntries + cacheStats.lyricsEntries}
                      </div>
                      <div className="text-[9.5px] text-white/45 uppercase tracking-wider">En caché</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] py-1.5 px-2">
                      <div className="text-xs font-mono tabular-nums font-semibold text-white">
                        {cacheStats.swCaches}
                      </div>
                      <div className="text-[9.5px] text-white/45 uppercase tracking-wider">Web Cache</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] py-1.5 px-2">
                      <div className="text-xs font-mono tabular-nums font-semibold text-white">
                        {formatBytes(cacheStats.offlineBytes)}
                      </div>
                      <div className="text-[9.5px] text-white/45 uppercase tracking-wider">Offline</div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isCleaningCache}
                    onClick={() => void handleClearCache(false)}
                    className={`h-9 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50 transition-all cursor-pointer ${
                      !(cacheStats && cacheStats.offlineTracks > 0) ? 'col-span-2' : ''
                    }`}
                  >
                    {isCleaningCache ? 'Limpiando…' : 'Limpiar caché'}
                  </button>
                  {cacheStats && cacheStats.offlineTracks > 0 && (
                    <button
                      type="button"
                      disabled={isCleaningCache}
                      onClick={() => void handleClearCache(true)}
                      className="h-9 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/80 hover:text-white disabled:opacity-50 transition-all cursor-pointer"
                    >
                      + Borrar offline
                    </button>
                  )}
                </div>

                {cleanupNotice && (
                  <p className="text-[11px] font-medium text-white/75 text-center pt-0.5">
                    {cleanupNotice}
                  </p>
                )}
              </div>

              {/* 6. Diagnóstico técnico */}
              <div className="liquify-card rounded-[20px] p-3.5 space-y-2.5">
                <div>
                  <span className="flex items-center gap-1.5 font-aesthetic text-[13.5px] text-white">
                    <Gauge className="w-3.5 h-3.5 text-white/75" />
                    Reporte de Diagnóstico
                  </span>
                  <p className="text-[11px] text-white/50 mt-0.5">
                    Audio, latencia y red (sin datos privados)
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const snap = await collectDiagnosticsSnapshot();
                      const text = formatDiagnosticsReport(snap);
                      try {
                        await navigator.clipboard.writeText(text);
                        setDiagNotice('Reporte copiado al portapapeles.');
                      } catch {
                        setDiagNotice('No se pudo copiar; usa Descargar .txt.');
                      }
                    }}
                    className="h-9 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/90 hover:text-white transition-all cursor-pointer"
                  >
                    Copiar reporte
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const snap = await collectDiagnosticsSnapshot();
                      const text = formatDiagnosticsReport(snap);
                      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `Aura3D_Diagnostics_${new Date().toISOString().slice(0, 10)}.txt`;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                      setDiagNotice('Archivo .txt descargado.');
                    }}
                    className="h-9 rounded-full ios-glass-tile ios-press text-xs font-semibold text-white/85 hover:text-white transition-all cursor-pointer"
                  >
                    Descargar .txt
                  </button>
                </div>
                {diagNotice && (
                  <p className="text-[11px] font-editorial-serif italic text-white/70 text-center">
                    {diagNotice}
                  </p>
                )}
              </div>
            </div>
          )}
        </motion.div>
  );
};

export default IOSControlCenter;
