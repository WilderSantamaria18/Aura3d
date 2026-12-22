import React, { Suspense, lazy } from 'react';
import { motion, MotionConfig } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import '../styles/liquidLyrics.css';
import { usePlayerStore } from '../stores/playerStore';
import { useAestheticStore } from '../stores/aestheticStore';
import { WebGLContextHandler } from '../components/3D/WebGLContextHandler';
import { AmbientGlowLayer } from '../components/Effects/AmbientGlowLayer';
import { CausticsOverlay } from '../components/Effects/CausticsOverlay';
import { LivingAlbumBackdrop } from '../components/Effects/LivingAlbumBackdrop';
import { LiquifyGlassFilterHost } from '../components/Effects/LiquifyGlassFilterHost';
import { TrackActionSheet } from '../components/UI/TrackActionSheet';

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

const HeaderBar = safeLazy(() => import('../components/UI/HeaderBar'), 'HeaderBar');
const MiniPlayer = safeLazy(() => import('../components/Player/MiniPlayer'), 'MiniPlayer');
const LiquidPlaybackDock = safeLazy(() => import('../components/Player/LiquidPlaybackDock'), 'LiquidPlaybackDock');
const AtmosphereBackground = safeLazy(() => import('../components/Visualizers/AtmosphereBackground'), 'AtmosphereBackground');
const CanvasBackdropLayer = safeLazy(() => import('../components/Player/CanvasBackdropLayer'), 'CanvasBackdropLayer');
const RainbowBlobVisualizer = safeLazy(() => import('../components/Visualizers/RainbowBlobVisualizer'), 'RainbowBlobVisualizer');
const LiquidLyricsStageVisualizer = safeLazy(() => import('../components/Visualizers/LiquidLyricsStageVisualizer'), 'LiquidLyricsStageVisualizer');
const LiquidGlassVisualizer = safeLazy(() => import('../components/Visualizers/LiquidGlassVisualizer'), 'LiquidGlassVisualizer');
const VisualizerPanel = safeLazy(() => import('../components/UI/VisualizerPanel'), 'VisualizerPanel');
const SpotifyHubModal = safeLazy(() => import('../components/UI/SpotifyHubModal'), 'SpotifyHubModal');
const CollectionModal = safeLazy(() => import('../components/UI/CollectionModal'), 'CollectionModal');
const PlaylistSidebar = safeLazy(() => import('../components/UI/PlaylistSidebar'), 'PlaylistSidebar');
const LyricsOverlay = safeLazy(() => import('../components/Lyrics/LyricsOverlay'), 'LyricsOverlay');
const UserProfileModal = safeLazy(() => import('../components/UI/UserProfileModal'), 'UserProfileModal');
const SessionStatsModal = safeLazy(() => import('../components/UI/SessionStatsModal'), 'SessionStatsModal');
const RgbGlitchOverlay = safeLazy(() => import('../components/Visualizers/RgbGlitchOverlay'), 'RgbGlitchOverlay');
const RetroCrtOverlay = safeLazy(() => import('../components/UI/RetroCrtOverlay'), 'RetroCrtOverlay');
const AmbientGlow = safeLazy(() => import('../components/UI/AmbientGlow'), 'AmbientGlow');
const Ambilight360Layer = safeLazy(() => import('../components/Effects/Ambilight360Layer'), 'Ambilight360Layer');
const VideoTheaterModal = safeLazy(() => import('../components/Player/VideoTheaterModal'), 'VideoTheaterModal');
const StudioCoverFlowModal = safeLazy(() => import('../components/Player/StudioCoverFlowModal'), 'StudioCoverFlowModal');
const FloatingLyricsStrip = safeLazy(() => import('../components/Lyrics/FloatingLyricsStrip'), 'FloatingLyricsStrip');
const NextSongGlassCard = safeLazy(() => import('../components/Player/NextSongGlassCard'), 'NextSongGlassCard');
const StandbyClockOverlay = safeLazy(() => import('../components/Player/StandbyClockOverlay'), 'StandbyClockOverlay');

export interface LiquidGlassShellProps {
  hasStarted: boolean;
  shouldPauseGpuScene: boolean;
  isPowerSuspended: boolean;
  isVideoActive: boolean;
  hasActiveBackdropEffect: boolean;
  isSplitLyricsActive: boolean;
  isFullscreenOverlayOpen: boolean;
  shouldHideUI: boolean;
  isZenGhostMode: boolean;
  isDockHovered: boolean;
  setIsDockHovered: (hovered: boolean) => void;
}

/**
 * LiquidGlassShell — Entorno Liquid Glass 3D completamente aislado de Liner.
 * Desmonta los visualizadores inactivos (sin mantener canvas ocultos consumiendo VRAM)
 * y monta sus modales de catálogo/colección/búsqueda solo cuando están abiertos.
 */
