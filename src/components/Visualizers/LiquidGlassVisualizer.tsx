import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence, type PanInfo } from 'framer-motion';
import { Heart, Music } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { usePlayerStore } from '../../stores/playerStore';
import { useAestheticStore } from '../../stores/aestheticStore';
import { useAudioPlayerActions } from '../../hooks/useAudioPlayer';
import { useSpotifyPlayer } from '../../hooks/useSpotifyPlayer';
import { isSpotifyActiveSource } from '../../utils/spotifyRouting';
import { AudioEngine } from '../../services/audioEngine';
import { releaseCanvasMemory } from '../../utils/gpuDisposal';
import { extractDominantColor } from '../../services/colorExtractor';
import { IOS_SPRING, IOS_EASE } from '../../motion/iosSprings';
import { CoverFlowKawarpBackdrop } from '../Player/CoverFlowKawarpBackdrop';
import { ensureLiquidGlassFilter } from '../../utils/liquidGlassFilter';
import { glassAppearanceService } from '../../services/glassAppearanceService';

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 180,
      parseInt(clean[1] + clean[1], 16) || 195,
      parseInt(clean[2] + clean[2], 16) || 225,
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(n)) return [180, 195, 225];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(cur: RGB, target: RGB, t: number): RGB {
  return [
    lerp(cur[0], target[0], t),
    lerp(cur[1], target[1], t),
    lerp(cur[2], target[2], t),
  ];
}

function rgba(rgb: RGB, alpha: number): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
}

/**
 * LiquidGlassVisualizer — Escenario óptico minimalista Liquid Glass para Spotify, YouTube y audio local.
 *
 * Modos:
 *  - `prism`: Anillo espectral líquido continuo alrededor de la carátula en cristal óptico.
 *  - `horizon`: Cintas armónicas translúcidas de vidrio líquido cruzando el escenario.
 *  - `vinyl_glass`: Disco de vinilo de cristal esmerilado girando suavemente tras la carátula.
 */
