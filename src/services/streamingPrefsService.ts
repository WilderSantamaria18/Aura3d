export type StreamingQualityMode = 'auto' | 'high' | 'saver';

export interface StreamingPrefs {
  qualityMode: StreamingQualityMode;
  offlineOnly: boolean;
}

const STORAGE_KEY = 'aura3d_streaming_prefs_v1';

function loadPrefs(): StreamingPrefs {
  if (typeof window === 'undefined') return { qualityMode: 'auto', offlineOnly: false };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { qualityMode: 'auto', offlineOnly: false };
    const parsed = JSON.parse(raw) as Partial<StreamingPrefs>;
    const q = parsed.qualityMode;
    return {
      qualityMode: q === 'high' || q === 'saver' || q === 'auto' ? q : 'auto',
      offlineOnly: Boolean(parsed.offlineOnly),
    };
  } catch {
    return { qualityMode: 'auto', offlineOnly: false };
  }
}

let current: StreamingPrefs = loadPrefs();
const listeners = new Set<() => void>();

function save(next: StreamingPrefs) {
  current = next;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      /* ignorar */
    }
  }
  listeners.forEach((fn) => fn());
}

export const streamingPrefsService = {
  get(): StreamingPrefs {
    return { ...current };
  },

  setQualityMode(qualityMode: StreamingQualityMode): StreamingPrefs {
    save({ ...current, qualityMode });
    return { ...current };
  },

  setOfflineOnly(offlineOnly: boolean): StreamingPrefs {
    save({ ...current, offlineOnly });
    return { ...current };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Resuelve la calidad sugerida de YouTube según el modo y la red actual */
  getSuggestedYouTubeQuality(videoVisible: boolean): string {
    if (current.qualityMode === 'saver') return videoVisible ? 'medium' : 'small';
    if (current.qualityMode === 'high') return videoVisible ? 'hd1080' : 'large';
    // Modo automático adaptable a la conexión (como Square)
    const conn = (navigator as Navigator & {
      connection?: { effectiveType?: string; saveData?: boolean };
    }).connection;
    if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
      return 'small';
    }
    if (conn?.effectiveType === '3g') {
      return videoVisible ? 'medium' : 'small';
    }
    return videoVisible ? 'hd720' : 'medium';
  },
};
