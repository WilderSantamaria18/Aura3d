import React, { useCallback } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Controls } from './Controls';
import { ProgressBar } from './ProgressBar';
import { ZenTrackCapsule } from './ZenTrackCapsule';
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
export const LiquidPlaybackDock: React.FC<LiquidPlaybackDockProps> = ({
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
    <div className="fixed bottom-3 sm:bottom-6 left-0 right-0 z-50 px-2 pointer-events-none flex flex-col items-center">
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
            className="w-[clamp(304px,82vw,660px)] px-3.5 pt-2 pb-2.5 flex flex-col gap-1.5 pointer-events-auto ios-glass-chrome rounded-[26px] group/capsule select-none relative overflow-hidden touch-pan-x"
            style={{
              background: `linear-gradient(155deg, rgba(255, 255, 255, 0.10) 0%, rgba(12, 16, 28, 0.80) 100%), ${palette.meshGradient}`,
              borderColor: isLucid ? lucidTheme.borderColor : palette.border,
              boxShadow: `0 20px 56px -14px rgba(0, 0, 0, 0.78), 0 0 24px ${
                isLucid ? lucidTheme.glow : palette.glow
              }, inset 0 1px 1px rgba(255, 255, 255, 0.28), inset 0 -1px 1px rgba(0, 0, 0, 0.35)`,
            }}
          >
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
};

export default LiquidPlaybackDock;
