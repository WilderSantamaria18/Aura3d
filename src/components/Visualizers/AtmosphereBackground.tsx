import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { AudioEngine } from '../../services/audioEngine';
import { createHybridAudioEnergySampler } from '../../services/hybridAudioEnergy';
import type { BackgroundAtmosphere } from '../../types/audio';
import type { AtmosphereTintMode } from '../../services/customAtmosphereService';

type Rgb = [number, number, number];
interface FresnelBands {
  c1: Rgb;
  c2: Rgb;
  c3: Rgb;
  c4: Rgb;
}

function getFresnelBands(tint: AtmosphereTintMode, p: Rgb, s: Rgb, a: Rgb): FresnelBands {
  switch (tint) {
    case 'cover':
      return { c1: s, c2: p, c3: a, c4: p };
    case 'chrome':
      return { c1: [148, 163, 184], c2: [226, 232, 240], c3: [203, 213, 225], c4: [148, 163, 184] };
    case 'sapphire':
      return { c1: [99, 102, 241], c2: [56, 189, 248], c3: [59, 130, 246], c4: [125, 211, 252] };
    case 'gold':
      return { c1: [217, 119, 6], c2: [251, 191, 36], c3: [249, 115, 22], c4: [254, 240, 138] };
    case 'amethyst':
      return { c1: [147, 51, 234], c2: [244, 114, 182], c3: [192, 132, 252], c4: [232, 121, 249] };
    case 'fresnel':
    default:
      return { c1: [139, 92, 246], c2: [34, 211, 238], c3: [251, 146, 60], c4: [244, 63, 94] };
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [165, 198, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function normalizeMode(raw: BackgroundAtmosphere | undefined): Exclude<BackgroundAtmosphere, 'none'> | 'none' {
  if (!raw || raw === 'none') return 'none';
  if (
    raw === 'obsidian_caustic' ||
    raw === 'caustic_vortex' ||
    raw === 'caustic_prism_arc' ||
    raw === 'caustic_shards' ||
    raw === 'caustic_mercury_drops' ||
    raw === 'caustic_ribbon_helix' ||
    raw === 'caustic_cauldron' ||
    raw === 'caustic_curtain' ||
    raw === 'caustic_lens_flare' ||
    raw === 'caustic_ripple_grid' ||
    raw === 'caustic_twin_moons'
  ) {
    return raw;
  }
  if (raw === 'aurora_veil' || raw === 'sunset') return 'aurora_veil';
  if (raw === 'light_beams' || raw === 'rain') return 'light_beams';
  if (raw === 'minimal_wave' || raw === 'sand') return 'minimal_wave';
  if (raw === 'quantum_waves' || raw === 'radial_burst') return 'quantum_waves';
  return 'stardust_drift';
}

/** Dibuja un lóbulo orgánico de vidrio líquido negro con dispersión Fresnel solo en el borde curvo. */
function drawCausticGlassLobe(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  phase: number,
  energy: number,
  bass: number,
  seed: number,
  bands: FresnelBands,
  glowMult = 1
): void {
  const pts = 72;
  const buildPath = (scaleOffset: number) => {
    ctx.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const deform =
        1 +
        Math.sin(a * 2 + phase * 0.7 + seed) * (0.14 + bass * 0.06) +
        Math.cos(a * 3 - phase * 0.55 + seed * 1.7) * (0.09 + energy * 0.05) +
        Math.sin(a * 5 + phase * 0.4 + seed * 0.9) * 0.04;
      const rX = (rx + scaleOffset) * deform;
      const rY = (ry + scaleOffset) * deform;
      const x = cx + Math.cos(a) * rX;
      const y = cy + Math.sin(a) * rY;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // Interior negro obsidiana brillante (bloquea capas previas para crear volumen de vidrio fundido)
  ctx.globalCompositeOperation = 'source-over';
  buildPath(0);
  const bodyGrad = ctx.createRadialGradient(
    cx - rx * 0.2,
    cy - ry * 0.22,
    rx * 0.08,
    cx,
    cy,
    Math.max(rx, ry) * 1.15
  );
  bodyGrad.addColorStop(0, 'rgba(14, 15, 22, 0.96)');
  bodyGrad.addColorStop(0.68, 'rgba(3, 3, 6, 0.98)');
  bodyGrad.addColorStop(1, 'rgba(0, 0, 0, 0.99)');
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Bandas finas de interferencia de película delgada (Fresnel) exclusivamente en el filo curvo
  ctx.globalCompositeOperation = 'screen';
  const fringeLayers: Array<{ offset: number; width: number; color: string }> = [
    { offset: 4.5, width: 7.5, color: rgba(bands.c1, (0.42 + bass * 0.24) * glowMult) },
    { offset: 2.2, width: 5.2, color: rgba(bands.c2, (0.62 + energy * 0.24) * glowMult) },
    { offset: 0.4, width: 3.6, color: rgba(bands.c3, (0.66 + bass * 0.24) * glowMult) },
    { offset: -1.4, width: 2.8, color: rgba(bands.c4, (0.44 + energy * 0.20) * glowMult) },
    { offset: 0.0, width: 1.5, color: rgba([255, 255, 255], (0.72 + bass * 0.22) * glowMult) },
  ];

  for (const layer of fringeLayers) {
    buildPath(layer.offset);
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = layer.width;
    ctx.stroke();
  }
}

/**
 * AtmosphereBackground — Motor unificado de Fondos Reactivos a la Portada (0.5× GPU Canvas).
 *
 * - Reacciona al 100 % con los colores dominantes de la canción activa (`useChameleonPalette()`).
 * - Funciona en audio local (FFT real) y en YouTube/Spotify (pulso híbrido BPM).
 * - 5 diseños estéticos curados: Seda Líquida, Vidrio Estriado, Horizonte Líquido, Resonancia y Eclipse Portada.
 */
export const AtmosphereBackground: React.FC = () => {
  const { blobSettings, isPlaying, effectiveTier, trackBpm } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      isPlaying: s.isPlaying,
      effectiveTier: s.effectiveTier,
      trackBpm: s.currentTrack?.bpm ?? null,
    }))
  );

  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
  const palette = useChameleonPalette();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const mode = normalizeMode(blobSettings.backgroundAtmosphere);
  const shouldRender = mode !== 'none' && !isYouTubeVideoVisible;

  const stateRef = useRef({
    mode,
    isPlaying,
    primary: palette.primary || '#9ec5ff',
    secondary: palette.secondary || '#334155',
    accent: palette.accent || palette.primary || '#e2e8f0',
    tier: effectiveTier,
    bpm: trackBpm,
    speed: typeof blobSettings.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1,
    glow: typeof blobSettings.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1,
    coverMix: typeof blobSettings.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.45,
    tintMode: (blobSettings.atmosphereTintMode || 'fresnel') as AtmosphereTintMode,
  });

  stateRef.current = {
    mode,
    isPlaying,
    primary: palette.primary || '#9ec5ff',
    secondary: palette.secondary || '#334155',
    accent: palette.accent || palette.primary || '#e2e8f0',
    tier: effectiveTier,
    bpm: trackBpm,
    speed: typeof blobSettings.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1,
    glow: typeof blobSettings.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1,
    coverMix: typeof blobSettings.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.45,
    tintMode: (blobSettings.atmosphereTintMode || 'fresnel') as AtmosphereTintMode,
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

    // Transición suave de colores al cambiar de canción
    let curP: [number, number, number] = hexToRgb(stateRef.current.primary);
    let curS: [number, number, number] = hexToRgb(stateRef.current.secondary);
    let curA: [number, number, number] = hexToRgb(stateRef.current.accent);

    const resize = () => {
      // 0.5× resolución escalado suavemente por CSS → 60 fps fluidos y desenfoque orgánico gratuito
      w = Math.max(360, Math.round(window.innerWidth * 0.5));
      h = Math.max(200, Math.round(window.innerHeight * 0.5));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    const drawFrame = (now: number) => {
      rafId = 0;
      if (typeof document !== 'undefined' && document.hidden) return;

      const cur = stateRef.current;
      const minFrameMs = cur.tier === 'eco' ? 32 : 15;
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

      // Interpolar suavemente hacia los colores de la portada activa
      const tgtP = hexToRgb(cur.primary);
      const tgtS = hexToRgb(cur.secondary);
      const tgtA = hexToRgb(cur.accent);
      const lerpFactor = 1 - Math.exp(-dt * 4.2);
      for (let i = 0; i < 3; i++) {
        curP[i] += (tgtP[i] - curP[i]) * lerpFactor;
        curS[i] += (tgtS[i] - curS[i]) * lerpFactor;
        curA[i] += (tgtA[i] - curA[i]) * lerpFactor;
      }
      const pRgb: [number, number, number] = [Math.round(curP[0]), Math.round(curP[1]), Math.round(curP[2])];
      const sRgb: [number, number, number] = [Math.round(curS[0]), Math.round(curS[1]), Math.round(curS[2])];
      const aRgb: [number, number, number] = [Math.round(curA[0]), Math.round(curA[1]), Math.round(curA[2])];

      t += dt * (cur.isPlaying ? 0.55 + sig.energy * 1.15 : 0.14) * Math.max(0.2, Math.min(2.5, cur.speed));

      // Base obsidiana pura (#000000) para máximo contraste OLED en todas las esculturas cáusticas
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const minDim = Math.min(w, h);
      const energy = cur.isPlaying ? sig.energy : 0.08;
      const bass = cur.isPlaying ? sig.bass : 0.06;
      const mids = cur.isPlaying ? sig.mids : 0.05;
      const glowMult = Math.max(0.35, Math.min(1.8, cur.glow));
      const bands = getFresnelBands(cur.tintMode, pRgb, sRgb, aRgb);

      if (cur.mode === 'obsidian_caustic') {
        // ── 1. LÓBULOS CÁUSTICOS ──
        drawCausticGlassLobe(ctx, w * (0.20 + Math.sin(t * 0.24) * 0.03), h * (0.42 + Math.cos(t * 0.20) * 0.04), minDim * (0.36 + bass * 0.05), minDim * (0.44 + mids * 0.05), t * 0.65, energy, bass, 0.4, bands, glowMult);
        drawCausticGlassLobe(ctx, w * (0.31 + Math.cos(t * 0.28) * 0.03), h * (0.68 + Math.sin(t * 0.22) * 0.03), minDim * (0.24 + mids * 0.04), minDim * (0.28 + bass * 0.05), t * 0.78 + 1.4, energy, bass, 2.1, bands, glowMult);
        drawCausticGlassLobe(ctx, w * (0.14 + Math.sin(t * 0.31 + 1.1) * 0.025), h * (0.66 + Math.cos(t * 0.27) * 0.03), minDim * (0.15 + energy * 0.03), minDim * (0.17 + bass * 0.04), t * 0.92 + 2.8, energy, bass, 4.2, bands, glowMult);
      } else if (cur.mode === 'aurora_veil') {
        // ── 2. PLIEGUES MERCURIO ──
        const ribbons = 4;
        for (let r = 0; r < ribbons; r++) {
          const offsetY = h * (0.18 + r * 0.21);
          const buildRibbon = (dy: number) => {
            ctx.beginPath();
            for (let x = -20; x <= w + 20; x += 14) {
              const u = x / w;
              const y = offsetY + (u - 0.5) * h * 0.34 + Math.sin(u * 4.2 + t * (0.55 + r * 0.12) + r * 1.4) * (24 + bass * 26) + Math.cos(u * 7.0 - t * 0.4 + r) * (10 + mids * 14) + dy;
              if (x === -20) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
          };
          ctx.globalCompositeOperation = 'source-over';
          buildRibbon(0);
          ctx.lineTo(w + 20, h + 20);
          ctx.lineTo(-20, h + 20);
          ctx.closePath();
          ctx.fillStyle = r % 2 === 0 ? 'rgba(4, 5, 10, 0.94)' : 'rgba(0, 0, 0, 0.96)';
          ctx.fill();
          ctx.globalCompositeOperation = 'screen';
          const fringes: Array<{ dy: number; lw: number; color: string }> = [
            { dy: -3.5, lw: 6.5, color: rgba(bands.c1, (0.42 + bass * 0.22) * glowMult) },
            { dy: -1.6, lw: 4.5, color: rgba(bands.c2, (0.62 + energy * 0.24) * glowMult) },
            { dy: 0.4, lw: 3.2, color: rgba(bands.c3, (0.64 + bass * 0.22) * glowMult) },
            { dy: 1.8, lw: 2.4, color: rgba(bands.c4, (0.42 + energy * 0.18) * glowMult) },
            { dy: 0.0, lw: 1.4, color: rgba([255, 255, 255], (0.76 + bass * 0.20) * glowMult) },
          ];
          for (const f of fringes) {
            buildRibbon(f.dy);
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.lw;
            ctx.stroke();
          }
        }
      } else if (cur.mode === 'light_beams') {
        // ── 3. COLUMNAS OBSIDIANA ──
        const cols = cur.tier === 'eco' ? 12 : 18;
        const colW = w / cols;
        for (let i = 0; i < cols; i++) {
          const u = i / cols;
          const wave = Math.sin(u * Math.PI * 3.0 - t * 0.72 + Math.cos(u * 4.5 + t * 0.35));
          const intensity = Math.max(0, wave * 0.5 + 0.5);
          const x = i * colW;
          ctx.globalCompositeOperation = 'source-over';
          const body = ctx.createLinearGradient(x, 0, x + colW, 0);
          body.addColorStop(0, '#000000');
          body.addColorStop(0.5, 'rgba(10, 12, 18, 0.96)');
          body.addColorStop(1, '#000000');
          ctx.fillStyle = body;
          ctx.fillRect(x, 0, colW + 1, h);
          ctx.globalCompositeOperation = 'screen';
          const peak = (0.16 + intensity * (0.56 + energy * 0.26)) * glowMult;
          const rim = ctx.createLinearGradient(x + colW * 0.58, 0, x + colW, 0);
          rim.addColorStop(0, 'rgba(0,0,0,0)');
          rim.addColorStop(0.28, rgba(bands.c1, peak * 0.55));
          rim.addColorStop(0.52, rgba(bands.c2, peak * 0.85));
          rim.addColorStop(0.68, rgba([255, 255, 255], peak * 0.92));
          rim.addColorStop(0.84, rgba(bands.c3, peak * 0.80));
          rim.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rim;
          ctx.fillRect(x + colW * 0.58, 0, colW * 0.44, h);
        }
      } else if (cur.mode === 'minimal_wave') {
        // ── 4. HORIZONTE CÁUSTICO ──
        const horizonY = h * 0.56;
        const buildWave = (dy: number) => {
          ctx.beginPath();
          const amp = 14 + bass * 24;
          for (let x = 0; x <= w; x += 10) {
            const y = horizonY + Math.sin(x * 0.0085 + t * 0.85) * amp + Math.cos(x * 0.0048 - t * 0.52) * (amp * 0.55) + dy;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        };
        ctx.globalCompositeOperation = 'source-over';
        buildWave(0);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        const deep = ctx.createLinearGradient(0, horizonY - 20, 0, h);
        deep.addColorStop(0, 'rgba(8, 10, 16, 0.98)');
        deep.addColorStop(1, '#000000');
        ctx.fillStyle = deep;
        ctx.fill();
        ctx.globalCompositeOperation = 'screen';
        const layers: Array<{ dy: number; lw: number; color: string }> = [
          { dy: -4, lw: 8, color: rgba(bands.c1, (0.46 + bass * 0.24) * glowMult) },
          { dy: -1.8, lw: 5.5, color: rgba(bands.c2, (0.70 + energy * 0.24) * glowMult) },
          { dy: 0.6, lw: 4, color: rgba(bands.c3, (0.72 + bass * 0.22) * glowMult) },
          { dy: 2.4, lw: 3, color: rgba(bands.c4, (0.48 + energy * 0.18) * glowMult) },
          { dy: 0, lw: 1.8, color: rgba([255, 255, 255], (0.84 + bass * 0.16) * glowMult) },
        ];
        for (const l of layers) {
          buildWave(l.dy);
          ctx.strokeStyle = l.color;
          ctx.lineWidth = l.lw;
          ctx.stroke();
        }
      } else if (cur.mode === 'quantum_waves') {
        // ── 5. ANILLOS DE CRISTAL ──
        const cx = w * 0.5;
        const cy = h * 0.5;
        const rings = 5;
        for (let i = rings - 1; i >= 0; i--) {
          const progress = (t * 0.18 + i / rings) % 1;
          const baseR = minDim * (0.12 + progress * 0.66) * (1 + bass * 0.08);
          const fade = Math.sin(progress * Math.PI);
          if (fade <= 0.02) continue;
          const buildOrganicRing = (dr: number) => {
            ctx.beginPath();
            const pts = 64;
            for (let k = 0; k <= pts; k++) {
              const a = (k / pts) * Math.PI * 2;
              const wobble = 1 + Math.sin(a * 3 + t * 0.7 + i) * 0.06 + Math.cos(a * 2 - t * 0.5 + i * 1.3) * 0.05;
              const r = (baseR + dr) * wobble;
              const px = cx + Math.cos(a) * r;
              const py = cy + Math.sin(a) * r;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          };
          ctx.globalCompositeOperation = 'screen';
          const fringes: Array<{ dr: number; lw: number; color: string }> = [
            { dr: 3.2, lw: 5.5, color: rgba(bands.c1, fade * (0.45 + bass * 0.25) * glowMult) },
            { dr: 1.4, lw: 3.8, color: rgba(bands.c2, fade * (0.68 + energy * 0.25) * glowMult) },
            { dr: -0.6, lw: 2.8, color: rgba(bands.c3, fade * (0.68 + bass * 0.22) * glowMult) },
            { dr: 0, lw: 1.4, color: rgba([255, 255, 255], fade * (0.78 + bass * 0.20) * glowMult) },
          ];
          for (const f of fringes) {
            buildOrganicRing(f.dr);
            ctx.strokeStyle = f.color;
            ctx.lineWidth = f.lw;
            ctx.stroke();
          }
        }
      } else if (cur.mode === 'caustic_vortex') {
        // ── 7. VÓRTICE CÁUSTICO: Espiral de vidrio líquido negro con brazos Fresnel ──
        const cx = w * 0.5;
        const cy = h * 0.5;
        ctx.globalCompositeOperation = 'screen';
        for (let arm = 0; arm < 3; arm++) {
          const baseAngle = t * 0.45 + (arm * Math.PI * 2) / 3;
          const drawArm = (off: number, lw: number, color: string) => {
            ctx.beginPath();
            for (let s = 0; s <= 56; s++) {
              const u = s / 56;
              const ang = baseAngle + u * 4.4;
              const rad = minDim * (0.06 + u * 0.62) * (1 + bass * 0.08) + off;
              const px = cx + Math.cos(ang) * rad;
              const py = cy + Math.sin(ang) * rad;
              if (s === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = lw;
            ctx.stroke();
          };
          drawArm(4, 6.5, rgba(bands.c1, (0.42 + bass * 0.24) * glowMult));
          drawArm(1.6, 4.4, rgba(bands.c2, (0.68 + energy * 0.22) * glowMult));
          drawArm(-1.2, 3.2, rgba(bands.c3, (0.66 + bass * 0.20) * glowMult));
          drawArm(0, 1.5, rgba([255, 255, 255], (0.78 + bass * 0.18) * glowMult));
        }
      } else if (cur.mode === 'caustic_prism_arc') {
        // ── 8. ARCO PRISMÁTICO: Cúpula monumental de cristal obsidiana ──
        const cx = w * 0.5;
        const cy = h * 1.14;
        const rx = w * (0.64 + bass * 0.04);
        const ry = h * (0.78 + mids * 0.05);
        drawCausticGlassLobe(ctx, cx, cy, rx, ry, t * 0.35, energy * 0.5, bass * 0.6, 0.8, bands, glowMult);
      } else if (cur.mode === 'caustic_shards') {
        // ── 9. FACETAS OBSIDIANA: Polígonos de vidrio volcánico con aristas Fresnel ──
        const polys = [
          { cx: w * 0.22, cy: h * 0.36, r: minDim * 0.34, sides: 5, rot: t * 0.18 },
          { cx: w * 0.76, cy: h * 0.64, r: minDim * 0.30, sides: 6, rot: -t * 0.15 + 1.1 },
          { cx: w * 0.42, cy: h * 0.74, r: minDim * 0.22, sides: 4, rot: t * 0.22 + 2.2 },
        ];
        for (const p of polys) {
          const buildPoly = (dr: number) => {
            ctx.beginPath();
            for (let i = 0; i <= p.sides; i++) {
              const a = p.rot + (i / p.sides) * Math.PI * 2;
              const r = (p.r + dr) * (1 + bass * 0.06);
              const px = p.cx + Math.cos(a) * r;
              const py = p.cy + Math.sin(a) * r;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          };
          ctx.globalCompositeOperation = 'source-over';
          buildPoly(0);
          ctx.fillStyle = 'rgba(4, 5, 10, 0.96)';
          ctx.fill();
          ctx.globalCompositeOperation = 'screen';
          buildPoly(3.5); ctx.strokeStyle = rgba(bands.c1, (0.45 + bass * 0.22) * glowMult); ctx.lineWidth = 6; ctx.stroke();
          buildPoly(1.5); ctx.strokeStyle = rgba(bands.c2, (0.68 + energy * 0.22) * glowMult); ctx.lineWidth = 4; ctx.stroke();
          buildPoly(-1.0); ctx.strokeStyle = rgba(bands.c3, (0.64 + bass * 0.22) * glowMult); ctx.lineWidth = 3; ctx.stroke();
          buildPoly(0); ctx.strokeStyle = rgba([255, 255, 255], (0.82 + bass * 0.16) * glowMult); ctx.lineWidth = 1.5; ctx.stroke();
        }
      } else if (cur.mode === 'caustic_mercury_drops') {
        // ── 10. GOTAS MERCURIO: Esferas flotantes de vidrio fundido ──
        const drops = [
          { x: 0.22, y: 0.34, r: 0.19, s: 0.5 },
          { x: 0.74, y: 0.28, r: 0.14, s: 1.7 },
          { x: 0.66, y: 0.70, r: 0.22, s: 2.9 },
          { x: 0.28, y: 0.76, r: 0.12, s: 4.1 },
          { x: 0.48, y: 0.48, r: 0.10, s: 5.3 },
        ];
        for (const d of drops) {
          drawCausticGlassLobe(
            ctx,
            w * (d.x + Math.sin(t * 0.32 + d.s) * 0.045),
            h * (d.y + Math.cos(t * 0.28 + d.s) * 0.045),
            minDim * (d.r + bass * 0.03),
            minDim * (d.r * 1.08 + mids * 0.03),
            t * 0.7 + d.s,
            energy,
            bass,
            d.s,
            bands,
            glowMult
          );
        }
      } else if (cur.mode === 'caustic_ribbon_helix') {
        // ── 11. HÉLICE LÍQUIDA: Doble cinta entrelazada con dispersión cruzada ──
        ctx.globalCompositeOperation = 'screen';
        for (let strand = 0; strand < 2; strand++) {
          const sign = strand === 0 ? 1 : -1;
          const buildStrand = (dy: number) => {
            ctx.beginPath();
            for (let x = 0; x <= w; x += 10) {
              const u = x / w;
              const y = h * 0.5 + Math.sin(u * Math.PI * 3.0 + t * 0.85 + strand * Math.PI) * (h * 0.22 + bass * 28) * sign + dy;
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
          };
          buildStrand(4 * sign); ctx.strokeStyle = rgba(bands.c1, (0.45 + bass * 0.24) * glowMult); ctx.lineWidth = 7; ctx.stroke();
          buildStrand(1.8 * sign); ctx.strokeStyle = rgba(bands.c2, (0.72 + energy * 0.22) * glowMult); ctx.lineWidth = 4.6; ctx.stroke();
          buildStrand(-1.5 * sign); ctx.strokeStyle = rgba(bands.c3, (0.68 + bass * 0.22) * glowMult); ctx.lineWidth = 3.4; ctx.stroke();
          buildStrand(0); ctx.strokeStyle = rgba([255, 255, 255], (0.85 + bass * 0.14) * glowMult); ctx.lineWidth = 1.6; ctx.stroke();
        }
      } else if (cur.mode === 'caustic_cauldron') {
        // ── 12. CRÁTER LUNAR: Concavidad obsidiana con borde Fresnel interior ──
        const cx = w * 0.5;
        const cy = h * 0.5;
        const r = minDim * (0.46 + bass * 0.05);
        drawCausticGlassLobe(ctx, cx, cy, r * 1.08, r, t * 0.42, energy, bass, 2.4, bands, glowMult);
        ctx.globalCompositeOperation = 'source-over';
        const inner = ctx.createRadialGradient(cx, cy, r * 0.12, cx, cy, r * 0.82);
        inner.addColorStop(0, '#000000');
        inner.addColorStop(0.84, 'rgba(0, 0, 0, 0.96)');
        inner.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = inner;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
        ctx.fill();
      } else if (cur.mode === 'caustic_curtain') {
        // ── 13. VELO DE CRISTAL: Cortina ondulante suspendida desde arriba ──
        for (let k = 0; k < 5; k++) {
          const baseY = h * (0.14 + k * 0.14);
          const buildFold = (dy: number) => {
            ctx.beginPath();
            for (let x = 0; x <= w; x += 12) {
              const u = x / w;
              const y = baseY + Math.sin(u * Math.PI * 2.5 + t * 0.65 + k * 0.9) * (26 + bass * 24) + dy;
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
          };
          ctx.globalCompositeOperation = 'source-over';
          buildFold(0);
          ctx.lineTo(w, 0);
          ctx.lineTo(0, 0);
          ctx.closePath();
          ctx.fillStyle = 'rgba(3, 4, 8, 0.72)';
          ctx.fill();
          ctx.globalCompositeOperation = 'screen';
          buildFold(3); ctx.strokeStyle = rgba(bands.c1, (0.40 + bass * 0.20) * glowMult); ctx.lineWidth = 6; ctx.stroke();
          buildFold(1.2); ctx.strokeStyle = rgba(bands.c2, (0.64 + energy * 0.22) * glowMult); ctx.lineWidth = 3.8; ctx.stroke();
          buildFold(-1); ctx.strokeStyle = rgba(bands.c3, (0.58 + bass * 0.20) * glowMult); ctx.lineWidth = 2.6; ctx.stroke();
          buildFold(0); ctx.strokeStyle = rgba([255, 255, 255], (0.76 + bass * 0.18) * glowMult); ctx.lineWidth = 1.3; ctx.stroke();
        }
      } else if (cur.mode === 'caustic_lens_flare') {
        // ── 14. LENTE ANAMÓRFICA: Haz horizontal cinematográfico + elipse obsidiana ──
        const cx = w * (0.5 + Math.sin(t * 0.24) * 0.08);
        const cy = h * 0.5;
        ctx.globalCompositeOperation = 'screen';
        const streak = ctx.createLinearGradient(0, cy - 18, 0, cy + 18);
        streak.addColorStop(0, 'rgba(0,0,0,0)');
        streak.addColorStop(0.28, rgba(bands.c1, (0.36 + bass * 0.22) * glowMult));
        streak.addColorStop(0.45, rgba(bands.c2, (0.72 + energy * 0.24) * glowMult));
        streak.addColorStop(0.50, rgba([255, 255, 255], (0.90 + bass * 0.10) * glowMult));
        streak.addColorStop(0.58, rgba(bands.c3, (0.68 + bass * 0.22) * glowMult));
        streak.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = streak;
        ctx.fillRect(0, cy - 18, w, 36);
        drawCausticGlassLobe(ctx, cx, cy, minDim * (0.34 + bass * 0.04), minDim * (0.20 + mids * 0.03), t * 0.5, energy, bass, 3.3, bands, glowMult);
      } else if (cur.mode === 'caustic_ripple_grid') {
        // ── 15. MALLA LÍQUIDA: Líneas topográficas fluidas de obsidiana ──
        ctx.globalCompositeOperation = 'screen';
        const lines = cur.tier === 'eco' ? 7 : 11;
        for (let r = 0; r < lines; r++) {
          const y0 = h * ((r + 0.8) / (lines + 0.6));
          const buildLine = (dy: number) => {
            ctx.beginPath();
            for (let x = 0; x <= w; x += 14) {
              const u = x / w;
              const y = y0 + Math.sin(u * 5.2 + t * 0.72 + r * 0.55) * (14 + bass * 20) + Math.cos(u * 2.8 - t * 0.45 + r) * (8 + mids * 10) + dy;
              if (x === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
          };
          const bandColor = r % 3 === 0 ? bands.c2 : r % 3 === 1 ? bands.c3 : bands.c1;
          buildLine(1.5); ctx.strokeStyle = rgba(bandColor, (0.46 + energy * 0.28) * glowMult); ctx.lineWidth = 3.2; ctx.stroke();
          buildLine(0); ctx.strokeStyle = rgba([255, 255, 255], (0.38 + bass * 0.26) * glowMult); ctx.lineWidth = 1.1; ctx.stroke();
        }
      } else if (cur.mode === 'caustic_twin_moons') {
        // ── 16. ECLIPSES GEMELOS: Dos discos de obsidiana orbitando en diagonal ──
        const r1 = minDim * (0.30 + bass * 0.05);
        const r2 = minDim * (0.24 + mids * 0.04);
        const ax = w * (0.28 + Math.sin(t * 0.26) * 0.05);
        const ay = h * (0.36 + Math.cos(t * 0.22) * 0.05);
        const bx = w * (0.72 - Math.sin(t * 0.26) * 0.05);
        const by = h * (0.64 - Math.cos(t * 0.22) * 0.05);
        drawCausticGlassLobe(ctx, ax, ay, r1, r1 * 1.03, t * 0.55, energy, bass, 1.0, bands, glowMult);
        drawCausticGlassLobe(ctx, bx, by, r2, r2 * 1.03, t * 0.62 + 2.0, energy, bass, 3.6, bands, glowMult);
      } else {
        // ── 6. ECLIPSE CÁUSTICO ──
        const ex = w * (0.28 + Math.sin(t * 0.24) * 0.04);
        const ey = h * (0.50 + Math.cos(t * 0.20) * 0.04);
        const outerR = minDim * (0.40 + bass * 0.07);
        drawCausticGlassLobe(ctx, ex, ey, outerR, outerR * 1.04, t * 0.55, energy, bass, 1.2, bands, glowMult);
        ctx.globalCompositeOperation = 'source-over';
        const discR = outerR * 0.84;
        const discGrad = ctx.createRadialGradient(ex + outerR * 0.22, ey, discR * 0.1, ex + outerR * 0.22, ey, discR);
        discGrad.addColorStop(0, '#000000');
        discGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0.96)');
        discGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = discGrad;
        ctx.beginPath();
        ctx.arc(ex + outerR * 0.22, ey, discR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Refracción del color de la portada activa controlada por `atmosphereCoverMix`
      const mix = Math.max(0, Math.min(1, cur.coverMix));
      if (mix > 0.01) {
        ctx.globalCompositeOperation = 'screen';
        const coverRefract = ctx.createRadialGradient(w * 0.28, h * 0.52, 0, w * 0.35, h * 0.52, minDim * 0.72);
        coverRefract.addColorStop(0, rgba(pRgb, (0.18 + bass * 0.14) * mix * 1.5));
        coverRefract.addColorStop(0.55, rgba(sRgb, (0.10 + mids * 0.10) * mix * 1.5));
        coverRefract.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coverRefract;
        ctx.fillRect(0, 0, w, h);
      }

      // Viñeta obsidiana de contraste para legibilidad de letras y UI
      ctx.globalCompositeOperation = 'source-over';
      const vignette = ctx.createRadialGradient(w * 0.5, h * 0.5, minDim * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.80);
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const onVisibility = () => {
      if (!document.hidden && !reducedMotion && !rafId) {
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
    };
  }, [shouldRender]);

  if (!shouldRender) return null;

  // Difuminado óptico controlado por el usuario (0–48 px, por defecto 14 px) — estático en GPU
  const blurPx =
    typeof blobSettings.atmosphereBlur === 'number'
      ? Math.max(0, Math.min(48, Math.round(blobSettings.atmosphereBlur)))
      : 14;
  const overscan = blurPx > 0 ? 1 + Math.min(0.18, blurPx * 0.0045) : 1;
  const canvasFilter =
    blurPx > 0 ? `blur(${blurPx}px) saturate(124%)` : 'saturate(116%)';

  return (
    <div
      className="fixed inset-0 w-full h-full pointer-events-none select-none z-[2] overflow-hidden"
      aria-hidden="true"
    >
      <canvas
        id="atmosphere-canvas"
        data-atmosphere={mode}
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
