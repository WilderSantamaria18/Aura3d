import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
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
import { MotionConfig, motion } from 'framer-motion';
import { notifyGlassMotionActivity } from './services/glassAppearanceService';
import { installNextTrackPrefetch } from './services/nextTrackPrefetchService';
import { iosSceneVariants } from './motion/iosSprings';
import { useAutoPalette } from './hooks/useAutoPalette';
import { useSpotifyPlayer } from './hooks/useSpotifyPlayer';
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
import { readPendingDeepLinkFromLocation } from './services/deepLinkService';
import { WebGLContextHandler } from './components/3D/WebGLContextHandler';
import { AmbientGlowLayer } from './components/Effects/AmbientGlowLayer';
import { CausticsOverlay } from './components/Effects/CausticsOverlay';
import { GlobalYouTubeController } from './components/Player/GlobalYouTubePlayer';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { LivingAlbumBackdrop } from './components/Effects/LivingAlbumBackdrop';
import { LiquifyGlassFilterHost } from './components/Effects/LiquifyGlassFilterHost';
import { TrackActionSheet } from './components/UI/TrackActionSheet';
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

const loadHeaderBar = () => import('./components/UI/HeaderBar').then((m) => ({ default: m.HeaderBar }));
const loadMiniPlayer = () => import('./components/Player/MiniPlayer').then((m) => ({ default: m.MiniPlayer }));
const loadLiquidPlaybackDock = () =>
  import('./components/Player/LiquidPlaybackDock').then((m) => ({ default: m.LiquidPlaybackDock }));
const loadAtmosphereBackground = () =>
  import('./components/Visualizers/AtmosphereBackground').then((m) => ({ default: m.AtmosphereBackground }));
const loadAudioAnnouncer = () => import('./components/UI/AudioAnnouncer').then((m) => ({ default: m.AudioAnnouncer }));

/** Inactividad (ms) antes de que el Modo Cinema oculte la interfaz */
const CINEMA_IDLE_MS = 4000;

const HeaderBar = safeLazy(loadHeaderBar, 'HeaderBar');
const AudioAnnouncer = safeLazy(loadAudioAnnouncer, 'AudioAnnouncer');
const MiniPlayer = safeLazy(loadMiniPlayer, 'MiniPlayer');
const LiquidPlaybackDock = safeLazy(loadLiquidPlaybackDock, 'LiquidPlaybackDock');
const AtmosphereBackground = safeLazy(loadAtmosphereBackground, 'AtmosphereBackground');
const CanvasBackdropLayer = safeLazy(() => import('./components/Player/CanvasBackdropLayer'), 'CanvasBackdropLayer');

