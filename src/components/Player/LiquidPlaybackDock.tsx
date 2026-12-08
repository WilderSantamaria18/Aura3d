import React, { useCallback } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Controls } from './Controls';
import { ProgressBar } from './ProgressBar';
import { ZenTrackCapsule } from './ZenTrackCapsule';
import { DockSpectrumCrest } from './DockSpectrumCrest';
import { usePlayerStore } from '../../stores/playerStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { IOS_SPRING } from '../../motion/iosSprings';

interface LiquidPlaybackDockProps {
  shouldHideUI: boolean;
  isZenGhostMode: boolean;
  isDockHovered: boolean;
  setIsDockHovered: (hovered: boolean) => void;
}

/**
 * LiquidPlaybackDock — iOS Liquid Glass Dynamic Island para Reproducción
 *
 * Morphing continuo GPU-puro (sin `mode="wait"` ni `filter: blur()` animado) entre
 * el dock completo de estudio y la cápsula Zen compacta. Incluye gesto táctil/trackpad:
 * deslizar hacia abajo colapsa a Zen; deslizar hacia arriba expande el dock.
 */
export const LiquidPlaybackDock: React.FC<LiquidPlaybackDockProps> = React.memo(({
  shouldHideUI,
  isZenGhostMode,
  setIsDockHovered,
}) => {
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);
  const setIsUiIdle = usePlayerStore((s) => s.setIsUiIdle);
  const palette = useChameleonPalette();

  const isZenActive = shouldHideUI || isZenGhostMode;

  const handleExpand = useCallback(() => {
    setIsUiIdle(false);
    setIsDockHovered(true);
  }, [setIsUiIdle, setIsDockHovered]);

  const handleCollapse = useCallback(() => {
    setIsDockHovered(false);
    setIsUiIdle(true);
  }, [setIsDockHovered, setIsUiIdle]);

  const handleDockDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.y > 42 || info.velocity.y > 260) {
        handleCollapse();
      }
    },
    [handleCollapse]
  );

  return (
    <div
      className="fixed bottom-3 sm:bottom-6 left-0 right-0 z-[60] px-2 pointer-events-none flex flex-col items-center"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {isZenActive ? (
          <ZenTrackCapsule key="zen-capsule" onExpand={handleExpand} />
        ) : (
          <motion.div
            key="full-dock"
            layout
            layoutId="unified-playback-capsule"
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={IOS_SPRING.island}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.06, bottom: 0.32 }}
            onDragEnd={handleDockDragEnd}
            onMouseEnter={() => setIsDockHovered(true)}
            onMouseLeave={() => setIsDockHovered(false)}
            className="w-[min(94vw,720px)] max-w-full px-3 sm:px-4 pt-2 pb-2.5 flex flex-col gap-1.5 pointer-events-auto ios-glass-chrome liquify-refract rounded-[26px] group/capsule select-none relative overflow-visible touch-pan-x"
            style={{
              borderTopColor: 'rgba(255, 255, 255, 0.30)',
              borderRightColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.16)',
              borderBottomColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.16)',
              borderLeftColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.16)',
              boxShadow: `0 22px 58px -16px rgba(0, 0, 0, 0.80), 0 0 28px ${
                isLucid ? lucidTheme.glow : palette.glow
              }, var(--liquify-shadow)`,
            }}
          >
            {/* Brillo especular superior de cristal maquinado */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 inset-x-10 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent"
            />

            {/* Espectro de barra continua estilo Liquify Playbar Visualizer */}
            <DockSpectrumCrest />

            {/* iOS Grabber Pill — indica que se puede deslizar hacia abajo para colapsar a Zen */}
            <button
              type="button"
              onClick={handleCollapse}
              aria-label="Colapsar a cápsula Zen"
              title="Desliza hacia abajo o pulsa para colapsar a cápsula Zen"
              className="mx-auto -mt-0.5 mb-0.5 py-1 px-4 flex items-center justify-center cursor-grab active:cursor-grabbing opacity-45 hover:opacity-90 transition-opacity"
            >
              <span className="ios-grabber" />
            </button>

            {/* Main Player Transport & Progress */}
            <Controls />
            <ProgressBar />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

LiquidPlaybackDock.displayName = 'LiquidPlaybackDock';
export default LiquidPlaybackDock;