export const LiquidGlassVisualizer: React.FC<{ isActive?: boolean }> = ({ isActive = true }) => {
  const {
    currentTrack,
    isPlaying,
    isSpotifyConnected,
    isLyricsOpen,
    isSidebarOpen,
    spotifyBpm,
    spotifyEnergy,
    spotifyDanceability,
    blobSettings,
  } = usePlayerStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      isPlaying: s.isPlaying,
      isSpotifyConnected: s.isSpotifyConnected,
      isLyricsOpen: s.isLyricsOpen,
      isSidebarOpen: s.isSidebarOpen,
      spotifyBpm: s.spotifyBpm,
      spotifyEnergy: s.spotifyEnergy,
      spotifyDanceability: s.spotifyDanceability,
      blobSettings: s.blobSettings,
    }))
  );

  const { playNext: localPlayNext, playPrevious: localPlayPrevious } = useAudioPlayerActions();
  const { playNext: spotifyPlayNext, playPrevious: spotifyPlayPrevious } = useSpotifyPlayer();
  const spotifyActive = isSpotifyActiveSource({ isSpotifyConnected, currentTrack });
  const livingAlbumBackdrop = useAestheticStore((s) => s.livingAlbumBackdrop);
  const hasExternalAtmosphere =
    livingAlbumBackdrop ||
    Boolean(blobSettings?.backgroundAtmosphere && blobSettings.backgroundAtmosphere !== 'none');

  const [paletteHex, setPaletteHex] = useState<{ primary: string; secondary: string }>({
    primary: '#a5c6ff',
    secondary: '#223056',
  });
  const [navDir, setNavDir] = useState<1 | -1>(1);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const [heartBurstKey, setHeartBurstKey] = useState<number>(0);
  const handleDoubleTapFavorite = useCallback(() => {
    if (!currentTrack) return;
    usePlayerStore.getState().toggleFavorite(currentTrack);
    setHeartBurstKey((k) => k + 1);
  }, [currentTrack]);
  const coverFailed = Boolean(currentTrack?.coverUrl && failedCoverUrl === currentTrack.coverUrl);
  const [glassProfile, setGlassProfile] = useState(() => glassAppearanceService.get().profile);

  useEffect(() => {
    return glassAppearanceService.subscribe(() => {
      setGlassProfile(glassAppearanceService.get().profile);
    });
  }, []);

  // Solo inyectar el filtro SVG de refracción en perfil Calidad (en Equilibrado/Optimizado usa blur GPU puro)
  const useSvgRefraction = glassProfile === 'quality';
  const glassFilterUrl = useSvgRefraction ? 'url(#aura-liquid-stage-glass)' : null;

  useEffect(() => {
    if (!useSvgRefraction) return;
    ensureLiquidGlassFilter({
      filterId: 'aura-liquid-stage-glass',
      width: 320,
      height: 320,
      borderRadius: 26,
      borderWidth: 0.08,
      distortionScale: -36,
      blur: 10,
    });
  }, [useSvgRefraction]);

  const handleCoverSwipe = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (info.offset.x < -48 || info.velocity.x < -280) {
        setNavDir(1);
        if (spotifyActive) spotifyPlayNext();
        else localPlayNext();
      } else if (info.offset.x > 48 || info.velocity.x > 280) {
        setNavDir(-1);
        if (spotifyActive) spotifyPlayPrevious();
        else localPlayPrevious();
      }
    },
    [spotifyActive, spotifyPlayNext, spotifyPlayPrevious, localPlayNext, localPlayPrevious]
  );

  const liquidStyle = blobSettings?.liquidStyle ?? 'prism';
  const reactivity = blobSettings?.liquidReactivity ?? 1.0;
  const glassIntensity = blobSettings?.liquidGlassIntensity ?? 1.0;
  const flowSpeed = blobSettings?.liquidFlowSpeed ?? 1.0;
  const coverScale = blobSettings?.liquidCoverScale ?? 1.0;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const coverCardRef = useRef<HTMLDivElement | null>(null);

  // Ref de configuración viva para el bucle Canvas sin reiniciar RAF al mover sliders
  const liveRef = useRef<{
    isPlaying: boolean;
    liquidStyle: 'prism' | 'horizon' | 'vinyl_glass' | 'monolith' | 'halo_pulse' | 'monograph' | 'eclipse' | 'kinetic_bars';
    reactivity: number;
    glassIntensity: number;
    flowSpeed: number;
    coverScale: number;
    spotifyBpm: number;
    spotifyEnergy: number;
    spotifyDanceability: number;
    sourceType: string;
    targetPrimary: RGB;
    targetSecondary: RGB;
  }>({
    isPlaying,
    liquidStyle,
    reactivity,
    glassIntensity,
    flowSpeed,
    coverScale,
    spotifyBpm: spotifyBpm || currentTrack?.bpm || 116,
    spotifyEnergy: spotifyEnergy || 0.72,
    spotifyDanceability: spotifyDanceability || 0.7,
    sourceType: currentTrack?.sourceType || 'local',
    targetPrimary: [165, 198, 255],
    targetSecondary: [34, 48, 86],
  });

  // Extrae colores dominantes de la portada actual (Spotify, YouTube o archivo local)
  useEffect(() => {
    const coverUrl = currentTrack?.coverUrl;
    if (!coverUrl) {
      liveRef.current.targetPrimary = [185, 208, 245];
      liveRef.current.targetSecondary = [26, 36, 62];
      return;
    }
    let cancelled = false;
    extractDominantColor(coverUrl)
      .then((colors) => {
        if (cancelled || !colors?.primary) return;
        liveRef.current.targetPrimary = hexToRgb(colors.primary);
        liveRef.current.targetSecondary = hexToRgb(colors.secondary || colors.primary);
        setPaletteHex({
          primary: colors.primary,
          secondary: colors.secondary || colors.primary,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.coverUrl]);

  useEffect(() => {
    liveRef.current.isPlaying = isPlaying;
    liveRef.current.liquidStyle = liquidStyle;
    liveRef.current.reactivity = reactivity;
    liveRef.current.glassIntensity = glassIntensity;
    liveRef.current.flowSpeed = flowSpeed;
    liveRef.current.coverScale = coverScale;
    liveRef.current.spotifyBpm = spotifyBpm || currentTrack?.bpm || 116;
    liveRef.current.spotifyEnergy = spotifyEnergy || 0.72;
    liveRef.current.spotifyDanceability = spotifyDanceability || 0.7;
    liveRef.current.sourceType = currentTrack?.sourceType || 'local';
  }, [
    isPlaying,
    liquidStyle,
    reactivity,
    glassIntensity,
    flowSpeed,
    coverScale,
    spotifyBpm,
    spotifyEnergy,
    spotifyDanceability,
    currentTrack?.bpm,
    currentTrack?.sourceType,
  ]);

  // Micro-parallax óptico GPU en el centro de cristal
  useEffect(() => {
    const el = stageRef.current;
    const card = coverCardRef.current;
    if (!el || !card) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let tiltRaf = 0;
    let pendingNx = 0;
    let pendingNy = 0;
    const applyTilt = () => {
      tiltRaf = 0;
      card.style.transform = `perspective(1000px) rotateY(${(pendingNx * 5.5).toFixed(2)}deg) rotateX(${(-pendingNy * 5.5).toFixed(2)}deg)`;
      card.style.setProperty('--sheen-x', `${(50 + pendingNx * 28).toFixed(1)}%`);
      card.style.setProperty('--sheen-y', `${(22 + pendingNy * 24).toFixed(1)}%`);
    };

    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      pendingNx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      pendingNy = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      if (!tiltRaf) tiltRaf = requestAnimationFrame(applyTilt);
    };
    const onLeave = () => {
      if (tiltRaf) {
        cancelAnimationFrame(tiltRaf);
        tiltRaf = 0;
      }
      card.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg)';
      card.style.setProperty('--sheen-x', '34%');
      card.style.setProperty('--sheen-y', '18%');
    };

    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave, { passive: true });
    return () => {
      if (tiltRaf) cancelAnimationFrame(tiltRaf);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // Motor Canvas 2D de alta precisión (60/120Hz) con híbrido FFT real + pulso armónico Spotify/YouTube
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isActive) {
      // Liberar el búfer GPU (~32 MB a 2x DPR) mientras el visualizador está oculto en Keep-Alive
      if (canvas) {
        canvas.width = 1;
        canvas.height = 1;
      }
      return;
    }
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const BINS = 72;
    const smoothBins = new Float32Array(BINS);
    let curPrimary: RGB = [...liveRef.current.targetPrimary];
    let curSecondary: RGB = [...liveRef.current.targetSecondary];
    let phase = 0;
    let vinylAngle = 0;
    let vinylVel = 0;
    // Pesos de morph suave entre modos
    const modeWeights = {
      prism: liveRef.current.liquidStyle === 'prism' ? 1 : 0,
      horizon: liveRef.current.liquidStyle === 'horizon' ? 1 : 0,
      vinyl_glass: liveRef.current.liquidStyle === 'vinyl_glass' ? 1 : 0,
      monolith: liveRef.current.liquidStyle === 'monolith' ? 1 : 0,
      halo_pulse: liveRef.current.liquidStyle === 'halo_pulse' ? 1 : 0,
      monograph: liveRef.current.liquidStyle === 'monograph' ? 1 : 0,
      eclipse: liveRef.current.liquidStyle === 'eclipse' ? 1 : 0,
      kinetic_bars: liveRef.current.liquidStyle === 'kinetic_bars' ? 1 : 0,
    };

    let width = window.innerWidth;
    let height = window.innerHeight;
    let currentProfile = glassAppearanceService.get().profile;
    const getMaxDpr = () =>
      currentProfile === 'performance' ? 1 : currentProfile === 'balanced' ? 1.5 : 2;
    let dpr = Math.min(window.devicePixelRatio || 1, getMaxDpr());

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, getMaxDpr());
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const unsubGlass = glassAppearanceService.subscribe(() => {
      const nextProf = glassAppearanceService.get().profile;
      if (nextProf !== currentProfile) {
        currentProfile = nextProf;
        resize();
      }
    });

    let rafId = 0;
    let lastTime = performance.now();
    let lastDrawAt = 0;

    const frame = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(frame);

      const cfg = liveRef.current;
      // Frame pacing adaptativo (inspirado en Mochy LookEffects): 24 FPS en pausa,
      // 30 FPS en perfil Optimizado, 60+ FPS en Equilibrado/Calidad.
      const minFrameMs = reducedMotion
        ? 66
        : !cfg.isPlaying
          ? 42
          : currentProfile === 'performance'
            ? 33
            : 0;
      if (minFrameMs > 0 && now - lastDrawAt < minFrameMs) {
        return;
      }
      lastDrawAt = now;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      phase += dt * (reducedMotion ? 0.15 : 0.85 * cfg.flowSpeed);

      // Suavizado cromático camaleón al cambiar de canción
      curPrimary = lerpRgb(curPrimary, cfg.targetPrimary, 0.035);
      curSecondary = lerpRgb(curSecondary, cfg.targetSecondary, 0.035);

      // 1. Lectura de señal FFT real (Local / Radio / Mic / YouTube WebAudio)
      const engine = AudioEngine.getInstance();
      const freqData = engine.getFrequencyData();
      const rawFreq = freqData?.raw;
      let fftSum = 0;
      if (rawFreq && rawFreq.length > 0) {
        const sampleCount = Math.min(48, rawFreq.length);
        for (let i = 0; i < sampleCount; i++) fftSum += rawFreq[i];
      }
      const hasLiveFft = fftSum > 18;

      // 2. Pulso armónico auténtico para Spotify Connect / YouTube iframe cuando no hay FFT directa
      const bpmFreq = (cfg.spotifyBpm / 60) * Math.PI * 2;
      const beatWave = Math.pow(0.5 + 0.5 * Math.sin(now * 0.001 * bpmFreq), 3.2);
      const grooveWave = 0.5 + 0.5 * Math.sin(now * 0.001 * bpmFreq * 0.5 + 1.1);
      const energyBoost = cfg.isPlaying ? 0.35 + cfg.spotifyEnergy * 0.65 : 0.06;

      let bassSum = 0;
      for (let i = 0; i < BINS; i++) {
        let target = 0;
        if (hasLiveFft && rawFreq) {
          const binIdx = Math.min(rawFreq.length - 1, Math.floor((i / BINS) * (rawFreq.length * 0.52)));
          target = (rawFreq[binIdx] / 255) * cfg.reactivity;
        } else if (cfg.isPlaying) {
          const norm = i / BINS;
          const harmonic =
            0.48 * Math.sin(norm * Math.PI * 6 + phase * 2.1) +
            0.32 * Math.cos(norm * Math.PI * 12 - phase * 1.4) +
            0.2 * Math.sin(norm * Math.PI * 20 + phase * 3.0);
          const shaped = Math.max(0, 0.42 + harmonic * 0.42);
          const bassEnv = norm < 0.25 ? beatWave * 0.72 : grooveWave * 0.35;
          target = (shaped * 0.55 + bassEnv) * energyBoost * cfg.reactivity;
        } else {
          // Respiración serena en pausa
          target = (0.04 + 0.025 * Math.sin(phase * 1.4 + i * 0.28)) * cfg.reactivity;
        }
        smoothBins[i] = lerp(smoothBins[i], Math.min(1.45, target), 0.16);
        if (i < 10) bassSum += smoothBins[i];
      }
      const bass = bassSum / 10;

      // Limpieza del lienzo
      ctx.clearRect(0, 0, width, height);

      // ── CAPA 1: Atmósfera Líquida Camaleón (Caústicas suaves de vidrio) ──
      const cx = width * 0.5;
      const cy = height * 0.47;
      const minDim = Math.min(width, height);
      const gi = cfg.glassIntensity;

      const orb1X = cx + Math.cos(phase * 0.42) * width * 0.18;
      const orb1Y = cy + Math.sin(phase * 0.35) * height * 0.14;
      const orb2X = cx + Math.cos(phase * 0.31 + 2.4) * width * 0.22;
      const orb2Y = cy + Math.sin(phase * 0.28 + 1.8) * height * 0.18;
      const orb3X = cx + Math.sin(phase * 0.23 + 4.1) * width * 0.15;
      const orb3Y = cy - Math.cos(phase * 0.26 + 0.9) * height * 0.16;

      const grad1 = ctx.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, minDim * (0.58 + bass * 0.12));
      grad1.addColorStop(0, rgba(curPrimary, 0.26 * gi));
      grad1.addColorStop(0.55, rgba(curPrimary, 0.08 * gi));
      grad1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad1;
      ctx.fillRect(0, 0, width, height);

      const grad2 = ctx.createRadialGradient(orb2X, orb2Y, 0, orb2X, orb2Y, minDim * 0.62);
      grad2.addColorStop(0, rgba(curSecondary, 0.32 * gi));
      grad2.addColorStop(0.5, rgba(curSecondary, 0.1 * gi));
      grad2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad2;
      ctx.fillRect(0, 0, width, height);

      const grad3 = ctx.createRadialGradient(orb3X, orb3Y, 0, orb3X, orb3Y, minDim * 0.42);
      grad3.addColorStop(0, `rgba(255, 255, 255, ${0.075 * gi})`);
      grad3.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad3;
      ctx.fillRect(0, 0, width, height);

      const baseCoverRadius = Math.min(114, minDim * 0.165) * cfg.coverScale;

      // Interpolación fluida de pesos entre estilos (morph continuo sin saltos)
      const morphRate = Math.min(1, dt * 6.5);
      modeWeights.prism = lerp(modeWeights.prism, cfg.liquidStyle === 'prism' ? 1 : 0, morphRate);
      modeWeights.horizon = lerp(modeWeights.horizon, cfg.liquidStyle === 'horizon' ? 1 : 0, morphRate);
      modeWeights.vinyl_glass = lerp(modeWeights.vinyl_glass, cfg.liquidStyle === 'vinyl_glass' ? 1 : 0, morphRate);
      modeWeights.monolith = lerp(modeWeights.monolith, cfg.liquidStyle === 'monolith' ? 1 : 0, morphRate);
      modeWeights.halo_pulse = lerp(modeWeights.halo_pulse, cfg.liquidStyle === 'halo_pulse' ? 1 : 0, morphRate);
      modeWeights.monograph = lerp(modeWeights.monograph, cfg.liquidStyle === 'monograph' ? 1 : 0, morphRate);
      modeWeights.eclipse = lerp(modeWeights.eclipse, cfg.liquidStyle === 'eclipse' ? 1 : 0, morphRate);
      modeWeights.kinetic_bars = lerp(modeWeights.kinetic_bars, cfg.liquidStyle === 'kinetic_bars' ? 1 : 0, morphRate);

      // ── CAPA 2: Modo específico con crossfade óptico (Cristal / Onda / Vinilo de Cristal) ──
      if (modeWeights.prism > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.prism;
        const ringBase = baseCoverRadius + 24 + bass * 10;

        // Halo exterior translúcido coloreado
        const drawLiquidRing = (
          ampScale: number,
          phaseOffset: number,
          strokeStyle: string,
          fillStyle: string | null,
          lineWidth: number
        ) => {
          const pts: { x: number; y: number }[] = [];
          for (let i = 0; i < BINS; i++) {
            const angle = (i / BINS) * Math.PI * 2 - Math.PI / 2;
            // Simetría orgánica izquierda/derecha para estética minimalista
            const mirrorIdx = i < BINS / 2 ? i : BINS - i;
            const v = smoothBins[mirrorIdx % BINS];
            const organic = Math.sin(angle * 3 + phase * 1.2 + phaseOffset) * 4.5;
            const r = ringBase + v * ampScale + organic;
            pts.push({ x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
          }

          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const p0 = pts[i];
            const p1 = pts[(i + 1) % pts.length];
            const mx = (p0.x + p1.x) * 0.5;
            const my = (p0.y + p1.y) * 0.5;
            if (i === 0) {
              const pLast = pts[pts.length - 1];
              ctx.moveTo((pLast.x + p0.x) * 0.5, (pLast.y + p0.y) * 0.5);
            }
            ctx.quadraticCurveTo(p0.x, p0.y, mx, my);
          }
          ctx.closePath();
          if (fillStyle) {
            ctx.fillStyle = fillStyle;
            ctx.fill();
          }
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        };

        // Capa de dispersión cromática prismática (desfase de 1.5° entre canal secundario y primario)
        drawLiquidRing(
          50,
          -0.026,
          rgba(curSecondary, 0.34 * gi),
          null,
          1.6
        );
        // Capa de vidrio exterior con tinte de portada
        drawLiquidRing(
          44,
          0,
          rgba(curPrimary, 0.54 * gi),
          rgba(curPrimary, 0.065 * gi),
          1.9
        );
        // Capa especular blanca interior tipo mercurio/cristal
        drawLiquidRing(
          28,
          1.4,
          `rgba(255, 255, 255, ${0.60 * gi})`,
          null,
          1.2
        );
        ctx.restore();
      }

      if (modeWeights.horizon > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.horizon;
        // 3 cintas armónicas horizontales de vidrio líquido
        const drawRibbon = (
          yOffset: number,
          amp: number,
          freqMul: number,
          speedMul: number,
          stroke: string,
          fillTop: string
        ) => {
          const baseY = cy + yOffset;
          const steps = 64;
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const x = u * width;
            // Envolvente suave que se atenúa en los bordes
            const env = Math.sin(u * Math.PI);
            const bin = smoothBins[Math.floor(u * (BINS - 1))];
            const wave =
              Math.sin(u * Math.PI * freqMul + phase * speedMul) * (10 + bin * amp) +
              Math.cos(u * Math.PI * (freqMul * 1.7) - phase * speedMul * 0.7) * (5 + bin * amp * 0.5);
            const y = baseY + wave * env;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // Relleno vítreo sutil hacia abajo
          ctx.lineTo(width, baseY + 110);
          ctx.lineTo(0, baseY + 110);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, baseY - 30, 0, baseY + 110);
          fillGrad.addColorStop(0, fillTop);
          fillGrad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = fillGrad;
          ctx.fill();
        };

        drawRibbon(
          26,
          62,
          3.2,
          1.1,
          rgba(curPrimary, 0.55 * gi),
          rgba(curPrimary, 0.11 * gi)
        );
        drawRibbon(
          42,
          44,
          4.6,
          -0.85,
          `rgba(255, 255, 255, ${0.46 * gi})`,
          `rgba(255, 255, 255, ${0.055 * gi})`
        );
        drawRibbon(
          58,
          34,
          2.4,
          0.65,
          rgba(curSecondary, 0.52 * gi),
          rgba(curSecondary, 0.08 * gi)
        );
        ctx.restore();
      }

      if (modeWeights.vinyl_glass > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.vinyl_glass;
        // Vinilo de cristal esmerilado girando suavemente tras la carátula con inercia real
        const targetVel = cfg.isPlaying && !reducedMotion ? 0.55 * cfg.flowSpeed : 0;
        vinylVel = lerp(vinylVel, targetVel, 0.045);
        vinylAngle += dt * vinylVel;

        const vinylCx = cx + baseCoverRadius * (0.28 + 0.18 * modeWeights.vinyl_glass);
        const vinylCy = cy;
        const vinylR = baseCoverRadius * 0.94;

        ctx.save();
        ctx.translate(vinylCx, vinylCy);
        ctx.rotate(vinylAngle);

        // Disco translúcido de cristal
        const discGrad = ctx.createRadialGradient(0, 0, vinylR * 0.18, 0, 0, vinylR);
        discGrad.addColorStop(0, rgba(curPrimary, 0.24 * gi));
        discGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.07)');
        discGrad.addColorStop(0.85, 'rgba(12, 16, 28, 0.42)');
        discGrad.addColorStop(1, 'rgba(255, 255, 255, 0.22)');
        ctx.beginPath();
        ctx.arc(0, 0, vinylR, 0, Math.PI * 2);
        ctx.fillStyle = discGrad;
        ctx.fill();
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.32 * gi})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Micro-surcos concéntricos
        for (let g = 0.36; g <= 0.9; g += 0.075) {
          ctx.beginPath();
          ctx.arc(0, 0, vinylR * g, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 0.75;
          ctx.stroke();
        }

        // Reflejo especular giratorio de cristal
        const sheenGrad = ctx.createLinearGradient(-vinylR, -vinylR, vinylR, vinylR);
        sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
        sheenGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
        sheenGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
        sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
        ctx.beginPath();
        ctx.arc(0, 0, vinylR - 1, 0, Math.PI * 2);
        ctx.fillStyle = sheenGrad;
        ctx.fill();

        // Etiqueta central
        ctx.beginPath();
        ctx.arc(0, 0, vinylR * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = rgba(curPrimary, 0.55);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, vinylR * 0.06, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(6, 9, 16, 0.9)';
        ctx.fill();

        ctx.restore();

        // Aro espectral sutil alrededor del vinilo
        ctx.beginPath();
        ctx.arc(vinylCx, vinylCy, vinylR + 8 + bass * 12, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(curPrimary, (0.28 + bass * 0.35) * gi);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }

      if (modeWeights.monolith > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.monolith;
        // Columnas espectrales de cristal vertical con simetría de estudio y reflejo suave
        const barCount = 36;
        const spanW = Math.min(width * 0.78, 720);
        const startX = cx - spanW * 0.5;
        const stepX = spanW / barCount;
        const barW = Math.max(3, stepX * 0.42);
        const maxBarH = Math.min(height * 0.24, 150);
        const baselineY = cy + baseCoverRadius * 0.12;

        const barGrad = ctx.createLinearGradient(0, baselineY - maxBarH, 0, baselineY + maxBarH * 0.45);
        barGrad.addColorStop(0, `rgba(255, 255, 255, ${0.72 * gi})`);
        barGrad.addColorStop(0.45, rgba(curPrimary, 0.56 * gi));
        barGrad.addColorStop(1, rgba(curSecondary, 0.06 * gi));
        ctx.fillStyle = barGrad;

        for (let i = 0; i < barCount; i++) {
          const mirror = Math.abs((i / (barCount - 1)) * 2 - 1);
          const binIdx = Math.min(BINS - 1, Math.floor(mirror * (BINS * 0.6)));
          const level = smoothBins[binIdx];
          const h = Math.max(6, (0.14 + level * 1.1) * maxBarH * (1 - mirror * 0.32));
          const x = startX + i * stepX + (stepX - barW) * 0.5;

          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, baselineY - h, barW, h * 1.45, barW * 0.5);
          } else {
            ctx.rect(x, baselineY - h, barW, h * 1.45);
          }
          ctx.fill();
        }
        ctx.restore();
      }

      if (modeWeights.halo_pulse > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.halo_pulse;
        // Anillos orbitales concéntricos con nodos armónicos en rotación lenta
        const ringCount = 4;
        for (let r = 0; r < ringCount; r++) {
          const norm = r / (ringCount - 1);
          const radius = baseCoverRadius + 24 + r * 30 + bass * (12 + r * 5);
          const rot = phase * (0.45 - norm * 0.22) * (r % 2 === 0 ? 1 : -1);

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rot);

          ctx.beginPath();
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.strokeStyle =
            r === 0
              ? `rgba(255, 255, 255, ${(0.42 + bass * 0.25) * gi})`
              : rgba(r % 2 === 0 ? curPrimary : curSecondary, (0.36 - norm * 0.14) * gi);
          ctx.lineWidth = r === 0 ? 1.6 : 1.0;
          ctx.stroke();

          // Nodos luminosos orbitales
          const nodes = 3 + r;
          for (let n = 0; n < nodes; n++) {
            const a = (n / nodes) * Math.PI * 2;
            const nx = Math.cos(a) * radius;
            const ny = Math.sin(a) * radius;
            const nr = 2.2 + smoothBins[(r * 11 + n * 5) % BINS] * 3.8;
            ctx.beginPath();
            ctx.arc(nx, ny, nr, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 255, 255, ${0.78 * gi})`;
            ctx.fill();
          }
          ctx.restore();
        }
        ctx.restore();
      }

      if (modeWeights.monograph > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.monograph;
        // Retícula editorial monográfica de alto contraste + pulso sismográfico de tinta blanca
        const gridStep = Math.max(44, Math.round(minDim * 0.065));
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.045 * gi})`;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (let gx = (width % gridStep) * 0.5; gx < width; gx += gridStep) {
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
        }
        for (let gy = (height % gridStep) * 0.5; gy < height; gy += gridStep) {
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
        }
        ctx.stroke();

        // Línea de horizonte fina con marcas de calibración
        const axisY = cy;
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.14 * gi})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(width * 0.08, axisY);
        ctx.lineTo(width * 0.92, axisY);
        ctx.stroke();

        // Trazado sismográfico dual (tinta blanca nítida + eco gris plata)
        const drawSeismo = (ampMul: number, phaseShift: number, stroke: string, lw: number) => {
          const pts = 96;
          ctx.beginPath();
          for (let i = 0; i <= pts; i++) {
            const u = i / pts;
            const x = width * (0.08 + u * 0.84);
            const env = Math.pow(Math.sin(u * Math.PI), 1.35);
            const bin = smoothBins[Math.min(BINS - 1, Math.floor(u * (BINS - 1)))];
            const spike =
              Math.sin(u * Math.PI * 14 + phase * 1.9 + phaseShift) * (6 + bin * 68 * ampMul) +
              Math.cos(u * Math.PI * 26 - phase * 2.4 + phaseShift) * (bin * 24 * ampMul);
            const y = axisY + spike * env;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = stroke;
          ctx.lineWidth = lw;
          ctx.stroke();
        };

        drawSeismo(0.7, 0.8, `rgba(255, 255, 255, ${0.26 * gi})`, 1.0);
        drawSeismo(1.0, 0, `rgba(255, 255, 255, ${0.84 * gi})`, 1.75);
        ctx.restore();
      }

      // ── CAPA 2G: Modo Eclipse Corona (anillo solar refractivo con prominencias armónicas) ──
      if (modeWeights.eclipse > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.eclipse;
        const coronaR = baseCoverRadius + 28 + bass * 18;

        // Halo corona difuso exterior
        const cGrad = ctx.createRadialGradient(cx, cy, coronaR * 0.78, cx, cy, coronaR * 1.95);
        cGrad.addColorStop(0, 'rgba(0,0,0,0)');
        cGrad.addColorStop(0.28, rgba(curPrimary, 0.34 * gi));
        cGrad.addColorStop(0.55, rgba(curSecondary, 0.16 * gi));
        cGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coronaR * 1.95, 0, Math.PI * 2);
        ctx.fill();

        // Prominencias corona en 3 arcos armónicos contrarrotantes
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 3; k++) {
          const rArc = coronaR + k * 14 + bass * (12 + k * 6);
          const start = phase * (k % 2 === 0 ? 0.55 : -0.42) + k * 2.1;
          const span = 1.15 + smoothBins[(k * 11) % BINS] * 1.35;
          ctx.beginPath();
          ctx.arc(cx, cy, rArc, start, start + span);
          ctx.strokeStyle = k === 0 ? `rgba(255,255,255,${0.72 * gi})` : rgba(k === 1 ? curPrimary : curSecondary, 0.52 * gi);
          ctx.lineWidth = k === 0 ? 2.2 : 1.35;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // ── CAPA 2H: Modo Barras Cinéticas (espectro de cristal arquitectónico espejado) ──
      if (modeWeights.kinetic_bars > 0.015) {
        ctx.save();
        ctx.globalAlpha = modeWeights.kinetic_bars;
        const barCount = 48;
        const spanW = Math.min(width * 0.84, 960);
        const startX = cx - spanW * 0.5;
        const stepX = spanW / barCount;
        const barW = Math.max(3, stepX * 0.46);
        const maxH = Math.min(height * 0.24, 175);

        const bGrad = ctx.createLinearGradient(0, cy - maxH, 0, cy + maxH);
        bGrad.addColorStop(0, `rgba(255, 255, 255, ${0.78 * gi})`);
        bGrad.addColorStop(0.45, rgba(curPrimary, 0.48 * gi));
        bGrad.addColorStop(0.55, rgba(curSecondary, 0.42 * gi));
        bGrad.addColorStop(1, `rgba(255, 255, 255, ${0.28 * gi})`);
        ctx.fillStyle = bGrad;

        for (let i = 0; i < barCount; i++) {
          const norm = Math.abs((i / (barCount - 1)) * 2 - 1);
          const binIdx = Math.min(BINS - 1, Math.floor(norm * (BINS * 0.7)));
          const val = smoothBins[binIdx];
          const h = Math.max(6, (0.08 + val * 0.92) * maxH * (1 - norm * 0.32));
          const x = startX + i * stepX + (stepX - barW) * 0.5;

          ctx.beginPath();
          ctx.roundRect(x, cy - h, barW, h * 2, barW * 0.5);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastTime = performance.now();
        lastDrawAt = 0;
        rafId = requestAnimationFrame(frame);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (!document.hidden) {
      rafId = requestAnimationFrame(frame);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubGlass();
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      releaseCanvasMemory(canvas);
    };
  }, [isActive]);

  const coverCardSize = `clamp(144px, min(calc(${Math.round(188 * coverScale)}px), 44vw, 29vh), 248px)`;
  const shiftClass = isLyricsOpen
    ? 'lg:-translate-x-20'
    : isSidebarOpen
      ? 'lg:translate-x-16'
      : '';

  const trackKey = currentTrack?.spotifyUri || currentTrack?.id || 'idle';

  return (
    <div
      ref={stageRef}
      className={`relative w-full h-full overflow-hidden select-none flex items-center justify-center ${
        hasExternalAtmosphere ? 'bg-transparent' : 'bg-[#05070e]'
      }`}
    >
      {/* Fondo Kawarp líquido derivado de la portada (como Cover Flow) */}
      {!hasExternalAtmosphere && (
        <div className="absolute inset-0 opacity-85 pointer-events-none" aria-hidden="true">
          <CoverFlowKawarpBackdrop
            coverUrl={currentTrack?.coverUrl}
            coverKey={trackKey}
            primaryColor={paletteHex.primary}
            secondaryColor={paletteHex.secondary}
            isPlaying={isPlaying}
          />
        </div>
      )}

      {/* Lienzo óptico Liquid Glass (60/120Hz GPU) */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 z-[5] w-full h-full pointer-events-none"
      />

      {/* Centro óptico minimalista: Portada en cristal con refracción SVG (título/artista vive una sola vez en el dock) */}
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={IOS_SPRING.gentle}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.18}
        onDragEnd={handleCoverSwipe}
        className={`relative z-10 w-full max-w-[min(88vw,360px)] flex flex-col items-center text-center px-4 cursor-grab active:cursor-grabbing transition-transform duration-500 ease-out ${shiftClass}`}
        style={{ marginTop: '-2vh' }}
      >
        <div
          ref={coverCardRef}
          className="relative rounded-[26px] p-2 glassify-surface transition-transform duration-200 ease-out shrink-0"
          style={{
            width: coverCardSize,
            height: coverCardSize,
            willChange: 'transform',
            backdropFilter: glassFilterUrl
              ? `${glassFilterUrl} blur(14px)`
              : glassProfile === 'performance'
                ? 'blur(10px) saturate(140%)'
                : 'blur(16px) saturate(165%)',
            WebkitBackdropFilter: glassFilterUrl
              ? `${glassFilterUrl} blur(14px)`
              : glassProfile === 'performance'
                ? 'blur(10px) saturate(140%)'
                : 'blur(16px) saturate(165%)',
            boxShadow: 'var(--glass-shadow-lg), var(--liquify-bevel)',
          }}
        >
          <div
            onDoubleClick={handleDoubleTapFavorite}
            title="Desliza para cambiar de canción · Doble clic para Me gusta"
            className="relative w-full h-full rounded-[19px] overflow-hidden bg-white/[0.04]"
            style={{
              perspective: 720,
              boxShadow: 'var(--liquify-bevel), 0 0 0 1px rgba(var(--album-primary-rgb), 0.16)',
            }}
          >
            {heartBurstKey > 0 && (
              <motion.div
                key={`heart-burst-${heartBurstKey}`}
                aria-hidden="true"
                initial={{ opacity: 0.95, scale: 0.55 }}
                animate={{ opacity: 0, scale: 1.55 }}
                transition={{ duration: 0.65, ease: IOS_EASE.out }}
                className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
              >
                <Heart className="w-16 h-16 text-rose-400 fill-rose-400 drop-shadow-[0_6px_24px_rgba(244,63,94,0.65)]" />
              </motion.div>
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={trackKey}
                initial={{ rotateY: navDir > 0 ? -24 : 24, opacity: 0, scale: 0.93 }}
                animate={{ rotateY: 0, opacity: 1, scale: 1 }}
                exit={{ rotateY: navDir > 0 ? 24 : -24, opacity: 0, scale: 0.93 }}
                transition={IOS_SPRING.snappy}
                className="w-full h-full flex items-center justify-center"
              >
                {currentTrack?.coverUrl && !coverFailed ? (
                  <img
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    draggable={false}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedCoverUrl(currentTrack.coverUrl || null)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-white/[0.04] text-white/55">
                    <Music className="w-8 h-8" />
                    <span className="font-mono text-[10px] uppercase tracking-[0.22em]">
                      Aura3D Liquid
                    </span>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {/* Barrido especular direccional al cambiar de canción */}
            <motion.div
              key={`lq-sweep-${trackKey}`}
              aria-hidden="true"
              initial={{ x: navDir > 0 ? '-130%' : '130%', opacity: 0.72 }}
              animate={{ x: navDir > 0 ? '130%' : '-130%', opacity: 0 }}
              transition={{ duration: 0.56, ease: IOS_EASE.out }}
              className="pointer-events-none absolute inset-y-0 -inset-x-6 skew-x-[-20deg]"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.28) 50%, rgba(255,255,255,0.05) 64%, transparent 100%)',
              }}
            />

            {/* Reflejo especular dinámico ligado al puntero (cristal óptico Glassify) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[19px]"
              style={{
                background:
                  'radial-gradient(circle 140% at var(--sheen-x, 34%) var(--sheen-y, 18%), rgba(255,255,255,0.24) 0%, rgba(255,255,255,0.04) 36%, transparent 62%)',
              }}
            />
          </div>

          {/* Reflejo sutil de espejo líquido bajo la funda */}
          {currentTrack?.coverUrl && !coverFailed && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-2 right-2 top-[calc(100%+6px)] h-[42px] rounded-[19px] overflow-hidden opacity-[0.20]"
              style={{
                transform: 'scaleY(-1)',
                filter: 'blur(1.5px)',
                maskImage: 'linear-gradient(to top, rgba(0,0,0,0.72), transparent 82%)',
                WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.72), transparent 82%)',
              }}
            >
              <img src={currentTrack.coverUrl} alt="" draggable={false} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};

export default LiquidGlassVisualizer;
