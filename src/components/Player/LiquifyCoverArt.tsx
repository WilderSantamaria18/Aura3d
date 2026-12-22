import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Music } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAestheticStore, type LiquifyCoverAnim } from '../../stores/aestheticStore';
import { getFallbackCoverUrl } from '../../utils/coverUrlUpgrade';
import { CrossfadeCover } from './CrossfadeCover';

export interface LiquifyCoverArtProps {
  trackKey: string;
  coverUrl?: string | null;
  youtubeId?: string | null;
  alt?: string;
  isPlaying?: boolean;
  /** Permite activar/desactivar el modo vinilo para esta instancia (por defecto sigue la preferencia global) */
  allowVinyl?: boolean;
  /** Muestra el brazo fonocaptor SVG cuando el modo vinilo está activo (ideal para carátulas medianas/grandes) */
  showTonearm?: boolean;
  /** Sobrescribe la animación de transición de carátula si se especifica */
  animOverride?: LiquifyCoverAnim;
  /** Radio de borde cuando no está en modo vinilo */
  roundedClass?: string;
  className?: string;
  iconSizeClass?: string;
}

const TonearmSvg: React.FC<{ isPlaying: boolean }> = React.memo(({ isPlaying }) => (
  <svg
    viewBox="0 0 100 100"
    aria-hidden="true"
    className={`liquify-tonearm ${isPlaying ? 'is-playing' : ''}`}
  >
    <defs>
      <linearGradient id="lq-ta-alu" x1="0" x2="1">
        <stop offset="0" stopColor="#5b5e64" />
        <stop offset=".22" stopColor="#c9cbd0" />
        <stop offset=".42" stopColor="#ffffff" />
        <stop offset=".62" stopColor="#b4b6bc" />
        <stop offset="1" stopColor="#4f5258" />
      </linearGradient>
      <linearGradient id="lq-ta-gph" x1="0" x2="1">
        <stop offset="0" stopColor="#101114" />
        <stop offset=".35" stopColor="#4a4c53" />
        <stop offset=".55" stopColor="#2a2b31" />
        <stop offset="1" stopColor="#0c0d0f" />
      </linearGradient>
      <linearGradient id="lq-ta-disc" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f7f7f9" />
        <stop offset=".5" stopColor="#9a9da3" />
        <stop offset="1" stopColor="#e2e3e7" />
      </linearGradient>
      <radialGradient id="lq-ta-base" cx=".4" cy=".35" r=".75">
        <stop offset="0" stopColor="#34363c" />
        <stop offset="1" stopColor="#0e0f12" />
      </radialGradient>
    </defs>
    <circle cx="86" cy="14" r="10" fill="url(#lq-ta-base)" stroke="rgba(255,255,255,.16)" strokeWidth=".5" />
    <circle cx="86" cy="14" r="7.6" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth=".5" />
    <g transform="rotate(13.1 86 14)">
      <rect x="82.3" y="1.6" width="7.4" height="8" rx="1.3" fill="url(#lq-ta-gph)" />
      <rect x="82.3" y="4.2" width="7.4" height=".45" fill="rgba(255,255,255,.22)" />
      <rect x="82.3" y="6.6" width="7.4" height=".45" fill="rgba(255,255,255,.22)" />
      <rect x="84.9" y="8.8" width="2.2" height="4" fill="url(#lq-ta-alu)" />
      <path d="M84.6 15.5h2.8l-.5 47.2h-1.8z" fill="url(#lq-ta-alu)" />
      <g transform="rotate(16 86 62)">
        <path d="M84.1 61.4h3.8l.5 9.4h-4.8z" fill="url(#lq-ta-alu)" />
        <rect x="88.1" y="63.2" width="4.4" height="1.1" rx=".55" fill="url(#lq-ta-alu)" />
        <rect x="84" y="69.4" width="4" height="3.6" rx=".7" fill="url(#lq-ta-gph)" />
        <rect x="84.4" y="69.7" width="3.2" height=".35" fill="rgba(255,255,255,.18)" />
        <rect x="85.6" y="72.9" width=".8" height="1" rx=".2" fill="#c8a24a" />
      </g>
    </g>
    <circle cx="86" cy="14" r="5.6" fill="url(#lq-ta-disc)" />
    <circle cx="86" cy="14" r="5.6" fill="none" stroke="rgba(0,0,0,.35)" strokeWidth=".4" />
    <circle cx="86" cy="14" r="2.6" fill="url(#lq-ta-gph)" />
    <circle cx="85.2" cy="13.2" r=".7" fill="rgba(255,255,255,.55)" />
  </svg>
));
TonearmSvg.displayName = 'TonearmSvg';

/**
 * LiquifyCoverArt — Carátula interactiva inspirada en NMWplays/Liquify.
 *
 * Combina:
 * - Modo Vinilo opcional (surcos radiales, etiqueta central reactiva al acento y Tonearm SVG metálico).
 * - Animación de cambio de pista: 3D Cover Flip con rebote amortiguado o Cover Swipe con overshoot.
 * - Bisel especular `--liquify-shadow` en `::after`.
 */
