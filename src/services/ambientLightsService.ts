/**
 * ambientLightsService — Sincronización opcional de luces locales WLED / Webhook
 * con el color dominante de la portada activa (throttled a <= 2.5 Hz).
 */

const STORAGE_KEY = 'aura3d_ambient_lights_v1';

export interface AmbientLightsConfig {
  enabled: boolean;
  /** IP o URL del controlador WLED (p. ej. "http://192.168.1.50" o webhook JSON) */
  endpoint: string;
  brightness: number; // 10 - 255
}

const DEFAULT_CONFIG: AmbientLightsConfig = {
  enabled: false,
  endpoint: '',
  brightness: 190,
};

let config: AmbientLightsConfig = (() => {
  if (typeof window === 'undefined') return { ...DEFAULT_CONFIG };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const p = JSON.parse(raw);
    return {
      enabled: Boolean(p.enabled),
      endpoint: typeof p.endpoint === 'string' ? p.endpoint : '',
      brightness: Math.max(10, Math.min(255, Number(p.brightness) || 190)),
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
})();

let lastSentAt = 0;
let lastHexSent = '';
const listeners = new Set<() => void>();

function notify() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* ignorar */
  }
  listeners.forEach((fn) => fn());
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [255, 255, 255];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function resolveTargetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const u = new URL(withProto);
    // Si solo puso la IP/host de WLED sin ruta, usar el endpoint estándar /json/state
    if (!u.pathname || u.pathname === '/') {
      u.pathname = '/json/state';
    }
    return u.toString();
  } catch {
    return null;
  }
}

export const ambientLightsService = {
  get(): AmbientLightsConfig {
    return config;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  update(patch: Partial<AmbientLightsConfig>): void {
    config = {
      ...config,
      ...patch,
      brightness:
        patch.brightness !== undefined
          ? Math.max(10, Math.min(255, Math.round(patch.brightness)))
          : config.brightness,
    };
    notify();
  },

  /**
   * Envía el color dominante al dispositivo WLED / webhook local (máximo cada 450 ms).
   */
  async syncColor(hex: string, force = false): Promise<boolean> {
    if (!config.enabled && !force) return false;
    const url = resolveTargetUrl(config.endpoint);
    if (!url) return false;
    const now = Date.now();
    if (!force && hex === lastHexSent && now - lastSentAt < 4000) return false;
    if (!force && now - lastSentAt < 450) return false;

    lastSentAt = now;
    lastHexSent = hex;
    const rgb = hexToRgb(hex);

    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          on: true,
          bri: config.brightness,
          transition: 5,
          seg: [{ col: [rgb] }],
          rgb,
          hex,
        }),
      });
      return true;
    } catch {
      return false;
    }
  },
};
