export interface HybridAudioEnergy {
  bass: number;
  mids: number;
  treble: number;
  energy: number;
  source: 'fft' | 'hybrid' | 'idle';
}

export interface FrequencyDataLike {
  bass: number;
  mids: number;
  highs: number;
  energy?: number;
}

export type FftInput = FrequencyDataLike | Uint8Array | null | undefined;

export interface HybridEnergySampleOptions {
  isPlaying: boolean;
  bpm?: number | null;
  nowMs?: number;
  dtSec?: number;
  /** Lectura FFT real (de `AudioEngine.getFrequencyData()` o un `Uint8Array`). */
  fftInput?: FftInput;
}

const DEFAULT_BPM = 118;
const MIN_BPM = 72;
const MAX_BPM = 164;

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Evalúa la envolvente musical sintética para fuentes sin analizador FFT en Web Audio
 * (YouTube IFrame, Spotify Web Playback SDK).
 */
export function computeHybridPulse(nowMs: number, bpm?: number | null): Omit<HybridAudioEnergy, 'source'> {
  const safeBpm =
    typeof bpm === 'number' && Number.isFinite(bpm)
      ? Math.max(MIN_BPM, Math.min(MAX_BPM, bpm))
      : DEFAULT_BPM;
  const tSec = nowMs * 0.001;
  const beatsPerSec = safeBpm / 60;
  const beatAngle = tSec * beatsPerSec * Math.PI * 2;
  const barAngle = beatAngle * 0.25;

  // Pulso grave orgánico (transitorio de bombo + respiración de compás)
  const kickWave = Math.pow(0.5 + 0.5 * Math.sin(beatAngle), 2.8);
  const barBreath = 0.5 + 0.5 * Math.sin(barAngle + 0.4);
  const bass = clamp01(0.24 + kickWave * 0.44 + barBreath * 0.14);

  // Medios armónicos desplazados en fase respecto al grave
  const midWave = 0.5 + 0.5 * Math.sin(beatAngle * 0.5 + 1.15);
  const midHarmonic = 0.5 + 0.5 * Math.sin(beatAngle * 0.75 + 2.4);
  const mids = clamp01(0.18 + midWave * 0.34 + midHarmonic * 0.16);

  // Agudos sutiles de brillo especular
  const airWave = 0.5 + 0.5 * Math.sin(beatAngle * 1.5 + 0.8);
  const airDrift = 0.5 + 0.5 * Math.cos(tSec * 1.35);
  const treble = clamp01(0.12 + airWave * 0.24 + airDrift * 0.12);

  const energy = clamp01(bass * 0.5 + mids * 0.34 + treble * 0.16);
  return { bass, mids, treble, energy };
}

/**
 * Extrae energía real desde `FrequencyData` (`AudioEngine.getFrequencyData()`) o un `Uint8Array`.
 * Devuelve `null` si está en silencio o no disponible (por ejemplo YouTube IFrame / Spotify SDK).
 */
export function extractFftEnergy(input: FftInput): Omit<HybridAudioEnergy, 'source'> | null {
  if (!input) return null;

  if (input instanceof Uint8Array) {
    if (input.length < 32) return null;
    let bSum = 0;
    for (let i = 0; i < 8; i++) bSum += input[i];
    let mSum = 0;
    for (let i = 8; i < 28; i++) mSum += input[i];
    const trebleEnd = Math.min(input.length, 64);
    let tSum = 0;
    for (let i = 28; i < trebleEnd; i++) tSum += input[i];

    if (bSum + mSum + tSum < 24) return null;

    const bass = clamp01(bSum / (8 * 255));
    const mids = clamp01(mSum / (20 * 255));
    const trebleCount = Math.max(1, trebleEnd - 28);
    const treble = clamp01(tSum / (trebleCount * 255));
    const energy = clamp01(bass * 0.5 + mids * 0.34 + treble * 0.16);
    return { bass, mids, treble, energy };
  }

  const bass = clamp01(input.bass);
  const mids = clamp01(input.mids);
  const treble = clamp01(input.highs);
  const sum = bass + mids + treble;
  if (sum < 0.015) return null;

  const energy =
    typeof input.energy === 'number' && Number.isFinite(input.energy)
      ? clamp01(input.energy)
      : clamp01(bass * 0.5 + mids * 0.34 + treble * 0.16);
  return { bass, mids, treble, energy };
}

/**
 * Crea un muestreador suavizado de energía híbrida (FFT real → pulso BPM → reposo suave).
 * Pensado para correr dentro de un único bucle `requestAnimationFrame` sin asignaciones por frame.
 */
export function createHybridAudioEnergySampler() {
  let smoothBass = 0;
  let smoothMids = 0;
  let smoothTreble = 0;
  const out: HybridAudioEnergy = {
    bass: 0,
    mids: 0,
    treble: 0,
    energy: 0,
    source: 'idle',
  };

  return {
    sample(opts: HybridEnergySampleOptions): HybridAudioEnergy {
      const nowMs = opts.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const dt = Math.min(0.1, Math.max(0.001, opts.dtSec ?? 1 / 60));

      let targetBass = 0;
      let targetMids = 0;
      let targetTreble = 0;
      let source: HybridAudioEnergy['source'] = 'idle';

      const fft = opts.isPlaying ? extractFftEnergy(opts.fftInput) : null;
      if (fft) {
        targetBass = fft.bass;
        targetMids = fft.mids;
        targetTreble = fft.treble;
        source = 'fft';
      } else if (opts.isPlaying) {
        const pulse = computeHybridPulse(nowMs, opts.bpm);
        targetBass = pulse.bass;
        targetMids = pulse.mids;
        targetTreble = pulse.treble;
        source = 'hybrid';
      }

      // Ataque rápido en picos y caída líquida al pausar
      const attackRate = source === 'idle' ? 4.2 : 11.5;
      const releaseRate = source === 'idle' ? 4.2 : 5.8;

      const lerpSmooth = (curr: number, target: number) => {
        const rate = target > curr ? attackRate : releaseRate;
        const alpha = 1 - Math.exp(-dt * rate);
        const next = curr + (target - curr) * alpha;
        return next < 0.002 && target === 0 ? 0 : next;
      };

      smoothBass = lerpSmooth(smoothBass, targetBass);
      smoothMids = lerpSmooth(smoothMids, targetMids);
      smoothTreble = lerpSmooth(smoothTreble, targetTreble);

      out.bass = smoothBass;
      out.mids = smoothMids;
      out.treble = smoothTreble;
      out.energy = clamp01(smoothBass * 0.5 + smoothMids * 0.34 + smoothTreble * 0.16);
      out.source = source;
      return out;
    },

    reset() {
      smoothBass = 0;
      smoothMids = 0;
      smoothTreble = 0;
      out.bass = 0;
      out.mids = 0;
      out.treble = 0;
      out.energy = 0;
      out.source = 'idle';
    },
  };
}
