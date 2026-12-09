/**
 * dspTuning — Curvas perceptuales y núcleo matemático DUET (inspirado en Square
 * ReverbTuning.kt y CentreExtractor.kt).
 */

export const DUET_LEVEL_WIDTH = 0.28;
export const DUET_PHASE_WIDTH = 0.55;
export const DUET_KEEP_BELOW_HZ = 120;
export const DUET_KEEP_ABOVE_HZ = 12000;

/**
 * Curva cuadrática perceptual para envío de Reverb (Square ReverbTuning.sendLevel).
 * Un control lineal apenas se nota en el primer tramo; esta curva da control fino
 * desde valores bajos (5–30 %) hasta espacios monumentales.
 */
export function computePerceptualReverbSend(amount: number): number {
  const level = Math.max(0, Math.min(1, Number.isFinite(amount) ? amount : 0));
  return level * level * 0.85 + level * 0.15;
}

/**
 * Calcula la ganancia DUET por celda tiempo-frecuencia [0..1] dado un bin estéreo complejo
 * (L = lr + i*li, R = rr + i*ri) y el nivel de supresión vocal `amount` [0..1].
 *
 * - Si una frecuencia está centrada (nivel y fase iguales en L y R), `centred ≈ 1` → se atenúa.
 * - Si está paneada a un lado o con desfase espacial (guitarras, platillos, reverb), `centred ≈ 0` → intacta.
 */
export function computeDuetCentreGain(
  lr: number,
  li: number,
  rr: number,
  ri: number,
  amount: number
): number {
  const safeAmount = Math.max(0, Math.min(1, amount));
  if (safeAmount <= 0) return 1;

  const leftMag = Math.hypot(lr, li);
  const rightMag = Math.hypot(rr, ri);
  if (leftMag < 1e-7 && rightMag < 1e-7) return 1;

  const levelDiff = Math.abs(leftMag - rightMag) / (leftMag + rightMag);
  const crossReal = lr * rr + li * ri;
  const crossImag = li * rr - lr * ri;
  const phaseDiff = Math.abs(Math.atan2(crossImag, crossReal));

  const centred = Math.exp(
    -(levelDiff * levelDiff) / (DUET_LEVEL_WIDTH * DUET_LEVEL_WIDTH) -
      (phaseDiff * phaseDiff) / (DUET_PHASE_WIDTH * DUET_PHASE_WIDTH)
  );
  return Math.max(0, 1 - safeAmount * centred);
}
