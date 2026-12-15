import React, { useRef, useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useVisualizer } from '../../hooks/useVisualizer';
import { useChameleonPalette } from '../../hooks/useChameleonPalette';
import { usePlayerStore } from '../../stores/playerStore';
import { getStudioMood, useAestheticStore } from '../../stores/aestheticStore';
import {
  Ghost,
  Radio,
  Disc3,
  Waves,
  Activity,
  Zap,
  Globe2,
  ChevronLeft,
  ChevronRight,
  Shapes,
} from 'lucide-react';
import { IOS_EASE } from '../../motion/iosSprings';
import { LogoDisc } from '../UI/LogoDisc';
import { useActiveLogo } from '../../hooks/useActiveLogo';
import { clampDelta, decayForDt, frameScale, rateForDt } from '../../utils/frameTiming';
import { AuraRenderer } from './aura/auraRenderer';
import { buildAuraPalette, DEFAULT_AURA_PARAMS, type AuraSignals } from './aura/auraLayout';
import {
  KICK_MAX_PEAK,
  applyKickImpulse,
  createKickSpring,
  kickPeakForStrength,
  stepKickSpring,
} from '../../utils/kickSpring';
import {
  DEFAULT_VOID_EFFECT,
  isVoidEffectId,
  migrateVoidEffectId,
  resolveVoidFx,
} from '../../config/visualPresets';
import { drawVoidEffect, createVoidFxState, type VoidFxState } from './voidEffects';
import { QUALITY_PROFILES, canvasDprFor } from '../../utils/qualityProfile';
import { useFPSMonitor } from '../../hooks/useFPSMonitor';
import { useProEffectsManager } from '../../hooks/useProEffectsManager';
import {
  renderKickShockwave,
  renderChromaticRing,
  renderPulseGrid,
  renderMercuryTrails,
  renderConstellationLines,
  renderPlasmaVortex,
  renderGravitationalLensRings,
  renderAuroraRibbons,
  renderCrystalShards,
  spawnCrystalShards,
  renderHolographicScanlines,
} from './effects';
import type { Shockwave, CrystalShard, ApexTrail } from './effects';
import { useShallow } from 'zustand/react/shallow';

// 6 formas físicas originales (no genéricas) para el escenario Void
const CURATED_VOID_FORMS = [
  {
    id: 'crystal' as const,
    name: 'Gota Cáustica',
    tag: 'Obsidiana Dispersiva',
    desc: 'Vidrio líquido negro con contornos Fresnel de dispersión óptica girando con la luz.',
  },
  {
    id: 'particles' as const,
    name: 'Cromo Líquido',
    tag: 'Mercurio & Obsidiana',
    desc: 'Anillo escultórico de plata fundida y obsidiana pura con reflejo metálico continuo.',
  },
  {
    id: 'fractal' as const,
    name: 'Vinilo Maestro',
    tag: 'Disco Analógico',
    desc: 'Vinilo LP con microsurcos ópticos, reflejo especular y giro continuo al reproducir.',
  },
  {
    id: 'wave' as const,
    name: 'Lente de Zafiro',
    tag: 'Apple Music Puro',
    desc: 'Portada flotante en cristal de zafiro con malla cromática viva derivada del álbum.',
  },
  {
    id: 'spectrum' as const,
    name: 'CD Prismático',
    tag: 'Óptica Iridescente',
    desc: 'Anillo óptico de policarbonato con difracción prismática real girando con la luz.',
  },
  {
    id: 'geometry' as const,
    name: 'Carrete de Cinta',
    tag: 'Reel-to-Reel Estudio',
    desc: 'Carrete metálico analógico de estudio con 3 cortes de precisión en rotación serena.',
  },
] as const;
const LOGO_PRESETS = [
  { id: 'ghost', name: 'Fantasma Minimal', icon: Ghost },
  { id: 'pulsar', name: 'Onda Pulsar', icon: Radio },
  { id: 'vinyl', name: 'Disco Vinilo', icon: Disc3 },
  { id: 'waves', name: 'Frecuencias', icon: Waves },
  { id: 'equalizer', name: 'Ecualizador', icon: Activity },
  { id: 'zap', name: 'Energía', icon: Zap },
  { id: 'orbit', name: 'Órbita', icon: Globe2 },
];



interface VoidStar {
  x: number; // Normalized -1 to 1
  y: number;
  size: number;
  phase: number;
}

const DEFAULT_VOID_STARS: VoidStar[] = Array.from({ length: 28 }, (_, i) => {
  const angle = ((i * 137.508) % 360) * (Math.PI / 180);
  const r = Math.sqrt(((i + 0.5) / 28)) * 0.85;
  return {
    x: Math.cos(angle) * r,
    y: Math.sin(angle) * r,
    size: 0.9 + ((i * 7) % 10) * 0.16,
    phase: (i * 0.83) % (Math.PI * 2),
  };
});

const clamp = (val: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, val));

const followAudioBand = (
  current: number,
  target: number,
  attack: number,
  release: number,
  dt: number
): number => current + (target - current) * rateForDt(target > current ? attack : release, dt);

const computeScaleFactor = (): number => {
  if (typeof window === 'undefined') return 0.96;
  const minDim = Math.min(window.innerWidth, window.innerHeight);
  // Escala generosa para que la portada circular del Void sea protagonista sin halo externo
  return clamp(minDim / 780, 0.48, 1.02);
};

