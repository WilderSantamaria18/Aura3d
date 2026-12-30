import React, { useState, useEffect, useRef, Suspense, lazy, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
const LandingMinimal = lazy(() =>
  import('./components/Landing/LandingMinimal').then((m) => ({ default: m.LandingMinimal }))
);
import { AutoThemeProvider } from './components/Theme/AutoThemeProvider';
import { AutoModeToast } from './components/UI/AutoModeToast';
import { UpdateAvailableToast } from './components/UI/UpdateAvailableToast';
import { PlatformSwitchOverlay } from './components/UI/PlatformSwitchOverlay';
import { useAudioPlayerActions } from './hooks/useAudioPlayer';
import { useAnalytics } from './hooks/useAnalytics';
import { useIdleTimer } from './hooks/useIdleTimer';
import { glassAppearanceService, notifyGlassMotionActivity } from './services/glassAppearanceService';
import './services/linerAccentService';
import { installNextTrackPrefetch } from './services/nextTrackPrefetchService';
import { installLinerAutoplaySimilar } from './services/linerRadioService';
import { useAutoPalette } from './hooks/useAutoPalette';
import { useSpotifyActions } from './hooks/useSpotifyPlayer';
import './services/playbackHistoryService';
import { usePlayerStore } from './stores/playerStore';
import { getStudioMood, useAestheticStore } from './stores/aestheticStore';
import { hexToRgba } from './types/audio';
import { AlertCircle, SlidersHorizontal } from 'lucide-react';
import { UniversalDropZone } from './components/UI/UniversalDropZone';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMediaSession } from './hooks/useMediaSession';
import { useChameleonPalette } from './hooks/useChameleonPalette';
import { installAdaptiveQuality } from './services/adaptiveQualityService';
import { installAdGuard } from './services/adGuardService';
import { ambientLightsService } from './services/ambientLightsService';
import { backgroundPowerService } from './services/backgroundPowerService';
import { getDesktopApi, hasFramelessWindowControls } from './services/desktopBridge';
import { readPendingDeepLinkFromLocation } from './services/deepLinkService';
import { GlobalYouTubeController } from './components/Player/GlobalYouTubePlayer';
import { MochyWindowControls } from './components/Mochy/MochyWindowControls';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { NetworkStatusBanner } from './components/UI/NetworkStatusBanner';

/**
 * Envoltorio seguro para React.lazy: garantiza siempre un objeto plano `{ default }`
 * con fallback al export nombrado (evita el crash `Cannot convert object to primitive value`
 * en `lazyInitializer` durante recargas HMR de Vite).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function safeLazy<T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, unknown>>,
  namedExport?: string
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await loader();
    const candidate =
      (mod && typeof mod === 'object' && 'default' in mod ? mod.default : undefined) ??
      (namedExport && mod && typeof mod === 'object' ? mod[namedExport] : undefined) ??
      (mod && typeof mod === 'object'
        ? Object.values(mod).find(
            (v) => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
          )
        : undefined);
    return { default: (candidate ?? (() => null)) as T };
  });
}

const loadAudioAnnouncer = () => import('./components/UI/AudioAnnouncer').then((m) => ({ default: m.AudioAnnouncer }));

/** Inactividad (ms) antes de que el Modo Cinema oculte la interfaz */
const CINEMA_IDLE_MS = 4000;

const LinerShell = safeLazy(() => import('./shells/LinerShell'), 'LinerShell');
const LiquidGlassShell = safeLazy(() => import('./shells/LiquidGlassShell'), 'LiquidGlassShell');
const AudioAnnouncer = safeLazy(loadAudioAnnouncer, 'AudioAnnouncer');
const AdminModal = safeLazy(() => import('./components/Admin/AdminModal'), 'AdminModal');
const KeyboardShortcutsModal = safeLazy(() => import('./components/UI/KeyboardShortcutsModal'), 'KeyboardShortcutsModal');
const AccountOnboardingModal = safeLazy(() => import('./components/UI/AccountOnboardingModal'), 'AccountOnboardingModal');
const SystemRequirementsModal = safeLazy(() => import('./components/UI/SystemRequirementsModal'), 'SystemRequirementsModal');
const UniversalCommandPalette = safeLazy(() => import('./components/UI/UniversalCommandPalette'), 'UniversalCommandPalette');
const StatsForNerdsModal = safeLazy(() => import('./components/UI/StatsForNerdsModal'), 'StatsForNerdsModal');

