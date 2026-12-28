import React, { useEffect, useState } from 'react';

interface MochyCoverCrossfadeProps {
  src: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
  durationMs?: number;
}

/**
 * MochyCoverCrossfade — Réplica 1:1 de `ryukeicii/Mochy-Desktop/native/src/shell/cover_fade.rs`:
 *  - Doble capa de imagen (`prevSrc` → `activeSrc`) con disolución suave (`420 ms`) al cambiar de pista,
 *    eliminando parpadeos negros y saltos visuales.
 */
export const MochyCoverCrossfade: React.FC<MochyCoverCrossfadeProps> = React.memo(
  ({ src, alt = '', className = '', imgClassName = '', durationMs = 420 }) => {
    const [activeSrc, setActiveSrc] = useState(src);
    const [prevSrc, setPrevSrc] = useState<string | null>(null);
    const [fadingIn, setFadingIn] = useState(false);

    useEffect(() => {
      if (!src || src === activeSrc) return;
      setPrevSrc(activeSrc);
      setActiveSrc(src);
      setFadingIn(true);
      const t = window.setTimeout(() => {
        setPrevSrc(null);
        setFadingIn(false);
      }, durationMs + 40);
      return () => window.clearTimeout(t);
    }, [src, activeSrc, durationMs]);

    return (
      <div className={`relative w-full h-full overflow-hidden ${className}`}>
        {prevSrc && (
          <img
            src={prevSrc}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            draggable={false}
            className={`absolute inset-0 w-full h-full object-cover ${imgClassName}`}
          />
        )}
        {activeSrc && (
          <img
            key={activeSrc}
            src={activeSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            decoding="async"
            draggable={false}
            style={{
              transitionDuration: `${durationMs}ms`,
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className={`relative w-full h-full object-cover transition-opacity ${
              fadingIn ? 'animate-[mochyFadeIn_420ms_cubic-bezier(0.22,1,0.36,1)_both]' : ''
            } ${imgClassName}`}
          />
        )}
      </div>
    );
  }
);

MochyCoverCrossfade.displayName = 'MochyCoverCrossfade';
export default MochyCoverCrossfade;
