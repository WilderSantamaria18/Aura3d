/**
 * effectPresetsService — Presets de Efectos DSP guardables (inspirado en Square EffectPresets.kt).
 *
 * Guarda combinaciones nombradas de velocidad, preservación de tono (pitch), mezcla de reverb
 * y reducción vocal karaoke. Solo se persiste la biblioteca de presets (nunca el preset activo
 * al cerrar) para evitar que la app arranque alterada inesperadamente.
 */

export interface DspEffectPreset {
  id: string;
  name: string;
  speed: number;
  preservePitch: boolean;
  reverbMix: number; // 0..100
  karaokeDial: number; // 0..100
  builtIn?: boolean;
}

export const BUILT_IN_EFFECT_PRESETS: ReadonlyArray<DspEffectPreset> = [
  {
    id: 'original',
    name: 'Original',
    speed: 1.0,
    preservePitch: true,
    reverbMix: 0,
    karaokeDial: 0,
    builtIn: true,
  },
  {
    id: 'slowed_reverb',
    name: 'Slowed + Reverb',
    speed: 0.85,
    preservePitch: false,
    reverbMix: 55,
    karaokeDial: 0,
    builtIn: true,
  },
  {
    id: 'sped_up',
    name: 'Sped Up',
    speed: 1.25,
    preservePitch: false,
    reverbMix: 0,
    karaokeDial: 0,
    builtIn: true,
  },
  {
    id: 'vaporwave',
    name: 'Vaporwave',
    speed: 0.78,
    preservePitch: false,
    reverbMix: 72,
    karaokeDial: 0,
    builtIn: true,
  },
];

const STORAGE_KEY = 'aura3d_custom_dsp_presets_v1';
const SPEED_TOLERANCE = 0.015;
const MIX_TOLERANCE = 3;

function loadCustomPresets(): DspEffectPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is DspEffectPreset => Boolean(p && typeof p.id === 'string' && typeof p.name === 'string'))
      .map((p) => ({
        id: p.id,
        name: p.name.slice(0, 28),
        speed: typeof p.speed === 'number' ? Math.max(0.5, Math.min(2.0, p.speed)) : 1.0,
        preservePitch: Boolean(p.preservePitch),
        reverbMix: typeof p.reverbMix === 'number' ? Math.max(0, Math.min(100, p.reverbMix)) : 0,
        karaokeDial: typeof p.karaokeDial === 'number' ? Math.max(0, Math.min(100, p.karaokeDial)) : 0,
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

let customPresets: DspEffectPreset[] = loadCustomPresets();
const listeners = new Set<() => void>();

function persist() {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customPresets));
    } catch {
      /* ignorar */
    }
  }
  listeners.forEach((fn) => fn());
}

export function matchesEffectPreset(
  preset: DspEffectPreset,
  state: { speed: number; preservePitch: boolean; reverbMix: number; karaokeDial: number }
): boolean {
  return (
    Math.abs(preset.speed - state.speed) < SPEED_TOLERANCE &&
    preset.preservePitch === state.preservePitch &&
    Math.abs(preset.reverbMix - state.reverbMix) <= MIX_TOLERANCE &&
    Math.abs(preset.karaokeDial - state.karaokeDial) <= MIX_TOLERANCE
  );
}

export const effectPresetsService = {
  getAll(): DspEffectPreset[] {
    return [...BUILT_IN_EFFECT_PRESETS, ...customPresets];
  },

  getCustom(): DspEffectPreset[] {
    return [...customPresets];
  },

  save(input: {
    name: string;
    speed: number;
    preservePitch: boolean;
    reverbMix: number;
    karaokeDial: number;
  }): DspEffectPreset {
    const preset: DspEffectPreset = {
      id: `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: input.name.trim().slice(0, 28) || 'Mi Efecto',
      speed: Math.round(Math.max(0.5, Math.min(2.0, input.speed)) * 100) / 100,
      preservePitch: Boolean(input.preservePitch),
      reverbMix: Math.round(Math.max(0, Math.min(100, input.reverbMix))),
      karaokeDial: Math.round(Math.max(0, Math.min(100, input.karaokeDial))),
      builtIn: false,
    };
    customPresets = [...customPresets.slice(-19), preset];
    persist();
    return preset;
  },

  delete(id: string): void {
    const next = customPresets.filter((p) => p.id !== id);
    if (next.length === customPresets.length) return;
    customPresets = next;
    persist();
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
