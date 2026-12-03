import type { BackgroundAtmosphere, VisualizerMode } from '../types/audio';

/**
 * Política de ambiente por visualizador (Rainbow Void no figura aquí: conserva su comportamiento).
 *
 *  - `dust`: si la capa global de polvo flotante (AmbientGlow) se dibuja. Desactivada por defecto
 *    para mantener el escenario limpio y evitar partículas genéricas sobre los visualizadores.
 *  - `recommended`: atmósferas ópticas de fondo que combinan con la escena (sin duplicar `'none'`).
 */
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
  /** Degradado sutil para miniatura óptica en selectores */
  swatch: string;
}

export const ATMOSPHERE_CATALOG: ReadonlyArray<AtmosphereCatalogItem> = [
  {
    id: 'none',
    label: 'Desactivado',
    shortLabel: 'Off',
    desc: 'Escenario limpio en obsidiana sin capas extra',
    swatch: 'radial-gradient(circle at 50% 50%, #141824 0%, #05070d 75%)',
  },
  {
    id: 'minimal_wave',
    label: 'Onda Minimal',
    shortLabel: 'Onda',
    desc: 'Ondas armónicas finas de estudio reactivas al pulso',
    swatch: 'linear-gradient(180deg, #060913 24%, rgba(255,255,255,0.42) 48%, rgba(148,197,255,0.22) 56%, #060913 80%)',
  },
  {
    id: 'aurora_veil',
    label: 'Aurora Líquida',
    shortLabel: 'Aurora',
    desc: 'Velos boreales en deriva lenta teñidos por la portada',
    swatch: 'linear-gradient(135deg, #050812 10%, rgba(56,189,248,0.34) 42%, rgba(196,181,253,0.34) 68%, #050812 95%)',
  },
  {
    id: 'light_beams',
    label: 'Caústicas',
    shortLabel: 'Caústicas',
    desc: 'Bandas de refracción líquida en vidrio óptico',
    swatch: 'linear-gradient(125deg, #070b14 15%, rgba(165,216,255,0.42) 48%, rgba(255,255,255,0.22) 55%, #070b14 85%)',
  },
  {
    id: 'quantum_waves',
    label: 'Topografía',
    shortLabel: 'Topografía',
    desc: 'Curvas de nivel armónicas con profundidad de estudio',
    swatch: 'repeating-linear-gradient(172deg, #070b14 0px, #070b14 5px, rgba(148,197,255,0.28) 6px, #070b14 7px)',
  },
  {
    id: 'stardust_drift',
    label: 'Velo de Seda',
    shortLabel: 'Seda',
    desc: 'Cortinas fluidas en campo vectorial orgánico',
    swatch: 'radial-gradient(ellipse 110% 60% at 25% 60%, rgba(196,181,253,0.38) 0%, rgba(56,189,248,0.18) 52%, #060913 92%)',
  },
  {
    id: 'sunset',
    label: 'Skyspace Ámbar',
    shortLabel: 'Skyspace',
    desc: 'Horizonte lumínico arquitectónico de calidez progresiva',
    swatch: 'linear-gradient(180deg, #080a16 10%, #2d1b2e 52%, rgba(245,158,11,0.52) 86%, #140c10 100%)',
  },
  {
    id: 'rain',
    label: 'Bokeh Cristal',
    shortLabel: 'Bokeh',
    desc: 'Gotas desenfocadas con brillo especular cinematográfico',
    swatch: 'radial-gradient(circle at 30% 35%, rgba(186,230,253,0.45) 0 18%, transparent 24%), radial-gradient(circle at 72% 62%, rgba(255,255,255,0.28) 0 14%, transparent 20%), #070b15',
  },
  {
    id: 'stars',
    label: 'Observatorio',
    shortLabel: 'Observatorio',
    desc: 'Campo astronómico en paralaje con micro-constelaciones',
    swatch: 'radial-gradient(circle at 22% 38%, #f8f4e8 0 1.5px, transparent 2.5px), radial-gradient(circle at 68% 30%, #cfe4ff 0 2px, transparent 3px), radial-gradient(circle at 52% 72%, #ffffff 0 1.5px, transparent 2.5px), #050812',
  },
  {
    id: 'radial_burst',
    label: 'Anamórfica',
    shortLabel: 'Anamórfica',
    desc: 'Barrido óptico horizontal con destellos de cine',
    swatch: 'linear-gradient(180deg, #05070e 36%, rgba(125,211,252,0.48) 50%, #05070e 64%)',
  },
  {
    id: 'sand',
    label: 'Dunas Cinéticas',
    shortLabel: 'Dunas',
    desc: 'Relieve de ondas cimáticas con crestas luminosas',
    swatch: 'linear-gradient(170deg, #07080f 30%, rgba(226,200,137,0.34) 55%, #110f12 72%, rgba(226,200,137,0.22) 88%, #06070c 100%)',
  },
];

export const ATMOSPHERE_POLICY: Partial<Record<VisualizerMode, AtmospherePolicy>> = {
  blob: {
    dust: false,
    recommended: ['minimal_wave', 'aurora_veil', 'light_beams', 'quantum_waves'],
    note: 'Atmósferas minimalistas reactivas al ritmo detrás del núcleo de Rainbow Void.',
  },
  lyrics_stage: {
    dust: false,
    recommended: ['aurora_veil', 'stardust_drift', 'minimal_wave', 'stars'],
    note: 'Desactivado por defecto. Letras Líquidas genera su propio escenario Kawarp adaptado a la portada.',
  },
  liquid_glass: {
    dust: false,
    recommended: ['minimal_wave', 'light_beams', 'aurora_veil', 'quantum_waves'],
    note: 'Combina ondas minimalistas y refracción óptica detrás de Cristal Líquido.',
  },
};

/** ¿Se dibuja el polvo ambiental global en este modo? Desactivado por defecto para mantener el escenario limpio. */
export function ambientDustEnabled(mode: VisualizerMode): boolean {
  return ATMOSPHERE_POLICY[mode]?.dust ?? false;
}

export const ATMOSPHERE_LABELS: Record<BackgroundAtmosphere, string> = Object.fromEntries(
  ATMOSPHERE_CATALOG.map((item) => [item.id, item.label])
) as Record<BackgroundAtmosphere, string>;

export const ATMOSPHERE_SHORT_LABELS: Record<BackgroundAtmosphere, string> = Object.fromEntries(
  ATMOSPHERE_CATALOG.map((item) => [item.id, item.shortLabel])
) as Record<BackgroundAtmosphere, string>;

export function getAtmosphereMeta(id: BackgroundAtmosphere | undefined): AtmosphereCatalogItem {
  return ATMOSPHERE_CATALOG.find((item) => item.id === (id || 'none')) || ATMOSPHERE_CATALOG[0];
}
