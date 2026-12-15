import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { AudioEngine } from '../../services/audioEngine';
import { createHybridAudioEnergySampler } from '../../services/hybridAudioEnergy';
import { CAUSTIC_SCENE_MAP, CAUSTIC_SCENES, type CausticSceneSpec } from '../../config/causticScenes';
import type { BackgroundAtmosphere } from '../../types/audio';
import type { AtmosphereTintMode } from '../../services/customAtmosphereService';

type Rgb = [number, number, number];
interface FresnelBands {
  c1: Rgb;
  c2: Rgb;
  c3: Rgb;
  c4: Rgb;
}

function hexToRgb(hex: string): Rgb {
  const clean = (hex || '').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [165, 198, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgba(rgb: Rgb, a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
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
  seed: number,
  bands: FresnelBands,
  glowMult: number,
  h1 = 2,
  h2 = 3,
  deformScale = 1
): void {
  const pts = 72;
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
  const g = ctx.createRadialGradient(cx - r * 0.18, cy - r * 0.18, r * 0.06, cx, cy, r * 1.1);
  g.addColorStop(0, 'rgba(16, 18, 26, 0.96)');
  g.addColorStop(0.75, 'rgba(3, 4, 8, 0.98)');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fill();

  ctx.globalCompositeOperation = 'screen';
  buildPoly(3.5); ctx.strokeStyle = rgba(bands.c1, (0.45 + bass * 0.22) * glowMult); ctx.lineWidth = 6; ctx.stroke();
  buildPoly(1.5); ctx.strokeStyle = rgba(bands.c2, (0.68 + energy * 0.22) * glowMult); ctx.lineWidth = 4; ctx.stroke();
  buildPoly(-1.0); ctx.strokeStyle = rgba(bands.c3, (0.64 + bass * 0.22) * glowMult); ctx.lineWidth = 3; ctx.stroke();
  buildPoly(0); ctx.strokeStyle = rgba([255, 255, 255], (0.82 + bass * 0.16) * glowMult); ctx.lineWidth = 1.5; ctx.stroke();
}

/**
 * AtmosphereBackground — Motor unificado de 30 Fondos Escultóricos de Obsidiana Cáustica (0.5× GPU Canvas).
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
    speed: typeof blobSettings.atmosphereSpeed === 'number' ? blobSettings.atmosphereSpeed : 1,
    glow: typeof blobSettings.atmosphereGlow === 'number' ? blobSettings.atmosphereGlow : 1,
    coverMix: typeof blobSettings.atmosphereCoverMix === 'number' ? blobSettings.atmosphereCoverMix : 0.45,
    tintMode: (blobSettings.atmosphereTintMode || 'fresnel') as AtmosphereTintMode,
  });

  stateRef.current = {
    scene,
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

    let curP: Rgb = hexToRgb(stateRef.current.primary);
    let curS: Rgb = hexToRgb(stateRef.current.secondary);
    let curA: Rgb = hexToRgb(stateRef.current.accent);

    const resize = () => {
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
      const activeScene = cur.scene;
      if (!activeScene) return;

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

      const tgtP = hexToRgb(cur.primary);
      const tgtS = hexToRgb(cur.secondary);
      const tgtA = hexToRgb(cur.accent);
      const lerpFactor = 1 - Math.exp(-dt * 4.2);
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
      const glowMult = Math.max(0.35, Math.min(1.8, cur.glow));
      const bands = getFresnelBands(cur.tintMode, pRgb, sRgb, aRgb);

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

      // 2. Volúmenes orgánicos de vidrio líquido negro
      if (activeScene.lobes) {
        for (const l of activeScene.lobes) {
          const sp = l.speed ?? 0.25;
          const ox = (l.orbitX ?? 0) * Math.sin(t * sp + l.seed);
          const oy = (l.orbitY ?? 0) * Math.cos(t * sp * 0.85 + l.seed);
          drawCausticGlassLobe(
            ctx,
            w * (l.x + ox),
            h * (l.y + oy),
            minDim * (l.rx + bass * 0.045),
            minDim * (l.ry + mids * 0.045),
            t * (0.55 + Math.abs(sp)),
            energy,
            bass,
            l.seed,
            bands,
            glowMult,
            l.h1 ?? 2,
            l.h2 ?? 3,
            l.deform ?? 1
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

      // 4. Refracción sutil del color dominante de la portada activa
      const mix = Math.max(0, Math.min(1, cur.coverMix));
      if (mix > 0.01) {
        ctx.globalCompositeOperation = 'screen';
        const coverRefract = ctx.createRadialGradient(w * 0.30, h * 0.50, 0, w * 0.36, h * 0.50, minDim * 0.72);
        coverRefract.addColorStop(0, rgba(pRgb, (0.18 + bass * 0.14) * mix * 1.5));
        coverRefract.addColorStop(0.55, rgba(sRgb, (0.10 + mids * 0.10) * mix * 1.5));
        coverRefract.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coverRefract;
        ctx.fillRect(0, 0, w, h);
      }

      // 5. Viñeta obsidiana de contraste para legibilidad de letras y UI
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

  if (!shouldRender || !scene) return null;

  const blurPx =
    typeof blobSettings.atmosphereBlur === 'number'
      ? Math.max(0, Math.min(48, Math.round(blobSettings.atmosphereBlur)))
      : 14;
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
