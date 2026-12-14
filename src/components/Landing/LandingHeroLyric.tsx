import React from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';

const HERO_WORDS = ['Tu', 'música,', 'esculpida', 'en', 'cristal', 'líquido.'] as const;

interface LyricWordProps {
  word: string;
  index: number;
  scrollYProgress: MotionValue<number>;
}

const SynchronizedWord: React.FC<LyricWordProps> = ({ word, index, scrollYProgress }) => {
  // Las dos primeras palabras nacen ya iluminadas para lectura inmediata;
  // el resto se ilumina secuencialmente palabra por palabra al iniciar el scroll (0 → 0.11).
  const start = Math.max(0, (index - 1) * 0.022);
  const end = start + 0.026;
  const opacity = useTransform(
    scrollYProgress,
    index < 2 ? [0, 1] : [0, start, end],
    index < 2 ? [1, 1] : [0.62, 0.62, 1]
  );
  const y = useTransform(
    scrollYProgress,
    index < 2 ? [0, 1] : [0, start, end],
    index < 2 ? [0, 0] : [3, 3, 0]
  );

  return (
    <motion.span
      style={{ opacity, y }}
      className="inline-block mr-[0.26em] last:mr-0"
    >
      {word}
    </motion.span>
  );
};

interface LandingHeroLyricProps {
  scrollYProgress: MotionValue<number>;
  reducedMotion: boolean;
}

/**
 * Titular del Hero concebido como una letra sincronizada palabra por palabra.
 * - Anima únicamente `opacity` y `transform` (`translateY`) desde la fuente única `scrollYProgress`.
 * - En `prefers-reduced-motion` muestra la versión estática completa sin opacidad atenuada.
 */
export const LandingHeroLyric: React.FC<LandingHeroLyricProps> = React.memo(
  ({ scrollYProgress, reducedMotion }) => {
    return (
      <h1 className="font-aesthetic text-[clamp(2.5rem,5.4vw,4.5rem)] font-bold tracking-[-0.032em] leading-[1.04] text-[#F2F4F8] max-w-[14ch] text-balance">
        {reducedMotion ? (
          HERO_WORDS.join(' ')
        ) : (
          HERO_WORDS.map((word, idx) => (
            <SynchronizedWord
              key={word}
              word={word}
              index={idx}
              scrollYProgress={scrollYProgress}
            />
          ))
        )}
      </h1>
    );
  }
);

LandingHeroLyric.displayName = 'LandingHeroLyric';