const RainbowBlobVisualizer = safeLazy(() => import('./components/Visualizers/RainbowBlobVisualizer'), 'RainbowBlobVisualizer');
const LiquidLyricsStageVisualizer = safeLazy(() => import('./components/Visualizers/LiquidLyricsStageVisualizer'), 'LiquidLyricsStageVisualizer');
const LiquidGlassVisualizer = safeLazy(() => import('./components/Visualizers/LiquidGlassVisualizer'), 'LiquidGlassVisualizer');
const VisualizerPanel = safeLazy(() => import('./components/UI/VisualizerPanel'), 'VisualizerPanel');
const SpotifyHubModal = safeLazy(() => import('./components/UI/SpotifyHubModal'), 'SpotifyHubModal');
const CollectionModal = safeLazy(() => import('./components/UI/CollectionModal'), 'CollectionModal');
const AdminModal = safeLazy(() => import('./components/Admin/AdminModal'), 'AdminModal');
const PlaylistSidebar = safeLazy(() => import('./components/UI/PlaylistSidebar'), 'PlaylistSidebar');
const LyricsOverlay = safeLazy(() => import('./components/Lyrics/LyricsOverlay'), 'LyricsOverlay');
const KeyboardShortcutsModal = safeLazy(() => import('./components/UI/KeyboardShortcutsModal'), 'KeyboardShortcutsModal');
const AccountOnboardingModal = safeLazy(() => import('./components/UI/AccountOnboardingModal'), 'AccountOnboardingModal');
const UserProfileModal = safeLazy(() => import('./components/UI/UserProfileModal'), 'UserProfileModal');
const SystemRequirementsModal = safeLazy(() => import('./components/UI/SystemRequirementsModal'), 'SystemRequirementsModal');
const UniversalCommandPalette = safeLazy(() => import('./components/UI/UniversalCommandPalette'), 'UniversalCommandPalette');
const SessionStatsModal = safeLazy(() => import('./components/UI/SessionStatsModal'), 'SessionStatsModal');
const RgbGlitchOverlay = safeLazy(() => import('./components/Visualizers/RgbGlitchOverlay'), 'RgbGlitchOverlay');
const RetroCrtOverlay = safeLazy(() => import('./components/UI/RetroCrtOverlay'), 'RetroCrtOverlay');
const AmbientGlow = safeLazy(() => import('./components/UI/AmbientGlow'), 'AmbientGlow');
const Ambilight360Layer = safeLazy(() => import('./components/Effects/Ambilight360Layer'), 'Ambilight360Layer');
const VideoTheaterModal = safeLazy(() => import('./components/Player/VideoTheaterModal'), 'VideoTheaterModal');
const StudioCoverFlowModal = safeLazy(() => import('./components/Player/StudioCoverFlowModal'), 'StudioCoverFlowModal');
const FloatingLyricsStrip = safeLazy(() => import('./components/Lyrics/FloatingLyricsStrip'), 'FloatingLyricsStrip');
const NextSongGlassCard = safeLazy(() => import('./components/Player/NextSongGlassCard'), 'NextSongGlassCard');
const StandbyClockOverlay = safeLazy(() => import('./components/Player/StandbyClockOverlay'), 'StandbyClockOverlay');

