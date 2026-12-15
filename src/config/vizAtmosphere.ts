import type { BackgroundAtmosphere, VisualizerMode } from '../types/audio';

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
 * Catálogo curado de Fondos Reactivos derivados 100 % de los colores de la portada activa.
 * Todos reaccionan tanto a audio local (FFT) como a YouTube y Spotify (pulso híbrido BPM).
 */
export const ATMOSPHERE_CATALOG: ReadonlyArray<AtmosphereCatalogItem> = [
  {
    id: 'none',
    label: 'Obsidiana Pura',
    shortLabel: 'Off',
    desc: 'Fondo limpio en negro #000000 sin capas extra',
    swatch: 'radial-gradient(circle at 50% 50%, #141824 0%, #000000 75%)',
  },
  {
    id: 'obsidian_caustic',
    label: 'Lóbulos Cáusticos',
    shortLabel: 'Lóbulos',
    desc: 'Escultura asimétrica de vidrio líquido negro con filo Fresnel dispersivo',
    swatch:
      'radial-gradient(ellipse 68% 64% at 24% 58%, #020204 0%, #020204 42%, rgba(255,138,48,0.88) 48%, rgba(56,214,255,0.85) 53%, rgba(139,92,246,0.58) 59%, #000000 72%)',
  },
  {
    id: 'aurora_veil',
    label: 'Pliegues Mercurio',
    shortLabel: 'Pliegues',
    desc: 'Láminas fluidas de vidrio negro en diagonal con aristas cáusticas',
    swatch:
      'linear-gradient(132deg, #000000 14%, #08090f 34%, rgba(139,92,246,0.75) 45%, rgba(34,211,238,0.88) 49%, rgba(255,255,255,0.9) 52%, rgba(251,146,60,0.82) 56%, #020204 66%, #000000 88%)',
  },
  {
    id: 'light_beams',
    label: 'Columnas Obsidiana',
    shortLabel: 'Columnas',
    desc: 'Prismas verticales de cristal negro refractando luz Fresnel y portada',
    swatch:
      'repeating-linear-gradient(90deg, #000000 0px, #04050a 5px, rgba(34,211,238,0.78) 6px, rgba(251,146,60,0.72) 7px, #000000 10px)',
  },
  {
    id: 'minimal_wave',
    label: 'Horizonte Cáustico',
    shortLabel: 'Horizonte',
    desc: 'Menisco líquido de obsidiana con cresta Fresnel y reflejo oscuro',
    swatch:
      'linear-gradient(180deg, #000000 28%, rgba(139,92,246,0.68) 45%, rgba(34,211,238,0.86) 49%, rgba(255,255,255,0.92) 51%, rgba(251,146,60,0.82) 54%, #020204 64%, #000000 86%)',
  },
  {
    id: 'quantum_waves',
    label: 'Anillos de Cristal',
    shortLabel: 'Anillos',
    desc: 'Ondas concéntricas de vidrio fundido negro pulsando con el bajo',
    swatch:
      'radial-gradient(circle at 50% 50%, #000000 24%, rgba(251,146,60,0.85) 31%, rgba(34,211,238,0.82) 36%, #020204 44%, rgba(139,92,246,0.7) 58%, #000000 74%)',
  },
  {
    id: 'stardust_drift',
    label: 'Eclipse Cáustico',
    shortLabel: 'Eclipse',
    desc: 'Disco de obsidiana asimétrico con corona Fresnel y color de portada',
    swatch:
      'radial-gradient(circle at 26% 52%, #000000 0%, #000000 32%, rgba(255,255,255,0.9) 37%, rgba(251,146,60,0.85) 42%, rgba(34,211,238,0.78) 48%, rgba(139,92,246,0.5) 56%, #000000 74%)',
  },
  {
    id: 'caustic_vortex',
    label: 'Vórtice Cáustico',
    shortLabel: 'Vórtice',
    desc: 'Espiral de vidrio líquido negro con brazos Fresnel girando con el ritmo',
    swatch:
      'conic-gradient(from 25deg at 50% 50%, #000000 0deg, rgba(139,92,246,0.82) 48deg, rgba(34,211,238,0.9) 62deg, #ffffff 70deg, rgba(251,146,60,0.82) 82deg, #000000 115deg, #000000 190deg, rgba(34,211,238,0.85) 245deg, #ffffff 256deg, rgba(244,63,94,0.75) 270deg, #000000 310deg, #000000 360deg)',
  },
  {
    id: 'caustic_prism_arc',
    label: 'Arco Prismático',
    shortLabel: 'Arco',
    desc: 'Cúpula monumental de cristal obsidiana refractando luz en arco superior',
    swatch:
      'radial-gradient(ellipse 110% 80% at 50% 108%, #000000 42%, rgba(251,146,60,0.86) 54%, #ffffff 59%, rgba(34,211,238,0.88) 64%, rgba(139,92,246,0.6) 72%, #000000 84%)',
  },
  {
    id: 'caustic_shards',
    label: 'Facetas Obsidiana',
    shortLabel: 'Facetas',
    desc: 'Polígonos de vidrio volcánico oscuro con filos Fresnel en sus aristas',
    swatch:
      'linear-gradient(118deg, #000000 22%, rgba(34,211,238,0.85) 36%, #04050a 40%, #000000 58%, rgba(251,146,60,0.88) 68%, #ffffff 71%, rgba(139,92,246,0.72) 76%, #000000 84%)',
  },
  {
    id: 'caustic_mercury_drops',
    label: 'Gotas Mercurio',
    shortLabel: 'Gotas',
    desc: 'Esferas orgánicas de vidrio fundido flotando sobre obsidiana pura',
    swatch:
      'radial-gradient(circle at 30% 34%, #020205 16%, rgba(34,211,238,0.88) 23%, transparent 30%), radial-gradient(circle at 70% 66%, #020205 18%, rgba(251,146,60,0.88) 25%, rgba(139,92,246,0.6) 32%, #000000 55%)',
  },
  {
    id: 'caustic_ribbon_helix',
    label: 'Hélice Líquida',
    shortLabel: 'Hélice',
    desc: 'Doble cinta entrelazada de vidrio negro con dispersión cruzada',
    swatch:
      'linear-gradient(150deg, #000000 18%, rgba(139,92,246,0.8) 34%, #ffffff 39%, rgba(34,211,238,0.88) 44%, #020204 52%, rgba(251,146,60,0.85) 64%, rgba(244,63,94,0.7) 70%, #000000 84%)',
  },
  {
    id: 'caustic_cauldron',
    label: 'Cráter Lunar',
    shortLabel: 'Cráter',
    desc: 'Concavidad de obsidiana profunda con halo Fresnel interior reactivo',
    swatch:
      'radial-gradient(circle at 50% 50%, #000000 42%, rgba(139,92,246,0.75) 56%, rgba(34,211,238,0.9) 62%, #ffffff 67%, rgba(251,146,60,0.84) 73%, #000000 86%)',
  },
  {
    id: 'caustic_curtain',
    label: 'Velo de Cristal',
    shortLabel: 'Velo',
    desc: 'Cortina ondulante de vidrio líquido negro cayendo con luz dispersiva',
    swatch:
      'linear-gradient(180deg, rgba(34,211,238,0.82) 0%, #ffffff 10%, rgba(251,146,60,0.75) 20%, #04050a 42%, rgba(139,92,246,0.55) 62%, #000000 84%)',
  },
  {
    id: 'caustic_lens_flare',
    label: 'Lente Anamórfica',
    shortLabel: 'Lente',
    desc: 'Haz óptico horizontal y elipse de cristal obsidiana estilo cine',
    swatch:
      'radial-gradient(ellipse 95% 24% at 50% 50%, #ffffff 0%, rgba(34,211,238,0.85) 28%, rgba(251,146,60,0.72) 52%, #000000 82%)',
  },
  {
    id: 'caustic_ripple_grid',
    label: 'Malla Líquida',
    shortLabel: 'Malla',
    desc: 'Curvas topográficas fluidas de obsidiana deformadas por los graves',
    swatch:
      'repeating-linear-gradient(162deg, #000000 0px, #04050a 6px, rgba(34,211,238,0.76) 7px, rgba(251,146,60,0.68) 8px, #000000 12px)',
  },
  {
    id: 'caustic_twin_moons',
    label: 'Eclipses Gemelos',
    shortLabel: 'Gemelos',
    desc: 'Dos discos de vidrio obsidiana orbitando en diagonal con coronas Fresnel',
    swatch:
      'radial-gradient(circle at 28% 36%, #000000 18%, rgba(34,211,238,0.88) 25%, transparent 36%), radial-gradient(circle at 72% 66%, #000000 18%, rgba(251,146,60,0.88) 25%, rgba(139,92,246,0.62) 34%, #000000 62%)',
  },
];

