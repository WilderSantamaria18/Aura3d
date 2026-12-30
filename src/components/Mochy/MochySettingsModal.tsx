import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  Gauge,
  LayoutGrid,
  Link2,
  Loader2,
  LogOut,
  Palette,
  PenLine,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  User,
  Waves,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  useMochyStore,
  MOCHY_EQ_LABELS,
  MOCHY_EQ_PRESETS,
  type MochyAppLanguage,
  type MochyAudioQuality,
  type MochyCoverRounding,
  type MochyGlassIntensity,
  type MochyGlassPreset,
  type MochyGlassVibrancy,
} from './mochyStore';
import { usePlayerStore, type DjCrossfadeCurve } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import {
  streamingPrefsService,
  type StreamingQualityMode,
} from '../../services/streamingPrefsService';
import {
  audioOutputDeviceService,
  SYSTEM_DEFAULT_DEVICE_ID,
} from '../../services/audioOutputDeviceService';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import {
  appUpdaterService,
  parseReleaseNotes,
  formatTargetPlatformLabel,
} from '../../services/appUpdaterService';
import { getAppVersion, getDesktopApi, isDesktopApp } from '../../services/desktopBridge';
import { clearAppCache, formatBytes, getAppCacheStats } from '../../services/appCleanupService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';
import { scrobbleService } from '../../services/scrobbleService';
import { localProfilesService } from '../../services/localProfilesService';

const ACCENT_SWATCHES = ['#e4e4e7', '#60a5fa', '#34d399', '#f59e0b', '#fb7185', '#a78bfa'];

const HOME_MODULES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'videos', label: 'Vídeos musicales' },
  { id: 'favorites', label: 'Tus favoritos' },
  { id: 'podcasts', label: 'Podcasts y programas' },
  { id: 'moods', label: 'Géneros y estados de ánimo' },
];

type SettingsSectionId =
  | 'integrations'
  | 'audio-lab'
  | 'playback'
  | 'player'
  | 'behavior'
  | 'performance'
  | 'updates';

interface SectionMeta {
  id: SettingsSectionId;
  group: 'AUDIO' | 'APARIENCIA' | 'SISTEMA';
  label: string;
  description: string;
  keywords: string;
}

const SECTIONS: readonly SectionMeta[] = [
  {
    id: 'integrations',
    group: 'AUDIO',
    label: 'Integraciones',
    description: 'Cuentas conectadas de Spotify Connect y YouTube Music.',
    keywords: 'spotify youtube cuenta conectar sesion plataforma dispositivo',
  },
  {
    id: 'audio-lab',
    group: 'AUDIO',
    label: 'Audio Lab',
    description: 'Calidad de audio, ecualizador 6 bandas, crossfade, salida y DSP.',
    keywords: 'audio lab calidad bitrate ecualizador eq 6 bandas preamp bass vocal crossfade gapless transicion curva salida auriculares altavoces dsp slowed nightcore velocidad lufs silenciar',
  },
  {
    id: 'playback',
    group: 'AUDIO',
    label: 'Reproducción',
    description: 'Calidad de vídeo, normalización, último estado, aleatorio y sueño.',
    keywords: 'calidad video 4k 1080 720 ahorro lufs volumen radio autoplay guardar ultimo estado recordar cola aleatorio shuffle silenciar temporizador sueno',
  },
  {
    id: 'player',
    group: 'APARIENCIA',
    label: 'Now Playing y Apariencia',
    description: 'Letras, Liquid Glass, redondeo de portadas, animaciones y desenfoque.',
    keywords: 'now playing letras tamano texto blur distancia bloom resplandor liquid glass cristal obsidiana zafiro mercurio solido intensidad tinte redondeo portadas hero auto avance animaciones blur square edge ambient warp shader barra lateral liner',
  },
  {
    id: 'behavior',
    group: 'SISTEMA',
    label: 'Comportamiento',
    description: 'Filtro explícito, ahorro de datos, idioma y restricción en segundo plano.',
    keywords: 'comportamiento behavior ocultar explicitas filtro ahorro datos bandwidth idioma lenguaje espanol ingles segundo plano ram bateria',
  },
  {
    id: 'performance',
    group: 'SISTEMA',
    label: 'Rendimiento',
    description: 'Perfil de GPU, calidad automática y limpieza de caché local.',
    keywords: 'gpu rendimiento eco medio alto fps cache memoria historial limpiar',
  },
  {
    id: 'updates',
    group: 'SISTEMA',
    label: 'Actualizaciones',
    description: 'Versión instalada y descargas oficiales por sistema operativo.',
    keywords: 'actualizar version github release windows linux macos electron',
  },
];

const GROUPS: ReadonlyArray<'AUDIO' | 'APARIENCIA' | 'SISTEMA'> = ['AUDIO', 'APARIENCIA', 'SISTEMA'];

const MochySwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${
      checked
        ? 'bg-[var(--lg-accent,#e4e4e7)]'
        : 'bg-[var(--lg-surface-hover)] hover:bg-[var(--lg-pill-active)]'
    }`}
  >
    <span
      className={`block h-[16px] w-[16px] rounded-full transition-transform duration-150 ${
        checked ? 'translate-x-[19px] bg-[#09090b]' : 'translate-x-[3px] bg-white/75'
      }`}
    />
  </button>
);

const SectionIcon: React.FC<{ id: SettingsSectionId }> = ({ id }) => {
  switch (id) {
    case 'integrations':
      return <Link2 className="w-[14px] h-[14px]" />;
    case 'audio-lab':
      return <SlidersHorizontal className="w-[14px] h-[14px]" />;
    case 'playback':
      return <Play className="w-[14px] h-[14px]" />;
    case 'player':
      return <Palette className="w-[14px] h-[14px]" />;
    case 'behavior':
      return <Sparkles className="w-[14px] h-[14px]" />;
    case 'performance':
      return <Gauge className="w-[14px] h-[14px]" />;
    case 'updates':
      return <Download className="w-[14px] h-[14px]" />;
  }
};

const MochySettingsDialog: React.FC = React.memo(() => {
  const {
    setSettingsOpen,
    setFullPlayerOpen,
    setRemoteModalOpen,
    playerLayout,
    setPlayerLayout,
    backdropStyle,
    setBackdropStyle,
    sidebarExpanded,
    setSidebarExpanded,
    setLyricsEditorOpen,
    glassPreset,
    setGlassPreset,
    glassIntensity,
    setGlassIntensity,
    glassBlurPx,
    setGlassBlurPx,
    glassTransparency,
    setGlassTransparency,
    glassVibrancy,
    setGlassVibrancy,
    glassSpecularRim,
    setGlassSpecularRim,
    ambientCoverTint,
    setAmbientCoverTint,
    animatedCoversEnabled,
    setAnimatedCoversEnabled,
    canvasSource,
    setCanvasSource,
    pauseWhenMuted,
    setPauseWhenMuted,
    audioQuality,
    setAudioQuality,
    eqEnabled,
    setEqEnabled,
    eqAutoPreamp,
    setEqAutoPreamp,
    eqPreampDb,
    setEqPreampDb,
    eqPresetId,
    eqGains,
    setEqBandGain,
    applyEqPreset,
    saveLastState,
    setSaveLastState,
    keepShuffleOn,
    setKeepShuffleOn,
    lyricsTextScale,
    setLyricsTextScale,
    lyricsDistanceBlur,
    setLyricsDistanceBlur,
    lyricsHighQualityBloom,
    setLyricsHighQualityBloom,
    coverRounding,
    setCoverRounding,
    autoAdvanceHero,
    setAutoAdvanceHero,
    animatedAmbientBackdrop,
    setAnimatedAmbientBackdrop,
    animationsEnabled,
    setAnimationsEnabled,
    blurEnabled,
    setBlurEnabled,
    hideExplicitSongs,
    setHideExplicitSongs,
    dataSaver,
    setDataSaver,
    appLanguage,
    setAppLanguage,
    backgroundRestriction,
    setBackgroundRestriction,
    accentMode,
    setAccentMode,
    customAccentHex,
    setCustomAccentHex,
    compactDensity,
    setCompactDensity,
    homeHiddenSections,
    toggleHomeSectionHidden,
    resetAppearanceDefaults,
  } = useMochyStore(
    useShallow((s) => ({
      setSettingsOpen: s.setSettingsOpen,
      setFullPlayerOpen: s.setFullPlayerOpen,
      setRemoteModalOpen: s.setRemoteModalOpen,
      playerLayout: s.playerLayout,
      setPlayerLayout: s.setPlayerLayout,
      backdropStyle: s.backdropStyle,
      setBackdropStyle: s.setBackdropStyle,
      sidebarExpanded: s.sidebarExpanded,
      setSidebarExpanded: s.setSidebarExpanded,
      setLyricsEditorOpen: s.setLyricsEditorOpen,
      glassPreset: s.glassPreset,
      setGlassPreset: s.setGlassPreset,
      glassIntensity: s.glassIntensity,
      setGlassIntensity: s.setGlassIntensity,
      glassBlurPx: s.glassBlurPx,
      setGlassBlurPx: s.setGlassBlurPx,
      glassTransparency: s.glassTransparency,
      setGlassTransparency: s.setGlassTransparency,
      glassVibrancy: s.glassVibrancy,
      setGlassVibrancy: s.setGlassVibrancy,
      glassSpecularRim: s.glassSpecularRim,
      setGlassSpecularRim: s.setGlassSpecularRim,
      ambientCoverTint: s.ambientCoverTint,
      setAmbientCoverTint: s.setAmbientCoverTint,
      animatedCoversEnabled: s.animatedCoversEnabled,
      setAnimatedCoversEnabled: s.setAnimatedCoversEnabled,
      canvasSource: s.canvasSource,
      setCanvasSource: s.setCanvasSource,
      pauseWhenMuted: s.pauseWhenMuted,
      setPauseWhenMuted: s.setPauseWhenMuted,
      audioQuality: s.audioQuality,
      setAudioQuality: s.setAudioQuality,
      eqEnabled: s.eqEnabled,
      setEqEnabled: s.setEqEnabled,
      eqAutoPreamp: s.eqAutoPreamp,
      setEqAutoPreamp: s.setEqAutoPreamp,
      eqPreampDb: s.eqPreampDb,
      setEqPreampDb: s.setEqPreampDb,
      eqPresetId: s.eqPresetId,
      eqGains: s.eqGains,
      setEqBandGain: s.setEqBandGain,
      applyEqPreset: s.applyEqPreset,
      saveLastState: s.saveLastState,
      setSaveLastState: s.setSaveLastState,
      keepShuffleOn: s.keepShuffleOn,
      setKeepShuffleOn: s.setKeepShuffleOn,
      lyricsTextScale: s.lyricsTextScale,
      setLyricsTextScale: s.setLyricsTextScale,
      lyricsDistanceBlur: s.lyricsDistanceBlur,
      setLyricsDistanceBlur: s.setLyricsDistanceBlur,
      lyricsHighQualityBloom: s.lyricsHighQualityBloom,
      setLyricsHighQualityBloom: s.setLyricsHighQualityBloom,
      coverRounding: s.coverRounding,
      setCoverRounding: s.setCoverRounding,
      autoAdvanceHero: s.autoAdvanceHero,
      setAutoAdvanceHero: s.setAutoAdvanceHero,
      animatedAmbientBackdrop: s.animatedAmbientBackdrop,
      setAnimatedAmbientBackdrop: s.setAnimatedAmbientBackdrop,
      animationsEnabled: s.animationsEnabled,
      setAnimationsEnabled: s.setAnimationsEnabled,
      blurEnabled: s.blurEnabled,
      setBlurEnabled: s.setBlurEnabled,
      hideExplicitSongs: s.hideExplicitSongs,
      setHideExplicitSongs: s.setHideExplicitSongs,
      dataSaver: s.dataSaver,
      setDataSaver: s.setDataSaver,
      appLanguage: s.appLanguage,
      setAppLanguage: s.setAppLanguage,
      backgroundRestriction: s.backgroundRestriction,
      setBackgroundRestriction: s.setBackgroundRestriction,
      accentMode: s.accentMode,
      setAccentMode: s.setAccentMode,
      customAccentHex: s.customAccentHex,
      setCustomAccentHex: s.setCustomAccentHex,
      compactDensity: s.compactDensity,
      setCompactDensity: s.setCompactDensity,
      homeHiddenSections: s.homeHiddenSections,
      toggleHomeSectionHidden: s.toggleHomeSectionHidden,
      resetAppearanceDefaults: s.resetAppearanceDefaults,
    }))
  );

  const [scrobblePrefs, setScrobblePrefs] = useState(() => scrobbleService.getPrefs());
  const [localProfiles, setLocalProfiles] = useState(() => localProfilesService.list());
  const [activeProfileId, setActiveProfileId] = useState(() => localProfilesService.getActiveId());
  const [newProfileName, setNewProfileName] = useState('');

  useEffect(() => {
    const u1 = scrobbleService.subscribe(() => setScrobblePrefs(scrobbleService.getPrefs()));
    const u2 = localProfilesService.subscribe(() => {
      setLocalProfiles(localProfilesService.list());
      setActiveProfileId(localProfilesService.getActiveId());
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  const {
    activeMusicPlatform,
    switchMusicPlatform,
    isSpotifyConnected,
    spotifyConnectMode,
    spotifyActiveDeviceName,
    isCrossfadeActive,
    crossfadeDuration,
    djCrossfadeCurve,
    toggleCrossfade,
    setCrossfadeDuration,
    setDjCrossfadeCurve,
    dspSpeedMode,
    setDspSpeedMode,
    isLoudnessNormalizationActive,
    toggleLoudnessNormalization,
    isInfiniteRadioActive,
    toggleInfiniteRadio,
    useHistoryForQueueRecommendations,
    setUseHistoryForQueueRecommendations,
    sleepTimerMinutes,
    setSleepTimer,
    performanceTier,
    effectiveTier,
    setPerformanceTier,
    autoQuality,
    setAutoQuality,
  } = usePlayerStore(
    useShallow((s) => ({
      activeMusicPlatform: s.activeMusicPlatform,
      switchMusicPlatform: s.switchMusicPlatform,
      isSpotifyConnected: s.isSpotifyConnected,
      spotifyConnectMode: s.spotifyConnectMode,
      spotifyActiveDeviceName: s.spotifyActiveDeviceName,
      isCrossfadeActive: s.isCrossfadeActive,
      crossfadeDuration: s.crossfadeDuration,
      djCrossfadeCurve: s.djCrossfadeCurve,
      toggleCrossfade: s.toggleCrossfade,
      setCrossfadeDuration: s.setCrossfadeDuration,
      setDjCrossfadeCurve: s.setDjCrossfadeCurve,
      dspSpeedMode: s.dspSpeedMode,
      setDspSpeedMode: s.setDspSpeedMode,
      isLoudnessNormalizationActive: s.isLoudnessNormalizationActive,
      toggleLoudnessNormalization: s.toggleLoudnessNormalization,
      isInfiniteRadioActive: s.isInfiniteRadioActive,
      toggleInfiniteRadio: s.toggleInfiniteRadio,
      useHistoryForQueueRecommendations: s.useHistoryForQueueRecommendations,
      setUseHistoryForQueueRecommendations: s.setUseHistoryForQueueRecommendations,
      sleepTimerMinutes: s.sleepTimerMinutes,
      setSleepTimer: s.setSleepTimer,
      performanceTier: s.performanceTier,
      effectiveTier: s.effectiveTier,
      setPerformanceTier: s.setPerformanceTier,
      autoQuality: s.autoQuality,
      setAutoQuality: s.setAutoQuality,
    }))
  );

  const { spotifyProfileName, disconnectSpotify } = useSpotifyPlayer({ subscribeCatalog: false });

  const streamingPrefs = useSyncExternalStore(
    (cb) => streamingPrefsService.subscribe(cb),
    () => streamingPrefsService.get(),
    () => streamingPrefsService.get()
  );

  const appearance = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get(),
    () => glassAppearanceService.get()
  );

  const ytAuth = useSyncExternalStore(
    (cb) => youtubeAuthService.subscribe(() => cb()),
    () => youtubeAuthService.getCachedStatus(),
    () => youtubeAuthService.getCachedStatus()
  );

  const updater = useSyncExternalStore(
    (cb) => appUpdaterService.subscribe(cb),
    () => appUpdaterService.getSnapshot(),
    () => appUpdaterService.getSnapshot()
  );

  const audioOutput = useSyncExternalStore(
    (cb) => audioOutputDeviceService.subscribe(cb),
    () => audioOutputDeviceService.getSnapshot(),
    () => audioOutputDeviceService.getSnapshot()
  );

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('integrations');
  const [query, setQuery] = useState('');
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [ramSummary, setRamSummary] = useState<{
    primaryText: string;
    detailText: string;
  } | null>(null);
  const [uninstallInfo, setUninstallInfo] = useState<{
    canUninstall: boolean;
    isPackaged: boolean;
    method: string;
    hint?: string;
  } | null>(null);
  const [uninstallStatus, setUninstallStatus] = useState<string | null>(null);
  const [uninstalling, setUninstalling] = useState(false);

  const refreshMemoryStats = async () => {
    try {
      const desktop = getDesktopApi();
      if (desktop?.diagnostics?.getMemoryStats) {
        const mem = await desktop.diagnostics.getMemoryStats();
        setRamSummary({
          primaryText: `${mem.totalMb} MB RAM`,
          detailText: `Render ${mem.rendererMb} MB · GPU ${mem.gpuMb} MB · Base ${mem.mainMb} MB (${mem.processCount} procesos)`,
        });
        return;
      }
      const webStats = await getAppCacheStats();
      setRamSummary({
        primaryText: webStats.jsHeapMB != null ? `${webStats.jsHeapMB} MB JS Heap` : 'Caché Web activa',
        detailText: `${webStats.catalogEntries} catálogo · ${webStats.lyricsEntries} letras en memoria`,
      });
    } catch {
      /* ignorar */
    }
  };

  useEffect(() => {
    void youtubeAuthService.getStatus();
  }, []);

  useEffect(() => {
    if (activeSection === 'performance') {
      void refreshMemoryStats();
    } else if (activeSection === 'audio-lab') {
      void audioOutputDeviceService.refresh();
    } else if (activeSection === 'updates') {
      const desktop = getDesktopApi();
      if (desktop?.updater?.getUninstallInfo) {
        void desktop.updater
          .getUninstallInfo()
          .then((info) => setUninstallInfo(info))
          .catch(() => setUninstallInfo(null));
      }
    }
  }, [activeSection]);

  const handleUninstallApp = async () => {
    const desktop = getDesktopApi();
    if (!desktop?.updater?.uninstallApp || uninstalling) return;
    setUninstalling(true);
    setUninstallStatus(null);
    try {
      const res = await desktop.updater.uninstallApp();
      if (res?.cancelled) {
        setUninstallStatus(null);
      } else if (res?.hint) {
        setUninstallStatus(res.hint);
      } else if (res?.error) {
        setUninstallStatus(res.error);
      }
    } catch {
      setUninstallStatus('No se pudo iniciar la desinstalación.');
    } finally {
      setUninstalling(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSettingsOpen]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SECTIONS;
    return SECTIONS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.keywords.includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (filteredSections.length > 0 && !filteredSections.some((s) => s.id === activeSection)) {
      setActiveSection(filteredSections[0].id);
    }
  }, [filteredSections, activeSection]);

  const currentMeta = SECTIONS.find((s) => s.id === activeSection) || SECTIONS[0];

  const handleClearCaches = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setCacheMessage(null);
    try {
      const result = await clearAppCache({ includeOfflineAudio: false });
      await getDesktopApi()?.diagnostics?.trimMemory?.();
      await refreshMemoryStats();
      if (result.freedBytes > 0) {
        setCacheMessage(`Caché limpiada (${formatBytes(result.freedBytes)} liberados).`);
      } else if (result.clearedEntries > 0 || result.clearedSwCaches > 0) {
        setCacheMessage(
          `Caché limpiada (${result.clearedEntries} entradas purgadas). Playlists, historial y sesiones intactos.`
        );
      } else {
        setCacheMessage(
          'Caché limpiada y memoria optimizada (playlists, historial y sesiones intactos).'
        );
      }
    } catch {
      setCacheMessage('No se pudo limpiar toda la caché.');
    } finally {
      setClearingCache(false);
    }
  };

  const dialogAccentRgb = (() => {
    if (accentMode !== 'custom') return '228, 228, 231';
    const m = /^#([0-9a-f]{6})$/i.exec(customAccentHex.trim());
    if (!m) return '228, 228, 231';
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  })();

  const dialogIntensityOffset =
    glassIntensity === 'subtle' ? 0.08 : glassIntensity === 'deep' ? -0.08 : 0;
  const dialogPanelAlpha = Math.max(
    0.24,
    Math.min(0.88, 0.86 - (glassTransparency / 100) * 0.56 + dialogIntensityOffset)
  );
  const dialogLiveGlass: Record<string, string> =
    glassPreset !== 'solid' && effectiveTier !== 'eco' && blurEnabled
      ? {
          '--lg-panel-alpha': dialogPanelAlpha.toFixed(3),
          '--lg-blur-panel': `${glassBlurPx}px`,
          '--lg-blur-modal': `${Math.min(52, glassBlurPx + 6)}px`,
        }
      : {};

  const dialogContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Mochy"
      data-lg-preset={glassPreset}
      data-lg-intensity={glassIntensity}
      data-lg-tier={effectiveTier}
      data-lg-blur={blurEnabled ? 'true' : 'false'}
      data-lg-animations={animationsEnabled ? 'true' : 'false'}
      data-lg-vibrancy={glassVibrancy}
      data-lg-rim={glassSpecularRim ? 'true' : 'false'}
      data-lg-accent-mode={accentMode}
      style={
        {
          backgroundColor: 'transparent',
          '--lg-accent': accentMode === 'custom' ? customAccentHex : '#e4e4e7',
          '--lg-accent-rgb': dialogAccentRgb,
          ...dialogLiveGlass,
        } as React.CSSProperties
      }
      className="mochy-lg-root fixed inset-0 z-[120] flex items-center justify-center p-[16px] select-none bg-transparent"
    >
      {/* Scrim oscuro con blur ligero */}
      <button
        type="button"
        aria-label="Cerrar ajustes"
        onClick={() => setSettingsOpen(false)}
        className="lg-scrim absolute inset-0 cursor-default"
      />

      {/* Modal centrado Liquid Glass (`shell/settings.rs`) */}
      <div className="lg-modal relative z-10 w-full max-w-[820px] h-[min(600px,86vh)] rounded-[14px] flex flex-col sm:flex-row overflow-hidden text-white">
        {/* Sidebar de categorías + buscador vivo */}
        <aside className="w-full sm:w-[216px] shrink-0 border-b sm:border-b-0 sm:border-r border-[var(--lg-border)] p-[12px] flex flex-col gap-[12px]">
          <div className="relative flex items-center">
            <Search
              className="w-[13.5px] h-[13.5px] text-white/45 absolute left-[10px] pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar ajustes…"
              aria-label="Buscar ajustes"
              className="lg-surface w-full h-[32px] pl-[30px] pr-[10px] rounded-[8px] text-[12.5px] text-white placeholder:text-white/42 focus:outline-none focus:border-[var(--lg-border-strong)]"
            />
          </div>

          <nav
            aria-label="Categorías de ajustes"
            className="flex sm:flex-col gap-[4px] overflow-x-auto sm:overflow-y-auto liquid-glass-scrollbar"
          >
            {GROUPS.map((group) => {
              const items = filteredSections.filter((s) => s.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="flex sm:flex-col gap-[2px] sm:mb-[10px] shrink-0">
                  <span className="hidden sm:block px-[10px] pb-[4px] text-[10.5px] font-semibold text-white/42 tracking-[0.04em]">
                    {group}
                  </span>
                  {items.map((item) => {
                    const active = item.id === activeSection;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
                        className={`h-[34px] px-[10px] rounded-[8px] flex items-center gap-[9px] text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'lg-pill-active text-white font-semibold'
                            : 'text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
                        }`}
                      >
                        <SectionIcon id={item.id} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Panel derecho con tarjetas ópticas `.lg-surface` */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <header className="px-[22px] py-[14px] border-b border-[var(--lg-border)] flex items-center justify-between gap-[12px] shrink-0">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold tracking-[-0.015em] text-white truncate">
                {currentMeta.label}
              </h2>
              <p className="text-[12px] text-white/60 truncate mt-[2px]">
                {currentMeta.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Cerrar ajustes"
              className="w-[30px] h-[30px] rounded-[8px] flex items-center justify-center text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-[16px] h-[16px]" />
            </button>
          </header>

          <div className="flex-1 min-h-0 overflow-y-auto liquid-glass-scrollbar p-[20px] space-y-[14px]">
            {/* 1. INTEGRACIONES */}
            {activeSection === 'integrations' && (
              <>
                <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                  {/* Plataforma activa */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Fuente principal</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Spotify y YouTube Music funcionan en entornos aislados.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      <button
                        type="button"
                        onClick={() => switchMusicPlatform('youtube')}
                        className={`h-[26px] px-[11px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                          activeMusicPlatform === 'youtube'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        YouTube
                      </button>
                      <button
                        type="button"
                        onClick={() => switchMusicPlatform('spotify')}
                        className={`h-[26px] px-[11px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                          activeMusicPlatform === 'spotify'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        Spotify
                      </button>
                    </div>
                  </div>

                  {/* Spotify Connect */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Spotify Connect</p>
                      <p className="text-[12px] text-white/60 mt-[2px] truncate">
                        {isSpotifyConnected
                          ? `${spotifyProfileName || 'Conectado'} · ${
                              spotifyConnectMode === 'sdk'
                                ? 'Reproductor nativo Aura Studio'
                                : spotifyActiveDeviceName || 'Sincronizado'
                            }`
                          : 'Conecta tu cuenta Premium para reproducir y controlar desde Aura Studio.'}
                      </p>
                    </div>
                    {isSpotifyConnected ? (
                      <button
                        type="button"
                        onClick={() => void disconnectSpotify()}
                        className="lg-surface h-[30px] px-[12px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white/88 flex items-center gap-[6px] cursor-pointer shrink-0 transition-colors"
                      >
                        <LogOut className="w-[13px] h-[13px]" />
                        <span>Desconectar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          openAccountConnectModal();
                        }}
                        className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer shrink-0"
                      >
                        Conectar
                      </button>
                    )}
                  </div>

                  {/* YouTube Music */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Cuenta YouTube Music</p>
                      <p className="text-[12px] text-white/60 mt-[2px] truncate">
                        {ytAuth.connected
                          ? `Sesión activa (${ytAuth.user?.name || 'YouTube'})`
                          : 'Vincula tu cuenta para acceder a tus playlists y artistas.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        openAccountConnectModal();
                      }}
                      className="lg-surface h-[30px] px-[12px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white cursor-pointer shrink-0 transition-colors"
                    >
                      {ytAuth.connected ? 'Gestionar' : 'Conectar'}
                    </button>
                  </div>

                  {/* Control remoto LAN */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Control remoto LAN</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Empareja tu móvil en la misma red Wi-Fi con PIN de 6 dígitos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        setRemoteModalOpen(true);
                      }}
                      className="lg-surface h-[30px] px-[12px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white inline-flex items-center gap-[6px] cursor-pointer shrink-0 transition-colors"
                    >
                      <Smartphone className="w-[13px] h-[13px]" />
                      <span>Configurar</span>
                    </button>
                  </div>

                  {/* Discord Rich Presence */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Discord Rich Presence</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Muestra lo que estás escuchando en tu perfil de Discord (app de escritorio).
                      </p>
                    </div>
                    <MochySwitch
                      checked={scrobblePrefs.discordRpcEnabled}
                      onChange={(next) => scrobbleService.updatePrefs({ discordRpcEnabled: next })}
                      ariaLabel="Activar Discord Rich Presence"
                    />
                  </div>

                  {/* ListenBrainz Scrobbling */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Scrobbling (ListenBrainz)</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Registra tus escuchas automáticamente al superar el 50% de cada pista.
                        </p>
                      </div>
                      <MochySwitch
                        checked={scrobblePrefs.listenBrainzEnabled}
                        onChange={(next) => scrobbleService.updatePrefs({ listenBrainzEnabled: next })}
                        ariaLabel="Activar scrobbling ListenBrainz"
                      />
                    </div>
                    {scrobblePrefs.listenBrainzEnabled && (
                      <input
                        type="password"
                        value={scrobblePrefs.listenBrainzToken}
                        onChange={(e) =>
                          scrobbleService.updatePrefs({ listenBrainzToken: e.target.value })
                        }
                        placeholder="Pega tu ListenBrainz User Token..."
                        className="w-full h-[34px] px-[11px] rounded-[8px] bg-white/[0.05] border border-white/[0.1] text-[12.5px] text-white placeholder:text-white/40 outline-none focus:border-white/30"
                      />
                    )}
                  </div>

                  {/* Perfiles locales */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div>
                      <p className="text-[13.5px] font-semibold text-white">Perfiles locales</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Crea y alterna perfiles de escucha en este dispositivo.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-[6px]">
                      {localProfiles.map((prof) => {
                        const isActive = prof.id === activeProfileId;
                        return (
                          <div
                            key={prof.id}
                            className={`inline-flex items-center gap-[6px] h-[30px] pl-[10px] pr-[6px] rounded-full text-[12px] font-semibold border transition-colors ${
                              isActive
                                ? 'bg-white/[0.14] border-white/[0.24] text-white'
                                : 'bg-white/[0.04] border-white/[0.08] text-white/70 hover:text-white'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => localProfilesService.setActive(prof.id)}
                              className="inline-flex items-center gap-[5px] cursor-pointer"
                            >
                              <User className="w-[12px] h-[12px]" />
                              <span>{prof.name}</span>
                            </button>
                            {prof.id !== 'default' && (
                              <button
                                type="button"
                                onClick={() => localProfilesService.remove(prof.id)}
                                aria-label={`Eliminar perfil ${prof.name}`}
                                className="w-[18px] h-[18px] rounded-full flex items-center justify-center text-white/45 hover:text-rose-300 cursor-pointer"
                              >
                                <X className="w-[11px] h-[11px]" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newProfileName.trim()) return;
                        localProfilesService.create(newProfileName);
                        setNewProfileName('');
                      }}
                      className="flex items-center gap-[8px]"
                    >
                      <input
                        type="text"
                        value={newProfileName}
                        onChange={(e) => setNewProfileName(e.target.value)}
                        placeholder="Nuevo perfil local..."
                        maxLength={32}
                        className="flex-1 h-[32px] px-[10px] rounded-[8px] bg-white/[0.05] border border-white/[0.1] text-[12.5px] text-white placeholder:text-white/40 outline-none focus:border-white/30"
                      />
                      <button
                        type="submit"
                        className="h-[32px] px-[11px] rounded-[8px] bg-white/[0.1] hover:bg-white/[0.18] text-[12px] font-semibold text-white inline-flex items-center gap-[5px] cursor-pointer"
                      >
                        <Plus className="w-[13px] h-[13px]" />
                        <span>Crear</span>
                      </button>
                    </form>
                  </div>
                </div>
              </>
            )}

            {/* 1B. AUDIO LAB (Mochy `settings_prefs.rs` + `audio/mod.rs`) */}
            {activeSection === 'audio-lab' && (
              <>
                <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                  {/* Calidad de audio (Mochy Audio Quality) */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Calidad de audio</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Define el bitrate preferido para streaming y caché local.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      {(
                        [
                          { id: 'auto', label: 'Automática' },
                          { id: 'high', label: 'Alta' },
                          { id: 'low', label: 'Baja' },
                        ] as Array<{ id: MochyAudioQuality; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setAudioQuality(opt.id);
                            streamingPrefsService.setQualityMode(
                              opt.id === 'high' ? 'high' : opt.id === 'low' ? 'saver' : 'medium'
                            );
                          }}
                          className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                            audioQuality === opt.id
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Ecualizador de 6 bandas estilo Mochy (`settings_prefs.rs`) */}
                  <div className="px-[16px] py-[13px] space-y-[12px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">
                          Ecualizador de 6 bandas
                        </p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Curva biquad en tiempo real con Auto-Preamp anti-saturación.
                        </p>
                      </div>
                      <MochySwitch
                        checked={eqEnabled}
                        onChange={setEqEnabled}
                        ariaLabel="Activar ecualizador de 6 bandas"
                      />
                    </div>

                    {eqEnabled && (
                      <div className="space-y-[12px] pt-[2px]">
                        {/* Presets */}
                        <div className="flex items-center gap-[6px] flex-wrap">
                          {MOCHY_EQ_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => applyEqPreset(preset.id)}
                              className={`h-[26px] px-[10px] rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer ${
                                eqPresetId === preset.id
                                  ? 'lg-pill-active text-white'
                                  : 'bg-white/[0.04] text-white/68 hover:text-white hover:bg-[var(--lg-surface-hover)]'
                              }`}
                            >
                              {preset.name}
                            </button>
                          ))}
                        </div>

                        {/* 6 Bandas */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-[10px]">
                          {MOCHY_EQ_LABELS.map((label, idx) => {
                            const gain = eqGains[idx] ?? 0;
                            return (
                              <div
                                key={label}
                                className="rounded-[8px] bg-white/[0.03] border border-white/[0.06] px-[10px] py-[8px] space-y-[5px]"
                              >
                                <div className="flex items-center justify-between text-[11.5px]">
                                  <span className="font-semibold text-white/82">{label} Hz</span>
                                  <span className="tabular-nums text-white/62">
                                    {gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)} dB
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={-12}
                                  max={12}
                                  step={0.5}
                                  value={gain}
                                  onChange={(e) => setEqBandGain(idx, Number(e.target.value))}
                                  aria-label={`Banda ${label} Hz`}
                                  className="w-full accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                                />
                              </div>
                            );
                          })}
                        </div>

                        {/* Auto-Preamp + Preamp manual */}
                        <div className="flex flex-col gap-[8px] pt-[2px]">
                          <div className="flex items-center justify-between gap-[10px]">
                            <span className="text-[12px] text-white/75">
                              Auto-Preamp (evita distorsión al subir bandas)
                            </span>
                            <MochySwitch
                              checked={eqAutoPreamp}
                              onChange={setEqAutoPreamp}
                              ariaLabel="Activar Auto-Preamp"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-[10px]">
                            <span className="text-[12px] text-white/60 shrink-0">Preamp</span>
                            <input
                              type="range"
                              min={-12}
                              max={12}
                              step={0.5}
                              value={eqPreampDb}
                              onChange={(e) => setEqPreampDb(Number(e.target.value))}
                              aria-label="Preamp manual en decibelios"
                              className="flex-1 accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                            />
                            <span className="text-[12px] font-semibold text-white/82 tabular-nums w-[62px] text-right">
                              {eqPreampDb > 0 ? `+${eqPreampDb.toFixed(1)}` : eqPreampDb.toFixed(1)} dB
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Crossfade & Gapless */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Crossfade entre canciones</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Mezcla suavemente el final de una pista con la siguiente (0 s = Gapless).
                        </p>
                      </div>
                      <MochySwitch
                        checked={isCrossfadeActive && crossfadeDuration > 0}
                        onChange={(next) => {
                          if (next) {
                            if (!isCrossfadeActive) toggleCrossfade();
                            if (crossfadeDuration <= 0) setCrossfadeDuration(3);
                          } else if (isCrossfadeActive) {
                            toggleCrossfade();
                          }
                        }}
                        ariaLabel="Activar crossfade entre canciones"
                      />
                    </div>

                    {isCrossfadeActive && (
                      <div className="pt-[2px] space-y-[8px]">
                        <div className="flex items-center justify-between gap-[10px]">
                          <input
                            type="range"
                            min={0}
                            max={12}
                            step={1}
                            value={Math.min(12, Math.max(0, Math.round(crossfadeDuration)))}
                            onChange={(e) => setCrossfadeDuration(Number(e.target.value))}
                            aria-label="Duración de crossfade en segundos"
                            className="flex-1 accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                          />
                          <span className="text-[12px] font-semibold text-white/85 tabular-nums w-[68px] text-right">
                            {crossfadeDuration <= 0 ? 'Gapless' : `${Math.round(crossfadeDuration)} s`}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-[10px] flex-wrap">
                          <span className="text-[12px] text-white/60">Curva de transición</span>
                          <div className="lg-surface inline-flex p-[3px] rounded-[8px]">
                            {(
                              [
                                { id: 'equal_power', label: 'Potencia' },
                                { id: 'bass_swap', label: 'Bass Swap' },
                                { id: 'smooth_linear', label: 'Suave' },
                                { id: 'ambient', label: 'Ambient' },
                              ] as Array<{ id: DjCrossfadeCurve; label: string }>
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setDjCrossfadeCurve(opt.id)}
                                className={`h-[24px] px-[9px] rounded-[6px] text-[11.5px] font-semibold transition-colors cursor-pointer ${
                                  djCrossfadeCurve === opt.id
                                    ? 'lg-pill-active text-white'
                                    : 'text-white/65 hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Dispositivo de salida de audio (`setSinkId`) */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Dispositivo de salida</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        {audioOutput.supported
                          ? 'Enruta el audio directo a auriculares, DAC USB o altavoces.'
                          : 'Este navegador utiliza siempre la salida predeterminada del sistema.'}
                      </p>
                    </div>
                    {audioOutput.supported && (
                      <div className="flex items-center gap-[6px] shrink-0">
                        <select
                          aria-label="Dispositivo de salida de audio"
                          value={audioOutput.selectedDeviceId}
                          onChange={(e) => void audioOutputDeviceService.selectDevice(e.target.value)}
                          className="lg-surface h-[30px] max-w-[210px] px-[10px] rounded-[8px] text-[12px] font-medium text-white bg-[#16171c] focus:outline-none cursor-pointer"
                        >
                          <option value={SYSTEM_DEFAULT_DEVICE_ID}>
                            {audioOutput.defaultDeviceLabel
                              ? `Sistema (${audioOutput.defaultDeviceLabel})`
                              : 'Predeterminado del sistema'}
                          </option>
                          {audioOutput.devices.map((dev) => (
                            <option key={dev.deviceId} value={dev.deviceId}>
                              {dev.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void audioOutputDeviceService.refresh()}
                          aria-label="Actualizar dispositivos de audio"
                          title="Actualizar dispositivos"
                          className="lg-surface w-[30px] h-[30px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                        >
                          <RefreshCw className="w-[13px] h-[13px]" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Nivelación LUFS */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Nivelación inteligente (LUFS)</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Evita saltos bruscos de volumen entre pistas y álbumes.
                      </p>
                    </div>
                    <MochySwitch
                      checked={isLoudnessNormalizationActive}
                      onChange={toggleLoudnessNormalization}
                      ariaLabel="Nivelación inteligente LUFS"
                    />
                  </div>

                  {/* Velocidad / Perfil DSP */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Velocidad y tono (DSP)</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Aplica perfiles instantáneos sobre el motor de audio local.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      {(
                        [
                          { id: 'normal', label: 'Normal' },
                          { id: 'slowed', label: 'Slowed' },
                          { id: 'nightcore', label: 'Nightcore' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setDspSpeedMode(opt.id)}
                          className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                            dspSpeedMode === opt.id
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Pausar al silenciar */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Pausar al silenciar</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Detiene automáticamente la pista cuando activas el silencio.
                      </p>
                    </div>
                    <MochySwitch
                      checked={pauseWhenMuted}
                      onChange={setPauseWhenMuted}
                      ariaLabel="Pausar al silenciar"
                    />
                  </div>
                </div>
              </>
            )}

            {/* 2. REPRODUCCIÓN */}
            {activeSection === 'playback' && (
              <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                {/* Calidad de vídeo YouTube */}
                <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Calidad de vídeo YouTube</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Controla la resolución ABR solicitada (4K/1080p, 720p o ahorro).
                    </p>
                  </div>
                  <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                    {(
                      [
                        { id: 'high', label: 'Más alta' },
                        { id: 'medium', label: 'Medio' },
                        { id: 'saver', label: 'Ahorro' },
                      ] as Array<{ id: StreamingQualityMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => streamingPrefsService.setQualityMode(opt.id)}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                          streamingPrefs.qualityMode === opt.id
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Normalización LUFS */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Normalización de volumen</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Mantiene un nivel sonoro uniforme entre pistas locales y streaming.
                    </p>
                  </div>
                  <MochySwitch
                    checked={isLoudnessNormalizationActive}
                    onChange={toggleLoudnessNormalization}
                    ariaLabel="Normalización de volumen"
                  />
                </div>

                {/* Radio infinita */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Autoplay / Radio infinita</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Continúa reproduciendo pistas similares cuando termina tu cola.
                    </p>
                  </div>
                  <MochySwitch
                    checked={isInfiniteRadioActive}
                    onChange={toggleInfiniteRadio}
                    ariaLabel="Autoplay y radio infinita"
                  />
                </div>

                {/* Recomendaciones con historial */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">
                      Recomendaciones de cola con tu historial
                    </p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Analiza tus canciones escuchadas y favoritos para recomendar temas afines sin repetir recientes.
                    </p>
                  </div>
                  <MochySwitch
                    checked={useHistoryForQueueRecommendations}
                    onChange={setUseHistoryForQueueRecommendations}
                    ariaLabel="Recomendaciones de cola con tu historial"
                  />
                </div>

                {/* Guardar último estado */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Guardar último estado</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Recuerda la canción actual, la cola y el minuto exacto al reiniciar Aura.
                    </p>
                  </div>
                  <MochySwitch
                    checked={saveLastState}
                    onChange={setSaveLastState}
                    ariaLabel="Guardar último estado de reproducción"
                  />
                </div>

                {/* Mantener aleatorio activo */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Mantener aleatorio activo</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Conserva el modo aleatorio encendido al abrir nuevas sesiones.
                    </p>
                  </div>
                  <MochySwitch
                    checked={keepShuffleOn}
                    onChange={setKeepShuffleOn}
                    ariaLabel="Mantener modo aleatorio activo"
                  />
                </div>

                {/* Pausar al silenciar */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Pausar al silenciar</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Pausa la reproducción automáticamente cuando silencias el volumen.
                    </p>
                  </div>
                  <MochySwitch
                    checked={pauseWhenMuted}
                    onChange={setPauseWhenMuted}
                    ariaLabel="Pausar al silenciar"
                  />
                </div>

                {/* Temporizador de sueño */}
                <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Temporizador de sueño</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Detiene la música automáticamente tras el tiempo seleccionado.
                    </p>
                  </div>
                  <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                    {[0, 15, 30, 60].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setSleepTimer(mins)}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold tabular-nums transition-colors cursor-pointer ${
                          sleepTimerMinutes === mins
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        {mins === 0 ? 'Off' : `${mins}m`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 3. APARIENCIA / REPRODUCTOR + ACABADO LIQUID GLASS */}
            {activeSection === 'player' && (
              <>
                <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                  {/* Acabado de cristal Liquid Glass */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Acabado Liquid Glass</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Personaliza el material de los paneles o cambia al modo Mochy sólido.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0 flex-wrap">
                      {(
                        [
                          { id: 'obsidian', label: 'Obsidiana' },
                          { id: 'sapphire', label: 'Zafiro' },
                          { id: 'mercury', label: 'Mercurio' },
                          { id: 'aurora', label: 'Aurora' },
                          { id: 'crystal', label: 'Cristal' },
                          { id: 'solid', label: 'Sólido' },
                        ] as Array<{ id: MochyGlassPreset; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setGlassPreset(opt.id)}
                          className={`h-[26px] px-[9px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                            glassPreset === opt.id
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Intensidad de cristal */}
                  {glassPreset !== 'solid' && (
                    <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Intensidad de cristal</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Ajusta cuánta luz ambiental atraviesa los paneles translúcidos.
                        </p>
                      </div>
                      <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                        {(
                          [
                            { id: 'subtle', label: 'Sutil' },
                            { id: 'balanced', label: 'Equilibrado' },
                            { id: 'deep', label: 'Profundo' },
                          ] as Array<{ id: MochyGlassIntensity; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setGlassIntensity(opt.id)}
                            className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                              glassIntensity === opt.id
                                ? 'lg-pill-active text-white'
                                : 'text-white/68 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Transparencia de cristal (0% - 100%) */}
                  {glassPreset !== 'solid' && (
                    <div className="px-[16px] py-[13px] space-y-[8px]">
                      <div className="flex items-center justify-between gap-[12px]">
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-white">Transparencia de cristal</p>
                          <p className="text-[12px] text-white/60 mt-[2px]">
                            Controla qué tanto se ve el fondo vivo a través de los paneles.
                          </p>
                        </div>
                        <span className="text-[12px] font-semibold text-white/85 tabular-nums shrink-0">
                          {glassTransparency}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={glassTransparency}
                        onChange={(e) => setGlassTransparency(Number(e.target.value))}
                        aria-label="Transparencia de cristal"
                        className="w-full accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                      />
                    </div>
                  )}

                  {/* Nivel de desenfoque / Blur (12 px - 44 px) */}
                  {glassPreset !== 'solid' && blurEnabled && (
                    <div className="px-[16px] py-[13px] space-y-[8px]">
                      <div className="flex items-center justify-between gap-[12px]">
                        <div className="min-w-0">
                          <p className="text-[13.5px] font-semibold text-white">Nivel de desenfoque (Blur)</p>
                          <p className="text-[12px] text-white/60 mt-[2px]">
                            Ajusta la difuminación del vidrio esmerilado en tiempo real.
                          </p>
                        </div>
                        <span className="text-[12px] font-semibold text-white/85 tabular-nums shrink-0">
                          {glassBlurPx} px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={12}
                        max={44}
                        step={2}
                        value={glassBlurPx}
                        onChange={(e) => setGlassBlurPx(Number(e.target.value))}
                        aria-label="Nivel de desenfoque blur"
                        className="w-full accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                      />
                    </div>
                  )}

                  {/* Viveza de color */}
                  {glassPreset !== 'solid' && (
                    <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Viveza de color</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Intensifica la saturación y el resplandor cromático del cristal.
                        </p>
                      </div>
                      <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                        {(
                          [
                            { id: 'soft', label: 'Suave' },
                            { id: 'vivid', label: 'Vivo' },
                            { id: 'ultra', label: 'Ultra vivo' },
                          ] as Array<{ id: MochyGlassVibrancy; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setGlassVibrancy(opt.id)}
                            className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                              glassVibrancy === opt.id
                                ? 'lg-pill-active text-white'
                                : 'text-white/68 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Borde especular de cristal */}
                  {glassPreset !== 'solid' && (
                    <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Borde especular de cristal</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Añade un brillo fino superior e interior para resaltar los paneles translúcidos.
                        </p>
                      </div>
                      <MochySwitch
                        checked={glassSpecularRim}
                        onChange={setGlassSpecularRim}
                        ariaLabel="Borde especular de cristal"
                      />
                    </div>
                  )}

                  {/* Tinte reactivo de portada */}
                  {glassPreset !== 'solid' && (
                    <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Tinte reactivo de portada</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Tiñe suavemente el lienzo detrás del cristal con los colores de la canción.
                        </p>
                      </div>
                      <MochySwitch
                        checked={ambientCoverTint}
                        onChange={setAmbientCoverTint}
                        ariaLabel="Tinte reactivo de portada"
                      />
                    </div>
                  )}
                </div>

                <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                  {/* Diseño del Full Player */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Diseño del Reproductor Completo</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Elige entre tarjeta cuadrada (Square) o portada a sangre (Edge).
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      <button
                        type="button"
                        onClick={() => setPlayerLayout('square')}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold flex items-center gap-[5px] cursor-pointer ${
                          playerLayout === 'square'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        <LayoutGrid className="w-[12px] h-[12px]" />
                        <span>Square</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPlayerLayout('edge')}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold flex items-center gap-[5px] cursor-pointer ${
                          playerLayout === 'edge'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        <span>Edge</span>
                      </button>
                    </div>
                  </div>

                  {/* Shader de fondo */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Fondo shader reactivo</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Malla de color 4×4 (Ambient) o textura líquida animada (Warp).
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      <button
                        type="button"
                        onClick={() => setBackdropStyle('ambient')}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold flex items-center gap-[5px] cursor-pointer ${
                          backdropStyle === 'ambient'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        <Sparkles className="w-[12px] h-[12px]" />
                        <span>Ambient</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBackdropStyle('warp')}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold flex items-center gap-[5px] cursor-pointer ${
                          backdropStyle === 'warp'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        <Waves className="w-[12px] h-[12px]" />
                        <span>Warp</span>
                      </button>
                    </div>
                  </div>

                  {/* Portadas animadas / Canvas (Apple Music + Spotify Canvas) */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Portadas animadas (Canvas)</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Apple Music + Spotify Canvas en YouTube. En el entorno Spotify siempre se usa solo Apple Music.
                        </p>
                      </div>
                      <MochySwitch
                        checked={animatedCoversEnabled}
                        onChange={setAnimatedCoversEnabled}
                        ariaLabel="Portadas animadas Canvas"
                      />
                    </div>
                    {animatedCoversEnabled && (
                      <div className="flex flex-wrap items-center gap-[6px]">
                        {(
                          [
                            { id: 'auto', label: 'Auto (Apple + Spotify)' },
                            { id: 'apple-music', label: 'Apple Music' },
                            { id: 'spotify-canvas', label: 'Spotify Canvas' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCanvasSource(opt.id)}
                            className={`h-[27px] px-[10px] rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer ${
                              canvasSource === opt.id
                                ? 'bg-white text-black'
                                : 'lg-surface text-white/75 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Tamaño de texto de letras (`0.8x - 1.35x`) */}
                  <div className="px-[16px] py-[13px] space-y-[8px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Tamaño de texto de letras</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Escala la tipografía del escenario y panel de letras (80% – 135%).
                        </p>
                      </div>
                      <span className="text-[12px] font-semibold text-white/85 tabular-nums shrink-0">
                        {Math.round(lyricsTextScale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={1.35}
                      step={0.05}
                      value={lyricsTextScale}
                      onChange={(e) => setLyricsTextScale(Number(e.target.value))}
                      aria-label="Tamaño de texto de letras"
                      className="w-full accent-[var(--lg-accent,#e4e4e7)] cursor-pointer"
                    />
                  </div>

                  {/* Difuminado por distancia (`Distance blur`) */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Difuminado por distancia</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Desenfoca suavemente las líneas pasadas y futuras para destacar el verso actual.
                      </p>
                    </div>
                    <MochySwitch
                      checked={lyricsDistanceBlur}
                      onChange={setLyricsDistanceBlur}
                      ariaLabel="Difuminado por distancia en letras"
                    />
                  </div>

                  {/* Resplandor de alta calidad (`High quality bloom`) */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Resplandor de alta calidad (Bloom)</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Ilumina sílaba a sílaba con halo dinámico de reverberación luminosa.
                      </p>
                    </div>
                    <MochySwitch
                      checked={lyricsHighQualityBloom}
                      onChange={setLyricsHighQualityBloom}
                      ariaLabel="Resplandor de alta calidad en letras"
                    />
                  </div>

                  {/* Redondeo de portadas (`Cover rounding`) */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Redondeo de portadas</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Ajusta el radio de esquina de las carátulas en Inicio y reproductor.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      {(
                        [
                          { id: 'sharp', label: 'Sutil' },
                          { id: 'rounded', label: 'Clásico' },
                          { id: 'soft', label: 'Suave' },
                        ] as Array<{ id: MochyCoverRounding; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setCoverRounding(opt.id)}
                          className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                            coverRounding === opt.id
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Auto-avance del Hero en Inicio */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Auto-avance del Hero en Inicio</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Rota automáticamente las tarjetas destacadas de la portada cada 5.5 s.
                      </p>
                    </div>
                    <MochySwitch
                      checked={autoAdvanceHero}
                      onChange={setAutoAdvanceHero}
                      ariaLabel="Auto-avance del Hero en Inicio"
                    />
                  </div>

                  {/* Fondo ambiental animado */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Fondo ambiental animado</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Anima los orbes cromáticos suaves detrás de los paneles Liquid Glass.
                      </p>
                    </div>
                    <MochySwitch
                      checked={animatedAmbientBackdrop}
                      onChange={setAnimatedAmbientBackdrop}
                      ariaLabel="Fondo ambiental animado"
                    />
                  </div>

                  {/* Animaciones de interfaz (`Animations`) */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Animaciones y físicas</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Activa transiciones elásticas en paneles, cola, barra lateral y letras.
                      </p>
                    </div>
                    <MochySwitch
                      checked={animationsEnabled}
                      onChange={setAnimationsEnabled}
                      ariaLabel="Animaciones de interfaz"
                    />
                  </div>

                  {/* Desenfoque de cristales (`Blur`) */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Desenfoque de cristales (Blur)</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Desactívalo para obtener máxima fluidez en GPUs integradas o portátiles.
                      </p>
                    </div>
                    <MochySwitch
                      checked={blurEnabled}
                      onChange={setBlurEnabled}
                      ariaLabel="Desenfoque de cristales"
                    />
                  </div>

                  {/* Barra lateral expandida */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Barra lateral expandida</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Muestra etiquetas y lista completa de playlists (216 px vs. 60 px).
                      </p>
                    </div>
                    <MochySwitch
                      checked={sidebarExpanded}
                      onChange={setSidebarExpanded}
                      ariaLabel="Barra lateral expandida"
                    />
                  </div>

                  {/* Creador de letras */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Creador y sincronizador de letras</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Edita, importa archivos .LRC o sincroniza versos manualmente.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsOpen(false);
                        setLyricsEditorOpen(true);
                      }}
                      className="lg-surface h-[30px] px-[12px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white flex items-center gap-[6px] cursor-pointer shrink-0 transition-colors"
                    >
                      <PenLine className="w-[12.5px] h-[12.5px]" />
                      <span>Abrir editor</span>
                    </button>
                  </div>

                  {/* Estilo de interfaz global */}
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Arquitectura de interfaz</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Cambia en cualquier momento entre Mochy Liquid Glass y Liner Minimal.
                      </p>
                    </div>
                    <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                      <button
                        type="button"
                        onClick={() => glassAppearanceService.update({ uiStyle: 'liquid_glass' })}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                          appearance.uiStyle === 'liquid_glass'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        Mochy
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          setFullPlayerOpen(false);
                          glassAppearanceService.update({ uiStyle: 'liner' });
                        }}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                          appearance.uiStyle === 'liner'
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        Liner
                      </button>
                    </div>
                  </div>

                  {/* Color de acento (Bloque 7) */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-white">Color de acento</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Usa el tono de la carátula actual o fija un acento personalizado.
                        </p>
                      </div>
                      <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                        <button
                          type="button"
                          onClick={() => setAccentMode('album')}
                          className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                            accentMode === 'album'
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          Álbum
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccentMode('custom')}
                          className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                            accentMode === 'custom'
                              ? 'lg-pill-active text-white'
                              : 'text-white/68 hover:text-white'
                          }`}
                        >
                          Personalizado
                        </button>
                      </div>
                    </div>

                    {accentMode === 'custom' && (
                      <div className="flex items-center gap-[8px] flex-wrap pt-[2px]">
                        {ACCENT_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setCustomAccentHex(hex)}
                            aria-label={`Color ${hex}`}
                            style={{ backgroundColor: hex }}
                            className={`w-[24px] h-[24px] rounded-full cursor-pointer transition-transform ${
                              customAccentHex.toLowerCase() === hex.toLowerCase()
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-[#121215] scale-110'
                                : 'opacity-75 hover:opacity-100'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Densidad compacta */}
                  <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Densidad compacta</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        Reduce márgenes en listados y estantes para ver más contenido en pantalla.
                      </p>
                    </div>
                    <MochySwitch
                      checked={compactDensity}
                      onChange={setCompactDensity}
                      ariaLabel="Activar densidad compacta"
                    />
                  </div>

                  {/* Módulos visibles en Inicio */}
                  <div className="px-[16px] py-[13px] space-y-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[13.5px] font-semibold text-white">Módulos visibles en Inicio</p>
                        <p className="text-[12px] text-white/60 mt-[2px]">
                          Elige qué estantes quieres mostrar u ocultar en la pantalla principal.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={resetAppearanceDefaults}
                        className="text-[11.5px] text-white/60 hover:text-white underline cursor-pointer shrink-0"
                      >
                        Restablecer
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-[8px]">
                      {HOME_MODULES.map((mod) => {
                        const visible = !homeHiddenSections.includes(mod.id);
                        return (
                          <div
                            key={mod.id}
                            className="flex items-center justify-between gap-2 px-[10px] py-[7px] rounded-[8px] bg-white/[0.03] border border-white/[0.06]"
                          >
                            <span className="text-[12px] text-white/85 truncate">{mod.label}</span>
                            <MochySwitch
                              checked={visible}
                              onChange={() => toggleHomeSectionHidden(mod.id)}
                              ariaLabel={`Mostrar ${mod.label}`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 3B. COMPORTAMIENTO (`App behaviour` de Mochy) */}
            {activeSection === 'behavior' && (
              <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                {/* Ocultar canciones explícitas */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Ocultar canciones explícitas</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Filtra pistas etiquetadas como explícitas en recomendaciones y resultados.
                    </p>
                  </div>
                  <MochySwitch
                    checked={hideExplicitSongs}
                    onChange={setHideExplicitSongs}
                    ariaLabel="Ocultar canciones explícitas"
                  />
                </div>

                {/* Ahorro de datos (`Data saver`) */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Ahorro de datos</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Reduce el bitrate de streaming y limita la precarga de portadas animadas.
                    </p>
                  </div>
                  <MochySwitch
                    checked={dataSaver}
                    onChange={(next) => {
                      setDataSaver(next);
                      if (next) {
                        setAudioQuality('low');
                        streamingPrefsService.setQualityMode('saver');
                      }
                    }}
                    ariaLabel="Activar ahorro de datos"
                  />
                </div>

                {/* Idioma (`Language`) */}
                <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Idioma de la interfaz</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Define el idioma preferido para etiquetas y metadatos del estudio.
                    </p>
                  </div>
                  <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                    {(
                      [
                        { id: 'es', label: 'Español' },
                        { id: 'en', label: 'English' },
                      ] as Array<{ id: MochyAppLanguage; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAppLanguage(opt.id)}
                        className={`h-[26px] px-[10px] rounded-[6px] text-[12px] font-semibold transition-colors cursor-pointer ${
                          appLanguage === opt.id
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Restricción en segundo plano (ahorro de RAM/GPU) */}
                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">
                      Restricción en segundo plano (RAM / Batería)
                    </p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Detiene animaciones decorativas y shaders cuando minimizas o cambias de ventana.
                    </p>
                  </div>
                  <MochySwitch
                    checked={backgroundRestriction}
                    onChange={setBackgroundRestriction}
                    ariaLabel="Restricción en segundo plano"
                  />
                </div>
              </div>
            )}

            {/* 4. RENDIMIENTO */}
            {activeSection === 'performance' && (
              <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Perfil de rendimiento GPU</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Limita blur y efectos para reducir uso de GPU y batería.
                    </p>
                  </div>
                  <div className="lg-surface inline-flex p-[3px] rounded-[8px] shrink-0">
                    {(
                      [
                        { id: 'eco', label: 'Eco' },
                        { id: 'medium', label: 'Medio' },
                        { id: 'high', label: 'Alto' },
                      ] as const
                    ).map((tier) => (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setPerformanceTier(tier.id)}
                        className={`h-[26px] px-[11px] rounded-[6px] text-[12px] font-semibold cursor-pointer ${
                          performanceTier === tier.id
                            ? 'lg-pill-active text-white'
                            : 'text-white/68 hover:text-white'
                        }`}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white">Calidad adaptativa por FPS</p>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      Ajusta automáticamente el techo visual si bajan los fotogramas.
                    </p>
                  </div>
                  <MochySwitch
                    checked={autoQuality}
                    onChange={setAutoQuality}
                    ariaLabel="Calidad adaptativa por FPS"
                  />
                </div>

                <div className="px-[16px] py-[13px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-[8px] flex-wrap">
                      <p className="text-[13.5px] font-semibold text-white">Memoria y caché</p>
                      {ramSummary && (
                        <span className="lg-pill-active px-[8px] py-[1px] rounded-full text-[11px] font-mono font-semibold text-white tabular-nums">
                          {ramSummary.primaryText}
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-white/60 mt-[2px]">
                      {cacheMessage ||
                        ramSummary?.detailText ||
                        'Limpia caché temporal, código y buffers sin borrar playlists, favoritos, historial ni sesiones.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={clearingCache}
                    onClick={() => void handleClearCaches()}
                    className="lg-surface h-[30px] px-[12px] rounded-[8px] hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white flex items-center gap-[6px] cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                  >
                    {clearingCache ? (
                      <Loader2 className="w-[13px] h-[13px] animate-spin" />
                    ) : (
                      <Trash2 className="w-[13px] h-[13px]" />
                    )}
                    <span>Limpiar caché y optimizar</span>
                  </button>
                </div>
              </div>
            )}

            {/* 5. ACTUALIZACIONES */}
            {activeSection === 'updates' && (
              <div className="lg-surface rounded-[10px] divide-y divide-[var(--lg-border)]">
                <div className="px-[16px] py-[14px] flex items-center justify-between gap-[12px]">
                  <div className="min-w-0 flex items-center gap-[12px]">
                    <img
                      src="/brand-logo.png"
                      alt="Auralis Studio"
                      width={38}
                      height={38}
                      decoding="async"
                      draggable={false}
                      className="w-[38px] h-[38px] rounded-[10px] object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-[14px] font-bold text-white">
                        Aura3D Studio v{getAppVersion()}
                      </p>
                      <p className="text-[12px] text-white/60 mt-[1px]">
                        {isDesktopApp() ? 'Aplicación de escritorio' : 'Cliente web'} ·{' '}
                        {formatTargetPlatformLabel(updater.targetOs)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={updater.status === 'checking' || updater.status === 'downloading'}
                    onClick={() => {
                      void appUpdaterService.checkForUpdates().then((res) => {
                        if (res.status === 'available' || res.status === 'ready_to_install') {
                          appUpdaterService.openSheet(false);
                        }
                      });
                    }}
                    className="lg-play-pill h-[32px] px-[14px] rounded-full text-[12px] font-semibold flex items-center gap-[6px] cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-[13px] h-[13px] ${
                        updater.status === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Buscar actualizaciones</span>
                  </button>
                </div>

                {/* Estado de actualización */}
                <div className="px-[16px] py-[13px] flex flex-col gap-[8px]">
                  {updater.status === 'up_to_date' && (
                    <div className="flex items-center gap-[8px] text-[12.5px] text-white/80">
                      <CheckCircle2 className="w-[15px] h-[15px] text-white/85 shrink-0" />
                      <span>Tienes la versión más reciente instalada.</span>
                    </div>
                  )}

                  {updater.status === 'available' && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-white">
                          Nueva versi?n v{updater.latestVersion} disponible
                        </p>
                        <p className="text-[12px] text-white/65 line-clamp-2 mt-[2px]">
                          {parseReleaseNotes(updater.releaseNotes, updater.latestVersion || '').summary}
                        </p>
                      </div>
                      <div className="flex items-center gap-[8px] shrink-0">
                        <button
                          type="button"
                          onClick={() => appUpdaterService.openSheet(false)}
                          className="h-[30px] px-[12px] rounded-full border border-white/15 bg-white/[0.08] hover:bg-white/[0.14] text-[12px] font-semibold text-white cursor-pointer transition-colors"
                        >
                          Ver novedades
                        </button>
                        <button
                          type="button"
                          onClick={() => void appUpdaterService.downloadUpdate()}
                          className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer shrink-0"
                        >
                          Descargar
                        </button>
                      </div>
                    </div>
                  )}

                  {updater.status === 'downloading' && (
                    <div className="space-y-[6px]">
                      <div className="flex items-center justify-between text-[12px] text-white/80">
                        <span>Descargando actualización…</span>
                        <span className="tabular-nums">{Math.round(updater.progressPercent)}%</span>
                      </div>
                      <div className="w-full h-[4px] rounded-full bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-[#e4e4e7] transition-[width] duration-200"
                          style={{ width: `${Math.min(100, Math.max(0, updater.progressPercent))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {updater.status === 'ready_to_install' && (
                    <div className="flex items-center justify-between gap-[12px]">
                      <p className="text-[13px] font-semibold text-white">
                        Actualización lista para instalar.
                      </p>
                      <button
                        type="button"
                        onClick={() => void appUpdaterService.installAndRestart()}
                        className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer shrink-0"
                      >
                        Reiniciar e instalar
                      </button>
                    </div>
                  )}

                  {updater.status === 'failed' && (
                    <p className="text-[12.5px] text-white/75">
                      {updater.errorMessage || 'No se pudo comprobar actualizaciones en este momento.'}
                    </p>
                  )}

                  {updater.status === 'idle' && (
                    <p className="text-[12px] text-white/55">
                      Comprueba lanzamientos oficiales en GitHub para tu sistema operativo.
                    </p>
                  )}
                </div>

                {uninstallInfo?.isPackaged && uninstallInfo.canUninstall && (
                  <div className="px-[16px] py-[13px] flex flex-col sm:flex-row sm:items-center justify-between gap-[10px]">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-white">Desinstalar aplicación</p>
                      <p className="text-[12px] text-white/60 mt-[2px]">
                        {uninstallStatus ||
                          uninstallInfo.hint ||
                          'Elimina Aura3D Studio de este equipo mediante el desinstalador oficial.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={uninstalling}
                      onClick={() => void handleUninstallApp()}
                      className="h-[32px] px-[13px] rounded-[8px] border border-rose-500/35 bg-rose-500/12 hover:bg-rose-500/22 text-[12px] font-semibold text-rose-200 flex items-center gap-[6px] cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="w-[13px] h-[13px]" />
                      <span>{uninstalling ? 'Abriendo…' : 'Desinstalar Aura3D Studio'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(dialogContent, document.body)
    : dialogContent;
});
MochySettingsDialog.displayName = 'MochySettingsDialog';

class MochySettingsErrorBoundary extends React.Component<
  { onClose: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      const fallback = (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-4 text-white"
        >
          <div className="w-full max-w-[380px] rounded-[14px] bg-[#14151a] border border-white/15 p-5 space-y-3 text-center">
            <p className="text-[14px] font-semibold">No se pudieron abrir los ajustes</p>
            <p className="text-[12px] text-white/60">
              Cierra este aviso e inténtalo de nuevo.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onClose();
              }}
              className="h-[32px] px-4 rounded-full bg-white text-black text-[12px] font-semibold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      );
      return typeof document !== 'undefined' ? createPortal(fallback, document.body) : fallback;
    }
    return this.props.children;
  }
}

/**
 * MochySettingsModal — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/settings.rs`.
 * Envoltorio ligero que no monta hooks ni suscripciones mientras `settingsOpen === false`.
 */
export const MochySettingsModal: React.FC = React.memo(() => {
  const settingsOpen = useMochyStore((s) => s.settingsOpen);
  const setSettingsOpen = useMochyStore((s) => s.setSettingsOpen);
  if (!settingsOpen) return null;
  return (
    <MochySettingsErrorBoundary onClose={() => setSettingsOpen(false)}>
      <MochySettingsDialog />
    </MochySettingsErrorBoundary>
  );
});

MochySettingsModal.displayName = 'MochySettingsModal';
export default MochySettingsModal;
