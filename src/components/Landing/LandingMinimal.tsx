import React, { useRef, useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Lenis from 'lenis';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { demoAudioSynthesizer, type DemoPreset } from '../../services/demoAudioSynthesizer';
import { EdgeLight25Layer } from '../Effects/EdgeLight25Layer';
import { GlassNav, motionForced, reducedMotion, type NavLink } from './pro/ProParts';
import { LANDING_DISCS, readDemoSignal, type LandingDisc } from './landingData';
import { HeroLivingStage } from './HeroLivingStage';
import { UnifiedStudioStage } from './UnifiedStudioStage';
import { KineticLyricsWall } from './KineticLyricsWall';
import { StudioAnatomyBand } from './StudioAnatomyBand';
import './sections/ConicStation.css';

const NAV_LINKS: NavLink[] = [
  { id: 'escenario', label: 'Escenario' },
  { id: 'letras', label: 'Letras' },
  { id: 'estudio', label: 'Estudio' },
  { id: 'especificaciones', label: 'Specs' },
];

/**
 * LandingMinimal — Aura3D "The Living Record Sleeve" (5 Actos Curados)
 *
 * Reemplaza la antigua estructura de 11 secciones y 7 canvases simultáneos por un
 * instrumento musical vivo: Cover Flow 3D + Fondo Kawarp de portada en el primer viewport,
 * escenario interactivo unificado de 4 modos, muro cinético de letras en negrita,
 * anatomía interactiva de estudio y cierre monolito.
 */
export const LandingMinimal: React.FC = () => {
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setIsTransitioning = usePlayerStore((s) => s.setIsTransitioning);
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const { unlockAudio } = useAudioPlayerActions();

  const [isTransitioning, setIsTransitioningLocal] = useState(false);
  const [activeDemoPreset, setActiveDemoPreset] = useState<DemoPreset | null>(
    demoAudioSynthesizer.getCurrentPreset()
  );
  const [focusedDisc, setFocusedDisc] = useState<LandingDisc>(LANDING_DISCS[1]);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => demoAudioSynthesizer.subscribe(setActiveDemoPreset), []);
  useEffect(() => () => demoAudioSynthesizer.stop(), []);

  // Scroll fluido Lenis solo en desktop con ratón (en táctil iOS/Android corre scroll nativo)
  useEffect(() => {
    if (reducedMotion() || window.matchMedia('(pointer: coarse)').matches) return;
    const lenis = new Lenis({ lerp: 0.09, smoothWheel: true });
    lenisRef.current = lenis;
    let rafId = requestAnimationFrame(function raf(t) {
      lenis.raf(t);
      rafId = requestAnimationFrame(raf);
    });
    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  const handleEnter = useCallback(() => {
    if (isTransitioning) return;
    demoAudioSynthesizer.stop();
    setIsTransitioningLocal(true);
    setIsTransitioning(true);
    unlockAudio();
    window.setTimeout(() => {
      setHasStarted(true);
      setIsTransitioning(false);
    }, 620);
  }, [isTransitioning, setIsTransitioning, unlockAudio, setHasStarted]);

  // Atajo Enter solo cuando el foco está en el documento raíz
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      handleEnter();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleEnter]);

  const scrollToSection = useCallback((targetId: string) => {
    const el = document.getElementById(targetId);
    if (!el) return;
    if (lenisRef.current) lenisRef.current.scrollTo(el, { duration: 1.25 });
    else el.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const handleTogglePlayDisc = useCallback(
    (disc: LandingDisc) => {
      const sameDiscPlaying = activeDemoPreset !== null && focusedDisc.id === disc.id;
      setFocusedDisc(disc);
      if (sameDiscPlaying) {
        demoAudioSynthesizer.stop();
      } else {
        void demoAudioSynthesizer.start(disc.preset);
      }
    },
    [activeDemoPreset, focusedDisc.id]
  );

  const isPlaying = activeDemoPreset !== null;

  return (
    <div
      data-motion={motionForced() ? 'on' : undefined}
      className="lp-root landing-root selection:bg-cyan-500/30 selection:text-white w-full min-h-[100dvh] overflow-x-clip"
    >
      <a
        href="#hero"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-full focus:bg-white focus:text-[#04121a] focus:font-medium"
      >
        Saltar al contenido
      </a>

      {/* Iluminación perimetral reactiva de 25 nodos (Pause-on-Idle real en silencio) */}
      <EdgeLight25Layer
        mode={edgeLightMode}
        active={isPlaying}
        primaryColor={focusedDisc.accent}
        secondaryColor={focusedDisc.secondary}
        accentColor="#ffffff"
        getSignal={readDemoSignal}
        zIndexClass="z-[45]"
      />

      {/* Navegación Dynamic Island */}
      <GlassNav links={NAV_LINKS} onNavigate={scrollToSection} onEnter={handleEnter} />

      <main className="lp-content">
        {/* Acto 1: Living Record Sleeve Hero (Cover Flow 3D + Kawarp a pantalla completa) */}
        <HeroLivingStage
          focusedDisc={focusedDisc}
          activeDemoPreset={activeDemoPreset}
          onFocusDisc={setFocusedDisc}
          onTogglePlayDisc={handleTogglePlayDisc}
          onStopDemo={() => demoAudioSynthesizer.stop()}
          onEnterStudio={handleEnter}
          onScrollToStage={() => scrollToSection('escenario')}
        />

        {/* Acto 2: Escenario Unificado Interactivo (4 instrumentos, 1 solo canvas activo) */}
        <UnifiedStudioStage focusedDisc={focusedDisc} isPlaying={isPlaying} />

        {/* Acto 3: Muro Cinético Full-Bleed de Letras en Negrita */}
        <KineticLyricsWall focusedDisc={focusedDisc} isPlaying={isPlaying} />

        {/* Acto 4 + Acto 5: Anatomía Interactiva del Estudio + Cierre Monolito */}
        <StudioAnatomyBand focusedDisc={focusedDisc} isPlaying={isPlaying} onEnterStudio={handleEnter} />
      </main>

      {/* Fundido suave al entrar al estudio 3D */}
      <AnimatePresence>
        {isTransitioning && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.58, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[999] bg-[#05060a] pointer-events-none"
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default LandingMinimal;
