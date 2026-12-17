import type { BackgroundAtmosphere, VisualizerMode } from '../types/audio';
import { CAUSTIC_SCENES, CAUSTIC_SCENE_MAP } from './causticScenes';

export interface AtmospherePolicy {
  dust: boolean;
  recommended: Exclude<BackgroundAtmosphere, 'none'>[];
  note: string;
}

export interface AtmosphereCatalogItem {
  id: BackgroundAtmosphere;
  label: string;
  shortLabel: string;
  desc: string;
  swatch: string;
}

/**
 * Catálogo de 30 Fondos Reactivos escultóricos de Obsidiana Cáustica (sin líneas ni rayas planas)
 * + Obsidiana Pura (`none`). Reaccionan a audio local (FFT) y YouTube/Spotify (pulso BPM).
 */
export const ATMOSPHERE_CATALOG: ReadonlyArray<AtmosphereCatalogItem> = [
  {
    id: 'none',
    label: 'Obsidiana Pura',
    shortLabel: 'Off',
    desc: 'Fondo limpio en negro #000000 sin capas extra',
    swatch: 'radial-gradient(circle at 50% 50%, #141824 0%, #000000 75%)',
  },
  ...CAUSTIC_SCENES.map((s) => ({
    id: s.id as BackgroundAtmosphere,
    label: s.label,
    shortLabel: s.shortLabel,
    desc: s.desc,
    swatch: s.swatch,
  })),
];

/** Genera una miniatura en vivo combinando la escultura cáustica con los colores reales de la portada. */
export function getDynamicAtmosphereSwatch(
  id: BackgroundAtmosphere,
  primary: string,
  secondary: string
): string {
  if (id === 'none') {
    return 'radial-gradient(circle at 50% 50%, #141824 0%, #000000 75%)';
  }
  const p = primary || '#38bdf8';
  const s = secondary || '#8b5cf6';
  const livePrimary = `var(--chameleon-primary, ${p})`;
  const liveAccent = `var(--chameleon-accent, ${s})`;
  const scene = CAUSTIC_SCENE_MAP.get(id);
  if (scene) {
    // Tiñe dinámicamente la silueta de cada escultura con la portada activa manteniendo su geometría
    const tinted = scene.swatch
      .replace(/rgba\(34,\s*211,\s*238,\s*[\d.]+\)|rgba\(56,\s*214,\s*255,\s*[\d.]+\)/g, `color-mix(in srgb, ${livePrimary} 88%, white 12%)`)
      .replace(/rgba\(251,\s*146,\s*60,\s*[\d.]+\)|rgba\(255,\s*138,\s*48,\s*[\d.]+\)/g, `color-mix(in srgb, ${liveAccent} 84%, ${livePrimary} 16%)`)
      .replace(/rgba\(139,\s*92,\s*246,\s*[\d.]+\)/g, `color-mix(in srgb, ${livePrimary} 55%, ${liveAccent} 45%)`);
    return `radial-gradient(circle at 28% 28%, color-mix(in srgb, ${livePrimary} 30%, transparent) 0%, transparent 66%), ${tinted}`;
  }
  return `radial-gradient(ellipse 68% 64% at 24% 58%, #020204 0%, #020204 42%, ${liveAccent} 48%, ${livePrimary} 55%, #000000 74%)`;
}

const ALL_CAUSTIC_IDS: Exclude<BackgroundAtmosphere, 'none'>[] = CAUSTIC_SCENES.map((s) => s.id);

export const ATMOSPHERE_POLICY: Partial<Record<VisualizerMode, AtmospherePolicy>> = {
  blob: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: '30 esculturas reactivas de Obsidiana Cáustica detrás de Rainbow Void.',
  },
  lyrics_stage: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: '30 esculturas reactivas compatibles con Letras Líquidas.',
  },
  liquid_glass: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: '30 esculturas reactivas detrás de Cristal Líquido.',
  },
};

export const ATMOSPHERE_LABELS: Partial<Record<BackgroundAtmosphere, string>> = {
  none: 'Obsidiana Pura',
  ...Object.fromEntries(CAUSTIC_SCENES.map((s) => [s.id, s.label])),
  // Compatibilidad con claves heredadas (migradas a esculturas sin líneas)
  aurora_veil: 'Lóbulos Cáusticos',
  light_beams: 'Facetas Volcánicas',
  minimal_wave: 'Cúpula Obsidiana',
  quantum_waves: 'Núcleo Nebular',
  sunset: 'Lóbulos Cáusticos',
  rain: 'Gotas Mercurio',
  stars: 'Eclipse Cáustico',
  sand: 'Piedras Zen',
  radial_burst: 'Corona Solar',
};

export function getAtmosphereMeta(id: BackgroundAtmosphere | undefined): AtmosphereCatalogItem {
  const found = ATMOSPHERE_CATALOG.find((a) => a.id === id);
  if (found) return found;
  return ATMOSPHERE_CATALOG[0];
}

export function ambientDustEnabled(mode: VisualizerMode): boolean {
  return ATMOSPHERE_POLICY[mode]?.dust ?? false;
}
