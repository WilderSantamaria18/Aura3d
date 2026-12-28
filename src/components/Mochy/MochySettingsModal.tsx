import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Waves,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  useMochyStore,
  type MochyGlassIntensity,
  type MochyGlassPreset,
} from './mochyStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import {
  streamingPrefsService,
  type StreamingQualityMode,
} from '../../services/streamingPrefsService';
import { glassAppearanceService } from '../../services/glassAppearanceService';
import { youtubeAuthService } from '../../services/youtubeAuthService';
import {
  appUpdaterService,
  formatTargetPlatformLabel,
} from '../../services/appUpdaterService';
import { getAppVersion, getDesktopApi, isDesktopApp } from '../../services/desktopBridge';
import { clearAppCache, getAppCacheStats } from '../../services/appCleanupService';
import { playbackHistoryService } from '../../services/playbackHistoryService';
import { searchHistoryService } from '../../services/pinnedAndSearchHistoryService';
import { openAccountConnectModal } from '../UI/AccountOnboardingModal';

type SettingsSectionId = 'integrations' | 'playback' | 'player' | 'performance' | 'updates';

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
    id: 'playback',
    group: 'AUDIO',
    label: 'Reproducción',
    description: 'Calidad de vídeo, normalización de volumen, radio infinita y sueño.',
    keywords: 'calidad video 4k 1080 720 ahorro lufs volumen radio temporizador sueno',
  },
  {
    id: 'player',
    group: 'APARIENCIA',
    label: 'Reproductor',
    description: 'Acabado Liquid Glass, diseño del reproductor completo, shader e interfaz.',
    keywords: 'liquid glass cristal obsidiana zafiro mercurio solido intensidad tinte square edge ambient warp shader fondo barra lateral liner creador letras',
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
      checked ? 'bg-[#e4e4e7]' : 'bg-[var(--lg-surface-hover)] hover:bg-[var(--lg-pill-active)]'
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
    case 'playback':
      return <Play className="w-[14px] h-[14px]" />;
    case 'player':
      return <Palette className="w-[14px] h-[14px]" />;
    case 'performance':
      return <Gauge className="w-[14px] h-[14px]" />;
    case 'updates':
      return <Download className="w-[14px] h-[14px]" />;
  }
};

const MochySettingsDialog: React.FC = React.memo(() => {
  const {
    setSettingsOpen,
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
    ambientCoverTint,
    setAmbientCoverTint,
  } = useMochyStore(
    useShallow((s) => ({
      setSettingsOpen: s.setSettingsOpen,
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
      ambientCoverTint: s.ambientCoverTint,
      setAmbientCoverTint: s.setAmbientCoverTint,
    }))
  );

  const {
    activeMusicPlatform,
    switchMusicPlatform,
    isSpotifyConnected,
    spotifyConnectMode,
    spotifyActiveDeviceName,
    isLoudnessNormalizationActive,
    toggleLoudnessNormalization,
    isInfiniteRadioActive,
    toggleInfiniteRadio,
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
      isLoudnessNormalizationActive: s.isLoudnessNormalizationActive,
      toggleLoudnessNormalization: s.toggleLoudnessNormalization,
      isInfiniteRadioActive: s.isInfiniteRadioActive,
      toggleInfiniteRadio: s.toggleInfiniteRadio,
      sleepTimerMinutes: s.sleepTimerMinutes,
      setSleepTimer: s.setSleepTimer,
      performanceTier: s.performanceTier,
      effectiveTier: s.effectiveTier,
      setPerformanceTier: s.setPerformanceTier,
      autoQuality: s.autoQuality,
      setAutoQuality: s.setAutoQuality,
    }))
  );

  const { spotifyProfileName, disconnectSpotify } = useSpotifyPlayer();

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

  const [activeSection, setActiveSection] = useState<SettingsSectionId>('integrations');
  const [query, setQuery] = useState('');
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [ramSummary, setRamSummary] = useState<{
    primaryText: string;
    detailText: string;
  } | null>(null);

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
    }
  }, [activeSection]);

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
      const result = await clearAppCache();
      playbackHistoryService.clear();
      searchHistoryService.clear();
      await getDesktopApi()?.diagnostics?.trimMemory?.();
      await refreshMemoryStats();
      setCacheMessage(
        result.clearedEntries > 0
          ? `Memoria liberada (${result.clearedEntries} entradas purgadas).`
          : 'Cachés temporales, buffers de audio e historial liberados.'
      );
    } catch {
      setCacheMessage('No se pudo limpiar toda la caché.');
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Mochy"
      data-lg-preset={glassPreset}
      data-lg-intensity={glassIntensity}
      data-lg-tier={effectiveTier}
      className="mochy-lg-root fixed inset-0 z-[90] flex items-center justify-center p-[16px] select-none bg-transparent"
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
                </div>
              </>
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
                        'Libera buffers de audio, cachés en RAM, código y caché temporal.'}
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
                    <span>Liberar RAM</span>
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
                    onClick={() => void appUpdaterService.checkForUpdates()}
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
                    <div className="flex items-center justify-between gap-[12px]">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-white">
                          Nueva versión v{updater.latestVersion} disponible
                        </p>
                        <p className="text-[12px] text-white/60">
                          Paquete detectado para {formatTargetPlatformLabel(updater.targetOs)}.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void appUpdaterService.downloadUpdate()}
                        className="lg-play-pill h-[30px] px-[13px] rounded-full text-[12px] font-semibold cursor-pointer shrink-0"
                      >
                        Descargar
                      </button>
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
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
MochySettingsDialog.displayName = 'MochySettingsDialog';

/**
 * MochySettingsModal — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/settings.rs`.
 * Envoltorio ligero que no monta hooks ni suscripciones mientras `settingsOpen === false`.
 */
export const MochySettingsModal: React.FC = React.memo(() => {
  const settingsOpen = useMochyStore((s) => s.settingsOpen);
  if (!settingsOpen) return null;
  return <MochySettingsDialog />;
});

MochySettingsModal.displayName = 'MochySettingsModal';
export default MochySettingsModal;