/** Genera una miniatura en vivo combinando el vidrio cáustico con el color real de la portada actual. */
export function getDynamicAtmosphereSwatch(
  id: BackgroundAtmosphere,
  primary: string,
  secondary: string
): string {
  const p = primary || '#38bdf8';
  const s = secondary || '#8b5cf6';
  switch (id) {
    case 'none':
      return 'radial-gradient(circle at 50% 50%, #141824 0%, #000000 75%)';
    case 'obsidian_caustic':
      return `radial-gradient(ellipse 68% 64% at 24% 58%, #020204 0%, #020204 40%, rgba(255,142,54,0.88) 47%, rgba(56,216,255,0.84) 53%, ${p}88 60%, #000000 75%)`;
    case 'aurora_veil':
      return `linear-gradient(132deg, #000000 12%, #06070c 34%, ${s}aa 44%, rgba(34,211,238,0.86) 49%, rgba(255,255,255,0.9) 52%, rgba(251,146,60,0.82) 56%, #020204 66%, #000000 88%)`;
    case 'light_beams':
      return `repeating-linear-gradient(90deg, #000000 0px, #04050a 5px, ${p}cc 6px, rgba(251,146,60,0.75) 7px, #000000 10px)`;
    case 'minimal_wave':
      return `linear-gradient(180deg, #000000 28%, ${s}aa 45%, rgba(34,211,238,0.88) 49%, rgba(255,255,255,0.94) 51%, rgba(251,146,60,0.82) 54%, #020204 64%, #000000 86%)`;
    case 'quantum_waves':
      return `radial-gradient(circle at 50% 50%, #000000 22%, rgba(251,146,60,0.85) 30%, rgba(34,211,238,0.84) 36%, #020204 44%, ${p}aa 58%, #000000 74%)`;
    case 'stardust_drift':
      return `radial-gradient(circle at 26% 52%, #000000 0%, #000000 30%, rgba(255,255,255,0.92) 36%, rgba(251,146,60,0.86) 42%, ${p}bb 50%, #000000 74%)`;
    case 'caustic_vortex':
      return `conic-gradient(from 25deg at 50% 50%, #000000 0deg, ${s}cc 48deg, rgba(34,211,238,0.9) 62deg, #ffffff 70deg, rgba(251,146,60,0.82) 82deg, #000000 115deg, #000000 190deg, ${p}cc 245deg, #ffffff 256deg, #000000 310deg, #000000 360deg)`;
    case 'caustic_prism_arc':
      return `radial-gradient(ellipse 110% 80% at 50% 108%, #000000 42%, rgba(251,146,60,0.86) 54%, #ffffff 59%, ${p}dd 65%, #000000 84%)`;
    case 'caustic_shards':
      return `linear-gradient(118deg, #000000 22%, ${p}cc 36%, #04050a 40%, #000000 58%, rgba(251,146,60,0.88) 68%, #ffffff 71%, ${s}aa 76%, #000000 84%)`;
    case 'caustic_mercury_drops':
      return `radial-gradient(circle at 30% 34%, #020205 16%, ${p}dd 23%, transparent 32%), radial-gradient(circle at 70% 66%, #020205 18%, rgba(251,146,60,0.88) 25%, ${s}99 34%, #000000 58%)`;
    case 'caustic_ribbon_helix':
      return `linear-gradient(150deg, #000000 18%, ${s}cc 34%, #ffffff 39%, rgba(34,211,238,0.88) 44%, #020204 52%, ${p}cc 64%, #000000 84%)`;
    case 'caustic_cauldron':
      return `radial-gradient(circle at 50% 50%, #000000 42%, ${s}bb 56%, rgba(34,211,238,0.9) 62%, #ffffff 67%, ${p}cc 73%, #000000 86%)`;
    case 'caustic_curtain':
      return `linear-gradient(180deg, ${p}cc 0%, #ffffff 10%, rgba(251,146,60,0.75) 20%, #04050a 42%, ${s}99 62%, #000000 84%)`;
    case 'caustic_lens_flare':
      return `radial-gradient(ellipse 95% 24% at 50% 50%, #ffffff 0%, ${p}dd 28%, rgba(251,146,60,0.72) 52%, #000000 82%)`;
    case 'caustic_ripple_grid':
      return `repeating-linear-gradient(162deg, #000000 0px, #04050a 6px, ${p}cc 7px, rgba(251,146,60,0.68) 8px, #000000 12px)`;
    case 'caustic_twin_moons':
      return `radial-gradient(circle at 28% 36%, #000000 18%, ${p}dd 25%, transparent 36%), radial-gradient(circle at 72% 66%, #000000 18%, rgba(251,146,60,0.88) 25%, ${s}99 34%, #000000 62%)`;
    default:
      return `radial-gradient(circle at 30% 40%, ${p}aa 0%, #000000 80%)`;
  }
}

