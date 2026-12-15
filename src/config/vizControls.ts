/**
 * Esquema de controles y presets de los visualizadores (Rainbow Void queda fuera a propósito).
 *
 * Cada modo declara sus grupos de controles y sus presets. Todo se guarda en `blobSettings`
 * (mismo almacenamiento que ya usan los visualizadores). Un preset define TODOS los controles de
 * su modo, así que "¿qué preset está activo?" es una comparación exacta y, si ninguno coincide,
 * la interfaz muestra "Personalizado".
 */
import type { VisualizerMode } from '../types/audio';
import type { CameraPreset } from '../stores/playerStore.types';

export type VizValue = number | boolean | string;
export type VizSettings = Record<string, unknown>;

/** Contexto que el panel inyecta junto a los ajustes para evaluar `disabledReason` */
export interface VizContext extends VizSettings {
  mouseEffectsEnabled?: boolean;
  coarsePointer?: boolean;
}

interface ControlBase {
  key: string;
  /** Si está presente, el valor vive en el almacén del reproductor (no en blobSettings) bajo este binding del panel */
  store?: boolean;
  label: string;
  /** Explicación breve cuando el efecto no es evidente */
  hint?: string;
  /** Devuelve el motivo por el que el control no aplica con los ajustes actuales (o null si está activo) */
  disabledReason?: (s: VizContext) => string | null;
}

export interface RangeControl extends ControlBase {
  kind: 'range';
  min: number;
  max: number;
  step: number;
  def: number;
  unit?: 'x' | '%' | '';
}
export interface ToggleControl extends ControlBase {
  kind: 'toggle';
  def: boolean;
}
export interface ChoiceControl extends ControlBase {
  kind: 'choice';
  def: string;
  cols?: 2 | 3 | 4;
  /** Los valores son números (se guardan como número, no como texto) */
  numeric?: boolean;
  /** Miniatura dibujada: 'shape3d' (formas de la esfera), 'liquid' (contorno de la forma periférica) */
  thumbs?: 'shape3d' | 'liquid';
  /** Agrupa las opciones por familia (cada opción trae su `family`) */
  families?: { id: string; label: string }[];
  /** `glyph` es el id de una forma (octagon, hexagon, triangle, circle, star) que el panel dibuja como miniatura */
  options: { value: string; label: string; hint?: string; glyph?: string; family?: string }[];
}
/** Botón sin valor persistente: emite un evento de ventana que el visualizador escucha */
export interface ActionControl {
  kind: 'action';
  key: string;
  label: string;
  hint?: string;
  event: string;
}
/** Texto informativo que se adapta al dispositivo (ratón o táctil) */
export interface NoteControl {
  kind: 'note';
  key: string;
  label: string;
  fine: string;
  coarse: string;
}
/** Estado del seguimiento de manos/cuerpo: no compatible, requiere permiso o activo */
export interface TrackingControl {
  kind: 'tracking';
  key: string;
  label: string;
  hint?: string;
}
export type VizControl = RangeControl | ToggleControl | ChoiceControl | ActionControl | NoteControl | TrackingControl;

export interface VizGroup {
  id: string;
  title: string;
  controls: VizControl[];
}

export interface VizPreset {
  id: string;
  name: string;
  desc: string;
  values: Record<string, VizValue>;
  camera?: CameraPreset;
}

export interface CameraOption {
  id: CameraPreset;
  label: string;
  hint: string;
}

export interface VizModeSchema {
  mode: Exclude<VisualizerMode, 'blob'>;
  /** Evento global que usa «Centrar» del modo (si lo hay) */
  recenterEvent?: string;
  title: string;
  groups: VizGroup[];
  presets: VizPreset[];
  cameras?: CameraOption[];
  defaultCamera?: CameraPreset;
}

const range = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  hint?: string,
  unit: RangeControl['unit'] = 'x',
  disabledReason?: ControlBase['disabledReason']
): RangeControl => ({ kind: 'range', key, label, min, max, step, def, hint, unit, disabledReason });

const toggle = (
  key: string,
  label: string,
  def: boolean,
  hint?: string,
  disabledReason?: ControlBase['disabledReason']
): ToggleControl => ({ kind: 'toggle', key, label, def, hint, disabledReason });

