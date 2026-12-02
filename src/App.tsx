import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { LandingMinimal } from './components/Landing/LandingMinimal';
import { AutoThemeProvider } from './components/Theme/AutoThemeProvider';
import { AutoModeToast } from './components/UI/AutoModeToast';
import { useAudioPlayerActions } from './hooks/useAudioPlayer';
import { useAnalytics } from './hooks/useAnalytics';
import { useIdleTimer } from './hooks/useIdleTimer';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { iosSceneVariants } from './motion/iosSprings';
import { useAutoPalette } from './hooks/useAutoPalette';
import { useSpotifyPlayer } from './hooks/useSpotifyPlayer';
import { usePlayerStore } from './stores/playerStore';
import { getStudioMood, useAestheticStore } from './stores/aestheticStore';
import { hexToRgba } from './types/audio';
import { AlertCircle, SlidersHorizontal } from 'lucide-react';
import { UniversalDropZone } from './components/UI/UniversalDropZone';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMediaSession } from './hooks/useMediaSession';
import { useChameleonPalette } from './hooks/useChameleonPalette';
import { installAdaptiveQuality } from './services/adaptiveQualityService';
import { WebGLContextHandler } from './components/3D/WebGLContextHandler';
import { AmbientGlowLayer } from './components/Effects/AmbientGlowLayer';
import { CausticsOverlay } from './components/Effects/CausticsOverlay';
import { GlobalYouTubeController } from './components/Player/GlobalYouTubePlayer';
import { ErrorBoundary } from './components/Common/ErrorBoundary';
import { WallpaperBackground } from './components/Wallpapers/WallpaperBackground';
import { LivingAlbumBackdrop } from './components/Wallpapers/LivingAlbumBackdrop';
import { LiquifyGlassFilterHost } from './components/Effects/LiquifyGlassFilterHost';
import { VisualFeedbackRippleRoot } from './components/UI/VisualFeedbackRipple';

const loadHeaderBar = () => import('./components/UI/HeaderBar').then((m) => ({ default: m.HeaderBar }));
const loadMiniPlayer = () => import('./components/Player/MiniPlayer').then((m) => ({ default: m.MiniPlayer }));
const loadLiquidPlaybackDock = () =>
  import('./components/Player/LiquidPlaybackDock').then((m) => ({ default: m.LiquidPlaybackDock }));
const loadAtmosphereBackground = () =>
  import('./components/Visualizers/AtmosphereBackground').then((m) => ({ default: m.AtmosphereBackground }));
const loadWallpaperPanel = () => import('./components/Wallpapers/WallpaperPanel').then((m) => ({ default: m.WallpaperPanel }));
const loadAudioAnnouncer = () => import('./components/UI/AudioAnnouncer').then((m) => ({ default: m.AudioAnnouncer }));

/** Inactividad (ms) antes de que el Modo Cinema oculte la interfaz */
const CINEMA_IDLE_MS = 4000;

const HeaderBar = lazy(loadHeaderBar);
const AudioAnnouncer = lazy(loadAudioAnnouncer);
const MiniPlayer = lazy(loadMiniPlayer);
const LiquidPlaybackDock = lazy(loadLiquidPlaybackDock);
const AtmosphereBackground = lazy(loadAtmosphereBackground);
const WallpaperPanel = lazy(loadWallpaperPanel);

const RainbowBlobVisualizer = lazy(() => import('./components/Visualizers/RainbowBlobVisualizer'));
const SynthwaveGridVisualizer = lazy(() => import('./components/Visualizers/SynthwaveGridVisualizer'));
const LiquidGlassVisualizer = lazy(() => import('./components/Visualizers/LiquidGlassVisualizer'));
const VisualizerPanel = lazy(() => import('./components/UI/VisualizerPanel'));
const AdminModal = lazy(() => import('./components/Admin/AdminModal'));
const PlaylistSidebar = lazy(() => import('./components/UI/PlaylistSidebar'));
const LyricsOverlay = lazy(() => import('./components/Lyrics/LyricsOverlay'));
const KeyboardShortcutsModal = lazy(() => import('./components/UI/KeyboardShortcutsModal'));
const QuickstartStudioModal = lazy(() => import('./components/UI/QuickstartStudioModal'));
const UserProfileModal = lazy(() => import('./components/UI/UserProfileModal'));
const SystemRequirementsModal = lazy(() => import('./components/UI/SystemRequirementsModal'));
const UniversalCommandPalette = lazy(() => import('./components/UI/UniversalCommandPalette'));
const SessionStatsModal = lazy(() => import('./components/UI/SessionStatsModal'));
const RgbGlitchOverlay = lazy(() => import('./components/Visualizers/RgbGlitchOverlay').then((m) => ({ default: m.RgbGlitchOverlay })));
const RetroCrtOverlay = lazy(() => import('./components/UI/RetroCrtOverlay').then((m) => ({ default: m.RetroCrtOverlay })));
const AmbientGlow = lazy(() => import('./components/UI/AmbientGlow').then((m) => ({ default: m.AmbientGlow })));
const Ambilight360Layer = lazy(() => import('./components/Effects/Ambilight360Layer').then((m) => ({ default: m.Ambilight360Layer })));
const CameraPresetBar = lazy(() => import('./components/UI/CameraPresetBar').then((m) => ({ default: m.CameraPresetBar })));
const CinematicStagePostFx = lazy(() => import('./components/Visualizers/CinematicStagePostFx').then((m) => ({ default: m.CinematicStagePostFx })));
const VideoTheaterModal = lazy(() => import('./components/Player/VideoTheaterModal'));
const StudioCoverFlowModal = lazy(() => import('./components/Player/StudioCoverFlowModal'));
const FloatingLyricsStrip = lazy(() => import('./components/Lyrics/FloatingLyricsStrip'));
const NextSongGlassCard = lazy(() => import('./components/Player/NextSongGlassCard'));

