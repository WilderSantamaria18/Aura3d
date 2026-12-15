import type { BackgroundAtmosphere } from '../types/audio';

export interface CausticLobeSpec {
  x: number;
  y: number;
  rx: number;
  ry: number;
  orbitX?: number;
  orbitY?: number;
  speed?: number;
  seed: number;
  h1?: number;
  h2?: number;
  deform?: number;
}

export interface CausticCutoutSpec {
  x: number;
  y: number;
  r: number;
  orbitX?: number;
  orbitY?: number;
  speed?: number;
}

export interface CausticFacetSpec {
  x: number;
  y: number;
  r: number;
  sides: number;
  rotSpeed: number;
  rotOffset?: number;
}

export interface CausticSceneSpec {
  id: Exclude<BackgroundAtmosphere, 'none'>;
  label: string;
  shortLabel: string;
  desc: string;
  swatch: string;
  lobes?: CausticLobeSpec[];
  cutouts?: CausticCutoutSpec[];
  facets?: CausticFacetSpec[];
}

/**
 * 30 esculturas volumétricas de vidrio líquido negro (Obsidiana Cáustica).
 * Cero líneas ni rayas planas: todas usan cuerpos orgánicos oscuros, gemas facetadas
 * o eclipses con dispersión Fresnel localizada en sus bordes curvos.
 */
