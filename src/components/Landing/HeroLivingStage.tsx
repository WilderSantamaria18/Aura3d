import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, Play, Square } from 'lucide-react';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';
import { CoverFlowCarousel } from '../Player/CoverFlowCarousel';
import { useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import { IOS_SPRING } from '../../motion/iosSprings';
import { LANDING_DISCS, readDemoSignal, type LandingDisc } from './landingData';
import type { DemoPreset } from '../../services/demoAudioSynthesizer';

interface HeroLivingStageProps {
  focusedDisc: LandingDisc;
  activeDemoPreset: DemoPreset | null;
  onFocusDisc: (disc: LandingDisc) => void;
  onTogglePlayDisc: (disc: LandingDisc) => void;
  onStopDemo: () => void;
  onEnterStudio: () => void;
  onScrollToStage: () => void;
}

/**
 * Acto 1 — The Living Record Sleeve Hero (100dvh)
 *
 * Coreografía no genérica:
 *  - Cover Flow 3D vivo sobre Kawarp líquido a pantalla completa con recesión espacial
 *    acoplada al scroll (GPU transform + opacity).
 *  - Revelado tipográfico editorial con máscara de cortina y física de resorte iOS.
 *  - Selector Edge Light con píldora blanca deslizante (`layoutId`).
 */
export const HeroLivingStage: React.FC<HeroLivingStageProps> = ({
  focusedDisc,
  activeDemoPreset,
  onFocusDisc,
  onTogglePlayDisc,
  onStopDemo,
  onEnterStudio,
  onScrollToStage,
}) => {
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const setEdgeLightMode = useAestheticStore((s) => s.setEdgeLightMode);
  const isPlaying = activeDemoPreset !== null;

  const sectionRef = useRef<HTMLElement | null>(null);
  const reduceMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end start'],
  });

  // Recesión cinematográfica al hacer scroll (solo GPU transform/opacity)
  const stageY = useTransform(scrollYProgress, [0, 1], [0, -56]);
  const stageScale = useTransform(scrollYProgress, [0, 1], [1, 0.91]);
  const stageOpacity = useTransform(scrollYProgress, [0, 0.85], [1, 0.22]);
  const footerY = useTransform(scrollYProgress, [0, 1], [0, -24]);
  const cueOpacity = useTransform(scrollYProgress, [0, 0.14], [0.75, 0]);

  return (
    <section
      ref={sectionRef}
      id="hero"
      className="relative w-full min-h-[100svh] overflow-hidden flex flex-col justify-between pt-24 pb-8 sm:pt-28 sm:pb-10"
    >
      {/* Fondo Kawarp líquido a pantalla completa derivado del disco centrado */}
      <CoverFlowKawarpBackdrop
        coverKey={focusedDisc.id}
        primaryColor={focusedDisc.accent}
        secondaryColor={focusedDisc.secondary}
        isPlaying={isPlaying}
        getSignal={readDemoSignal}
      />

      <div className="relative z-10 w-full max-w-[1360px] mx-auto px-6 md:px-12 flex-1 flex flex-col justify-between gap-8">
        {/* Escenario central: Cover Flow 3D con profundidad ligada al scroll */}
        <motion.div
          style={
            reduceMotion
              ? undefined
              : { y: stageY, scale: stageScale, opacity: stageOpacity, willChange: 'transform, opacity' }
          }
          className="flex-1 flex flex-col items-center justify-center pt-2"
        >
          <CoverFlowCarousel
            variant="embedded"
            transparentBg
            items={LANDING_DISCS}
            activeId={isPlaying ? focusedDisc.id : null}
            isPlaying={isPlaying}
            getSignal={readDemoSignal}
            onSelectCenter={(item) => {
              const found = LANDING_DISCS.find((d) => d.id === item.id);
              if (found) onFocusDisc(found);
            }}
            onPlayItem={(item) => {
              const found = LANDING_DISCS.find((d) => d.id === item.id);
              if (found) onTogglePlayDisc(found);
            }}
          />
        </motion.div>

        {/* Base editorial: Revelado con máscara de cortina + Acciones táctiles + Edge Light */}
        <motion.div
          style={reduceMotion ? undefined : { y: footerY }}
          className="w-full flex flex-col lg:flex-row lg:items-end justify-between gap-6 pt-5 border-t border-white/[0.10]"
        >
          <div className="max-w-[660px]">
            <h1
              style={{ fontSize: 'clamp(38px, 6.2vw, 76px)' }}
              className="lp-h1 text-white"
            >
              <span className="block overflow-hidden">
                <motion.span
                  className="block"
                  initial={reduceMotion ? false : { y: '105%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 1 }}
                  transition={IOS_SPRING.sheet}
                >
                  Escucha con
                </motion.span>
              </span>
              <span className="block overflow-hidden">
                <motion.span
                  className="block lp-accent-emphasis"
                  initial={reduceMotion ? false : { y: '105%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 1 }}
                  transition={{ ...IOS_SPRING.sheet, delay: 0.08 }}
                >
                  los ojos abiertos.
                </motion.span>
              </span>
            </h1>

            <motion.p
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="lp-lead text-[15px] sm:text-[16.5px] max-w-[50ch] mt-3"
            >
              Gira cualquier disco arriba para encender el fondo Kawarp y los 25 nodos perimetrales en vivo. Visualización 3D, Cover Flow con Spotify y letras sincronizadas directo en tu navegador.
            </motion.p>
          </div>

          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-col sm:items-end gap-3"
          >
            {/* Acciones principales con física táctil iOS */}
            <div className="flex flex-wrap items-center gap-2.5">
              <motion.button
                type="button"
                id="btn-reboot"
                onClick={onEnterStudio}
                whileHover={reduceMotion ? undefined : { scale: 1.025 }}
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                transition={IOS_SPRING.snappy}
                className="lp-btn lp-btn--primary lp-btn--lg"
              >
                <span>Iniciar Aura3D</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </motion.button>

              <motion.button
                type="button"
                onClick={() => (isPlaying ? onStopDemo() : onTogglePlayDisc(focusedDisc))}
                whileHover={reduceMotion ? undefined : { scale: 1.025 }}
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                transition={IOS_SPRING.snappy}
                className="lp-btn lp-btn--lg"
              >
                {isPlaying ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Detener demo</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Escuchar demo</span>
                  </>
                )}
              </motion.button>

              <button
                type="button"
                onClick={onScrollToStage}
                className="hidden xl:inline-flex lp-btn lp-btn--lg"
              >
                Explorar motor
              </button>
            </div>

            {/* Selector táctil en vivo del Edge Light 25 con píldora blanca deslizante */}
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/55 hidden sm:inline">
                Edge Light
              </span>
              <div
                className="inline-flex items-center gap-0.5 p-1 rounded-full ios-glass-chrome"
                role="group"
                aria-label="Modo de iluminación de bordes"
              >
                {(
                  [
                    { id: 'perimeter25', label: '25 Nodos' },
                    { id: 'orbit', label: 'Órbita' },
                    { id: 'pulse', label: 'Pulso' },
                    { id: 'off', label: 'Off' },
                  ] as { id: EdgeLightMode; label: string }[]
                ).map((m) => {
                  const active = edgeLightMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEdgeLightMode(m.id)}
                      className={`relative px-3 h-7 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                        active ? 'text-[#05080f]' : 'text-white/65 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="hero-edge-mode-pill"
                          transition={IOS_SPRING.snappy}
                          className="absolute inset-0 rounded-full bg-white shadow-[0_4px_12px_rgba(0,0,0,0.4)]"
                        />
                      )}
                      <span className="relative z-10">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      </div>

      {/* Indicador minimalista de scroll que se desvanece al comenzar a bajar */}
      {!reduceMotion && (
        <motion.div
          aria-hidden="true"
          style={{ opacity: cueOpacity }}
          className="pointer-events-none hidden lg:flex flex-col items-center gap-1.5 absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20"
        >
          <span className="w-px h-6 bg-gradient-to-b from-transparent via-white/65 to-transparent" />
        </motion.div>
      )}
    </section>
  );
};

export default HeroLivingStage;
