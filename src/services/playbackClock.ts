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
/** Extrapolación suave para fuentes con sondeo espaciado (Spotify SDK 250ms / Spotify Connect 1000ms). */
export const SPOTIFY_SDK_EXTRAPOLATION_MS = 1200;
export const SPOTIFY_CONNECT_EXTRAPOLATION_MS = 1800;

export interface PositionAnchor {
  pos: number; // milisegundos
  at: number; // performance.now() en ms
  playing: boolean;
  rate: number;
  maxExtrapolationMs: number;
}

export class PositionClock {
  private anchor: PositionAnchor = {
    pos: 0,
    at: 0,
    playing: false,
    rate: 1,
    maxExtrapolationMs: MAX_EXTRAPOLATION_MS,
  };

  /** Sincroniza el reloj con una posición confirmada en milisegundos (anclaje duro: seeks/cambios de pista). */
  sync(
    posMs: number,
    playing: boolean,
    rate = 1,
    nowMs: number = performance.now(),
    maxExtrapolationMs: number = MAX_EXTRAPOLATION_MS
  ): void {
    const safePos = Number.isFinite(posMs) ? Math.max(0, posMs) : 0;
    const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    const safeMax = Number.isFinite(maxExtrapolationMs) && maxExtrapolationMs > 0
      ? maxExtrapolationMs
      : MAX_EXTRAPOLATION_MS;
    this.anchor = {
      pos: safePos,
      at: nowMs,
      playing: Boolean(playing),
      rate: safeRate,
      maxExtrapolationMs: safeMax,
    };
    resetIframeSmoothAnchor();
  }

  /**
   * Sincroniza con suavizado de jitter (ideal para sondeos periódicos de Spotify Connect/SDK):
   * - Evita retrocesos bruscos por fluctuación de RTT (±120 ms) que hacían parpadear las palabras.
   * - Converge progresivamente si la deriva es moderada (< 480 ms).
   * - Hace snap inmediato ante seeks reales o cambios de pista (>= 480 ms o cambio de play/pausa).
   */
  syncSmooth(
    posMs: number,
    playing: boolean,
    options?: { rate?: number; nowMs?: number; maxExtrapolationMs?: number }
  ): void {
    const nowMs = options?.nowMs ?? performance.now();
    const rate = options?.rate ?? 1;
    const maxEx = options?.maxExtrapolationMs ?? this.anchor.maxExtrapolationMs ?? MAX_EXTRAPOLATION_MS;
    const safePos = Number.isFinite(posMs) ? Math.max(0, posMs) : 0;

    if (!playing || !this.anchor.playing) {
      this.sync(safePos, playing, rate, nowMs, maxEx);
      return;
    }

    const predicted = this.now(nowMs);
    const drift = safePos - predicted;

    // Salto real (seek, skip o desfase notable >= 250 ms): anclar directo sin arrastre lento
    if (Math.abs(drift) >= 250) {
      this.sync(safePos, true, rate, nowMs, maxEx);
      return;
    }

    // Jitter pequeño de red/SDK (< 95 ms): mantener reloj monotónico sin retroceder la palabra activa
    if (Math.abs(drift) < 95) {
      const nudged = drift > 0 ? predicted + drift * 0.45 : predicted;
      this.sync(nudged, true, rate, nowMs, maxEx);
      return;
    }

    // Deriva moderada (95..250 ms): convergencia ágil (75 %) para eliminar sensación de lag en letras
    const blended =
      drift < 0 && Math.abs(drift) < 140
        ? predicted
        : predicted + drift * 0.75;
    this.sync(blended, true, rate, nowMs, maxEx);
  }

  /** Sincroniza el reloj usando segundos. */
  syncSeconds(
    posSec: number,
    playing: boolean,
    rate = 1,
    nowMs: number = performance.now(),
    maxExtrapolationMs: number = MAX_EXTRAPOLATION_MS
  ): void {
    this.sync(
      (Number.isFinite(posSec) ? Math.max(0, posSec) : 0) * 1000,
      playing,
      rate,
      nowMs,
      maxExtrapolationMs
    );
  }

  /** Reinicia el reloj inmediatamente al cambiar de pista o hacer reset duro. */
  reset(posMs = 0, playing = false, nowMs: number = performance.now()): void {
    this.sync(posMs, playing, 1, nowMs, MAX_EXTRAPOLATION_MS);
  }

  /** Posición actual en milisegundos con extrapolación acotada según la fuente activa. */
  now(nowMs: number = performance.now()): number {
    const { pos, at, playing, rate, maxExtrapolationMs } = this.anchor;
    if (!playing) return Math.max(0, pos);
    const elapsed = Math.max(0, nowMs - at);
    return Math.max(0, pos + Math.min(elapsed * rate, maxExtrapolationMs));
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
  direct = false,
  rate = 1,
  maxExtrapolationMs: number = MAX_EXTRAPOLATION_MS
): void {
  if (direct) {
    positionClock.syncSeconds(sampleSec, playing, rate, undefined, maxExtrapolationMs);
  } else {
    positionClock.syncSmooth((Number.isFinite(sampleSec) ? Math.max(0, sampleSec) : 0) * 1000, playing, {
      rate,
      maxExtrapolationMs,
    });
  }
}

export interface LiveIframeTimeSample {
  active: boolean;
  playing: boolean;
  time: number;
}

type LiveIframeTimeProvider = () => LiveIframeTimeSample;

let liveIframeTimeProvider: LiveIframeTimeProvider | null = null;

/**
 * Registra un lector directo de `currentTime` para reproductores embebidos (ej. YouTube IFrame)
 * sin acoplamiento circular entre módulos.
 */
export function registerLiveTimeProvider(provider: LiveIframeTimeProvider | null): () => void {
  liveIframeTimeProvider = provider;
  return () => {
    if (liveIframeTimeProvider === provider) {
      liveIframeTimeProvider = null;
    }
  };
}

const MAX_IFRAME_SMOOTH_MS = 260;
let iframeSmoothAnchor: { time: number; at: number } | null = null;

/** Reinicia la micro-interpolación del iframe de YouTube (en seeks, pausas o tests). */
export function resetIframeSmoothAnchor(): void {
  iframeSmoothAnchor = null;
}

export function getLiveIframeMediaTime(nowMs: number = performance.now()): LiveIframeTimeSample {
  if (!liveIframeTimeProvider) {
    iframeSmoothAnchor = null;
    return { active: false, playing: false, time: 0 };
  }
  try {
    const sample = liveIframeTimeProvider();
    if (!sample.active || !sample.playing) {
      iframeSmoothAnchor = null;
      return sample;
    }
    if (
      !iframeSmoothAnchor ||
      Math.abs(sample.time - iframeSmoothAnchor.time) > 0.001
    ) {
      iframeSmoothAnchor = { time: sample.time, at: nowMs };
      return sample;
    }
    const elapsedMs = Math.min(Math.max(0, nowMs - iframeSmoothAnchor.at), MAX_IFRAME_SMOOTH_MS);
    return {
      ...sample,
      time: sample.time + elapsedMs / 1000,
    };
  } catch {
    iframeSmoothAnchor = null;
    return { active: false, playing: false, time: 0 };
  }
}
