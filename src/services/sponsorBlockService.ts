/**
 * sponsorBlockService — Salto automático de secciones no musicales en videos de YouTube
 * (intros largas, outros hablados, `music_offtopic`, `sponsor`), portado de Lelonio/Square.
 */

const STORAGE_KEY = 'aura3d_sponsorblock_v1';

export interface SkipSegment {
  start: number;
  end: number;
  category: string;
}

let enabled = (() => {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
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
      const categories = encodeURIComponent(
        JSON.stringify(['music_offtopic', 'sponsor', 'intro', 'outro', 'selfpromo'])
      );
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(
        `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`,
        { signal: ctrl.signal }
      ).finally(() => clearTimeout(timer));

      if (!res.ok) {
        segmentCache.set(videoId, { ts: Date.now(), segments: [] });
        return [];
      }
      const data = await res.json();
      const segments: SkipSegment[] = (Array.isArray(data) ? data : [])
        .filter((s) => Array.isArray(s?.segment) && s.segment.length === 2)
        .map((s) => ({
          start: Number(s.segment[0]) || 0,
          end: Number(s.segment[1]) || 0,
          category: String(s.category || 'music_offtopic'),
        }))
        .filter((s) => s.end - s.start >= 2);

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
