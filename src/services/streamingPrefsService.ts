import { bandwidthWatchService } from './bandwidthWatchService';

export type StreamingQualityMode = 'high' | 'medium' | 'saver' | 'auto';

export interface YouTubeQualityPreference {
  mode: 'high' | 'medium' | 'saver';
  preferredOrder: readonly string[];
  fallback: string;
  label: string;
  description: string;
  /** Ancho virtual CSS del iframe para guiar el ABR real de YouTube hacia la resolución elegida. */
  targetVirtualWidth: number;
}

export interface StreamingPrefs {
  qualityMode: StreamingQualityMode;
  offlineOnly: boolean;
  wifiOnlyDownloads: boolean;
  autoCacheFavorites: boolean;
}

const YOUTUBE_QUALITY_LABELS: Record<string, string> = {
  highres: '4K+',
  hd2160: '4K',
  hd1440: '1440p',
  hd1080: '1080p',
  hd720: '720p',
  large: '480p',
  medium: '360p',
  small: '240p',
  tiny: '144p',
};

export interface YouTubeVirtualViewport {
  iframeWidthPx: number;
  iframeHeightPx: number;
  scale: number;
  leftPx: number;
}

/**
 * Calcula las dimensiones virtuales CSS del iframe para que el ABR interno de YouTube
 * entregue la resolución real solicitada por el usuario (4K/1440p/1080p en "Más alta",
 * 720p/480p en "Medio" y 240p/360p en "Ahorro de datos") sin toparse con el techo de 720p
 * por tamaño de ventana reducido, conservando además el recorte horizontal 1:1 HD (`cropScaleX`).
 */
export function computeYouTubeVirtualViewport(
  slotWidth: number,
  slotHeight: number,
  mode: 'high' | 'medium' | 'saver',
  cropScaleX = 1
): YouTubeVirtualViewport {
  const safeW = Math.max(160, Math.round(slotWidth));
  const safeH = Math.max(90, Math.round(slotHeight));
  const cropX = cropScaleX > 1.01 ? Math.min(2, cropScaleX) : 1;
  const visualW = safeW * cropX;
  const visualH = safeH;
  const aspect = visualW / visualH;

  let targetW = visualW;
  if (mode === 'high') {
    // YouTube ABR exige viewport >= 2560/3840px para desbloquear 1080p/1440p/4K sin cap en 720p
    targetW = Math.max(visualW, 3840);
  } else if (mode === 'medium') {
    // Tope limpio en 1280px (720p equilibrado, incluso en pantalla completa)
    targetW = 1280;
  } else {
    // Ahorro real de datos: 426x240px hace que ABR sirva 240p/360p
    targetW = 426;
  }

  const iframeWidthPx = Math.max(256, Math.round(targetW));
  const iframeHeightPx = Math.max(144, Math.round(iframeWidthPx / aspect));
  const scale = visualW / iframeWidthPx;
  const leftPx = ((1 - cropX) / 2) * safeW;

  return { iframeWidthPx, iframeHeightPx, scale, leftPx };
}

export function formatYouTubeQualityLabel(code: string | null | undefined): string {
  if (!code) return '';
  return YOUTUBE_QUALITY_LABELS[code] || code;
}

let activePlaybackQualityCode: string | null = null;
let availablePlaybackQualityCodes: string[] = [];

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
let qualitySelectionRevision = 0;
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
  // Referencia estable para `useSyncExternalStore` (solo se reemplaza al llamar `save()`)
  get(): StreamingPrefs {
    return current;
  },

  setQualityMode(qualityMode: StreamingQualityMode): StreamingPrefs {
    qualitySelectionRevision += 1;
    save({ ...current, qualityMode: normalizeQualityMode(qualityMode) });
    return { ...current };
  },

  getQualitySelectionRevision(): number {
    return qualitySelectionRevision;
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

  setActivePlaybackQuality(code: string | null, availableLevels?: string[]): void {
    const clean = code && code !== 'unknown' && code !== 'auto' ? code : null;
    const nextLevels = Array.isArray(availableLevels) ? availableLevels : availablePlaybackQualityCodes;
    const levelsChanged =
      nextLevels.length !== availablePlaybackQualityCodes.length ||
      nextLevels.some((v, i) => v !== availablePlaybackQualityCodes[i]);
    if (clean === activePlaybackQualityCode && !levelsChanged) return;
    activePlaybackQualityCode = clean;
    availablePlaybackQualityCodes = nextLevels;
    listeners.forEach((fn) => fn());
  },

  getActivePlaybackQuality(): { code: string | null; label: string; available: string[] } {
    return {
      code: activePlaybackQualityCode,
      label: formatYouTubeQualityLabel(activePlaybackQualityCode),
      available: [...availablePlaybackQualityCodes],
    };
  },

  /**
   * Devuelve la lista ordenada de niveles YT IFrame API según la calidad elegida:
   * - `high` (Más alta): 4K / 1440p / 1080p / 720p (fuerza viewport virtual 4K para evitar tope 720p del ABR)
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
        description: 'Máxima resolución disponible del video (1080p / 1440p / 4K)',
        targetVirtualWidth: videoVisible ? 3840 : 640,
      };
    }

    if (mode === 'saver') {
      return {
        mode: 'saver',
        preferredOrder: videoVisible ? ['small', 'tiny', 'medium'] : ['tiny', 'small'],
        fallback: videoVisible ? 'small' : 'tiny',
        label: 'Ahorro de datos',
        description: 'Menor consumo de red (240p / 360p), carga instantánea',
        targetVirtualWidth: videoVisible ? 426 : 256,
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
        targetVirtualWidth: videoVisible ? 640 : 320,
      };
    }

    return {
      mode: 'medium',
      preferredOrder: videoVisible ? ['hd720', 'large', 'medium'] : ['medium', 'small'],
      fallback: videoVisible ? 'hd720' : 'medium',
      label: 'Medio',
      description: 'Calidad equilibrada (480p / 720p) con carga ágil',
      targetVirtualWidth: videoVisible ? 1280 : 480,
    };
  },

  /** Resuelve la calidad sugerida de YouTube según modo, red y BandwidthWatch real. */
  getSuggestedYouTubeQuality(videoVisible: boolean): string {
    return this.getYouTubeQualityPreference(videoVisible).fallback;
  },
};
