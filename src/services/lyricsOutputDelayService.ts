/**
 * lyricsOutputDelayService — Guarda y restaura el retraso de letras (`lyricsOffset`, en segundos)
 * por dispositivo de salida de audio (técnica Square `AudioOutput.kt`: audífonos Bluetooth vs. altavoces).
 */

const STORAGE_KEY = 'aura3d_lyrics_output_delay_v1';
const DEFAULT_DEVICE_KEY = 'default';

function loadMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[k] = Math.max(-5, Math.min(5, Math.round(v * 100) / 100));
      }
    }
    return out;
  } catch {
    return {};
  }
}

let offsetsByDevice: Record<string, number> = loadMap();
let activeDeviceKey = DEFAULT_DEVICE_KEY;
let activeDeviceLabel = 'Salida predeterminada';
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignorar */
    }
  });
}

function saveMap() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(offsetsByDevice));
  } catch {
    /* ignorar */
  }
}

function classifyOutputDevice(label: string): { key: string; friendlyLabel: string; suggestedDefault: number } {
  const lower = (label || '').toLowerCase();
  if (/bluetooth|airpods|buds|wf-|wh-|jbl|bose|beats|hands-free|tws|earbuds/.test(lower)) {
    return { key: `bt:${lower.slice(0, 32)}`, friendlyLabel: label.trim() || 'Bluetooth', suggestedDefault: -0.25 };
  }
  if (/headphone|headset|auricular|audífono|usb audio|dac/.test(lower)) {
    return { key: `hp:${lower.slice(0, 32)}`, friendlyLabel: label.trim() || 'Auriculares', suggestedDefault: 0 };
  }
  if (lower.trim()) {
    return { key: `out:${lower.slice(0, 32)}`, friendlyLabel: label.trim(), suggestedDefault: 0 };
  }
  return { key: DEFAULT_DEVICE_KEY, friendlyLabel: 'Salida predeterminada', suggestedDefault: 0 };
}

export const lyricsOutputDelayService = {
  getActiveDeviceKey(): string {
    return activeDeviceKey;
  },

  getActiveDeviceLabel(): string {
    return activeDeviceLabel;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },

  setActiveDeviceKey(deviceKey: string | null | undefined, label?: string): number {
    const clean = (deviceKey || '').trim() || DEFAULT_DEVICE_KEY;
    activeDeviceKey = clean;
    if (label) activeDeviceLabel = label;
    notify();
    return this.getOffsetForDevice(clean);
  },

  getOffsetForDevice(deviceKey: string = activeDeviceKey): number {
    const clean = (deviceKey || '').trim() || DEFAULT_DEVICE_KEY;
    return offsetsByDevice[clean] ?? 0;
  },

  saveOffsetForDevice(offsetSec: number, deviceKey: string = activeDeviceKey): number {
    const clean = (deviceKey || '').trim() || DEFAULT_DEVICE_KEY;
    const clamped = Math.max(-5, Math.min(5, Math.round(offsetSec * 100) / 100));
    offsetsByDevice = { ...offsetsByDevice, [clean]: clamped };
    saveMap();
    notify();
    return clamped;
  },

  /** Detecta la salida de audio activa (ej. Bluetooth vs Altavoces) y devuelve su offset guardado o sugerido. */
  async detectActiveOutputDevice(): Promise<{ key: string; label: string; offset: number }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return { key: activeDeviceKey, label: activeDeviceLabel, offset: this.getOffsetForDevice() };
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices.filter((d) => d.kind === 'audiooutput');
      const primary = outputs.find((d) => d.deviceId === 'default' && d.label) || outputs.find((d) => d.label);
      if (primary) {
        const info = classifyOutputDevice(primary.label);
        activeDeviceKey = info.key;
        activeDeviceLabel = info.friendlyLabel;
        const offset =
          typeof offsetsByDevice[info.key] === 'number'
            ? offsetsByDevice[info.key]
            : info.suggestedDefault;
        notify();
        return { key: info.key, label: info.friendlyLabel, offset };
      }
    } catch {
      /* sin permiso de enumeración */
    }
    return { key: activeDeviceKey, label: activeDeviceLabel, offset: this.getOffsetForDevice() };
  },

  /** Suscribe a cambios de hardware de audio (conectar/desconectar Bluetooth) y notifica el nuevo offset. */
  installDeviceChangeSync(onOffsetChange: (offsetSec: number, label: string) => void): () => void {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) {
      return () => {};
    }
    const sync = () => {
      void this.detectActiveOutputDevice().then(({ offset, label }) => {
        onOffsetChange(offset, label);
      });
    };
    sync();
    navigator.mediaDevices.addEventListener('devicechange', sync);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', sync);
    };
  },

  getAll(): Record<string, number> {
    return { ...offsetsByDevice };
  },
};
