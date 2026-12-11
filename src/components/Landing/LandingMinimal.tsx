import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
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
  PenLine,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Video,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { getAppVersion } from '../../services/desktopBridge';
import { IOSSegmentedControl } from '../UI/IOSSegmentedControl';
import { IOS_EASE, IOS_SPRING } from '../../motion/iosSprings';

type DocsTabId = 'quickstart' | 'shortcuts' | 'architecture';
type PreviewServiceId = 'youtube' | 'spotify';
type PhysicalDiscId = 'vinyl' | 'sapphire' | 'cd_prism' | 'reel';
type MiniBarPresetId = 'island' | 'compact' | 'editorial' | 'minimal';

const GITHUB_REPO_URL = 'https://github.com/WilderSantamaria18/Aura3d';
const GITHUB_RELEASES_URL = 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
const GITHUB_ISSUES_URL = 'https://github.com/WilderSantamaria18/Aura3d/issues';

const CHAPTERS = [
  { id: 'hero', label: 'Inicio' },
  { id: 'escenario', label: 'Escenario' },
  { id: 'plataformas', label: 'Servicios' },
  { id: 'escritorio', label: 'Escritorio' },
  { id: 'docs', label: 'Docs' },
  { id: 'descarga', label: 'Descarga' },
] as const;

const PHYSICAL_DISCS: ReadonlyArray<{
  id: PhysicalDiscId;
  name: string;
  tag: string;
  primary: string;
  secondary: string;
}> = [
  { id: 'vinyl', name: 'Vinilo Maestro', tag: 'Microsurcos LP', primary: '#60a5fa', secondary: '#a78bfa' },
  { id: 'sapphire', name: 'Lente de Zafiro', tag: 'Apple Music Puro', primary: '#38bdf8', secondary: '#2dd4bf' },
  { id: 'cd_prism', name: 'CD Prismático', tag: 'Óptica Iridescente', primary: '#c084fc', secondary: '#38bdf8' },
  { id: 'reel', name: 'Carrete de Cinta', tag: 'Reel-to-Reel', primary: '#fb923c', secondary: '#f472b6' },
];

const STORY_MILESTONES = [
  {
    index: 0,
    title: 'Formatos físicos de disco sobre luz ambiental',
    subtitle: 'Sin geometrías genéricas ni ruido visual sobre la portada.',
    desc: 'Alterna en un instante con la tecla W entre Vinilo Maestro, Lente de Zafiro, CD Prismático y Carrete de Cinta. La malla cromática de 3 lóbulos respira con los colores reales del álbum.',
  },
  {
    index: 1,
    title: 'Letras líquidas con profundidad óptica real',
    subtitle: 'Sincronización palabra por palabra y enfoque de cámara.',
    desc: 'El verso activo brilla con nitidez absoluta mientras las líneas pasadas y futuras descansan en un desenfoque progresivo. Compatible con Karaoke, romanización y ajuste fino de desfase.',
  },
  {
    index: 2,
    title: 'Video HD 1:1 y creador de letras integrado',
    subtitle: 'Controles rápidos de un clic debajo del video, sin estorbar.',
    desc: 'Recorte automático de bandas negras a 1:1 HD, controles que se ocultan al limpiar la pantalla y estudio Tap-to-Sync con limpieza masiva de tiempos en un solo clic.',
  },
] as const;

const PREVIEW_LYRICS = [
  'La luz atraviesa el cristal líquido',
  'Cada acorde respira con el color de la portada',
  'Sin anuncios, sin ruido, solo música pura',
  'Sincronizado palabra por palabra a 60 FPS',
] as const;

const MINI_BAR_PRESETS: ReadonlyArray<{
  id: MiniBarPresetId;
  name: string;
  desc: string;
  widthClass: string;
}> = [
  { id: 'island', name: 'Isla Dinámica', desc: 'Cápsula flotante con portada, título y controles táctiles.', widthClass: 'w-[300px]' },
  { id: 'compact', name: 'Compacta', desc: 'Barra horizontal ligera con progreso en tiempo real.', widthClass: 'w-[340px]' },
  { id: 'editorial', name: 'Editorial', desc: 'Tarjeta ampliada con tipografía serif y artista visible.', widthClass: 'w-[360px]' },
  { id: 'minimal', name: 'Minimal', desc: 'Píldora discreta de control rápido para escritorio limpio.', widthClass: 'w-[220px]' },
];

