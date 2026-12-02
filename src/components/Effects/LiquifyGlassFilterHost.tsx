import React, { useMemo } from 'react';
import { usePlayerStore } from '../../stores/playerStore';

/**
 * LiquifyGlassFilterHost — Lente óptica SVG progresiva inspirada en Liquify (glassSurface.ts).
 *
 * Inyecta un mapa de desplazamiento suave para refracción perimetral en Chromium
 * (desactivado automáticamente en Safari/Firefox, prefers-reduced-motion y modo Eco).
 */
export const LiquifyGlassFilterHost: React.FC = React.memo(() => {
  const effectiveTier = usePlayerStore((s) => s.effectiveTier);

  const supported = useMemo(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    const ua = navigator.userAgent;
    const isWebkit = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua);
    const isFirefox = /Firefox/.test(ua);
    if (isWebkit || isFirefox) return false;
    return true;
  }, []);

  const mapDataUri = useMemo(() => {
    const w = 400;
    const h = 200;
    const r = 24;
    const edge = Math.min(w, h) * 0.035;
    const svg =
      `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><defs>` +
      `<linearGradient id="lq-r" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient>` +
      `<linearGradient id="lq-b" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient>` +
      `</defs>` +
      `<rect x="0" y="0" width="${w}" height="${h}" fill="black"/>` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#lq-r)"/>` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#lq-b)" style="mix-blend-mode:screen"/>` +
      `<rect x="${edge}" y="${edge}" width="${w - edge * 2}" height="${h - edge * 2}" rx="${r}" fill="hsl(0 0% 50% / 0.94)" style="filter:blur(2px)"/>` +
      `</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, []);

  if (!supported || effectiveTier === 'eco') return null;

  return (
    <svg
      id="liquify-filter-host"
      width="0"
      height="0"
      aria-hidden="true"
      className="fixed top-0 left-0 w-0 h-0 pointer-events-none"
    >
      <defs>
        <filter
          id="liquify-glass-lens"
          colorInterpolationFilters="sRGB"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
        >
          <feImage
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="map"
            href={mapDataUri}
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="map"
            scale="-28"
            xChannelSelector="R"
            yChannelSelector="G"
            result="displaced"
          />
          <feGaussianBlur in="displaced" stdDeviation="0.25" />
        </filter>
      </defs>
    </svg>
  );
});

LiquifyGlassFilterHost.displayName = 'LiquifyGlassFilterHost';
export default LiquifyGlassFilterHost;
