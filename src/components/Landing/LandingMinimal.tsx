import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Disc3,
  Download,
  ExternalLink,
  Keyboard,
  Layers,
  LayoutTemplate,
  ListMusic,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { getAppVersion } from '../../services/desktopBridge';
import { IOSSegmentedControl } from '../UI/IOSSegmentedControl';
import { IOS_EASE, IOS_SPRING } from '../../motion/iosSprings';

type StageTabId = 'void' | 'lyrics' | 'platforms';
type DocsTabId = 'quickstart' | 'shortcuts' | 'architecture';
type PreviewServiceId = 'youtube' | 'spotify';

const GITHUB_REPO_URL = 'https://github.com/WilderSantamaria18/Aura3d';
const GITHUB_RELEASES_URL = 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
const GITHUB_ISSUES_URL = 'https://github.com/WilderSantamaria18/Aura3d/issues';

const VOID_PREVIEW_MODES = [
  { id: 'mandala', label: 'Mandala', primary: '#60a5fa', secondary: '#a78bfa', rings: 4, spinSec: 28 },
  { id: 'wave', label: 'Marea Apple', primary: '#38bdf8', secondary: '#2dd4bf', rings: 3, spinSec: 20 },
  { id: 'spectrum', label: 'Halo Espectral', primary: '#f472b6', secondary: '#fb923c', rings: 5, spinSec: 24 },
  { id: 'geometry', label: 'Órbita Espacial', primary: '#818cf8', secondary: '#38bdf8', rings: 3, spinSec: 34 },
  { id: 'particles', label: 'Bruma Estelar', primary: '#c084fc', secondary: '#60a5fa', rings: 4, spinSec: 30 },
  { id: 'radar', label: 'Ondas de Cristal', primary: '#34d399', secondary: '#38bdf8', rings: 4, spinSec: 22 },
] as const;

const PREVIEW_LYRICS = [
  'La luz atraviesa el cristal líquido',
  'Cada acorde respira con el color de la portada',
  'Sin anuncios, sin ruido, solo música pura',
  'Sincronizado palabra por palabra a 60 FPS',
] as const;

const DOC_SHORTCUTS = [
  { keys: 'Espacio / K', action: 'Reproducir o pausar pista actual' },
  { keys: 'N / P', action: 'Siguiente o anterior canción en la cola' },
  { keys: '← / →', action: 'Retroceder o avanzar 5 segundos' },
  { keys: 'J / .', action: 'Retroceder o avanzar 10 segundos' },
  { keys: '0 – 9', action: 'Saltar al 0% – 90% de la canción' },
  { keys: '↑ / ↓ · M', action: 'Subir/bajar volumen (±5%) y silenciar' },
  { keys: 'V / W', action: 'Cambiar visualizador y estilo del Void' },
  { keys: 'L / C', action: 'Ir a Letras sincronizadas o Cover Flow 3D' },
  { keys: 'Q / /', action: 'Abrir Cola/Listas locales o Buscador rápido' },
  { keys: 'S / O / A / G', action: 'Aleatorio, Repetir, Favorito y Radio Mix' },
  { keys: 'E / F / ?', action: 'Ecualizador 10 bandas, Pantalla completa y Ayuda' },
] as const;

const GithubGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
  </svg>
);

const YoutubeGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const SpotifyGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.72 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
  </svg>
);

/**
 * LandingMinimal — Página informativa oficial, showcase interactivo Liquid Glass y documentación de Auralis Studio.
 *
 * Diseñada con movimiento autoral GPU-acelerado (sin WebGL pesado ni loops canvas), respetando
 * `docs/DESING_RULES.md`, `prefers-reduced-motion` y ofreciendo vistas previas reales de Void, Letras y Plataformas.
 */
