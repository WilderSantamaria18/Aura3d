import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion, useScroll } from 'framer-motion';
import { Download, Play } from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { getAppVersion } from '../../services/desktopBridge';
import { IOS_EASE } from '../../motion/iosSprings';
import {
  GITHUB_ISSUES_URL,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL,
  PHYSICAL_DISCS,
  type PhysicalDiscId,
} from './landingContent';
import { PhysicalDiscStage } from './PhysicalDiscStage';
import { LandingTimelineRail } from './LandingTimelineRail';
import { LandingHeroLyric } from './LandingHeroLyric';
import {
  LandingDesktopChapter,
  LandingDocsChapter,
  LandingServicesChapter,
  LandingStageChapter,
} from './LandingInteractiveChapters';

const GithubGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  </svg>
);

/**
 * LandingMinimal — Página de presentación de Auralis Studio.
 *
 * Arquitectura orientada a 60 FPS en equipo medio:
 *  - Una ÚNICA instancia de `useScroll()` alimenta el riel temporal (0:00 → 3:40)
 *    y el titular sincronizado palabra por palabra, sin `setState` en scroll.
 *  - El contenedor raíz NO aplica `filter` ni `transform` en reposo para preservar
 *    `position: fixed` real en el riel lateral y la luz ambiental.
 *  - Máximo 2 superficies simultáneas con `backdrop-filter` y 0 pares anidados.
 *  - El disco físico gira con CSS GPU puro pausado fuera del viewport.
 */
