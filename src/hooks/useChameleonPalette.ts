import { useState, useEffect, useRef } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import {
  extractChameleonPalette,
  interpolatePalette,
  type ChameleonPalette,
} from '../services/chameleonPaletteService';
import { syncLinerDynamicCoverAccent } from '../services/linerAccentService';

const DEFAULT_PALETTE: ChameleonPalette = {
  primary: '#00e5ff',
  secondary: '#a855f7',
  accent: '#38bdf8',
  glow: 'rgba(0, 229, 255, 0.28)',
  border: 'rgba(0, 229, 255, 0.35)',
  meshGradient:
    'radial-gradient(circle at 15% 15%, rgba(0, 229, 255, 0.18) 0%, transparent 55%), radial-gradient(circle at 85% 85%, rgba(168, 85, 247, 0.14) 0%, transparent 55%)',
  isTransitioning: false,
  transitionProgress: 1,
};

const TRANSITION_DURATION_MS = 360;

export interface ChameleonThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  glow: string;
}

let latestChameleonColors: ChameleonThemeColors = {
  primary: DEFAULT_PALETTE.primary,
  secondary: DEFAULT_PALETTE.secondary,
  accent: DEFAULT_PALETTE.accent,
  glow: DEFAULT_PALETTE.glow,
};

const paletteColorListeners = new Set<(colors: ChameleonThemeColors) => void>();

function notifyChameleonColors(pal: ChameleonPalette): void {
  if (
    latestChameleonColors.primary === pal.primary &&
    latestChameleonColors.secondary === pal.secondary &&
    latestChameleonColors.accent === pal.accent &&
    latestChameleonColors.glow === pal.glow
  ) {
    return;
  }
  latestChameleonColors = {
    primary: pal.primary,
    secondary: pal.secondary,
    accent: pal.accent,
    glow: pal.glow,
  };
  paletteColorListeners.forEach((fn) => {
    try {
      fn(latestChameleonColors);
    } catch {
      /* ignorar */
    }
  });
}

export function getLatestChameleonColors(): ChameleonThemeColors {
  return latestChameleonColors;
}

export function subscribeChameleonColors(fn: (colors: ChameleonThemeColors) => void): () => void {
  paletteColorListeners.add(fn);
  return () => {
    paletteColorListeners.delete(fn);
  };
}

function hexToRgbTriplet(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || fallback[0],
      parseInt(clean[1] + clean[1], 16) || fallback[1],
      parseInt(clean[2] + clean[2], 16) || fallback[2],
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return fallback;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function syncDocumentCssVariables(pal: ChameleonPalette, progress: number) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const [pr, pg, pb] = hexToRgbTriplet(pal.primary, [165, 198, 255]);
  const [sr, sg, sb] = hexToRgbTriplet(pal.secondary, [42, 54, 92]);
  const [ar, ag, ab] = hexToRgbTriplet(pal.accent, [165, 198, 255]);
  // Luminancia perceptual relativa de la portada activa (0 = negro, 1 = blanco) para contraste adaptativo en UI/letras
  const primaryLuma = (0.2126 * pr + 0.7152 * pg + 0.0722 * pb) / 255;
  const accentLuma = (0.2126 * ar + 0.7152 * ag + 0.0722 * ab) / 255;
  const bgLuma = Math.max(0, Math.min(1, primaryLuma * 0.65 + accentLuma * 0.35));
  const contrastScrim = Math.max(0.42, Math.min(0.70, 0.42 + Math.max(0, bgLuma - 0.38) * 0.48));

  // Superficie obsidiana sutilmente teñida por el álbum (patrón Glassify --clr-surface-rgb)
  const surfR = Math.round(9 + sr * 0.12 + pr * 0.05);
  const surfG = Math.round(11 + sg * 0.12 + pg * 0.05);
  const surfB = Math.round(18 + sb * 0.12 + pb * 0.05);

  root.style.setProperty('--chameleon-primary', pal.primary);
  root.style.setProperty('--chameleon-secondary', pal.secondary);
  root.style.setProperty('--chameleon-accent', pal.accent);
  root.style.setProperty('--chameleon-glow', pal.glow);
  root.style.setProperty('--chameleon-border', pal.border);
  root.style.setProperty('--chameleon-mesh', pal.meshGradient);
  root.style.setProperty('--chameleon-morph-progress', progress.toFixed(3));
  root.style.setProperty('--album-primary-rgb', `${pr}, ${pg}, ${pb}`);
  root.style.setProperty('--album-secondary-rgb', `${sr}, ${sg}, ${sb}`);
  root.style.setProperty('--album-surface-rgb', `${surfR}, ${surfG}, ${surfB}`);
  root.style.setProperty('--aura-bg-luma', bgLuma.toFixed(3));
  root.style.setProperty('--aura-contrast-scrim', contrastScrim.toFixed(3));
  if (bgLuma > 0.62) {
    root.setAttribute('data-cover-bright', '1');
  } else {
    root.removeAttribute('data-cover-bright');
  }
  syncLinerDynamicCoverAccent(pal.primary);
}

