/**
 * YouTubeSeekGuard — Control de seek optimista con ventana de confianza (2000 ms)
 * y cola `pendingSeek` cuando el YT.Player aún no disparó `onReady`.
 *
 * Evita que el `setInterval` de `getCurrentTime()` pise el seek con lecturas viejas
 * (haciendo rebotar la barra hacia atrás) tanto reproduciendo como en pausa.
 */

export const YOUTUBE_SEEK_TRUST_WINDOW_MS = 2000;
export const YOUTUBE_SEEK_ARRIVAL_TOLERANCE_S = 1.5;

export interface YouTubeSeekState {
  seekTarget: number | null;
  seekDeadline: number;
  pendingSeek: number | null;
}

export class YouTubeSeekGuard {
  private seekTarget: number | null = null;
  private seekDeadline = 0;
  private pendingSeek: number | null = null;

  /**
   * Registra una intención de seek del usuario.
   * Si `isReady` es false, guarda `pendingSeek` para ejecutarlo automáticamente en `onReady()`.
   */
  requestSeek(
    targetSec: number,
    isReady: boolean,
    nowMs: number = performance.now()
  ): { shouldExecuteNow: boolean; targetSec: number } {
    const safeSec = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
    this.seekTarget = safeSec;
    this.seekDeadline = nowMs + YOUTUBE_SEEK_TRUST_WINDOW_MS;
    if (!isReady) {
      this.pendingSeek = safeSec;
      return { shouldExecuteNow: false, targetSec: safeSec };
    }
    this.pendingSeek = null;
    return { shouldExecuteNow: true, targetSec: safeSec };
  }

  /**
   * Llamar desde `onReady()`: si existía un seek pendiente antes de que el player estuviera listo,
   * devuelve los segundos a aplicar, renueva la ventana de confianza y limpia `pendingSeek`.
   */
  consumePendingOnReady(nowMs: number = performance.now()): number | null {
    if (this.pendingSeek === null) return null;
    const sec = this.pendingSeek;
    this.pendingSeek = null;
    this.seekTarget = sec;
    this.seekDeadline = nowMs + YOUTUBE_SEEK_TRUST_WINDOW_MS;
    return sec;
  }

  /**
   * Evalúa un tick `t` reportado por `player.getCurrentTime()`.
   * Devuelve `false` (ignorar tick viejo) mientras `seekTarget != null`,
   * `Math.abs(t - seekTarget) >= 1.5` y `now < seekDeadline`.
   * Cuando el player llega a destino o vence el deadline, limpia `seekTarget` y acepta el tick.
   */
  shouldAcceptTick(reportedSec: number, nowMs: number = performance.now()): boolean {
    if (this.seekTarget === null) return true;
    const arrived = Math.abs(reportedSec - this.seekTarget) < YOUTUBE_SEEK_ARRIVAL_TOLERANCE_S;
    const expired = nowMs >= this.seekDeadline;
    if (arrived || expired) {
      this.seekTarget = null;
      this.seekDeadline = 0;
      return true;
    }
    return false;
  }

  hasActiveWindow(nowMs: number = performance.now()): boolean {
    return this.seekTarget !== null && nowMs < this.seekDeadline;
  }

  reset(): void {
    this.seekTarget = null;
    this.seekDeadline = 0;
    this.pendingSeek = null;
  }

  getState(): Readonly<YouTubeSeekState> {
    return {
      seekTarget: this.seekTarget,
      seekDeadline: this.seekDeadline,
      pendingSeek: this.pendingSeek,
    };
  }
}

export const youtubeSeekGuard = new YouTubeSeekGuard();

let pendingStartSeekState: { videoId: string; seconds: number } | null = null;

/** Solicita arrancar un videoId concreto exactamente en `seconds` (cambio Canción ↔ Video / startAt) */
export function setPendingYouTubeStartSeek(videoId: string, seconds: number): void {
  if (!videoId || !Number.isFinite(seconds) || seconds <= 0) {
    pendingStartSeekState = null;
    return;
  }
  pendingStartSeekState = { videoId, seconds: Math.max(0, seconds) };
}

export function peekPendingYouTubeStartSeek(): { videoId: string; seconds: number } | null {
  return pendingStartSeekState;
}

export function consumePendingYouTubeStartSeek(videoId?: string): number | null {
  if (!pendingStartSeekState) return null;
  if (videoId && pendingStartSeekState.videoId !== videoId) return null;
  const sec = pendingStartSeekState.seconds;
  pendingStartSeekState = null;
  return sec;
}

