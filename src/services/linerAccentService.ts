/**
 * linerAccentService — Personalización de color de énfasis (8 círculos estilo Liner + 4 Paletas Cromo + Portada Viva),
 * contraste adaptativo de luminancia para portadas, borde cromo especular y preferencias del Sidebar en modo Liner Minimal.
 */

export type LinerAccentId =
  | 'gold'
  | 'lime'
  | 'pistachio'
  | 'sapphire'
  | 'rose'
  | 'mint'
  | 'coral'
  | 'amethyst'
  | 'chrome'
  | 'chrome_obsidian'
  | 'chrome_sapphire'
  | 'chrome_prism'
  | 'dynamic';

export type LinerChromeVariant = 'platinum' | 'obsidian' | 'sapphire' | 'prism';

export interface LinerAccentPreset {
  id: LinerAccentId;
  label: string;
  hex: string;
  textOnAccent: string;
  swatchBackground?: string;
  chromeVariant?: LinerChromeVariant;
}

export const LINER_ACCENT_PRESETS: readonly LinerAccentPreset[] = [
  { id: 'gold', label: 'Amarillo', hex: '#fde047', textOnAccent: '#1c1505' },
  { id: 'lime', label: 'Lima', hex: '#a3e635', textOnAccent: '#101a05' },
  { id: 'pistachio', label: 'Pistacho Liner', hex: '#dcf4ca', textOnAccent: '#10140d' },
  { id: 'sapphire', label: 'Azul Zafiro', hex: '#60a5fa', textOnAccent: '#071324' },
  { id: 'rose', label: 'Rosa Pastel', hex: '#f9a8d4', textOnAccent: '#210a17' },
  { id: 'mint', label: 'Menta', hex: '#a7f3d0', textOnAccent: '#061f16' },
  { id: 'coral', label: 'Coral', hex: '#f87171', textOnAccent: '#210909' },
  { id: 'amethyst', label: 'Violeta', hex: '#a78bfa', textOnAccent: '#140a24' },
  {
    id: 'chrome',
    label: 'Cromo Platino',
    hex: '#e4e4e7',
    textOnAccent: '#09090b',
    swatchBackground: 'linear-gradient(135deg, #ffffff 0%, #a1a1aa 50%, #f4f4f5 100%)',
    chromeVariant: 'platinum',
  },
  {
    id: 'chrome_obsidian',
    label: 'Cromo Obsidiana',
    hex: '#cbd5e1',
    textOnAccent: '#090b10',
    swatchBackground: 'linear-gradient(135deg, #64748b 0%, #1e293b 50%, #cbd5e1 100%)',
    chromeVariant: 'obsidian',
  },
  {
    id: 'chrome_sapphire',
    label: 'Cromo Zafiro',
    hex: '#7dd3fc',
    textOnAccent: '#061523',
    swatchBackground: 'linear-gradient(135deg, #e0f2fe 0%, #38bdf8 55%, #0369a1 100%)',
    chromeVariant: 'sapphire',
  },
  {
    id: 'chrome_prism',
    label: 'Cromo Prisma',
    hex: '#e2e8f0',
    textOnAccent: '#0a0a0f',
    swatchBackground: 'linear-gradient(135deg, #67e8f9 0%, #e2e8f0 42%, #c4b5fd 75%, #f9a8d4 100%)',
    chromeVariant: 'prism',
  },
  {
    id: 'dynamic',
    label: 'Portada Viva',
    hex: 'var(--chameleon-primary, #dcf4ca)',
    textOnAccent: '#0a0a0a',
    swatchBackground: 'conic-gradient(from 0deg, #22d3ee, #a78bfa, #f472b6, #fde047, #22d3ee)',
  },
] as const;

export type LinerBlurIntensity = 'subtle' | 'balanced' | 'vivid';
export type LinerThemeMode = 'system' | 'light' | 'dark';