/**
 * useChameleonPalette — Real-Time Liquid Color Metamorphosis Hook
 *
 * Smoothly morphs color schemes across album artwork changes with fluid cubic interpolation,
 * projecting dynamic theme tokens into CSS custom properties and React consumers.
 */
export const useChameleonPalette = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);
  const lucidPrimaryColor = usePlayerStore((s) => s.lucidPrimaryColor);

  const fallbackPrimary = isLucid ? lucidPrimaryColor || lucidTheme?.primary || '#00e5ff' : '#00e5ff';
  const fallbackSecondary = isLucid ? lucidTheme?.secondary || '#a855f7' : '#a855f7';

  const [palette, setPalette] = useState<ChameleonPalette>(DEFAULT_PALETTE);

  const currentPaletteRef = useRef<ChameleonPalette>(DEFAULT_PALETTE);
  const rafRef = useRef<number | null>(null);
  const initialMountRef = useRef<boolean>(true);

  // Sync ref with current state
  currentPaletteRef.current = palette;

  const trackYtId =
    currentTrack?.youtubeId ||
    (currentTrack?.id?.startsWith('yt_') ? currentTrack.id.replace(/^yt_/, '') : undefined);

  useEffect(() => {
    let isCancelled = false;

    extractChameleonPalette(currentTrack?.coverUrl, fallbackPrimary, fallbackSecondary, trackYtId).then(
      (targetPalette) => {
        if (isCancelled) return;

        // Notificar la paleta destino inmediatamente para consumidores de sistema (p. ej. Isla Dinámica Electron)
        notifyChameleonColors(targetPalette);

        // On first mount or identical colors, apply immediately without animation
        if (
          initialMountRef.current ||
          (targetPalette.primary === currentPaletteRef.current.primary &&
            targetPalette.secondary === currentPaletteRef.current.secondary)
        ) {
          initialMountRef.current = false;
          const immediate = { ...targetPalette, isTransitioning: false, transitionProgress: 1 };
          setPalette(immediate);
          syncDocumentCssVariables(immediate, 1);
          return;
        }

        // Metamorfosis Líquida sin lag: entregar la paleta destino a React UNA sola vez
        // (los canvas como AtmosphereBackground ya interpolan a 60 fps) e interpolar solo las
        // CSS custom properties en el rAF durante 360 ms (0 re-renders por frame).
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
        }

        const sourcePalette = { ...currentPaletteRef.current };
        const finishedTarget: ChameleonPalette = {
          ...targetPalette,
          isTransitioning: false,
          transitionProgress: 1,
        };
        setPalette(finishedTarget);
        const startTime = performance.now();

        const step = (now: number) => {
          if (isCancelled) return;

          const elapsed = now - startTime;
          const progress = Math.min(1, elapsed / TRANSITION_DURATION_MS);

          if (progress < 1) {
            const interpolated = interpolatePalette(sourcePalette, targetPalette, progress);
            syncDocumentCssVariables(interpolated, progress);
            rafRef.current = requestAnimationFrame(step);
          } else {
            syncDocumentCssVariables(finishedTarget, 1);
            rafRef.current = null;
          }
        };

        rafRef.current = requestAnimationFrame(step);
      }
    );

    return () => {
      isCancelled = true;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [currentTrack?.coverUrl, currentTrack?.id, trackYtId, fallbackPrimary, fallbackSecondary]);

  return palette;
};

export default useChameleonPalette;
