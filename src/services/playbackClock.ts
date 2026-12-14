/**
 * PositionClock — Reloj de posición centralizado con ancla de tiempo y extrapolación acotada.
 *
 * - `sync(posMs, playing, rate = 1)` guarda `{ pos, at: performance.now(), playing, rate }`.
 * - `now()` devuelve `playing ? pos + Math.min((performance.now() - at) * rate, 350) : pos`.
 *
 * La extrapolación acotada a 350 ms garantiza animación fluida a 60 fps entre muestras
 * (audio local, YouTube IFrame, Spotify Web Playback SDK cada 250 ms) sin deslizarse ni
 * adelantarse cuando hay buffering o cambio de pista.
 */

export const MAX_EXTRAPOLATION_MS = 350;

export interface PositionAnchor {
  pos: number; // milisegundos
  at: number; // performance.now() en ms
  playing: boolean;
  rate: number;
}

export class PositionClock {
  private anchor: PositionAnchor = {
    pos: 0,
    at: 0,
    playing: false,
    rate: 1,
  };

  /** Sincroniza el reloj con una posición confirmada en milisegundos. */
  sync(posMs: number, playing: boolean, rate = 1, nowMs: number = performance.now()): void {
    const safePos = Number.isFinite(posMs) ? Math.max(0, posMs) : 0;
    const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    this.anchor = {
      pos: safePos,
      at: nowMs,
      playing: Boolean(playing),
      rate: safeRate,
    };
  }

  /** Sincroniza el reloj usando segundos. */
  syncSeconds(posSec: number, playing: boolean, rate = 1, nowMs: number = performance.now()): void {
    this.sync((Number.isFinite(posSec) ? Math.max(0, posSec) : 0) * 1000, playing, rate, nowMs);
  }

  /** Reinicia el reloj inmediatamente al cambiar de pista o hacer reset duro. */
  reset(posMs = 0, playing = false, nowMs: number = performance.now()): void {
    this.sync(posMs, playing, 1, nowMs);
  }

  /** Posición actual en milisegundos con extrapolación estrictamente acotada a 350 ms. */
  now(nowMs: number = performance.now()): number {
    const { pos, at, playing, rate } = this.anchor;
    if (!playing) return Math.max(0, pos);
    const elapsed = Math.max(0, nowMs - at);
    return Math.max(0, pos + Math.min(elapsed * rate, MAX_EXTRAPOLATION_MS));
  }

  /** Posición actual en segundos. */
  nowSeconds(nowMs: number = performance.now()): number {
    return this.now(nowMs) / 1000;
  }

  /** Instantánea de solo lectura del ancla actual (útil para diagnóstico y tests). */
  getAnchor(): Readonly<PositionAnchor> {
    return this.anchor;
  }
}

export const positionClock = new PositionClock();

/** Tiempo de reproducción actual en segundos leído del PositionClock único. */
export function getPlaybackTime(nowMs: number = performance.now()): number {
  return positionClock.nowSeconds(nowMs);
}

/**
 * Alimenta el PositionClock con una muestra en segundos (compatible con los llamadores existentes).
 */
export function feedPlaybackClock(
  sampleSec: number,
  playing: boolean,
  _direct = false,
  rate = 1
): void {
  positionClock.syncSeconds(sampleSec, playing, rate);
}
