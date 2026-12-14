import React, { useEffect, useRef, useState } from 'react';
import { PHYSICAL_DISCS, type PhysicalDiscId } from './landingContent';

interface PhysicalDiscStageProps {
  discId: PhysicalDiscId;
  onSelectDisc?: (id: PhysicalDiscId) => void;
  size?: 'hero' | 'stage';
  showSelector?: boolean;
}

/**
 * PhysicalDiscStage — El único elemento visual protagonista del landing.
 *
 * Rendimiento:
 *  - Rotación 100 % CSS GPU (`@keyframes landing-disc-rotate`), cero frames en JS.
 *  - Se pausa automáticamente cuando sale del viewport (`IntersectionObserver`)
 *    o cuando se oculta la pestaña (`visibilitychange`).
 *  - Usa `/icon-192.png` (tamaño real acorde al renderizado, sin sobredescarga).
 */
export const PhysicalDiscStage: React.FC<PhysicalDiscStageProps> = React.memo(
  ({ discId, onSelectDisc, size = 'hero', showSelector = true }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [isPaused, setIsPaused] = useState(false);

    useEffect(() => {
      const el = containerRef.current;
      let inViewport = true;
      let tabVisible = typeof document === 'undefined' ? true : !document.hidden;

      const syncPaused = () => {
        setIsPaused(!inViewport || !tabVisible);
      };

      let observer: IntersectionObserver | null = null;
      if (el && typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver(
          (entries) => {
            inViewport = Boolean(entries[0]?.isIntersecting);
            syncPaused();
          },
          { rootMargin: '60px' }
        );
        observer.observe(el);
      }

      const onVisibility = () => {
        tabVisible = !document.hidden;
        syncPaused();
      };
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        observer?.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }, []);

    const activeDisc = PHYSICAL_DISCS.find((d) => d.id === discId) || PHYSICAL_DISCS[0];
    const outerDimension =
      size === 'hero'
        ? 'w-56 h-56 sm:w-72 sm:h-72 lg:w-[320px] lg:h-[320px]'
        : 'w-52 h-52 sm:w-60 sm:h-60';

    // Tamaño de layout fijo (0 reflow / 0 CLS al cambiar de formato); Lente de Zafiro escala solo en GPU
    const baseLabelDimension =
      size === 'hero'
        ? 'w-32 h-32 sm:w-40 sm:h-40 lg:w-[176px] lg:h-[176px]'
        : 'w-28 h-28 sm:w-32 sm:h-32';
    const labelScale = discId === 'sapphire' ? 'scale(1.54)' : 'scale(1)';

    const spinClass =
      discId === 'sapphire'
        ? ''
        : discId === 'cd_prism'
          ? 'landing-disc-spin--cd'
          : discId === 'reel'
            ? 'landing-disc-spin--reel'
            : 'landing-disc-spin';

    const pauseClass = isPaused ? 'landing-disc-paused' : '';

    return (
      <div ref={containerRef} className="w-full flex flex-col items-center gap-6">
        <div className="relative flex items-center justify-center">
          {/* Halo de luz suave derivado del disco (sin filter: blur(), solo radial-gradient GPU) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-12 rounded-full transition-opacity duration-500"
            style={{
              background: `radial-gradient(circle, ${activeDisc.lightPrimary}36 0%, ${activeDisc.lightSecondary}1a 42%, transparent 72%)`,
            }}
          />

          <div
            className={`relative ${outerDimension} rounded-full flex items-center justify-center`}
            aria-label={`Vista previa del formato ${activeDisc.name}`}
          >
            {/* 1. Vinilo Maestro: microsurcos + reflejo especular anisótropo */}
            {discId === 'vinyl' && (
              <div
                aria-hidden="true"
                className={`absolute inset-0 rounded-full ${spinClass} ${pauseClass}`}
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, rgba(242,244,248,0.055) 0px, rgba(242,244,248,0.055) 1px, #090c14 2px, #090c14 4.5px)',
                  boxShadow:
                    'inset 0 0 0 1px rgba(255,255,255,0.16), 0 26px 56px -14px rgba(0,0,0,0.82)',
                }}
              >
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    background:
                      'conic-gradient(from 28deg, transparent 0deg, rgba(242,244,248,0.17) 22deg, transparent 54deg, transparent 180deg, rgba(91,168,255,0.14) 208deg, transparent 244deg)',
                  }}
                />
              </div>
            )}

            {/* 2. Lente de Zafiro: aro óptico limpio y refracción perimetral */}
            {discId === 'sapphire' && (
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 30% 24%, rgba(255,255,255,0.22) 0%, rgba(91,168,255,0.12) 38%, rgba(12,16,28,0.68) 76%, rgba(5,7,13,0.92) 100%)',
                  boxShadow:
                    'inset 0 1px 2px rgba(255,255,255,0.42), inset 0 0 0 1px rgba(200,182,255,0.22), 0 28px 60px -14px rgba(0,0,0,0.82)',
                }}
              />
            )}

            {/* 3. CD Prismático: difracción cromática limpia */}
            {discId === 'cd_prism' && (
              <div
                aria-hidden="true"
                className={`absolute inset-0 rounded-full ${spinClass} ${pauseClass}`}
                style={{
                  background:
                    'conic-gradient(from 12deg, rgba(242,244,248,0.22) 0deg, rgba(91,168,255,0.42) 52deg, rgba(200,182,255,0.42) 118deg, rgba(232,155,84,0.26) 176deg, rgba(91,168,255,0.34) 240deg, rgba(242,244,248,0.26) 305deg, rgba(242,244,248,0.22) 360deg)',
                  boxShadow:
                    'inset 0 0 0 1.5px rgba(255,255,255,0.32), 0 26px 56px -14px rgba(0,0,0,0.8)',
                }}
              >
                <div
                  className="absolute inset-[14%] rounded-full border border-white/20"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(5,7,13,0.2) 0%, rgba(255,255,255,0.06) 56%, transparent 72%)',
                  }}
                />
              </div>
            )}

            {/* 4. Carrete de Cinta: plato metálico fresado con 3 ventanas radiales */}
            {discId === 'reel' && (
              <div
                aria-hidden="true"
                className={`absolute inset-0 rounded-full ${spinClass} ${pauseClass}`}
                style={{
                  background:
                    'radial-gradient(circle at center, #111520 44%, rgba(232,155,84,0.24) 48%, #1a2030 68%, rgba(242,244,248,0.22) 96%, #0c0f18 100%)',
                  boxShadow:
                    'inset 0 0 0 1px rgba(255,255,255,0.22), 0 26px 56px -14px rgba(0,0,0,0.85)',
                }}
              >
                {[0, 120, 240].map((deg) => (
                  <div
                    key={deg}
                    className="absolute inset-0"
                    style={{ transform: `rotate(${deg}deg)` }}
                  >
                    <div className="mx-auto mt-[8%] w-[15%] h-[15%] rounded-full border border-white/18 bg-[#05070D]/90" />
                  </div>
                ))}
              </div>
            )}

            {/* Núcleo / portada del disco (tamaño estable + escala GPU para 0 reflow y 0 CLS) */}
            <div
              style={{ transform: labelScale }}
              className={`relative ${baseLabelDimension} rounded-full transition-transform duration-300 ease-out`}
            >
              <div
                className={`relative w-full h-full rounded-full overflow-hidden border border-white/25 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] ${
                  discId !== 'sapphire' ? `${spinClass} ${pauseClass}` : ''
                }`}
              >
                <img
                  src="/icon-192.png"
                  alt={`Disco físico ${activeDisc.name} de Auralis Studio`}
                  width={192}
                  height={192}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
                {/* Reflejo superior sutil de cristal */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'linear-gradient(155deg, rgba(255,255,255,0.22) 0%, transparent 45%)',
                  }}
                />
                {discId !== 'sapphire' && (
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#05070D] border border-white/35"
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Selector de los 4 formatos físicos (objetivo táctil >= 36px, sin blur animado) */}
        {showSelector && onSelectDisc && (
          <div className="w-full flex flex-col items-center gap-3">
            <div
              role="radiogroup"
              aria-label="Formato físico del visualizador Void"
              className="flex flex-wrap items-center justify-center gap-2"
            >
              {PHYSICAL_DISCS.map((d) => {
                const selected = d.id === discId;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onSelectDisc(d.id)}
                    className={`min-h-[36px] px-3.5 rounded-full text-[12px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5BA8FF] ${
                      selected
                        ? 'ios-pill-active font-semibold'
                        : 'ios-glass-tile text-white/80 hover:text-white border border-white/[0.10]'
                    }`}
                  >
                    {d.name}
                  </button>
                );
              })}
            </div>
            <p className="font-editorial-serif italic text-[15px] leading-[1.6] text-white/68 text-center max-w-[44ch]">
              {activeDisc.summary}
            </p>
          </div>
        )}
      </div>
    );
  }
);

PhysicalDiscStage.displayName = 'PhysicalDiscStage';