const DOC_SHORTCUTS = [
  { keys: 'Espacio / K', action: 'Reproducir o pausar pista actual' },
  { keys: 'N / P', action: 'Siguiente o anterior canción en la cola' },
  { keys: '← / →', action: 'Retroceder o avanzar 5 segundos' },
  { keys: 'J / .', action: 'Retroceder o avanzar 10 segundos' },
  { keys: '0 – 9', action: 'Saltar al 0% – 90% de la canción' },
  { keys: '↑ / ↓ · M', action: 'Subir/bajar volumen (±5%) y silenciar' },
  { keys: 'V / W', action: 'Cambiar visualizador y formato físico del disco' },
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
 * LandingMinimal — Scrollytelling cinematográfico punto por punto para Auralis Studio.
 *
 * Implementa el plan `landing_cinematic_design_plan.md` con 6 capítulos ligados al scroll,
 * escenario sticky morfoseante, paralaje dual YouTube/Spotify, simulador de Mini-Barra,
 * centro de documentación interactivo y soporte completo para `prefers-reduced-motion`.
 */
export const LandingMinimal: React.FC = () => {
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setIsTransitioning = usePlayerStore((s) => s.setIsTransitioning);
  const { unlockAudio } = useAudioPlayerActions();
  const prefersReducedMotion = useReducedMotion();

  const [isLeaving, setIsLeaving] = useState(false);
  const [activeChapter, setActiveChapter] = useState<string>('hero');
  const [activeMilestone, setActiveMilestone] = useState<number>(0);
  const [discId, setDiscId] = useState<PhysicalDiscId>('vinyl');
  const [lyricLine, setLyricLine] = useState(1);
  const [previewService, setPreviewService] = useState<PreviewServiceId>('youtube');
  const [miniPreset, setMiniPreset] = useState<MiniBarPresetId>('island');
  const [docsTab, setDocsTab] = useState<DocsTabId>('quickstart');
  const [shortcutFilter, setShortcutFilter] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const appVersion = getAppVersion();
  const activeDisc = PHYSICAL_DISCS.find((d) => d.id === discId) || PHYSICAL_DISCS[0];
  const activeMiniPreset = MINI_BAR_PRESETS.find((p) => p.id === miniPreset) || MINI_BAR_PRESETS[0];

  // Progreso global del documento para el Story Rail lateral
  const { scrollYProgress: pageScroll } = useScroll();
  const smoothProgress = useSpring(pageScroll, { stiffness: 160, damping: 28, restDelta: 0.001 });

  // Capítulo 1: retroceso óptico del Hero al comenzar a desplazarse
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress: heroProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const heroScale = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [1, 1] : [1, 0.93]);
  const heroY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, -40]);
  const heroOpacity = useTransform(heroProgress, [0, 0.85], [1, 0.25]);

  // Capítulo 3: paralaje encontrado entre YouTube y Spotify
  const splitRef = useRef<HTMLElement>(null);
  const { scrollYProgress: splitProgress } = useScroll({
    target: splitRef,
    offset: ['start end', 'end start'],
  });
  const ytParallaxY = useTransform(splitProgress, [0, 1], prefersReducedMotion ? [0, 0] : [28, -22]);
  const spParallaxY = useTransform(splitProgress, [0, 1], prefersReducedMotion ? [0, 0] : [-22, 28]);

  // Capítulo 6: escala de llegada del cierre cinematográfico
  const closingRef = useRef<HTMLElement>(null);
  const { scrollYProgress: closingProgress } = useScroll({
    target: closingRef,
    offset: ['start end', 'center center'],
  });
  const closingScale = useTransform(closingProgress, [0, 1], prefersReducedMotion ? [1, 1] : [0.95, 1]);

  // Avance suave de letras en el Hito 2
  useEffect(() => {
    if (activeMilestone !== 1 || prefersReducedMotion) return;
    const id = window.setInterval(() => {
      setLyricLine((prev) => (prev + 1) % PREVIEW_LYRICS.length);
    }, 2400);
    return () => window.clearInterval(id);
  }, [activeMilestone, prefersReducedMotion]);

  const filteredShortcuts = useMemo(() => {
    const q = shortcutFilter.trim().toLowerCase();
    if (!q) return DOC_SHORTCUTS;
    return DOC_SHORTCUTS.filter(
      (sc) => sc.keys.toLowerCase().includes(q) || sc.action.toLowerCase().includes(q)
    );
  }, [shortcutFilter]);

  const handleEnter = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    setIsTransitioning(true);
    unlockAudio();
    window.setTimeout(() => {
      setHasStarted(true);
      setIsTransitioning(false);
    }, 360);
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
    activeChapter === 'plataformas'
      ? previewService === 'spotify'
        ? '#1DB954'
        : '#FF3B30'
      : activeDisc.primary;
  const ambientSecondary =
    activeChapter === 'plataformas'
      ? previewService === 'spotify'
        ? '#34d399'
        : '#fb7185'
      : activeDisc.secondary;

  return (
    <motion.div
      animate={
        isLeaving
          ? { opacity: 0, scale: prefersReducedMotion ? 1 : 1.03, filter: prefersReducedMotion ? 'none' : 'blur(12px)' }
          : { opacity: 1, scale: 1, filter: 'blur(0px)' }
      }
      transition={{ duration: 0.34, ease: IOS_EASE.out }}
      className="relative w-full min-h-[100dvh] bg-[#04060d] text-white overflow-x-clip selection:bg-white/20 selection:text-white"
    >
      {/* Luz ambiental reactiva al capítulo actual (GPU-only, 0 WebGL) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-[background] duration-700 ease-out"
        style={{
          background: `radial-gradient(ellipse 72% 48% at 50% -4%, ${ambientPrimary}28 0%, ${ambientSecondary}14 42%, transparent 78%)`,
        }}
      />

      {/* Riel lateral de progreso por capítulos (Story Rail, visible en desktop) */}
      <aside
        aria-label="Progreso de capítulos"
        className="hidden xl:flex fixed right-6 top-1/2 -translate-y-1/2 z-40 flex-col items-end gap-2.5"
      >
        <div className="relative flex flex-col items-end gap-2 pr-3.5">
          <div className="absolute right-0 top-1 bottom-1 w-[2px] rounded-full bg-white/[0.10] overflow-hidden">
            <motion.div
              className="w-full h-full origin-top rounded-full bg-white/85"
              style={{ scaleY: smoothProgress }}
            />
          </div>
          {CHAPTERS.map((ch) => {
            const active = activeChapter === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => scrollTo(ch.id)}
                className={`text-[10.5px] font-mono transition-colors cursor-pointer ${
                  active ? 'text-white font-semibold' : 'text-white/38 hover:text-white/75'
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
      </aside>

      {/* ── Barra de Navegación Flotante Liquid Glass ── */}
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
              { id: 'escenario', label: 'Escenario' },
              { id: 'plataformas', label: 'YT / Spotify' },
              { id: 'escritorio', label: 'Escritorio' },
              { id: 'docs', label: 'Docs' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollTo(item.id)}
                className={`h-8 px-3.5 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                  activeChapter === item.id
                    ? 'bg-white/[0.12] text-white'
                    : 'text-white/68 hover:text-white hover:bg-white/[0.07]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3.5 rounded-full text-[12px] font-semibold text-white/68 hover:text-white hover:bg-white/[0.07] transition-colors inline-flex items-center gap-1.5"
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
        {/* ── CAPÍTULO 1: Apertura Espacial (Hero 100dvh) ── */}
        <motion.section
          id="hero"
          ref={heroRef}
          onViewportEnter={() => setActiveChapter('hero')}
          viewport={{ amount: 0.45 }}
          style={{ scale: heroScale, y: heroY, opacity: heroOpacity }}
          className="min-h-[82dvh] flex flex-col items-center justify-center text-center py-12 sm:py-16"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={IOS_SPRING.island}
            className="relative mb-7"
          >
            <div
              aria-hidden="true"
              className="absolute -inset-7 rounded-[40px] opacity-45 blur-2xl pointer-events-none transition-[background] duration-700"
              style={{
                background: `radial-gradient(circle, ${ambientPrimary}70 0%, transparent 72%)`,
              }}
            />
            <img
              src="/icon-512.png"
              alt="Logotipo oficial de Auralis Studio"
              className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[28px] border border-white/22 shadow-[0_28px_70px_-14px_rgba(0,0,0,0.88)] object-cover"
            />
          </motion.div>

          <motion.h1
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, clipPath: 'inset(0 0 100% 0)', y: 18 }
            }
            animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)', y: 0 }}
            transition={{ duration: 0.65, ease: IOS_EASE.out }}
            className="font-aesthetic text-[clamp(2.6rem,6.6vw,5.1rem)] font-bold tracking-[-0.035em] leading-[1.02] text-white max-w-4xl text-balance"
          >
            Tu música, esculpida en cristal líquido.
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.12, ease: IOS_EASE.out }}
            className="mt-5 font-editorial-serif italic text-lg sm:text-[23px] text-white/70 leading-relaxed max-w-2xl"
          >
            Estudio musical de escritorio y web para YouTube y Spotify con discos físicos en movimiento,
            letras líquidas sincronizadas, cero anuncios y actualizaciones OTA.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.2, ease: IOS_EASE.out }}
            className="mt-9 flex flex-wrap items-center justify-center gap-3"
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
        </motion.section>

        {/* ── CAPÍTULO 2: Escenario Sticky Punto por Punto (3 Hitos) ── */}
        <motion.section
          id="escenario"
          onViewportEnter={() => setActiveChapter('escenario')}
          viewport={{ amount: 0.2 }}
          className="py-12 sm:py-20 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Columna izquierda: 3 hitos narrativos activados al hacer scroll */}
            <div className="lg:col-span-5 flex flex-col gap-6 lg:gap-24 lg:py-10">
              {STORY_MILESTONES.map((step) => {
                const isCurrent = activeMilestone === step.index;
                return (
                  <motion.div
                    key={step.index}
                    onViewportEnter={() => setActiveMilestone(step.index)}
                    viewport={{ amount: 0.65, margin: '-12% 0px -18% 0px' }}
                    onClick={() => setActiveMilestone(step.index)}
                    className={`rounded-[24px] p-5 sm:p-6 transition-all duration-300 cursor-pointer border ${
                      isCurrent
                        ? 'liquify-card border-white/[0.16] opacity-100'
                        : 'bg-white/[0.015] border-white/[0.05] opacity-55 hover:opacity-85'
                    }`}
                  >
                    <h2 className="font-aesthetic text-2xl sm:text-[26px] font-bold tracking-[-0.025em] text-white leading-tight">
                      {step.title}
                    </h2>
                    <p className="mt-1.5 font-editorial-serif italic text-[16px] text-white/75">
                      {step.subtitle}
                    </p>
                    <p className="mt-3 text-[13.5px] text-white/65 leading-relaxed">
                      {step.desc}
                    </p>
                  </motion.div>
                );
              })}
            </div>

            {/* Columna derecha: Escenario Sticky Liquid Glass que se transforma por hito */}
            <div className="lg:col-span-7 lg:sticky lg:top-24">
              <div className="ios-glass-chrome rounded-[28px] border border-white/[0.12] overflow-hidden shadow-[0_32px_90px_-24px_rgba(0,0,0,0.88)]">
                {/* Barra superior del escenario */}
                <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-white/25" />
                    <span className="w-2.5 h-2.5 rounded-full bg-white/18" />
                    <span className="w-2.5 h-2.5 rounded-full bg-white/12" />
                    <span className="ml-2 font-mono tabular-nums text-[11px] text-white/55">
                      {activeMilestone === 0
                        ? `Void · ${activeDisc.name}`
                        : activeMilestone === 1
                          ? 'Letras Líquidas · 60 FPS'
                          : 'Video 1:1 HD & Creador .LRC'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[0, 1, 2].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveMilestone(idx)}
                        aria-label={`Ver hito ${idx + 1}`}
                        className={`h-2 rounded-full transition-all cursor-pointer ${
                          activeMilestone === idx ? 'w-6 bg-white' : 'w-2 bg-white/25 hover:bg-white/50'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Lienzo morfoseante */}
                <div className="relative min-h-[380px] sm:min-h-[430px] p-6 sm:p-9 flex flex-col items-center justify-center overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-20 opacity-55 transition-[background] duration-700"
                    style={{
                      background: `radial-gradient(circle at 32% 38%, ${activeDisc.primary}48 0%, transparent 50%), radial-gradient(circle at 68% 64%, ${activeDisc.secondary}40 0%, transparent 52%)`,
                      filter: 'blur(56px)',
                    }}
                  />

                  <AnimatePresence mode="wait">
                    {activeMilestone === 0 && (
                      <motion.div
                        key="milestone-disc"
                        initial={{ opacity: 0, scale: 0.95, filter: 'blur(8px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, scale: 0.96, filter: 'blur(8px)' }}
                        transition={{ duration: 0.3, ease: IOS_EASE.out }}
                        className="relative z-10 w-full flex flex-col items-center gap-7"
                      >
                        {/* Vista previa física real del formato elegido */}
                        <div className="relative w-52 h-52 sm:w-56 sm:h-56 rounded-full flex items-center justify-center">
                          {discId === 'vinyl' && (
                            <motion.div
                              animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                              transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
                              className="absolute inset-0 rounded-full"
                              style={{
                                background:
                                  'repeating-radial-gradient(circle at center, rgba(255,255,255,0.05) 0px, rgba(255,255,255,0.05) 1px, rgba(8,10,16,0.96) 2px, rgba(8,10,16,0.96) 4px)',
                                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.16), 0 24px 60px rgba(0,0,0,0.85)',
                              }}
                            >
                              <div
                                className="absolute inset-0 rounded-full"
                                style={{
                                  background:
                                    'conic-gradient(from 32deg, transparent 0deg, rgba(255,255,255,0.18) 24deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.12) 208deg, transparent 242deg)',
                                }}
                              />
                            </motion.div>
                          )}

                          {discId === 'cd_prism' && (
                            <motion.div
                              animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                              transition={{ duration: 20, repeat: Infinity, ease: 'linear' }}
                              className="absolute inset-0 rounded-full"
                              style={{
                                background:
                                  'conic-gradient(from 15deg, rgba(226,232,240,0.25) 0deg, rgba(125,211,252,0.40) 48deg, rgba(244,114,182,0.32) 96deg, rgba(253,224,71,0.26) 145deg, rgba(167,139,250,0.36) 205deg, rgba(226,232,240,0.26) 275deg, rgba(56,189,248,0.34) 325deg, rgba(226,232,240,0.25) 360deg)',
                                boxShadow: 'inset 0 0 0 1.5px rgba(255,255,255,0.30), 0 24px 60px rgba(0,0,0,0.8)',
                              }}
                            />
                          )}

                          {discId === 'reel' && (
                            <motion.div
                              animate={prefersReducedMotion ? undefined : { rotate: 360 }}
                              transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
                              className="absolute inset-0 rounded-full"
                              style={{
                                background:
                                  'radial-gradient(circle at center, rgba(15,18,28,0.92) 48%, rgba(226,232,240,0.18) 52%, rgba(30,36,48,0.92) 70%, rgba(255,255,255,0.24) 96%, rgba(12,15,24,0.95) 100%)',
                                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), 0 24px 60px rgba(0,0,0,0.85)',
                              }}
                            >
                              {[0, 120, 240].map((deg) => (
                                <div
                                  key={deg}
                                  className="absolute inset-0"
                                  style={{ transform: `rotate(${deg}deg)` }}
                                >
                                  <div className="mx-auto mt-[8%] w-[16%] h-[16%] rounded-full border border-white/15 bg-[#05070d]/85" />
                                </div>
                              ))}
                            </motion.div>
                          )}

                          <motion.div
                            animate={
                              prefersReducedMotion || discId === 'sapphire'
                                ? { rotate: 0 }
                                : { rotate: 360 }
                            }
                            transition={{
                              duration: discId === 'reel' ? 16 : discId === 'cd_prism' ? 20 : 24,
                              repeat: discId === 'sapphire' ? 0 : Infinity,
                              ease: 'linear',
                            }}
                            className={`relative rounded-full overflow-hidden border border-white/22 shadow-[0_18px_48px_rgba(0,0,0,0.85)] transition-all duration-300 ${
                              discId === 'sapphire' ? 'w-48 h-48 sm:w-52 sm:h-52' : 'w-32 h-32 sm:w-36 sm:h-36'
                            }`}
                          >
                            <img
                              src="/icon-512.png"
                              alt={activeDisc.name}
                              className="w-full h-full object-cover"
                            />
                            {discId !== 'sapphire' && (
                              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#05070d] border border-white/35" />
                            )}
                          </motion.div>
                        </div>

                        {/* Selector interactivo de los 4 formatos físicos */}
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          {PHYSICAL_DISCS.map((d) => {
                            const active = d.id === discId;
                            return (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => setDiscId(d.id)}
                                className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold transition-all cursor-pointer ios-press ${
                                  active
                                    ? 'ios-pill-active'
                                    : 'ios-glass-tile text-white/74 hover:text-white border border-white/[0.08]'
                                }`}
                              >
                                {d.name}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}

                    {activeMilestone === 1 && (
                      <motion.div
                        key="milestone-lyrics"
                        initial={{ opacity: 0, y: 12, filter: 'blur(8px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, y: -10, filter: 'blur(8px)' }}
                        transition={{ duration: 0.3, ease: IOS_EASE.out }}
                        className="relative z-10 w-full max-w-md flex flex-col gap-4 text-left"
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
                                  opacity: isActive ? 1 : 0.30,
                                  scale: isActive ? 1.02 : 0.98,
                                  x: isActive ? 8 : 0,
                                  filter: isActive ? 'blur(0px)' : 'blur(1.6px)',
                                }}
                                transition={{ duration: 0.34, ease: IOS_EASE.out }}
                                className={`font-aesthetic text-xl sm:text-[26px] font-bold tracking-[-0.025em] leading-snug origin-left ${
                                  isActive ? 'text-white' : 'text-white/70'
                                }`}
                              >
                                {line}
                              </motion.p>
                            </button>
                          );
                        })}
                        <div className="pt-2 flex items-center gap-2 font-mono tabular-nums text-[11px] text-white/50">
                          <Layers className="w-3.5 h-3.5" />
                          <span>Karaoke palabra por palabra · Ajuste de desfase · .LRC</span>
                        </div>
                      </motion.div>
                    )}

                    {activeMilestone === 2 && (
                      <motion.div
                        key="milestone-video"
                        initial={{ opacity: 0, scale: 0.96, filter: 'blur(8px)' }}
                        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, scale: 0.96, filter: 'blur(8px)' }}
                        transition={{ duration: 0.3, ease: IOS_EASE.out }}
                        className="relative z-10 w-full max-w-md flex flex-col items-center gap-4"
                      >
                        <div className="w-full aspect-video rounded-[22px] bg-[#06080f]/90 border border-white/15 p-4 flex flex-col justify-between shadow-2xl">
                          <div className="flex items-center justify-between text-[11px] font-mono text-white/60">
                            <span className="inline-flex items-center gap-1.5">
                              <Video className="w-3.5 h-3.5 text-white/80" />
                              <span>Recorte automático 1:1 HD</span>
                            </span>
                            <span>01:24 / 03:42</span>
                          </div>
                          <div className="my-auto text-center space-y-1">
                            <p className="font-aesthetic text-lg font-bold text-white">
                              Estudio Tap-to-Sync Integrado
                            </p>
                            <p className="font-editorial-serif italic text-[14px] text-white/65">
                              Marca tiempos con Enter, compacta texto o limpia tiempos en 1 clic.
                            </p>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
                            <div className="h-full w-2/5 rounded-full bg-white/85" />
                          </div>
                        </div>

                        {/* Cápsula de controles de 1 clic debajo del video */}
                        <div className="px-2 py-1.5 rounded-full ios-glass-sheet border border-white/[0.12] inline-flex items-center gap-2 text-[11px] text-white/80">
                          <span className="px-2.5 py-1 rounded-full ios-pill-active font-semibold inline-flex items-center gap-1">
                            <PenLine className="w-3 h-3" />
                            <span>Editor .LRC</span>
                          </span>
                          <span className="px-2 py-1 rounded-full bg-white/[0.06]">Limpiar tiempos</span>
                          <span className="px-2 py-1 rounded-full bg-white/[0.06]">1 clic</span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* ── CAPÍTULO 3: Aislamiento Total YouTube ↔ Spotify (Paralaje Dual) ── */}
        <motion.section
          id="plataformas"
          ref={splitRef}
          onViewportEnter={() => setActiveChapter('plataformas')}
          viewport={{ amount: 0.3 }}
          className="py-14 sm:py-22 border-t border-white/[0.08]"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div className="max-w-xl">
              <h2 className="font-aesthetic text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Dos ecosistemas separados, una sola armonía
              </h2>
              <p className="font-editorial-serif italic text-[17px] text-white/66 mt-2 leading-relaxed">
                Cambia entre YouTube y Spotify con un clic y transición Liquid Glass: cada servicio
                conserva su propio buscador, cola y controles sin mezclar opciones.
              </p>
            </div>

            <div className="inline-flex items-center gap-1.5 p-1 rounded-full ios-glass-chrome border border-white/[0.12] self-start md:self-auto">
              <button
                type="button"
                onClick={() => setPreviewService('youtube')}
                className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ios-press ${
                  previewService === 'youtube' ? 'ios-pill-active' : 'text-white/70 hover:text-white'
                }`}
              >
                <YoutubeGlyph className="w-3.5 h-3.5" />
                <span>YouTube</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewService('spotify')}
                className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ios-press ${
                  previewService === 'spotify' ? 'ios-pill-active' : 'text-white/70 hover:text-white'
                }`}
              >
                <SpotifyGlyph className="w-3.5 h-3.5" />
                <span>Spotify</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <motion.article
              style={{ y: ytParallaxY }}
              onClick={() => setPreviewService('youtube')}
              className={`rounded-[28px] p-7 sm:p-8 border transition-colors duration-300 cursor-pointer ${
                previewService === 'youtube'
                  ? 'ios-glass-chrome border-white/[0.20]'
                  : 'liquify-card border-white/[0.08] opacity-75 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between mb-5">
                <div className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-[#FF453A]">
                  <YoutubeGlyph className="w-5 h-5" />
                </div>
                <span className="font-mono tabular-nums text-[11px] text-white/50">
                  INVITADO O GOOGLE
                </span>
              </div>
              <h3 className="font-aesthetic text-2xl font-bold text-white tracking-[-0.02em]">
                YouTube Music &amp; Radio Mix
              </h3>
              <p className="mt-2.5 font-editorial-serif italic text-[16px] text-white/68 leading-relaxed">
                Búsqueda instantánea InnerTube, Radio Mix oficial por canción respetando el orden
                exacto de la cola, SponsorBlock integrado y reproducción de video HD en sitio.
              </p>
              <div className="mt-6 pt-4 border-t border-white/[0.08] flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-[11px] text-white/60">
                <span>Ad-Guard activo</span>
                <span>Mix oficial RDAMVM</span>
                <span>Listas locales JSON</span>
              </div>
            </motion.article>

            <motion.article
              style={{ y: spParallaxY }}
              onClick={() => setPreviewService('spotify')}
              className={`rounded-[28px] p-7 sm:p-8 border transition-colors duration-300 cursor-pointer ${
                previewService === 'spotify'
                  ? 'ios-glass-chrome border-white/[0.20]'
                  : 'liquify-card border-white/[0.08] opacity-75 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between mb-5">
                <div className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-[#34C759]">
                  <SpotifyGlyph className="w-5 h-5" />
                </div>
                <span className="font-mono tabular-nums text-[11px] text-white/50">
                  AUDIO IN-APP · OAUTH
                </span>
              </div>
              <h3 className="font-aesthetic text-2xl font-bold text-white tracking-[-0.02em]">
                Spotify directo dentro de Auralis
              </h3>
              <p className="mt-2.5 font-editorial-serif italic text-[16px] text-white/68 leading-relaxed">
                Escucha tus playlists, artistas y novedades directamente desde Auralis sin depender
                de otro dispositivo abierto, con bloqueo de anuncios para cuentas Free.
              </p>
              <div className="mt-6 pt-4 border-t border-white/[0.08] flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-[11px] text-white/60">
                <span>Web Playback SDK</span>
                <span>Catálogo propio</span>
                <span>OAuth Cloudflare Edge</span>
              </div>
            </motion.article>
          </div>
        </motion.section>

        {/* ── CAPÍTULO 4: Escritorio Nativo & Simulador de Mini-Barra ── */}
        <motion.section
          id="escritorio"
          onViewportEnter={() => setActiveChapter('escritorio')}
          viewport={{ amount: 0.3 }}
          className="py-14 sm:py-22 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <h2 className="font-aesthetic text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Minimiza la ventana, conserva el pulso
              </h2>
              <p className="font-editorial-serif italic text-[17px] text-white/66 leading-relaxed">
                Al minimizar Auralis en Windows, el motor GPU entra en reposo automático y emerge tu
                mini-barra flotante favorita con actualizaciones OTA en segundo plano.
              </p>

              <div className="pt-2 flex flex-wrap gap-1.5">
                {MINI_BAR_PRESETS.map((p) => {
                  const active = p.id === miniPreset;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setMiniPreset(p.id)}
                      className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold transition-all cursor-pointer ios-press ${
                        active
                          ? 'ios-pill-active'
                          : 'ios-glass-tile text-white/72 hover:text-white border border-white/[0.08]'
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>

              <p className="text-[12.5px] text-white/55">{activeMiniPreset.desc}</p>
            </div>

            <div className="lg:col-span-7 ios-glass-sheet rounded-[28px] p-6 sm:p-9 border border-white/[0.10] flex flex-col items-center justify-between gap-7">
              {/* Simulador animado con layout spring */}
              <div className="w-full min-h-[120px] flex items-center justify-center">
                <motion.div
                  layout
                  transition={IOS_SPRING.island}
                  className={`${activeMiniPreset.widthClass} max-w-full rounded-full ios-glass-chrome border border-white/[0.16] px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-[0_20px_50px_rgba(0,0,0,0.7)]`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src="/icon-192.png"
                      alt="Mini-barra"
                      className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                    />
                    {miniPreset !== 'minimal' && (
                      <div className="min-w-0">
                        <div className="font-aesthetic text-[12px] font-bold text-white truncate">
                          Midnight Resonance
                        </div>
                        {miniPreset === 'editorial' && (
                          <div className="font-editorial-serif italic text-[11px] text-white/60 truncate">
                            Auralis Studio Session
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="w-7 h-7 rounded-full ios-pill-active flex items-center justify-center">
                      <Play className="w-3 h-3 fill-current" />
                    </span>
                  </div>
                </motion.div>
              </div>

              {/* Especificaciones reales de escritorio */}
              <div className="w-full pt-5 border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-4 gap-4 text-left">
                <div>
                  <div className="font-mono tabular-nums text-[15px] font-bold text-white">&lt;150 MB</div>
                  <div className="text-[11.5px] text-white/55">Memoria en reposo</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-[15px] font-bold text-white">60 FPS</div>
                  <div className="text-[11.5px] text-white/55">Perfil GPU adaptativo</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-[15px] font-bold text-white">OTA</div>
                  <div className="text-[11.5px] text-white/55">GitHub Releases</div>
                </div>
                <div>
                  <div className="font-mono tabular-nums text-[15px] font-bold text-white">DPAPI</div>
                  <div className="text-[11.5px] text-white/55">Tokens cifrados local</div>
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* ── CAPÍTULO 5: Documentación Oficial & Atajos ── */}
        <motion.section
          id="docs"
          onViewportEnter={() => setActiveChapter('docs')}
          viewport={{ amount: 0.25 }}
          className="py-14 sm:py-20 border-t border-white/[0.08]"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
            <div>
              <h2 className="font-aesthetic text-3xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Documentación oficial
              </h2>
              <p className="font-editorial-serif italic text-[16.5px] text-white/66 mt-1.5">
                Guía de inicio, atajos filtrables y arquitectura abierta en GitHub.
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
                  transition={{ duration: 0.2, ease: IOS_EASE.out }}
                  className="grid grid-cols-1 md:grid-cols-3 gap-5 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]"
                >
                  <div className="space-y-2 md:pr-4">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 1</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Conecta o entra como invitado
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      Usa YouTube al instante en modo invitado o inicia sesión con Google / Spotify
                      mediante OAuth 2.0 seguro para sincronizar tus listas.
                    </p>
                  </div>

                  <div className="pt-4 md:pt-0 md:px-5 space-y-2">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 2</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Alterna servicios sin ruido
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      El botón superior cambia entre YouTube y Spotify con transición dedicada para
                      que cada servicio muestre solo su propio buscador y catálogo.
                    </p>
                  </div>

                  <div className="pt-4 md:pt-0 md:pl-5 space-y-2">
                    <div className="font-mono tabular-nums text-[11px] text-white/48">PASO 3</div>
                    <h3 className="font-aesthetic text-[16px] font-bold text-white">
                      Personaliza el escenario
                    </h3>
                    <p className="text-[13px] text-white/68 leading-relaxed">
                      Pulsa <span className="font-mono text-white">V</span> para alternar entre
                      Void, Letras y Cover Flow, o <span className="font-mono text-white">W</span> para
                      elegir Vinilo, Zafiro, CD Prismático o Carrete.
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
                  transition={{ duration: 0.2, ease: IOS_EASE.out }}
                  className="space-y-4"
                >
                  <div className="relative max-w-xs">
                    <Search className="w-3.5 h-3.5 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={shortcutFilter}
                      onChange={(e) => setShortcutFilter(e.target.value)}
                      placeholder="Filtrar atajo o acción…"
                      className="w-full h-9 pl-9 pr-3 rounded-full bg-white/[0.05] border border-white/[0.10] text-[12px] text-white placeholder-white/40 focus:outline-none focus:border-white/25"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 divide-y divide-white/[0.06]">
                    {filteredShortcuts.map((sc) => (
                      <div key={sc.keys} className="py-2.5 flex items-center justify-between gap-4">
                        <span className="text-[13px] text-white/76">{sc.action}</span>
                        <kbd className="px-2.5 py-1 rounded-[10px] bg-white/[0.06] border border-white/[0.12] font-mono tabular-nums text-[11px] text-white shrink-0">
                          {sc.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {docsTab === 'architecture' && (
                <motion.div
                  key="doc-architecture"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: IOS_EASE.out }}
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
                        tokens se cifran exclusivamente en tu equipo con Windows DPAPI y puedes
                        revocarlos en cualquier momento.
                      </p>
                    </div>
                  </div>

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
        </motion.section>

        {/* ── CAPÍTULO 6: Cierre Cinematográfico & Descarga ── */}
        <motion.section
          id="descarga"
          ref={closingRef}
          onViewportEnter={() => setActiveChapter('descarga')}
          viewport={{ amount: 0.35 }}
          style={{ scale: closingScale }}
          className="pt-8 pb-6"
        >
          <div className="ios-glass-chrome rounded-[28px] p-7 sm:p-11 border border-white/[0.14] flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-[0_28px_80px_-20px_rgba(0,0,0,0.85)]">
            <div className="space-y-2.5 max-w-xl">
              <h2 className="font-aesthetic text-2xl sm:text-4xl font-bold tracking-[-0.025em] text-white">
                Listo para escuchar sin distracciones
              </h2>
              <p className="font-editorial-serif italic text-[17px] text-white/68">
                Descarga el instalador oficial v{appVersion} para Windows o entra ahora mismo a la
                versión web de Auralis Studio.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleEnter}
                className="h-11 px-6 rounded-full ios-pill-active ios-press text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Entrar ahora</span>
              </button>

              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-5 rounded-full ios-glass-tile ios-press border border-white/[0.14] text-[13px] font-semibold text-white/90 hover:text-white inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Descargar .exe</span>
              </a>

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-4 rounded-full ios-glass-tile ios-press border border-white/[0.10] text-[13px] font-semibold text-white/80 hover:text-white inline-flex items-center gap-1.5"
              >
                <GithubGlyph className="w-4 h-4" />
                <span>GitHub</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-60" />
              </a>
            </div>
          </div>
        </motion.section>
      </main>

      {/* ── Footer Profesional ── */}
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
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
              GitHub
            </a>
            <a href={GITHUB_RELEASES_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
              Releases
            </a>
            <a href={GITHUB_ISSUES_URL} target="_blank" rel="noopener noreferrer" className="hover:text-white transition-colors">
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