export const LiquidGlassShell: React.FC<LiquidGlassShellProps> = React.memo(
  ({
    hasStarted,
    shouldPauseGpuScene,
    isPowerSuspended,
    isVideoActive,
    hasActiveBackdropEffect,
    isSplitLyricsActive,
    isFullscreenOverlayOpen,
    shouldHideUI,
    isZenGhostMode,
    isDockHovered,
    setIsDockHovered,
  }) => {
    const {
      visualizerMode,
      isLyricsOpen,
      isSidebarOpen,
      isKaraokeFullscreen,
      isVideoTheaterOpen,
      isMiniPlayerOpen,
    } = usePlayerStore(
      useShallow((s) => ({
        visualizerMode: s.visualizerMode,
        isLyricsOpen: s.isLyricsOpen,
        isSidebarOpen: s.isSidebarOpen,
        isKaraokeFullscreen: s.isKaraokeFullscreen,
        isVideoTheaterOpen: s.isVideoTheaterOpen,
        isMiniPlayerOpen: s.isMiniPlayerOpen,
      }))
    );

    const { isCoverFlowOpen, isSpotifyHubOpen, isCollectionOpen } = useAestheticStore(
      useShallow((s) => ({
        isCoverFlowOpen: s.isCoverFlowOpen,
        isSpotifyHubOpen: s.isSpotifyHubOpen,
        isCollectionOpen: s.isCollectionOpen,
      }))
    );

    return (
      <MotionConfig reducedMotion="user">
        {/* 0. Capas de vidrio líquido y atmósferas reactivas */}
        <LiquifyGlassFilterHost />
        {!shouldPauseGpuScene && <LivingAlbumBackdrop />}
        {hasStarted && !shouldPauseGpuScene && (
          <Suspense fallback={null}>
            <AtmosphereBackground />
            <CanvasBackdropLayer />
          </Suspense>
        )}

        {hasActiveBackdropEffect && <AmbientGlowLayer />}
        {hasActiveBackdropEffect && <CausticsOverlay />}

        {/* 1. Visualizador activo (solo se monta el visualizador actual: 0 canvas ocultos en VRAM) */}
        <div
          className={`aura-visualizer-stage fixed inset-y-0 left-0 h-full min-h-[55dvh] z-10 pointer-events-none transition-[opacity,width] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
            isSplitLyricsActive ? 'w-full lg:w-[58%]' : 'w-full'
          } ${hasStarted ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        >
          {hasStarted && !shouldPauseGpuScene && (
            <Suspense fallback={<div className="w-full h-full" />}>
              {visualizerMode === 'lyrics_stage' ? (
                <div className="w-full h-full pointer-events-auto">
                  <LiquidLyricsStageVisualizer isActive />
                </div>
              ) : visualizerMode === 'liquid_glass' ? (
                <div className="w-full h-full pointer-events-auto">
                  <LiquidGlassVisualizer isActive />
                </div>
              ) : (
                <div className="w-full h-full pointer-events-auto">
                  <RainbowBlobVisualizer />
                </div>
              )}
            </Suspense>
          )}
        </div>

        {/* 2. Panel de personalización del visualizador + Post-procesado óptico */}
        {hasStarted && visualizerMode !== 'blob' && (
          <Suspense fallback={null}>
            <VisualizerPanel />
          </Suspense>
        )}

        {hasStarted && !shouldPauseGpuScene && !isVideoActive && (
          <Suspense fallback={null}>
            <RgbGlitchOverlay />
            <RetroCrtOverlay />
            <AmbientGlow />
          </Suspense>
        )}

        {hasStarted && !isPowerSuspended && (
          <Suspense fallback={null}>
            <Ambilight360Layer />
          </Suspense>
        )}

        {/* 3. Barra superior Liquid Glass */}
        {hasStarted && !isFullscreenOverlayOpen && (
          <motion.div
            className="aura-header-shell fixed top-0 left-0 right-0 z-[62] pointer-events-none"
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

        {/* 4. Dock de reproducción Liquid Glass + Tarjeta Siguiente */}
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

        {/* 5. Menú contextual + Paneles y Modales condicionales (0 RAM cuando están cerrados) */}
        <TrackActionSheet />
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

        {hasStarted && (
          <>
            {isMiniPlayerOpen && (
              <Suspense fallback={null}>
                <MiniPlayer />
              </Suspense>
            )}
            {isCoverFlowOpen && (
              <Suspense fallback={null}>
                <StudioCoverFlowModal />
              </Suspense>
            )}
            {isSpotifyHubOpen && (
              <Suspense fallback={null}>
                <SpotifyHubModal />
              </Suspense>
            )}
            {isCollectionOpen && (
              <Suspense fallback={null}>
                <CollectionModal />
              </Suspense>
            )}
            <Suspense fallback={null}>
              <FloatingLyricsStrip />
              <StandbyClockOverlay
                isZenActive={shouldHideUI}
                onExit={() => usePlayerStore.getState().setIsUiIdle(false)}
              />
            </Suspense>
          </>
        )}

        <Suspense fallback={null}>
          <UserProfileModal />
          <SessionStatsModal />
        </Suspense>

        <WebGLContextHandler />
      </MotionConfig>
    );
  }
);

LiquidGlassShell.displayName = 'LiquidGlassShell';
export default LiquidGlassShell;
