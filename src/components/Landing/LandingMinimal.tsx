import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  Cpu,
  Disc3,
  Download,
  ExternalLink,
  Keyboard,
  Layers,
  LayoutTemplate,
  ListMusic,
  Play,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { getAppVersion } from '../../services/desktopBridge';
import { IOSSegmentedControl } from '../UI/IOSSegmentedControl';
import { IOS_EASE, IOS_SPRING } from '../../motion/iosSprings';

type DocsTabId = 'quickstart' | 'shortcuts' | 'architecture';

const GITHUB_REPO_URL = 'https://github.com/WilderSantamaria18/Aura3d';
const GITHUB_RELEASES_URL = 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
const GITHUB_ISSUES_URL = 'https://github.com/WilderSantamaria18/Aura3d/issues';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Void & Mandala Ambiental',
    tag: '60 FPS · ADAPTATIVO',
    desc: 'Geometría óptica curada que rota con fluidez y hereda automáticamente la paleta ambiental de cada portada.',
  },
  {
    icon: Layers,
    title: 'Letras Líquidas & Video HD',
    tag: 'KARAOKE · .LRC',
    desc: 'Sincronización palabra por palabra, modo Karaoke, editor de tiempos integrado y recorte automático 1:1 en videoclips.',
  },
  {
    icon: Disc3,
    title: 'YouTube & Spotify Separados',
    tag: 'AUDIO IN-APP',
    desc: 'Entornos independientes con transición fluida, buscador propio por servicio y reproducción directa dentro de Auralis.',
  },
  {
    icon: ListMusic,
    title: 'Radio Mix & Listas Locales',
    tag: 'COLA INTELIGENTE',
    desc: 'Mix infinito oficial desde cualquier canción, listas locales exportables en JSON, historial y favoritos persistentes.',
  },
  {
    icon: LayoutTemplate,
    title: 'Escritorio Nativo & Mini-Barra',
    tag: 'OTA · <150 MB RAM',
    desc: '4 presets de barra flotante al minimizar, suspensión automática de GPU en segundo plano y actualizaciones OTA diferenciales.',
  },
  {
    icon: ShieldCheck,
    title: 'Cero Anuncios & Privacidad',
    tag: 'AD-GUARD · DPAPI',
    desc: 'Bloqueador de anuncios activo por defecto, SponsorBlock integrado y tokens cifrados localmente sin rastreadores.',
  },
] as const;