// ── Escenario Global de Letras Líquidas ──────────────────────────────────────
const LYRICS_STAGE: VizModeSchema = {
  mode: 'lyrics_stage',
  title: 'Letras Líquidas',
  groups: [
    {
      id: 'lyrics_type',
      title: 'Tipografía Editorial',
      controls: [
        {
          kind: 'choice',
          key: 'lyricsStageFont',
          label: 'Familia tipográfica',
          def: 'editorial',
          cols: 3,
          options: [
            { value: 'editorial', label: 'Editorial', hint: 'Bricolage Grotesque — display limpio y preciso' },
            { value: 'serif', label: 'Poema', hint: 'Cormorant Garamond — clásico editorial de revista' },
            { value: 'mono', label: 'Estudio', hint: 'JetBrains Mono — estética de consola de estudio' },
          ],
        },
        {
          kind: 'choice',
          key: 'lyricsStageAlign',
          label: 'Alineación del verso',
          def: 'left',
          cols: 2,
          options: [
            { value: 'left', label: 'Izquierda', hint: 'Composición editorial estilo Apple Sing' },
            { value: 'center', label: 'Centrado', hint: 'Escenario cinematográfico simétrico' },
          ],
        },
        toggle('lyricsStageShowSleeve', 'Carátula holográfica 3D', true, 'Muestra el vinilo y la portada a la izquierda en pantallas medianas y grandes.'),
      ],
    },
    {
      id: 'lyrics_optics',
      title: 'Escala, Profundidad & Fondo',
      controls: [
        {
          kind: 'choice',
          key: 'lyricsStageTheme',
          label: 'Estilo de escena',
          def: 'apple_sing',
          cols: 3,
          options: [
            { value: 'obsidian_chrome', label: 'Obsidiana', hint: 'Negro OLED con destello lateral de cromo líquido' },
            { value: 'obsidian_caustic', label: 'Cáustica', hint: 'Negro puro #000000 con vidrio líquido dispersivo difuminado' },
            { value: 'apple_sing', label: 'Apple Sing', hint: 'Escena fluida luminosa con Kawarp' },
            { value: 'editorial_magazine', label: 'Editorial', hint: 'Viñeta champán nocturna de revista' },
            { value: 'cinema_anamorphic', label: 'Cine', hint: 'Encuadre panorámico con bandas anamórficas' },
            { value: 'nocturne_vinyl', label: 'Vinilo', hint: 'Atmósfera íntima junto a la carátula' },
            { value: 'master_console', label: 'Estudio', hint: 'Consola oscura mate de alta legibilidad' },
          ],
        },
        {
          kind: 'choice',
          key: 'lyricsBackdropMode',
          label: 'Atmósfera de fondo',
          def: 'kawarp',
          cols: 2,
          options: [
            { value: 'kawarp', label: 'Kawarp vivo', hint: 'Fluido líquido dinámico de la portada' },
            { value: 'ambient', label: 'Halo suave', hint: 'Gradiente ambiental sereno de alto contraste' },
          ],
        },
        range('lyricsStageScale', 'Escala tipográfica', 0.8, 1.35, 0.05, 1, 'Ajusta el tamaño fluido de los versos en el escenario.'),
        range('lyricsStageBlur', 'Desenfoque focal', 0, 1.5, 0.1, 1, 'Intensidad del desenfoque progresivo en versos lejanos.'),
      ],
    },
  ],
  presets: [
    {
      id: 'obsidian_caustic',
      name: 'Vidrio Dispersivo',
      desc: 'Negro puro OLED con escultura difuminada de vidrio cáustico',
      values: {
        lyricsStageTheme: 'obsidian_caustic',
        lyricsStageFont: 'editorial',
        lyricsStageAlign: 'left',
        lyricsStageShowSleeve: true,
        lyricsBackdropMode: 'ambient',
        lyricsStageScale: 1.06,
        lyricsStageBlur: 0.85,
      },
    },
    {
      id: 'obsidian_chrome',
      name: 'Cromo Obsidiana',
      desc: 'Negro puro OLED con destello lateral de cromo líquido',
      values: {
        lyricsStageTheme: 'obsidian_chrome',
        lyricsStageFont: 'editorial',
        lyricsStageAlign: 'left',
        lyricsStageShowSleeve: true,
        lyricsBackdropMode: 'ambient',
        lyricsStageScale: 1.05,
        lyricsStageBlur: 0.85,
      },
    },
    {
      id: 'apple_sing',
      name: 'Apple Sing',
      desc: 'Display geométrico luminoso con fondo Kawarp vivo',
      values: {
        lyricsStageTheme: 'apple_sing',
        lyricsStageFont: 'editorial',
        lyricsStageAlign: 'left',
        lyricsStageShowSleeve: true,
        lyricsBackdropMode: 'kawarp',
        lyricsStageScale: 1.0,
        lyricsStageBlur: 1.0,
      },
    },
    {
      id: 'editorial_magazine',
      name: 'Revista Editorial',
      desc: 'Cormorant serif centrada con viñeta champán nocturna',
      values: {
        lyricsStageTheme: 'editorial_magazine',
        lyricsStageFont: 'serif',
        lyricsStageAlign: 'center',
        lyricsStageShowSleeve: false,
        lyricsBackdropMode: 'ambient',
        lyricsStageScale: 1.18,
        lyricsStageBlur: 1.05,
      },
    },
    {
      id: 'cinema_anamorphic',
      name: 'Cine Anamórfico',
      desc: 'Encuadre panorámico con bandas de cine y foco profundo',
      values: {
        lyricsStageTheme: 'cinema_anamorphic',
        lyricsStageFont: 'editorial',
        lyricsStageAlign: 'center',
        lyricsStageShowSleeve: false,
        lyricsBackdropMode: 'kawarp',
        lyricsStageScale: 1.24,
        lyricsStageBlur: 1.3,
      },
    },
    {
      id: 'nocturne_vinyl',
      name: 'Vinilo Nocturno',
      desc: 'Composición asimétrica serif junto a la carátula 3D',
      values: {
        lyricsStageTheme: 'nocturne_vinyl',
        lyricsStageFont: 'serif',
        lyricsStageAlign: 'left',
        lyricsStageShowSleeve: true,
        lyricsBackdropMode: 'ambient',
        lyricsStageScale: 1.05,
        lyricsStageBlur: 0.7,
      },
    },
    {
      id: 'master_console',
      name: 'Consola Master',
      desc: 'Monoespaciado de estudio nítido sobre obsidiana mate',
      values: {
        lyricsStageTheme: 'master_console',
        lyricsStageFont: 'mono',
        lyricsStageAlign: 'left',
        lyricsStageShowSleeve: true,
        lyricsBackdropMode: 'ambient',
        lyricsStageScale: 0.94,
        lyricsStageBlur: 0.2,
      },
    },
  ],
};