export const App: React.FC = () => {
  const { loadAudioFiles, loadYouTubeTrack, loadYouTubePlaylist } = useAudioPlayerActions();
  const { playUri: spotifyPlayUri, isSpotifyConnected: isSpotifyLinked } = useSpotifyActions();
  useAnalytics();
  useAutoPalette();
  const chameleonPalette = useChameleonPalette();
  useKeyboardShortcuts();
  useMediaSession();

  useEffect(() => {
    if (chameleonPalette.primary) {
      void ambientLightsService.syncColor(chameleonPalette.primary);
    }
  }, [chameleonPalette.primary]);

  useEffect(() => installAdaptiveQuality(), []);
  useEffect(() => installAdGuard(), []);

  useEffect(() => {
    const preload = () => {
      void loadAudioAnnouncer();
      if (glassAppearanceService.get().uiStyle === 'liner') {
        void import('./shells/LinerShell');
      } else {
        void import('./shells/LiquidGlassShell');
      }
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(preload);
    else window.setTimeout(preload, 1200);
  }, []);

  const {
    audioError: error,
    hasStarted,
    visualizerMode,
    autoMode,
    autoPalette,
    isLyricsOpen,
    isSidebarOpen,
    isKaraokeFullscreen,
    isVideoTheaterOpen,
    isAdminModalOpen,
    isSysReqModalOpen,
    isShortcutsModalOpen,
    isCommandPaletteOpen,
    isSessionStatsOpen,
    setSysReqModalOpen,
    blobSettings,
    updateBlobSettings,
    sleepTimerMinutes,
    decrementSleepTimer,
    setCommandPaletteOpen,
  } = usePlayerStore(
    useShallow((s) => ({
      audioError: s.audioError,
      hasStarted: s.hasStarted,
      visualizerMode: s.visualizerMode,
      autoMode: s.autoMode,
      autoPalette: s.autoPalette,
      isLyricsOpen: s.isLyricsOpen,
      isSidebarOpen: s.isSidebarOpen,
      isKaraokeFullscreen: s.isKaraokeFullscreen,
      isVideoTheaterOpen: s.isVideoTheaterOpen,
      isAdminModalOpen: s.isAdminModalOpen,
      isSysReqModalOpen: s.isSysReqModalOpen,
      isShortcutsModalOpen: s.isShortcutsModalOpen,
      isCommandPaletteOpen: s.isCommandPaletteOpen,
      isSessionStatsOpen: s.isSessionStatsOpen,
      setSysReqModalOpen: s.setSysReqModalOpen,
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
      sleepTimerMinutes: s.sleepTimerMinutes,
      decrementSleepTimer: s.decrementSleepTimer,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
    }))
  );

  const {
    studioMood,
    isCoverFlowOpen,
    isSpotifyHubOpen,
    isCollectionOpen,
    livingAlbumBackdrop,
    edgeLightMode,
    isYouTubeVideoVisible,
  } = useAestheticStore(
    useShallow((s) => ({
      studioMood: s.studioMood,
      isCoverFlowOpen: s.isCoverFlowOpen,
      isSpotifyHubOpen: s.isSpotifyHubOpen,
      isCollectionOpen: s.isCollectionOpen,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      edgeLightMode: s.edgeLightMode,
      isYouTubeVideoVisible: s.isYouTubeVideoVisible,
    }))
  );

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => usePlayerStore.getState().setAudioError(null), 8000);
    return () => window.clearTimeout(t);
  }, [error]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isSidebarOpen) {
      document.documentElement.setAttribute('data-liner-drawer-open', '1');
    } else {
      document.documentElement.removeAttribute('data-liner-drawer-open');
    }
    return () => {
      document.documentElement.removeAttribute('data-liner-drawer-open');
    };
  }, [isSidebarOpen]);
  const [isPowerSuspended, setIsPowerSuspended] = useState(() => backgroundPowerService.isSuspended());
  useEffect(() => backgroundPowerService.subscribe(setIsPowerSuspended), []);
  const uiStyle = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get().uiStyle,
    () => glassAppearanceService.get().uiStyle
  );
  const isLinerUi = uiStyle === 'liner';

  const isFullscreenOverlayOpen = isVideoTheaterOpen || isCoverFlowOpen || isSpotifyHubOpen;
  const shouldPauseGpuScene = isFullscreenOverlayOpen || isPowerSuspended;
  const hasActiveBackdropEffect =
    !shouldPauseGpuScene &&
    (livingAlbumBackdrop ||
      edgeLightMode !== 'off' ||
      (Boolean(blobSettings?.backgroundAtmosphere) && blobSettings?.backgroundAtmosphere !== 'none'));
  const isSplitLyricsActive =
    hasStarted &&
    isLyricsOpen &&
    visualizerMode !== 'lyrics_stage' &&
    !isKaraokeFullscreen &&
    !isCoverFlowOpen &&
    !isSidebarOpen;
  const activeMood = getStudioMood(studioMood);

  // Paleta de comandos global (Ctrl+K / Cmd+K) y deep links de arranque (?open=, ?v=, ?spotify_uri=)
  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    if (deepLinkHandledRef.current || typeof window === 'undefined') return;
    const link = readPendingDeepLinkFromLocation(window.location.search);
    if (!link) return;
    deepLinkHandledRef.current = true;
    window.history.replaceState({}, document.title, window.location.pathname);

    if (link.source === 'youtube' && link.kind === 'video') {
      void loadYouTubeTrack(link.id);
    } else if (link.source === 'youtube' && link.kind === 'playlist') {
      void loadYouTubePlaylist(link.id, 'Playlist de YouTube', 'YouTube');
    } else if (link.source === 'spotify' && isSpotifyLinked) {
      if (link.kind === 'track') void spotifyPlayUri(link.uri);
      else void spotifyPlayUri(link.uri, link.uri);
    }
  }, [loadYouTubeTrack, loadYouTubePlaylist, spotifyPlayUri, isSpotifyLinked]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [setCommandPaletteOpen]);

  // Temporizador de apagado
  useEffect(() => {
    if (sleepTimerMinutes <= 0) return;
    const timer = window.setInterval(() => {
      decrementSleepTimer();
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerMinutes, decrementSleepTimer]);

  const isVideoActive = isYouTubeVideoVisible || isVideoTheaterOpen;

  // Fase 5 Zero-Latency: marcar `:root[data-video-active="1"]` cuando el vídeo está activo
  // para congelar animaciones CSS de bordes y aligerar blur sobre el iframe hardware-decoded.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isVideoActive) {
      document.documentElement.setAttribute('data-video-active', '1');
    } else {
      document.documentElement.removeAttribute('data-video-active');
    }
    return () => {
      document.documentElement.removeAttribute('data-video-active');
    };
  }, [isVideoActive]);

  // Purga automática de cachés en memoria y Working Set al cambiar de shell (Liquid Glass ↔ Liner)
  const prevUiStyleRef = useRef(uiStyle);
  useEffect(() => {
    if (prevUiStyleRef.current === uiStyle) return;
    prevUiStyleRef.current = uiStyle;
    window.dispatchEvent(new Event('aura:purge-memory-caches'));
    const t = window.setTimeout(() => {
      void getDesktopApi()?.diagnostics?.trimMemory?.();
    }, 450);
    return () => window.clearTimeout(t);
  }, [uiStyle]);

  // Bloque 1B: Prefetch 0 ms de portada HD y letras de la siguiente canción en la cola + Auto-relleno de similares estilo Liner
  useEffect(() => {
    if (!hasStarted) return;
    const stopPrefetch = installNextTrackPrefetch();
    const stopAutoplay = installLinerAutoplaySimilar(
      (listener) => usePlayerStore.subscribe(listener),
      () => usePlayerStore.getState()
    );
    return () => {
      stopPrefetch();
      stopAutoplay();
    };
  }, [hasStarted]);

  // Bloque 1A: Glass Freeze temporal al abrir/cerrar Sidebar o cambiar visualizador (técnica Square 55af88a)
  useEffect(() => {
    if (!hasStarted) return;
    notifyGlassMotionActivity(190);
  }, [hasStarted, isSidebarOpen, visualizerMode]);

  const userInteracting = usePlayerStore((s) => s.userInteracting);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const [isDockHovered, setIsDockHovered] = useState(false);
  const isUiIdle = usePlayerStore((s) => s.isUiIdle);
  const setIsUiIdle = usePlayerStore((s) => s.setIsUiIdle);
  const isUiHidden = blobSettings?.isUiHidden || false;

  const isZenGhostMode = hasStarted && (userInteracting || isUiIdle) && !isDockHovered && !isUiHidden;
  const isCinemaIdle = isUiIdle && isPlaying && !isDockHovered;
  const shouldHideUI = isUiHidden || isCinemaIdle;

  const [landingDismissed, setLandingDismissed] = useState(hasStarted);
  const [prevHasStarted, setPrevHasStarted] = useState(hasStarted);
  if (prevHasStarted !== hasStarted) {
    setPrevHasStarted(hasStarted);
    if (!hasStarted) setLandingDismissed(false);
  }
  const showLanding = !hasStarted || !landingDismissed;
  const isTransitioning = usePlayerStore((s) => s.isTransitioning);

  // La Landing Page solo se muestra una vez tras instalar; en aperturas posteriores entra directo a Auralis
  const checkedLandingSeenRef = useRef(false);
  useEffect(() => {
    if (checkedLandingSeenRef.current) return;
    checkedLandingSeenRef.current = true;
    try {
      if (localStorage.getItem('aura3d_landing_seen_v1') === '1' && !usePlayerStore.getState().hasStarted) {
        usePlayerStore.getState().setHasStarted(true);
        setLandingDismissed(true);
      }
    } catch {
      /* ignorar */
    }
  }, []);

  useEffect(() => {
    document.body.classList.toggle('in-player', hasStarted);
    document.documentElement.classList.toggle('in-player', hasStarted);
    if (!hasStarted) return;
    try {
      localStorage.setItem('aura3d_landing_seen_v1', '1');
    } catch {
      /* ignorar */
    }
    const timer = window.setTimeout(() => setLandingDismissed(true), 950);
    return () => clearTimeout(timer);
  }, [hasStarted]);

  const cinemaEnabled =
    hasStarted &&
    isPlaying &&
    !isLyricsOpen &&
    !isSidebarOpen &&
    !isKaraokeFullscreen &&
    !isSpotifyHubOpen &&
    !isCollectionOpen;
  useIdleTimer({ timeout: CINEMA_IDLE_MS, enabled: cinemaEnabled, onIdleChange: setIsUiIdle });

  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!rootRef.current) return;
    const observer = new ResizeObserver(() => {
      window.dispatchEvent(new Event('resize'));
    });
    observer.observe(rootRef.current);
    const handleFullscreen = () => {
      window.dispatchEvent(new Event('resize'));
    };
    document.addEventListener('fullscreenchange', handleFullscreen);
    return () => {
      observer.disconnect();
      document.removeEventListener('fullscreenchange', handleFullscreen);
    };
  }, []);

  // Paleta editorial del estudio (sin Lucid forzado: se adapta a portada o al mood elegido)
  const useMoodOverride = studioMood !== 'cover';
  const activePrimary = useMoodOverride
    ? activeMood.primary
    : autoMode
      ? autoPalette.primary
      : '#f4f6fb';
  const activeSecondary = useMoodOverride
    ? activeMood.secondary
    : autoMode
      ? autoPalette.secondary
      : '#64748b';
  const activeGlow = hexToRgba(activePrimary, 0.22);
  const activeGlass = 'rgba(10, 13, 22, 0.72)';
  const activeBorder = 'rgba(255, 255, 255, 0.14)';
  const activeBg = useMoodOverride
    ? `radial-gradient(ellipse at 30% 25%, ${hexToRgba(activePrimary, 0.14)} 0%, ${hexToRgba(activeSecondary, 0.08)} 48%, #04060d 85%, #020308 100%)`
    : autoMode
      ? autoPalette.bg
      : '#04060d';

  return (
    <div
      ref={rootRef}
      className={`relative w-full ${
        hasStarted ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } select-none font-sans transition-colors duration-700`}
      style={{
        '--lucid-primary': activePrimary,
        '--lucid-secondary': activeSecondary,
        '--lucid-glow': activeGlow,
        '--lucid-glass': activeGlass,
        '--lucid-border': activeBorder,
        '--lucid-text': activePrimary,
        '--lucid-bg': activeBg,
        background: activeBg,
      } as React.CSSProperties}
    >
      {/* 0.1 Restaurar interfaz cuando está oculta en Modo Galería */}
      {isUiHidden && hasStarted && (
        <button
          type="button"
          onClick={() => updateBlobSettings({ isUiHidden: false })}
          className={`fixed top-4 ${
            hasFramelessWindowControls() ? 'right-[112px]' : 'right-4'
          } z-50 h-10 px-4 rounded-full ios-glass-chrome ios-press text-white flex items-center gap-2 text-[12.5px] font-semibold select-none pointer-events-auto cursor-pointer`}
          title="Mostrar controles (G o Esc)"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Mostrar controles</span>
        </button>
      )}

      {/* 1. Landing Page */}
      {showLanding && (
        <div
          className={`w-full z-50 transition-all duration-900 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            hasStarted
              ? 'fixed inset-0 -translate-y-full opacity-0 pointer-events-none'
              : 'relative min-h-[100dvh] opacity-100 pointer-events-auto'
          }`}
          style={{ display: hasStarted && !isTransitioning ? 'none' : 'block' }}
        >
          <Suspense fallback={null}>
            <LandingMinimal />
          </Suspense>
        </div>
      )}

      {/* 2. Shells mutuamente excluyentes: LinerShell (ultraligero) vs LiquidGlassShell (3D/Vidrio) */}
      <Suspense fallback={null}>
        {isLinerUi ? (
          <LinerShell
            hasStarted={hasStarted}
            shouldPauseGpuScene={isPowerSuspended}
            isUiHidden={isUiHidden}
          />
        ) : (
          <LiquidGlassShell
            hasStarted={hasStarted}
            shouldPauseGpuScene={shouldPauseGpuScene}
            isPowerSuspended={isPowerSuspended}
            isVideoActive={isVideoActive}
            hasActiveBackdropEffect={hasActiveBackdropEffect}
            isSplitLyricsActive={isSplitLyricsActive}
            isFullscreenOverlayOpen={isFullscreenOverlayOpen}
            shouldHideUI={shouldHideUI}
            isZenGhostMode={isZenGhostMode}
            isDockHovered={isDockHovered}
            setIsDockHovered={setIsDockHovered}
          />
        )}
      </Suspense>

      {/* Notificación de Error */}
      {error && (
        <div
          role="alert"
          onClick={() => usePlayerStore.getState().setAudioError(null)}
          title="Pulsa para cerrar"
          className="fixed top-20 right-6 z-50 max-w-sm cursor-pointer px-4 py-3 rounded-[20px] ios-glass-sheet border border-rose-400/30 text-rose-100 text-xs flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
          <span>{error}</span>
        </div>
      )}

      {/* Aviso reactivo de conectividad */}
      <NetworkStatusBanner />

      {isAdminModalOpen && (
        <Suspense fallback={null}>
          <AdminModal />
        </Suspense>
      )}

      {/* Utilidades globales estrictamente bajo demanda (0 RAM mientras están cerradas) */}
      <Suspense fallback={null}>
        {isShortcutsModalOpen && <KeyboardShortcutsModal />}
        <AccountOnboardingModal />
        {isSysReqModalOpen && (
          <SystemRequirementsModal
            isOpen={isSysReqModalOpen}
            onClose={() => setSysReqModalOpen(false)}
          />
        )}
        {isCommandPaletteOpen && <UniversalCommandPalette />}
        {isSessionStatsOpen && <StatsForNerdsModal />}
      </Suspense>

      <GlobalYouTubeController />
      <MochyWindowControls />
      <UniversalDropZone onFilesDropped={loadAudioFiles} />
      <AutoModeToast />
      <UpdateAvailableToast />
      <PlatformSwitchOverlay />

      {hasStarted && (
        <Suspense fallback={null}>
          <AudioAnnouncer />
        </Suspense>
      )}
    </div>
  );
};

export const AppWithProviders: React.FC = () => (
  <ErrorBoundary>
    <AutoThemeProvider>
      <App />
    </AutoThemeProvider>
  </ErrorBoundary>
);

export default AppWithProviders;