const DOC_SHORTCUTS = [
  { keys: 'Espacio / K', action: 'Reproducir o pausar pista actual' },
  { keys: 'N / P', action: 'Siguiente o anterior canción en la cola' },
  { keys: '← / →', action: 'Retroceder o avanzar 5 segundos' },
  { keys: 'J / .', action: 'Retroceder o avanzar 10 segundos' },
  { keys: '0 – 9', action: 'Saltar al 0% – 90% de la canción' },
  { keys: '↑ / ↓ · M', action: 'Subir/bajar volumen (±5%) y silenciar' },
  { keys: 'V / W', action: 'Cambiar visualizador y geometría del Void' },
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

/**
 * LandingMinimal — Página informativa oficial, documentación rápida y portal de descarga de Auralis Studio.
 *
 * Optimizada al máximo (0 canvases WebGL ni bucles RAF en reposo) respetando estrictamente
 * las superficies Liquid Glass de `docs/DESING_RULES.md`. Se muestra una sola vez al instalar
 * y puede abrirse bajo demanda desde Ajustes → Info de Auralis.
 */
export const LandingMinimal: React.FC = () => {
  const setHasStarted = usePlayerStore((s) => s.setHasStarted);
  const setIsTransitioning = usePlayerStore((s) => s.setIsTransitioning);
  const { unlockAudio } = useAudioPlayerActions();

  const [isLeaving, setIsLeaving] = useState(false);
  const [docsTab, setDocsTab] = useState<DocsTabId>('quickstart');
  const appVersion = getAppVersion();

  const handleEnter = useCallback(() => {
    if (isLeaving) return;
    setIsLeaving(true);
    setIsTransitioning(true);
    unlockAudio();
    window.setTimeout(() => {
      setHasStarted(true);
      setIsTransitioning(false);
    }, 320);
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
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="relative w-full min-h-[100dvh] bg-[#04060d] text-white overflow-x-clip selection:bg-white/20 selection:text-white">
      {/* Iluminación óptica sutil estática (0 coste GPU por frame) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 45% at 50% -6%, rgba(148, 197, 255, 0.14) 0%, rgba(20, 28, 48, 0.08) 45%, transparent 78%)',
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
              { id: 'funciones', label: 'Características' },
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
          className="pt-14 sm:pt-20 pb-16 sm:pb-24 flex flex-col items-center text-center"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={IOS_SPRING.island}
            className="relative mb-7"
          >
            <div
              aria-hidden="true"
              className="absolute -inset-5 rounded-[34px] opacity-40 blur-2xl pointer-events-none"
              style={{
                background:
                  'radial-gradient(circle, rgba(165, 210, 255, 0.45) 0%, transparent 72%)',
              }}
            />
            <img
              src="/icon-512.png"
              alt="Logotipo oficial de Auralis Studio"
              className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-[26px] border border-white/20 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] object-cover"
            />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: IOS_EASE.out }}
            className="max-w-2xl space-y-4"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full liquify-card border border-white/[0.10] text-[11px] font-mono text-white/75">
              <span>Auralis Studio v{appVersion}</span>
              <span className="text-white/25">·</span>
              <span>Windows Desktop &amp; Web</span>
              <span className="text-white/25">·</span>
              <span>Open Source</span>
            </div>

            <h1 className="font-aesthetic text-4xl sm:text-6xl font-bold tracking-[-0.035em] leading-[1.04] text-white">
              Tu música, esculpida en cristal líquido.
            </h1>

            <p className="font-editorial-serif italic text-lg sm:text-[22px] text-white/68 leading-relaxed max-w-xl mx-auto">
              Reproductor de escritorio y estudio visual para YouTube y Spotify con letras sincronizadas,
              audio espacial, cero anuncios y consumo mínimo de memoria.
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
              <span>Descargar .exe (Windows)</span>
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

          {/* Métricas técnicas limpias */}
          <div className="mt-12 grid grid-cols-2 sm:grid-cols-4 gap-2.5 w-full max-w-2xl">
            {[
              { value: '60 FPS', label: 'Void & Letras GPU' },
              { value: '0 Ads', label: 'Ad-Guard por defecto' },
              { value: 'OTA', label: 'Actualizaciones auto' },
              { value: '100%', label: 'Gratis y Open Source' },
            ].map((stat) => (
              <div
                key={stat.label}
                className="liquify-card rounded-[20px] px-4 py-3 text-center"
              >
                <div className="font-mono tabular-nums text-base sm:text-lg font-bold text-white">
                  {stat.value}
                </div>
                <div className="text-[11px] text-white/52 mt-0.5">{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* ── 3. Características (Bento Grid Liquid Glass 2×3) ── */}
        <section id="funciones" className="py-12 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/45">
                Diseñado con precisión
              </p>
              <h2 className="font-aesthetic text-2xl sm:text-3xl font-bold text-white tracking-[-0.025em] mt-1">
                Todo lo que necesitas, sin distracciones
              </h2>
            </div>
            <p className="font-editorial-serif italic text-[15px] text-white/58">
              Arquitectura modular y superficies Apple Liquid Glass
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="liquify-card rounded-[24px] p-5 flex flex-col justify-between gap-4 border border-white/[0.09] hover:border-white/[0.18] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-10 h-10 rounded-2xl bg-white/[0.06] border border-white/[0.11] flex items-center justify-center text-white/90">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.12em] px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.08] text-white/60">
                      {feat.tag}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-aesthetic text-[16px] font-semibold text-white leading-snug">
                      {feat.title}
                    </h3>
                    <p className="text-[13px] text-white/62 leading-relaxed">{feat.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── 4. Documentación Integrada (Docs) ── */}
        <section id="docs" className="py-12 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/45 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Documentación Oficial</span>
              </p>
              <h2 className="font-aesthetic text-2xl sm:text-3xl font-bold text-white tracking-[-0.025em] mt-1">
                Guía rápida, atajos y arquitectura
              </h2>
            </div>

            <div className="w-full sm:w-auto sm:min-w-[340px]">
              <IOSSegmentedControl
                options={[
                  { id: 'quickstart' as const, label: 'Inicio Rápido', icon: Terminal },
                  { id: 'shortcuts' as const, label: 'Atajos', icon: Keyboard },
                  { id: 'architecture' as const, label: 'Arquitectura', icon: Cpu },
                ]}
                value={docsTab}
                onChange={setDocsTab}
                layoutId="landing-docs-tabs"
                ariaLabel="Secciones de documentación"
                className="w-full"
              />
            </div>
          </div>

          <div className="ios-glass-sheet rounded-[28px] p-5 sm:p-7 border border-white/[0.12]">
            {docsTab === 'quickstart' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="liquify-card rounded-[20px] p-4 space-y-2">
                  <span className="font-mono text-[11px] text-white/50">01 · INSTALACIÓN</span>
                  <h3 className="font-aesthetic text-[15px] font-semibold text-white">
                    Descarga e instala en Windows
                  </h3>
                  <p className="text-[12.5px] text-white/65 leading-relaxed">
                    Descarga el instalador <code className="font-mono text-white/90">.exe</code> desde
                    GitHub Releases. Se instala en segundos sin requisitos adicionales y recibe
                    actualizaciones automáticas OTA.
                  </p>
                </div>

                <div className="liquify-card rounded-[20px] p-4 space-y-2">
                  <span className="font-mono text-[11px] text-white/50">02 · CUENTAS O INVITADO</span>
                  <h3 className="font-aesthetic text-[15px] font-semibold text-white">
                    YouTube libre o Spotify conectado
                  </h3>
                  <p className="text-[12.5px] text-white/65 leading-relaxed">
                    Puedes entrar como invitado usando YouTube gratis, o conectar tu cuenta de Google o
                    Spotify para sincronizar playlists. Usa el botón superior para cambiar de entorno con
                    transición fluida.
                  </p>
                </div>

                <div className="liquify-card rounded-[20px] p-4 space-y-2">
                  <span className="font-mono text-[11px] text-white/50">03 · PERSONALIZACIÓN</span>
                  <h3 className="font-aesthetic text-[15px] font-semibold text-white">
                    Barra flotante, OLED y GPU Eco
                  </h3>
                  <p className="text-[12.5px] text-white/65 leading-relaxed">
                    Desde <strong>Ajustes</strong> elige tu perfil de cristal (Rendimiento, Equilibrado o
                    Calidad), activa Negro Puro OLED y selecciona uno de los 4 diseños de barra flotante al
                    minimizar.
                  </p>
                </div>
              </div>
            )}

            {docsTab === 'shortcuts' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {DOC_SHORTCUTS.map((item) => (
                  <div
                    key={item.keys}
                    className="liquify-card rounded-[16px] px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <span className="text-[12.5px] text-white/82">{item.action}</span>
                    <kbd className="px-2.5 py-1 rounded-lg bg-white/[0.08] border border-white/[0.14] font-mono text-[11px] text-white shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            )}

            {docsTab === 'architecture' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="liquify-card rounded-[20px] p-4 space-y-2">
                    <h3 className="font-aesthetic text-[14.5px] font-semibold text-white">
                      Stack Tecnológico
                    </h3>
                    <ul className="text-[12.5px] text-white/68 space-y-1.5 list-disc list-inside">
                      <li>
                        <strong>Frontend:</strong> React 19, TypeScript, Tailwind CSS, Framer Motion y Zustand.
                      </li>
                      <li>
                        <strong>Motor de Audio:</strong> Web Audio API DSP (EQ 10 bandas, ReplayGain, audio 3D).
                      </li>
                      <li>
                        <strong>Escritorio:</strong> Electron con backend local embebido, bóveda DPAPI y OTA.
                      </li>
                      <li>
                        <strong>Auth Serverless:</strong> Cloudflare Worker seguro para OAuth 2.0 (Google / Spotify).
                      </li>
                    </ul>
                  </div>

                  <div className="liquify-card rounded-[20px] p-4 space-y-3 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <h3 className="font-aesthetic text-[14.5px] font-semibold text-white">
                        Código Abierto y Transparencia
                      </h3>
                      <p className="text-[12.5px] text-white/68 leading-relaxed">
                        El código fuente completo es auditable en GitHub. Auralis no recolecta telemetría
                        personal ni almacena tus credenciales en servidores externos.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={GITHUB_REPO_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3.5 rounded-full ios-glass-tile text-[11.5px] font-semibold text-white/88 hover:text-white inline-flex items-center gap-1.5"
                      >
                        <GithubGlyph className="w-3.5 h-3.5" />
                        <span>Código Fuente</span>
                        <ExternalLink className="w-3 h-3 opacity-60" />
                      </a>
                      <a
                        href="/privacy.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3.5 rounded-full ios-glass-tile text-[11.5px] font-semibold text-white/80 hover:text-white inline-flex items-center gap-1.5"
                      >
                        <span>Privacidad</span>
                      </a>
                      <a
                        href="/terms.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3.5 rounded-full ios-glass-tile text-[11.5px] font-semibold text-white/80 hover:text-white inline-flex items-center gap-1.5"
                      >
                        <span>Términos</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ── 5. Banner de Descarga & Cierre ── */}
        <section id="descarga" className="pt-8">
          <div className="ios-glass-chrome rounded-[28px] p-7 sm:p-10 border border-white/[0.14] flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center md:text-left">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/50">
                Listo para escuchar
              </p>
              <h2 className="font-aesthetic text-2xl sm:text-3xl font-bold text-white tracking-[-0.025em]">
                Empieza ahora en tu navegador o escritorio
              </h2>
              <p className="font-editorial-serif italic text-[15px] text-white/65">
                Actualizaciones automáticas desde GitHub Releases · Sin perder tus playlists ni ajustes.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleEnter}
                className="h-11 px-6 rounded-full ios-pill-active ios-press text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Abrir Auralis</span>
              </button>
              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="h-11 px-5 rounded-full ios-glass-tile ios-press border border-white/[0.14] text-[13px] font-semibold text-white/90 hover:text-white inline-flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Instalador Windows</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* ── 6. Footer Profesional ── */}
      <footer className="relative z-10 border-t border-white/[0.08] py-8 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-[12px] text-white/52">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon-192.png"
              alt=""
              className="w-6 h-6 rounded-md border border-white/15 object-cover"
            />
            <span className="font-aesthetic font-semibold text-white/85">Auralis Studio</span>
            <span className="font-mono text-[11px] text-white/40">v{appVersion}</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors inline-flex items-center gap-1.5"
            >
              <GithubGlyph className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Releases (.exe)
            </a>
            <a
              href={GITHUB_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Reportar bug
            </a>
            <a
              href="/privacy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Privacidad
            </a>
            <a
              href="/terms.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white transition-colors"
            >
              Condiciones
            </a>
          </div>
        </div>
      </footer>

      {/* Fundido limpio al entrar a Auralis */}
      <AnimatePresence>
        {isLeaving && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28 }}
            className="fixed inset-0 z-[100] bg-[#04060d] pointer-events-none"
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default LandingMinimal;
