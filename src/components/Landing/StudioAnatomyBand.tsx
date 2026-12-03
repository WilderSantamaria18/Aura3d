import React, { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, Sparkles, AlignLeft, Droplets, Layers } from 'lucide-react';
import { IOS_SPRING } from '../../motion/iosSprings';
import { STUDIO_MOODS, useAestheticStore, type EdgeLightMode } from '../../stores/aestheticStore';
import { Scene3D, motionForced, setForceMotion, systemReducedMotion } from './pro/ProParts';
import type { LandingDisc } from './landingData';

interface StudioAnatomyBandProps {
  focusedDisc: LandingDisc;
  isPlaying?: boolean;
  onEnterStudio: () => void;
}

const PREVIEW_SCENES = [
  { id: 'void', label: 'Rainbow Void', desc: 'Núcleo líquido con aura orgánica', icon: Sparkles },
  { id: 'lyrics_stage', label: 'Letras Líquidas', desc: 'Escenario editorial de letras sincronizadas', icon: AlignLeft },
  { id: 'liquid_glass', label: 'Cristal Líquido', desc: 'Escenario Liquid Glass para Spotify y YouTube', icon: Droplets },
  { id: 'flow', label: 'Cover Flow', desc: 'Portadas 3D, vinilo y Spotify en vivo', icon: Layers },
] as const;

/**
 * Acto 4 (Consola Interactiva de Personalización + Cinta Cinética ligada al Scroll)
 * + Acto 5 (Cierre Monolito con Apertura Luminosa)
 */
