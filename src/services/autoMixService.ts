import { camelotWheelService } from './camelotWheelService';
import type { Track } from '../types/audio';

const STORAGE_KEY = 'aura3d_automix_v1';

export interface AutoMixState {
  enabled: boolean;
  crossfadeSec: number;
  harmonicOrder: boolean;
}

const DEFAULT_STATE: AutoMixState = {
  enabled: false,
  crossfadeSec: 6,
  harmonicOrder: true,
};

let state: AutoMixState = (() => {
  if (typeof window === 'undefined') return { ...DEFAULT_STATE };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed.enabled),
      crossfadeSec: Math.max(2, Math.min(12, Number(parsed.crossfadeSec) || 6)),
      harmonicOrder: parsed.harmonicOrder !== false,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
})();

const listeners = new Set<() => void>();

function notify() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* ignorar */
  }
  listeners.forEach((fn) => fn());
}

export const autoMixService = {
  getState(): AutoMixState {
    return state;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  setEnabled(enabled: boolean): void {
    state = { ...state, enabled };
    notify();
  },

  setCrossfadeSec(sec: number): void {
    state = { ...state, crossfadeSec: Math.max(2, Math.min(12, Math.round(sec))) };
    notify();
  },

  setHarmonicOrder(harmonicOrder: boolean): void {
    state = { ...state, harmonicOrder };
    notify();
  },

  /**
   * Elige la siguiente pista más compatible armónicamente (Camelot Key + proximidad BPM)
   * dentro de la cola restante cuando AutoMix está activo.
   */
  pickBestNextIndex(queue: Track[], currentIndex: number): number {
    if (currentIndex < 0 || currentIndex >= queue.length - 1) return currentIndex + 1;
    if (!state.enabled || !state.harmonicOrder) return currentIndex + 1;

    const current = queue[currentIndex];
    if (!current) return currentIndex + 1;

    const currentHarm = camelotWheelService.getTrackHarmonics(current);
    let bestIdx = currentIndex + 1;
    let bestScore = -1;

    const lookaheadEnd = Math.min(queue.length, currentIndex + 8);
    for (let i = currentIndex + 1; i < lookaheadEnd; i++) {
      const candidate = queue[i];
      if (!candidate) continue;
      const candHarm = camelotWheelService.getTrackHarmonics(candidate);
      const compat = camelotWheelService.getCompatibility(current, candidate);
      const bpmDiff = Math.abs((currentHarm.bpm || 120) - (candHarm.bpm || 120));
      const bpmBonus = Math.max(0, 20 - bpmDiff * 0.6);
      const total = compat.harmonicScore + bpmBonus;
      if (total > bestScore) {
        bestScore = total;
        bestIdx = i;
      }
    }
    return bestIdx;
  },

  /**
   * Calcula la compatibilidad entre la pista actual y la siguiente para mostrarla en UI.
   */
  describeTransition(current: Track | null, next: Track | null): {
    label: string;
    score: number;
    bpmDelta: number;
    keys: string;
  } | null {
    if (!current || !next) return null;
    const h1 = camelotWheelService.getTrackHarmonics(current);
    const h2 = camelotWheelService.getTrackHarmonics(next);
    const compat = camelotWheelService.getCompatibility(current, next);
    return {
      label: compat.compatibilityLevel,
      score: Math.round(compat.harmonicScore),
      bpmDelta: Math.round((h2.bpm || 120) - (h1.bpm || 120)),
      keys: `${h1.camelotKey} → ${h2.camelotKey}`,
    };
  },
};
