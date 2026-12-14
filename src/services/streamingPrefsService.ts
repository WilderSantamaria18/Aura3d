import { bandwidthWatchService } from './bandwidthWatchService';

export type StreamingQualityMode = 'high' | 'medium' | 'saver' | 'auto';

export interface YouTubeQualityPreference {
  mode: 'high' | 'medium' | 'saver';
  preferredOrder: readonly string[];
  fallback: string;
  label: string;
  description: string;
}

export interface StreamingPrefs {
  qualityMode: StreamingQualityMode;
  offlineOnly: boolean;
  wifiOnlyDownloads: boolean;
  autoCacheFavorites: boolean;
}

const STORAGE_KEY = 'aura3d_streaming_prefs_v1';

function normalizeQualityMode(q: unknown): StreamingQualityMode {
  if (q === 'high' || q === 'medium' || q === 'saver') return q;
  // Migrar valor heredado 'auto' al modo equilibrado 'medium'
  if (q === 'auto') return 'medium';
  return 'high';
}

function loadPrefs(): StreamingPrefs {
  if (typeof window === 'undefined') {
    return { qualityMode: 'high', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { qualityMode: 'high', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
    }
    const parsed = JSON.parse(raw) as Partial<StreamingPrefs>;
    return {
      qualityMode: normalizeQualityMode(parsed.qualityMode),
      offlineOnly: Boolean(parsed.offlineOnly),
      wifiOnlyDownloads: parsed.wifiOnlyDownloads !== false,
      autoCacheFavorites: Boolean(parsed.autoCacheFavorites),
    };
  } catch {
    return { qualityMode: 'high', offlineOnly: false, wifiOnlyDownloads: true, autoCacheFavorites: false };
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
    save({ ...current, qualityMode: normalizeQualityMode(qualityMode) });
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

  /** Comprueba si las descargas offline están permitidas según red / ahorro de datos. */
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

  /**
   * Devuelve la lista ordenada de niveles YT IFrame API según la calidad elegida:
   * - `high` (Más alta): 4K / 1440p / 1080p / 720p
   * - `medium` (Medio): 720p / 480p equilibrado
   * - `saver` (Ahorro de datos): 360p / 240p ligero
   */
  getYouTubeQualityPreference(videoVisible: boolean): YouTubeQualityPreference {
    const mode = current.qualityMode === 'auto' ? 'medium' : current.qualityMode;

    if (mode === 'high') {
      return {
        mode: 'high',
        preferredOrder: videoVisible
          ? ['highres', 'hd2160', 'hd1440', 'hd1080', 'hd720', 'large']
          : ['hd720', 'large', 'medium'],
        fallback: videoVisible ? 'hd1080' : 'large',
        label: 'Más alta',
        description: 'Máxima resolución disponible (1080p / 1440p / 4K)',
      };
    }

    if (mode === 'saver') {
      return {
        mode: 'saver',
        preferredOrder: videoVisible ? ['small', 'tiny', 'medium'] : ['tiny', 'small'],
        fallback: videoVisible ? 'small' : 'tiny',
        label: 'Ahorro de datos',
        description: 'Menor consumo de red (240p / 360p), carga instantánea',
      };
    }

    // 'medium' (equilibrado; respeta caídas severas de ancho de banda si BandwidthWatch lo detecta)
    const observed = bandwidthWatchService.getCurrentTier();
    if (observed === 'low') {
      return {
        mode: 'medium',
        preferredOrder: videoVisible ? ['medium', 'small'] : ['small', 'tiny'],
        fallback: videoVisible ? 'medium' : 'small',
        label: 'Medio',
        description: 'Calidad equilibrada (480p / 720p) con carga ágil',
      };
    }

    return {
      mode: 'medium',
      preferredOrder: videoVisible ? ['hd720', 'large', 'medium'] : ['medium', 'small'],
      fallback: videoVisible ? 'hd720' : 'medium',
      label: 'Medio',
      description: 'Calidad equilibrada (480p / 720p) con carga ágil',
    };
  },

  /** Resuelve la calidad sugerida de YouTube según modo, red y BandwidthWatch real. */
  getSuggestedYouTubeQuality(videoVisible: boolean): string {
    return this.getYouTubeQualityPreference(videoVisible).fallback;
  },
};
