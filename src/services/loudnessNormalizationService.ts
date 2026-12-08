/**
 * loudnessNormalizationService.ts — Normalización perceptual de volumen estilo EBU R128 / LUFS.
 *
 * Inspirado en la normalización `ebur128` de Lelonio/Square:
 *  - Estima el volumen integrado (LUFS) y pico verdadero (dBTP) de buffers decodificados.
 *  - Calcula ganancia lineal con techo anti-clipping (-1.0 dBTP) para 4 niveles:
 *    `off`, `quiet` (-16 LUFS), `normal` (-14 LUFS), `loud` (-11 LUFS).
 *  - Cachea las mediciones en `localStorage` para aplicación instantánea al repetir canciones.
 */

export type LoudnessNormMode = 'off' | 'quiet' | 'normal' | 'loud';

export interface LoudnessMeasurement {
  integratedLufs: number;
  truePeakDb: number;
}

export interface LoudnessGainResult {
  gainLinear: number;
  gainDb: number;
  targetLufs: number | null;
}

export const LOUDNESS_TARGETS_LUFS: Record<Exclude<LoudnessNormMode, 'off'>, number> = {
  quiet: -16,
  normal: -14,
  loud: -11,
};

const MODE_STORAGE_KEY = 'aura3d_loudness_norm_mode_v1';
const CACHE_STORAGE_KEY = 'aura3d_loudness_lufs_cache_v1';
const CACHE_MAX_ENTRIES = 250;
const MIN_GAIN_DB = -12;
const MAX_GAIN_DB = 9;
const PEAK_CEILING_DB = -1.0;

export function getStoredLoudnessMode(): LoudnessNormMode {
  if (typeof localStorage === 'undefined') return 'normal';
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === 'off' || raw === 'quiet' || raw === 'normal' || raw === 'loud') return raw;
  } catch {
    // ignore
  }
  return 'normal';
}

export function setStoredLoudnessMode(mode: LoudnessNormMode): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

/**
 * Estima la sonoridad integrada (LUFS aproximado ITU-R BS.1770 con puerta de silencio a -70 dBFS)
 * y el pico máximo (dBFS) en menos de ~5 ms muestreando bloques de 400 ms.
 */
export function measureBufferLoudnessLufs(buffer: AudioBuffer): LoudnessMeasurement {
  const numChannels = Math.max(1, buffer.numberOfChannels);
  const length = buffer.length;
  const sampleRate = buffer.sampleRate || 44100;
  if (length === 0) return { integratedLufs: -14, truePeakDb: -1 };

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  // Bloques de 400 ms con paso de muestreo ligero para máxima velocidad
  const blockSamples = Math.max(1024, Math.round(sampleRate * 0.4));
  const stride = Math.max(1, Math.floor(sampleRate / 11025)); // ~11 kHz efectivo
  let peakLinear = 0;
  const blockMeans: number[] = [];

  for (let start = 0; start < length; start += blockSamples) {
    const end = Math.min(length, start + blockSamples);
    let blockEnergy = 0;
    let count = 0;

    for (let i = start; i < end; i += stride) {
      let frameSumSq = 0;
      for (let c = 0; c < numChannels; c++) {
        const s = channels[c][i];
        const abs = s < 0 ? -s : s;
        if (abs > peakLinear) peakLinear = abs;
        frameSumSq += s * s;
      }
      blockEnergy += frameSumSq / numChannels;
      count += 1;
    }

    if (count > 0) {
      const meanSq = blockEnergy / count;
      // Puerta absoluta a -70 LUFS (~1e-7)
      if (meanSq > 1e-7) {
        blockMeans.push(meanSq);
      }
    }
  }

  const truePeakDb = peakLinear > 1e-6 ? 20 * Math.log10(peakLinear) : -96;
  if (blockMeans.length === 0) {
    return { integratedLufs: -70, truePeakDb };
  }

  // Primera pasada: media sobre bloques > -70 LUFS
  const avgEnergy = blockMeans.reduce((a, b) => a + b, 0) / blockMeans.length;
  // Puerta relativa: -10 dB por debajo de la media ungated (factor 0.1 en energía)
  const relThreshold = avgEnergy * 0.1;
  const gated = blockMeans.filter((e) => e >= relThreshold);
  const finalEnergy =
    gated.length > 0 ? gated.reduce((a, b) => a + b, 0) / gated.length : avgEnergy;

  // Offset estándar BS.1770 (-0.691 dB)
  const integratedLufs = Math.max(-70, Math.min(0, -0.691 + 10 * Math.log10(Math.max(1e-10, finalEnergy))));
  return {
    integratedLufs: Math.round(integratedLufs * 10) / 10,
    truePeakDb: Math.round(truePeakDb * 10) / 10,
  };
}

export function computeNormalizationGain(
  measurement: LoudnessMeasurement,
  mode: LoudnessNormMode
): LoudnessGainResult {
  if (mode === 'off') {
    return { gainLinear: 1, gainDb: 0, targetLufs: null };
  }
  const targetLufs = LOUDNESS_TARGETS_LUFS[mode];
  let gainDb = targetLufs - measurement.integratedLufs;
  gainDb = Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, gainDb));

  // Limitar ganancia para que los picos no superen -1.0 dBTP (evitar saturación digital)
  const maxSafeGainDb = PEAK_CEILING_DB - measurement.truePeakDb;
  if (gainDb > maxSafeGainDb) {
    gainDb = Math.max(MIN_GAIN_DB, maxSafeGainDb);
  }

  const roundedDb = Math.round(gainDb * 10) / 10;
  const gainLinear = Math.pow(10, roundedDb / 20);
  return { gainLinear, gainDb: roundedDb, targetLufs };
}

type LoudnessCacheMap = Record<string, LoudnessMeasurement>;

function readCache(): LoudnessCacheMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LoudnessCacheMap) : {};
  } catch {
    return {};
  }
}

function writeCache(map: LoudnessCacheMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries = Object.entries(map).slice(-CACHE_MAX_ENTRIES);
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function getCachedLoudness(trackKey: string): LoudnessMeasurement | null {
  if (!trackKey) return null;
  const map = readCache();
  return map[trackKey] ?? null;
}

export function cacheLoudness(trackKey: string, measurement: LoudnessMeasurement): void {
  if (!trackKey) return;
  const map = readCache();
  map[trackKey] = measurement;
  writeCache(map);
}
