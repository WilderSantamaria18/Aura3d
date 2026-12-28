import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { AudioEngine } from '../../services/audioEngine';
import { createHybridAudioEnergySampler } from '../../services/hybridAudioEnergy';
import { CAUSTIC_SCENE_MAP, CAUSTIC_SCENES, type CausticSceneSpec } from '../../config/causticScenes';
import type { BackgroundAtmosphere } from '../../types/audio';
import type { AtmosphereContrastMode, AtmosphereTintMode } from '../../services/customAtmosphereService';

type Rgb = [number, number, number];
interface FresnelBands {
  c1: Rgb;
  c2: Rgb;
  c3: Rgb;
  c4: Rgb;
  coreTint: Rgb;
  coverLuma: number;
}

function hexToRgb(hex: string): Rgb {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [165, 198, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHsl(rgb: Rgb): [number, number, number] {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h / 6) * 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360 / 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  if (sat === 0) {
    const v = Math.round(lig * 255);
    return [v, v, v];
  }
  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hue + 1 / 3) * 255),
    Math.round(hue2rgb(hue) * 255),
    Math.round(hue2rgb(hue - 1 / 3) * 255),
  ];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function relativeLuma(rgb: Rgb): number {
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

/**
 * Construye una paleta óptica armónica con contraste garantizado a partir de la portada:
 * - Si la portada es muy oscura, eleva la luminosidad de los filos sin perder profundidad obsidiana.
 * - Si la portada es muy clara/blanca, controla la saturación y refuerza el cuerpo oscuro.
 * - Si es monocroma (B&N), conserva elegancia platino con un sutil split-tone óptico.
 */
function buildAdaptiveCoverBands(p: Rgb, s: Rgb, a: Rgb): FresnelBands {
  const [hp, sp, lp] = rgbToHsl(p);
  const [hs, ss, ls] = rgbToHsl(s);
  const [ha, sa] = rgbToHsl(a);
  const coverLuma = relativeLuma(p) * 0.6 + relativeLuma(a) * 0.4;

  const isMono = sp < 0.14 && sa < 0.16;
  const domSat = isMono ? 0.14 : Math.max(0.52, Math.min(0.92, sp * 1.15));
  const domLig = Math.max(0.50, Math.min(0.66, lp < 0.36 ? 0.56 : lp > 0.76 ? 0.60 : lp + 0.08));

  // Contraste armónico: giro de tono split-complementary para profundidad real sobre obsidiana
  const hueDelta = isMono ? 28 : Math.abs(((ha - hp + 540) % 360) - 180) > 42 ? 0 : 148;
  const contrastHue = isMono ? (hp + 215) % 360 : hueDelta === 0 ? ha : (hp + hueDelta) % 360;
  const contrastSat = isMono ? 0.22 : Math.max(0.55, Math.min(0.90, (sa + sp) * 0.55 + 0.15));

  const deepHue = ss > 0.15 ? hs : (hp - 28 + 360) % 360;
  const c1 = hslToRgb(deepHue, isMono ? 0.18 : Math.max(0.45, Math.min(0.82, ss + 0.2)), Math.max(0.38, Math.min(0.52, ls + 0.14)));
  const c2 = hslToRgb(hp, domSat, domLig);
  const c3 = hslToRgb(contrastHue, contrastSat, 0.60);
  const c4 = hslToRgb((hp + 18) % 360, isMono ? 0.10 : Math.min(0.75, domSat * 0.8), 0.74);
  const coreTint = hslToRgb(hp, isMono ? 0.08 : Math.min(0.55, domSat * 0.65), 0.11);

  return { c1, c2, c3, c4, coreTint, coverLuma };
}

function rgba(rgb: Rgb, a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function getFresnelBands(tint: AtmosphereTintMode, p: Rgb, s: Rgb, a: Rgb, coverMix: number): FresnelBands {
  const adaptive = buildAdaptiveCoverBands(p, s, a);
  if (tint === 'cover') return adaptive;

  let base: Pick<FresnelBands, 'c1' | 'c2' | 'c3' | 'c4'>;
  switch (tint) {
    case 'chrome':
      base = { c1: [148, 163, 184], c2: [226, 232, 240], c3: [203, 213, 225], c4: [148, 163, 184] };
      break;
    case 'sapphire':
      base = { c1: [99, 102, 241], c2: [56, 189, 248], c3: [59, 130, 246], c4: [125, 211, 252] };
      break;
    case 'gold':
      base = { c1: [217, 119, 6], c2: [251, 191, 36], c3: [249, 115, 22], c4: [254, 240, 138] };
      break;
    case 'amethyst':
      base = { c1: [147, 51, 234], c2: [244, 114, 182], c3: [192, 132, 252], c4: [232, 121, 249] };
      break;
    case 'fresnel':
    default:
      base = { c1: [139, 92, 246], c2: [34, 211, 238], c3: [251, 146, 60], c4: [244, 63, 94] };
      break;
  }

  // Mezcla óptica del tinte elegido con la paleta adaptativa de la portada (contraste armónico en todos los presets)
  const blend = tint === 'fresnel' ? Math.max(0.28, Math.min(0.88, coverMix * 1.05)) : Math.max(0, Math.min(0.65, coverMix * 0.72));
  return {
    c1: mixRgb(base.c1, adaptive.c1, blend),
    c2: mixRgb(base.c2, adaptive.c2, blend),
    c3: mixRgb(base.c3, adaptive.c3, blend),
    c4: mixRgb(base.c4, adaptive.c4, blend),
    coreTint: adaptive.coreTint,
    coverLuma: adaptive.coverLuma,
  };
}

function resolveScene(raw: BackgroundAtmosphere | undefined): CausticSceneSpec | null {
  if (!raw || raw === 'none') return null;
  const direct = CAUSTIC_SCENE_MAP.get(raw);
  if (direct) return direct;
  // Migración limpia de modos heredados con líneas hacia esculturas volumétricas
  if (raw === 'light_beams' || raw === 'caustic_ripple_grid') {
    return CAUSTIC_SCENE_MAP.get('caustic_shards') ?? CAUSTIC_SCENES[0];
  }
  if (raw === 'minimal_wave' || raw === 'caustic_curtain') {
    return CAUSTIC_SCENE_MAP.get('caustic_prism_arc') ?? CAUSTIC_SCENES[0];
  }
  if (raw === 'quantum_waves' || raw === 'caustic_vortex' || raw === 'caustic_ribbon_helix') {
    return CAUSTIC_SCENE_MAP.get('caustic_nebula_core') ?? CAUSTIC_SCENES[0];
  }
  if (raw === 'caustic_lens_flare') {
    return CAUSTIC_SCENE_MAP.get('caustic_solar_corona') ?? CAUSTIC_SCENES[0];
  }
  return CAUSTIC_SCENES[0];
}

/** Dibuja un volumen orgánico de vidrio líquido negro con dispersión Fresnel localizada en el borde curvo. */
function drawCausticGlassLobe(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  phase: number,
  energy: number,
  bass: number,
  highs: number,
  seed: number,
  bands: FresnelBands,
  glowMult: number,
  h1 = 2,
  h2 = 3,
  deformScale = 1,
  pts = 52
): void {
  const buildPath = (scaleOffset: number) => {
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const deform =
        1 +
        (Math.sin(a * h1 + phase * 0.7 + seed) * (0.14 + bass * 0.06) +
          Math.cos(a * h2 - phase * 0.55 + seed * 1.7) * (0.09 + energy * 0.05) +
          Math.sin(a * (h1 + h2) + phase * 0.4 + seed * 0.9) * 0.035) *
          deformScale;
      const rX = (rx + scaleOffset) * deform;
      const rY = (ry + scaleOffset) * deform;
      const x = cx + Math.cos(a) * rX;
      const y = cy + Math.sin(a) * rY;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  ctx.globalCompositeOperation = 'source-over';
  buildPath(0);
  const bodyGrad = ctx.createRadialGradient(
    cx - rx * 0.24,
    cy - ry * 0.26,
    rx * 0.06,
    cx,
    cy,
    Math.max(rx, ry) * 1.16
  );
  // Núcleo de obsidiana con sub-superficie teñida sutilmente por el color de la portada
  bodyGrad.addColorStop(0, rgba(bands.coreTint, 0.94));
  bodyGrad.addColorStop(0.52, 'rgba(6, 7, 12, 0.97)');
  bodyGrad.addColorStop(1, 'rgba(1, 1, 3, 0.99)');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Reflejo especular curvo interior (volumen Liquid Glass 3D)
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  const sheen = ctx.createRadialGradient(
    cx - rx * 0.32,
    cy - ry * 0.34,
    0,
    cx - rx * 0.14,
    cy - ry * 0.16,
    Math.max(rx, ry) * 0.78
  );
  sheen.addColorStop(0, rgba(bands.c2, (0.14 + energy * 0.10) * glowMult));
  sheen.addColorStop(0.45, rgba(bands.c3, (0.07 + bass * 0.06) * glowMult));
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - rx * 1.4, cy - ry * 1.4, rx * 2.8, ry * 2.8);
  ctx.restore();

  ctx.globalCompositeOperation = 'screen';
  const fringeLayers: Array<{ offset: number; width: number; color: string }> = [
    { offset: 6.5 + bass * 2.4, width: 11.0 + bass * 3.0, color: rgba(bands.c1, (0.28 + bass * 0.24) * glowMult) },
    { offset: 3.0 + bass * 1.1, width: 6.2 + energy * 1.6, color: rgba(bands.c2, (0.58 + energy * 0.28) * glowMult) },
    { offset: 0.6, width: 3.8 + highs * 1.4, color: rgba(bands.c3, (0.64 + bass * 0.24 + highs * 0.14) * glowMult) },
    { offset: -1.5, width: 2.6 + highs * 1.0, color: rgba(bands.c4, (0.42 + energy * 0.20 + highs * 0.18) * glowMult) },
    { offset: 0.0, width: 1.4 + highs * 0.9, color: rgba([255, 255, 255], (0.68 + bass * 0.16 + highs * 0.26) * glowMult) },
  ];

  for (const layer of fringeLayers) {
    buildPath(layer.offset);
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = layer.width;
    ctx.stroke();
  }
}

/** Dibuja una gema poligonal de vidrio volcánico obsidiana con aristas Fresnel. */
function drawCausticFacet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  sides: number,
  rot: number,
  energy: number,
  bass: number,
  bands: FresnelBands,
  glowMult: number
): void {
  const buildPoly = (dr: number) => {
    ctx.beginPath();
    for (let i = 0; i <= sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      const rad = (r + dr) * (1 + bass * 0.06);
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  ctx.globalCompositeOperation = 'source-over';
  buildPoly(0);
  const g = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.22, r * 0.05, cx, cy, r * 1.12);
  g.addColorStop(0, rgba(bands.coreTint, 0.95));
  g.addColorStop(0.62, 'rgba(5, 6, 11, 0.98)');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.globalCompositeOperation = 'screen';
  buildPoly(5.0); ctx.strokeStyle = rgba(bands.c1, (0.32 + bass * 0.18) * glowMult); ctx.lineWidth = 8.5; ctx.stroke();
  buildPoly(2.0); ctx.strokeStyle = rgba(bands.c2, (0.66 + energy * 0.22) * glowMult); ctx.lineWidth = 4.4; ctx.stroke();
  buildPoly(-1.0); ctx.strokeStyle = rgba(bands.c3, (0.62 + bass * 0.22) * glowMult); ctx.lineWidth = 3.0; ctx.stroke();
  buildPoly(0); ctx.strokeStyle = rgba([255, 255, 255], (0.78 + bass * 0.16) * glowMult); ctx.lineWidth = 1.4; ctx.stroke();
}

/**
 * AtmosphereBackground — Motor unificado de 30 Fondos Escultóricos de Obsidiana Cáustica (0.5× GPU Canvas).
 */
export const AtmosphereBackground: React.FC = () => {
  const { blobSettings, isPlaying, effectiveTier, trackBpm, trackId } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      isPlaying: s.isPlaying,
      effectiveTier: s.effectiveTier,
      trackBpm: s.currentTrack?.bpm ?? null,
      trackId: s.currentTrack?.id ?? null,
    }))
  );

  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
  const palette = useChameleonPalette();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const scene = resolveScene(blobSettings.backgroundAtmosphere);
  const shouldRender = Boolean(scene) && !isYouTubeVideoVisible;

  const stateRef = useRef({
    scene,
    isPlaying,
    primary: palette.primary || '#9ec5ff',
    secondary: palette.secondary || '#334155',
    accent: palette.accent || palette.primary || '#e2e8f0',
    tier: effectiveTier,
    bpm: trackBpm,
    trackId,
    speed: typeof blobSettings.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1,
    glow: typeof blobSettings.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1,
    coverMix: typeof blobSettings.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.65,
    tintMode: (blobSettings.atmosphereTintMode || 'fresnel') as AtmosphereTintMode,
    contrastMode: (blobSettings.atmosphereContrastMode || 'balanced') as AtmosphereContrastMode,
  });

  stateRef.current = {
    scene,
    isPlaying,
    primary: palette.primary || '#9ec5ff',
    secondary: palette.secondary || '#334155',
    accent: palette.accent || palette.primary || '#e2e8f0',
    tier: effectiveTier,
    bpm: trackBpm,
    trackId,
    speed: typeof blobSettings.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1,
    glow: typeof blobSettings.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1,
    coverMix: typeof blobSettings.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.65,
    tintMode: (blobSettings.atmosphereTintMode || 'fresnel') as AtmosphereTintMode,
    contrastMode: (blobSettings.atmosphereContrastMode || 'balanced') as AtmosphereContrastMode,
  };

  useEffect(() => {
    if (!shouldRender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const energySampler = createHybridAudioEnergySampler();
    let rafId = 0;
    let w = 0;
    let h = 0;
    let t = 0;
    let lastMs = performance.now();
    let lastDrawMs = 0;
    let lastTrackId: string | null = stateRef.current.trackId;
    let breathStartMs = -10000;
    const BREATH_DURATION_MS = 380;

    let curP: Rgb = hexToRgb(stateRef.current.primary);
    let curS: Rgb = hexToRgb(stateRef.current.secondary);
    let curA: Rgb = hexToRgb(stateRef.current.accent);

    const resize = () => {
      const blurVal =
        typeof usePlayerStore.getState().blobSettings.atmosphereBlur === 'number'
          ? usePlayerStore.getState().blobSettings.atmosphereBlur!
          : 14;
      const scale = blurVal >= 24 ? 0.4 : 0.5;
      w = Math.max(320, Math.round(window.innerWidth * scale));
      h = Math.max(180, Math.round(window.innerHeight * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (typeof document !== 'undefined' && document.hidden) return;

      const cur = stateRef.current;
      const activeScene = cur.scene;
      if (!activeScene) return;

      // 30 FPS para fondos difuminados: visualmente idéntico con 50 % menos uso de CPU/GPU
      const minFrameMs = cur.tier === 'eco' ? 42 : 33;
      if (now - lastDrawMs < minFrameMs) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawMs = now;

      const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) * 0.001));
      lastMs = now;

      let fftInput = null;
      if (cur.isPlaying) {
        try {
          fftInput = AudioEngine.getInstance().getFrequencyData();
        } catch {
          fftInput = null;
        }
      }

      const sig = energySampler.sample({
        isPlaying: cur.isPlaying,
        bpm: cur.bpm,
        nowMs: now,
        dtSec: dt,
        fftInput,
      });

      const tgtP = hexToRgb(cur.primary);
      const tgtS = hexToRgb(cur.secondary);
      const tgtA = hexToRgb(cur.accent);
      const lerpFactor = 1 - Math.exp(-dt * 8.5);
      for (let i = 0; i < 3; i++) {
        curP[i] += (tgtP[i] - curP[i]) * lerpFactor;
        curS[i] += (tgtS[i] - curS[i]) * lerpFactor;
        curA[i] += (tgtA[i] - curA[i]) * lerpFactor;
      }
      const pRgb: Rgb = [Math.round(curP[0]), Math.round(curP[1]), Math.round(curP[2])];
      const sRgb: Rgb = [Math.round(curS[0]), Math.round(curS[1]), Math.round(curS[2])];
      const aRgb: Rgb = [Math.round(curA[0]), Math.round(curA[1]), Math.round(curA[2])];

      t += dt * (cur.isPlaying ? 0.55 + sig.energy * 1.15 : 0.14) * Math.max(0.2, Math.min(2.5, cur.speed));

      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const minDim = Math.min(w, h);
      const energy = cur.isPlaying ? sig.energy : 0.08;
      const bass = cur.isPlaying ? sig.bass : 0.06;
      const mids = cur.isPlaying ? sig.mids : 0.05;
      const highs = cur.isPlaying ? sig.treble : 0.04;

      // Respiración de transición al cambiar de canción (pulso luminoso suave de 0.6 s)
      if (cur.trackId !== lastTrackId) {
        if (lastTrackId !== null && cur.trackId !== null) {
          breathStartMs = now;
        }
        lastTrackId = cur.trackId;
      }
      const breathElapsed = now - breathStartMs;
      const breath =
        breathElapsed >= 0 && breathElapsed < BREATH_DURATION_MS
          ? Math.sin((breathElapsed / BREATH_DURATION_MS) * Math.PI)
          : 0;

      // Ajustes según perfil de contraste: Equilibrado | Alto Contraste | Atmósfera Suave
      const contrastProfile =
        cur.contrastMode === 'high_contrast'
          ? { glowK: 1.22, mistK: 0.62, vignetteAdd: 0.12 }
          : cur.contrastMode === 'soft_atmosphere'
            ? { glowK: 0.88, mistK: 1.40, vignetteAdd: -0.08 }
            : { glowK: 1.0, mistK: 1.0, vignetteAdd: 0 };

      const glowMult = Math.max(0.35, Math.min(2.1, cur.glow * contrastProfile.glowK * (1 + breath * 0.44)));
      const mix = Math.max(0, Math.min(1, cur.coverMix));
      const mistMix = Math.min(1.45, mix * contrastProfile.mistK * (1 + breath * 0.38));
      const bands = getFresnelBands(cur.tintMode, pRgb, sRgb, aRgb, mix);

      // 0. Base atmosférica profunda derivada de la portada (evita negro muerto y da profundidad detrás del cristal)
      if (mistMix > 0.02) {
        ctx.globalCompositeOperation = 'screen';
        const ambientA = ctx.createRadialGradient(
          w * (0.28 + Math.sin(t * 0.22) * 0.06),
          h * (0.44 + Math.cos(t * 0.19) * 0.06),
          0,
          w * 0.34,
          h * 0.48,
          Math.max(w, h) * 0.78
        );
        ambientA.addColorStop(0, rgba(bands.c2, (0.22 + bass * 0.12) * mistMix * glowMult));
        ambientA.addColorStop(0.5, rgba(bands.c1, (0.12 + mids * 0.08) * mistMix * glowMult));
        ambientA.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = ambientA;
        ctx.fillRect(0, 0, w, h);

        const ambientB = ctx.createRadialGradient(
          w * (0.74 + Math.cos(t * 0.18) * 0.05),
          h * (0.58 + Math.sin(t * 0.21) * 0.05),
          0,
          w * 0.72,
          h * 0.56,
          Math.max(w, h) * 0.68
        );
        ambientB.addColorStop(0, rgba(bands.c3, (0.18 + mids * 0.10) * mistMix * glowMult));
        ambientB.addColorStop(0.55, rgba(bands.coreTint, (0.14 + energy * 0.08) * mistMix));
        ambientB.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = ambientB;
        ctx.fillRect(0, 0, w, h);
      }

      // 1. Gemas facetadas de obsidiana
      if (activeScene.facets) {
        for (const f of activeScene.facets) {
          drawCausticFacet(
            ctx,
            w * f.x,
            h * f.y,
            minDim * f.r,
            f.sides,
            t * f.rotSpeed + (f.rotOffset ?? 0),
            energy,
            bass,
            bands,
            glowMult
          );
        }
      }

      // 2. Volúmenes orgánicos de vidrio líquido negro (44 vértices cuando hay difuminado óptico)
      const blurVal =
        typeof usePlayerStore.getState().blobSettings.atmosphereBlur === 'number'
          ? usePlayerStore.getState().blobSettings.atmosphereBlur!
          : 14;
      const lobePts = blurVal >= 10 ? 44 : 64;
      if (activeScene.lobes) {
        for (const l of activeScene.lobes) {
          const sp = l.speed ?? 0.25;
          const ox = (l.orbitX ?? 0) * Math.sin(t * sp + l.seed);
          const oy = (l.orbitY ?? 0) * Math.cos(t * sp * 0.85 + l.seed);
          drawCausticGlassLobe(
            ctx,
            w * (l.x + ox),
            h * (l.y + oy),
            minDim * (l.rx + bass * 0.055),
            minDim * (l.ry + mids * 0.05),
            t * (0.55 + Math.abs(sp)),
            energy,
            bass,
            highs,
            l.seed,
            bands,
            glowMult,
            l.h1 ?? 2,
            l.h2 ?? 3,
            l.deform ?? 1,
            lobePts
          );
        }
      }

      // 3. Discos de eclipse / concavidades de obsidiana pura
      if (activeScene.cutouts) {
        ctx.globalCompositeOperation = 'source-over';
        for (const c of activeScene.cutouts) {
          const sp = c.speed ?? 0.22;
          const cx = w * (c.x + (c.orbitX ?? 0) * Math.sin(t * sp));
          const cy = h * (c.y + (c.orbitY ?? 0) * Math.cos(t * sp * 0.85));
          const r = minDim * c.r;
          const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
          g.addColorStop(0, '#000000');
          g.addColorStop(0.86, 'rgba(0, 0, 0, 0.96)');
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Refracción sutil dual de la portada activa + pulso de transición entre canciones
      if (mistMix > 0.01 || breath > 0.01) {
        ctx.globalCompositeOperation = 'screen';
        const coverRefract = ctx.createRadialGradient(w * 0.30, h * 0.50, 0, w * 0.36, h * 0.50, minDim * 0.78);
        coverRefract.addColorStop(0, rgba(bands.c2, (0.16 + bass * 0.12 + breath * 0.16) * Math.max(0.35, mistMix) * 1.3));
        coverRefract.addColorStop(0.55, rgba(bands.c3, (0.09 + mids * 0.09 + breath * 0.10) * Math.max(0.35, mistMix) * 1.3));
        coverRefract.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coverRefract;
        ctx.fillRect(0, 0, w, h);
      }

      // 5. Viñeta adaptativa de contraste (más profunda si la portada es clara o en modo Alto Contraste)
      ctx.globalCompositeOperation = 'source-over';
      const vignetteMax = Math.max(
        0.38,
        Math.min(0.84, 0.56 + Math.min(0.18, bands.coverLuma * 0.22) + contrastProfile.vignetteAdd)
      );
      const centerScrim = Math.max(
        0,
        Math.min(0.28, (bands.coverLuma > 0.62 ? 0.14 : 0) + (cur.contrastMode === 'high_contrast' ? 0.08 : 0))
      );
      const vignette = ctx.createRadialGradient(w * 0.5, h * 0.5, minDim * 0.26, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
      vignette.addColorStop(0, `rgba(0, 0, 0, ${centerScrim.toFixed(2)})`);
      vignette.addColorStop(1, `rgba(0, 0, 0, ${vignetteMax.toFixed(2)})`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!reducedMotion && !rafId) {
        lastMs = performance.now();
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    resize();
    rafId = requestAnimationFrame(drawFrame);
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      energySampler.reset();
      // Liberar buffer GPU del canvas al desmontar (reduce RAM/VRAM en sesiones largas)
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [shouldRender]);

  if (!shouldRender || !scene) return null;

  const baseBlurPx =
    typeof blobSettings.atmosphereBlur === 'number'
      ? Math.max(0, Math.min(48, Math.round(blobSettings.atmosphereBlur)))
      : 14;
  const blurPx =
    blobSettings.atmosphereContrastMode === 'soft_atmosphere' && baseBlurPx > 0
      ? Math.min(54, baseBlurPx + 8)
      : baseBlurPx;
  const overscan = blurPx > 0 ? 1 + Math.min(0.18, blurPx * 0.0045) : 1;
  const canvasFilter = blurPx > 0 ? `blur(${blurPx}px) saturate(124%)` : 'saturate(116%)';

  return (
    <div
      className="fixed inset-0 w-full h-full pointer-events-none select-none z-[2] overflow-hidden"
      aria-hidden="true"
    >
      <canvas
        id="atmosphere-canvas"
        data-atmosphere={scene.id}
        data-blur={blurPx}
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none"
        style={{
          transform: `translateZ(0) scale(${overscan.toFixed(3)})`,
          filter: canvasFilter,
        }}
      />
    </div>
  );
};

export default AtmosphereBackground;
