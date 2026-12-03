import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { getStudioMood, useAestheticStore } from '../../stores/aestheticStore';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { useVisualizer } from '../../hooks/useVisualizer';
import { QUALITY_PROFILES, canvasDprFor } from '../../utils/qualityProfile';
import { hexToRgba } from '../../types/audio';

interface BokehDrop {
  x: number;
  y: number;
  radius: number;
  vy: number;
  vx: number;
  depth: number;
  phase: number;
  alpha: number;
  hasStreak: boolean;
}

interface ObservatoryStar {
  x: number;
  y: number;
  plane: 0 | 1 | 2;
  radius: number;
  phase: number;
  temp: string;
  alpha: number;
}

interface AnamorphicGhost {
  offset: number;
  rx: number;
  ry: number;
  alpha: number;
  warm: boolean;
}

const STAR_TEMPERATURES = ['#f7f3e8', '#e6effa', '#cfe2ff', '#f3e7d3', '#dce7f5'];

/**
 * AtmosphereBackground — Fondos Ópticos Arquitectónicos en Canvas 2D (desactivado por defecto).
 *
 * Rediseño curado sin efectos genéricos:
 *  - light_beams:   Caústicas de Cristal (bandas refractivas en vidrio curvo)
 *  - quantum_waves: Topografía Acústica (curvas de nivel armónicas con profundidad)
 *  - stardust_drift: Velo de Seda (cortinas fluidas en campo vectorial)
 *  - sunset:        Skyspace Ámbar (horizonte lumínico arquitectónico estilo Turrell)
 *  - rain:          Bokeh en Cristal (gotas desenfocadas con brillo especular)
 *  - stars:         Observatorio Profundo (paralaje astronómico con micro-constelaciones)
 *  - radial_burst:  Lente Anamórfica (barrido óptico horizontal de cine)
 *  - sand:          Dunas Cinéticas (relieve cimático de ondas con crestas luminosas)
 */
