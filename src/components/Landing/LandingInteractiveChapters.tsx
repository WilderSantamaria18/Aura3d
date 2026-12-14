import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Check,
  Copy,
  Cpu,
  Keyboard,
  PenLine,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Video,
} from 'lucide-react';
import { IOSSegmentedControl } from '../UI/IOSSegmentedControl';
import { IOS_EASE } from '../../motion/iosSprings';
import { PhysicalDiscStage } from './PhysicalDiscStage';
import {
  DESKTOP_BENEFITS,
  DOC_SHORTCUTS,
  GITHUB_REPO_URL,
  MINI_BAR_PRESETS,
  PHYSICAL_DISCS,
  PREVIEW_LYRICS,
  STAGE_MILESTONES,
  type DocsTabId,
  type MiniBarPresetId,
  type PhysicalDiscId,
} from './landingContent';

const YoutubeIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

const SpotifyIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.72 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
  </svg>
);

interface StageChapterProps {
  discId: PhysicalDiscId;
  onSelectDisc: (id: PhysicalDiscId) => void;
  reducedMotion: boolean;
}

/**
 * Capítulo 2 (0:45): Escenario sticky con 1 sola capa Liquid Glass (.ios-glass-chrome),
 * 0 blur animado y pausa automática del temporizador de letras fuera de pantalla.
 */
