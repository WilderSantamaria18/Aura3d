import React, { useEffect, useState } from 'react';
import { MochyIcon } from './MochyIcons';
import { MochyCoverCrossfade } from './MochyCoverCrossfade';
import { useMochyStore } from './mochyStore';
import { isLetterboxedYouTubeCover, optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

export interface MochyHeroSlide {
  id: string;
  kind: 'greeting' | 'gacha' | 'regular';
  reason: string;
  title: string;
  subtitle: string;
  coverUrl?: string;
  seedCoverUrl?: string;
  seedRound?: boolean;
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

interface MochyHomeHeroProps {
  slides: MochyHeroSlide[];
  gachaCovers?: string[];
}

const AUTO_TURN_MS = 5500; // `AUTO_TURN_SECS = 5.5` en `hero.rs`

/**
 * MochyHomeHero — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/pages/hero.rs`:
 *  - Banner ambiental *full-bleed* sin marco con sangrado inferior (`BLEED_H = 84px`) disuelto sobre el panel.
 *  - Auto-avance cada `5.5 s` (pausado al pasar el puntero), flechas oficiales `arrowLeft`/`arrowRight`
 *    y modo Sorpresa / Gacha con giro rápido de carátulas antes de lanzar la pista ganadora.
 */
export const MochyHomeHero: React.FC<MochyHomeHeroProps> = React.memo(({ slides, gachaCovers = [] }) => {
  const autoAdvanceHero = useMochyStore((s) => s.autoAdvanceHero);
  const [heroIdx, setHeroIdx] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [gachaSpinIdx, setGachaSpinIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!autoAdvanceHero || slides.length <= 1 || hovered || gachaSpinIdx !== null) return;
    const t = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % slides.length);
    }, AUTO_TURN_MS);
    return () => window.clearInterval(t);
  }, [autoAdvanceHero, slides.length, hovered, gachaSpinIdx]);

  const activeSlide = slides[heroIdx % Math.max(1, slides.length)];
  if (!activeSlide) return null;

  const displayedCover =
    activeSlide.kind === 'gacha' && gachaSpinIdx !== null && gachaCovers.length > 0
      ? gachaCovers[gachaSpinIdx % gachaCovers.length]
      : activeSlide.coverUrl;

  const coverSrc = displayedCover ? optimizeThumbnailUrl(displayedCover, 320) : '';
  const seedSrc = activeSlide.seedCoverUrl ? optimizeThumbnailUrl(activeSlide.seedCoverUrl, 72) : '';
  const needsCrop = isLetterboxedYouTubeCover(coverSrc);

  const handlePrimaryClick = () => {
    if (activeSlide.kind === 'gacha' && gachaCovers.length >= 2 && gachaSpinIdx === null) {
      let step = 0;
      setGachaSpinIdx(0);
      const timer = window.setInterval(() => {
        step += 1;
        setGachaSpinIdx(step);
        if (step >= 6) {
          window.clearInterval(timer);
          setGachaSpinIdx(null);
          activeSlide.onPrimary();
        }
      }, 75);
      return;
    }
    activeSlide.onPrimary();
  };

  return (
    <section
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative -mt-[18px] px-[24px] pt-[26px] pb-[42px] overflow-visible"
    >
      {/* Sangrado ambiental full-bleed (`BLEED_H = 84px` extendiéndose detrás del primer título) */}
      {coverSrc && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-6 -top-6 h-[320px] opacity-[0.44] blur-[46px] scale-110 transition-all duration-700"
          style={{
            backgroundImage: `url(${coverSrc})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            WebkitMaskImage:
              'linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.48) 54%, transparent 100%)',
            maskImage:
              'linear-gradient(to bottom, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.48) 54%, transparent 100%)',
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[280px] bg-gradient-to-b from-black/24 via-black/10 to-transparent"
      />

      <div key={activeSlide.id} className="relative z-10 flex items-end justify-between gap-[20px] min-h-[168px] transition-opacity duration-300">
        <div className="flex items-center gap-[22px] min-w-0 flex-1">
          {coverSrc && (
            <div
              className={`lg-surface hidden sm:flex w-[124px] h-[124px] rounded-[14px] overflow-hidden shadow-[0_18px_40px_rgba(0,0,0,0.58)] shrink-0 transition-transform duration-300 ${
                gachaSpinIdx !== null ? 'scale-[1.04]' : 'scale-100'
              }`}
            >
              <MochyCoverCrossfade
                src={coverSrc}
                alt=""
                imgClassName={needsCrop ? 'scale-[1.36]' : ''}
                className="w-full h-full"
              />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-[7px] mb-[6px]">
              {seedSrc && (
                <img
                  src={seedSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                  className={`w-[20px] h-[20px] object-cover shrink-0 ${
                    activeSlide.seedRound ? 'rounded-full' : 'rounded-[5px]'
                  }`}
                />
              )}
              <p className="text-[12px] font-semibold text-white/62 truncate">
                {activeSlide.reason}
              </p>
            </div>

            <h1 className="text-[clamp(26px,3vw,36px)] font-bold tracking-[-0.035em] text-white leading-[1.08] truncate">
              {activeSlide.title}
            </h1>
            <p className="text-[13.5px] text-white/68 mt-[7px] truncate max-w-[56ch]">
              {activeSlide.subtitle}
            </p>

            <div className="flex items-center gap-[8px] mt-[16px]">
              <button
                type="button"
                onClick={handlePrimaryClick}
                className="lg-play-pill h-[36px] px-[18px] rounded-full text-[13px] font-bold inline-flex items-center gap-[7px] active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer"
              >
                <MochyIcon
                  name={activeSlide.kind === 'gacha' ? 'sparkles' : 'play'}
                  size={13}
                  className={activeSlide.kind === 'gacha' ? '' : 'translate-x-[0.5px]'}
                />
                <span>{activeSlide.primaryLabel}</span>
              </button>

              {activeSlide.secondaryLabel && activeSlide.onSecondary && (
                <button
                  type="button"
                  onClick={activeSlide.onSecondary}
                  className="lg-surface h-[36px] px-[15px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[13px] font-semibold text-white/88 hover:text-white active:scale-[0.95] transition-[transform,background-color] duration-150 cursor-pointer"
                >
                  {activeSlide.secondaryLabel}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Controles de slide del Hero (`arrowLeft` / `arrowRight` oficiales de Mochy) */}
        {slides.length > 1 && (
          <div className="flex items-center gap-[6px] shrink-0">
            <button
              type="button"
              onClick={() => setHeroIdx((i) => (i - 1 + slides.length) % slides.length)}
              aria-label="Destacado anterior"
              className="lg-surface w-[28px] h-[28px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/75 hover:text-white active:scale-[0.92] transition-[background-color,transform] duration-150 cursor-pointer"
            >
              <MochyIcon name="arrowLeft" size={14} />
            </button>
            <div className="flex items-center gap-[5px] px-[4px]">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setHeroIdx(idx)}
                  aria-label={`Destacado ${idx + 1}`}
                  className={`h-[5px] rounded-full transition-all duration-200 cursor-pointer ${
                    idx === heroIdx % slides.length
                      ? 'w-[18px] bg-white'
                      : 'w-[5px] bg-white/30 hover:bg-white/55'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setHeroIdx((i) => (i + 1) % slides.length)}
              aria-label="Siguiente destacado"
              className="lg-surface w-[28px] h-[28px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/75 hover:text-white active:scale-[0.92] transition-[background-color,transform] duration-150 cursor-pointer"
            >
              <MochyIcon name="arrowRight" size={14} />
            </button>
          </div>
        )}
      </div>
    </section>
  );
});

MochyHomeHero.displayName = 'MochyHomeHero';
export default MochyHomeHero;