// ── Liquid Glass Stage ───────────────────────────────────────────────────────
const LIQUID_GLASS: VizModeSchema = {
  mode: 'liquid_glass',
  title: 'Cristal Líquido',
  groups: [
    {
      id: 'glass_style',
      title: 'Escena Óptica',
      controls: [
        {
          kind: 'choice',
          key: 'liquidStyle',
          label: 'Estilo de visualización',
          def: 'prism',
          cols: 3,
          options: [
            { value: 'prism', label: 'Cristal', hint: 'Anillo espectral líquido alrededor de la portada' },
            { value: 'horizon', label: 'Onda', hint: 'Cintas armónicas de vidrio minimalista' },
            { value: 'vinyl_glass', label: 'Vinilo', hint: 'Disco de cristal translúcido en rotación' },
            { value: 'monolith', label: 'Monolito', hint: 'Columnas espectrales de cristal vertical' },
            { value: 'monograph', label: 'Monografía', hint: 'Retícula editorial monocroma y pulso sismográfico' },
            { value: 'eclipse', label: 'Eclipse', hint: 'Corona solar refractiva con arcos armónicos' },
          ],
        },
      ],
    },
    {
      id: 'glass_motion',
      title: 'Respuesta & Óptica',
      controls: [
        range('liquidReactivity', 'Respuesta musical', 0.2, 2.0, 0.1, 1, 'Sensibilidad del espectro y pulso con graves, medios y agudos.'),
        range('liquidGlassIntensity', 'Refracción y brillo', 0.3, 1.8, 0.1, 1, 'Intensidad de la atmósfera camaleón y reflejos especulares.'),
        range('liquidFlowSpeed', 'Fluidez ambiental', 0.2, 2.0, 0.1, 1, 'Velocidad de deriva de las caústicas líquidas del fondo.'),
        range('liquidCoverScale', 'Escala de portada', 0.75, 1.3, 0.05, 1, 'Tamaño del centro óptico de portada en pantalla.'),
      ],
    },
  ],
  presets: [
    {
      id: 'apple_studio',
      name: 'Apple Studio',
      desc: 'Anillo óptico limpio y refracción equilibrada',
      values: {
        liquidStyle: 'prism',
        liquidReactivity: 1.0,
        liquidGlassIntensity: 1.0,
        liquidFlowSpeed: 0.9,
        liquidCoverScale: 1.0,
      },
    },
    {
      id: 'midnight_wave',
      name: 'Onda Minimal',
      desc: 'Cintas de vidrio líquido para sesiones largas',
      values: {
        liquidStyle: 'horizon',
        liquidReactivity: 1.2,
        liquidGlassIntensity: 1.15,
        liquidFlowSpeed: 0.8,
        liquidCoverScale: 0.95,
      },
    },
    {
      id: 'crystal_vinyl',
      name: 'Vinilo de Cristal',
      desc: 'Disco translúcido giratorio con halo espectral',
      values: {
        liquidStyle: 'vinyl_glass',
        liquidReactivity: 0.9,
        liquidGlassIntensity: 1.05,
        liquidFlowSpeed: 0.75,
        liquidCoverScale: 1.05,
      },
    },
    {
      id: 'obsidian_monolith',
      name: 'Monolito Estudio',
      desc: 'Columnas espectrales de cristal vertical con reflejo',
      values: {
        liquidStyle: 'monolith',
        liquidReactivity: 1.35,
        liquidGlassIntensity: 1.15,
        liquidFlowSpeed: 1.05,
        liquidCoverScale: 0.92,
      },
    },
    {
      id: 'monochrome_mix',
      name: 'Sesión Monográfica',
      desc: 'Retícula editorial de alto contraste con pulso sismográfico',
      values: {
        liquidStyle: 'monograph',
        liquidReactivity: 1.35,
        liquidGlassIntensity: 0.9,
        liquidFlowSpeed: 1.0,
        liquidCoverScale: 0.9,
      },
    },
    {
      id: 'solar_eclipse',
      name: 'Eclipse Corona',
      desc: 'Anillo corona luminoso con prominencias armónicas reactivas',
      values: {
        liquidStyle: 'eclipse',
        liquidReactivity: 1.35,
        liquidGlassIntensity: 1.35,
        liquidFlowSpeed: 0.8,
        liquidCoverScale: 1.02,
      },
    },
  ],
};