export const LiquifyCoverArt: React.FC<LiquifyCoverArtProps> = React.memo(({
  trackKey,
  coverUrl,
  youtubeId,
  alt = '',
  isPlaying = false,
  allowVinyl = true,
  showTonearm = false,
  animOverride,
  roundedClass = 'rounded-[13px]',
  className = 'w-12 h-12',
  iconSizeClass = 'w-5 h-5',
}) => {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const resolvedYoutubeId =
    youtubeId || (trackKey?.startsWith('yt_') ? trackKey.replace(/^yt_/, '') : undefined);
  const effectiveCover =
    failedKey === `${trackKey}:${coverUrl || ''}`
      ? ''
      : coverUrl ||
        (resolvedYoutubeId && resolvedYoutubeId.length === 11
          ? `https://i.ytimg.com/vi/${resolvedYoutubeId}/hqdefault.jpg`
          : '');
  const { globalVinyl, globalTonearm, globalCoverAnim } = useAestheticStore(
    useShallow((s) => ({
      globalVinyl: s.liquifyVinylMode,
      globalTonearm: s.liquifyTonearm,
      globalCoverAnim: s.liquifyCoverAnim,
    }))
  );

  const isVinyl = allowVinyl && globalVinyl;
  const anim = animOverride ?? globalCoverAnim;

  const variants = useMemo(
    () =>
      anim === 'flip'
        ? {
            initial: { rotateY: -90, opacity: 0.35 },
            animate: {
              rotateY: [-90, 9, -2.5, 0],
              opacity: 1,
              transition: { duration: 0.52, times: [0, 0.6, 0.83, 1], ease: [0.2, 0.7, 0.3, 1] as const },
            },
            exit: {
              rotateY: 90,
              opacity: 0.35,
              transition: { duration: 0.18, ease: [0.4, 0, 1, 1] as const },
            },
          }
        : anim === 'swipe'
          ? {
              initial: { x: '110%', opacity: 0.4 },
              animate: {
                x: ['110%', '-3.5%', '0%'],
                opacity: 1,
                transition: { duration: 0.48, times: [0, 0.72, 1], ease: [0.33, 0, 0.25, 1] as const },
              },
              exit: {
                x: '-110%',
                opacity: 0.3,
                transition: { duration: 0.24, ease: [0.4, 0, 0.2, 1] as const },
              },
            }
          : {
              initial: { opacity: 0.85 },
              animate: { opacity: 1, transition: { duration: 0.16 } },
              exit: { opacity: 0.85, transition: { duration: 0.12 } },
            },
    [anim]
  );

  return (
    <div
      className={`relative shrink-0 select-none ${className}`}
      style={{ perspective: 560 }}
    >
      <div
        className={`relative w-full h-full ${
          anim === 'flip' ? 'overflow-visible' : 'overflow-hidden'
        } ${isVinyl ? 'liquify-vinyl-disc' : `${roundedClass} liquify-bevel-frame aura-cover-chrome`}`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {anim !== 'flip' && anim !== 'swipe' ? (
          <div
            className={`w-full h-full overflow-hidden flex items-center justify-center bg-white/[0.06] ${
              isVinyl ? 'rounded-full' : roundedClass
            }`}
          >
            <CrossfadeCover
              src={effectiveCover}
              alt={alt}
              youtubeId={resolvedYoutubeId}
              className={`w-full h-full object-cover ${
                isVinyl ? `liquify-vinyl-art ${isPlaying ? 'is-playing' : ''}` : ''
              }`}
              fallbackIcon={<Music className={`${iconSizeClass} text-white/45`} />}
            />
          </div>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={trackKey}
              initial={variants.initial}
              animate={variants.animate}
              exit={variants.exit}
              style={{ backfaceVisibility: 'hidden', transformStyle: 'preserve-3d' }}
              className={`w-full h-full overflow-hidden flex items-center justify-center bg-white/[0.06] ${
                isVinyl ? 'rounded-full' : roundedClass
              }`}
            >
              {effectiveCover ? (
                <img
                  src={effectiveCover}
                  alt={alt}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  decoding="async"
                  onError={(e) => {
                    const img = e.currentTarget;
                    const fallback = getFallbackCoverUrl(img.src, resolvedYoutubeId);
                    if (fallback && img.dataset.fallbackApplied !== fallback) {
                      img.dataset.fallbackApplied = fallback;
                      img.src = fallback;
                    } else {
                      setFailedKey(`${trackKey}:${coverUrl || ''}`);
                    }
                  }}
                  className={`w-full h-full object-cover ${
                    isVinyl ? `liquify-vinyl-art ${isPlaying ? 'is-playing' : ''}` : ''
                  }`}
                />
              ) : (
                <Music className={`${iconSizeClass} text-white/45`} />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      {isVinyl && showTonearm && globalTonearm && <TonearmSvg isPlaying={isPlaying} />}
    </div>
  );
});

LiquifyCoverArt.displayName = 'LiquifyCoverArt';
export default LiquifyCoverArt;
