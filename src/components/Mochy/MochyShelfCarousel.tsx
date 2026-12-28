import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MochyIcon } from './MochyIcons';
import { optimizeThumbnailUrl } from '../../utils/coverUrlUpgrade';

interface MochyShelfCarouselProps {
  title: string;
  label?: string;
  /** Miniatura semilla opcional (`HEADER_COVER = 30px` en `shelves.rs`) junto al título. */
  seedCoverUrl?: string;
  seedRound?: boolean;
  onViewAll?: () => void;
  viewAllLabel?: string;
  children: React.ReactNode;
}

/**
 * MochyShelfCarousel — Estantería horizontal estilo `shelves.rs` sin barras de desplazamiento:
 *  - Oculta por completo el scrollbar horizontal (`.no-scrollbar`).
 *  - Botones circulares Izquierda / Derecha (`arrowLeft` / `arrowRight` de Mochy) que deslizan
 *    suavemente al siguiente bloque y se atenúan automáticamente en los extremos.
 *  - Botón «Ver todo» (`chevron` oficial de Mochy) y soporte para miniatura semilla `30×30 px`.
 */
export const MochyShelfCarousel: React.FC<MochyShelfCarouselProps> = React.memo(
  ({
    title,
    label,
    seedCoverUrl,
    seedRound = false,
    onViewAll,
    viewAllLabel = 'Ver todo',
    children,
  }) => {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const [canPrev, setCanPrev] = useState(false);
    const [canNext, setCanNext] = useState(false);

    const syncScrollState = useCallback(() => {
      const el = scrollerRef.current;
      if (!el) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      setCanPrev(el.scrollLeft > 8);
      setCanNext(maxScroll > 8 && el.scrollLeft < maxScroll - 8);
    }, []);

    useEffect(() => {
      const el = scrollerRef.current;
      if (!el) return;
      syncScrollState();
      const ro = new ResizeObserver(syncScrollState);
      ro.observe(el);
      return () => ro.disconnect();
    }, [syncScrollState, children]);

    const slideBy = useCallback((direction: -1 | 1) => {
      const el = scrollerRef.current;
      if (!el) return;
      const step = Math.max(260, Math.round(el.clientWidth * 0.82));
      el.scrollBy({ left: direction * step, behavior: 'smooth' });
    }, []);

    const seedSrc = seedCoverUrl ? optimizeThumbnailUrl(seedCoverUrl, 96) : '';

    return (
      <section className="w-full">
        {/* Cabecera `shelves.rs` + botones de navegación sin scrollbar */}
        <div className="px-[24px] mb-[10px] flex items-end justify-between gap-[12px]">
          <div
            role={onViewAll ? 'button' : undefined}
            tabIndex={onViewAll ? 0 : undefined}
            onClick={onViewAll}
            onKeyDown={(e) => {
              if (onViewAll && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onViewAll();
              }
            }}
            className={`inline-flex items-center gap-[9px] py-[4px] px-[10px] -ml-[10px] rounded-[10px] min-w-0 transition-colors ${
              onViewAll ? 'hover:bg-[var(--lg-surface-hover)] cursor-pointer group' : ''
            }`}
          >
            {seedSrc && (
              <img
                src={seedSrc}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className={`w-[30px] h-[30px] object-cover shrink-0 bg-white/[0.08] ${
                  seedRound ? 'rounded-full' : 'rounded-[6px]'
                }`}
              />
            )}
            <div className="min-w-0">
              {label && (
                <p className="text-[11px] font-semibold text-white/45 leading-tight truncate">
                  {label}
                </p>
              )}
              <h2 className="text-[19px] font-bold tracking-[-0.015em] text-white/92 group-hover:text-white leading-[1.2] truncate">
                {title}
              </h2>
            </div>
            {onViewAll && (
              <MochyIcon
                name="chevron"
                size={15}
                className="text-white/50 group-hover:text-white shrink-0 transition-colors"
              />
            )}
          </div>

          {/* Controles derechos: «Ver todo» + botones deslizantes Izquierda / Derecha */}
          <div className="flex items-center gap-[6px] shrink-0">
            {onViewAll && (
              <button
                type="button"
                onClick={onViewAll}
                className="lg-surface h-[28px] px-[11px] rounded-full hover:bg-[var(--lg-surface-hover)] text-[12px] font-semibold text-white/78 hover:text-white inline-flex items-center gap-[4px] active:scale-[0.96] transition-[background-color,color,transform] duration-150 cursor-pointer"
              >
                <span>{viewAllLabel}</span>
              </button>
            )}

            {(canPrev || canNext) && (
              <div className="flex items-center gap-[4px]">
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => slideBy(-1)}
                  aria-label={`Deslizar ${title} hacia la izquierda`}
                  className="lg-surface w-[28px] h-[28px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/80 hover:text-white active:scale-[0.92] transition-[background-color,opacity,transform] duration-150 cursor-pointer disabled:opacity-25 disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <MochyIcon name="arrowLeft" size={14} />
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => slideBy(1)}
                  aria-label={`Deslizar ${title} hacia la derecha`}
                  className="lg-surface w-[28px] h-[28px] rounded-full hover:bg-[var(--lg-surface-hover)] flex items-center justify-center text-white/80 hover:text-white active:scale-[0.92] transition-[background-color,opacity,transform] duration-150 cursor-pointer disabled:opacity-25 disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <MochyIcon name="arrowRight" size={14} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Carril horizontal estilo Mochy (`shelves.rs`) con desvanecimiento lateral suave y sin scrollbar */}
        <div
          ref={scrollerRef}
          onScroll={syncScrollState}
          style={{
            WebkitMaskImage:
              canPrev && canNext
                ? 'linear-gradient(to right, transparent 0px, #000 26px, #000 calc(100% - 26px), transparent 100%)'
                : canPrev
                  ? 'linear-gradient(to right, transparent 0px, #000 26px, #000 100%)'
                  : canNext
                    ? 'linear-gradient(to right, #000 0px, #000 calc(100% - 26px), transparent 100%)'
                    : undefined,
            maskImage:
              canPrev && canNext
                ? 'linear-gradient(to right, transparent 0px, #000 26px, #000 calc(100% - 26px), transparent 100%)'
                : canPrev
                  ? 'linear-gradient(to right, transparent 0px, #000 26px, #000 100%)'
                  : canNext
                    ? 'linear-gradient(to right, #000 0px, #000 calc(100% - 26px), transparent 100%)'
                    : undefined,
          }}
          className="flex gap-[16px] overflow-x-auto no-scrollbar scroll-smooth snap-x snap-proximity px-[24px] py-[2px]"
        >
          {children}
        </div>
      </section>
    );
  }
);

MochyShelfCarousel.displayName = 'MochyShelfCarousel';
export default MochyShelfCarousel;