export const App: React.FC = () => {
  const { loadAudioFiles } = useAudioPlayerActions();
  const error = usePlayerStore((s) => s.audioError);
  useSpotifyPlayer();
  useAnalytics();
  useAutoPalette();
  useChameleonPalette();
  useKeyboardShortcuts();
  useMediaSession();

  useEffect(() => installAdaptiveQuality(), []);

  useEffect(() => {
    const preload = () => {
      void loadHeaderBar();
      void loadMiniPlayer();
      void loadLiquidPlaybackDock();
      void loadAtmosphereBackground();
      void loadWallpaperPanel();
      void loadAudioAnnouncer();
      void import('./components/Visualizers/CinematicStagePostFx');
      void import('./components/Effects/Ambilight360Layer');
      void import('./components/UI/AmbientGlow');
      void import('./components/UI/CameraPresetBar');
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
  const isSplitLyricsActive =
    hasStarted && isLyricsOpen && !isKaraokeFullscreen && !isCoverFlowOpen && !isSidebarOpen;
  const activeMood = getStudioMood(studioMood);

  // Paleta de comandos global (Ctrl+K / Cmd+K)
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

  useEffect(() => {
    document.body.classList.toggle('in-player', hasStarted);
    document.documentElement.classList.toggle('in-player', hasStarted);
    if (!hasStarted) return;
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

  // Atajos globales: G (Galería), C (Cover Flow), F (Pantalla completa), Esc (Restaurar UI)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        updateBlobSettings({ isUiHidden: !isUiHidden });
      } else if ((e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        useAestheticStore.getState().toggleCoverFlow();
      } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen?.();
        else void document.documentElement.requestFullscreen?.().catch(() => undefined);
      } else if (e.key === 'Escape' && isUiHidden) {
        e.preventDefault();
        updateBlobSettings({ isUiHidden: false });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isUiHidden, updateBlobSettings]);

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
      {/* 0. Fondos 4K, Kawarp Vivo de Portada, Lente Óptica SVG y Atmósferas */}
      <LiquifyGlassFilterHost />
      <WallpaperBackground />
      <LivingAlbumBackdrop />
      {hasStarted && (
        <Suspense fallback={null}>
          <AtmosphereBackground />
        </Suspense>
      )}

      {/* 0.05 Capas sutiles de iluminación ambiente */}
      <AmbientGlowLayer />
      <CausticsOverlay />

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
          <LandingMinimal />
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
        {hasStarted && !isVideoTheaterOpen && !isCoverFlowOpen && (
          <Suspense fallback={<div className="w-full h-full" />}>
            <AnimatePresence mode="wait">
              <motion.div
                key={visualizerMode}
                className="w-full h-full pointer-events-auto"
                variants={iosSceneVariants}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                {visualizerMode === 'synthwave' ? (
                  <SynthwaveGridVisualizer />
                ) : visualizerMode === 'liquid_glass' ? (
                  <LiquidGlassVisualizer />
                ) : (
                  <RainbowBlobVisualizer />
                )}
              </motion.div>
            </AnimatePresence>
          </Suspense>
        )}
      </div>

      {/* Panel de Personalización del Visualizador Activo (Synthwave / Terreno) */}
      {hasStarted && visualizerMode !== 'blob' && (
        <Suspense fallback={null}>
          <VisualizerPanel />
        </Suspense>
      )}

      {/* Post-procesado óptico y Ambilight 25 nodos */}
      {hasStarted && (
        <Suspense fallback={null}>
          <RgbGlitchOverlay />
          <RetroCrtOverlay />
          <CinematicStagePostFx />
          <AmbientGlow />
          <Ambilight360Layer />
        </Suspense>
      )}

      {/* Perspectivas de cámara 3D en Terreno */}
      <AnimatePresence>
        {hasStarted && !shouldHideUI && (
          <motion.div
            key="camera-presets"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <Suspense fallback={null}>
              <CameraPresetBar />
            </Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3. Barra de Navegación Superior iOS Liquid Glass (Auto-ocultación Cinemática Zero-Chrome) */}
      {hasStarted && (
        <motion.div
          className="fixed top-0 left-0 right-0 z-50 pointer-events-none"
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
      {hasStarted && (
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

      {/* Paneles y Modales Activos */}
      {(isLyricsOpen || isKaraokeFullscreen) && (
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

      {/* MiniPlayer, Cover Flow Visualizer (Spotify) y Letras Flotantes únicas */}
      {hasStarted && (
        <Suspense fallback={null}>
          <MiniPlayer />
          <StudioCoverFlowModal />
          <FloatingLyricsStrip />
        </Suspense>
      )}

      {/* Utilidades de Estudio */}
      <Suspense fallback={null}>
        <KeyboardShortcutsModal />
        <QuickstartStudioModal />
        <UserProfileModal />
        <SystemRequirementsModal
          isOpen={isSysReqModalOpen}
          onClose={() => setSysReqModalOpen(false)}
        />
        <UniversalCommandPalette />
        <SessionStatsModal />
      </Suspense>

      <WebGLContextHandler />

      {/* Panel de Fondos 4K y Atmósferas */}
      <Suspense fallback={null}>
        <WallpaperPanel />
      </Suspense>

      <GlobalYouTubeController />
      <UniversalDropZone onFilesDropped={loadAudioFiles} />
      <AutoModeToast />

      {hasStarted && (
        <Suspense fallback={null}>
          <AudioAnnouncer />
        </Suspense>
      )}

      <VisualFeedbackRippleRoot />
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
