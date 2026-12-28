/**
 * sponsorBlockService — Salto automático de secciones no musicales en videos de YouTube
 * (intros largas, outros hablados, `music_offtopic`, `sponsor`), portado de Lelonio/Square.
 */

import { resolveBackendBaseUrl } from './desktopBridge';

const STORAGE_KEY = 'aura3d_sponsorblock_v1';

export interface SkipSegment {
  start: number;
  end: number;
  category: string;
}

let enabled = (() => {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
})();

const segmentCache = new Map<string, { ts: number; segments: SkipSegment[] }>();
const listeners = new Set<() => void>();

function notify() {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignorar */
  }
  listeners.forEach((fn) => fn());
}

export const sponsorBlockService = {
  isEnabled(): boolean {
    return enabled;
  },

  setEnabled(next: boolean): void {
    enabled = next;
    notify();
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async getSegments(videoId: string): Promise<SkipSegment[]> {
    if (!enabled || !videoId) return [];
    const cached = segmentCache.get(videoId);
    if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
      return cached.segments;
    }

    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const base = resolveBackendBaseUrl();
      const res = await fetch(
        `${base}/api/youtube/skip-segments?v=${encodeURIComponent(videoId)}`,
        { signal: ctrl.signal }
      ).finally(() => clearTimeout(timer));

      if (!res.ok) {
        segmentCache.set(videoId, { ts: Date.now(), segments: [] });
        return [];
      }
      const data = (await res.json()) as { segments?: SkipSegment[] };
      const segments: SkipSegment[] = Array.isArray(data?.segments) ? data.segments : [];

      if (segmentCache.size >= 100) {
        const oldest = segmentCache.keys().next().value;
        if (oldest) segmentCache.delete(oldest);
      }
      segmentCache.set(videoId, { ts: Date.now(), segments });
      return segments;
    } catch {
      return [];
    }
  },

  /**
   * Devuelve el segundo destino si `currentTime` cae dentro de un segmento no musical.
   */
  findSkipTarget(segments: SkipSegment[], currentTime: number): SkipSegment | null {
    if (!enabled || !segments.length) return null;
    for (const seg of segments) {
      if (currentTime >= seg.start && currentTime < seg.end - 0.8) {
        return seg;
      }
    }
    return null;
  },
};