export const LandingStageChapter: React.FC<StageChapterProps> = React.memo(
  ({ discId, onSelectDisc, reducedMotion }) => {
    const [activeMilestone, setActiveMilestone] = useState(0);
    const [lyricLine, setLyricLine] = useState(1);
    const sectionRef = useRef<HTMLElement>(null);
    const inViewRef = useRef(false);

    // Pausar el ciclo de letras preview cuando el capítulo no está en pantalla o la pestaña está oculta
    useEffect(() => {
      const el = sectionRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') {
        inViewRef.current = true;
        return;
      }
      const io = new IntersectionObserver(
        (entries) => {
          inViewRef.current = Boolean(entries[0]?.isIntersecting);
        },
        { rootMargin: '40px' }
      );
      io.observe(el);
      return () => io.disconnect();
    }, []);

    useEffect(() => {
      if (activeMilestone !== 1 || reducedMotion) return;
      const timer = window.setInterval(() => {
        if (!inViewRef.current || document.hidden) return;
        setLyricLine((prev) => (prev + 1) % PREVIEW_LYRICS.length);
      }, 2600);
      return () => window.clearInterval(timer);
    }, [activeMilestone, reducedMotion]);

    const activeDisc = PHYSICAL_DISCS.find((d) => d.id === discId) || PHYSICAL_DISCS[0];

    return (
      <section
        id="escenario"
        ref={sectionRef}
        className="scroll-mt-24 py-16 sm:py-24 border-t border-white/[0.08]"
      >
        <div className="mb-10 max-w-[58ch]">
          <h2 className="font-aesthetic text-[clamp(1.85rem,3.3vw,2.65rem)] font-bold tracking-[-0.028em] leading-[1.1] text-[#F2F4F8]">
            Un escenario que cambia con lo que escuchas
          </h2>
          <p className="mt-3 font-editorial-serif italic text-[19px] leading-[1.68] text-[#F2F4F8]/72">
            Alterna entre formatos físicos de disco, letras sincronizadas y vídeo cuadrado sin
            perder el segundo actual de la canción.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Columna izquierda: 3 pasos seleccionables (objetivos claros, sin tarjetas clónicas) */}
          <div className="lg:col-span-5 flex flex-col divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {STAGE_MILESTONES.map((step) => {
              const isCurrent = activeMilestone === step.index;
              return (
                <button
                  key={step.index}
                  type="button"
                  onClick={() => setActiveMilestone(step.index)}
                  aria-pressed={isCurrent}
                  className={`w-full text-left py-6 px-3 sm:px-4 transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF] ${
                    isCurrent ? 'bg-white/[0.045]' : 'hover:bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-baseline gap-3">
                    <span
                      className={`font-mono tabular-nums text-[12px] shrink-0 ${
                        isCurrent ? 'text-[#5BA8FF]' : 'text-white/60'
                      }`}
                    >
                      {step.timecode}
                    </span>
                    <h3
                      className={`font-aesthetic text-[19px] sm:text-[21px] font-bold tracking-[-0.02em] leading-snug ${
                        isCurrent ? 'text-[#F2F4F8]' : 'text-white/65'
                      }`}
                    >
                      {step.title}
                    </h3>
                  </div>
                  <p
                    className={`mt-2.5 pl-[44px] font-editorial-serif text-[16.5px] leading-[1.66] max-w-[46ch] ${
                      isCurrent ? 'text-[#F2F4F8]/80' : 'text-white/50'
                    }`}
                  >
                    {step.body}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Columna derecha: Escenario sticky con 1 sola capa Liquid Glass */}
          <div className="lg:col-span-7 lg:sticky lg:top-24">
            <div className="ios-glass-chrome rounded-[28px] border border-white/[0.12] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-[#F2F4F8]/85">
                  {activeMilestone === 0
                    ? activeDisc.name
                    : activeMilestone === 1
                      ? 'Letras sincronizadas'
                      : 'Vídeo 1:1 y editor de tiempos'}
                </span>

                {/* Controles accesibles (>= 32px) sin animar width */}
                <div className="flex items-center gap-1" role="tablist" aria-label="Vistas del escenario">
                  {['Disco', 'Letras', 'Vídeo'].map((label, idx) => {
                    const active = activeMilestone === idx;
                    return (
                      <button
                        key={label}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveMilestone(idx)}
                        className={`min-h-[32px] px-3 rounded-full text-[12px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF] ${
                          active
                            ? 'ios-pill-active font-semibold'
                            : 'text-white/65 hover:text-white hover:bg-white/[0.07]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="relative min-h-[390px] sm:min-h-[430px] p-6 sm:p-9 flex flex-col items-center justify-center overflow-hidden"
                style={{
                  background: `radial-gradient(circle at 50% 44%, ${activeDisc.lightPrimary}22 0%, ${activeDisc.lightSecondary}12 42%, transparent 74%)`,
                }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {activeMilestone === 0 && (
                    <motion.div
                      key="stage-disc"
                      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: IOS_EASE.out }}
                      className="w-full"
                    >
                      <PhysicalDiscStage
                        discId={discId}
                        onSelectDisc={onSelectDisc}
                        size="stage"
                        showSelector={true}
                      />
                    </motion.div>
                  )}

                  {activeMilestone === 1 && (
                    <motion.div
                      key="stage-lyrics"
                      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: IOS_EASE.out }}
                      className="w-full max-w-[440px] flex flex-col gap-4 text-left"
                    >
                      {PREVIEW_LYRICS.map((line, i) => {
                        const isActive = i === lyricLine;
                        return (
                          <button
                            key={line.time}
                            type="button"
                            onClick={() => setLyricLine(i)}
                            className="w-full text-left flex items-baseline gap-3.5 py-1 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
                          >
                            <span
                              className={`font-mono tabular-nums text-[11.5px] shrink-0 transition-opacity duration-200 ${
                                isActive ? 'text-[#5BA8FF] opacity-100' : 'text-white/40 opacity-60'
                              }`}
                            >
                              {line.time}
                            </span>
                            <span
                              style={{
                                transform: isActive && !reducedMotion ? 'translateX(6px)' : 'translateX(0px)',
                                opacity: isActive ? 1 : 0.44,
                              }}
                              className="font-aesthetic text-[20px] sm:text-[24px] font-bold tracking-[-0.025em] leading-snug text-[#F2F4F8] transition-[transform,opacity] duration-200"
                            >
                              {line.text}
                            </span>
                          </button>
                        );
                      })}
                      <p className="pt-2 text-[13px] text-white/60 leading-relaxed">
                        Pulsa cualquier verso para saltar directo a ese instante de la canción.
                      </p>
                    </motion.div>
                  )}

                  {activeMilestone === 2 && (
                    <motion.div
                      key="stage-video"
                      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: IOS_EASE.out }}
                      className="w-full max-w-[440px] flex flex-col items-center gap-5"
                    >
                      {/* Marco sin backdrop-filter anidado: usa superficie sólida estructurada */}
                      <div className="w-full aspect-video rounded-[20px] bg-[#0B0F1A] border border-white/[0.12] p-5 flex flex-col justify-between">
                        <div className="flex items-center justify-between text-[12px] text-white/65">
                          <span className="inline-flex items-center gap-2">
                            <Video className="w-4 h-4 text-[#5BA8FF]" />
                            <span>Recorte cuadrado 1:1 HD</span>
                          </span>
                          <span className="font-mono tabular-nums text-white/55">01:24 / 03:42</span>
                        </div>

                        <div className="my-auto text-center space-y-1.5">
                          <p className="font-aesthetic text-[19px] font-bold text-[#F2F4F8]">
                            Editor de letras paso a paso
                          </p>
                          <p className="font-editorial-serif italic text-[15.5px] leading-[1.6] text-white/70">
                            Marca cada verso pulsando Enter, ajusta el desfase o borra tiempos en un clic.
                          </p>
                        </div>

                        <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
                          <div className="h-full w-2/5 rounded-full bg-[#F2F4F8]" />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2 text-[12px]">
                        <span className="px-3.5 py-1.5 rounded-full ios-pill-active font-semibold inline-flex items-center gap-1.5">
                          <PenLine className="w-3.5 h-3.5" />
                          <span>Sincronizar .LRC</span>
                        </span>
                        <span className="px-3.5 py-1.5 rounded-full ios-glass-tile border border-white/[0.10] text-white/80">
                          Limpiar tiempos
                        </span>
                        <span className="px-3.5 py-1.5 rounded-full ios-glass-tile border border-white/[0.10] text-white/80">
                          Pantalla completa limpia
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

LandingStageChapter.displayName = 'LandingStageChapter';

/**
 * Capítulo 3 (1:50): YouTube y Spotify completamente separados, sin paralaje ni solapamientos en móvil.
 * Afirmaciones 100 % honestas y verificables hoy.
 */
export const LandingServicesChapter: React.FC = React.memo(() => {
  return (
    <section
      id="plataformas"
      className="scroll-mt-24 py-16 sm:py-24 border-t border-white/[0.08]"
    >
      <div className="max-w-[60ch] mb-12">
        <h2 className="font-aesthetic text-[clamp(1.85rem,3.3vw,2.65rem)] font-bold tracking-[-0.028em] leading-[1.1] text-[#F2F4F8]">
          YouTube y Spotify, cada uno en su espacio
        </h2>
        <p className="mt-3 font-editorial-serif italic text-[19px] leading-[1.68] text-[#F2F4F8]/72">
          Cuando cambias de servicio dentro de Auralis, la barra lateral y el buscador se adaptan
          para que nunca mezcles colas ni opciones.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8">
        {/* Bloque YouTube (7 cols en desktop, sin tarjetas idénticas) */}
        <article className="md:col-span-7 liquify-card rounded-[24px] p-7 sm:p-9 border border-white/[0.10] flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-[#FF453A] shrink-0">
                <YoutubeIcon className="w-5 h-5" />
              </div>
              <h3 className="font-aesthetic text-[22px] sm:text-[24px] font-bold text-[#F2F4F8] tracking-[-0.02em]">
                YouTube Music, vídeo y archivos locales
              </h3>
            </div>

            <p className="font-editorial-serif text-[17.5px] leading-[1.7] text-[#F2F4F8]/76 max-w-[54ch]">
              Empieza a escuchar al momento sin crear cuenta, o inicia sesión con Google para traer
              tus listas. Auralis combina audio, vídeo musical con pantalla completa limpia, mezclas
              automáticas según la canción que elijas y reproducción de tus propios archivos MP3,
              FLAC o WAV.
            </p>
          </div>

          <ul className="pt-5 border-t border-white/[0.08] space-y-2 text-[13.5px] text-white/75">
            <li>Funciona en modo invitado o con tu cuenta de Google en el navegador y en Windows.</li>
            <li>Cambia entre audio y vídeo conservando el segundo exacto y la cola intacta.</li>
            <li>Guarda y exporta tus listas locales sin depender de la nube.</li>
          </ul>
        </article>

        {/* Bloque Spotify (5 cols en desktop, honestidad total sobre Premium y fallback) */}
        <article className="md:col-span-5 liquify-card rounded-[24px] p-7 sm:p-9 border border-white/[0.10] flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full ios-glass-tile flex items-center justify-center text-[#34C759] shrink-0">
                <SpotifyIcon className="w-5 h-5" />
              </div>
              <h3 className="font-aesthetic text-[22px] sm:text-[24px] font-bold text-[#F2F4F8] tracking-[-0.02em]">
                Spotify conectado a tu catálogo
              </h3>
            </div>

            <p className="font-editorial-serif text-[17.5px] leading-[1.7] text-[#F2F4F8]/76 max-w-[44ch]">
              Explora tus playlists, álbumes guardados y canciones recientes con el mismo escenario
              de letras y visualizadores.
            </p>
          </div>

          <ul className="pt-5 border-t border-white/[0.08] space-y-2 text-[13.5px] text-white/75">
            <li>La reproducción nativa directa de Spotify dentro de Auralis requiere cuenta Premium en navegador de escritorio compatible con DRM.</li>
            <li>En cuentas gratuitas o entornos sin DRM, Auralis indica con claridad cuando reproduce la pista mediante equivalencia de YouTube.</li>
          </ul>
        </article>
      </div>
    </section>
  );
});

LandingServicesChapter.displayName = 'LandingServicesChapter';

interface DesktopChapterProps {
  reducedMotion: boolean;
}

/**
 * Capítulo 4 (2:35): Escritorio Windows y Mini-Barra.
 * - Elimina `motion.div layout` y el anidamiento de `backdrop-filter`.
 * - Sustituye cajas de métricas por beneficios en lenguaje cotidiano.
 */
export const LandingDesktopChapter: React.FC<DesktopChapterProps> = React.memo(({ reducedMotion }) => {
  const [miniPreset, setMiniPreset] = useState<MiniBarPresetId>('island');
  const activePreset = MINI_BAR_PRESETS.find((p) => p.id === miniPreset) || MINI_BAR_PRESETS[0];

  return (
    <section
      id="escritorio"
      className="scroll-mt-24 py-16 sm:py-24 border-t border-white/[0.08]"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <div className="lg:col-span-5 space-y-5">
          <h2 className="font-aesthetic text-[clamp(1.85rem,3.3vw,2.65rem)] font-bold tracking-[-0.028em] leading-[1.1] text-[#F2F4F8]">
            Minimiza la ventana en Windows y sigue controlando el audio
          </h2>
          <p className="font-editorial-serif italic text-[18.5px] leading-[1.68] text-[#F2F4F8]/72 max-w-[48ch]">
            Elige el tamaño de mini-barra flotante que mejor encaje en tu pantalla mientras trabajas.
          </p>

          <div
            role="radiogroup"
            aria-label="Estilos de mini-barra para Windows"
            className="pt-1 flex flex-wrap gap-2"
          >
            {MINI_BAR_PRESETS.map((preset) => {
              const selected = preset.id === miniPreset;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setMiniPreset(preset.id)}
                  className={`min-h-[36px] px-3.5 rounded-full text-[12.5px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF] ${
                    selected
                      ? 'ios-pill-active font-semibold'
                      : 'ios-glass-tile text-white/78 hover:text-white border border-white/[0.10]'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>

          <p className="text-[14px] leading-relaxed text-white/65 max-w-[44ch]">
            {activePreset.desc}
          </p>
        </div>

        {/* Marco exterior `.liquify-card` (sin backdrop-filter) → solo la cápsula flotante usa `.ios-glass-chrome` */}
        <div className="lg:col-span-7 liquify-card rounded-[28px] p-6 sm:p-9 border border-white/[0.10] flex flex-col gap-8">
          <div
            className="w-full min-h-[136px] rounded-[20px] bg-[#090C15] border border-white/[0.08] px-4 flex items-center justify-center"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(232,155,84,0.16) 0%, rgba(9,12,21,0.96) 72%)',
            }}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activePreset.id}
                initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.18, ease: IOS_EASE.out }}
                className={`w-full ${activePreset.maxWidthClass} rounded-full ios-glass-chrome border border-white/[0.18] px-3.5 py-2.5 flex items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src="/icon-192.png"
                    alt="Portada en mini-barra"
                    width={32}
                    height={32}
                    className="w-8 h-8 rounded-full object-cover border border-white/15 shrink-0"
                  />
                  {miniPreset !== 'minimal' && (
                    <div className="min-w-0">
                      <div className="font-aesthetic text-[13px] font-bold text-[#F2F4F8] truncate">
                        Nocturno en Cristal
                      </div>
                      {miniPreset === 'editorial' && (
                        <div className="font-editorial-serif italic text-[12.5px] text-white/65 truncate">
                          Sesión Auralis
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {miniPreset !== 'minimal' && (
                    <span
                      aria-hidden="true"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white/70"
                    >
                      <SkipBack className="w-3.5 h-3.5 fill-current" />
                    </span>
                  )}
                  <span
                    aria-hidden="true"
                    className="w-8 h-8 rounded-full ios-pill-active flex items-center justify-center"
                  >
                    <Play className="w-3.5 h-3.5 fill-current translate-x-[0.5px]" />
                  </span>
                  {miniPreset !== 'minimal' && (
                    <span
                      aria-hidden="true"
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white/70"
                    >
                      <SkipForward className="w-3.5 h-3.5 fill-current" />
                    </span>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Beneficios escritos desde la persona (sin cajas de número grande + etiqueta chica) */}
          <dl className="divide-y divide-white/[0.08]">
            {DESKTOP_BENEFITS.map((item) => (
              <div key={item.title} className="py-4 first:pt-0 last:pb-0">
                <dt className="font-aesthetic text-[16px] font-bold text-[#F2F4F8]">
                  {item.title}
                </dt>
                <dd className="mt-1 font-editorial-serif text-[16.5px] leading-[1.64] text-[#F2F4F8]/72 max-w-[58ch]">
                  {item.detail}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
});

LandingDesktopChapter.displayName = 'LandingDesktopChapter';

interface DocsChapterProps {
  reducedMotion: boolean;
}

/**
 * Capítulo 5 (3:05): Guía, Atajos filtrables y Cómo funciona.
 * - `IOSSegmentedControl` amplio (sin truncado de etiquetas).
 * - Lenguaje directo sin jerga innecesaria.
 */
export const LandingDocsChapter: React.FC<DocsChapterProps> = React.memo(({ reducedMotion }) => {
  const [docsTab, setDocsTab] = useState<DocsTabId>('quickstart');
  const [shortcutFilter, setShortcutFilter] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const filteredShortcuts = useMemo(() => {
    const q = shortcutFilter.trim().toLowerCase();
    if (!q) return DOC_SHORTCUTS;
    return DOC_SHORTCUTS.filter(
      (sc) => sc.keys.toLowerCase().includes(q) || sc.action.toLowerCase().includes(q)
    );
  }, [shortcutFilter]);

  const handleCopyClone = () => {
    const cmd = `git clone ${GITHUB_REPO_URL}.git && cd Aura3d && npm install && npm run dev`;
    navigator.clipboard
      ?.writeText(cmd)
      .then(() => {
        setCopiedCmd(true);
        window.setTimeout(() => setCopiedCmd(false), 1800);
      })
      .catch(() => undefined);
  };

  return (
    <section
      id="docs"
      className="scroll-mt-24 py-16 sm:py-24 border-t border-white/[0.08]"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8">
        <div className="max-w-[52ch]">
          <h2 className="font-aesthetic text-[clamp(1.85rem,3.3vw,2.65rem)] font-bold tracking-[-0.028em] leading-[1.1] text-[#F2F4F8]">
            Cómo empezar y controlarlo con el teclado
          </h2>
          <p className="mt-2.5 font-editorial-serif italic text-[18.5px] leading-[1.65] text-[#F2F4F8]/72">
            Todo lo esencial para usar Auralis desde el primer minuto o compilarlo desde el código fuente.
          </p>
        </div>

        <div className="w-full md:w-[390px] shrink-0">
          <IOSSegmentedControl<DocsTabId>
            ariaLabel="Secciones de la guía"
            value={docsTab}
            onChange={setDocsTab}
            layoutId="landing-docs-segmented"
            options={[
              { id: 'quickstart', label: 'Inicio', icon: BookOpen },
              { id: 'shortcuts', label: 'Atajos', icon: Keyboard },
              { id: 'how', label: 'Detalles', icon: Cpu },
            ]}
          />
        </div>
      </div>

      <div className="ios-glass-sheet rounded-[28px] p-6 sm:p-8 border border-white/[0.10]">
        <AnimatePresence mode="wait" initial={false}>
          {docsTab === 'quickstart' && (
            <motion.div
              key="doc-quickstart"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: IOS_EASE.out }}
              className="grid grid-cols-1 md:grid-cols-3 gap-6 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]"
            >
              <div className="space-y-2 md:pr-5">
                <h3 className="font-aesthetic text-[17px] font-bold text-[#F2F4F8]">
                  Entra como invitado o conecta tu cuenta
                </h3>
                <p className="font-editorial-serif text-[16px] leading-[1.66] text-[#F2F4F8]/76">
                  Puedes buscar y reproducir música de YouTube o abrir archivos de tu disco al
                  instante. Si quieres tus playlists, inicia sesión con Google o Spotify.
                </p>
              </div>

              <div className="pt-5 md:pt-0 md:px-5 space-y-2">
                <h3 className="font-aesthetic text-[17px] font-bold text-[#F2F4F8]">
                  Cambia de servicio sin mezclar listas
                </h3>
                <p className="font-editorial-serif text-[16px] leading-[1.66] text-[#F2F4F8]/76">
                  Usa el selector superior para alternar entre YouTube y Spotify. Cada servicio
                  mantiene su propia cola, historial y buscador separados.
                </p>
              </div>

              <div className="pt-5 md:pt-0 md:pl-5 space-y-2">
                <h3 className="font-aesthetic text-[17px] font-bold text-[#F2F4F8]">
                  Elige tu escenario visual
                </h3>
                <p className="font-editorial-serif text-[16px] leading-[1.66] text-[#F2F4F8]/76">
                  Pulsa <kbd className="font-mono text-[12px] px-1.5 py-0.5 rounded bg-white/[0.08] text-white">V</kbd>{' '}
                  para cambiar entre disco, letras y Cover Flow, o{' '}
                  <kbd className="font-mono text-[12px] px-1.5 py-0.5 rounded bg-white/[0.08] text-white">W</kbd>{' '}
                  para cambiar el formato físico del disco.
                </p>
              </div>
            </motion.div>
          )}

          {docsTab === 'shortcuts' && (
            <motion.div
              key="doc-shortcuts"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: IOS_EASE.out }}
              className="space-y-5"
            >
              <div className="relative max-w-xs">
                <Search className="w-4 h-4 text-white/45 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={shortcutFilter}
                  onChange={(e) => setShortcutFilter(e.target.value)}
                  aria-label="Filtrar atajos de teclado"
                  placeholder="Filtrar atajo o acción…"
                  className="w-full h-10 pl-10 pr-3.5 rounded-full bg-white/[0.06] border border-white/[0.12] text-[13px] text-[#F2F4F8] placeholder-white/45 focus:outline-none focus:border-[#5BA8FF]"
                />
              </div>

              {filteredShortcuts.length === 0 ? (
                <p className="text-[14px] text-white/60 py-4">
                  No hay atajos que coincidan con «{shortcutFilter}».
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 divide-y divide-white/[0.07]">
                  {filteredShortcuts.map((sc) => (
                    <div key={sc.keys} className="py-3 flex items-center justify-between gap-4">
                      <span className="text-[14px] text-[#F2F4F8]/82">{sc.action}</span>
                      <kbd className="px-2.5 py-1 rounded-[10px] bg-white/[0.07] border border-white/[0.12] font-mono tabular-nums text-[11.5px] text-[#F2F4F8] shrink-0">
                        {sc.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {docsTab === 'how' && (
            <motion.div
              key="doc-how"
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: IOS_EASE.out }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-7">
                <div className="space-y-2">
                  <h3 className="font-aesthetic text-[17px] font-bold text-[#F2F4F8]">
                    Privacidad y sesiones locales
                  </h3>
                  <p className="font-editorial-serif text-[16.5px] leading-[1.68] text-[#F2F4F8]/76 max-w-[52ch]">
                    El inicio de sesión con Google y Spotify usa un puente ligero sin base de datos.
                    Tus sesiones se guardan cifradas en tu propio equipo y puedes cerrarlas o
                    revocar el acceso cuando quieras.
                  </p>
                </div>

                <div className="space-y-2">
                  <h3 className="font-aesthetic text-[17px] font-bold text-[#F2F4F8]">
                    Código abierto en GitHub
                  </h3>
                  <p className="font-editorial-serif text-[16.5px] leading-[1.68] text-[#F2F4F8]/76 max-w-[52ch]">
                    Auralis está construido con React, TypeScript y Electron para Windows, junto a
                    un servidor local para consultar letras sincronizadas y gestionar tu biblioteca
                    sin enviar tus archivos fuera de tu ordenador.
                  </p>
                </div>
              </div>

              <div className="rounded-[16px] bg-white/[0.04] border border-white/[0.10] px-4 py-3 flex items-center justify-between gap-3">
                <code className="font-mono text-[12px] text-[#F2F4F8]/85 overflow-x-auto whitespace-nowrap">
                  git clone {GITHUB_REPO_URL}.git &amp;&amp; cd Aura3d &amp;&amp; npm install &amp;&amp; npm run dev
                </code>
                <button
                  type="button"
                  onClick={handleCopyClone}
                  className="min-h-[34px] px-3.5 rounded-full ios-glass-tile border border-white/[0.12] text-[12px] font-medium text-white/85 hover:text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF]"
                >
                  {copiedCmd ? (
                    <Check className="w-3.5 h-3.5 text-[#34c759]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCmd ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
});

LandingDocsChapter.displayName = 'LandingDocsChapter';
