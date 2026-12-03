import React, { useRef, useEffect } from 'react';
import { useVisualizer } from '../../hooks/useVisualizer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { usePlayerStore } from '../../stores/playerStore';
import { getStudioMood, useAestheticStore } from '../../stores/aestheticStore';
import { QUALITY_PROFILES, canvasDprFor } from '../../utils/qualityProfile';
import { clampDelta, frameScale, rateForDt, smoothToward } from '../../utils/frameTiming';
import { useMotionScaleRef } from '../../hooks/useMotionScale';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';

interface PalmTree {
  side: 'left' | 'right';
  z: number;
  height: number;
}

interface ShootingStar {
  x: number;
  y: number;
  length: number;
  speed: number;
  angle: number;
  alpha: number;
  active: boolean;
}

interface RoadParticle {
  x: number;
  z: number;
  size: number;
  color: string;
}

const MAX_STARS = 180;
const MAX_PARTICLES = 60;
const PALM_COUNT = 16;
const GRID_LINES_Z = 32;
const GRID_LINES_X = 26;
/** Los carriles de la carretera son las líneas j=11 y j=15 de la rejilla longitudinal (borde izquierdo y derecho) */
const ROAD_LEFT_J = 11;
const ROAD_RIGHT_J = 15;
const BASE_SPEED = 0.06;
const MOUNTAIN_POINTS = 36;
const CITY_BUILDINGS = 14;

/**
 * SynthwaveGridVisualizer — conducción nocturna Outrun.
 *
 * Composición en planos: cielo → sol → ciudad y montañas → suelo → carretera (asfalto oscuro con bordes y
 * discontinua central) → partículas. El dibujo vive en un único efecto que NO se reinicia al tocar ajustes:
 * los ajustes llegan por una ref, de modo que mover un slider no recoloca palmeras ni estrellas.
 */