export const RainbowBlobVisualizer: React.FC = () => {
  const {
    blobSettings,
    updateBlobSettings,
    blobShape,
    setBlobShape,
    blobWaveMode,
    blobWaveIntensity,
    blobBassBoomThreshold,
    blobBassBoomIntensity,
    blobScale,
    musicSensitivity,
    isMicActive,
    isPlaying,
    autoMode,
    dynamicColor,
    isLucid,
    lucidTheme,
    lucidPrimaryColor,
    isSidebarOpen,
    isVisualizerSettingsOpen,
    isMiniPlayerOpen,
    isZenMode,
  } = usePlayerStore(
    useShallow((s) => ({
      blobSettings: s.blobSettings,
      updateBlobSettings: s.updateBlobSettings,
      blobShape: s.blobShape,
      setBlobShape: s.setBlobShape,
      blobWaveMode: s.blobWaveMode,
      blobWaveIntensity: s.blobWaveIntensity,
      blobBassBoomThreshold: s.blobBassBoomThreshold,
      blobBassBoomIntensity: s.blobBassBoomIntensity,
      blobScale: s.blobScale,
      musicSensitivity: s.musicSensitivity,
      isMicActive: s.isMicActive,
      isPlaying: s.isPlaying,
      autoMode: s.autoMode,
      dynamicColor: s.dynamicColor,
      isLucid: s.isLucid,
      lucidTheme: s.lucidTheme,
      lucidPrimaryColor: s.lucidPrimaryColor,
      isSidebarOpen: s.isSidebarOpen,
      isVisualizerSettingsOpen: s.isVisualizerSettingsOpen,
      isMiniPlayerOpen: s.isMiniPlayerOpen,
      isZenMode: s.isZenMode,
    }))
  );

  // Smoothing 0.2 synchronized with audio engine
  // timeBased: suavizado, auto-gain y detector de bombo en función del tiempo real (no del nº de frames)
  const { getSmoothedData } = useVisualizer(0.2, { timeBased: true });
  const albumPalette = useChameleonPalette();
  const albumPaletteRef = useRef(albumPalette);
  useEffect(() => {
    albumPaletteRef.current = albumPalette;
  }, [albumPalette]);
  const liquifyVinylMode = useAestheticStore((s) => s.liquifyVinylMode);

  // Logo de la canción actual: carátula propia de la canción + estilo guardado (no una sola imagen global)
  const activeLogo = useActiveLogo();

  const blobSettingsRef = useRef(blobSettings);
  useEffect(() => {
    blobSettingsRef.current = blobSettings;
  }, [blobSettings]);

  const { deactivateHeaviestEffects } = useProEffectsManager(blobSettings, updateBlobSettings);

  // Calidad efectiva (elección del usuario limitada por la calidad automática por FPS)
  const effectiveTier = usePlayerStore((s) => s.effectiveTier);
  const qualityRef = useRef(QUALITY_PROFILES[effectiveTier]);
  useEffect(() => {
    qualityRef.current = QUALITY_PROFILES[effectiveTier];
  }, [effectiveTier]);

  const { recordFrame } = useFPSMonitor({
    thresholdFps: 45,
    lowFpsDurationMs: 2000,
    onPerformanceDrop: () => {
      // Primero lo barato de perder: menos resolución del aura (conserva la respuesta al kick)
      auraStateRef.current.res = Math.max(96, Math.round(auraStateRef.current.res * 0.75));
      deactivateHeaviestEffects(2);
    },
  });
  const recordFrameRef = useRef(recordFrame);
  useEffect(() => {
    recordFrameRef.current = recordFrame;
  }, [recordFrame]);

  // Buffers persistentes para Efectos Pro (Cero allocations en 60 FPS)
  const shockwavesRef = useRef<Shockwave[]>([]);
  const crystalShardsRef = useRef<CrystalShard[]>([]);
  const apexTrailsRef = useRef<Map<number, ApexTrail>>(new Map());
  const smoothedTrebleRef = useRef(0);
  const hardwareMultiplier = useRef<number>(1.0);

  useEffect(() => {
    const cores = navigator.hardwareConcurrency || 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
    if (cores < 4 || memory < 4) {
      hardwareMultiplier.current = 0.5;
      auraStateRef.current.res = 160;
    }
  }, []);

  useEffect(() => {
    const trails = apexTrailsRef.current;
    return () => {
      shockwavesRef.current = [];
      crystalShardsRef.current = [];
      trails.clear();
    };
  }, []);

  // Unitary scale factor u: responsive clamp
  const [scaleU, setScaleU] = useState<number>(computeScaleFactor);
  const scaleURef = useRef<number>(computeScaleFactor());

  const containerRef = useRef<HTMLDivElement>(null);
  const ambientBgRef = useRef<HTMLDivElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const haloGlowRef = useRef<HTMLDivElement>(null);
  const circleRef = useRef<HTMLDivElement>(null);
  const auroraRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Internal twinkling stars for DHONKIO mode (deterministas, sin Math.random en render)
  const voidStars = useRef<VoidStar[]>(DEFAULT_VOID_STARS);

  // Estado persistente de los efectos minimalistas (p. ej. anillos de Marea)
  const voidFxState = useRef<VoidFxState>(createVoidFxState());

  // Migra formas guardadas que ya no existen en el catálogo
  useEffect(() => {
    if (!isVoidEffectId(blobShape)) setBlobShape(migrateVoidEffectId(blobShape));
  }, [blobShape, setBlobShape]);

  // Audio smoothing refs
  const smoothedBassRef = useRef(0);
  const smoothedMidsRef = useRef(0);
  const smoothedEnergyRef = useRef(0);

  // Kick Spring Physics & Parametric Morphing
  const kickSpringRef = useRef(createKickSpring());

  // Aura cromática: canvas de baja resolución detrás del disco + estado compartido de sus capas
  const auraCanvasRef = useRef<HTMLCanvasElement>(null);
  const auraRendererRef = useRef<AuraRenderer | null>(null);
  // body/bloom siguen al kick con distinto desfase; res es la resolución actual del buffer (baja si hay poco rendimiento)
  const auraStateRef = useRef({ body: 0, bloom: 0, res: 256, paletteKey: '', palette: [] as string[] });
  const auraBodySignals = useRef<AuraSignals>({ time: 0, kick: 0, kickEnv: 0, bass: 0, mids: 0, treble: 0, energy: 0, chroma: [] });
  const auraBloomSignals = useRef<AuraSignals>({ time: 0, kick: 0, kickEnv: 0, bass: 0, mids: 0, treble: 0, energy: 0, chroma: [] });
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    auraRendererRef.current = new AuraRenderer();
    const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    reducedMotionRef.current = !!mq?.matches;
    const onChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq?.addEventListener?.('change', onChange);
    return () => {
      mq?.removeEventListener?.('change', onChange);
      auraRendererRef.current?.dispose();
      auraRendererRef.current = null;
    };
  }, []);
  const morphNRef = useRef(blobSettings.catEarsCount ?? 2);

  // Envolvente del kick
  const kickEnvRef = useRef(0);

  // Window resize handler: update scale factor ref and canvas dimensions
  useEffect(() => {
    const handleResize = () => {
      const u = computeScaleFactor();
      scaleURef.current = u;
      setScaleU(u);

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = canvasDprFor(qualityRef.current, window.devicePixelRatio);
        const displaySize = Math.round(700 * u);
        canvas.width = Math.round(displaySize * dpr);
        canvas.height = Math.round(displaySize * dpr);
        canvas.style.width = `${displaySize}px`;
        canvas.style.height = `${displaySize}px`;
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
    // effectiveTier: al cambiar la calidad automática el canvas se redimensiona con el nuevo DPR
  }, [effectiveTier]);

  const isSunset = blobSettings.backgroundAtmosphere === 'sunset';

  // Main 60 FPS animation render loop using performance.now() clock
  useEffect(() => {
    let animId: number;
    let phase = 0;
    let angle = 0;
    let lastFrame = performance.now();

    const render = () => {
      const bs = blobSettingsRef.current;
      const now = performance.now();
      const timeSec = now * 0.001;
      // Intervalo real acotado: una pestaña reanudada o un tirón no teletransporta la animación
      const dt = clampDelta((now - lastFrame) / 1000);
      lastFrame = now;
      const frames = frameScale(dt);
      const u = scaleURef.current;

      // Calibración adaptativa del bombo: respuesta inmediata y musical
      const kickCalibSens = 1.0 + (bs.kickThreshold ?? 0.32) * 2.8;
      const { bass, mids, highs, energy, raw, chroma, kick, kickStrength } = getSmoothedData(kickCalibSens);
      const audioSens = musicSensitivity ?? 1.0;
      const isAudioActive = energy > 0.005 || isPlaying || isMicActive;

      // Exponential moving average filter con ganancia de sensibilidad
      const effectiveBass = bass * audioSens;
      const effectiveMids = mids * audioSens;
      const effectiveHighs = highs * audioSens;
      const effectiveEnergy = energy * audioSens;

      // Seguimiento ágil y orgánico: respuesta rápida a transitorios sin retardo
      smoothedBassRef.current = followAudioBand(smoothedBassRef.current, effectiveBass, 0.90, 0.22, dt);
      smoothedMidsRef.current = followAudioBand(smoothedMidsRef.current, effectiveMids, 0.82, 0.20, dt);
      smoothedTrebleRef.current = followAudioBand(smoothedTrebleRef.current, effectiveHighs, 0.92, 0.28, dt);
      smoothedEnergyRef.current = followAudioBand(smoothedEnergyRef.current, effectiveEnergy, 0.85, 0.18, dt);

      const sBass = smoothedBassRef.current;
      const sMids = smoothedMidsRef.current;
      const sTreble = smoothedTrebleRef.current;
      const sEnergy = smoothedEnergyRef.current;

      const rotSpeed = bs.rotationSpeed ?? 1.0;
      const rotDir = bs.rotationDirection === 'counter_clockwise' ? -1 : 1;
      // Incrementos calibrados por frame a 60 FPS; multiplicar por `frames` los hace por segundo
      if (isAudioActive) {
        // Cada banda mueve una dimensión distinta: los graves deforman el contorno,
        // los medios gobiernan el giro y los agudos añaden microvariación rápida.
        phase += (0.016 + sBass * 0.035 + sTreble * 0.045) * rotSpeed * frames;
        angle += (0.16 + sMids * 0.72 + sTreble * 0.2) * rotSpeed * rotDir * frames;
      } else {
        phase += 0.015 * rotSpeed * frames;
        angle += 0.1 * rotSpeed * rotDir * frames;
      }

      // Morphing for Cat-Ears / Sacred Geometry
      const targetN = bs.catEarsCount ?? 2;
      morphNRef.current += (targetN - morphNRef.current) * rateForDt(0.12, dt);

      // ── Kick Transient & iOS Spring Damping Integration ──
      const kPower = bs.kickPower ?? 1.6;

      // El bombo lo detecta el hook (flujo positivo de graves en amplitud lineal)
      const isKickTriggered = isAudioActive && kick;
      const boomStrength = isKickTriggered ? kickStrength : 0;
      if (isKickTriggered) {
        // El pico de expansión sale de la fuerza real del golpe (curva 1.4: suave ≠ fuerte),
        // escalado por «Intensidad» y «Potencia». 1.6 es la potencia neutra histórica.
        applyKickImpulse(
          kickSpringRef.current,
          kickPeakForStrength(boomStrength, bs.kickIntensity ?? 1.0, kPower / 1.6)
        );
        kickEnvRef.current = Math.max(kickEnvRef.current, boomStrength);
      }
      kickEnvRef.current *= decayForDt(0.9, dt);

      // Resorte elástico con solución analítica: la misma curva a 30, 60 o 144 FPS
      stepKickSpring(kickSpringRef.current, dt);

      // En Mandala ('fractal') el núcleo permanece sereno y solo gira con fluidez;
      // en el resto de formas curadas el resplandor ambiental respira con la música sin rebotes bruscos.
      const isMandalaOnly = blobShape === 'fractal';
      const escala = 0.52;
      const borderRadius = '50%';

      if (circleRef.current) {
        circleRef.current.style.transform = `scale(${escala})`;
      }

      if (haloRef.current) {
        haloRef.current.style.borderRadius = borderRadius;
        haloRef.current.style.transform = `scale(${escala}) rotate(${(angle * 0.35).toFixed(1)}deg)`;
        haloRef.current.style.display = 'block';
        if (isSunset) {
          haloRef.current.style.opacity = `${blobSettings.dhonkioOpacity ?? 0.42}`;
        } else {
          haloRef.current.style.opacity = isAudioActive
            ? `${Math.min(0.84, 0.28 + sBass * 0.34 + (isMandalaOnly ? 0 : kickEnvRef.current * 0.16)).toFixed(3)}`
            : '0.20';
        }
      }

      if (haloGlowRef.current) {
        haloGlowRef.current.style.borderRadius = borderRadius;
        const glowScale = escala * (1.08 + (isAudioActive ? sEnergy * 0.14 : 0));
        haloGlowRef.current.style.transform = `scale(${glowScale.toFixed(4)})`;
        haloGlowRef.current.style.opacity = `${(
          isAudioActive
            ? Math.min(0.78, 0.26 + sEnergy * 0.36)
            : 0.16
        ).toFixed(3)}`;
      }

      if (auroraRef.current) {
        if (isSunset) {
          auroraRef.current.style.opacity = '0';
        } else {
          auroraRef.current.style.transform = 'none';
          auroraRef.current.style.opacity = `${(isAudioActive ? Math.min(0.36, 0.12 + sEnergy * 0.18) : 0.10).toFixed(3)}`;
        }
      }

      if (ambientBgRef.current) {
        const bgOpacity = isAudioActive
          ? Math.min(0.92, 0.45 + sEnergy * 0.32)
          : 0.34;
        ambientBgRef.current.style.opacity = bgOpacity.toFixed(3);
      }

      // ── 2D Canvas Dynamics (Scaled by unit factor u) ────────────────────
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = canvasDprFor(qualityRef.current, window.devicePixelRatio);
          const displaySize = 700 * u;
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, displaySize, displaySize);

          const cx = displaySize / 2;
          const cy = displaySize / 2;
          const baseCircleRadius = (bs.circleSize / 2) * u * escala;

          // Monitoreo de FPS por frame
          recordFrameRef.current(now);

          // Sacred Palette Global para Efectos Pro y Formas (sincronizada con la portada real por defecto)
          const palette = bs.sacredPalette ?? 'neon';
          const curAlbumPal = albumPaletteRef.current;
          let primaryColor = curAlbumPal.primary || '#e2e8f0';
          let secondaryColor = curAlbumPal.secondary || '#94a3b8';
          const activeStudioMood = useAestheticStore.getState().studioMood;
          if (activeStudioMood !== 'cover' && palette !== 'custom') {
            const m = getStudioMood(activeStudioMood);
            primaryColor = m.primary;
            secondaryColor = m.secondary;
          } else if (palette === 'gold') {
            primaryColor = '#E2C889';
            secondaryColor = '#FFF2CE';
          } else if (palette === 'crystal') {
            primaryColor = '#FFFFFF';
            secondaryColor = '#B0C4DE';
          } else if (palette === 'lucid') {
            primaryColor = isLucid ? (lucidPrimaryColor || lucidTheme.primary) : (dynamicColor || curAlbumPal.primary || '#38bdf8');
            secondaryColor = isLucid ? (lucidTheme.secondary || '#fb7185') : '#f4f6fb';
          } else if (palette === 'cyberpunk') {
            primaryColor = '#ff3d7f';
            secondaryColor = '#38bdf8';
          } else if (palette === 'aurora') {
            primaryColor = '#34c759';
            secondaryColor = '#38bdf8';
          } else if (palette === 'custom') {
            primaryColor = bs.haloColor1 || curAlbumPal.primary || '#38bdf8';
            secondaryColor = bs.haloColor2 || curAlbumPal.secondary || '#ffd166';
          }

          const hwMult = hardwareMultiplier.current;

          // ── Aura cromática (detrás del disco) ──────────────────────────────
          {
            const auraCanvas = auraCanvasRef.current;
            const auraRenderer = auraRendererRef.current;
            // Halo externo desactivado en Void: el disco y los Fondos Reactivos llevan todo el protagonismo
            const auraOn = false;
            if (auraCanvas) auraCanvas.style.display = 'none';
            if (auraOn && auraCanvas && auraRenderer) {
              const st = auraStateRef.current;
              if (auraCanvas.width !== st.res) {
                auraCanvas.width = st.res;
                auraCanvas.height = st.res;
              }
              const actx = auraCanvas.getContext('2d');
              if (actx) {
                // Señal compartida del kick: el mismo resorte que mueve el núcleo (1 ≈ golpe más fuerte)
                const kickNorm = kickSpringRef.current.displacement / KICK_MAX_PEAK;
                // Cada capa sigue al núcleo con su desfase: cuerpo ~40 ms, bloom ~90 ms
                st.body += (kickNorm - st.body) * rateForDt(0.33, dt);
                st.bloom += (kickNorm - st.bloom) * rateForDt(0.17, dt);

                const reduced = reducedMotionRef.current;
                const params = {
                  intensity: bs.auraIntensity ?? DEFAULT_AURA_PARAMS.intensity,
                  reach: bs.auraReach ?? DEFAULT_AURA_PARAMS.reach,
                  softness: bs.auraSoftness ?? DEFAULT_AURA_PARAMS.softness,
                  kickResponse: (bs.auraKickResponse ?? DEFAULT_AURA_PARAMS.kickResponse) * (reduced ? 0.4 : 1),
                  motion: (bs.auraMotion ?? DEFAULT_AURA_PARAMS.motion) * (reduced ? 0.25 : 1),
                };

                // El aura sigue siempre el color ambiental dinámico de la portada activa (o la paleta elegida)
                const rainbow = false;
                const key = `${primaryColor}|${secondaryColor}`;
                if (st.paletteKey !== key) {
                  st.paletteKey = key;
                  st.palette = buildAuraPalette(rainbow, primaryColor, secondaryColor);
                }

                const body = auraBodySignals.current;
                const bloom = auraBloomSignals.current;
                body.time = bloom.time = timeSec;
                body.kick = st.body;
                bloom.kick = st.bloom;
                body.kickEnv = bloom.kickEnv = kickEnvRef.current;
                body.bass = bloom.bass = sBass;
                body.mids = bloom.mids = sMids;
                body.treble = bloom.treble = sTreble;
                body.energy = bloom.energy = sEnergy;
                body.chroma = bloom.chroma = chroma;

                const discRadiusBuf = (baseCircleRadius / (displaySize / 2)) * (st.res / 2);
                auraRenderer.draw(actx, st.res, discRadiusBuf, st.palette, body, bloom, params);
              }
            }
          }

          // Efecto activo y sus parámetros (se resuelven una sola vez por frame y los usan el disparo y el dibujo)
          const activeEffect = isVoidEffectId(blobShape) ? blobShape : DEFAULT_VOID_EFFECT;
          const resolvedVoidFx = resolveVoidFx(bs.voidFx, activeEffect);
          // Los halos (shadowBlur) son lo más caro del canvas 2D: el nivel de calidad los escala o los apaga
          const glowK = qualityRef.current.glow;
          const voidFxParams =
            glowK === 1 ? resolvedVoidFx : { ...resolvedVoidFx, glow: resolvedVoidFx.glow * glowK };

          // Disparo de eventos en Kick
          if (isKickTriggered) {
            // Un solo dueño de la onda evita dibujar dos colas para el mismo golpe.
            const boomOwnsWave = voidFxParams.boom;
            if (bs.shockwaveEnabled && !boomOwnsWave) {
              shockwavesRef.current.push({
                radius: baseCircleRadius,
                maxRadius: baseCircleRadius * 2.5,
                alpha: 0.9,
                startTime: timeSec,
              });
              if (shockwavesRef.current.length > 3) {
                shockwavesRef.current.splice(0, shockwavesRef.current.length - 3);
              }
            }
            if (bs.crystalShardsEnabled) {
              spawnCrystalShards(
                crystalShardsRef.current,
                cx,
                cy,
                baseCircleRadius,
                u,
                primaryColor,
                6
              );
            }
          }

          // ── Capa 0: Crystalline Shards (Fragmentos balísticos) ──
          if (bs.crystalShardsEnabled) {
            crystalShardsRef.current = renderCrystalShards(
              ctx,
              crystalShardsRef.current,
              u,
              dt,
              (bs.crystalShardsIntensity ?? 1.0) * hwMult
            );
          }

          // ── Capa 3B: Pulse Grid (Detrás del void) ──
          if (bs.pulseGridEnabled) {
            renderPulseGrid(
              ctx,
              raw,
              cx,
              cy,
              baseCircleRadius,
              u,
              (bs.pulseGridIntensity ?? 1.0) * hwMult,
              secondaryColor
            );
          }

          // ── Capa 5: Aurora Ribbons (Detrás del void) ──
          if (bs.auroraRibbonsEnabled) {
            renderAuroraRibbons(
              ctx,
              cx,
              cy,
              baseCircleRadius,
              u,
              timeSec,
              sEnergy,
              (bs.auroraRibbonsIntensity ?? 1.0) * hwMult,
              primaryColor,
              secondaryColor
            );
          }

          let currentFrameTips: { x: number; y: number }[] = [];

          // ─────────────────────────────────────────────────────────────────
          // DHONKIO MODE: "Silueta & Atardecer" (Canvas Core Overlay)
          // ─────────────────────────────────────────────────────────────────
          if (isSunset) {
            ctx.save();
            // Clip to inner circular void
            ctx.beginPath();
            ctx.arc(cx, cy, baseCircleRadius, 0, Math.PI * 2);
            ctx.clip();

            // Fondo negro sólido (simulando cielo nocturno puro)
            ctx.fillStyle = '#000000';
            ctx.fillRect(cx - baseCircleRadius, cy - baseCircleRadius, baseCircleRadius * 2, baseCircleRadius * 2);

            // Partículas internas: puntos blancos flotando como estrellas
            voidStars.current.forEach((st) => {
              const starAlpha = 0.45 + Math.sin(timeSec * 2.8 + st.phase) * 0.45;
              ctx.beginPath();
              ctx.arc(cx + st.x * baseCircleRadius * 0.88, cy + st.y * baseCircleRadius * 0.88, st.size * u, 0, Math.PI * 2);
              ctx.fillStyle = `rgba(255, 255, 255, ${starAlpha})`;
              ctx.shadowColor = '#ffffff';
              ctx.shadowBlur = 4 * u;
              ctx.fill();
            });

            // Dynamic color tinting: Lucid Theme or AI Dynamic Color
            const dhonkioColor = isLucid
              ? (lucidPrimaryColor || lucidTheme.primary)
              : autoMode
              ? (dynamicColor || '#00f2fe')
              : '#ffffff';

            const baseBloom = blobSettings.dhonkioBloom ?? 1.33;
            // Bloom breathing modulation with audio energy / RMS
            const bloomInt = baseBloom * (0.90 + sEnergy * 0.25);
            const pMid = blobSettings.dhonkioPowerMid ?? 1.08;
            const pKick = blobSettings.dhonkioPowerKick ?? 1.045;
            const kickBoost = blobSettings.dhonkioKickBoost ?? 6.0;

            // 1. Texto "DHONKIO" teñido dinámicamente, cursiva inclinada hacia arriba, Bloom modulado
            ctx.save();
            ctx.translate(cx, cy - 14 * u);
            ctx.rotate(-0.10); // Inclinada hacia arriba (~ -5.8 grados)
            ctx.font = `italic 800 ${Math.round(24 * u)}px "Brush Script MT", "Caveat", "Pacifico", "Dancing Script", cursive, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = dhonkioColor;
            ctx.shadowColor = dhonkioColor;
            ctx.shadowBlur = 18 * bloomInt * u;
            ctx.fillText('DHONKIO', 0, 0);
            ctx.restore();

            // 2. Silueta del horizonte de la ciudad justo debajo del texto
            const cityY = cy + 6 * u;
            const cityWidth = baseCircleRadius * 1.82;
            const startX = cx - cityWidth / 2;
            const buildings = 20;
            const bWidth = cityWidth / buildings;

            for (let b = 0; b < buildings; b++) {
              const bX = startX + b * bWidth;
              const heightsPattern = [22, 36, 28, 44, 18, 32, 48, 26, 38, 46, 24, 34, 52, 30, 20, 36, 24, 18, 30, 22];
              const bHeight = (heightsPattern[b % heightsPattern.length] || 25) * u;
              const roofY = cityY + (46 * u - bHeight);

              // 3. Barras de audio verticales teñidas emergiendo de la ciudad (Power Mid más alto)
              const freqIdx = Math.floor((b / buildings) * raw.length * 0.65);
              const freqVal = (raw[freqIdx] || 0) / 255;
              const isMid = b >= 4 && b <= 15;
              const midFactor = isMid ? pMid : 1.01;
              const barHeight = Math.max(3 * u, freqVal * 42 * u * midFactor * (1 + (sBass > 0.28 ? (pKick - 1) * kickBoost : 0)));

              // Barra de ecualizador vertical teñida con Bloom respirante
              ctx.save();
              ctx.fillStyle = dhonkioColor;
              ctx.shadowColor = dhonkioColor;
              ctx.shadowBlur = 14 * bloomInt * u;
              ctx.fillRect(bX + bWidth * 0.22, roofY - barHeight, bWidth * 0.56, barHeight);
              ctx.restore();

              // Cuerpo del edificio en silueta blanca
              ctx.save();
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(bX + 1, roofY, bWidth - 2, baseCircleRadius * 2);

              // Antena en edificios clave
              if (b === 6 || b === 12 || b === 16) {
                ctx.beginPath();
                ctx.moveTo(bX + bWidth * 0.5, roofY);
                ctx.lineTo(bX + bWidth * 0.5, roofY - 14 * u);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.2 * u;
                ctx.stroke();
              }
              ctx.restore();
            }

            ctx.restore();
          }

          // En modo físico original (Vinilo / Zafiro / CD / Carrete) no dibujamos mandalas ni efectos genéricos en el canvas;
          // solo renderizamos en modo Sunset (DHONKIO).
          if (isSunset) {
            currentFrameTips = drawVoidEffect(
              activeEffect,
              {
                ctx,
                cx,
                cy,
                r: baseCircleRadius,
                u,
                t: timeSec,
                bass: Math.min(1, Math.max(0, effectiveBass)),
                mids: Math.min(1, Math.max(0, effectiveMids)),
                treble: Math.min(1, Math.max(0, effectiveHighs)),
                energy: Math.min(1, Math.max(0, effectiveEnergy)),
                kickStrength: kickEnvRef.current,
                boom: boomStrength,
                active: isAudioActive,
                chroma,
                raw,
                fx: voidFxParams,
                primary: primaryColor,
                secondary: secondaryColor,
                accent: '#FFFFFF',
                angleDeg: angle,
                stroke: Math.max(0.75, Math.min(1.5, bs.strokeHairline ?? bs.catEarsStrokeWidth ?? 1.0)),
              },
              voidFxState.current
            );
          }

          // ═════════════════════════════════════════════════════════════════
          // CAPAS PRO VISUAL EFFECTS (Z-ORDER)
          // ═════════════════════════════════════════════════════════════════

          // Síntesis de nodos perimetrales si la forma activa no genera ápices polares
          if (currentFrameTips.length === 0 && (bs.constellationEnabled || bs.mercuryTrailsEnabled)) {
            const synthCount = 6;
            for (let k = 0; k < synthCount; k++) {
              const th = (k / synthCount) * Math.PI * 2 + timeSec * 0.35;
              const r = baseCircleRadius + (16 + sBass * 24 + Math.sin(th * 3 + timeSec * 2.5) * 10) * u;
              currentFrameTips.push({
                x: cx + Math.cos(th) * r,
                y: cy + Math.sin(th) * r,
              });
            }
          }

          // Capa 3: Constellation Lines (Líneas entre micro-nodos de ápices)
          if (bs.constellationEnabled && currentFrameTips.length >= 3) {
            renderConstellationLines(
              ctx,
              currentFrameTips,
              u,
              sEnergy,
              (bs.constellationIntensity ?? 1.0) * hwMult,
              secondaryColor
            );
          }

          // Capa 6: Liquid Mercury Trails (Trazos de mercurio líquido)
          if (bs.mercuryTrailsEnabled && currentFrameTips.length > 0) {
            renderMercuryTrails(
              ctx,
              currentFrameTips,
              apexTrailsRef.current,
              u,
              primaryColor,
              (bs.mercuryTrailsIntensity ?? 1.0) * hwMult,
              timeSec
            );
          }

          // Capa 4: Kick Shockwave (Onda expansiva del bombo)
          if (bs.shockwaveEnabled) {
            shockwavesRef.current = renderKickShockwave(
              ctx,
              shockwavesRef.current,
              cx,
              cy,
              baseCircleRadius,
              u,
              timeSec,
              primaryColor,
              (bs.shockwaveIntensity ?? 1.0) * hwMult
            );
          }

          // Capa 7: Plasma Vortex (Vórtice dentro del void)
          if (bs.plasmaVortexEnabled && !isSunset) {
            renderPlasmaVortex(
              ctx,
              cx,
              cy,
              baseCircleRadius,
              u,
              timeSec,
              sBass,
              sEnergy,
              primaryColor,
              (bs.plasmaVortexIntensity ?? 1.0) * hwMult
            );
          }

          // Capa 8: Chromatic Aberration Ring (Aro RGB en el halo)
          if (bs.chromaticRingEnabled) {
            renderChromaticRing(
              ctx,
              cx,
              cy,
              baseCircleRadius,
              u,
              sTreble,
              (bs.chromaticRingIntensity ?? 1.0) * hwMult
            );
          }

          // Capa 9: Holographic Scanlines (Líneas holográficas dentro del void)
          if (bs.holographicScanlinesEnabled && !isSunset) {
            renderHolographicScanlines(
              ctx,
              cx,
              cy,
              baseCircleRadius,
              u,
              timeSec,
              (bs.holographicScanlinesIntensity ?? 1.0) * hwMult,
              primaryColor
            );
          }

          // Capa 10: Gravitational Lens (Einstein Photon Ring)
          if (bs.gravitationalLensEnabled) {
            renderGravitationalLensRings(
              ctx,
              cx,
              cy,
              baseCircleRadius,
              u,
              timeSec,
              sBass,
              (bs.gravitationalLensIntensity ?? 1.0) * hwMult
            );
          }

          ctx.restore();
        }
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [
    getSmoothedData,
    blobSettings.bassBoost,
    blobSettings.circleSize,
    blobSettings.scaleSensitivity,
    blobSettings.backgroundAtmosphere,
    blobSettings.dhonkioBloom,
    blobSettings.dhonkioPowerMid,
    blobSettings.dhonkioPowerKick,
    blobSettings.dhonkioKickBoost,
    blobSettings.dhonkioOpacity,
    isPlaying,
    isMicActive,
    blobShape,
    blobWaveMode,
    blobWaveIntensity,
    blobBassBoomThreshold,
    blobBassBoomIntensity,
    blobScale,
    musicSensitivity,
    isLucid,
    lucidTheme,
    lucidPrimaryColor,
    autoMode,
    dynamicColor,
    isSunset,
    blobSettings.catEarsCount,
    blobSettings.catEarsLayers,
    blobSettings.catEarsStrokeWidth,
    blobSettings.catEarsSharpness,
    blobSettings.sacredPalette,
    blobSettings.transparentHalo,
    blobSettings.kickThreshold,
    blobSettings.kickPower,
  ]);

  const activeVoidPrimary = isLucid
    ? lucidPrimaryColor || lucidTheme.primary
    : blobSettings.sacredPalette === 'custom' && blobSettings.haloColor1
      ? blobSettings.haloColor1
      : albumPalette.primary || '#38bdf8';
  const activeVoidSecondary = isLucid
    ? lucidTheme.secondary
    : blobSettings.sacredPalette === 'custom' && blobSettings.haloColor2
      ? blobSettings.haloColor2
      : albumPalette.secondary || '#a855f7';

  // Borde Fresnel direccional reactivo al color ambiental de la portada
  const haloBackground = isLucid
    ? `conic-gradient(from 35deg, transparent 0deg, ${lucidTheme.primary}cc 55deg, rgba(255,255,255,0.85) 90deg, ${lucidTheme.secondary}99 140deg, transparent 210deg, ${lucidTheme.primary}66 285deg, transparent 360deg)`
    : `conic-gradient(from 35deg, transparent 0deg, ${activeVoidPrimary}dd 55deg, rgba(255,255,255,0.88) 92deg, ${activeVoidSecondary}aa 148deg, transparent 220deg, ${activeVoidPrimary}66 295deg, transparent 360deg)`;

  const haloGlowBackground = isLucid
    ? `radial-gradient(circle at 50% 50%, ${lucidTheme.primary}55 0%, ${lucidTheme.secondary}32 42%, transparent 72%)`
    : `radial-gradient(circle at 50% 50%, ${activeVoidPrimary}58 0%, ${activeVoidSecondary}30 44%, transparent 74%)`;

  const circleDimension = Math.round((blobSettings.circleSize || 380) * scaleU * 1.14);

  const activeEffectId = isVoidEffectId(blobShape) ? blobShape : DEFAULT_VOID_EFFECT;
  const isVinylForm = activeEffectId === 'fractal' || liquifyVinylMode;
  const isCausticDropForm = activeEffectId === 'crystal';
  const isLiquidChromeForm = activeEffectId === 'particles';
  const isCdPrismForm = activeEffectId === 'spectrum';
  const isReelForm = activeEffectId === 'geometry';

  // Render active center logo (custom image, Spotify/local track cover, or SVG vector logo)
  const renderCenterLogo = () => {
    if (isSunset) return null; // In DHONKIO mode, the void renders city + text + equalizer

    const activeImage = activeLogo.src;
    const discSize = Math.round(
      circleDimension *
        (isVinylForm
          ? 0.68
          : isCausticDropForm || isLiquidChromeForm
            ? 0.84
            : isCdPrismForm
              ? 0.78
              : isReelForm
                ? 0.72
                : 0.96)
    );

    if (activeImage) {
      return (
        <div
          className="relative flex items-center justify-center group cursor-pointer z-10 select-none"
          style={{ width: `${circleDimension}px`, height: `${circleDimension}px` }}
        >
          {/* Capa física exterior según la forma seleccionada */}
          {isVinylForm && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full animate-[spin_28s_linear_infinite]"
              style={{
                animationPlayState: isPlaying ? 'running' : 'paused',
                background:
                  'repeating-radial-gradient(circle at center, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, rgba(8,10,16,0.96) 2px, rgba(8,10,16,0.96) 4px)',
                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14), inset 0 0 42px rgba(0,0,0,0.85)',
              }}
            >
              {/* Reflejo especular diagonal de vinilo real */}
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    'conic-gradient(from 32deg, transparent 0deg, rgba(255,255,255,0.16) 24deg, transparent 58deg, transparent 180deg, rgba(255,255,255,0.12) 208deg, transparent 242deg)',
                }}
              />
            </div>
          )}

          {isCausticDropForm && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[46%_54%_52%_48%/48%_46%_54%_52%] animate-[spin_20s_linear_infinite]"
              style={{
                animationPlayState: isPlaying ? 'running' : 'paused',
                background:
                  'radial-gradient(circle at 38% 36%, rgba(20,22,30,0.92) 0%, rgba(4,4,8,0.97) 58%, rgba(0,0,0,0.99) 100%)',
                boxShadow:
                  'inset 0 0 0 1.5px rgba(255,255,255,0.16), 0 18px 46px rgba(0,0,0,0.88)',
              }}
            >
              {/* Filo Fresnel de dispersión óptica localizado en 2 arcos curvos (80 % obsidiana oscura) */}
              <div
                className="absolute inset-0 rounded-[inherit]"
                style={{
                  padding: '2.5px',
                  background:
                    'conic-gradient(from 18deg, rgba(0,0,0,0) 0deg, rgba(0,0,0,0) 36deg, rgba(139,92,246,0.82) 56deg, rgba(34,211,238,0.92) 72deg, rgba(255,255,255,0.95) 82deg, rgba(251,146,60,0.90) 94deg, rgba(244,63,94,0.68) 108deg, rgba(0,0,0,0) 128deg, rgba(0,0,0,0) 224deg, rgba(56,189,248,0.78) 244deg, rgba(255,255,255,0.86) 256deg, rgba(251,146,60,0.72) 268deg, rgba(139,92,246,0.52) 280deg, rgba(0,0,0,0) 300deg, rgba(0,0,0,0) 360deg)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                }}
              />
              {/* Halo Fresnel interno sutil */}
              <div
                className="absolute inset-[7%] rounded-full"
                style={{
                  border: '1px solid rgba(255,255,255,0.12)',
                  background:
                    'radial-gradient(circle at 30% 24%, rgba(255,255,255,0.08) 0%, transparent 45%)',
                }}
              />
            </div>
          )}

          {isLiquidChromeForm && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full animate-[spin_16s_linear_infinite]"
              style={{
                animationPlayState: isPlaying ? 'running' : 'paused',
                background:
                  'radial-gradient(circle at 32% 28%, rgba(28,32,42,0.92) 0%, rgba(5,6,10,0.98) 62%, #000000 100%)',
                boxShadow:
                  'inset 0 0 0 1px rgba(255,255,255,0.22), 0 20px 50px rgba(0,0,0,0.90)',
              }}
            >
              {/* Filo metálico de cromo líquido (mercurio especular + obsidiana) */}
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  padding: '2px',
                  background:
                    'conic-gradient(from 40deg, rgba(255,255,255,0.94) 0deg, rgba(210,220,236,0.42) 32deg, rgba(255,255,255,0.04) 88deg, rgba(255,255,255,0.03) 168deg, rgba(235,240,250,0.78) 210deg, rgba(255,255,255,0.22) 248deg, rgba(255,255,255,0.04) 308deg, rgba(255,255,255,0.94) 360deg)',
                  WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  WebkitMaskComposite: 'xor',
                  mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                  maskComposite: 'exclude',
                }}
              />
              <div
                className="absolute inset-[7%] rounded-full"
                style={{
                  border: '1px solid rgba(255,255,255,0.16)',
                  background:
                    'linear-gradient(145deg, rgba(255,255,255,0.12) 0%, transparent 42%, rgba(255,255,255,0.06) 100%)',
                }}
              />
            </div>
          )}

          {isCdPrismForm && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full animate-[spin_22s_linear_infinite]"
              style={{
                animationPlayState: isPlaying ? 'running' : 'paused',
                background:
                  'conic-gradient(from 15deg, rgba(226,232,240,0.22) 0deg, rgba(125,211,252,0.34) 48deg, rgba(244,114,182,0.26) 96deg, rgba(253,224,71,0.22) 145deg, rgba(167,139,250,0.30) 205deg, rgba(226,232,240,0.24) 275deg, rgba(56,189,248,0.28) 325deg, rgba(226,232,240,0.22) 360deg)',
                boxShadow:
                  'inset 0 0 0 1.5px rgba(255,255,255,0.28), inset 0 0 28px rgba(0,0,0,0.45)',
              }}
            >
              <div
                className="absolute inset-[6%] rounded-full border border-white/20"
                style={{
                  background:
                    'radial-gradient(circle at center, rgba(6,8,15,0.72) 0%, rgba(6,8,15,0.25) 56%, transparent 72%)',
                }}
              />
            </div>
          )}

          {isReelForm && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full animate-[spin_18s_linear_infinite]"
              style={{
                animationPlayState: isPlaying ? 'running' : 'paused',
                background:
                  'radial-gradient(circle at center, rgba(15,18,28,0.92) 48%, rgba(226,232,240,0.16) 52%, rgba(30,36,48,0.92) 70%, rgba(255,255,255,0.22) 96%, rgba(12,15,24,0.95) 100%)',
                boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.20)',
              }}
            >
              {[0, 120, 240].map((deg) => (
                <div
                  key={deg}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full"
                  style={{ transform: `rotate(${deg}deg)` }}
                >
                  <div
                    className="mx-auto mt-[8%] rounded-full border border-white/15 bg-[#05070d]/85"
                    style={{ width: '16%', height: '16%' }}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Portada central óptica — gira en Vinilo, CD y Carrete; quieta en Lente de Zafiro */}
          <div
            style={{
              width: `${discSize}px`,
              height: `${discSize}px`,
              boxShadow: isLucid
                ? `0 12px 34px rgba(0,0,0,0.84), 0 0 18px ${lucidTheme.glow}`
                : `0 14px 40px rgba(0,0,0,0.86), inset 0 0 0 1px rgba(255,255,255,0.20)`,
              animationPlayState:
                (isVinylForm || isCdPrismForm || isReelForm) && isPlaying ? 'running' : 'paused',
            }}
            className={`relative rounded-full overflow-hidden transition-transform duration-300 group-hover:scale-[1.015] ${
              isVinylForm
                ? 'animate-[spin_28s_linear_infinite]'
                : isCdPrismForm
                  ? 'animate-[spin_22s_linear_infinite]'
                  : isReelForm
                    ? 'animate-[spin_18s_linear_infinite]'
                    : ''
            }`}
          >
            <LogoDisc
              src={activeImage}
              youtubeId={
                activeLogo.track?.youtubeId ||
                (activeLogo.track?.id?.startsWith('yt_')
                  ? activeLogo.track.id.replace(/^yt_/, '')
                  : undefined)
              }
              size={discSize}
              appearance={activeLogo.appearance}
            />

            {/* Reflejo óptico superior sutil (lente de zafiro) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                background:
                  'linear-gradient(155deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 26%, transparent 52%, rgba(0,0,0,0.26) 100%)',
                boxShadow:
                  'inset 0 1px 1.5px rgba(255,255,255,0.28), inset 0 -10px 24px rgba(0,0,0,0.40)',
              }}
            />

            {/* Eje metálico central para Vinilo, CD Prismático y Carrete */}
            {(isVinylForm || isCdPrismForm || isReelForm) && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full flex items-center justify-center backdrop-blur-md transition-colors duration-500"
                style={{
                  width: `${Math.max(22, Math.round(discSize * (isCdPrismForm ? 0.24 : 0.16)))}px`,
                  height: `${Math.max(22, Math.round(discSize * (isCdPrismForm ? 0.24 : 0.16)))}px`,
                  background: isCdPrismForm
                    ? 'radial-gradient(circle at 35% 30%, rgba(255,255,255,0.34), rgba(148,163,184,0.28) 65%, rgba(8,10,16,0.92) 100%)'
                    : `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.28), ${activeVoidPrimary}66 65%, rgba(8,10,16,0.95) 100%)`,
                  boxShadow:
                    '0 4px 14px rgba(0,0,0,0.75), inset 0 0 0 1px rgba(255,255,255,0.38)',
                }}
              >
                <span
                  className="rounded-full bg-[#05070d] block"
                  style={{
                    width: `${Math.max(8, Math.round(discSize * 0.06))}px`,
                    height: `${Math.max(8, Math.round(discSize * 0.06))}px`,
                    boxShadow:
                      'inset 0 1px 2px rgba(0,0,0,0.95), 0 0 0 1px rgba(255,255,255,0.30)',
                  }}
                />
              </div>
            )}
          </div>
        </div>
      );
    }

    const activePreset = LOGO_PRESETS.find((p) => p.id === blobSettings.logoStyle) || LOGO_PRESETS[0];
    const IconComponent = activePreset.icon;
    const iconBoxSize = Math.round(circleDimension * 0.86);
    const iconSize = Math.max(26, Math.round(iconBoxSize * 0.40));

    return (
      <div
        style={{
          width: `${iconBoxSize}px`,
          height: `${iconBoxSize}px`,
          borderColor: isLucid ? `${lucidTheme.primary}45` : 'rgba(255, 255, 255, 0.10)',
          background:
            'radial-gradient(circle at 35% 25%, rgba(255,255,255,0.09) 0%, rgba(12,15,24,0.85) 55%, rgba(5,7,12,0.96) 100%)',
          boxShadow: isLucid
            ? `0 12px 32px rgba(0,0,0,0.85), inset 0 0 18px ${lucidTheme.glow}`
            : '0 14px 36px rgba(0,0,0,0.88), inset 0 1px 0 rgba(255,255,255,0.18)',
        }}
        className="relative rounded-full border flex items-center justify-center transform hover:scale-[1.02] transition-transform z-10"
      >
        <div
          aria-hidden="true"
          className="absolute inset-[14%] rounded-full border border-white/[0.06] pointer-events-none"
        />
        <IconComponent
          style={{
            width: `${iconSize}px`,
            height: `${iconSize}px`,
            color: isLucid ? lucidTheme.primary : '#f8fafc',
            filter: isLucid
              ? `drop-shadow(0 0 10px ${lucidTheme.glow})`
              : `drop-shadow(0 0 12px ${activeVoidPrimary}66)`,
          }}
          className="transition-all"
        />
      </div>
    );
  };

  const containerPosX = isSunset ? 50 : blobSettings.posX;
  const containerPosY = isSunset ? 43.5 : blobSettings.posY;
  const hasAtmosphereActive = Boolean(
    blobSettings.backgroundAtmosphere && blobSettings.backgroundAtmosphere !== 'none'
  );

  // Selector discreto en esquina inferior derecha (se oculta al ocultar el panel/UI o abrir paneles laterales)
  const [isShapeMenuOpen, setIsShapeMenuOpen] = useState(false);
  const shapePickerRef = useRef<HTMLDivElement>(null);
  const isUiHidden = Boolean(blobSettings.isUiHidden);
  const hideShapePicker =
    isUiHidden ||
    isZenMode ||
    isSidebarOpen ||
    isVisualizerSettingsOpen ||
    isMiniPlayerOpen ||
    isSunset;
  const activeCuratedIdx = Math.max(
    0,
    CURATED_VOID_FORMS.findIndex((fx) => fx.id === activeEffectId)
  );
  const activeEffectMeta = CURATED_VOID_FORMS[activeCuratedIdx] || CURATED_VOID_FORMS[0];

  const cycleVoidShape = useCallback(
    (delta: number) => {
      const nextIdx =
        (activeCuratedIdx + delta + CURATED_VOID_FORMS.length) % CURATED_VOID_FORMS.length;
      setBlobShape(CURATED_VOID_FORMS[nextIdx].id);
    },
    [activeCuratedIdx, setBlobShape]
  );

  useEffect(() => {
    if (!isShapeMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        shapePickerRef.current &&
        e.target instanceof Node &&
        !shapePickerRef.current.contains(e.target)
      ) {
        setIsShapeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsShapeMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isShapeMenuOpen]);

  return (
    <div
      className="absolute inset-0 w-full h-full overflow-hidden select-none"
      style={{
        // Cuando hay una atmósfera de fondo activa, mantener el escenario transparente para no tapar AtmosphereBackground (z-[2])
        background: hasAtmosphereActive
          ? 'transparent'
          : 'radial-gradient(circle at 50% 48%, rgba(5, 7, 13, 0.78) 0%, rgba(2, 4, 8, 0.94) 100%)',
      }}
    >
      {/* Malla cromática viva estilo Apple Music (3 lóbulos de luz derivados de la portada) */}
      {!hasAtmosphereActive && !isSunset && (
        <div
          ref={ambientBgRef}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none overflow-hidden transition-[background] duration-700 ease-out"
          style={{ opacity: 0.55 }}
        >
          <div
            className="absolute -inset-[18%] transition-[background] duration-1000 ease-out animate-[spin_56s_linear_infinite]"
            style={{
              background: `radial-gradient(circle at 32% 38%, ${activeVoidPrimary}48 0%, transparent 52%), radial-gradient(circle at 68% 62%, ${activeVoidSecondary}42 0%, transparent 54%), radial-gradient(circle at 50% 48%, ${activeVoidPrimary}24 0%, transparent 64%)`,
              filter: 'blur(68px) saturate(135%)',
            }}
          />
        </div>
      )}
      {/* Contenedor Principal Circular (Z-Index: 10) */}
      <div
        ref={containerRef}
        className="absolute flex justify-center items-center pointer-events-auto transform-gpu"
        style={{
          left: `${containerPosX}%`,
          top: `${containerPosY}%`,
          transform: 'translate(-50%, -50%)',
          zIndex: 10,
        }}
      >
        {/* Aura cromática: buffer de baja resolución ampliado por el navegador (bilineal = difusión suave) */}
        <canvas
          ref={auraCanvasRef}
          aria-hidden="true"
          className="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 left-1/2 top-1/2 z-0"
          style={{ width: `${Math.round(700 * scaleU)}px`, height: `${Math.round(700 * scaleU)}px` }}
        />

        {/* Dynamic Canvas for Void Geometries — ubicado detrás del disco de zafiro (z-[5]) para mantener la portada 100% limpia */}
        <canvas
          id="rainbow-void-canvas"
          data-visualizer="true"
          ref={canvasRef}
          className="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2 left-1/2 top-1/2 z-[5]"
          style={{ width: `${Math.round(700 * scaleU)}px`, height: `${Math.round(700 * scaleU)}px` }}
        />

        {/* El Círculo Interior (The Void — Portada protagonista sin halo externo) */}
        <div
          ref={circleRef}
          data-void-disc="true"
          className="relative z-10 rounded-full flex items-center justify-center transform-gpu will-change-transform overflow-hidden"
          style={{
            width: `${circleDimension}px`,
            height: `${circleDimension}px`,
            backgroundColor: isSunset ? '#000000' : isLucid ? (lucidTheme.glassColor || '#060811') : '#06080f',
            backgroundImage: !isSunset
              ? 'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.06) 0%, rgba(7,9,16,0.92) 64%, rgba(3,4,8,0.99) 100%)'
              : undefined,
            border: isLucid
              ? `1px solid ${lucidTheme.borderColor}`
              : '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: isSunset
              ? '0 24px 64px rgba(0, 0, 0, 0.92)'
              : `0 28px 80px rgba(0, 0, 0, 0.88), 0 0 0 1px rgba(0,0,0,0.75), inset 0 1px 1px rgba(255, 255, 255, 0.24), inset 0 -12px 28px rgba(0, 0, 0, 0.65)`,
          }}
        >
          {/* Reflejo cromático sutil dentro de la lente */}
          {!isSunset && (
            <div
              ref={auroraRef}
              className="absolute inset-0 rounded-full pointer-events-none mix-blend-screen transform-gpu will-change-transform z-20"
              style={{
                background: isLucid
                  ? `radial-gradient(ellipse 70% 35% at 50% 8%, ${lucidTheme.primary}38 0%, transparent 72%)`
                  : `radial-gradient(ellipse 68% 32% at 50% 6%, rgba(255, 255, 255, 0.22) 0%, ${activeVoidPrimary}18 46%, transparent 74%)`,
                opacity: 0.16,
              }}
            />
          )}

          {/* Logo Central Vectorial o Portada Óptica */}
          {renderCenterLogo()}
        </div>
      </div>

      {/* Selector discreto Liquid Glass en esquina inferior izquierda en desktop (sin solapar Siguiente canción) */}
      {!hideShapePicker && (
        <div
          ref={shapePickerRef}
          className="fixed bottom-[114px] sm:bottom-6 right-3 sm:right-auto sm:left-5 z-30 flex flex-col items-end sm:items-start pointer-events-auto"
        >
          <AnimatePresence>
            {isShapeMenuOpen && (
              <motion.div
                key="void-shape-popover"
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.96 }}
                transition={{ duration: 0.16, ease: IOS_EASE.out }}
                role="listbox"
                aria-label="Formas físicas del visualizador Void"
                className="mb-2.5 w-[min(90vw,312px)] ios-glass-sheet rounded-[24px] p-3 border border-white/[0.12] shadow-2xl"
              >
                <div className="flex items-center justify-between px-1 pb-2 mb-2 border-b border-white/[0.08]">
                  <span className="font-aesthetic text-xs font-semibold text-white">
                    Formato del Disco
                  </span>
                  <span className="font-mono text-[10px] text-white/48">
                    Tecla W
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {CURATED_VOID_FORMS.map((fx) => {
                    const selected = fx.id === activeEffectId;
                    return (
                      <button
                        key={fx.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setBlobShape(fx.id);
                          setIsShapeMenuOpen(false);
                        }}
                        title={fx.desc}
                        className={`rounded-2xl px-3 py-2 text-left border transition-all cursor-pointer ios-press ${
                          selected
                            ? 'ios-pill-active border-transparent'
                            : 'ios-glass-tile text-white/82 hover:text-white border-white/[0.08]'
                        }`}
                      >
                        <div className="font-aesthetic text-[12px] font-semibold leading-tight truncate">
                          {fx.name}
                        </div>
                        <div
                          className={`text-[10px] font-editorial-serif italic mt-0.5 truncate ${
                            selected ? 'text-[#05080f]/68' : 'text-white/48'
                          }`}
                        >
                          {fx.tag}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div
            className={`inline-flex items-center gap-0.5 p-1 rounded-full ios-glass-chrome border border-white/[0.14] transition-opacity duration-200 ${
              isShapeMenuOpen ? 'opacity-100' : 'opacity-45 hover:opacity-100'
            }`}
          >
            <button
              type="button"
              onClick={() => cycleVoidShape(-1)}
              aria-label="Forma anterior del Void"
              title="Forma anterior"
              className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.10] transition-colors cursor-pointer ios-press"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsShapeMenuOpen((v) => !v)}
              aria-expanded={isShapeMenuOpen}
              title="Elegir forma del visualizador Void (W para cambiar rápido)"
              className="h-7 px-2.5 rounded-full flex items-center gap-1.5 text-[11px] font-semibold text-white/90 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer ios-press"
            >
              <Shapes className="w-3.5 h-3.5 text-white/75 shrink-0" />
              <span className="max-w-[140px] truncate">{activeEffectMeta?.name || 'Void'}</span>
            </button>

            <button
              type="button"
              onClick={() => cycleVoidShape(1)}
              aria-label="Siguiente forma del Void"
              title="Siguiente forma (W)"
              className="w-7 h-7 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.10] transition-colors cursor-pointer ios-press"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RainbowBlobVisualizer;