export const VIZ_SCHEMAS: Partial<Record<VisualizerMode, VizModeSchema>> = {
  lyrics_stage: LYRICS_STAGE,
  liquid_glass: LIQUID_GLASS,
};

export function getVizSchema(mode: VisualizerMode): VizModeSchema | null {
  return VIZ_SCHEMAS[mode] ?? null;
}

/** Controles con valor persistente (sin las acciones) */
export function valueControls(schema: VizModeSchema): (RangeControl | ToggleControl | ChoiceControl)[] {
  return schema.groups
    .flatMap((g) => g.controls)
    .filter((c): c is RangeControl | ToggleControl | ChoiceControl => c.kind === 'range' || c.kind === 'toggle' || c.kind === 'choice');
}

/** Valores por defecto de todos los controles del modo */
export function schemaDefaults(schema: VizModeSchema): Record<string, VizValue> {
  const out: Record<string, VizValue> = {};
  for (const c of valueControls(schema)) out[c.key] = c.def;
  return out;
}

/** Valor efectivo de un control: lo guardado o, si no hay, el de por defecto */
export function effectiveValue(control: RangeControl | ToggleControl | ChoiceControl, settings: VizSettings): VizValue {
  const raw = settings[control.key];
  return raw === undefined || raw === null ? control.def : (raw as VizValue);
}

const sameValue = (a: VizValue, b: VizValue) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b;

/** Preset cuyos valores (y cámara, si la define) coinciden exactamente con los ajustes actuales; null = «Personalizado» */
export function matchPreset(schema: VizModeSchema, settings: VizSettings, camera?: CameraPreset): VizPreset | null {
  for (const p of schema.presets) {
    if (p.camera && camera && p.camera !== camera) continue;
    const full = { ...schemaDefaults(schema), ...p.values };
    const ok = valueControls(schema).every((c) => sameValue(effectiveValue(c, settings), full[c.key]));
    if (ok) return p;
  }
  return null;
}

/** Ajustes a escribir al aplicar un preset (completos, para que no queden restos de otro preset) */
export function presetSettings(schema: VizModeSchema, preset: VizPreset): Record<string, VizValue> {
  return { ...schemaDefaults(schema), ...preset.values };
}

/** Un valor se sale del rango declarado (por ajustes antiguos o manipulados) */
export function clampToControl(control: RangeControl, value: number): number {
  return Math.min(control.max, Math.max(control.min, value));
}
