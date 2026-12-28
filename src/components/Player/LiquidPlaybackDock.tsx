import React, { useCallback, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Controls } from './Controls';
import { ProgressBar } from './ProgressBar';
import { ZenTrackCapsule } from './ZenTrackCapsule';
import { DockSpectrumCrest } from './DockSpectrumCrest';
import { LinerBottomBar } from './LinerBottomBar';
import { usePlayerStore } from '../../stores/playerStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { glassAppearanceService } from '../../services/glassAppearanceService';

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
  const uiStyle = useSyncExternalStore(
    (cb) => glassAppearanceService.subscribe(cb),
    () => glassAppearanceService.get().uiStyle,
    () => glassAppearanceService.get().uiStyle
  );

  const isZenActive = shouldHideUI || isZenGhostMode;

  const handleExpand = useCallback(() => {
    setIsUiIdle(false);
    setIsDockHovered(true);
  }, [setIsUiIdle, setIsDockHovered]);

  const handleCollapse = useCallback(() => {
    setIsDockHovered(false);
    setIsUiIdle(true);
  }, [setIsDockHovered, setIsUiIdle]);

  // En modo Liner Minimal SIEMPRE se muestra LinerBottomBar (nunca la cápsula ZenTrackCapsule de Liquid Glass)
  if (uiStyle === 'liner') {
    return (
      <div
        className="aura-dock-wrapper fixed bottom-[6px] left-[68px] right-[6px] z-[60] pointer-events-none"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <LinerBottomBar />
      </div>
    );
  }

  return (
    <div
      className="aura-dock-wrapper fixed bottom-3 sm:bottom-6 left-0 right-0 z-[60] px-2 pointer-events-none flex flex-col items-center"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <AnimatePresence initial={false}>
        {isZenActive ? (
          <ZenTrackCapsule key="zen-capsule" onExpand={handleExpand} />
        ) : (
          <motion.div
            key="full-dock"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            onMouseEnter={() => setIsDockHovered(true)}
            onMouseLeave={() => setIsDockHovered(false)}
            className="aura-dock aura-dock-capsule w-[min(96vw,740px)] max-w-full px-2.5 sm:px-4 pt-1.5 pb-2 flex flex-col gap-1 pointer-events-auto ios-glass-chrome liquify-refract rounded-[24px] group/capsule select-none relative overflow-visible"
            style={{
              borderTopColor: 'var(--optical-rim-top, rgba(255, 255, 255, 0.28))',
              borderRightColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.12)',
              borderBottomColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.12)',
              borderLeftColor: isLucid ? lucidTheme.borderColor : 'rgba(255, 255, 255, 0.12)',
              boxShadow: `0 22px 54px -16px rgba(0, 0, 0, 0.84), 0 0 18px ${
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
              className="aura-dock-grabber mx-auto -mt-0.5 mb-0.5 py-1 px-4 flex items-center justify-center cursor-grab active:cursor-grabbing opacity-45 hover:opacity-90 transition-opacity"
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
