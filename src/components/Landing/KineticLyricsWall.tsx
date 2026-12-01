import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { IOS_SPRING } from '../../motion/iosSprings';
import type { LandingDisc } from './landingData';

type LyricVoice = 'bold' | 'editorial' | 'mono';

interface KineticLyricsWallProps {
  focusedDisc: LandingDisc;
  isPlaying: boolean;
}

/**
 * Acto 3 — Muro Cinético de Letras en Negrita (Full-Bleed, sin cajas)
 *
 * Muestra las estrofas del disco seleccionado a gran escala tipográfica sobre una
 * bruma cromática sutil. El visitante puede pulsar cualquier verso o cambiar el
 * registro tipográfico en vivo.
 */
export const KineticLyricsWall: React.FC<KineticLyricsWallProps> = ({ focusedDisc, isPlaying }) => {
  const [voice, setVoice] = useState<LyricVoice>('bold');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    setActiveIdx(0);
  }, [focusedDisc.id]);

  useEffect(() => {
    if (!isPlaying) return;
    const ms = Math.round((60 / focusedDisc.bpm) * 1000 * 4); // 1 compás
    const id = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % focusedDisc.demoLyrics.length);
    }, Math.max(2200, ms));
    return () => window.clearInterval(id);
  }, [isPlaying, focusedDisc.bpm, focusedDisc.demoLyrics.length]);

  const fontClass =
    voice === 'bold'
      ? 'font-aesthetic tracking-[-0.035em]'
      : voice === 'editorial'
      ? 'font-editorial-serif italic font-semibold tracking-[-0.01em]'
      : 'font-mono font-bold tracking-[-0.02em]';

  return (
    <section
      id="letras"
      className="relative w-full py-28 sm:py-36 px-6 md:px-12 overflow-hidden"
    >
      {/* Bruma atmosférica sutil tintada por el disco activo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35 transition-colors duration-700"
        style={{
          background: `radial-gradient(ellipse 72% 55% at 50% 50%, ${focusedDisc.accent}2c 0%, ${focusedDisc.secondary}18 48%, transparent 78%)`,
        }}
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
                    className="absolute inset-0 rounded-full bg-white"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Versos full-bleed en negrita (clicables) */}
        <div className="flex flex-col gap-5 sm:gap-7 py-2">
          {focusedDisc.demoLyrics.map((line, i) => {
            const active = i === activeIdx;
            return (
              <button
                key={`${focusedDisc.id}-${i}`}
                type="button"
                onClick={() => setActiveIdx(i)}
                style={{ fontSize: 'clamp(28px, 5vw, 64px)' }}
                className={`text-left leading-[1.06] cursor-pointer transition-[opacity,transform,color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] origin-left ${fontClass} ${
                  active
                    ? 'text-white opacity-100 scale-[1.01]'
                    : 'text-white/30 hover:text-white/62 scale-100'
                }`}
              >
                {line}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 font-mono text-[12px] text-white/55 tabular-nums">
          <span>{focusedDisc.title} · {focusedDisc.bpm} BPM</span>
          <span>Motor LRC + Kawarp Word-Sync · Clic en cualquier verso</span>
        </div>
      </div>
    </section>
  );
};

export default KineticLyricsWall;
