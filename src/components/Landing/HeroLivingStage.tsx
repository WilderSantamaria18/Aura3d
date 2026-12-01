import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Play, Square } from 'lucide-react';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';
import { CoverFlowCarousel } from '../Player/CoverFlowCarousel';
import { useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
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
 * El primer viewport ES el instrumento vivo: las portadas 3D flotan directamente sobre
 * un fondo Kawarp líquido a pantalla completa derivado del disco seleccionado, mientras
 * los 25 nodos perimetrales de Edge Lighting reaccionan al audio Web Audio real.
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

  return (
    <section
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
        {/* Escenario central: Cover Flow 3D flotando libre sobre el fondo Kawarp */}
        <div className="flex-1 flex flex-col items-center justify-center pt-2">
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
        </div>

        {/* Base editorial: Titular monumental en Negrita + Cursiva + Acciones y Control Edge Light */}
        <div className="w-full flex flex-col lg:flex-row lg:items-end justify-between gap-6 pt-4 border-t border-white/[0.10]">
          <div className="max-w-[660px]">
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
              style={{ fontSize: 'clamp(38px, 6.2vw, 76px)' }}
              className="lp-h1 text-white"
            >
              Escucha con{' '}
              <span className="lp-accent-emphasis">los ojos abiertos.</span>
            </motion.h1>

            <p className="lp-lead text-[15px] sm:text-[16.5px] max-w-[50ch] mt-3">
              Gira cualquier disco arriba para encender el fondo Kawarp y los 25 nodos perimetrales en vivo. Visualización 3D, ecualizador de estudio y letras sincronizadas directo en tu navegador.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-3">
            {/* Acciones principales */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                id="btn-reboot"
                onClick={onEnterStudio}
                className="lp-btn lp-btn--primary lp-btn--lg"
              >
                <span>Iniciar Aura3D</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => (isPlaying ? onStopDemo() : onTogglePlayDisc(focusedDisc))}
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
              </button>

              <button
                type="button"
                onClick={onScrollToStage}
                className="hidden xl:inline-flex lp-btn lp-btn--lg"
              >
                Explorar motor
              </button>
            </div>

            {/* Selector táctil en vivo del Edge Light 25 */}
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
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setEdgeLightMode(m.id)}
                    className={`px-3 h-7 rounded-full text-[11.5px] font-medium cursor-pointer transition-colors ${
                      edgeLightMode === m.id
                        ? 'bg-white text-[#05080f] font-semibold'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HeroLivingStage;
