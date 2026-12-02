import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import type { LandingDisc } from './landingData';

type LyricVoice = 'bold' | 'editorial' | 'mono';

interface KineticLyricsWallProps {
  focusedDisc: LandingDisc;
  isPlaying: boolean;
}

/**
 * Acto 3 — Muro Cinético de Letras en Negrita (Scroll-Scrubbed + Word-Sweep)
 *
 * Mientras recorres la sección (si el demo está en pausa), el foco karaoke se desliza
 * verso por verso sincronizado al scroll, con riel luminoso móvil (`layoutId`) e
 * iluminación secuencial palabra por palabra sobre una bruma cromática con deriva GPU.
 */
export const KineticLyricsWall: React.FC<KineticLyricsWallProps> = ({ focusedDisc, isPlaying }) => {
  const [voice, setVoice] = useState<LyricVoice>('bold');
  const [activeIdx, setActiveIdx] = useState(0);
  const [prevDiscId, setPrevDiscId] = useState(focusedDisc.id);
  if (prevDiscId !== focusedDisc.id) {
    setPrevDiscId(focusedDisc.id);
    setActiveIdx(0);
  }
  const manualLockUntilRef = useRef(0);
  const sectionRef = useRef<HTMLElement | null>(null);
  const reduceMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start 0.72', 'end 0.32'],
  });

  const auraY = useTransform(scrollYProgress, [0, 1], ['-12%', '14%']);

  // Avance automático por compás cuando el audio demo suena
  useEffect(() => {
    if (!isPlaying) return;
    const ms = Math.round((60 / focusedDisc.bpm) * 1000 * 4);
    const id = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % focusedDisc.demoLyrics.length);
    }, Math.max(2200, ms));
    return () => window.clearInterval(id);
  }, [isPlaying, focusedDisc.bpm, focusedDisc.demoLyrics.length]);

  // Coreografía sincronizada al scroll cuando el usuario navega sin demo activo
  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    if (isPlaying || performance.now() < manualLockUntilRef.current) return;
    const count = focusedDisc.demoLyrics.length;
    if (count <= 1) return;
    const idx = Math.min(count - 1, Math.max(0, Math.floor(latest * count)));
    setActiveIdx((prev) => (prev === idx ? prev : idx));
  });

  const fontClass =
    voice === 'bold'
      ? 'font-aesthetic tracking-[-0.035em]'
      : voice === 'editorial'
      ? 'font-editorial-serif italic font-semibold tracking-[-0.01em]'
      : 'font-mono font-bold tracking-[-0.02em]';

  return (
    <section
      ref={sectionRef}
      id="letras"
      className="relative w-full py-28 sm:py-36 px-6 md:px-12 overflow-hidden"
    >
      {/* Bruma atmosférica tintada por el disco activo con deriva GPU ligada al scroll */}
      <motion.div
        aria-hidden="true"
        style={
          reduceMotion
            ? {
                background: `radial-gradient(ellipse 72% 55% at 50% 50%, ${focusedDisc.accent}2e 0%, ${focusedDisc.secondary}1a 48%, transparent 78%)`,
              }
            : {
                y: auraY,
                background: `radial-gradient(ellipse 72% 55% at 50% 50%, ${focusedDisc.accent}2e 0%, ${focusedDisc.secondary}1a 48%, transparent 78%)`,
                willChange: 'transform',
              }
        }
        className="pointer-events-none absolute inset-0 opacity-42 transition-colors duration-700"
      />

      <div className="relative z-10 w-full max-w-[1120px] mx-auto flex flex-col gap-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.10] pb-6">
          <div>
            <h2 className="lp-h2 text-3xl sm:text-4xl text-white">
              Cada palabra,{' '}
              <span className="lp-accent-emphasis">en su compás.</span>
            </h2>
          </div>

          <div
            role="group"
            aria-label="Tipografía de letras"
            className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-chrome self-start sm:self-auto"
          >
            {(
              [
                { id: 'bold', label: 'Bold' },
                { id: 'editorial', label: 'Editorial' },
                { id: 'mono', label: 'Mono' },
              ] as { id: LyricVoice; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVoice(opt.id)}
                className={`relative px-3.5 h-8 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                  voice === opt.id ? 'text-[#05080f] font-semibold' : 'text-white/65 hover:text-white'
                }`}
              >
                {voice === opt.id && (
                  <motion.span
                    layoutId="landing-lyric-voice"
                    transition={IOS_SPRING.snappy}
                    className="absolute inset-0 rounded-full bg-white shadow-[0_4px_12px_rgba(0,0,0,0.4)]"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Versos full-bleed con riel deslizante y barrido secuencial palabra por palabra */}
        <div className="flex flex-col gap-5 sm:gap-7 py-2">
          {focusedDisc.demoLyrics.map((line, i) => {
            const active = i === activeIdx;
            const words = line.split(' ');
            return (
              <button
                key={`${focusedDisc.id}-${i}`}
                type="button"
                onClick={() => {
                  manualLockUntilRef.current = performance.now() + 3200;
                  setActiveIdx(i);
                }}
                style={{ fontSize: 'clamp(28px, 5vw, 64px)' }}
                className={`relative pl-5 sm:pl-7 text-left leading-[1.06] cursor-pointer transition-[opacity,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left ${fontClass} ${
                  active
                    ? 'text-white opacity-100 scale-[1.015]'
                    : 'text-white/28 hover:text-white/62 scale-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="landing-lyric-rail"
                    transition={IOS_SPRING.snappy}
                    aria-hidden="true"
                    className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] rounded-full"
                    style={{ backgroundColor: focusedDisc.accent }}
                  />
                )}

                {active && !reduceMotion ? (
                  <span className="inline-flex flex-wrap gap-x-[0.26em]">
                    {words.map((w, wi) => (
                      <motion.span
                        key={`${focusedDisc.id}-${i}-${wi}`}
                        initial={{ opacity: 0.45, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          ...IOS_SPRING.snappy,
                          delay: wi * 0.04,
                        }}
                        className="inline-block"
                      >
                        {w}
                      </motion.span>
                    ))}
                  </span>
                ) : (
                  line
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 font-mono text-[12px] text-white/55 tabular-nums">
          <span>{focusedDisc.title} · {focusedDisc.bpm} BPM</span>
          <span>Motor LRC + Kawarp Word-Sync · Scroll o clic en cualquier verso</span>
        </div>
      </div>
    </section>
  );
};

export default KineticLyricsWall;
