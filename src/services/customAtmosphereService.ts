import type { BackgroundAtmosphere } from '../types/audio';

export type AtmosphereTintMode = 'fresnel' | 'cover' | 'chrome' | 'sapphire' | 'gold' | 'amethyst';
export type AtmosphereContrastMode = 'balanced' | 'high_contrast' | 'soft_atmosphere';

export interface CustomAtmospherePreset {
  id: string;
  name: string;
  template: Exclude<BackgroundAtmosphere, 'none'>;
  blurPx: number;
  speed: number;
  intensity: number;
  coverMix: number;
  tintMode: AtmosphereTintMode;
  contrastMode?: AtmosphereContrastMode;
  createdAt: number;
}

const STORAGE_KEY = 'aura3d_custom_atmospheres_v1';
const MAX_SAVED_PRESETS = 24;

function loadPresets(): CustomAtmospherePreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is CustomAtmospherePreset =>
        Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && typeof p.template === 'string')
    );
  } catch {
    return [];
  }
}

let presets: CustomAtmospherePreset[] = loadPresets();
const listeners = new Set<() => void>();

function persist() {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
    } catch {
      /* ignorar cuota */
    }
  }
  listeners.forEach((fn) => fn());
}

export const ATMOSPHERE_TINT_MODES: ReadonlyArray<{
  id: AtmosphereTintMode;
  label: string;
  swatch: string;
}> = [
  {
    id: 'fresnel',
    label: 'Fresnel',
    swatch: 'linear-gradient(135deg, #8b5cf6 0%, #22d3ee 42%, #ffffff 60%, #fb923c 82%, #f43f5e 100%)',
  },
  {
    id: 'cover',
    label: 'Portada',
    swatch: 'radial-gradient(circle at 35% 35%, #ffffff 0%, #94a3b8 55%, #0f172a 100%)',
  },
  {
    id: 'chrome',
    label: 'Cromo',
    swatch: 'linear-gradient(135deg, #090b10 0%, #cbd5e1 48%, #ffffff 56%, #334155 100%)',
  },
  {
    id: 'sapphire',
    label: 'Zafiro',
    swatch: 'linear-gradient(135deg, #1d4ed8 0%, #38bdf8 55%, #ffffff 100%)',
  },
  {
    id: 'gold',
    label: 'Oro',
    swatch: 'linear-gradient(135deg, #b45309 0%, #fbbf24 58%, #fffbeb 100%)',
  },
  {
    id: 'amethyst',
    label: 'Amatista',
    swatch: 'linear-gradient(135deg, #7e22ce 0%, #f472b6 58%, #ffffff 100%)',
  },
];

export const ATMOSPHERE_CONTRAST_MODES: ReadonlyArray<{
  id: AtmosphereContrastMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'balanced',
    label: 'Equilibrado',
    desc: 'Contraste armónico entre obsidiana y portada',
  },
  {
    id: 'high_contrast',
    label: 'Alto Contraste',
    desc: 'Obsidiana profunda + filo intenso para letras',
  },
  {
    id: 'soft_atmosphere',
    label: 'Atmósfera Suave',
    desc: 'Halo cromático difuminado tipo Apple Music',
  },
];

export const customAtmosphereService = {
  list(): CustomAtmospherePreset[] {
    return [...presets];
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  save(input: Omit<CustomAtmospherePreset, 'id' | 'createdAt'>): CustomAtmospherePreset {
    const cleanName = input.name.trim() || 'Mi Fondo Cáustico';
    const item: CustomAtmospherePreset = {
      id: `caustic_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName.slice(0, 32),
      template: input.template,
      blurPx: Math.max(0, Math.min(48, Math.round(input.blurPx))),
      speed: Math.max(0.25, Math.min(2.5, Number(input.speed) || 1)),
      intensity: Math.max(0.35, Math.min(1.8, Number(input.intensity) || 1)),
      coverMix: Math.max(0, Math.min(1, Number(input.coverMix) || 0.45)),
      tintMode: input.tintMode || 'fresnel',
      createdAt: Date.now(),
    };
    presets = [item, ...presets].slice(0, MAX_SAVED_PRESETS);
    persist();
    return item;
  },

  remove(id: string): void {
    presets = presets.filter((p) => p.id !== id);
    persist();
  },
};