export const AtmosphereBackground: React.FC = () => {
  const {
    blobSettings,
    isLucid,
    lucidTheme,
    autoMode,
    dynamicColor,
    isPlaying,
    isMicActive,
    musicSensitivity,
    effectiveTier,
  } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      autoMode: s.autoMode,
      dynamicColor: s.dynamicColor,
      isPlaying: s.isPlaying,
      isMicActive: s.isMicActive,
      musicSensitivity: s.musicSensitivity,
      effectiveTier: s.effectiveTier,
    }))
  );

  const studioMood = useAestheticStore((s) => s.studioMood);
  const isYouTubeVideoVisible = useAestheticStore((s) => s.isYouTubeVideoVisible);
  const chameleon = useChameleonPalette();
  const { getSmoothedData } = useVisualizer(0.2);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const atmosphere = blobSettings.backgroundAtmosphere || 'none';
  const atmosphereBlend = blobSettings.atmosphereBlend || 'none';

  const customBg = blobSettings.customBackgroundImage;
  const hasAnyBackground = Boolean(customBg);

  const atmoSpeed = blobSettings.atmosphereSpeed || 1.0;
  const atmoGlow = blobSettings.atmosphereGlow || 1.0;
  const atmoSmoothing = blobSettings.atmosphereSmoothing || 0.2;

  const activeMood = getStudioMood(studioMood);
  const primaryColor = isLucid
    ? lucidTheme?.primary || '#7dd3fc'
    : studioMood !== 'cover'
      ? activeMood.primary
      : autoMode && dynamicColor
        ? dynamicColor
        : chameleon.primary || '#b8d4ff';

  const secondaryColor = isLucid
    ? lucidTheme?.secondary || '#a78bfa'
    : studioMood !== 'cover'
      ? activeMood.secondary
      : chameleon.secondary || '#475569';

  const prevBassRef = useRef(0);
  const smoothedBassRef = useRef(0);
  const smoothedMidsRef = useRef(0);
  const smoothedHighsRef = useRef(0);
  const smoothedEnergyRef = useRef(0);
  const kickImpulseRef = useRef(0);

  const currentAtmosphereRef = useRef<string>(atmosphere);
  const transitionAlphaRef = useRef(1.0);

  const bokehRef = useRef<BokehDrop[]>([]);
  const observatoryRef = useRef<ObservatoryStar[]>([]);
  const anamorphicGhostsRef = useRef<AnamorphicGhost[]>([]);

  useEffect(() => {
    if (currentAtmosphereRef.current !== atmosphere) {
      currentAtmosphereRef.current = atmosphere;
      transitionAlphaRef.current = 0.15;
    }
  }, [atmosphere]);

  // Pools geométricos persistentes (cero asignaciones por frame)
  useEffect(() => {
    const bokeh: BokehDrop[] = [];
    for (let i = 0; i < 42; i++) {
      const depth = Math.random();
      bokeh.push({
        x: Math.random(),
        y: Math.random(),
        radius: 10 + depth * 44,
        vy: 0.008 + depth * 0.022,
        vx: (Math.random() - 0.5) * 0.0025,
        depth,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.06 + (1 - depth) * 0.14,
        hasStreak: depth > 0.72 && i % 3 === 0,
      });
    }
    bokehRef.current = bokeh;

    const stars: ObservatoryStar[] = [];
    for (let i = 0; i < 150; i++) {
      const plane: 0 | 1 | 2 = i < 95 ? 0 : i < 132 ? 1 : 2;
      stars.push({
        x: Math.random(),
        y: Math.random(),
        plane,
        radius: plane === 0 ? 0.65 + Math.random() * 0.5 : plane === 1 ? 1.0 + Math.random() * 0.7 : 1.45 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        temp: STAR_TEMPERATURES[i % STAR_TEMPERATURES.length],
        alpha: plane === 0 ? 0.28 + Math.random() * 0.24 : plane === 1 ? 0.42 + Math.random() * 0.3 : 0.65 + Math.random() * 0.3,
      });
    }
    observatoryRef.current = stars;

    anamorphicGhostsRef.current = [
      { offset: -0.34, rx: 46, ry: 22, alpha: 0.14, warm: false },
      { offset: -0.18, rx: 24, ry: 14, alpha: 0.18, warm: true },
      { offset: 0.21, rx: 32, ry: 17, alpha: 0.16, warm: false },
      { offset: 0.38, rx: 58, ry: 26, alpha: 0.11, warm: true },
    ];
  }, []);

  const qualityRef = useRef(QUALITY_PROFILES[effectiveTier]);
  useEffect(() => {
    qualityRef.current = QUALITY_PROFILES[effectiveTier];
  }, [effectiveTier]);

  useEffect(() => {
    const handleResize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = canvasDprFor(qualityRef.current, window.devicePixelRatio);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [effectiveTier]);

  useEffect(() => {
    if (atmosphere === 'none' || isYouTubeVideoVisible) {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    let animId = 0;
    let lastTime = performance.now();

    const render = (timeMs: number) => {
      animId = 0;
      if (document.hidden) return;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dt = Math.min(0.05, Math.max(0.001, (timeMs - lastTime) / 1000));
      lastTime = timeMs;

      const dpr = canvasDprFor(qualityRef.current, window.devicePixelRatio);
      const targetW = Math.round(window.innerWidth * dpr);
      const targetH = Math.round(window.innerHeight * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        canvas.style.width = `${window.innerWidth}px`;
        canvas.style.height = `${window.innerHeight}px`;
      }

      const width = targetW / dpr;
      const height = targetH / dpr;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxDim = Math.hypot(width, height) * 0.5;
      const speedScale = reducedMotion ? 0.2 : atmoSpeed;
      const timeSec = timeMs * 0.001 * speedScale;

      if (transitionAlphaRef.current < 1.0) {
        transitionAlphaRef.current = Math.min(1.0, transitionAlphaRef.current + dt * 2.4);
      }
      const transitionAlpha = transitionAlphaRef.current;

      // Análisis FFT suavizado
      const audioData = getSmoothedData();
      const sens = musicSensitivity || 0.75;
      const isLive = isPlaying || isMicActive;
      const rawBass = isLive ? (audioData.bass || 0) * sens : 0;
      const rawMids = isLive ? (audioData.mids || 0) * sens : 0;
      const rawHighs = isLive ? (audioData.highs || 0) * sens : 0;
      const rawEnergy = isLive ? (audioData.energy || 0) * sens : 0;

      const smoothFactor = Math.max(0.06, Math.min(0.32, atmoSmoothing));
      smoothedBassRef.current += (rawBass - smoothedBassRef.current) * smoothFactor;
      smoothedMidsRef.current += (rawMids - smoothedMidsRef.current) * smoothFactor;
      smoothedHighsRef.current += (rawHighs - smoothedHighsRef.current) * smoothFactor;
      smoothedEnergyRef.current += (rawEnergy - smoothedEnergyRef.current) * smoothFactor;

      const sBass = smoothedBassRef.current;
      const sMids = smoothedMidsRef.current;
      const sHighs = smoothedHighsRef.current;
      const sEnergy = smoothedEnergyRef.current;

      const bassDelta = sBass - prevBassRef.current;
      prevBassRef.current = sBass;
      if (bassDelta > 0.035 && sBass > 0.24) {
        kickImpulseRef.current = Math.min(1, kickImpulseRef.current + bassDelta * 3.2);
      }
      kickImpulseRef.current *= Math.pow(0.06, dt);
      const kick = kickImpulseRef.current;

      const isEco = effectiveTier === 'eco';
      const glowMult = Math.min(1.8, Math.max(0.35, atmoGlow));

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const paintObsidianBase = (topTint: string, bottomTint: string) => {
        if (hasAnyBackground) return;
        const base = ctx.createLinearGradient(0, 0, 0, height);
        base.addColorStop(0, topTint);
        base.addColorStop(0.55, '#05070e');
        base.addColorStop(1, bottomTint);
        ctx.fillStyle = base;
        ctx.fillRect(0, 0, width, height);
      };

      const renderMode = (mode: string, modeAlpha: number) => {
        ctx.save();
        ctx.globalAlpha = modeAlpha;

        if (mode === 'none') {
          ctx.restore();
          return;
        }

        // ── 1. light_beams → Caústicas de Cristal (Refractive Optical Glass Bands) ──
        if (mode === 'light_beams') {
          paintObsidianBase('#060913', '#04060c');

          // Resplandor vítreo superior muy contenido
          const topBloom = ctx.createRadialGradient(cx, height * 0.14, 10, cx, height * 0.22, maxDim * 0.9);
          topBloom.addColorStop(0, hexToRgba(primaryColor, 0.12 * glowMult));
          topBloom.addColorStop(0.55, hexToRgba(secondaryColor, 0.05 * glowMult));
          topBloom.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = topBloom;
          ctx.fillRect(0, 0, width, height);

          const ribbonCount = isEco ? 3 : 5;
          const segments = isEco ? 28 : 48;
          ctx.globalCompositeOperation = 'screen';

          for (let r = 0; r < ribbonCount; r++) {
            const norm = r / Math.max(1, ribbonCount - 1);
            const yBase = height * (0.18 + norm * 0.64);
            const bandThickness = (34 + norm * 42) * (1 + sBass * 0.35);
            const freqA = 0.0022 + r * 0.00045;
            const freqB = 0.0041 - r * 0.0003;
            const phase = timeSec * (0.28 + r * 0.06) + r * 1.35;
            const amp = (26 + r * 12) * (1 + sMids * 0.55);

            const col = r % 2 === 0 ? primaryColor : secondaryColor;
            const grad = ctx.createLinearGradient(0, yBase - bandThickness, 0, yBase + bandThickness);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(0.35, hexToRgba(col, Math.min(0.24, (0.075 + sEnergy * 0.07) * glowMult)));
            grad.addColorStop(0.52, `rgba(255,255,255,${Math.min(0.22, (0.06 + sHighs * 0.08 + kick * 0.06) * glowMult)})`);
            grad.addColorStop(0.72, hexToRgba(col, Math.min(0.16, (0.05 + sBass * 0.05) * glowMult)));
            grad.addColorStop(1, 'rgba(255,255,255,0)');

            ctx.beginPath();
            for (let i = 0; i <= segments; i++) {
              const u = i / segments;
              const x = u * width;
              const wave =
                Math.sin(x * freqA + phase) * amp +
                Math.cos(x * freqB - phase * 0.72) * (amp * 0.48);
              const y = yBase + wave - bandThickness * 0.5;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            for (let i = segments; i >= 0; i--) {
              const u = i / segments;
              const x = u * width;
              const wave =
                Math.sin(x * freqA + phase) * amp +
                Math.cos(x * freqB - phase * 0.72) * (amp * 0.48);
              const pinch = 0.55 + 0.45 * Math.sin(u * Math.PI + phase * 0.5);
              const y = yBase + wave + bandThickness * pinch;
              ctx.lineTo(x, y);
            }
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();

            // Filo especular fino en la cresta de refracción
            ctx.beginPath();
            for (let i = 0; i <= segments; i++) {
              const u = i / segments;
              const x = u * width;
              const wave =
                Math.sin(x * freqA + phase) * amp +
                Math.cos(x * freqB - phase * 0.72) * (amp * 0.48);
              const y = yBase + wave;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = hexToRgba('#ffffff', Math.min(0.24, (0.065 + sHighs * 0.1 + kick * 0.08) * glowMult));
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }
        }

        // ── 2. quantum_waves → Topografía Acústica (Harmonic Contour Isolines) ──
        else if (mode === 'quantum_waves') {
          paintObsidianBase('#050811', '#03050a');

          const lines = isEco ? 11 : 17;
          const cols = isEco ? 44 : 76;
          const t = timeSec * 0.45;

          for (let l = 0; l < lines; l++) {
            const norm = l / (lines - 1);
            const yBase = height * (0.1 + norm * 0.8);
            const depthWeight = Math.sin(norm * Math.PI);
            const isAccent = l % 4 === 0;

            ctx.beginPath();
            for (let c = 0; c <= cols; c++) {
              const u = c / cols;
              const x = u * width;
              const dx = (x - cx) / Math.max(1, width * 0.5);
              const dy = (yBase - cy) / Math.max(1, height * 0.5);
              const radial = Math.hypot(dx, dy);

              // Interferencia armónica suave + onda radial en graves
              const terrain =
                Math.sin(u * Math.PI * 3.0 + t + l * 0.42) * (12 + sMids * 20) +
                Math.cos(u * Math.PI * 5.2 - t * 0.65 - l * 0.28) * (6 + sHighs * 11);
              const bassRipple =
                Math.sin(radial * 7.5 - t * 2.4) *
                Math.exp(-radial * 1.15) *
                (8 + sBass * 34 + kick * 22);

              const y = yBase + (terrain + bassRipple) * (0.45 + depthWeight * 0.7);
              if (c === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }

            const alpha = Math.min(
              0.5,
              (isAccent ? 0.18 : 0.085) * (0.55 + depthWeight * 0.85) * (1 + sEnergy * 0.5) * glowMult
            );
            ctx.strokeStyle = isAccent
              ? hexToRgba(primaryColor, alpha)
              : hexToRgba('#e2e8f0', alpha * 0.72);
            ctx.lineWidth = isAccent ? 1.15 : 0.72;
            ctx.stroke();
          }
        }

        // ── 3. stardust_drift → Velo de Seda (Flow-Field Silk Curtains) ──
        else if (mode === 'stardust_drift') {
          paintObsidianBase('#060812', '#04050b');
          ctx.globalCompositeOperation = 'screen';

          const curtains = isEco ? 3 : 4;
          const steps = isEco ? 32 : 54;
          const t = timeSec * 0.24;

          for (let c = 0; c < curtains; c++) {
            const cNorm = c / Math.max(1, curtains - 1);
            const anchorY = height * (0.28 + cNorm * 0.44);
            const ribbonH = height * (0.14 + (c % 2) * 0.08) * (1 + sBass * 0.25);
            const col = c % 2 === 0 ? primaryColor : secondaryColor;

            const fillGrad = ctx.createLinearGradient(0, anchorY - ribbonH, 0, anchorY + ribbonH);
            fillGrad.addColorStop(0, 'rgba(0,0,0,0)');
            fillGrad.addColorStop(0.45, hexToRgba(col, Math.min(0.2, (0.065 + sEnergy * 0.055) * glowMult)));
            fillGrad.addColorStop(0.65, hexToRgba('#ffffff', Math.min(0.11, (0.03 + sMids * 0.04) * glowMult)));
            fillGrad.addColorStop(1, 'rgba(0,0,0,0)');

            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const u = i / steps;
              const x = u * width;
              const sway =
                Math.sin(u * Math.PI * 2.1 + t + c * 1.4) * (42 + sMids * 36) +
                Math.cos(u * Math.PI * 3.7 - t * 0.8 + c) * 18;
              const y = anchorY + sway - ribbonH * 0.55;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            for (let i = steps; i >= 0; i--) {
              const u = i / steps;
              const x = u * width;
              const sway =
                Math.sin(u * Math.PI * 2.1 + t + c * 1.4) * (42 + sMids * 36) +
                Math.cos(u * Math.PI * 3.7 - t * 0.8 + c) * 18;
              const fold = Math.sin(u * Math.PI * 1.6 - t * 0.5 + c * 0.8) * ribbonH * 0.45;
              ctx.lineTo(x, anchorY + sway + ribbonH * 0.5 + fold);
            }
            ctx.closePath();
            ctx.fillStyle = fillGrad;
            ctx.fill();

            // Doblez de seda superior ultrafino
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const u = i / steps;
              const x = u * width;
              const sway =
                Math.sin(u * Math.PI * 2.1 + t + c * 1.4) * (42 + sMids * 36) +
                Math.cos(u * Math.PI * 3.7 - t * 0.8 + c) * 18;
              const y = anchorY + sway - ribbonH * 0.55;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = hexToRgba(col, Math.min(0.32, (0.12 + sHighs * 0.12) * glowMult));
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
        }

        // ── 4. sunset → Skyspace Ámbar (Architectural Light-Well Horizon) ──
        else if (mode === 'sunset') {
          const breathe = 0.5 + 0.5 * Math.sin(timeSec * 0.35);
          const horizonY = height * (0.64 - sBass * 0.03);

          if (!hasAnyBackground) {
            const sky = ctx.createLinearGradient(0, 0, 0, height);
            sky.addColorStop(0, '#060812');
            sky.addColorStop(0.42, '#130e1c');
            sky.addColorStop(0.66, isLucid ? hexToRgba(secondaryColor, 0.38) : '#3b1c26');
            sky.addColorStop(0.82, isLucid ? hexToRgba(primaryColor, 0.32) : '#6d301e');
            sky.addColorStop(1, '#09070a');
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, width, height);
          }

          // Velo lumínico arquitectónico horizontal (sin sol cliché ni siluetas)
          const glowH = height * (0.34 + sBass * 0.08 + breathe * 0.04);
          const horizonGlow = ctx.createRadialGradient(
            cx,
            horizonY,
            width * 0.04,
            cx,
            horizonY,
            Math.max(width * 0.65, glowH * 1.8)
          );
          const warmLead = isLucid ? primaryColor : '#f59e0b';
          const warmMid = isLucid ? secondaryColor : '#e11d48';
          horizonGlow.addColorStop(0, hexToRgba(warmLead, Math.min(0.42, (0.22 + sBass * 0.14 + kick * 0.08) * glowMult)));
          horizonGlow.addColorStop(0.42, hexToRgba(warmMid, Math.min(0.24, (0.12 + sMids * 0.08) * glowMult)));
          horizonGlow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = horizonGlow;
          ctx.fillRect(0, 0, width, height);

          // Línea arquitectónica de horizonte con refracción térmica suave
          const lineGrad = ctx.createLinearGradient(width * 0.08, 0, width * 0.92, 0);
          lineGrad.addColorStop(0, 'rgba(255,255,255,0)');
          lineGrad.addColorStop(0.32, hexToRgba(warmLead, Math.min(0.45, 0.24 * glowMult)));
          lineGrad.addColorStop(0.5, `rgba(255, 245, 228, ${Math.min(0.55, (0.26 + kick * 0.22) * glowMult)})`);
          lineGrad.addColorStop(0.68, hexToRgba(warmLead, Math.min(0.45, 0.24 * glowMult)));
          lineGrad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = lineGrad;
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(width * 0.06, horizonY);
          ctx.lineTo(width * 0.94, horizonY);
          ctx.stroke();

          // Plano inferior reflectivo sutil (velo espejo)
          const floorRef = ctx.createLinearGradient(0, horizonY, 0, height);
          floorRef.addColorStop(0, hexToRgba(warmLead, Math.min(0.14, (0.07 + sBass * 0.05) * glowMult)));
          floorRef.addColorStop(0.45, 'rgba(8, 7, 12, 0.35)');
          floorRef.addColorStop(1, 'rgba(4, 5, 10, 0.72)');
          ctx.fillStyle = floorRef;
          ctx.fillRect(0, horizonY, width, height - horizonY);
        }

        // ── 5. rain → Bokeh en Cristal (Cinematic Out-of-Focus Raindrop Glass) ──
        else if (mode === 'rain') {
          paintObsidianBase('#050914', '#04060d');

          const drops = bokehRef.current;
          const count = isEco ? Math.min(22, drops.length) : drops.length;
          const fallMult = (1 + sEnergy * 1.45) * speedScale;

          for (let i = 0; i < count; i++) {
            const d = drops[i];
            d.y += d.vy * dt * fallMult;
            d.x += (d.vx + Math.sin(timeSec * 0.7 + d.phase) * 0.0012) * dt * speedScale;
            if (d.y > 1.12) {
              d.y = -0.12;
              d.x = Math.random();
            }
            if (d.x < -0.08) d.x = 1.08;
            if (d.x > 1.08) d.x = -0.08;

            const px = d.x * width;
            const py = d.y * height;
            const r = d.radius * (1 + sHighs * 0.14 + kick * 0.08);
            const alpha = Math.min(0.38, d.alpha * (0.75 + sMids * 0.45) * glowMult);
            const tint = i % 3 === 0 ? primaryColor : i % 3 === 1 ? secondaryColor : '#dbeafe';

            // Micro estela húmeda vertical muy tenue solo en gotas de primer plano
            if (d.hasStreak) {
              const streakH = r * 3.4;
              const sGrad = ctx.createLinearGradient(px, py - streakH, px, py);
              sGrad.addColorStop(0, 'rgba(255,255,255,0)');
              sGrad.addColorStop(1, hexToRgba(tint, alpha * 0.42));
              ctx.strokeStyle = sGrad;
              ctx.lineWidth = Math.max(1, r * 0.06);
              ctx.beginPath();
              ctx.moveTo(px, py - streakH);
              ctx.lineTo(px, py);
              ctx.stroke();
            }

            // Disco bokeh suave con borde óptico
            const bGrad = ctx.createRadialGradient(px - r * 0.25, py - r * 0.25, r * 0.08, px, py, r);
            bGrad.addColorStop(0, `rgba(255,255,255,${alpha * 0.95})`);
            bGrad.addColorStop(0.45, hexToRgba(tint, alpha * 0.55));
            bGrad.addColorStop(0.84, hexToRgba(tint, alpha * 0.22));
            bGrad.addColorStop(0.96, `rgba(255,255,255,${alpha * 0.48})`);
            bGrad.addColorStop(1, 'rgba(255,255,255,0)');

            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fillStyle = bGrad;
            ctx.fill();
          }
        }

        // ── 6. stars → Observatorio Profundo (Parallax Deep-Space + Micro-Constellations) ──
        else if (mode === 'stars') {
          paintObsidianBase('#040711', '#020409');

          const stars = observatoryRef.current;
          const count = isEco ? Math.min(85, stars.length) : stars.length;
          const fgCoords: Array<{ x: number; y: number; a: number }> = [];

          for (let i = 0; i < count; i++) {
            const st = stars[i];
            const driftSpeed = st.plane === 0 ? 0.0022 : st.plane === 1 ? 0.005 : 0.0095;
            st.x = (st.x + driftSpeed * dt * (1 + sEnergy * 0.85) * speedScale) % 1;
            st.y = (st.y - driftSpeed * 0.28 * dt * speedScale + 1) % 1;

            const px = st.x * width;
            const py = st.y * height;
            const twinkle = 0.7 + 0.3 * Math.sin(timeSec * (1.2 + st.plane * 0.6) + st.phase);
            const alpha = Math.min(0.95, st.alpha * twinkle * (0.85 + sHighs * 0.4) * glowMult);

            ctx.beginPath();
            ctx.arc(px, py, st.radius, 0, Math.PI * 2);
            ctx.fillStyle = st.plane === 2 && i % 4 === 0 ? primaryColor : st.temp;
            ctx.globalAlpha = modeAlpha * alpha;
            ctx.fill();

            if (st.plane === 2) {
              // Halo óptico tenue solo en estrellas brillantes de primer plano
              const hGrad = ctx.createRadialGradient(px, py, 0, px, py, st.radius * 5.5);
              hGrad.addColorStop(0, hexToRgba(st.temp, alpha * 0.35));
              hGrad.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = hGrad;
              ctx.beginPath();
              ctx.arc(px, py, st.radius * 5.5, 0, Math.PI * 2);
              ctx.fill();
              fgCoords.push({ x: px, y: py, a: alpha });
            }
          }

          // Filamentos finos de micro-constelación solo entre estrellas cercanas de primer plano
          if (!isEco && fgCoords.length > 1) {
            const linkDist = Math.min(180, width * 0.14);
            const linkDistSq = linkDist * linkDist;
            ctx.lineWidth = 0.55;
            for (let i = 0; i < fgCoords.length; i++) {
              const a = fgCoords[i];
              for (let j = i + 1; j < fgCoords.length; j++) {
                const b = fgCoords[j];
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const d2 = dx * dx + dy * dy;
                if (d2 < linkDistSq) {
                  const proximity = 1 - Math.sqrt(d2) / linkDist;
                  const lineAlpha = proximity * (0.09 + sMids * 0.14) * glowMult;
                  ctx.strokeStyle = hexToRgba(primaryColor, Math.min(0.24, lineAlpha));
                  ctx.globalAlpha = modeAlpha;
                  ctx.beginPath();
                  ctx.moveTo(a.x, a.y);
                  ctx.lineTo(b.x, b.y);
                  ctx.stroke();
                }
              }
            }
          }
        }

        // ── 7. radial_burst → Lente Anamórfica (Cinema Anamorphic Optical Sweep) ──
        else if (mode === 'radial_burst') {
          paintObsidianBase('#05070f', '#030409');
          ctx.globalCompositeOperation = 'screen';

          const sweepX = cx + Math.sin(timeSec * 0.34) * width * 0.18;
          const axisY = cy + Math.cos(timeSec * 0.22) * height * 0.05;
          const streakW = width * (0.82 + sBass * 0.18 + kick * 0.12);
          const streakH = (12 + sBass * 18 + kick * 14) * glowMult;

          // Haz anamórfico principal horizontal
          const mainStreak = ctx.createRadialGradient(sweepX, axisY, 2, sweepX, axisY, streakW * 0.55);
          mainStreak.addColorStop(0, `rgba(255,255,255,${Math.min(0.45, (0.2 + kick * 0.2) * glowMult)})`);
          mainStreak.addColorStop(0.22, hexToRgba(primaryColor, Math.min(0.32, (0.14 + sBass * 0.12) * glowMult)));
          mainStreak.addColorStop(0.58, hexToRgba(secondaryColor, Math.min(0.14, 0.07 * glowMult)));
          mainStreak.addColorStop(1, 'rgba(0,0,0,0)');

          ctx.save();
          ctx.translate(sweepX, axisY);
          ctx.scale(1, Math.max(0.018, streakH / (streakW * 0.55)));
          ctx.beginPath();
          ctx.arc(0, 0, streakW * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = mainStreak;
          ctx.fill();
          ctx.restore();

          // Línea óptica central de precisión
          const coreLine = ctx.createLinearGradient(sweepX - streakW * 0.5, axisY, sweepX + streakW * 0.5, axisY);
          coreLine.addColorStop(0, 'rgba(255,255,255,0)');
          coreLine.addColorStop(0.35, hexToRgba(primaryColor, Math.min(0.45, (0.18 + sMids * 0.16) * glowMult)));
          coreLine.addColorStop(0.5, `rgba(255,255,255,${Math.min(0.65, (0.26 + kick * 0.3) * glowMult)})`);
          coreLine.addColorStop(0.65, hexToRgba(primaryColor, Math.min(0.45, (0.18 + sMids * 0.16) * glowMult)));
          coreLine.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.strokeStyle = coreLine;
          ctx.lineWidth = 1.2 + kick * 0.8;
          ctx.beginPath();
          ctx.moveTo(sweepX - streakW * 0.5, axisY);
          ctx.lineTo(sweepX + streakW * 0.5, axisY);
          ctx.stroke();

          // Anillos fantasma anamórficos elípticos a lo largo del eje óptico
          const ghosts = anamorphicGhostsRef.current;
          for (let i = 0; i < ghosts.length; i++) {
            const g = ghosts[i];
            const gx = cx + (sweepX - cx) * (-1.15) + g.offset * width;
            const gy = axisY + Math.sin(timeSec * 0.5 + i) * 6;
            const scale = 1 + sBass * 0.22 + kick * 0.14;
            const gCol = g.warm ? secondaryColor : primaryColor;
            ctx.beginPath();
            ctx.ellipse(gx, gy, g.rx * scale, g.ry * scale, 0, 0, Math.PI * 2);
            ctx.strokeStyle = hexToRgba(gCol, Math.min(0.28, g.alpha * (0.85 + sHighs * 0.6) * glowMult));
            ctx.lineWidth = 1.0;
            ctx.stroke();
          }
        }

        // ── 8. sand → Dunas Cinéticas (Sculptural Cymatic Dune Ridges) ──
        else if (mode === 'sand') {
          paintObsidianBase('#06070c', '#0b0a0e');

          const layers = isEco ? 5 : 7;
          const segs = isEco ? 36 : 64;
          const t = timeSec * 0.32;
          const crestColor = isLucid ? primaryColor : '#e2c889';
          const shadowColor = isLucid ? secondaryColor : '#2c221b';

          for (let l = 0; l < layers; l++) {
            const depth = l / (layers - 1);
            const yBase = height * (0.34 + depth * 0.58);
            const amp = (18 + depth * 26) * (1 + sBass * 0.45);
            const speed = (0.6 + depth * 0.8) * (l % 2 === 0 ? 1 : -0.75);

            ctx.beginPath();
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const x = u * width;
              const ridge =
                Math.sin(u * Math.PI * (2.2 + l * 0.35) + t * speed + l * 1.1) * amp +
                Math.sin(u * Math.PI * 5.4 - t * 0.5 + l) * (amp * 0.26);
              const y = yBase + ridge;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.lineTo(width, height);
            ctx.lineTo(0, height);
            ctx.closePath();

            const duneGrad = ctx.createLinearGradient(0, yBase - amp, 0, yBase + height * 0.28);
            duneGrad.addColorStop(0, hexToRgba(shadowColor, Math.min(0.32, (0.14 + depth * 0.14) * glowMult)));
            duneGrad.addColorStop(0.32, `rgba(9, 10, 16, ${0.42 + depth * 0.38})`);
            duneGrad.addColorStop(1, 'rgba(4, 5, 10, 0.88)');
            ctx.fillStyle = duneGrad;
            ctx.fill();

            // Cresta de luz fina sobre la duna
            ctx.beginPath();
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const x = u * width;
              const ridge =
                Math.sin(u * Math.PI * (2.2 + l * 0.35) + t * speed + l * 1.1) * amp +
                Math.sin(u * Math.PI * 5.4 - t * 0.5 + l) * (amp * 0.26);
              const y = yBase + ridge;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = hexToRgba(
              crestColor,
              Math.min(0.45, (0.1 + depth * 0.16 + sMids * 0.12 + kick * 0.08) * glowMult)
            );
            ctx.lineWidth = 0.75 + depth * 0.65;
            ctx.stroke();
          }
        }

        // ── 9. minimal_wave → Onda Minimal (Ondas armónicas finas estilo estudio de mastering) ──
        else if (mode === 'minimal_wave') {
          paintObsidianBase('#05070e', '#090d18');

          const waveCount = isEco ? 4 : 6;
          const segs = isEco ? 44 : 84;
          const t = timeSec * 0.55;
          const cy = height * 0.52;

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (let w = 0; w < waveCount; w++) {
            const norm = w / Math.max(1, waveCount - 1);
            const freq = 1.6 + w * 0.42;
            const amp = (16 + (1 - Math.abs(norm - 0.5) * 1.4) * 34) * (0.7 + sBass * 0.85 + kick * 0.45);
            const yShift = (norm - 0.5) * height * 0.24;
            const speed = (0.75 + norm * 0.65) * (w % 2 === 0 ? 1 : -0.82);

            ctx.beginPath();
            for (let i = 0; i <= segs; i++) {
              const u = i / segs;
              const x = u * width;
              // Envolvente Hann suave en los extremos para una silueta minimalista limpia
              const env = Math.sin(u * Math.PI);
              const y =
                cy +
                yShift +
                (Math.sin(u * Math.PI * 2 * freq + t * speed + w * 0.9) * amp +
                  Math.sin(u * Math.PI * 4.5 - t * 1.1 + w) * (amp * 0.22 * (0.4 + sHighs))) *
                  env;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }

            const strokeGrad = ctx.createLinearGradient(0, 0, width, 0);
            const baseCol = w % 2 === 0 ? primaryColor : secondaryColor;
            const alpha = Math.min(0.62, (0.14 + (1 - Math.abs(norm - 0.5) * 1.5) * 0.26 + sMids * 0.16) * glowMult);
            strokeGrad.addColorStop(0, 'rgba(255,255,255,0)');
            strokeGrad.addColorStop(0.22, hexToRgba(baseCol, alpha * 0.7));
            strokeGrad.addColorStop(0.5, w === Math.floor(waveCount / 2) ? `rgba(255,255,255,${Math.min(0.75, alpha * 1.25)})` : hexToRgba(baseCol, alpha));
            strokeGrad.addColorStop(0.78, hexToRgba(baseCol, alpha * 0.7));
            strokeGrad.addColorStop(1, 'rgba(255,255,255,0)');

            ctx.strokeStyle = strokeGrad;
            ctx.lineWidth = w === Math.floor(waveCount / 2) ? 1.55 : 0.9;
            ctx.stroke();
          }
          ctx.restore();
        }

        // ── 10. aurora_veil → Aurora Líquida (Cortinas boreales de seda cromática) ──
        else if (mode === 'aurora_veil') {
          paintObsidianBase('#04060d', '#090d1a');

          const ribbons = isEco ? 3 : 5;
          const t = timeSec * 0.24;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';

          for (let r = 0; r < ribbons; r++) {
            const p = r / Math.max(1, ribbons - 1);
            const cx = width * (0.2 + p * 0.6 + Math.sin(t * (0.7 + p * 0.4) + r * 1.4) * 0.12);
            const cy = height * (0.28 + Math.cos(t * 0.5 + r * 1.1) * 0.12);
            const rx = width * (0.34 + p * 0.14) * (1 + sBass * 0.18 + kick * 0.1);
            const ry = height * (0.22 + (1 - p) * 0.12) * (1 + sMids * 0.15);

            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(Math.sin(t * 0.35 + r) * 0.28 - 0.18);
            ctx.scale(1, ry / Math.max(1, rx));

            const col = r % 2 === 0 ? primaryColor : secondaryColor;
            const alpha = Math.min(0.32, (0.11 + sEnergy * 0.1 + kick * 0.06) * glowMult);
            const grad = ctx.createRadialGradient(0, 0, rx * 0.05, 0, 0, rx);
            grad.addColorStop(0, hexToRgba(col, alpha));
            grad.addColorStop(0.45, hexToRgba(r % 2 === 0 ? secondaryColor : primaryColor, alpha * 0.48));
            grad.addColorStop(1, 'rgba(0,0,0,0)');

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          ctx.restore();
        }

        ctx.restore();
      };

      renderMode(atmosphere, transitionAlpha);

      if (atmosphereBlend && atmosphereBlend !== 'none' && atmosphereBlend !== atmosphere) {
        renderMode(atmosphereBlend, 0.42 * transitionAlpha);
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    const onVisibility = () => {
      if (document.hidden && animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      } else if (!document.hidden && !animId) {
        lastTime = performance.now();
        animId = requestAnimationFrame(render);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    animId = requestAnimationFrame(render);
    return () => {
      if (animId) cancelAnimationFrame(animId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    atmosphere,
    atmosphereBlend,
    atmoSpeed,
    atmoGlow,
    atmoSmoothing,
    getSmoothedData,
    musicSensitivity,
    isPlaying,
    isMicActive,
    isLucid,
    primaryColor,
    secondaryColor,
    hasAnyBackground,
    effectiveTier,
    isYouTubeVideoVisible,
  ]);

  return (
    <div className="fixed inset-0 w-full h-full pointer-events-none select-none z-[2] overflow-hidden" aria-hidden="true">
      <canvas
        id="atmosphere-canvas"
        data-atmosphere="true"
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none transition-opacity duration-700"
      />
    </div>
  );
};

export default AtmosphereBackground;
