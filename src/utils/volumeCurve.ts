/**
 * volumeCurve — Curva perceptual de volumen (inspirada en Liner `engine/volume.ts`).
 *
 * El oído humano percibe el volumen de forma logarítmica: un slider lineal hace que
 * del 50 % al 100 % apenas se note cambio y del 0 % al 20 % salte bruscamente.
 * Usar exponente cuadrático (gain = level²) da control fino en niveles bajos y
 * una progresión natural en todo el recorrido.
 */

const VOLUME_CURVE = 2;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Convierte una ganancia lineal [0..1] a posición perceptual del slider [0..1]. */
export function fromPerceptualGain(gain: number): number {
  return Math.pow(clamp01(gain), 1 / VOLUME_CURVE);
}

/** Convierte una posición perceptual del slider [0..1] a ganancia lineal [0..1]. */
export function toPerceptualGain(level: number): number {
  return Math.pow(clamp01(level), VOLUME_CURVE);
}

/** Avanza o retrocede el volumen en pasos perceptuales uniformes (rueda del ratón / atajos). */
export function stepPerceptualGain(currentGain: number, deltaLevel: number): number {
  const nextLevel = clamp01(fromPerceptualGain(currentGain) + deltaLevel);
  return Number(toPerceptualGain(nextLevel).toFixed(4));
}