export const CAUSTIC_SCENES: ReadonlyArray<CausticSceneSpec> = [
  {
    id: 'obsidian_caustic',
    label: 'Lóbulos Cáusticos',
    shortLabel: 'Lóbulos',
    desc: 'Escultura asimétrica izquierda de vidrio líquido negro con filo Fresnel',
    swatch:
      'radial-gradient(ellipse 68% 64% at 24% 58%, #020204 0%, #020204 42%, rgba(255,138,48,0.88) 48%, rgba(56,214,255,0.85) 53%, rgba(139,92,246,0.58) 59%, #000000 72%)',
    lobes: [
      { x: 0.20, y: 0.42, rx: 0.36, ry: 0.44, orbitX: 0.03, orbitY: 0.04, speed: 0.24, seed: 0.4 },
      { x: 0.31, y: 0.68, rx: 0.24, ry: 0.28, orbitX: 0.03, orbitY: 0.03, speed: 0.28, seed: 2.1 },
      { x: 0.14, y: 0.66, rx: 0.15, ry: 0.17, orbitX: 0.025, orbitY: 0.03, speed: 0.31, seed: 4.2 },
    ],
  },
  {
    id: 'stardust_drift',
    label: 'Eclipse Cáustico',
    shortLabel: 'Eclipse',
    desc: 'Disco de obsidiana asimétrico con media luna Fresnel afilada',
    swatch:
      'radial-gradient(circle at 26% 52%, #000000 0%, #000000 32%, rgba(255,255,255,0.9) 37%, rgba(251,146,60,0.85) 42%, rgba(34,211,238,0.78) 48%, #000000 74%)',
    lobes: [{ x: 0.28, y: 0.50, rx: 0.40, ry: 0.42, orbitX: 0.04, orbitY: 0.04, speed: 0.24, seed: 1.2, deform: 0.5 }],
    cutouts: [{ x: 0.37, y: 0.50, r: 0.34, orbitX: 0.04, orbitY: 0.04, speed: 0.24 }],
  },
  {
    id: 'caustic_prism_arc',
    label: 'Cúpula Obsidiana',
    shortLabel: 'Cúpula',
    desc: 'Gran domo inferior de cristal negro refractando luz en arco',
    swatch:
      'radial-gradient(ellipse 110% 80% at 50% 108%, #000000 42%, rgba(251,146,60,0.86) 54%, #ffffff 59%, rgba(34,211,238,0.88) 64%, #000000 84%)',
    lobes: [{ x: 0.50, y: 1.12, rx: 0.72, ry: 0.76, orbitX: 0.02, orbitY: 0.02, speed: 0.20, seed: 0.8, deform: 0.45 }],
  },
  {
    id: 'caustic_shards',
    label: 'Facetas Volcánicas',
    shortLabel: 'Facetas',
    desc: 'Polígonos de obsidiana tallada con filos Fresnel en sus aristas',
    swatch:
      'linear-gradient(118deg, #000000 22%, rgba(34,211,238,0.85) 36%, #04050a 40%, #000000 58%, rgba(251,146,60,0.88) 68%, #ffffff 71%, #000000 84%)',
    facets: [
      { x: 0.22, y: 0.36, r: 0.34, sides: 5, rotSpeed: 0.16, rotOffset: 0 },
      { x: 0.76, y: 0.64, r: 0.30, sides: 6, rotSpeed: -0.14, rotOffset: 1.1 },
      { x: 0.42, y: 0.76, r: 0.22, sides: 4, rotSpeed: 0.20, rotOffset: 2.2 },
    ],
  },
  {
    id: 'caustic_mercury_drops',
    label: 'Gotas Mercurio',
    shortLabel: 'Gotas',
    desc: 'Esferas orgánicas de vidrio fundido flotando sobre negro puro',
    swatch:
      'radial-gradient(circle at 30% 34%, #020205 16%, rgba(34,211,238,0.88) 23%, transparent 30%), radial-gradient(circle at 70% 66%, #020205 18%, rgba(251,146,60,0.88) 25%, #000000 55%)',
    lobes: [
      { x: 0.22, y: 0.34, rx: 0.19, ry: 0.21, orbitX: 0.045, orbitY: 0.04, speed: 0.30, seed: 0.5 },
      { x: 0.74, y: 0.28, rx: 0.14, ry: 0.15, orbitX: -0.04, orbitY: 0.04, speed: 0.34, seed: 1.7 },
      { x: 0.66, y: 0.70, rx: 0.22, ry: 0.24, orbitX: 0.035, orbitY: -0.04, speed: 0.26, seed: 2.9 },
      { x: 0.28, y: 0.76, rx: 0.12, ry: 0.13, orbitX: -0.03, orbitY: -0.03, speed: 0.38, seed: 4.1 },
    ],
  },
  {
    id: 'caustic_cauldron',
    label: 'Cráter Lunar',
    shortLabel: 'Cráter',
    desc: 'Concavidad oscura de obsidiana con halo Fresnel interior',
    swatch:
      'radial-gradient(circle at 50% 50%, #000000 42%, rgba(139,92,246,0.75) 56%, rgba(34,211,238,0.9) 62%, #ffffff 67%, rgba(251,146,60,0.84) 73%, #000000 86%)',
    lobes: [{ x: 0.50, y: 0.50, rx: 0.48, ry: 0.45, orbitX: 0.015, orbitY: 0.015, speed: 0.22, seed: 2.4, deform: 0.65 }],
    cutouts: [{ x: 0.50, y: 0.50, r: 0.36, orbitX: 0.015, orbitY: 0.015, speed: 0.22 }],
  },
  {
    id: 'caustic_twin_moons',
    label: 'Eclipses Gemelos',
    shortLabel: 'Gemelos',
    desc: 'Dos discos de obsidiana orbitando en diagonal con coronas Fresnel',
    swatch:
      'radial-gradient(circle at 28% 36%, #000000 18%, rgba(34,211,238,0.88) 25%, transparent 36%), radial-gradient(circle at 72% 66%, #000000 18%, rgba(251,146,60,0.88) 25%, #000000 62%)',
    lobes: [
      { x: 0.28, y: 0.36, rx: 0.30, ry: 0.31, orbitX: 0.05, orbitY: 0.05, speed: 0.26, seed: 1.0, deform: 0.5 },
      { x: 0.72, y: 0.64, rx: 0.25, ry: 0.26, orbitX: -0.05, orbitY: -0.05, speed: 0.26, seed: 3.6, deform: 0.5 },
    ],
  },
  {
    id: 'caustic_trefoil',
    label: 'Trébol Líquido',
    shortLabel: 'Trébol',
    desc: 'Tres lóbulos de vidrio negro fusionados en simetría orgánica',
    swatch:
      'radial-gradient(circle at 50% 34%, #020205 16%, rgba(34,211,238,0.88) 24%, transparent 34%), radial-gradient(circle at 34% 64%, #020205 16%, rgba(251,146,60,0.85) 24%, transparent 34%), radial-gradient(circle at 66% 64%, #020205 16%, rgba(139,92,246,0.8) 24%, #000000 58%)',
    lobes: [
      { x: 0.50, y: 0.32, rx: 0.24, ry: 0.24, orbitX: 0.025, orbitY: 0.025, speed: 0.28, seed: 0.3, h1: 3, h2: 2 },
      { x: 0.35, y: 0.62, rx: 0.24, ry: 0.24, orbitX: -0.025, orbitY: 0.02, speed: 0.28, seed: 2.3, h1: 3, h2: 2 },
      { x: 0.65, y: 0.62, rx: 0.24, ry: 0.24, orbitX: 0.02, orbitY: -0.025, speed: 0.28, seed: 4.3, h1: 3, h2: 2 },
    ],
  },
  {
    id: 'caustic_infinity',
    label: 'Infinito Fluido',
    shortLabel: 'Infinito',
    desc: 'Dos volúmenes entrelazados en figura ocho de vidrio fundido',
    swatch:
      'radial-gradient(circle at 34% 50%, #020205 20%, rgba(34,211,238,0.88) 27%, transparent 38%), radial-gradient(circle at 66% 50%, #020205 20%, rgba(251,146,60,0.88) 27%, #000000 58%)',
    lobes: [
      { x: 0.33, y: 0.50, rx: 0.28, ry: 0.30, orbitX: 0.03, orbitY: 0.04, speed: 0.30, seed: 0.9 },
      { x: 0.67, y: 0.50, rx: 0.28, ry: 0.30, orbitX: -0.03, orbitY: -0.04, speed: 0.30, seed: 3.1 },
    ],
  },
  {
    id: 'caustic_pearl_cluster',
    label: 'Perlas Negras',
    shortLabel: 'Perlas',
    desc: 'Racimo escultórico de perlas de obsidiana con reflejos curvos',
    swatch:
      'radial-gradient(circle at 26% 62%, #020205 18%, rgba(251,146,60,0.88) 25%, transparent 34%), radial-gradient(circle at 46% 42%, #020205 14%, rgba(34,211,238,0.88) 21%, #000000 54%)',
    lobes: [
      { x: 0.22, y: 0.62, rx: 0.22, ry: 0.22, orbitX: 0.02, orbitY: 0.03, speed: 0.24, seed: 0.2, deform: 0.45 },
      { x: 0.36, y: 0.44, rx: 0.16, ry: 0.16, orbitX: 0.03, orbitY: -0.02, speed: 0.30, seed: 1.6, deform: 0.45 },
      { x: 0.44, y: 0.70, rx: 0.14, ry: 0.14, orbitX: -0.02, orbitY: 0.03, speed: 0.34, seed: 2.8, deform: 0.45 },
      { x: 0.16, y: 0.36, rx: 0.11, ry: 0.11, orbitX: 0.02, orbitY: 0.02, speed: 0.38, seed: 4.5, deform: 0.45 },
      { x: 0.32, y: 0.26, rx: 0.09, ry: 0.09, orbitX: -0.02, orbitY: -0.02, speed: 0.42, seed: 5.7, deform: 0.45 },
    ],
  },
  {
    id: 'caustic_solar_corona',
    label: 'Corona Solar',
    shortLabel: 'Corona',
    desc: 'Gran disco central en eclipse total con borde Fresnel vivo',
    swatch:
      'radial-gradient(circle at 50% 50%, #000000 32%, rgba(255,255,255,0.92) 39%, rgba(251,146,60,0.88) 45%, rgba(34,211,238,0.82) 52%, #000000 72%)',
    lobes: [{ x: 0.50, y: 0.50, rx: 0.38, ry: 0.38, orbitX: 0.01, orbitY: 0.01, speed: 0.20, seed: 1.5, h1: 4, h2: 6, deform: 0.6 }],
    cutouts: [{ x: 0.50, y: 0.50, r: 0.31 }],
  },
  {
    id: 'caustic_zen_stones',
    label: 'Piedras Zen',
    shortLabel: 'Zen',
    desc: 'Tres cantos rodados de vidrio líquido equilibrados en calma',
    swatch:
      'radial-gradient(ellipse 48% 24% at 50% 72%, #020205 42%, rgba(34,211,238,0.85) 56%, transparent 72%), radial-gradient(ellipse 34% 20% at 50% 46%, #020205 42%, rgba(251,146,60,0.85) 58%, #000000 84%)',
    lobes: [
      { x: 0.50, y: 0.74, rx: 0.34, ry: 0.16, orbitX: 0.015, orbitY: 0.01, speed: 0.20, seed: 0.6, deform: 0.4 },
      { x: 0.50, y: 0.50, rx: 0.24, ry: 0.13, orbitX: -0.018, orbitY: 0.012, speed: 0.24, seed: 2.0, deform: 0.4 },
      { x: 0.50, y: 0.31, rx: 0.15, ry: 0.10, orbitX: 0.02, orbitY: 0.015, speed: 0.28, seed: 3.4, deform: 0.4 },
    ],
  },
  {
    id: 'caustic_crystal_lotus',
    label: 'Loto de Cristal',
    shortLabel: 'Loto',
    desc: 'Pétalos orgánicos de obsidiana abiertos en floración prismática',
    swatch:
      'radial-gradient(circle at 50% 54%, #020205 18%, rgba(139,92,246,0.82) 32%, rgba(34,211,238,0.88) 44%, rgba(251,146,60,0.8) 56%, #000000 76%)',
    lobes: [
      { x: 0.50, y: 0.52, rx: 0.40, ry: 0.40, speed: 0.22, seed: 0.7, h1: 5, h2: 5, deform: 1.15 },
      { x: 0.50, y: 0.52, rx: 0.25, ry: 0.25, speed: -0.26, seed: 2.7, h1: 5, h2: 3, deform: 0.95 },
    ],
  },
  {
    id: 'caustic_crescent_arch',
    label: 'Bóveda Nocturna',
    shortLabel: 'Bóveda',
    desc: 'Gran cúpula superior de vidrio oscuro cayendo con filo prismático',
    swatch:
      'radial-gradient(ellipse 110% 80% at 50% -8%, #000000 42%, rgba(34,211,238,0.88) 54%, #ffffff 59%, rgba(251,146,60,0.84) 64%, #000000 84%)',
    lobes: [{ x: 0.50, y: -0.12, rx: 0.72, ry: 0.74, orbitX: 0.02, orbitY: 0.02, speed: 0.20, seed: 1.9, deform: 0.45 }],
  },
  {
    id: 'caustic_teardrop',
    label: 'Lágrima Fundida',
    shortLabel: 'Lágrima',
    desc: 'Gota vertical alargada de vidrio líquido en suspensión',
    swatch:
      'radial-gradient(ellipse 36% 62% at 50% 52%, #020205 40%, rgba(251,146,60,0.88) 52%, rgba(34,211,238,0.86) 60%, #000000 78%)',
    lobes: [
      { x: 0.50, y: 0.56, rx: 0.26, ry: 0.42, orbitX: 0.02, orbitY: 0.03, speed: 0.26, seed: 1.1, h1: 1, h2: 2, deform: 0.85 },
      { x: 0.50, y: 0.22, rx: 0.09, ry: 0.12, orbitX: 0.015, orbitY: 0.04, speed: 0.34, seed: 3.3, deform: 0.5 },
    ],
  },
  {
    id: 'caustic_butterfly',
    label: 'Alas de Obsidiana',
    shortLabel: 'Alas',
    desc: 'Dos grandes lóbulos simétricos abiertos en contraste OLED',
    swatch:
      'radial-gradient(ellipse 42% 62% at 22% 50%, #020205 34%, rgba(34,211,238,0.86) 46%, transparent 60%), radial-gradient(ellipse 42% 62% at 78% 50%, #020205 34%, rgba(251,146,60,0.86) 46%, #000000 72%)',
    lobes: [
      { x: 0.18, y: 0.48, rx: 0.32, ry: 0.46, orbitX: 0.025, orbitY: 0.03, speed: 0.24, seed: 0.5 },
      { x: 0.82, y: 0.48, rx: 0.32, ry: 0.46, orbitX: -0.025, orbitY: 0.03, speed: 0.24, seed: 3.64 },
    ],
  },
  {
    id: 'caustic_orbital_trio',
    label: 'Trío Orbital',
    shortLabel: 'Órbita',
    desc: 'Tres esferas de vidrio obsidiana girando en triángulo suave',
    swatch:
      'radial-gradient(circle at 26% 32%, #020205 14%, rgba(34,211,238,0.88) 22%, transparent 32%), radial-gradient(circle at 74% 34%, #020205 14%, rgba(251,146,60,0.88) 22%, transparent 32%), radial-gradient(circle at 50% 74%, #020205 16%, rgba(139,92,246,0.84) 24%, #000000 56%)',
    lobes: [
      { x: 0.26, y: 0.32, rx: 0.18, ry: 0.18, orbitX: 0.05, orbitY: 0.04, speed: 0.32, seed: 0.4, deform: 0.45 },
      { x: 0.74, y: 0.34, rx: 0.16, ry: 0.16, orbitX: -0.04, orbitY: 0.05, speed: 0.28, seed: 2.5, deform: 0.45 },
      { x: 0.50, y: 0.74, rx: 0.21, ry: 0.21, orbitX: 0.04, orbitY: -0.04, speed: 0.24, seed: 4.6, deform: 0.45 },
    ],
  },
  {
    id: 'caustic_diamond_cut',
    label: 'Diamante Negro',
    shortLabel: 'Diamante',
    desc: 'Rombo central de vidrio tallado con núcleo geométrico interno',
    swatch:
      'conic-gradient(from 45deg at 50% 50%, #020205 0deg, rgba(34,211,238,0.86) 85deg, #020205 110deg, rgba(251,146,60,0.86) 265deg, #000000 300deg, #020205 360deg)',
    facets: [
      { x: 0.50, y: 0.50, r: 0.44, sides: 4, rotSpeed: 0.10, rotOffset: Math.PI / 4 },
      { x: 0.50, y: 0.50, r: 0.26, sides: 4, rotSpeed: -0.14, rotOffset: 0 },
    ],
  },
  {
    id: 'caustic_coral_bloom',
    label: 'Coral Líquido',
    shortLabel: 'Coral',
    desc: 'Brote orgánico múltiple creciendo desde la esquina inferior izquierda',
    swatch:
      'radial-gradient(ellipse 74% 66% at 14% 86%, #020205 30%, rgba(251,146,60,0.88) 44%, rgba(34,211,238,0.84) 54%, #000000 76%)',
    lobes: [
      { x: 0.14, y: 0.86, rx: 0.36, ry: 0.38, orbitX: 0.02, orbitY: 0.02, speed: 0.24, seed: 0.8, h1: 3, h2: 4 },
      { x: 0.34, y: 0.82, rx: 0.24, ry: 0.26, orbitX: 0.025, orbitY: -0.02, speed: 0.28, seed: 2.2 },
      { x: 0.18, y: 0.54, rx: 0.20, ry: 0.22, orbitX: 0.02, orbitY: 0.025, speed: 0.32, seed: 3.9 },
    ],
  },
  {
    id: 'caustic_chalice',
    label: 'Cáliz de Vidrio',
    shortLabel: 'Cáliz',
    desc: 'Copa escultórica inferior con esfera de obsidiana suspendida',
    swatch:
      'radial-gradient(circle at 50% 34%, #020205 14%, rgba(34,211,238,0.88) 22%, transparent 32%), radial-gradient(ellipse 80% 50% at 50% 94%, #020205 34%, rgba(251,146,60,0.86) 48%, #000000 72%)',
    lobes: [
      { x: 0.50, y: 0.92, rx: 0.48, ry: 0.32, orbitX: 0.015, orbitY: 0.015, speed: 0.20, seed: 1.4 },
      { x: 0.50, y: 0.34, rx: 0.17, ry: 0.17, orbitX: 0.02, orbitY: 0.03, speed: 0.30, seed: 3.7, deform: 0.45 },
    ],
  },
  {
    id: 'caustic_nebula_core',
    label: 'Núcleo Nebular',
    shortLabel: 'Núcleo',
    desc: 'Doble volumen concéntrico palpitando al ritmo del bajo',
    swatch:
      'radial-gradient(circle at 50% 50%, #020205 18%, rgba(251,146,60,0.85) 26%, #020205 36%, rgba(34,211,238,0.88) 48%, #000000 70%)',
    lobes: [
      { x: 0.50, y: 0.50, rx: 0.44, ry: 0.42, speed: 0.22, seed: 0.5, deform: 0.9 },
      { x: 0.50, y: 0.50, rx: 0.24, ry: 0.25, speed: -0.32, seed: 2.9, deform: 0.85 },
    ],
  },
  {
    id: 'caustic_comet_drop',
    label: 'Cometa Oscuro',
    shortLabel: 'Cometa',
    desc: 'Estela diagonal de esferas crecientes de vidrio negro',
    swatch:
      'radial-gradient(circle at 24% 72%, #020205 10%, rgba(139,92,246,0.85) 18%, transparent 28%), radial-gradient(circle at 68% 32%, #020205 22%, rgba(34,211,238,0.88) 30%, #000000 58%)',
    lobes: [
      { x: 0.70, y: 0.32, rx: 0.28, ry: 0.28, orbitX: 0.025, orbitY: 0.025, speed: 0.24, seed: 0.6 },
      { x: 0.48, y: 0.52, rx: 0.17, ry: 0.17, orbitX: 0.02, orbitY: 0.02, speed: 0.28, seed: 2.0 },
      { x: 0.31, y: 0.68, rx: 0.11, ry: 0.11, orbitX: 0.015, orbitY: 0.015, speed: 0.32, seed: 3.5 },
      { x: 0.20, y: 0.79, rx: 0.06, ry: 0.06, orbitX: 0.01, orbitY: 0.01, speed: 0.36, seed: 4.8 },
    ],
  },
  {
    id: 'caustic_monolith_orb',
    label: 'Monolito & Orbe',
    shortLabel: 'Monolito',
    desc: 'Hexágono de obsidiana flanqueado por una gota líquida',
    swatch:
      'radial-gradient(circle at 72% 46%, #020205 16%, rgba(251,146,60,0.88) 24%, transparent 34%), linear-gradient(125deg, #000000 22%, rgba(34,211,238,0.85) 38%, #020205 44%, #000000 72%)',
    facets: [{ x: 0.32, y: 0.50, r: 0.34, sides: 6, rotSpeed: 0.10, rotOffset: 0.4 }],
    lobes: [{ x: 0.70, y: 0.48, rx: 0.22, ry: 0.24, orbitX: 0.025, orbitY: 0.035, speed: 0.28, seed: 2.3 }],
  },
  {
    id: 'caustic_mirror_twins',
    label: 'Espejo Dual',
    shortLabel: 'Espejo',
    desc: 'Dos esculturas gigantes enfrentadas dejando centro despejado',
    swatch:
      'radial-gradient(circle at 8% 50%, #020205 26%, rgba(34,211,238,0.88) 38%, transparent 52%), radial-gradient(circle at 92% 50%, #020205 26%, rgba(251,146,60,0.88) 38%, #000000 66%)',
    lobes: [
      { x: 0.06, y: 0.50, rx: 0.34, ry: 0.48, orbitX: 0.02, orbitY: 0.03, speed: 0.22, seed: 0.9 },
      { x: 0.94, y: 0.50, rx: 0.34, ry: 0.48, orbitX: -0.02, orbitY: -0.03, speed: 0.22, seed: 3.1 },
    ],
  },
  {
    id: 'caustic_obsidian_rose',
    label: 'Rosa Obsidiana',
    shortLabel: 'Rosa',
    desc: 'Tres capas concéntricas de pétalos oscuros en rotación lenta',
    swatch:
      'radial-gradient(circle at 50% 50%, #020205 14%, rgba(244,63,94,0.82) 26%, #020205 34%, rgba(34,211,238,0.86) 46%, rgba(139,92,246,0.72) 58%, #000000 76%)',
    lobes: [
      { x: 0.50, y: 0.50, rx: 0.44, ry: 0.44, speed: 0.18, seed: 0.3, h1: 4, h2: 3, deform: 1.0 },
      { x: 0.50, y: 0.50, rx: 0.30, ry: 0.30, speed: -0.22, seed: 1.8, h1: 3, h2: 4, deform: 0.95 },
      { x: 0.50, y: 0.50, rx: 0.16, ry: 0.16, speed: 0.28, seed: 3.4, h1: 3, h2: 2, deform: 0.8 },
    ],
  },
  {
    id: 'caustic_gravity_well',
    label: 'Pozo Gravitacional',
    shortLabel: 'Gravedad',
    desc: 'Gran disco central en eclipse rodeado de tres lunas cáusticas',
    swatch:
      'radial-gradient(circle at 50% 50%, #000000 24%, rgba(34,211,238,0.88) 34%, #020205 44%, rgba(251,146,60,0.75) 56%, #000000 74%)',
    lobes: [
      { x: 0.50, y: 0.50, rx: 0.30, ry: 0.30, speed: 0.20, seed: 1.0, deform: 0.4 },
      { x: 0.22, y: 0.28, rx: 0.10, ry: 0.10, orbitX: 0.04, orbitY: 0.04, speed: 0.34, seed: 2.4, deform: 0.4 },
      { x: 0.78, y: 0.32, rx: 0.09, ry: 0.09, orbitX: -0.04, orbitY: 0.03, speed: 0.38, seed: 3.8, deform: 0.4 },
      { x: 0.74, y: 0.76, rx: 0.11, ry: 0.11, orbitX: -0.03, orbitY: -0.04, speed: 0.30, seed: 5.1, deform: 0.4 },
    ],
    cutouts: [{ x: 0.50, y: 0.50, r: 0.22 }],
  },
  {
    id: 'caustic_crown_glass',
    label: 'Corona de Vidrio',
    shortLabel: 'Crestas',
    desc: 'Cuatro volúmenes curvos dispuestos en semicírculo inferior',
    swatch:
      'radial-gradient(circle at 22% 76%, #020205 16%, rgba(34,211,238,0.86) 24%, transparent 34%), radial-gradient(circle at 78% 76%, #020205 16%, rgba(251,146,60,0.86) 24%, #000000 62%)',
    lobes: [
      { x: 0.18, y: 0.78, rx: 0.22, ry: 0.24, orbitX: 0.02, orbitY: 0.02, speed: 0.24, seed: 0.5 },
      { x: 0.40, y: 0.86, rx: 0.24, ry: 0.26, orbitX: 0.02, orbitY: -0.02, speed: 0.26, seed: 1.9 },
      { x: 0.62, y: 0.86, rx: 0.24, ry: 0.26, orbitX: -0.02, orbitY: -0.02, speed: 0.26, seed: 3.3 },
      { x: 0.84, y: 0.78, rx: 0.22, ry: 0.24, orbitX: -0.02, orbitY: 0.02, speed: 0.24, seed: 4.7 },
    ],
  },
  {
    id: 'caustic_prism_triad',
    label: 'Tríada Prismática',
    shortLabel: 'Tríada',
    desc: 'Tres gemas triangulares de obsidiana rotando en equilibrio',
    swatch:
      'linear-gradient(135deg, #000000 20%, rgba(139,92,246,0.82) 38%, #020205 44%, rgba(34,211,238,0.86) 62%, #000000 82%)',
    facets: [
      { x: 0.26, y: 0.44, r: 0.26, sides: 3, rotSpeed: 0.16, rotOffset: 0.2 },
      { x: 0.74, y: 0.40, r: 0.24, sides: 3, rotSpeed: -0.14, rotOffset: 1.5 },
      { x: 0.50, y: 0.74, r: 0.22, sides: 3, rotSpeed: 0.18, rotOffset: 2.8 },
    ],
  },
  {
    id: 'caustic_lagoon',
    label: 'Estanque Negro',
    shortLabel: 'Estanque',
    desc: 'Gran cuerpo fluido inferior acompañado de dos burbujas ascendentes',
    swatch:
      'radial-gradient(ellipse 96% 48% at 50% 96%, #020205 38%, rgba(34,211,238,0.88) 52%, rgba(251,146,60,0.82) 60%, #000000 82%)',
    lobes: [
      { x: 0.50, y: 0.94, rx: 0.66, ry: 0.36, orbitX: 0.02, orbitY: 0.015, speed: 0.20, seed: 0.4 },
      { x: 0.30, y: 0.46, rx: 0.13, ry: 0.14, orbitX: 0.03, orbitY: 0.04, speed: 0.30, seed: 2.2 },
      { x: 0.72, y: 0.38, rx: 0.10, ry: 0.11, orbitX: -0.025, orbitY: 0.035, speed: 0.34, seed: 4.1 },
    ],
  },
  {
    id: 'caustic_aurora_orb',
    label: 'Orbe Lateral',
    shortLabel: 'Orbe',
    desc: 'Gran escultura fluida en el flanco derecho dejando espacio izquierdo puro',
    swatch:
      'radial-gradient(ellipse 68% 64% at 78% 52%, #020204 0%, #020204 42%, rgba(34,211,238,0.88) 49%, rgba(251,146,60,0.85) 55%, rgba(139,92,246,0.58) 61%, #000000 74%)',
    lobes: [
      { x: 0.80, y: 0.46, rx: 0.38, ry: 0.46, orbitX: -0.03, orbitY: 0.04, speed: 0.24, seed: 1.7 },
      { x: 0.68, y: 0.70, rx: 0.23, ry: 0.26, orbitX: -0.03, orbitY: -0.03, speed: 0.28, seed: 3.4 },
    ],
  },
];

export const CAUSTIC_SCENE_MAP = new Map<string, CausticSceneSpec>(
  CAUSTIC_SCENES.map((s) => [s.id, s])
);