export const SynthwaveGridVisualizer: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { getSmoothedData } = useVisualizer(0.12);
  const effectiveTier = usePlayerStore((s) => s.effectiveTier);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const musicSensitivity = usePlayerStore((s) => s.musicSensitivity);
  const isLucid = usePlayerStore((s) => s.isLucid);
  const lucidTheme = usePlayerStore((s) => s.lucidTheme);
  const lucidPrimaryColor = usePlayerStore((s) => s.lucidPrimaryColor);
  const lucidSecondaryColor = usePlayerStore((s) => s.lucidSecondaryColor);
  const blobSettings = usePlayerStore((s) => s.blobSettings);
  const mouseEffectsEnabled = usePlayerStore((s) => s.mouseEffectsEnabled);
  const motionRef = useMotionScaleRef();
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const studioMood = useAestheticStore((s) => s.studioMood);
  const albumPalette = useChameleonPalette();
  const hasAtmosphere =
    livingAlbumBackdrop ||
    Boolean(blobSettings.backgroundAtmosphere && blobSettings.backgroundAtmosphere !== 'none');

  // Todo lo que cambia en caliente se lee desde aquí dentro del bucle de dibujo
  const cfg = {
    tier: effectiveTier,
    isPlaying,
    sensitivity: musicSensitivity || 0.75,
    isLucid,
    lucidTheme,
    lucidPrimaryColor,
    lucidSecondaryColor,
    studioMood,
    albumPrimary: albumPalette.primary,
    albumSecondary: albumPalette.secondary,
    settings: blobSettings,
    mouse: mouseEffectsEnabled,
    translucentSky: hasAtmosphere,
  };
  const cfgRef = useRef(cfg);
  useEffect(() => {
    cfgRef.current = cfg;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animId = 0;
    let W = 1;
    let H = 1;
    let dpr = 1;
    let lastMs = 0;

    const coarse = !!window.matchMedia?.('(pointer: coarse)').matches;
    let mouseX = 0.5;
    let mouseY = 0.5;
    let targetMouseX = 0.5;
    let targetMouseY = 0.5;
    const onMouseMove = (e: MouseEvent) => {
      targetMouseX = e.clientX / Math.max(1, window.innerWidth);
      targetMouseY = e.clientY / Math.max(1, window.innerHeight);
    };
    if (!coarse) window.addEventListener('mousemove', onMouseMove);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      W = Math.max(1, rect.width);
      H = Math.max(1, rect.height);
      dpr = canvasDprFor(QUALITY_PROFILES[cfgRef.current.tier], window.devicePixelRatio);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    // Elementos de la escena. Las posiciones están normalizadas (0..1) para sobrevivir a un cambio de tamaño.
    const stars = Array.from({ length: MAX_STARS }, () => ({
      x: Math.random(),
      y: Math.random() * 0.52,
      size: Math.random() * 1.6 + 0.6,
      base: Math.random() * 0.6 + 0.35,
      phase: Math.random() * Math.PI * 2,
      speed: Math.random() * 1.6 + 0.4,
    }));
    const meteors: ShootingStar[] = Array.from({ length: 4 }, () => ({
      x: 0,
      y: 0,
      length: Math.random() * 80 + 40,
      speed: Math.random() * 8 + 12,
      angle: Math.PI / 4 + (Math.random() - 0.5) * 0.2,
      alpha: 0,
      active: false,
    }));
    const palms: PalmTree[] = Array.from({ length: PALM_COUNT }, (_, i) => ({
      side: i % 2 === 0 ? 'left' : 'right',
      z: (i / PALM_COUNT) * 30,
      height: 65 + Math.random() * 25,
    }));
    const particles: RoadParticle[] = Array.from({ length: MAX_PARTICLES }, (_, idx) => ({
      x: (Math.random() - 0.5) * 0.28,
      z: Math.random() * 30,
      size: Math.random() * 2.4 + 1.1,
      color: idx % 3 === 0 ? 'primary' : idx % 3 === 1 ? 'secondary' : 'white',
    }));
    // Alturas ya suavizadas (el FFT crudo salta de un frame a otro)
    const mountainSm = new Float32Array(MOUNTAIN_POINTS + 1);
    const citySm = new Float32Array(CITY_BUILDINGS);

    let gridOffset = 0;
    let sunBlindsOffset = 0;

    const render = (timeMs: number) => {
      animId = requestAnimationFrame(render);
      const c = cfgRef.current;
      const s = c.settings;
      const dt = clampDelta(lastMs ? (timeMs - lastMs) / 1000 : 1 / 60);
      lastMs = timeMs;
      const f = frameScale(dt);
      const motion = motionRef.current;

      // El tamaño de píxel sigue a la calidad efectiva (no oscila: solo cambia si el nivel cambia)
      const wantDpr = canvasDprFor(QUALITY_PROFILES[c.tier], window.devicePixelRatio);
      if (wantDpr !== dpr) resize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const quality = QUALITY_PROFILES[c.tier];

      const timeSec = timeMs * 0.001;
      const audioData = getSmoothedData();
      const bass = (audioData.bass || 0) * c.sensitivity;
      const mid = (audioData.mids || 0) * c.sensitivity;
      const treble = (audioData.highs || 0) * c.sensitivity;
      const energy = (audioData.energy || 0) * c.sensitivity;
      const rawFft = audioData.raw;

      const synthTheme = s.synthwaveTheme || 'outrun';
      const sunStyle = s.synthwaveSunStyle || 'venetian';
      const showMountains = s.synthwaveMountains !== false;
      const showCity = s.synthwaveCity !== false;
      const showPalms = s.synthwavePalms !== false;
      const curveIntensity = s.synthwaveCurveIntensity ?? 1;
      const speedMult = s.synthwaveSpeed ?? 1;
      const cursor = c.mouse && !coarse ? (s.synthwaveCursor ?? 1) : 0;
      const starDensity = s.synthwaveStars ?? 1;
      const particleDensity = s.synthwaveParticles ?? 1;

      // Parallax y horizonte (con cursor 0 o en táctil la composición queda fija)
      mouseX = smoothToward(mouseX, targetMouseX, 0.05, dt);
      mouseY = smoothToward(mouseY, targetMouseY, 0.05, dt);
      const horizonY = H * 0.5 + (mouseY - 0.5) * H * 0.08 * cursor;
      const vanishingX = W / 2 + (mouseX - 0.5) * W * 0.12 * cursor;

      let primaryColor = c.albumPrimary || '#ff3d7f';
      let secondaryColor = c.albumSecondary || '#38bdf8';
      let tertiaryColor = '#f8fafc';
      let skyTop = '#04050d';
      let skyMid = '#0b0a1c';
      let skyBottom = '#1f1030';
      if (c.studioMood !== 'cover') {
        const mood = getStudioMood(c.studioMood);
        primaryColor = mood.primary;
        secondaryColor = mood.secondary;
        tertiaryColor = '#ffffff';
      } else if (c.isLucid) {
        primaryColor = c.lucidPrimaryColor || c.lucidTheme.primary || '#ff3d7f';
        secondaryColor = c.lucidSecondaryColor || c.lucidTheme.secondary || '#38bdf8';
        tertiaryColor = c.lucidTheme.secondary || '#ffd166';
      } else if (synthTheme === 'cyber') {
        primaryColor = '#34c759';
        secondaryColor = '#38bdf8';
        tertiaryColor = '#f4f6fb';
        skyTop = '#020805';
        skyMid = '#051a10';
        skyBottom = '#0b3824';
      } else if (synthTheme === 'vaporwave') {
        primaryColor = '#f3c4fb';
        secondaryColor = '#a1c4fd';
        tertiaryColor = '#ffb38a';
        skyTop = '#120a1d';
        skyMid = '#1d102e';
        skyBottom = '#3e2350';
      } else if (synthTheme === 'sunset_overdrive') {
        primaryColor = '#ff6b35';
        secondaryColor = '#ffb340';
        tertiaryColor = '#ff2d55';
        skyTop = '#0c0302';
        skyMid = '#220804';
        skyBottom = '#4c1408';
      }

      // ── 1. Cielo + bruma luminosa en el horizonte (integrado con Kawarp líquido) ──
      const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      skyGrad.addColorStop(0, skyTop);
      skyGrad.addColorStop(0.55, skyMid);
      skyGrad.addColorStop(0.88, skyBottom);
      skyGrad.addColorStop(1, '#04050c');
      ctx.save();
      // Cielo semitranslúcido para dejar respirar el Kawarp líquido de la portada detrás
      ctx.globalAlpha = c.translucentSky ? 0.24 : 0.62;
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, horizonY + 2);
      ctx.restore();

      // Bruma volumétrica horizontal sobre la línea del horizonte que respira con los graves
      const horizonMist = ctx.createRadialGradient(
        vanishingX,
        horizonY,
        12,
        vanishingX,
        horizonY,
        W * (0.48 + bass * 0.14)
      );
      horizonMist.addColorStop(0, `${primaryColor}58`);
      horizonMist.addColorStop(0.45, `${secondaryColor}22`);
      horizonMist.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.fillStyle = horizonMist;
      ctx.fillRect(0, horizonY - H * 0.28, W, H * 0.42);
      ctx.restore();

      // ── 2. Estrellas y meteoros ──────────────────────────────────────────
      const drawStars = Math.min(MAX_STARS, Math.round(120 * starDensity));
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < drawStars; i++) {
        const st = stars[i];
        const twinkle = 0.65 + 0.35 * Math.sin(timeSec * st.speed + st.phase);
        ctx.globalAlpha = Math.max(0.1, Math.min(1, st.base * twinkle + treble * 0.35));
        ctx.beginPath();
        ctx.arc(st.x * W, st.y * 1.9 * horizonY, st.size * (1 + treble * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (starDensity > 0) {
        meteors.forEach((m) => {
          if (!m.active && Math.random() < 0.5 * dt * motion) {
            m.active = true;
            m.x = Math.random() * W * 0.7;
            m.y = Math.random() * horizonY * 0.4;
            m.alpha = 1;
          }
          if (m.active) {
            m.x += Math.cos(m.angle) * m.speed * f;
            m.y += Math.sin(m.angle) * m.speed * f;
            m.alpha -= 0.025 * f;
            if (m.alpha <= 0 || m.y > horizonY) {
              m.active = false;
            } else {
              ctx.beginPath();
              ctx.moveTo(m.x, m.y);
              ctx.lineTo(m.x - Math.cos(m.angle) * m.length, m.y - Math.sin(m.angle) * m.length);
              ctx.strokeStyle = `rgba(255, 255, 255, ${m.alpha * 0.8})`;
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
          }
        });
      }

      // ── 3. Sol ───────────────────────────────────────────────────────────
      const sunRadius = Math.min(W, H) * (0.21 + bass * 0.04);
      const sunCenterY = horizonY - sunRadius * 0.38;

      ctx.save();
      const sunGlow = ctx.createRadialGradient(vanishingX, sunCenterY, sunRadius * 0.15, vanishingX, sunCenterY, sunRadius * 2.2);
      sunGlow.addColorStop(0, `${primaryColor}b0`);
      sunGlow.addColorStop(0.35, `${primaryColor}38`);
      sunGlow.addColorStop(0.7, `${secondaryColor}12`);
      sunGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sunGlow;
      ctx.beginPath();
      ctx.arc(vanishingX, sunCenterY, sunRadius * 2.2, 0, Math.PI * 2);
      ctx.fill();

      if (sunStyle === 'eclipse') {
        ctx.beginPath();
        ctx.arc(vanishingX, sunCenterY, sunRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#010006';
        ctx.fill();
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 3.5 + bass * 5;
        ctx.shadowColor = secondaryColor;
        ctx.shadowBlur = (24 + bass * 30) * quality.glow;
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (sunStyle === 'wireframe') {
        ctx.beginPath();
        ctx.arc(vanishingX, sunCenterY, sunRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(10, 2, 20, 0.7)';
        ctx.fill();
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        const rotPhase = timeSec * 0.8 * motion + bass * 0.5;
        for (let ring = 1; ring <= 5; ring++) {
          const rY = (ring / 6) * sunRadius;
          const rX = Math.sqrt(Math.max(0, sunRadius * sunRadius - rY * rY));
          ctx.beginPath();
          ctx.ellipse(vanishingX, sunCenterY - rY * 0.6, rX, rX * 0.35 * Math.abs(Math.sin(rotPhase)), 0, 0, Math.PI * 2);
          ctx.ellipse(vanishingX, sunCenterY + rY * 0.6, rX, rX * 0.35 * Math.abs(Math.sin(rotPhase)), 0, 0, Math.PI * 2);
          ctx.strokeStyle = secondaryColor;
          ctx.globalAlpha = 0.5 + mid * 0.4;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (sunStyle === 'corona') {
        const rayCount = 18;
        for (let ray = 0; ray < rayCount; ray++) {
          const ang = (ray / rayCount) * Math.PI * 2 + timeSec * 0.2 * motion;
          const rayLen = sunRadius * (1.1 + (rawFft && rawFft[ray * 2] ? (rawFft[ray * 2] / 255) * 0.45 : mid * 0.35));
          ctx.beginPath();
          ctx.moveTo(vanishingX + Math.cos(ang) * sunRadius * 0.9, sunCenterY + Math.sin(ang) * sunRadius * 0.9);
          ctx.lineTo(vanishingX + Math.cos(ang) * rayLen, sunCenterY + Math.sin(ang) * rayLen);
          ctx.strokeStyle = ray % 2 === 0 ? primaryColor : secondaryColor;
          ctx.lineWidth = 2 + bass * 2.5;
          ctx.stroke();
        }
        // Cuerpo del sol: degradado radial real (antes se asignaba un texto CSS inválido y no se dibujaba)
        const body = ctx.createRadialGradient(vanishingX, sunCenterY, 0, vanishingX, sunCenterY, sunRadius);
        body.addColorStop(0, tertiaryColor);
        body.addColorStop(0.7, primaryColor);
        body.addColorStop(1, '#4a0050');
        ctx.beginPath();
        ctx.arc(vanishingX, sunCenterY, sunRadius, 0, Math.PI * 2);
        ctx.fillStyle = body;
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(vanishingX, sunCenterY, sunRadius, 0, Math.PI * 2);
        ctx.clip();
        const sunGrad = ctx.createLinearGradient(0, sunCenterY - sunRadius, 0, sunCenterY + sunRadius);
        sunGrad.addColorStop(0, tertiaryColor);
        sunGrad.addColorStop(0.3, primaryColor);
        sunGrad.addColorStop(0.7, secondaryColor);
        sunGrad.addColorStop(1, '#060012');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(vanishingX - sunRadius, sunCenterY - sunRadius, sunRadius * 2, sunRadius * 2);
        if (c.isPlaying) sunBlindsOffset = (sunBlindsOffset + 0.0035 * (1 + bass * 0.8) * f * motion) % 1;
        const stripeCount = 12;
        for (let k = 0; k < stripeCount; k++) {
          const t = ((k + sunBlindsOffset) % stripeCount) / stripeCount;
          const stripeY = sunCenterY - sunRadius * 0.1 + t * (sunRadius * 1.12);
          const stripeHeight = Math.pow(t, 1.8) * 11 + 1.8;
          ctx.fillStyle = '#09011a';
          ctx.fillRect(vanishingX - sunRadius - 10, stripeY, sunRadius * 2 + 20, stripeHeight);
        }
        // Bisel especular de cristal curvo sobre el sol
        const glassHighlight = ctx.createRadialGradient(
          vanishingX - sunRadius * 0.32,
          sunCenterY - sunRadius * 0.34,
          sunRadius * 0.05,
          vanishingX,
          sunCenterY,
          sunRadius * 1.05
        );
        glassHighlight.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
        glassHighlight.addColorStop(0.35, 'rgba(255, 255, 255, 0.06)');
        glassHighlight.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
        ctx.fillStyle = glassHighlight;
        ctx.fillRect(vanishingX - sunRadius, sunCenterY - sunRadius, sunRadius * 2, sunRadius * 2);
      }
      ctx.restore();

      // Anillo óptico prismático + destello anamórfico horizontal tipo lente cinematográfica
      ctx.save();
      ctx.beginPath();
      ctx.arc(vanishingX, sunCenterY, sunRadius * (1.035 + bass * 0.025), Math.PI * 1.08, Math.PI * 1.92);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      const flareWidth = sunRadius * (2.6 + bass * 1.15);
      const anamorphic = ctx.createLinearGradient(vanishingX - flareWidth, sunCenterY, vanishingX + flareWidth, sunCenterY);
      anamorphic.addColorStop(0, 'rgba(255,255,255,0)');
      anamorphic.addColorStop(0.35, `${secondaryColor}30`);
      anamorphic.addColorStop(0.5, `rgba(255,255,255,${(0.38 + bass * 0.28).toFixed(2)})`);
      anamorphic.addColorStop(0.65, `${primaryColor}30`);
      anamorphic.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = anamorphic;
      ctx.fillRect(vanishingX - flareWidth, sunCenterY - 1.2, flareWidth * 2, 2.4);
      ctx.restore();

      // ── 4. Skyline arquitectónico realista y cordilleras en doble plano ──
      const smoothK = rateForDt(0.2, dt);
      if (showCity) {
        const cityWidth = W * 0.44;
        const cityStartX = vanishingX - cityWidth * 0.5;
        ctx.save();
        for (let b = 0; b < CITY_BUILDINGS; b++) {
          const bw = (cityWidth / CITY_BUILDINGS) * 0.88;
          const bx = cityStartX + (b / CITY_BUILDINGS) * cityWidth;
          const bSeed = ((b * 47 + 13) % 19) / 19;
          const centerWeight = 1 - Math.abs(b / (CITY_BUILDINGS - 1) - 0.5) * 0.85;
          const fftLift = rawFft && rawFft[b * 3] ? (rawFft[b * 3] / 255) * 16 : mid * 10;
          const target = (20 + bSeed * 58) * centerWeight + fftLift;
          citySm[b] += (target - citySm[b]) * smoothK;
          const bh = citySm[b];
          const topY = horizonY - bh;

          // Cuerpo del rascacielos con degradado atmosférico
          const bGrad = ctx.createLinearGradient(bx, topY, bx, horizonY);
          bGrad.addColorStop(0, 'rgba(18, 12, 34, 0.96)');
          bGrad.addColorStop(0.65, 'rgba(8, 6, 20, 0.96)');
          bGrad.addColorStop(1, 'rgba(4, 3, 12, 0.98)');
          ctx.fillStyle = bGrad;
          ctx.fillRect(bx, topY, bw, bh);

          // Luz de rebote solar en la cornisa superior
          ctx.fillStyle = `${primaryColor}55`;
          ctx.fillRect(bx, topY, bw, 1.4);

          // Ventanas iluminadas realistas en cuadrícula fina
          const cols = Math.max(2, Math.floor(bw / 6));
          const rows = Math.max(2, Math.floor(bh / 8));
          for (let r = 1; r < rows; r++) {
            for (let col = 0; col < cols; col++) {
              const hash = ((b * 31 + r * 17 + col * 13) % 29) / 29;
              if (hash > 0.58) {
                const wx = bx + 2.5 + col * ((bw - 5) / cols);
                const wy = topY + r * 7.2;
                if (wy < horizonY - 4) {
                  ctx.fillStyle =
                    hash > 0.84
                      ? `rgba(255, 232, 185, ${0.32 + mid * 0.25})`
                      : `${secondaryColor}52`;
                  ctx.fillRect(wx, wy, Math.max(1.8, (bw - 8) / cols - 1.5), 2.2);
                }
              }
            }
          }

          // Antena sutil en torres altas
          if (b % 4 === 1 && bh > 46) {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(bx + bw * 0.5, topY);
            ctx.lineTo(bx + bw * 0.5, topY - 10);
            ctx.stroke();
            ctx.fillStyle = `rgba(255, 110, 140, ${0.45 + 0.45 * Math.sin(timeSec * 3.2 + b)})`;
            ctx.beginPath();
            ctx.arc(bx + bw * 0.5, topY - 10.5, 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      if (showMountains) {
        ctx.save();
        // Plano 1 (fondo lejano): cordillera brumosa con perspectiva atmosférica
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        for (let m = 0; m <= MOUNTAIN_POINTS; m++) {
          const u = m / MOUNTAIN_POINTS;
          const x = u * W;
          const distFromCenter = Math.abs(u - 0.5);
          const ramp = Math.min(1, Math.max(0, (distFromCenter - 0.06) / 0.2));
          const ridge =
            (Math.sin(u * 19.5 + 0.8) * 0.5 + 0.5) * 42 +
            (Math.cos(u * 41.0) * 0.5 + 0.5) * 18;
          const backH = (ridge + bass * 14) * ramp * ramp * (3 - 2 * ramp);
          ctx.lineTo(x, horizonY - backH);
        }
        ctx.lineTo(W, horizonY);
        ctx.closePath();
        const backGrad = ctx.createLinearGradient(0, horizonY - 85, 0, horizonY);
        backGrad.addColorStop(0, `${secondaryColor}38`);
        backGrad.addColorStop(1, 'rgba(8, 5, 20, 0.72)');
        ctx.fillStyle = backGrad;
        ctx.fill();

        // Plano 2 (primer plano): cordillera esculpida reactiva al audio con contraluz solar
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        for (let m = 0; m <= MOUNTAIN_POINTS; m++) {
          const u = m / MOUNTAIN_POINTS;
          const x = u * W;
          const distFromCenter = Math.abs(u - 0.5);
          const ramp = Math.min(1, Math.max(0, (distFromCenter - 0.09) / 0.22));
          const smoothRamp = ramp * ramp * (3 - 2 * ramp);
          const staticSculpt =
            (Math.sin(u * 27.3 + 2.1) * 0.5 + 0.5) * 28 +
            (Math.cos(u * 53.0) * 0.5 + 0.5) * 12;
          let dynamicAmp = mid * 24 + bass * 18;
          if (rawFft && rawFft.length > 0) {
            const binIdx = Math.min(rawFft.length - 1, Math.floor(distFromCenter * 64));
            const amp = (rawFft[binIdx] || 0) / 255;
            dynamicAmp = (amp * 64 + mid * 22) * (1 + bass * 0.5);
          }
          const target = (staticSculpt + dynamicAmp * Math.sin(u * Math.PI)) * smoothRamp;
          mountainSm[m] += (target - mountainSm[m]) * smoothK;
          ctx.lineTo(x, horizonY - mountainSm[m]);
        }
        ctx.lineTo(W, horizonY);
        ctx.closePath();
        const frontGrad = ctx.createLinearGradient(0, horizonY - 110, 0, horizonY);
        frontGrad.addColorStop(0, 'rgba(18, 10, 36, 0.92)');
        frontGrad.addColorStop(0.55, 'rgba(9, 5, 22, 0.95)');
        frontGrad.addColorStop(1, 'rgba(4, 3, 12, 0.98)');
        ctx.fillStyle = frontGrad;
        ctx.fill();

        // Borde iluminado por contraluz solar
        ctx.strokeStyle = `${primaryColor}b8`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // ── 5. Suelo de vidrio húmedo translúcido (deja respirar el Kawarp del álbum) ──
      const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      if (c.translucentSky) {
        groundGrad.addColorStop(0, 'rgba(7, 8, 18, 0.56)');
        groundGrad.addColorStop(0.42, 'rgba(9, 10, 22, 0.48)');
        groundGrad.addColorStop(1, 'rgba(4, 5, 12, 0.78)');
      } else {
        groundGrad.addColorStop(0, 'rgba(6, 5, 16, 0.88)');
        groundGrad.addColorStop(0.38, 'rgba(11, 7, 24, 0.78)');
        groundGrad.addColorStop(1, 'rgba(3, 4, 10, 0.94)');
      }
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // Reflejo solar especular sobre la superficie del horizonte (estética Liquid Glass)
      const wetSunReflect = ctx.createRadialGradient(
        vanishingX,
        horizonY + (H - horizonY) * 0.14,
        4,
        vanishingX,
        horizonY + (H - horizonY) * 0.25,
        W * (0.28 + bass * 0.08)
      );
      wetSunReflect.addColorStop(0, `${primaryColor}48`);
      wetSunReflect.addColorStop(0.45, `${secondaryColor}1e`);
      wetSunReflect.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wetSunReflect;
      ctx.fillRect(0, horizonY, W, (H - horizonY) * 0.65);

      const kickSpeedBoost = audioData.kick ? 0.45 * (audioData.kickStrength || 1) : 0;
      const speed = BASE_SPEED * speedMult * (0.5 + 0.5 * motion) * (1 + bass * 1.6 + energy * 0.9 + kickSpeedBoost);
      if (c.isPlaying) gridOffset = (gridOffset + speed * f) % 1;

      const roadCurve = (Math.sin(timeSec * 0.9) * 0.14 * motion + (mouseX - 0.5) * 0.22 * cursor) * curveIntensity;
      const project = (xRatio: number, zNorm: number, withLiquidWave = false) => {
        const depth = Math.pow(zNorm, 2.3);
        let screenY = horizonY + depth * (H - horizonY);
        if (withLiquidWave) {
          const distRoad = Math.max(0, Math.abs(xRatio - 0.5) - 0.08);
          const wave =
            Math.sin(zNorm * 11 - timeSec * 2.4 * motion + distRoad * 14) *
            (2.2 + bass * 13 + mid * 5) *
            zNorm *
            Math.min(1, distRoad * 4.5);
          screenY += wave;
        }
        const spread = (screenY - horizonY) / (H - horizonY);
        const curveOffset = Math.sin((1 - zNorm) * Math.PI * 0.85) * roadCurve * W;
        return { x: vanishingX + curveOffset + (xRatio - 0.5) * W * (0.8 + spread * 3.9), y: screenY };
      };

      // ── 6. Rejilla líquida del entorno (superficie de cristal ondulante) ──
      ctx.save();
      for (let i = 0; i < GRID_LINES_Z; i++) {
        const zNorm = (i + gridOffset) / GRID_LINES_Z;
        ctx.strokeStyle = i % 2 === 0 ? secondaryColor : primaryColor;
        ctx.globalAlpha = Math.pow(zNorm, 1.55) * 0.72;
        ctx.lineWidth = 0.9 + zNorm * 1.5;
        ctx.beginPath();
        for (let j = 0; j <= GRID_LINES_X; j++) {
          const isRoadInterior = j > ROAD_LEFT_J && j < ROAD_RIGHT_J;
          const p = project(j / GRID_LINES_X, zNorm, !isRoadInterior);
          if (j === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      for (let j = 0; j <= GRID_LINES_X; j++) {
        if (j >= ROAD_LEFT_J && j <= ROAD_RIGHT_J) continue; // la calzada se dibuja aparte
        ctx.strokeStyle = j % 3 === 0 ? primaryColor : secondaryColor;
        ctx.globalAlpha = 0.44;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        for (let i = 0; i < GRID_LINES_Z; i++) {
          const p = project(j / GRID_LINES_X, (i + gridOffset) / GRID_LINES_Z, true);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }

      // ── 7. Calzada: asfalto húmedo obsidiana con reflejo solar especular ──
      const leftX = ROAD_LEFT_J / GRID_LINES_X;
      const rightX = ROAD_RIGHT_J / GRID_LINES_X;
      const ROAD_STEPS = 28;
      ctx.globalAlpha = c.translucentSky ? 0.72 : 0.94;
      const roadGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      roadGrad.addColorStop(0, '#090718');
      roadGrad.addColorStop(0.35, '#060712');
      roadGrad.addColorStop(1, '#03040a');
      ctx.fillStyle = roadGrad;
      ctx.beginPath();
      for (let k = 0; k <= ROAD_STEPS; k++) {
        const p = project(leftX, Math.max(0.001, k / ROAD_STEPS));
        if (k === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      for (let k = ROAD_STEPS; k >= 0; k--) {
        const p = project(rightX, Math.max(0.001, k / ROAD_STEPS));
        ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fill();

      // Estela de reflejo solar húmedo + ondas de espejo líquido refractado sobre la calzada
      ctx.save();
      ctx.clip();
      const wetRoadSheen = ctx.createLinearGradient(0, horizonY, 0, H);
      wetRoadSheen.addColorStop(0, `${primaryColor}58`);
      wetRoadSheen.addColorStop(0.42, `${secondaryColor}22`);
      wetRoadSheen.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wetRoadSheen;
      ctx.fillRect(0, horizonY, W, H - horizonY);

      // 14 bandas líquidas de reflejo solar refractado sobre el asfalto mojado
      const shimmerCount = 14;
      for (let sh = 0; sh < shimmerCount; sh++) {
        const zS = ((sh + gridOffset * 1.4) % shimmerCount) / shimmerCount;
        const pMid = project(0.5, Math.max(0.02, zS));
        const halfW = (24 + zS * W * 0.085) * (0.75 + 0.35 * Math.sin(timeSec * 3.1 + sh * 1.7));
        const sway = Math.sin(timeSec * 2.2 + sh * 2.1) * (4 + zS * 12) * motion;
        const bandH = Math.max(1.2, 1.4 + zS * 4.2);
        const alpha = (1 - zS) * (0.28 + bass * 0.25);
        const shGrad = ctx.createLinearGradient(pMid.x + sway - halfW, pMid.y, pMid.x + sway + halfW, pMid.y);
        shGrad.addColorStop(0, 'rgba(255,255,255,0)');
        shGrad.addColorStop(0.5, sh % 2 === 0 ? `${primaryColor}` : '#ffffff');
        shGrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = Math.max(0, Math.min(0.65, alpha));
        ctx.fillStyle = shGrad;
        ctx.fillRect(pMid.x + sway - halfW, pMid.y, halfW * 2, bandH);
      }
      ctx.restore();

      for (const edgeX of [leftX, rightX]) {
        // Halo suave exterior + filo especular blanco interior
        ctx.strokeStyle = primaryColor;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        for (let k = 0; k <= ROAD_STEPS; k++) {
          const p = project(edgeX, Math.max(0.001, k / ROAD_STEPS));
          if (k === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = 0.88;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      const DASH_SEGMENTS = 14;
      for (let d = 0; d < DASH_SEGMENTS; d++) {
        const zStart = ((d * 2 + gridOffset * 2) % (DASH_SEGMENTS * 2)) / (DASH_SEGMENTS * 2);
        const zEnd = Math.min(1, zStart + 0.05);
        if (zStart < 1 && zEnd > zStart) {
          const p1 = project(0.5, zStart);
          const p2 = project(0.5, zEnd);
          ctx.strokeStyle = tertiaryColor;
          ctx.globalAlpha = Math.pow(zStart, 1.4) * 0.95;
          ctx.lineWidth = 2.5 + zStart * 4;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        }
      }

      // ── 8. Palmeras en silueta orgánica con tronco cónico y contraluz ─────
      if (showPalms) {
        palms.forEach((palm) => {
          if (c.isPlaying) {
            palm.z -= speed * 1.5 * f;
            if (palm.z <= 0) palm.z += 30;
          }
          const zNorm = palm.z / 30;
          const basePt = project(palm.side === 'left' ? 0.3 : 0.7, zNorm);
          const treeHeight = palm.height * (0.22 + zNorm * 1.45);
          const topY = basePt.y - treeHeight;
          const trunkLean = (palm.side === 'left' ? -1 : 1) * treeHeight * 0.2;
          const fade = Math.min(1, zNorm * 4.5) * Math.min(1, (1 - zNorm) * 8 + 0.2);
          const alpha = Math.pow(zNorm, 1.25) * 0.92 * fade;

          // Tronco cónico oscuro con borde de contraluz solar
          const baseHalfW = Math.max(1.2, (2.4 + zNorm * 5.2) * 0.5);
          const topHalfW = Math.max(0.6, baseHalfW * 0.35);
          const ctrlX = basePt.x + trunkLean * 0.45;
          const ctrlY = basePt.y - treeHeight * 0.52;
          const crownX = basePt.x + trunkLean;

          ctx.globalAlpha = alpha;
          ctx.fillStyle = '#070512';
          ctx.beginPath();
          ctx.moveTo(basePt.x - baseHalfW, basePt.y);
          ctx.quadraticCurveTo(ctrlX - baseHalfW * 0.5, ctrlY, crownX - topHalfW, topY);
          ctx.lineTo(crownX + topHalfW, topY);
          ctx.quadraticCurveTo(ctrlX + baseHalfW * 0.5, ctrlY, basePt.x + baseHalfW, basePt.y);
          ctx.closePath();
          ctx.fill();

          // Rim-light solar del lado que mira al sol
          ctx.strokeStyle = `${primaryColor}88`;
          ctx.lineWidth = Math.max(0.8, 0.9 + zNorm * 1.1);
          ctx.beginPath();
          const rimSide = palm.side === 'left' ? 1 : -1;
          ctx.moveTo(basePt.x + rimSide * baseHalfW, basePt.y);
          ctx.quadraticCurveTo(ctrlX + rimSide * baseHalfW * 0.5, ctrlY, crownX + rimSide * topHalfW, topY);
          ctx.stroke();

          // 7 hojas arqueadas en silueta orgánica
          const frondCount = 7;
          for (let fr = 0; fr < frondCount; fr++) {
            const u = fr / (frondCount - 1) - 0.5;
            const angle = u * 2.5 + (palm.side === 'left' ? -0.15 : 0.15);
            const frondLen = treeHeight * (0.42 + (1 - Math.abs(u)) * 0.14);
            const tipX = crownX + Math.sin(angle) * frondLen;
            const tipY = topY + Math.cos(angle) * frondLen * 0.18 + Math.abs(u) * frondLen * 0.48;
            const midX = crownX + Math.sin(angle) * frondLen * 0.55;
            const midY = topY - frondLen * 0.24;

            ctx.fillStyle = '#080514';
            ctx.beginPath();
            ctx.moveTo(crownX, topY);
            ctx.quadraticCurveTo(midX, midY - frondLen * 0.08, tipX, tipY);
            ctx.quadraticCurveTo(midX, midY + frondLen * 0.09, crownX, topY + topHalfW * 1.2);
            ctx.closePath();
            ctx.fill();

            ctx.strokeStyle = `${secondaryColor}70`;
            ctx.lineWidth = Math.max(0.6, 0.6 + zNorm * 0.8);
            ctx.beginPath();
            ctx.moveTo(crownX, topY);
            ctx.quadraticCurveTo(midX, midY - frondLen * 0.06, tipX, tipY);
            ctx.stroke();
          }
        });
      }

      // ── 9. Partículas bokeh ópticas en profundidad de campo ──────────────
      const drawParticles = Math.min(MAX_PARTICLES, Math.round(42 * particleDensity));
      for (let i = 0; i < drawParticles; i++) {
        const rp = particles[i];
        if (c.isPlaying) {
          rp.z -= speed * 1.85 * f;
          if (rp.z <= 0) {
            rp.z += 30;
            rp.x = (Math.random() - 0.5) * 0.22;
          }
        }
        const zNorm = rp.z / 30;
        const p = project(0.5 + rp.x, zNorm);
        const radius = rp.size * (0.9 + zNorm * 2.2);
        const col = rp.color === 'primary' ? primaryColor : rp.color === 'secondary' ? secondaryColor : '#ffffff';
        const alpha = Math.pow(zNorm, 1.55) * 0.72;
        ctx.globalAlpha = alpha * 0.34;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }

      // ── 10. Línea de horizonte + Depth Fog atmosférico (suaviza el nacimiento de la rejilla) ──
      const depthFog = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + (H - horizonY) * 0.26);
      depthFog.addColorStop(0, 'rgba(0,0,0,0)');
      depthFog.addColorStop(0.45, `${primaryColor}48`);
      depthFog.addColorStop(0.55, `${secondaryColor}3a`);
      depthFog.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = depthFog;
      ctx.fillRect(0, horizonY - 26, W, 26 + (H - horizonY) * 0.26);

      const horizonGlow = ctx.createLinearGradient(0, horizonY - 3, 0, horizonY + 6);
      horizonGlow.addColorStop(0, 'rgba(0,0,0,0)');
      horizonGlow.addColorStop(0.5, `${secondaryColor}cc`);
      horizonGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, horizonY - 3, W, 9);

      if (bass > 0.4) {
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = Math.min(0.55, (bass - 0.4) * 1.6);
        ctx.lineWidth = 2 + bass * 3;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(W, horizonY);
        ctx.stroke();
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('mousemove', onMouseMove);
      ro.disconnect();
    };
  }, [getSmoothedData, motionRef]);

  const scan = blobSettings.synthwaveScanlines ?? 0.1;

  const moodPreset = studioMood !== 'cover' ? getStudioMood(studioMood) : null;
  const backdropPrimary = moodPreset?.primary || albumPalette.primary || '#ff3d7f';
  const backdropSecondary = moodPreset?.secondary || albumPalette.secondary || '#38bdf8';

  return (
    <div
      className="relative w-full h-full overflow-hidden select-none pointer-events-auto"
      style={{ backgroundColor: hasAtmosphere ? 'transparent' : '#04050b' }}
    >
      {/* Fondo Kawarp líquido de la portada fundiendo el cielo superior */}
      {!hasAtmosphere && (
        <div className="absolute inset-0 opacity-75 pointer-events-none" aria-hidden="true">
          <CoverFlowKawarpBackdrop
            coverUrl={currentTrack?.coverUrl}
            coverKey={currentTrack?.spotifyUri || currentTrack?.id || 'synth-idle'}
            primaryColor={backdropPrimary}
            secondaryColor={backdropSecondary}
            isPlaying={isPlaying}
          />
        </div>
      )}

      <canvas ref={canvasRef} data-visualizer="true" className="relative z-10 w-full h-full block" />

      {/* Líneas de escaneo retro (intensidad ajustable; 0 las quita) */}
      {scan > 0 && (
        <div
          className="absolute inset-0 z-20 pointer-events-none"
          style={{
            opacity: scan,
            backgroundImage: 'linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.6) 50%)',
            backgroundSize: '100% 4px',
          }}
        />
      )}
    </div>
  );
};

export default SynthwaveGridVisualizer;