export const LandingMinimal: React.FC = () => {
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setIsTransitioning = usePlayerStore((s) => s.setIsTransitioning);
  const { unlockAudio } = useAudioPlayerActions();
  const prefersReducedMotion = useReducedMotion();

  const [isLeaving, setIsLeaving] = useState(false);
  const [stageTab, setStageTab] = useState<StageTabId>('void');
  const [voidIdx, setVoidIdx] = useState(0);
  const [lyricLine, setLyricLine] = useState(1);
  const [previewService, setPreviewService] = useState<PreviewServiceId>('youtube');
  const [docsTab, setDocsTab] = useState<DocsTabId>('quickstart');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const appVersion = getAppVersion();
  const activeVoid = VOID_PREVIEW_MODES[voidIdx];

  const stageRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: stageRef,
    offset: ['start end', 'end start'],
  });
  const stageY = useTransform(scrollYProgress, [0, 0.5, 1], prefersReducedMotion ? [0, 0, 0] : [18, 0, -14]);
  const stageScale = useTransform(scrollYProgress, [0, 0.45, 1], prefersReducedMotion ? [1, 1, 1] : [0.985, 1, 0.99]);

  // Avance suave de versos cuando la pestaña de Letras Líquidas está activa
  useEffect(() => {
    if (stageTab !== 'lyrics' || prefersReducedMotion) return;
    const id = window.setInterval(() => {
      setLyricLine((prev) => (prev + 1) % PREVIEW_LYRICS.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, [stageTab, prefersReducedMotion]);

  const handleEnter = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    setIsTransitioning(true);
    unlockAudio();
    window.setTimeout(() => {
      setHasStarted(true);
      setIsTransitioning(false);
    }, 380);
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

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  const handleCopyClone = () => {
    const cmd = `git clone ${GITHUB_REPO_URL}.git && cd Aura3d && npm install && npm run dev`;
    navigator.clipboard?.writeText(cmd).then(() => {
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    }).catch(() => {});
  };

  const ambientPrimary =
    stageTab === 'platforms'
      ? previewService === 'spotify'
        ? '#1DB954'
        : '#FF3B30'
      : activeVoid.primary;
  const ambientSecondary =
    stageTab === 'platforms'
      ? previewService === 'spotify'
        ? '#34d399'
        : '#fb7185'
      : activeVoid.secondary;

  return (
    <motion.div
      animate={
        isLeaving
          ? { opacity: 0, scale: prefersReducedMotion ? 1 : 1.03, filter: prefersReducedMotion ? 'none' : 'blur(12px)' }
          : { opacity: 1, scale: 1, filter: 'blur(0px)' }
      }
      transition={{ duration: 0.36, ease: IOS_EASE.out }}
      className="relative w-full min-h-[100dvh] bg-[#04060d] text-white overflow-x-clip selection:bg-white/20 selection:text-white"
    >
      {/* Luz ambiental reactiva a la vista previa activa (GPU-only, 0 canvas) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-[background] duration-700 ease-out"
        style={{
          background: `radial-gradient(ellipse 68% 46% at 50% -4%, ${ambientPrimary}28 0%, ${ambientSecondary}12 42%, transparent 76%)`,
        }}
      />

      {/* ── 1. Barra de Navegación Flotante Liquid Glass ── */}
      <header className="sticky top-0 z-40 px-4 sm:px-6 pt-3.5 pb-2">
        <div className="max-w-5xl mx-auto h-13 px-2.5 sm:px-3.5 rounded-full ios-glass-chrome flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => scrollTo('hero')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
          >
            <img
              src="/icon-192.png"
              alt="Auralis Studio"
              className="w-8 h-8 rounded-[10px] border border-white/15 object-cover shrink-0"
            />
            <span className="font-aesthetic text-[15px] font-bold tracking-[-0.02em] text-white truncate">
              Auralis
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.10] font-mono tabular-nums text-[10px] text-white/65">
              v{appVersion}
            </span>
          </button>

          <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-1">
            {[
              { id: 'escenario', label: 'Experiencia' },
              { id: 'arquitectura', label: 'Capacidades' },
              { id: 'docs', label: 'Documentación' },
              { id: 'descarga', label: 'Descarga' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollTo(item.id)}
                className="h-8 px-3.5 rounded-full text-[12px] font-semibold text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3.5 rounded-full text-[12px] font-semibold text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors inline-flex items-center gap-1.5"
            >
              <GithubGlyph className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </nav>

          <button
            type="button"
            onClick={handleEnter}
            className="h-9 px-4 rounded-full ios-pill-active ios-press text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>Abrir Auralis</span>
          </button>
        </div>
      </header>

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pb-20">
        {/* ── 2. Hero Editorial ── */}
        <section
          id="hero"
          className="pt-12 sm:pt-18 pb-10 sm:pb-14 flex flex-col items-center text-center"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={IOS_SPRING.island}
            className="relative mb-6"
          >
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-[36px] opacity-45 blur-2xl pointer-events-none transition-[background] duration-700"
              style={{
                background: `radial-gradient(circle, ${ambientPrimary}66 0%, transparent 72%)`,
              }}
            />
            <img
              src="/icon-512.png"
              alt="Logotipo oficial de Auralis Studio"
              className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-[24px] border border-white/20 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] object-cover"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: IOS_EASE.out }}
            className="max-w-3xl space-y-4"
          >
            <h1 className="font-aesthetic text-4xl sm:text-6xl font-bold tracking-[-0.032em] leading-[1.03] text-white text-balance">
              Tu música, esculpida en cristal líquido.
            </h1>

            <p className="font-editorial-serif italic text-lg sm:text-[22px] text-white/70 leading-relaxed max-w-2xl mx-auto">
              Reproductor de escritorio y estudio visual para YouTube y Spotify con Void estilo Apple Music,
              letras sincronizadas palabra por palabra, cero anuncios y actualizaciones OTA.
            </p>
          </motion.div>

          {/* CTAs Principales */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08, ease: IOS_EASE.out }}
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              onClick={handleEnter}
              className="h-12 px-7 rounded-full ios-pill-active ios-press text-[13.5px] font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Entrar a Auralis Studio</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-12 px-6 rounded-full ios-glass-tile ios-press border border-white/[0.14] text-[13px] font-semibold text-white/90 hover:text-white inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Descargar v{appVersion} (.exe)</span>
            </a>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-12 px-5 rounded-full ios-glass-tile ios-press border border-white/[0.10] text-[13px] font-semibold text-white/80 hover:text-white inline-flex items-center gap-2"
            >
              <GithubGlyph className="w-4 h-4" />
              <span>Repositorio Git</span>
            </a>
          </motion.div>
        </section>

        {/* ── 3. Momento Focal Autoral: Vista Previa Interactiva de Auralis Studio ── */}
        <section id="escenario" ref={stageRef} className="pb-16 sm:pb-24">
          <motion.div
            style={{ y: stageY, scale: stageScale }}
            className="ios-glass-chrome rounded-[28px] border border-white/[0.12] overflow-hidden shadow-[0_32px_90px_-24px_rgba(0,0,0,0.88)]"
          >
            {/* Barra superior del escritorio simulado */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-white/25" />
                <span className="w-2.5 h-2.5 rounded-full bg-white/18" />
                <span className="w-2.5 h-2.5 rounded-full bg-white/12" />
                <span className="ml-2 font-mono tabular-nums text-[11px] text-white/55">
                  Auralis Studio · v{appVersion}
                </span>
              </div>

              <div className="w-full sm:w-[340px]">
                <IOSSegmentedControl<StageTabId>
                  ariaLabel="Explorar modos del estudio"
                  value={stageTab}
                  onChange={setStageTab}
                  layoutId="landing-stage-tabs"
                  options={[
                    { id: 'void', label: 'Void Apple', icon: Sparkles },
                    { id: 'lyrics', label: 'Letras', icon: Layers },
                    { id: 'platforms', label: 'YT / Spotify', icon: Disc3 },
                  ]}
                />
              </div>
            </div>

            {/* Lienzo interactivo del escenario */}
            <div className="relative min-h-[360px] sm:min-h-[410px] px-5 sm:px-10 py-8 sm:py-10 flex flex-col items-center justify-center overflow-hidden">
              {/* Malla ambiental reactiva al modo activo */}
              <motion.div
                aria-hidden="true"
                animate={
                  prefersReducedMotion
                    ? undefined
                    : { rotate: [0, 360] }
                }
                transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
                className="pointer-events-none absolute -inset-24 opacity-55 transition-[background] duration-700"
                style={{
                  background: `radial-gradient(circle at 35% 40%, ${ambientPrimary}44 0%, transparent 48%), radial-gradient(circle at 65% 60%, ${ambientSecondary}3a 0%, transparent 50%)`,
                  filter: 'blur(54px)',
                }}
              />

              <AnimatePresence mode="wait">
                {stageTab === 'void' && (
                  <motion.div
                    key="stage-void"
                    initial={{ opacity: 0, scale: 0.96, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    exit={{ opacity: 0, scale: 0.97, filter: 'blur(6px)' }}
                    transition={{ duration: 0.3, ease: IOS_EASE.out }}
                    className="relative z-10 w-full flex flex-col items-center gap-6"
                  >
                    {/* Núcleo óptico Void con anillos Mandala/Apple animados */}
                    <div className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center">
                      {Array.from({ length: activeVoid.rings }).map((_, idx) => {
                        const size = 148 + idx * 24;
                        const dir = idx % 2 === 0 ? 360 : -360;
                        return (
                          <motion.div
                            key={`${activeVoid.id}-${idx}`}
                            animate={
                              prefersReducedMotion
                                ? undefined
                                : { rotate: dir, scale: [1, 1.03, 1] }
                            }
                            transition={{
                              rotate: { duration: activeVoid.spinSec + idx * 6, repeat: Infinity, ease: 'linear' },
                              scale: { duration: 4.5 + idx * 0.7, repeat: Infinity, ease: 'easeInOut' },
                            }}
                            className="absolute rounded-full pointer-events-none"
                            style={{
                              width: `${size}px`,
                              height: `${size}px`,
                              border: `1px solid ${idx % 2 === 0 ? activeVoid.primary : activeVoid.secondary}${idx === 0 ? '88' : '44'}`,
                              borderRadius:
                                activeVoid.id === 'wave'
                                  ? '46% 54% 52% 48% / 48% 45% 55% 52%'
                                  : activeVoid.id === 'geometry'
                                    ? `${24 + idx * 6}%`
                                    : '9999px',
                              boxShadow: idx === 0 ? `0 0 28px ${activeVoid.primary}38` : undefined,
                            }}
                          />
                        );
                      })}

                      {/* Disco central de zafiro */}
                      <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full p-1.5 bg-[#06080f] border border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.85)]">
                        <img
                          src="/icon-512.png"
                          alt="Núcleo Void de Auralis"
                          className="w-full h-full rounded-full object-cover"
                        />
                      </div>
                    </div>

                    {/* Selector interactivo de las 6 geometrías Apple Music del Void */}
                    <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-lg">
                      {VOID_PREVIEW_MODES.map((m, i) => {
                        const active = i === voidIdx;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setVoidIdx(i)}
                            className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold transition-all cursor-pointer ios-press ${
                              active
                                ? 'ios-pill-active'
                                : 'ios-glass-tile text-white/72 hover:text-white border border-white/[0.08]'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}

                {stageTab === 'lyrics' && (
                  <motion.div
                    key="stage-lyrics"
                    initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    exit={{ opacity: 0, y: -8, filter: 'blur(6px)' }}
                    transition={{ duration: 0.3, ease: IOS_EASE.out }}
                    className="relative z-10 w-full max-w-xl flex flex-col gap-3.5 text-left"
                  >
                    {PREVIEW_LYRICS.map((line, i) => {
                      const isActive = i === lyricLine;
                      return (
                        <button
                          key={line}
                          type="button"
                          onClick={() => setLyricLine(i)}
                          className="text-left cursor-pointer focus:outline-none"
                        >
                          <motion.p
                            animate={{
                              opacity: isActive ? 1 : 0.32,
                              scale: isActive ? 1.02 : 0.98,
                              x: isActive ? 6 : 0,
                              filter: isActive ? 'blur(0px)' : 'blur(1.2px)',
                            }}
                            transition={{ duration: 0.35, ease: IOS_EASE.out }}
                            className={`font-aesthetic text-xl sm:text-3xl font-bold tracking-[-0.025em] leading-snug origin-left ${
                              isActive ? 'text-white' : 'text-white/70'
                            }`}
                          >
                            {line}
                          </motion.p>
                        </button>
                      );
                    })}
                    <p className="pt-2 font-mono tabular-nums text-[11px] text-white/50">
                      Sincronización .LRC · Modo Karaoke · Editor de tiempos integrado · Video HD 1:1
                    </p>
                  </motion.div>
                )}

                {stageTab === 'platforms' && (
                  <motion.div
                    key="stage-platforms"
                    initial={{ opacity: 0, scale: 0.96, filter: 'blur(6px)' }}
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    exit={{ opacity: 0, scale: 0.97, filter: 'blur(6px)' }}
                    transition={{ duration: 0.3, ease: IOS_EASE.out }}
                    className="relative z-10 w-full max-w-lg flex flex-col items-center text-center gap-5"
                  >
                    <div className="inline-flex items-center gap-2 p-1.5 rounded-full ios-glass-sheet border border-white/[0.12]">
                      <button
                        type="button"
                        onClick={() => setPreviewService('youtube')}
                        className={`h-9 px-4 rounded-full text-[12px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ios-press ${
                          previewService === 'youtube'
                            ? 'ios-pill-active'
                            : 'text-white/72 hover:text-white'
                        }`}
                      >
                        <YoutubeGlyph className="w-3.5 h-3.5" />
                        <span>Entorno YouTube</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewService('spotify')}
                        className={`h-9 px-4 rounded-full text-[12px] font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ios-press ${
                          previewService === 'spotify'
                            ? 'ios-pill-active'
                            : 'text-white/72 hover:text-white'
                        }`}
                      >
                        <SpotifyGlyph className="w-3.5 h-3.5" />
                        <span>Entorno Spotify</span>
                      </button>
                    </div>

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={previewService}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.24, ease: IOS_EASE.out }}
                        className="space-y-2.5 max-w-md"
                      >
                        <h3 className="font-aesthetic text-2xl sm:text-3xl font-bold text-white tracking-[-0.02em]">
                          {previewService === 'youtube'
                            ? 'YouTube Music & Video sin anuncios'
                            : 'Spotify integrado directo en Auralis'}
                        </h3>
                        <p className="font-editorial-serif italic text-[16px] text-white/70 leading-relaxed">
                          {previewService === 'youtube'
                            ? 'Búsqueda InnerTube instantánea, Radio Mix oficial por canción, SponsorBlock activo y reproducción fluida con modo invitado o cuenta Google.'
                            : 'Cambia de servicio con un clic y transición Liquid Glass: catálogo, playlists y buscador exclusivos de Spotify sin mezclar controles.'}
                        </p>
                      </motion.div>
                    </AnimatePresence>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </section>

        {/* ── 4. Capacidades Editoriales (Layout Asimétrico 12 columnas) ── */}
        <section id="arquitectura" className="py-12 sm:py-16 border-t border-white/[0.08]">
          <div className="mb-10 max-w-2xl">
            <h2 className="font-aesthetic text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
              Diseñado para escucharse y sentirse ligero
            </h2>
            <p className="font-editorial-serif italic text-[17px] text-white/66 mt-2 leading-relaxed">
              Cada módulo de Auralis separa el motor de audio del render visual para mantener 60 FPS
              constantes sin inflar la memoria RAM.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Bloque A (7 cols): Void & Audio */}
            <motion.article
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.42, ease: IOS_EASE.out }}
              className="lg:col-span-7 liquify-card rounded-[24px] p-6 sm:p-7 flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <Sparkles className="w-5 h-5 text-white/85" />
                  <span className="font-mono tabular-nums text-[10.5px] text-white/50">
                    60 FPS · ADAPTATIVO
                  </span>
                </div>
                <h3 className="font-aesthetic text-xl sm:text-2xl font-bold text-white tracking-[-0.02em]">
                  Visualizador Void estilo Apple Music
                </h3>
                <p className="font-editorial-serif italic text-[15.5px] text-white/68 leading-relaxed max-w-xl">
                  Portada circular limpia de cristal de zafiro sobre una malla ambiental viva que
                  hereda los colores reales del álbum. Alterna al instante con la tecla <span className="font-mono not-italic text-white/90">W</span> entre Mandala, Marea Apple, Halo Espectral, Órbita Espacial, Bruma Estelar y Ondas de Cristal.
                </p>
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex flex-wrap gap-2">
                {VOID_PREVIEW_MODES.map((m) => (
                  <span
                    key={m.id}
                    className="px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono text-[11px] text-white/78"
                  >
                    {m.label}
                  </span>
                ))}
              </div>
            </motion.article>

            {/* Bloque B (5 cols): Radio Mix & Cola */}
            <motion.article
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.42, delay: 0.06, ease: IOS_EASE.out }}
              className="lg:col-span-5 liquify-card rounded-[24px] p-6 sm:p-7 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <Radio className="w-5 h-5 text-white/85" />
                  <span className="font-mono tabular-nums text-[10.5px] text-white/50">
                    RADIO MIX · LISTAS
                  </span>
                </div>
                <h3 className="font-aesthetic text-xl sm:text-2xl font-bold text-white tracking-[-0.02em]">
                  Radio infinita y playlists locales
                </h3>
                <p className="font-editorial-serif italic text-[15.5px] text-white/68 leading-relaxed">
                  Lanza un Mix inteligente desde cualquier tema, guarda tus listas locales en
                  IndexedDB con respaldo JSON y gestiona cola, recientes y favoritos desde un solo
                  panel.
                </p>
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-between font-mono tabular-nums text-[11px] text-white/55">
                <span>Cola · Recientes · Favoritos · Listas</span>
                <ListMusic className="w-4 h-4 text-white/60" />
              </div>
            </motion.article>

            {/* Bloque C (5 cols): Escritorio Nativo */}
            <motion.article
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.42, ease: IOS_EASE.out }}
              className="lg:col-span-5 liquify-card rounded-[24px] p-6 sm:p-7 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <LayoutTemplate className="w-5 h-5 text-white/85" />
                  <span className="font-mono tabular-nums text-[10.5px] text-white/50">
                    &lt;150 MB RAM · OTA
                  </span>
                </div>
                <h3 className="font-aesthetic text-xl sm:text-2xl font-bold text-white tracking-[-0.02em]">
                  Mini-barra flotante y actualizaciones automáticas
                </h3>
                <p className="font-editorial-serif italic text-[15.5px] text-white/68 leading-relaxed">
                  4 presets de diseño al minimizar la ventana, suspensión automática del motor GPU
                  en segundo plano y actualizaciones diferenciales desde GitHub Releases.
                </p>
              </div>

              <div className="pt-4 border-t border-white/[0.08] font-mono tabular-nums text-[11px] text-white/55">
                Compacta · Isla Dinámica · Editorial · Minimal
              </div>
            </motion.article>

            {/* Bloque D (7 cols): Privacidad & Ad-Guard */}
            <motion.article
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.42, delay: 0.06, ease: IOS_EASE.out }}
              className="lg:col-span-7 liquify-card rounded-[24px] p-6 sm:p-7 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <ShieldCheck className="w-5 h-5 text-white/85" />
                  <span className="font-mono tabular-nums text-[10.5px] text-white/50">
                    AD-GUARD · DPAPI · 0 TRACKERS
                  </span>
                </div>
                <h3 className="font-aesthetic text-xl sm:text-2xl font-bold text-white tracking-[-0.02em]">
                  Cero anuncios por defecto y seguridad local verificable
                </h3>
                <p className="font-editorial-serif italic text-[15.5px] text-white/68 leading-relaxed max-w-xl">
                  Bloqueador de anuncios activo para cuentas Free y YouTube con SponsorBlock
                  integrado. Los tokens OAuth se cifran localmente mediante Windows DPAPI sin bases
                  de datos externas ni telemetría.
                </p>
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-x-5 gap-y-2 font-mono tabular-nums text-[11px] text-white/60">
                <span>OAuth 2.0 PKCE</span>
                <span>Cloudflare Edge Worker</span>
                <span>Código 100% abierto en GitHub</span>
              </div>
            </motion.article>
          </div>
        </section>

        {/* ── 5. Documentación Interactiva ── */}
        <section id="docs" className="py-12 sm:py-16 border-t border-white/[0.08]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
            <div>
              <h2 className="font-aesthetic text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Documentación oficial
              </h2>
              <p className="font-editorial-serif italic text-[16.5px] text-white/66 mt-1.5">
                Inicio rápido, atajos de teclado y arquitectura técnica en un solo lugar.
              </p>
            </div>

            <div className="w-full sm:w-[340px]">
              <IOSSegmentedControl<DocsTabId>
                ariaLabel="Secciones de documentación"
                value={docsTab}
                onChange={setDocsTab}
                layoutId="landing-docs-tabs"
                options={[
                  { id: 'quickstart', label: 'Inicio Rápido', icon: BookOpen },
                  { id: 'shortcuts', label: 'Atajos', icon: Keyboard },
                  { id: 'architecture', label: 'Arquitectura', icon: Cpu },
                ]}
              />
            </div>
          </div>

          <div className="ios-glass-sheet rounded-[28px] p-5 sm:p-7 border border-white/[0.10]">
            <AnimatePresence mode="wait">
              {docsTab === 'quickstart' && (
                <motion.div
                  key="doc-quickstart"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: IOS_EASE.out }}
                  className="grid grid-cols-1 md:grid-cols-3 gap-5 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]"
                >
                  <div className="space-y-2 md:pr-4">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 1</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Elige tu servicio
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      Al abrir Auralis por primera vez puedes entrar como invitado en YouTube o
                      vincular tu cuenta de Google / Spotify con OAuth seguro.
                    </p>
                  </div>

                  <div className="pt-4 md:pt-0 md:px-5 space-y-2">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 2</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Cambia de entorno al vuelo
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      Alterna entre YouTube y Spotify desde el botón superior con transición Liquid
                      Glass dedicada. Cada servicio conserva su propio buscador y catálogo.
                    </p>
                  </div>

                  <div className="pt-4 md:pt-0 md:pl-5 space-y-2">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 3</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Personaliza el escenario
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      Pulsa <span className="font-mono text-white">V</span> para cambiar entre Void,
                      Letras Líquidas y Cover Flow, o <span className="font-mono text-white">W</span> para
                      recorrer las 6 geometrías estilo Apple Music.
                    </p>
                  </div>
                </motion.div>
              )}

              {docsTab === 'shortcuts' && (
                <motion.div
                  key="doc-shortcuts"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: IOS_EASE.out }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 divide-y divide-white/[0.06]"
                >
                  {DOC_SHORTCUTS.map((sc) => (
                    <div
                      key={sc.keys}
                      className="py-2.5 flex items-center justify-between gap-4"
                    >
                      <span className="text-[13px] text-white/76">{sc.action}</span>
                      <kbd className="px-2.5 py-1 rounded-[10px] bg-white/[0.06] border border-white/[0.12] font-mono tabular-nums text-[11px] text-white shrink-0">
                        {sc.keys}
                      </kbd>
                    </div>
                  ))}
                </motion.div>
              )}

              {docsTab === 'architecture' && (
                <motion.div
                  key="doc-architecture"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: IOS_EASE.out }}
                  className="space-y-5"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <h3 className="font-aesthetic text-[15px] font-bold text-white flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-white/70" />
                        <span>Stack Principal</span>
                      </h3>
                      <p className="text-[13px] text-white/68 leading-relaxed">
                        React 19 + TypeScript + Tailwind CSS + Framer Motion + Zustand en el cliente,
                        empaquetado en Electron con actualizaciones OTA diferenciales y servidor
                        Express local para resolución de streams y letras .LRC.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h3 className="font-aesthetic text-[15px] font-bold text-white flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-white/70" />
                        <span>Autenticación &amp; Privacidad</span>
                      </h3>
                      <p className="text-[13px] text-white/68 leading-relaxed">
                        OAuth 2.0 mediante Cloudflare Edge Worker dedicado sin base de datos. Los
                        tokens se almacenan exclusivamente en tu dispositivo con cifrado Windows
                        DPAPI y puedes revocarlos en cualquier momento.
                      </p>
                    </div>
                  </div>

                  {/* Comando clonable para desarrolladores */}
                  <div className="rounded-[16px] bg-white/[0.04] border border-white/[0.09] px-4 py-3 flex items-center justify-between gap-3">
                    <code className="font-mono text-[11.5px] text-white/82 overflow-x-auto whitespace-nowrap">
                      git clone {GITHUB_REPO_URL}.git &amp;&amp; cd Aura3d &amp;&amp; npm install &amp;&amp; npm run dev
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyClone}
                      className="h-8 px-3 rounded-full ios-glass-tile border border-white/[0.12] text-[11px] font-semibold text-white/85 hover:text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer ios-press"
                    >
                      {copiedCmd ? <Check className="w-3.5 h-3.5 text-[#34c759]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCmd ? 'Copiado' : 'Copiar'}</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* ── 6. Descarga & Repositorio GitHub ── */}
        <section id="descarga" className="pt-8 pb-6">
          <div className="ios-glass-chrome rounded-[28px] p-7 sm:p-10 border border-white/[0.12] flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="font-mono tabular-nums text-[11px] text-white/55">
                INSTALADOR WINDOWS X64 · ACTUALIZACIONES OTA · CÓDIGO ABIERTO
              </div>
              <h2 className="font-aesthetic text-2xl sm:text-3xl font-bold tracking-[-0.02em] text-white">
                Descarga Auralis Studio v{appVersion} o explora el código fuente
              </h2>
              <p className="font-editorial-serif italic text-[16px] text-white/68">
                Compilación oficial verificada en GitHub Releases. Incluye mini-barra flotante,
                bloqueador de anuncios y Void estilo Apple Music.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-6 rounded-full ios-pill-active ios-press text-[13px] font-bold inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Descargar .exe</span>
              </a>

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-5 rounded-full ios-glass-tile ios-press border border-white/[0.14] text-[13px] font-semibold text-white/90 hover:text-white inline-flex items-center gap-2"
              >
                <GithubGlyph className="w-4 h-4" />
                <span>Ver en GitHub</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-60" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* ── 7. Footer Profesional ── */}
      <footer className="relative z-10 border-t border-white/[0.08] py-8 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-white/55">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon-192.png"
              alt="Auralis"
              className="w-5 h-5 rounded-md object-cover border border-white/15"
            />
            <span className="font-aesthetic font-semibold text-white/80">Auralis Studio</span>
            <span className="text-white/25">·</span>
            <span className="font-mono tabular-nums">v{appVersion}</span>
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
    </motion.div>
  );
};

export default LandingMinimal;