export const App: React.FC = () => {
  const { loadAudioFiles, loadYouTubeTrack, loadYouTubePlaylist } = useAudioPlayerActions();
  const error = usePlayerStore((s) => s.audioError);
  const { playUri: spotifyPlayUri, isSpotifyConnected: isSpotifyLinked } = useSpotifyPlayer();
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
      void loadHeaderBar();
      void loadMiniPlayer();
      void loadLiquidPlaybackDock();
      void loadAtmosphereBackground();
      void loadAudioAnnouncer();
      void import('./components/Effects/Ambilight360Layer');
      void import('./components/UI/AmbientGlow');
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(preload);
    else window.setTimeout(preload, 1500);
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => usePlayerStore.getState().setAudioError(null), 8000);
    return () => window.clearTimeout(t);
  }, [error]);

  const hasStarted = usePlayerStore((s) => s.hasStarted);
  const visualizerMode = usePlayerStore((s) => s.visualizerMode);
  const autoMode = usePlayerStore((s) => s.autoMode);
  const autoPalette = usePlayerStore((s) => s.autoPalette);
  const isLyricsOpen = usePlayerStore((s) => s.isLyricsOpen);
  const isSidebarOpen = usePlayerStore((s) => s.isSidebarOpen);
  const isKaraokeFullscreen = usePlayerStore((s) => s.isKaraokeFullscreen);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const isAdminModalOpen = usePlayerStore((s) => s.isAdminModalOpen);
  const isSysReqModalOpen = usePlayerStore((s) => s.isSysReqModalOpen);
  const setSysReqModalOpen = usePlayerStore((s) => s.setSysReqModalOpen);
  const blobSettings = usePlayerStore((s) => s.blobSettings);
  const updateBlobSettings = usePlayerStore((s) => s.updateBlobSettings);
  const sleepTimerMinutes = usePlayerStore((s) => s.sleepTimerMinutes);
  const decrementSleepTimer = usePlayerStore((s) => s.decrementSleepTimer);
  const setCommandPaletteOpen = usePlayerStore((s) => s.setCommandPaletteOpen);

  const studioMood = useAestheticStore((s) => s.studioMood);
  const isCoverFlowOpen = useAestheticStore((s) => s.isCoverFlowOpen);
  const isSpotifyHubOpen = useAestheticStore((s) => s.isSpotifyHubOpen);
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const [isPowerSuspended, setIsPowerSuspended] = useState(() => backgroundPowerService.isSuspended());
  useEffect(() => backgroundPowerService.subscribe(setIsPowerSuspended), []);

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

  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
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

  // Fase 3 Zero-Latency: precarga ociosa de paneles críticos tras entrar al reproductor
  // para que el primer clic en Ajustes, Biblioteca o Letras abra sin delay de red/chunk.
  useEffect(() => {
    if (!hasStarted || typeof window === 'undefined') return;
    const schedule =
      'requestIdleCallback' in window
        ? (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback
        : (cb: () => void) => window.setTimeout(cb, 350);
    const cancel =
      'cancelIdleCallback' in window
        ? (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback
        : (id: number) => window.clearTimeout(id);
    const id = schedule(() => {
      void import('./components/UI/IOSControlCenter');
      void import('./components/UI/PlaylistSidebar');
      void import('./components/Visualizers/LiquidLyricsStageVisualizer');
    });
    return () => cancel(id);
  }, [hasStarted]);

  // Bloque 1B: Prefetch 0 ms de portada HD y letras de la siguiente canción en la cola
  useEffect(() => {
    if (!hasStarted) return;
    return installNextTrackPrefetch();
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
    !isKaraokeFullscreen;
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
      {/* 0. Kawarp Vivo de Portada, Lente Óptica SVG y Atmósferas */}
      <LiquifyGlassFilterHost />
      {!shouldPauseGpuScene && <LivingAlbumBackdrop />}
      {hasStarted && !shouldPauseGpuScene && (
        <Suspense fallback={null}>
          <AtmosphereBackground />
          <CanvasBackdropLayer />
        </Suspense>
      )}

      {/* 0.05 Capas sutiles de iluminación ambiente (solo cuando hay un efecto de fondo activo) */}
      {hasActiveBackdropEffect && <AmbientGlowLayer />}
      {hasActiveBackdropEffect && <CausticsOverlay />}

      {/* 0.1 Restaurar interfaz cuando está oculta en Modo Galería */}
      {isUiHidden && hasStarted && (
        <button
          type="button"
          onClick={() => updateBlobSettings({ isUiHidden: false })}
          className="fixed top-4 right-4 z-50 h-10 px-4 rounded-full ios-glass-chrome ios-press text-white flex items-center gap-2 text-[12.5px] font-semibold select-none pointer-events-auto cursor-pointer"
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

      {/* 2. Visualizador Activo (Pantalla Completa o Split-View 58% con Letras Liquify) */}
      <div
        className={`fixed inset-y-0 left-0 h-full min-h-[55dvh] z-10 pointer-events-none transition-[opacity,width] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
          isSplitLyricsActive ? 'w-full lg:w-[58%]' : 'w-full'
        } ${
          hasStarted ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {hasStarted && !shouldPauseGpuScene && (
          <Suspense fallback={<div className="w-full h-full" />}>
            <motion.div
              key={visualizerMode}
              className="w-full h-full pointer-events-auto"
              variants={iosSceneVariants}
              initial="initial"
              animate="animate"
            >
              {visualizerMode === 'lyrics_stage' ? (
                <LiquidLyricsStageVisualizer />
              ) : visualizerMode === 'liquid_glass' ? (
                <LiquidGlassVisualizer />
              ) : (
                <RainbowBlobVisualizer />
              )}
            </motion.div>
          </Suspense>
        )}
      </div>

      {/* Panel de Personalización del Visualizador Activo (Letras / Cristal Líquido) */}
      {hasStarted && visualizerMode !== 'blob' && (
        <Suspense fallback={null}>
          <VisualizerPanel />
        </Suspense>
      )}

      {/* Post-procesado óptico (suspendido durante reproducción de vídeo para 0 competencia GPU) */}
      {hasStarted && !shouldPauseGpuScene && !isVideoActive && (
        <Suspense fallback={null}>
          <RgbGlitchOverlay />
          <RetroCrtOverlay />
          <AmbientGlow />
        </Suspense>
      )}

      {/* Capa única global de Ambilight 360 Liquid Glass (Void, Liquid Cover, Letras y Cover Flow) */}
      {hasStarted && !isPowerSuspended && (
        <Suspense fallback={null}>
          <Ambilight360Layer />
        </Suspense>
      )}

      {/* 3. Barra de Navegación Superior iOS Liquid Glass (Auto-ocultación Cinemática Zero-Chrome) */}
      {hasStarted && !isFullscreenOverlayOpen && (
        <motion.div
          className="fixed top-0 left-0 right-0 z-[62] pointer-events-none"
          initial={false}
          animate={shouldHideUI ? { opacity: 0, y: '-100%' } : { opacity: 1, y: 0 }}
          transition={{ duration: 0.48, ease: [0.2, 0.8, 0.2, 1] }}
          style={{ pointerEvents: 'none' }}
        >
          <Suspense fallback={null}>
            <HeaderBar />
          </Suspense>
        </motion.div>
      )}

      {/* 4. Dock de Reproducción Líquido + Tarjeta Flotante «Siguiente» estilo Liquify */}
      {hasStarted && !isFullscreenOverlayOpen && (
        <Suspense fallback={null}>
          <LiquidPlaybackDock
            shouldHideUI={shouldHideUI}
            isZenGhostMode={isZenGhostMode}
            isDockHovered={isDockHovered}
            setIsDockHovered={setIsDockHovered}
          />
          <NextSongGlassCard shouldHideUI={shouldHideUI} />
        </Suspense>
      )}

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

      {/* Aviso reactivo de conectividad + Menú contextual unificado Liquid Glass */}
      <NetworkStatusBanner />
      <TrackActionSheet />

      {/* Paneles y Modales Activos */}
      {((isLyricsOpen && visualizerMode !== 'lyrics_stage') || isKaraokeFullscreen) && (
        <Suspense fallback={null}>
          <LyricsOverlay />
        </Suspense>
      )}
      {isVideoTheaterOpen && (
        <Suspense fallback={null}>
          <VideoTheaterModal />
        </Suspense>
      )}
      {isSidebarOpen && (
        <Suspense fallback={null}>
          <PlaylistSidebar />
        </Suspense>
      )}
      {isAdminModalOpen && (
        <Suspense fallback={null}>
          <AdminModal />
        </Suspense>
      )}

      {/* MiniPlayer, Cover Flow Visualizer, Catálogo Álbumes/Playlists y Letras Flotantes */}
      {hasStarted && (
        <>
          <Suspense fallback={null}>
            <MiniPlayer />
          </Suspense>
          <Suspense fallback={null}>
            <StudioCoverFlowModal />
          </Suspense>
          <Suspense fallback={null}>
            <SpotifyHubModal />
          </Suspense>
          <Suspense fallback={null}>
            <CollectionModal />
          </Suspense>
          <Suspense fallback={null}>
            <FloatingLyricsStrip />
          </Suspense>
          <Suspense fallback={null}>
            <StandbyClockOverlay
              isZenActive={shouldHideUI}
              onExit={() => usePlayerStore.getState().setIsUiIdle(false)}
            />
          </Suspense>
        </>
      )}

      {/* Utilidades de Estudio */}
      <Suspense fallback={null}>
        <KeyboardShortcutsModal />
        <AccountOnboardingModal />
        <UserProfileModal />
        <SystemRequirementsModal
          isOpen={isSysReqModalOpen}
          onClose={() => setSysReqModalOpen(false)}
        />
        <UniversalCommandPalette />
        <SessionStatsModal />
      </Suspense>

      <WebGLContextHandler />

      <GlobalYouTubeController />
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
    <MotionConfig reducedMotion="user">
      <AutoThemeProvider>
        <App />
      </AutoThemeProvider>
    </MotionConfig>
  </ErrorBoundary>
);

export default AppWithProviders;