export const LandingMinimal: React.FC = () => {
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setIsTransitioning = usePlayerStore((s) => s.setIsTransitioning);
  const { unlockAudio } = useAudioPlayerActions();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [isLeaving, setIsLeaving] = useState(false);
  const [discId, setDiscId] = useState<PhysicalDiscId>('vinyl');
  const [userLockedDisc, setUserLockedDisc] = useState(false);

  const appVersion = getAppVersion();
  const activeDisc = PHYSICAL_DISCS.find((d) => d.id === discId) || PHYSICAL_DISCS[0];

  // ÚNICA fuente de scroll de toda la página (elimina los 1.218 ms de reflow de 4 useScroll)
  const { scrollYProgress } = useScroll();

  const handleManualDiscSelect = useCallback((id: PhysicalDiscId) => {
    setUserLockedDisc(true);
    setDiscId(id);
  }, []);

  const handleChapterDiscChange = useCallback(
    (id: PhysicalDiscId) => {
      if (!userLockedDisc) {
        setDiscId(id);
      }
    },
    [userLockedDisc]
  );

  const handleEnter = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    setIsTransitioning(true);
    unlockAudio();
    window.setTimeout(() => {
      setHasStarted(true);
      setIsTransitioning(false);
    }, 300);
  }, [isLeaving, setIsTransitioning, unlockAudio, setHasStarted]);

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

  const scrollToChapter = useCallback(
    (id: string) => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    },
    [prefersReducedMotion]
  );

  return (
    <div
      className={`relative w-full min-h-[100dvh] bg-[#05070D] text-[#F2F4F8] overflow-x-clip selection:bg-[#5BA8FF]/30 selection:text-white transition-opacity duration-300 ${
        isLeaving ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Luz ambiental sutil proyectada desde el disco activo (0 filter: blur(), solo radial-gradient GPU) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background: `radial-gradient(ellipse 68% 46% at 72% 10%, ${activeDisc.lightPrimary}20 0%, ${activeDisc.lightSecondary}12 44%, transparent 78%)`,
        }}
      />

      {/* Riel de tiempo lateral (0:00 → 3:40): position: fixed real sobre el viewport */}
      <LandingTimelineRail
        scrollYProgress={scrollYProgress}
        onNavigate={scrollToChapter}
        onChapterDiscChange={handleChapterDiscChange}
      />

      {/* Barra superior Liquid Glass (1 sola capa fija en el borde superior) */}
      <header className="sticky top-0 z-40 px-4 sm:px-6 pt-3.5 pb-2">
        <div className="max-w-5xl mx-auto h-13 px-3 sm:px-4 rounded-full ios-glass-chrome flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => scrollToChapter('hero')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
          >
            <img
              src="/icon-192.png"
              alt="Auralis Studio"
              width={32}
              height={32}
              className="w-8 h-8 rounded-[10px] border border-white/15 object-cover shrink-0"
            />
            <span className="font-aesthetic text-[15px] font-bold tracking-[-0.02em] text-[#F2F4F8] truncate">
              Auralis Studio
            </span>
          </button>

          <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-1">
            {[
              { id: 'escenario', label: 'Escenario' },
              { id: 'plataformas', label: 'Servicios' },
              { id: 'escritorio', label: 'Escritorio' },
              { id: 'docs', label: 'Guía' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToChapter(item.id)}
                className="min-h-[34px] px-3.5 rounded-full text-[13px] font-medium text-white/75 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                {item.label}
              </button>
            ))}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] px-3.5 rounded-full text-[13px] font-medium text-white/75 hover:text-white hover:bg-white/[0.07] transition-colors inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
            >
              <GithubGlyph className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </nav>

          <button
            type="button"
            onClick={handleEnter}
            className="min-h-[36px] px-4 rounded-full ios-pill-active text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>Abrir en el navegador</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pb-20">
        {/* Capítulo 1 (0:00): Hero asimétrico — única secuencia orquestada al cargar */}
        <section
          id="hero"
          className="scroll-mt-24 min-h-[78dvh] py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center"
        >
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: IOS_EASE.out }}
            className="lg:col-span-7 flex flex-col items-start text-left"
          >
            <LandingHeroLyric
              scrollYProgress={scrollYProgress}
              reducedMotion={prefersReducedMotion}
            />

            <p className="mt-6 font-editorial-serif italic text-[20px] sm:text-[23px] leading-[1.64] text-[#F2F4F8]/76 max-w-[46ch]">
              Reproductor de escritorio para Windows y web que reúne YouTube Music, Spotify y tus
              archivos locales con letras sincronizadas palabra por palabra.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleEnter}
                className="min-h-[46px] px-6 rounded-full ios-pill-active text-[14px] font-bold inline-flex items-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Abrir en el navegador</span>
              </button>

              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[46px] px-5 rounded-full ios-glass-tile border border-white/[0.14] text-[13.5px] font-semibold text-[#F2F4F8] hover:text-white inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                <Download className="w-4 h-4" />
                <span>Descargar para Windows</span>
              </a>
            </div>
          </motion.div>

          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.08, ease: IOS_EASE.out }}
            className="lg:col-span-5 flex flex-col items-center"
          >
            {/* En el Hero el disco respira limpio sin duplicar los 4 botones (viven una sola vez en Escenario) */}
            <PhysicalDiscStage
              discId={discId}
              size="hero"
              showSelector={false}
            />
          </motion.div>
        </section>

        {/* Capítulo 2 (0:45): Escenario sticky con los 4 discos, letras y vídeo 1:1 + editor .LRC */}
        <LandingStageChapter
          discId={discId}
          onSelectDisc={handleManualDiscSelect}
          reducedMotion={prefersReducedMotion}
        />

        {/* Capítulo 3 (1:50): YouTube y Spotify por separado */}
        <LandingServicesChapter />

        {/* Capítulo 4 (2:35): Escritorio Windows y los 4 presets de mini-barra */}
        <LandingDesktopChapter reducedMotion={prefersReducedMotion} />

        {/* Capítulo 5 (3:05): Guía, Atajos filtrables y Cómo funciona */}
        <LandingDocsChapter reducedMotion={prefersReducedMotion} />

        {/* Capítulo 6 (3:40): Cierre sobrio y descarga */}
        <section id="descarga" className="scroll-mt-24 pt-12 pb-6">
          <div className="ios-glass-chrome rounded-[28px] p-7 sm:p-11 border border-white/[0.14] flex flex-col lg:flex-row items-start lg:items-center justify-between gap-7">
            <div className="space-y-2.5 max-w-[46ch] min-w-0">
              <h2 className="font-aesthetic text-[clamp(1.7rem,3vw,2.35rem)] font-bold tracking-[-0.025em] leading-[1.12] text-[#F2F4F8]">
                Escucha tu música sin pestañas de sobra
              </h2>
              <p className="font-editorial-serif italic text-[18px] leading-[1.64] text-[#F2F4F8]/74">
                Prueba Auralis ahora mismo en tu navegador o instala la versión {appVersion} para
                Windows con actualizaciones automáticas.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 lg:justify-end">
              <button
                type="button"
                onClick={handleEnter}
                className="min-h-[44px] px-6 rounded-full ios-pill-active text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Abrir en el navegador</span>
              </button>

              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 rounded-full ios-glass-tile border border-white/[0.14] text-[13.5px] font-semibold text-[#F2F4F8] inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                <Download className="w-4 h-4" />
                <span>Descargar para Windows</span>
              </a>

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 rounded-full ios-glass-tile border border-white/[0.10] text-[13px] font-medium text-white/80 hover:text-white inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
              >
                <GithubGlyph className="w-4 h-4" />
                <span>Ver código en GitHub</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Footer sobrio conservando todos los enlaces legales y del repositorio */}
      <footer className="relative z-10 border-t border-white/[0.08] py-8 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-[12.5px] text-white/60">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon-192.png"
              alt="Auralis Studio"
              width={20}
              height={20}
              className="w-5 h-5 rounded-md object-cover border border-white/15"
            />
            <span className="font-aesthetic font-semibold text-[#F2F4F8]/85">Auralis Studio</span>
            <span className="font-mono tabular-nums text-white/65">v{appVersion}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              GitHub
            </a>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Releases
            </a>
            <a
              href={GITHUB_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Reportar bug
            </a>
            <a href="/privacy.html" className="hover:text-white transition-colors">
              Privacidad
            </a>
            <a href="/terms.html" className="hover:text-white transition-colors">
              Condiciones
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingMinimal;