export interface LinerAccentState {
  accentId: LinerAccentId;
  /** Alias legacy mantenido para compatibilidad con pruebas previas */
  preset?: LinerAccentId;
  theme: LinerThemeMode;
  rememberWindowBounds: boolean;
  lyricsGlow: boolean;
  chromeBorder: boolean;
  showRecentShortcut: boolean;
  showLocalShortcut: boolean;
  pinnedOnlyPlaylists: boolean;
  blurredCoverBackdrop: boolean;
  blurBackdropIntensity: LinerBlurIntensity;
  autoVideoTransition3s: boolean;
  appleMusicCanvas: boolean;
}

const STORAGE_KEY = 'aura3d_liner_accent_v1';

const DEFAULT_STATE: LinerAccentState = {
  accentId: 'pistachio',
  preset: 'pistachio',
  theme: 'dark',
  rememberWindowBounds: false,
  lyricsGlow: true,
  chromeBorder: false,
  showRecentShortcut: true,
  showLocalShortcut: true,
  pinnedOnlyPlaylists: false,
  blurredCoverBackdrop: true,
  blurBackdropIntensity: 'balanced',
  autoVideoTransition3s: true,
  appleMusicCanvas: true,
};

function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length >= 6) {
    const n = parseInt(clean.slice(0, 6), 16);
    if (Number.isNaN(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return null;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

/**
 * Calcula un color de énfasis legible sobre `#0a0a0a` a partir del color primario de la portada,
 * elevando tonos demasiado oscuros y escogiendo texto oscuro o blanco según luminancia perceptual.
 */
export function computeAdaptiveCoverAccent(primaryHex: string): {
  brandHex: string;
  textOnAccent: string;
} {
  const rgb = parseHexToRgb(primaryHex);
  if (!rgb) {
    return { brandHex: '#dcf4ca', textOnAccent: '#10140d' };
  }
  let [r, g, b] = rgb;
  let luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  // Si la portada es muy oscura, aclarar suavemente hacia blanco manteniendo el matiz
  if (luma < 0.42) {
    const lift = Math.min(0.68, (0.48 - luma) / Math.max(0.12, 1 - luma));
    r = r + (255 - r) * lift;
    g = g + (255 - g) * lift;
    b = b + (255 - b) * lift;
    luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  return {
    brandHex: rgbToHex(r, g, b),
    textOnAccent: luma >= 0.5 ? '#0a0a0a' : '#ffffff',
  };
}

let lastDynamicCoverHex = '#dcf4ca';

function loadState(): LinerAccentState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<LinerAccentState>;
    const candidate = parsed.accentId ?? parsed.preset;
    const valid = LINER_ACCENT_PRESETS.some((p) => p.id === candidate);
    const accentId: LinerAccentId = valid ? (candidate as LinerAccentId) : 'pistachio';
    const blurInt =
      parsed.blurBackdropIntensity === 'subtle' || parsed.blurBackdropIntensity === 'vivid'
        ? parsed.blurBackdropIntensity
        : 'balanced';
    const theme: LinerThemeMode =
      parsed.theme === 'light' || parsed.theme === 'system' ? parsed.theme : 'dark';
    return {
      accentId,
      preset: accentId,
      theme,
      rememberWindowBounds: Boolean(parsed.rememberWindowBounds),
      lyricsGlow: parsed.lyricsGlow !== false,
      chromeBorder: Boolean(parsed.chromeBorder),
      showRecentShortcut: parsed.showRecentShortcut !== false,
      showLocalShortcut: parsed.showLocalShortcut !== false,
      pinnedOnlyPlaylists: Boolean(parsed.pinnedOnlyPlaylists),
      blurredCoverBackdrop: parsed.blurredCoverBackdrop !== false,
      blurBackdropIntensity: blurInt,
      autoVideoTransition3s: parsed.autoVideoTransition3s !== false,
      appleMusicCanvas: parsed.appleMusicCanvas !== false,
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

let current: LinerAccentState = loadState();
const listeners = new Set<() => void>();

export function isLinerLightTheme(state: LinerAccentState = current): boolean {
  const prefersLight =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: light)').matches;
  return state.theme === 'light' || (state.theme === 'system' && prefersLight);
}

function darkenHexForLightSurface(hex: string): string {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return '#15803d';
  const [r, g, b] = rgb;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum <= 0.45) return hex;
  // Oscurecer colores pastel muy claros para alto contraste WCAG AA sobre fondo blanco
  const factor = Math.max(0.32, 0.44 / Math.max(0.45, lum));
  const dr = Math.round(r * factor);
  const dg = Math.round(g * factor);
  const db = Math.round(b * factor);
  return `#${dr.toString(16).padStart(2, '0')}${dg.toString(16).padStart(2, '0')}${db.toString(16).padStart(2, '0')}`;
}

export function applyLinerAccentToDom(state: LinerAccentState = current): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const lightMode = isLinerLightTheme(state);
  const preset =
    LINER_ACCENT_PRESETS.find((p) => p.id === state.accentId) || LINER_ACCENT_PRESETS[2];

  if (preset.id === 'dynamic') {
    const adaptive = computeAdaptiveCoverAccent(lastDynamicCoverHex);
    root.style.setProperty('--liner-accent-brand', adaptive.brandHex);
    root.style.setProperty(
      '--liner-accent-brand-text',
      lightMode ? darkenHexForLightSurface(adaptive.brandHex) : adaptive.brandHex
    );
    root.style.setProperty('--liner-btn-primary-bg', adaptive.brandHex);
    root.style.setProperty('--liner-btn-primary-text', adaptive.textOnAccent);
  } else {
    root.style.setProperty('--liner-accent-brand', preset.hex);
    root.style.setProperty(
      '--liner-accent-brand-text',
      lightMode ? darkenHexForLightSurface(preset.hex) : preset.hex
    );
    root.style.setProperty('--liner-btn-primary-bg', preset.hex);
    root.style.setProperty('--liner-btn-primary-text', preset.textOnAccent);
  }

  const effectiveChrome = state.chromeBorder || Boolean(preset.chromeVariant);
  if (effectiveChrome) {
    root.setAttribute('data-liner-chrome', '1');
    root.setAttribute('data-liner-chrome-variant', preset.chromeVariant || 'platinum');
  } else {
    root.removeAttribute('data-liner-chrome');
    root.removeAttribute('data-liner-chrome-variant');
  }

  root.setAttribute('data-liner-theme', lightMode ? 'light' : 'dark');
  if (state.lyricsGlow !== false) {
    root.setAttribute('data-liner-lyrics-glow', '1');
  } else {
    root.removeAttribute('data-liner-lyrics-glow');
  }
}

/**
 * Llamado en tiempo real desde `useChameleonPalette` al cambiar de canción:
 * actualiza el contraste del acento dinámico de Liner si el usuario tiene activo «Portada Viva».
 */
export function syncLinerDynamicCoverAccent(primaryHex: string): void {
  if (!primaryHex) return;
  lastDynamicCoverHex = primaryHex;
  if (current.accentId === 'dynamic') {
    applyLinerAccentToDom(current);
  }
}

if (typeof document !== 'undefined') {
  applyLinerAccentToDom(current);
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const onOsThemeChange = () => {
    if (current.theme === 'system') {
      applyLinerAccentToDom(current);
      listeners.forEach((fn) => fn());
    }
  };
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onOsThemeChange);
  }
}

export const linerAccentService = {
  get(): LinerAccentState {
    return current;
  },
  update(patch: Partial<LinerAccentState>): LinerAccentState {
    const nextAccent = patch.accentId ?? patch.preset ?? current.accentId;
    current = {
      ...current,
      ...patch,
      accentId: nextAccent,
      preset: nextAccent,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      /* ignorar */
    }
    applyLinerAccentToDom(current);
    listeners.forEach((fn) => fn());
    return current;
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