const ALL_CAUSTIC_IDS: Exclude<BackgroundAtmosphere, 'none'>[] = [
  'obsidian_caustic',
  'aurora_veil',
  'light_beams',
  'minimal_wave',
  'quantum_waves',
  'stardust_drift',
  'caustic_vortex',
  'caustic_prism_arc',
  'caustic_shards',
  'caustic_mercury_drops',
  'caustic_ribbon_helix',
  'caustic_cauldron',
  'caustic_curtain',
  'caustic_lens_flare',
  'caustic_ripple_grid',
  'caustic_twin_moons',
];

export const ATMOSPHERE_POLICY: Partial<Record<VisualizerMode, AtmospherePolicy>> = {
  blob: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: 'Fondos reactivos difuminados derivados de la portada detrás de Rainbow Void.',
  },
  lyrics_stage: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: 'Fondos reactivos difuminados compatibles con Letras Líquidas.',
  },
  liquid_glass: {
    dust: false,
    recommended: ALL_CAUSTIC_IDS,
    note: 'Fondos reactivos difuminados detrás de Cristal Líquido.',
  },
};

export const ATMOSPHERE_LABELS: Record<BackgroundAtmosphere, string> = {
  none: 'Obsidiana Pura',
  obsidian_caustic: 'Lóbulos Cáusticos',
  minimal_wave: 'Horizonte Cáustico',
  aurora_veil: 'Pliegues Mercurio',
  light_beams: 'Columnas Obsidiana',
  quantum_waves: 'Anillos de Cristal',
  stardust_drift: 'Eclipse Cáustico',
  caustic_vortex: 'Vórtice Cáustico',
  caustic_prism_arc: 'Arco Prismático',
  caustic_shards: 'Facetas Obsidiana',
  caustic_mercury_drops: 'Gotas Mercurio',
  caustic_ribbon_helix: 'Hélice Líquida',
  caustic_cauldron: 'Cráter Lunar',
  caustic_curtain: 'Velo de Cristal',
  caustic_lens_flare: 'Lente Anamórfica',
  caustic_ripple_grid: 'Malla Líquida',
  caustic_twin_moons: 'Eclipses Gemelos',
  // Compatibilidad con claves heredadas
  sunset: 'Pliegues Mercurio',
  rain: 'Columnas Obsidiana',
  stars: 'Eclipse Cáustico',
  radial_burst: 'Resonancia',
  sand: 'Horizonte Líquido',
};

export function getAtmosphereMeta(id: BackgroundAtmosphere): AtmosphereCatalogItem {
  return (
    ATMOSPHERE_CATALOG.find((item) => item.id === id) ||
    ATMOSPHERE_CATALOG[1]
  );
}

/** Compatibilidad con AmbientGlow: polvo flotante desactivado por defecto en todos los visualizadores. */
export function ambientDustEnabled(mode: VisualizerMode): boolean {
  return Boolean(ATMOSPHERE_POLICY[mode]?.dust);
}
