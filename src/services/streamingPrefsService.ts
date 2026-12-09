import { bandwidthWatchService } from './bandwidthWatchService';

export type StreamingQualityMode = 'auto' | 'high' | 'saver';

export interface StreamingPrefs {
  qualityMode: StreamingQualityMode;
  offlineOnly: boolean;
  wifiOnlyDownloads: boolean;
  autoCacheFavorites: boolean;
}

const STORAGE_KEY = 'aura3d_streaming_prefs_v1';

function loadPrefs(): StreamingPrefs {
  if (typeof window === 'undefined') {
    return { qualityMode: 'auto', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { qualityMode: 'auto', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
    }
    const parsed = JSON.parse(raw) as Partial<StreamingPrefs>;
    const q = parsed.qualityMode;
    return {
      qualityMode: q === 'high' || q === 'saver' || q === 'auto' ? q : 'auto',
      offlineOnly: Boolean(parsed.offlineOnly),
      wifiOnlyDownloads: parsed.wifiOnlyDownloads !== false,
      autoCacheFavorites: Boolean(parsed.autoCacheFavorites),
    };
  } catch {
    return { qualityMode: 'auto', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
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

  setWifiOnlyDownloads(wifiOnlyDownloads: boolean): StreamingPrefs {
    save({ ...current, wifiOnlyDownloads });
    return { ...current };
  },

  setAutoCacheFavorites(autoCacheFavorites: boolean): StreamingPrefs {
    save({ ...current, autoCacheFavorites });
    return { ...current };
  },

  /** Comprueba si las descargas offline están permitidas según red / ahorro de datos (estilo Square). */
  canDownloadNow(): { allowed: boolean; reason?: string } {
    if (typeof navigator === 'undefined') return { allowed: true };
    if (navigator.onLine === false) {
      return { allowed: false, reason: 'Sin conexión a internet.' };
    }
    if (!current.wifiOnlyDownloads) return { allowed: true };
    const conn = (navigator as Navigator & {
      connection?: { type?: string; effectiveType?: string; saveData?: boolean };
    }).connection;
    if (conn?.saveData) {
      return { allowed: false, reason: 'Ahorro de datos activo en el dispositivo.' };
    }
    if (conn?.type === 'cellular') {
      return { allowed: false, reason: 'Solo descargas por Wi-Fi activado.' };
    }
    return { allowed: true };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Resuelve la calidad sugerida de YouTube según modo, red y BandwidthWatch real (como Square). */
  getSuggestedYouTubeQuality(videoVisible: boolean): string {
    if (current.qualityMode === 'saver') return videoVisible ? 'medium' : 'small';
    if (current.qualityMode === 'high') return videoVisible ? 'hd1080' : 'large';
    const observed = bandwidthWatchService.getCurrentTier();
    if (observed === 'low') return 'small';
    if (observed === 'medium') return videoVisible ? 'medium' : 'small';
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