export const StudioAnatomyBand: React.FC<StudioAnatomyBandProps> = ({
  focusedDisc,
  onEnterStudio,
}) => {
  const studioMood = useAestheticStore((s) => s.studioMood);
  const setStudioMood = useAestheticStore((s) => s.setStudioMood);
  const edgeLightMode = useAestheticStore((s) => s.edgeLightMode);
  const setEdgeLightMode = useAestheticStore((s) => s.setEdgeLightMode);
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const toggleLivingAlbumBackdrop = useAestheticStore((s) => s.toggleLivingAlbumBackdrop);
  const reduceMotion = useReducedMotion();

  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: ribbonProgress } = useScroll({
    target: ribbonRef,
    offset: ['start end', 'end start'],
  });
  const ribbonX1 = useTransform(ribbonProgress, [0, 1], ['0%', '-18%']);
  const ribbonX2 = useTransform(ribbonProgress, [0, 1], ['-16%', '4%']);

  const finaleRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: finaleProgress } = useScroll({
    target: finaleRef,
    offset: ['start 0.9', 'center 0.5'],
  });
  const finaleScale = useTransform(finaleProgress, [0, 1], [0.9, 1]);
  const finaleY = useTransform(finaleProgress, [0, 1], [40, 0]);
  const finaleOpacity = useTransform(finaleProgress, [0, 0.85], [0.22, 1]);
  const apertureScale = useTransform(finaleProgress, [0, 1], [0.65, 1.15]);

  const activeMoodObj = STUDIO_MOODS.find((m) => m.id === studioMood) || STUDIO_MOODS[0];
  const previewPrimary = studioMood === 'cover' ? focusedDisc.accent : activeMoodObj.primary;
  const previewSecondary = studioMood === 'cover' ? focusedDisc.secondary : activeMoodObj.secondary;

  return (
    <>
      {/* ── Cinta Tipográfica Cinética en Contra-Flujo ligada al Scroll ── */}
      <div
        ref={ribbonRef}
        aria-hidden="true"
        className="w-full overflow-hidden py-10 sm:py-14 border-t border-white/[0.08] select-none pointer-events-none"
      >
        <motion.div
          style={reduceMotion ? undefined : { x: ribbonX1, willChange: 'transform' }}
          className="flex items-baseline gap-10 whitespace-nowrap font-aesthetic text-[36px] sm:text-[56px] text-white/15 tracking-[-0.03em]"
        >
          <span>RAINBOW VOID</span>
          <span className="font-editorial-serif italic text-white/25">Kawarp Líquido</span>
          <span>LETRAS LÍQUIDAS</span>
          <span className="font-editorial-serif italic text-white/25">Spotify en vivo</span>
          <span>CRISTAL LÍQUIDO</span>
          <span className="font-editorial-serif italic text-white/25">Cover Flow</span>
          <span>RAINBOW VOID</span>
        </motion.div>
        <motion.div
          style={reduceMotion ? undefined : { x: ribbonX2, willChange: 'transform' }}
          className="flex items-baseline gap-10 whitespace-nowrap font-aesthetic text-[30px] sm:text-[46px] text-white/10 tracking-[-0.03em] mt-2"
        >
          <span>EDGE LIGHT 25</span>
          <span className="font-editorial-serif italic text-white/20">iOS Liquid Glass</span>
          <span>LETRAS SINCRONIZADAS</span>
          <span className="font-editorial-serif italic text-white/20">60 / 120 FPS</span>
          <span>AUDIO ESPACIAL 8D</span>
          <span className="font-editorial-serif italic text-white/20">100% Local</span>
        </motion.div>
      </div>

      {/* ── Acto 4: Personalización Viva (Studio Moods + 4 Visualizadores, sin EQ ni cámara) ── */}
      <section id="estudio" className="relative w-full py-20 sm:py-24 px-6 md:px-12 border-t border-white/[0.08]">
        <div className="w-full max-w-[1240px] mx-auto flex flex-col gap-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Izquierda (7 cols): Consola Interactiva de Personalización en Vivo */}
            <Scene3D className="lg:col-span-7" intensity={0.9}>
              <div className="lp-instrument-frame">
                <div className="lp-instrument-header">
                  <span>PERSONALIZACIÓN EN VIVO · iOS LIQUID</span>
                  <span className="text-white/75">{activeMoodObj.label.toUpperCase()}</span>
                </div>

                <div className="p-6 sm:p-8 flex flex-col gap-6 relative overflow-hidden">
                  {/* Aura en tiempo real del mood seleccionado */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-35 transition-colors duration-700"
                    style={{
                      background: `radial-gradient(circle, ${previewPrimary}66 0%, ${previewSecondary}22 50%, transparent 72%)`,
                    }}
                  />

                  <div className="relative z-10 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                    <h3 className="font-aesthetic text-[24px] sm:text-[28px] text-white">
                      Moldea el ambiente en un toque
                    </h3>
                    <span className="font-editorial-serif italic text-[17px] text-white/65">
                      Cambia el estilo ahora mismo
                    </span>
                  </div>

                  {/* Selector interactivo real de los 6 Studio Moods */}
                  <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {STUDIO_MOODS.map((m) => {
                      const active = studioMood === m.id;
                      return (
                        <motion.button
                          key={m.id}
                          type="button"
                          whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                          transition={IOS_SPRING.snappy}
                          onClick={() => setStudioMood(m.id)}
                          className={`min-h-[52px] px-3.5 py-2.5 rounded-2xl border flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                            active
                              ? 'bg-white text-[#05080f] border-white shadow-[0_8px_22px_-6px_rgba(0,0,0,0.45)]'
                              : 'ios-glass-tile text-white/85 hover:text-white'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="w-4 h-4 rounded-full shrink-0 border border-black/25"
                            style={{
                              background:
                                m.id === 'cover'
                                  ? 'conic-gradient(#ffb340, #fb7185, #38bdf8, #34c759, #ffb340)'
                                  : `linear-gradient(135deg, ${m.primary}, ${m.secondary})`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-semibold leading-tight truncate">{m.label}</div>
                            <div className={`text-[10.5px] leading-tight mt-0.5 truncate ${active ? 'text-[#05080f]/65' : 'text-white/50'}`}>
                              {m.desc}
                            </div>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Interruptores iOS reales que afectan el escenario de inmediato */}
                  <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.08]">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={livingAlbumBackdrop}
                      onClick={toggleLivingAlbumBackdrop}
                      className="min-h-[48px] px-3.5 py-2 rounded-2xl ios-glass-tile flex items-center justify-between gap-3 cursor-pointer text-left"
                    >
                      <span className="text-[12.5px] font-semibold text-white">Fondo vivo Kawarp</span>
                      <span
                        aria-hidden="true"
                        className={`relative h-[26px] w-[44px] shrink-0 rounded-full p-[2px] transition-colors duration-200 ${
                          livingAlbumBackdrop ? 'bg-[#34c759]' : 'bg-white/[0.16]'
                        }`}
                      >
                        <span
                          className={`block h-[22px] w-[22px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ${
                            livingAlbumBackdrop ? 'translate-x-[18px]' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>

                    <div className="min-h-[48px] px-2 py-1.5 rounded-2xl bg-black/35 border border-white/[0.08] flex items-center justify-between gap-1">
                      {(
                        [
                          { id: 'perimeter25', label: '25' },
                          { id: 'orbit', label: 'Órbita' },
                          { id: 'pulse', label: 'Pulso' },
                          { id: 'off', label: 'Off' },
                        ] as { id: EdgeLightMode; label: string }[]
                      ).map((mode) => {
                        const active = edgeLightMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setEdgeLightMode(mode.id)}
                            className={`relative flex-1 h-8 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                              active ? 'text-[#05080f]' : 'text-white/60 hover:text-white'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="landing-anatomy-edge-pill"
                                transition={IOS_SPRING.snappy}
                                className="absolute inset-0 rounded-full bg-white"
                              />
                            )}
                            <span className="relative z-10">{mode.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </Scene3D>

            {/* Derecha (5 cols): Los 4 visualizadores y fuentes reales */}
            <div className="lg:col-span-5 flex flex-col gap-6 pt-2">
              <h2 className="lp-h2 text-4xl sm:text-[46px] text-white">
                Cuatro mundos visuales,{' '}
                <span className="lp-accent-emphasis">cero ruido.</span>
              </h2>
              <p className="lp-lead text-[15px]">
                Todo corre 100% local en tu navegador sobre Web Audio API y WebGL 2.0. Conecta Spotify, arrastra tus archivos o enciende la radio 24/7 con pausa automática en reposo.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                {PREVIEW_SCENES.map((sc, idx) => {
                  const Icon = sc.icon;
                  return (
                    <motion.div
                      key={sc.id}
                      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, amount: 0.4 }}
                      transition={{ ...IOS_SPRING.sheet, delay: idx * 0.06 }}
                      className="rounded-2xl ios-glass-tile p-3.5 flex items-start gap-3"
                    >
                      <div className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center shrink-0 text-white">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-white leading-tight">{sc.label}</div>
                        <div className="text-[11.5px] text-white/55 leading-snug mt-0.5">{sc.desc}</div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-white/[0.10] flex flex-wrap gap-2">
                {['Spotify Connect', 'FLAC / WAV / MP3', 'YouTube', 'Micrófono', 'Radio 24/7'].map((src) => (
                  <span
                    key={src}
                    className="px-3 py-1.5 rounded-full ios-glass-tile text-[12px] font-semibold text-white/85"
                  >
                    {src}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Ficha técnica compacta en 1 fila de 4 métricas con revelado escalonado */}
          <dl
            id="especificaciones"
            className="grid grid-cols-2 md:grid-cols-4 gap-6 pt-10 border-t border-white/[0.10]"
          >
            {[
              { k: 'Frecuencia', v: '48 kHz', d: 'Nativo 32-bit float' },
              { k: 'Escenas', v: '4 Modos', d: 'Void · Synth · Cristal · Flow' },
              { k: 'Latencia', v: '7.8 ms', d: 'Audio a fotograma' },
              { k: 'Fluidez', v: '60 / 120', d: 'FPS · Pause-on-Idle' },
            ].map((spec, idx) => (
              <motion.div
                key={spec.k}
                initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ ...IOS_SPRING.sheet, delay: idx * 0.06 }}
                className="flex flex-col"
              >
                <dt className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/50">{spec.k}</dt>
                <dd className="font-aesthetic text-[34px] sm:text-[42px] leading-tight text-white tabular-nums mt-1">
                  {spec.v}
                </dd>
                <span className="text-[13px] text-white/60 mt-1">{spec.d}</span>
              </motion.div>
            ))}
          </dl>
        </div>
      </section>

      {/* ── Acto 5: Cierre Monolito Minimalista con Apertura Luminosa Ligada al Scroll ── */}
      <section
        ref={finaleRef}
        id="descargar"
        className="relative w-full min-h-[72svh] overflow-hidden flex flex-col justify-between px-6 md:px-12 pt-24 pb-10 border-t border-white/[0.08]"
      >
        <motion.div
          aria-hidden="true"
          style={
            reduceMotion
              ? {
                  background: `radial-gradient(ellipse 60% 52% at 50% 48%, ${previewPrimary}30 0%, ${previewSecondary}18 45%, transparent 74%)`,
                }
              : {
                  scale: apertureScale,
                  background: `radial-gradient(ellipse 60% 52% at 50% 48%, ${previewPrimary}30 0%, ${previewSecondary}18 45%, transparent 74%)`,
                  willChange: 'transform',
                }
          }
          className="pointer-events-none absolute inset-0 opacity-65 transition-colors duration-700"
        />

        <motion.div
          style={
            reduceMotion
              ? undefined
              : { scale: finaleScale, y: finaleY, opacity: finaleOpacity, willChange: 'transform, opacity' }
          }
          className="relative z-10 flex-1 flex flex-col items-center justify-center text-center max-w-[760px] mx-auto"
        >
          <h2
            style={{ fontSize: 'clamp(46px, 8vw, 96px)' }}
            className="lp-h1 text-white"
          >
            Enciende{' '}
            <span className="lp-accent-emphasis">tu estudio.</span>
          </h2>
          <p className="lp-lead text-[16px] sm:text-[18px] mt-5 max-w-[44ch]">
            Abre Aura3D ahora y convierte cualquier pista en una experiencia visual líquida.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 mt-9">
            <motion.button
              type="button"
              onClick={onEnterStudio}
              whileHover={reduceMotion ? undefined : { scale: 1.035 }}
              whileTap={reduceMotion ? undefined : { scale: 0.965 }}
              transition={IOS_SPRING.snappy}
              className="lp-btn lp-btn--primary lp-btn--lg"
            >
              <span>Entrar a Aura3D</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          </div>
          <p className="font-mono text-[12px] text-white/50 mt-6">
            Pulsa <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/80">Enter</kbd> para iniciar directo · Procesamiento 100% local
          </p>
        </motion.div>

        <footer className="relative z-10 w-full max-w-[1240px] mx-auto pt-8 mt-12 border-t border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-white/55">
          <span className="font-aesthetic text-[14px] text-white/85">Aura3D © 2026</span>
          <span>Hecho para quien escucha</span>
          {systemReducedMotion() ? (
            <button
              type="button"
              className="lp-motion-toggle"
              onClick={() => {
                setForceMotion(!motionForced());
                window.location.reload();
              }}
            >
              {motionForced() ? 'Reducir animaciones' : 'Activar animaciones'}
            </button>
          ) : (
            <span className="font-mono text-[11px] uppercase tracking-[0.1em]">WebGL 2.0 · Web Audio</span>
          )}
        </footer>
      </section>
    </>
  );
};

export default StudioAnatomyBand;
