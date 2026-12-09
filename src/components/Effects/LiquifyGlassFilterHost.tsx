import React, { useEffect, useMemo, useState } from 'react';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';

const PERF_CLASS = 'liquify-perf-no-glass';

const CHROMATIC_CHANNELS = [
  { name: 'red', offset: 0, matrix: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { name: 'green', offset: 6, matrix: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
  { name: 'blue', offset: 10, matrix: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' },
] as const;

/**
 * LiquifyGlassFilterHost — Motor de refracción óptica SVG inspirado en NMWplays/Liquify (glassSurface.ts).
 *
 * Inyecta dos lentes SVG reutilizables:
 *  - `#liquify-lens-chrome`: refracción perimetral con dispersión cromática RGB en 3 canales (para dock y tarjetas hero).
 *  - `#liquify-glass-lens`: refracción monocromática suave (para popovers, tooltips y paneles con texto denso).
 *
 * Sincroniza `html.liquify-perf-no-glass` automáticamente en Safari/Firefox, `prefers-reduced-motion`,
 * perfiles `eco`/`medium`, Video Theater activo o cuando el usuario desactiva la refracción en Ajustes.
 */
export const LiquifyGlassFilterHost: React.FC = React.memo(() => {
  const effectiveTier = usePlayerStore((s) => s.effectiveTier);
  const isVideoTheaterOpen = usePlayerStore((s) => s.isVideoTheaterOpen);
  const liquifyRefraction = useAestheticStore((s) => s.liquifyRefraction);
  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);

  const [prefersReduced, setPrefersReduced] = useState(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const browserSupported = useMemo(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent;
    const isWebkit = /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua);
    const isFirefox = /Firefox/.test(ua);
    if (isWebkit || isFirefox) return false;
    const probe = document.createElement('div');
    probe.style.backdropFilter = 'url(#liquify-probe)';
    return probe.style.backdropFilter !== '';
  }, []);

  const enabled =
    browserSupported &&
    !prefersReduced &&
    liquifyRefraction &&
    effectiveTier === 'high' &&
    !isVideoTheaterOpen &&
    !isYouTubeVideoVisible;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle(PERF_CLASS, !enabled);
    if (!enabled) return () => document.documentElement.classList.remove(PERF_CLASS);

    // Glass WarmUp (estilo Square GlassWarmUp.kt): pre-calienta los filtros SVG en tiempo ocioso
    // para eliminar el micro-tirón en la primera apertura de modales Liquid Glass.
    const schedule =
      typeof window !== 'undefined' && 'requestIdleCallback' in window
        ? (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback
        : (cb: () => void) => window.setTimeout(cb, 120);
    const cancel =
      typeof window !== 'undefined' && 'cancelIdleCallback' in window
        ? (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback
        : (id: number) => window.clearTimeout(id);

    const id = schedule(() => {
      try {
        const probe = document.createElement('div');
        probe.style.cssText =
          'position:fixed;top:-10px;left:-10px;width:4px;height:4px;opacity:0.01;pointer-events:none;backdrop-filter:url(#liquify-glass-lens) blur(12px);';
        document.body.appendChild(probe);
        void probe.offsetHeight;
        requestAnimationFrame(() => probe.remove());
      } catch {
        /* ignorar */
      }
    });

    return () => {
      cancel(id);
      document.documentElement.classList.remove(PERF_CLASS);
    };
  }, [enabled]);

  const mapDataUri = useMemo(() => {
    const w = 400;
    const h = 200;
    const r = 20;
    const edge = Math.min(w, h) * (0.07 * 0.5);
    const svg =
      `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><defs>` +
      `<linearGradient id="lq-r" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient>` +
      `<linearGradient id="lq-b" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient>` +
      `</defs>` +
      `<rect x="0" y="0" width="${w}" height="${h}" fill="black"/>` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#lq-r)"/>` +
      `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="url(#lq-b)" style="mix-blend-mode:screen"/>` +
      `<rect x="${edge}" y="${edge}" width="${w - edge * 2}" height="${h - edge * 2}" rx="${r}" fill="hsl(0 0% 50% / 0.93)" style="filter:blur(2px)"/>` +
      `</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, []);

  if (!enabled) return null;

  const chromeDistortion = -64;

  return (
    <svg
      id="liquify-filter-host"
      width="0"
      height="0"
      aria-hidden="true"
      className="fixed top-0 left-0 w-0 h-0 pointer-events-none"
    >
      <defs>
        {/* Lente cromática RGB (3 canales desplazados + screen blend) */}
        <filter
          id="liquify-lens-chrome"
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
          {CHROMATIC_CHANNELS.map((ch) => (
            <React.Fragment key={ch.name}>
              <feDisplacementMap
                in="SourceGraphic"
                in2="map"
                scale={chromeDistortion + ch.offset}
                xChannelSelector="R"
                yChannelSelector="G"
                result={`disp-${ch.name}`}
              />
              <feColorMatrix
                in={`disp-${ch.name}`}
                type="matrix"
                values={ch.matrix}
                result={ch.name}
              />
            </React.Fragment>
          ))}
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="output" />
          <feGaussianBlur in="output" stdDeviation="0.2" />
        </filter>

        {/* Lente suave monocromática (popovers y contenedores con texto) */}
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
            scale="-32"
            xChannelSelector="R"
            yChannelSelector="G"
            result="displaced"
          />
          <feGaussianBlur in="displaced" stdDeviation="0.2" />
        </filter>
      </defs>
    </svg>
  );
});

LiquifyGlassFilterHost.displayName = 'LiquifyGlassFilterHost';
export default LiquifyGlassFilterHost;
