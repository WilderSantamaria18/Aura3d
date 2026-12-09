/**
 * bandwidthWatchService — Monitor adaptativo de ancho de banda por comportamiento real
 * (inspirado en Square BandwidthWatch.kt).
 *
 * En lugar de fiarse únicamente de `navigator.connection.effectiveType` (que suele reportar
 * "4g" incluso bajo throttling o Wi-Fi congestionado), mide dos señales reales:
 *  - Stall de buffer / fallo de red → baja un escalón de inmediato.
 *  - Carga lenta (>= 6000 ms) → advertencia temprana, baja un escalón.
 *  - Subida con histéresis: exige 4 pistas seguidas rápidas sin cortes para volver a subir,
 *    evitando oscilaciones molestas.
 */

export type BandwidthTier = 'high' | 'medium' | 'low';

export interface BandwidthSnapshot {
  tier: BandwidthTier;
  kbps: number;
  goodRun: number;
  lastLoadMs: number | null;
  stallCount: number;
}

const TIER_KBPS: Record<BandwidthTier, number> = {
  high: 320,
  medium: 160,
  low: 96,
};

const SLOW_LOAD_MS = 6000;
const GOOD_TRACKS_BEFORE_RISING = 4;

class BandwidthWatchService {
  private tier: BandwidthTier = 'high';
  private loadingId: string | null = null;
  private loadStartedAt = 0;
  private goodRun = 0;
  private lastLoadMs: number | null = null;
  private stallCount = 0;
  private readonly listeners = new Set<() => void>();

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignorar */
      }
    });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSnapshot(): BandwidthSnapshot {
    return {
      tier: this.tier,
      kbps: TIER_KBPS[this.tier],
      goodRun: this.goodRun,
      lastLoadMs: this.lastLoadMs,
      stallCount: this.stallCount,
    };
  }

  getCurrentTier(): BandwidthTier {
    return this.tier;
  }

  reset(initialTier: BandwidthTier = 'high'): void {
    this.tier = initialTier;
    this.loadingId = null;
    this.loadStartedAt = 0;
    this.goodRun = 0;
    this.lastLoadMs = null;
    this.stallCount = 0;
    this.notify();
  }

  /** Marca el inicio de carga de una pista/stream. */
  loading(trackId: string, now = Date.now()): void {
    if (!trackId || this.loadingId === trackId) return;
    this.loadingId = trackId;
    this.loadStartedAt = now;
  }

  /** La pista comenzó a sonar: evalúa el tiempo real de arranque. */
  playing(trackId: string, now = Date.now()): void {
    if (!trackId || this.loadingId !== trackId || this.loadStartedAt === 0) return;
    const elapsed = Math.max(0, now - this.loadStartedAt);
    this.loadingId = null;
    this.loadStartedAt = 0;
    this.lastLoadMs = elapsed;

    if (elapsed >= SLOW_LOAD_MS) {
      this.stepDown();
    } else {
      this.goodRun += 1;
      if (this.goodRun >= GOOD_TRACKS_BEFORE_RISING) {
        this.stepUp();
      } else {
        this.notify();
      }
    }
  }

  /** Fallo de red o timeout al cargar una pista. */
  loadFailed(trackId?: string): void {
    if (trackId && this.loadingId && this.loadingId !== trackId) return;
    this.loadingId = null;
    this.loadStartedAt = 0;
    this.stepDown();
  }

  /** El buffer se quedó vacío mientras debía estar reproduciendo. */
  stalled(): void {
    this.stallCount += 1;
    this.stepDown();
  }

  private stepDown(): void {
    this.goodRun = 0;
    const next: BandwidthTier =
      this.tier === 'high' ? 'medium' : this.tier === 'medium' ? 'low' : 'low';
    if (next !== this.tier) {
      this.tier = next;
    }
    this.notify();
  }

  private stepUp(): void {
    this.goodRun = 0;
    const next: BandwidthTier =
      this.tier === 'low' ? 'medium' : this.tier === 'medium' ? 'high' : 'high';
    if (next !== this.tier) {
      this.tier = next;
    }
    this.notify();
  }
}

export const bandwidthWatchService = new BandwidthWatchService();
