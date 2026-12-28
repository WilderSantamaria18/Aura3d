export type GlassGpuProfile = 'performance' | 'balanced' | 'quality';
export type GlassMaterialPreset = 'caustic' | 'mercury' | 'sapphire' | 'gold' | 'amethyst' | 'titanium';
export type AppUiStyle = 'liquid_glass' | 'liner';
export type GlassButtonStyle = 'glass' | 'expressive' | 'tonal' | 'minimal';
export type GlassCornerStyle = 'organic' | 'pill' | 'crisp';

export const GLASS_BUTTON_STYLES: ReadonlyArray<{
  id: GlassButtonStyle;
  label: string;
  desc: string;
}> = [
  { id: 'glass', label: 'Cristal', desc: 'Vidrio óptico con bisel especular' },
  { id: 'expressive', label: 'Expressive', desc: 'Cápsula morfológica tintada (Mochy M3)' },
  { id: 'tonal', label: 'Tonal', desc: 'Relleno suave derivado de la portada' },
  { id: 'minimal', label: 'Minimal', desc: 'Glifos limpios de estudio sin cajas' },
];

export const GLASS_CORNER_STYLES: ReadonlyArray<{
  id: GlassCornerStyle;
  label: string;
  desc: string;
}> = [
  { id: 'organic', label: 'Orgánico', desc: 'Curvas continuas Liquid (24–28 px)' },
  { id: 'pill', label: 'Cápsula', desc: 'Contornos ultra-redondeados' },
  { id: 'crisp', label: 'Preciso', desc: 'Geometría compacta de estudio (12–16 px)' },
];

export const GLASS_MATERIAL_PRESETS: ReadonlyArray<{
  id: GlassMaterialPreset;
  label: string;
  desc: string;
  swatch: string;
}> = [
  {
    id: 'caustic',
    label: 'Obsidiana Cáustica',
    desc: 'Obsidiana con arcos Fresnel dispersivos',
    swatch:
      'conic-gradient(from 40deg, #05060a 0deg, rgba(139,92,246,0.9) 55deg, rgba(34,211,238,0.95) 80deg, #ffffff 95deg, rgba(251,146,60,0.92) 115deg, #05060a 155deg, #05060a 360deg)',
  },
  {
    id: 'mercury',
    label: 'Cromo Mercurio',
    desc: 'Plata líquida monocromática de estudio',
    swatch:
      'conic-gradient(from 40deg, #06070c 0deg, rgba(255,255,255,0.95) 65deg, rgba(203,213,225,0.5) 110deg, #06070c 170deg, rgba(226,232,240,0.72) 250deg, #06070c 360deg)',
  },
  {
    id: 'sapphire',
    label: 'Zafiro Abisal',
    desc: 'Obsidiana nocturna y refracción zafiro',
    swatch:
      'conic-gradient(from 40deg, #04060c 0deg, rgba(59,130,246,0.92) 60deg, rgba(56,189,248,0.95) 85deg, #ffffff 100deg, rgba(99,102,241,0.85) 125deg, #04060c 165deg, #04060c 360deg)',
  },
  {
    id: 'gold',
    label: 'Oro Obsidiana',
    desc: 'Negro puro con bisel de oro champagne',
    swatch:
      'conic-gradient(from 40deg, #050402 0deg, rgba(217,119,6,0.88) 60deg, rgba(251,191,36,0.95) 85deg, #fffbeb 100deg, rgba(249,115,22,0.85) 120deg, #050402 160deg, #050402 360deg)',
  },
  {
    id: 'amethyst',
    label: 'Amatista Prisma',
    desc: 'Obsidiana con destello violeta y cuarzo',
    swatch:
      'conic-gradient(from 40deg, #06040a 0deg, rgba(168,85,247,0.92) 60deg, rgba(244,114,182,0.92) 85deg, #ffffff 100deg, rgba(192,132,252,0.85) 122deg, #06040a 162deg, #06040a 360deg)',
  },
  {
    id: 'titanium',
    label: 'Titanio Mate',
    desc: 'Arquitectónico minimalista sin animación',
    swatch:
      'linear-gradient(135deg, #1b1e28 0%, #090b10 48%, rgba(255,255,255,0.28) 50%, #090b10 54%, #05060a 100%)',
  },
];

export interface GlassAppearanceSettings {
  profile: GlassGpuProfile;
  blurPx: number;      // 12..40 (default 32)
  tintOpacity: number; // 0.04..0.28 (default 0.16)
  frostLevel: number;  // 0.8..2.0 saturate (default 1.55)
  liteMode: boolean;       // lighter glass for low-end devices
  oledBlack: boolean;      // pure #000000 background for AMOLED
  canvasBackdrop: boolean; // Spotify Canvas-style ambient muted video loop
  rainbowEdge: boolean;    // Liquid chrome rim on cards and playback dock
  causticBevel: boolean;   // Localized Fresnel chromatic dispersion glint on curved edges
  materialPreset: GlassMaterialPreset; // Global obsidian-glass finish preset
  uiStyle: AppUiStyle;     // 'liquid_glass' (Apple Liquid Glass) | 'liner' (Minimalista Uniforme estilo Liner)
  buttonStyle: GlassButtonStyle; // Mochy-Music ButtonStyles.kt adaptation
  cornerStyle: GlassCornerStyle; // Mochy-Music LiquidSurface corner language
  coverTint: boolean;      // Mochy-Music CoverTint: tint active buttons/inputs from album cover
  liquidPress: boolean;    // Mochy-Music LiquidTouch tactile elastic press compression
}

export const GLASS_PROFILE_PRESETS: Record<
  GlassGpuProfile,
  Pick<
    GlassAppearanceSettings,
    'blurPx' | 'tintOpacity' | 'frostLevel' | 'liteMode' | 'rainbowEdge' | 'causticBevel'
  >
> = {
  performance: {
    blurPx: 8,
    tintOpacity: 0.26,
    frostLevel: 1.0,
    liteMode: true,
    rainbowEdge: false,
    causticBevel: false,
  },
  balanced: {
    blurPx: 24,
    tintOpacity: 0.16,
    frostLevel: 1.45,
    liteMode: false,
    rainbowEdge: true,
    causticBevel: false,
  },
  quality: {
    blurPx: 40,
    tintOpacity: 0.18,
    frostLevel: 1.85,
    liteMode: false,
    rainbowEdge: true,
    causticBevel: true,
  },
};

export function profileToPerformanceTier(profile: GlassGpuProfile): 'eco' | 'medium' | 'high' {
  if (profile === 'performance') return 'eco';
  if (profile === 'quality') return 'high';
  return 'medium';
}

const STORAGE_KEY = 'aura3d_glass_appearance_v1';

export const DEFAULT_GLASS_APPEARANCE: GlassAppearanceSettings = {
  profile: 'balanced',
  blurPx: 32,
  tintOpacity: 0.16,
  frostLevel: 1.55,
  liteMode: false,
  oledBlack: false,
  canvasBackdrop: false,
  rainbowEdge: true,
  causticBevel: true,
  materialPreset: 'caustic',
  uiStyle: 'liquid_glass',
  buttonStyle: 'glass',
  cornerStyle: 'organic',
  coverTint: true,
  liquidPress: true,
};

function loadSettings(): GlassAppearanceSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_GLASS_APPEARANCE };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GLASS_APPEARANCE };
    const parsed = JSON.parse(raw) as Partial<GlassAppearanceSettings>;
    const inferredProfile: GlassGpuProfile =
      parsed.profile === 'performance' || parsed.profile === 'balanced' || parsed.profile === 'quality'
        ? parsed.profile
        : parsed.liteMode
          ? 'performance'
          : 'balanced';
    return {
      profile: inferredProfile,
      blurPx: typeof parsed.blurPx === 'number' ? Math.max(8, Math.min(44, parsed.blurPx)) : DEFAULT_GLASS_APPEARANCE.blurPx,
      tintOpacity:
        typeof parsed.tintOpacity === 'number'
          ? Math.max(0.02, Math.min(0.35, parsed.tintOpacity))
          : DEFAULT_GLASS_APPEARANCE.tintOpacity,
      frostLevel:
        typeof parsed.frostLevel === 'number'
          ? Math.max(0.8, Math.min(2.2, parsed.frostLevel))
          : DEFAULT_GLASS_APPEARANCE.frostLevel,
      liteMode: Boolean(parsed.liteMode),
      oledBlack: Boolean(parsed.oledBlack),
      canvasBackdrop: Boolean(parsed.canvasBackdrop),
      rainbowEdge:
        typeof parsed.rainbowEdge === 'boolean'
          ? parsed.rainbowEdge
          : inferredProfile !== 'performance',
      causticBevel:
        typeof parsed.causticBevel === 'boolean'
          ? parsed.causticBevel
          : inferredProfile !== 'performance',
      materialPreset:
        parsed.materialPreset === 'caustic' ||
        parsed.materialPreset === 'mercury' ||
        parsed.materialPreset === 'sapphire' ||
        parsed.materialPreset === 'gold' ||
        parsed.materialPreset === 'amethyst' ||
        parsed.materialPreset === 'titanium'
          ? parsed.materialPreset
          : parsed.causticBevel === false
            ? 'mercury'
            : 'caustic',
      uiStyle: parsed.uiStyle === 'liner' ? 'liner' : 'liquid_glass',
      buttonStyle:
        parsed.buttonStyle === 'expressive' ||
        parsed.buttonStyle === 'tonal' ||
        parsed.buttonStyle === 'minimal' ||
        parsed.buttonStyle === 'glass'
          ? parsed.buttonStyle
          : DEFAULT_GLASS_APPEARANCE.buttonStyle,
      cornerStyle:
        parsed.cornerStyle === 'pill' ||
        parsed.cornerStyle === 'crisp' ||
        parsed.cornerStyle === 'organic'
          ? parsed.cornerStyle
          : DEFAULT_GLASS_APPEARANCE.cornerStyle,
      coverTint:
        typeof parsed.coverTint === 'boolean'
          ? parsed.coverTint
          : DEFAULT_GLASS_APPEARANCE.coverTint,
      liquidPress:
        typeof parsed.liquidPress === 'boolean'
          ? parsed.liquidPress
          : DEFAULT_GLASS_APPEARANCE.liquidPress,
    };
  } catch {
    return { ...DEFAULT_GLASS_APPEARANCE };
  }
}

let current: GlassAppearanceSettings = loadSettings();
const listeners = new Set<() => void>();

export function applyGlassAppearanceToDom(settings: GlassAppearanceSettings = current): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isCustom =
    settings.blurPx !== DEFAULT_GLASS_APPEARANCE.blurPx ||
    settings.tintOpacity !== DEFAULT_GLASS_APPEARANCE.tintOpacity ||
    settings.frostLevel !== DEFAULT_GLASS_APPEARANCE.frostLevel;

  if (isCustom) {
    root.setAttribute('data-glass-custom', '1');
    root.style.setProperty('--aura-glass-blur', `${settings.blurPx}px`);
    root.style.setProperty('--aura-glass-tint', `${settings.tintOpacity}`);
    root.style.setProperty('--aura-glass-frost', `${settings.frostLevel}`);
  } else {
    root.removeAttribute('data-glass-custom');
    root.style.removeProperty('--aura-glass-blur');
    root.style.removeProperty('--aura-glass-tint');
    root.style.removeProperty('--aura-glass-frost');
  }

  if (settings.liteMode) {
    root.setAttribute('data-glass-lite', '1');
  } else {
    root.removeAttribute('data-glass-lite');
  }

  if (settings.oledBlack) {
    root.setAttribute('data-oled-black', '1');
  } else {
    root.removeAttribute('data-oled-black');
  }

  root.setAttribute('data-ui-style', settings.uiStyle === 'liner' ? 'liner' : 'liquid_glass');
  if (settings.rainbowEdge && !settings.liteMode) {
    root.setAttribute('data-glass-rainbow', '1');
  } else {
    root.removeAttribute('data-glass-rainbow');
  }
  if (settings.causticBevel && !settings.liteMode) {
    root.setAttribute('data-caustic-bevel', '1');
  } else {
    root.removeAttribute('data-caustic-bevel');
  }
  root.setAttribute('data-glass-material', settings.materialPreset || 'caustic');
  root.setAttribute('data-glass-profile', settings.profile);
  root.setAttribute('data-button-style', settings.buttonStyle || 'glass');
  root.setAttribute('data-corner-style', settings.cornerStyle || 'organic');
  if (settings.coverTint) {
    root.setAttribute('data-cover-tint', '1');
  } else {
    root.removeAttribute('data-cover-tint');
  }
  if (settings.liquidPress) {
    root.setAttribute('data-liquid-press', '1');
  } else {
    root.removeAttribute('data-liquid-press');
  }
  root.setAttribute(
    'data-glass-tier',
    settings.profile === 'performance'
      ? 'low'
      : settings.profile === 'quality'
        ? 'high'
        : 'balanced'
  );
}

let scrollFreezeTimer: ReturnType<typeof setTimeout> | null = null;
let motionFreezeTimer: ReturnType<typeof setTimeout> | null = null;

/** Reduce temporalmente el coste de blur del vidrio durante scrolls rápidos (estilo Square ScrollActivity). */
export function notifyGlassScrollActivity(holdMs = 140): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-glass-scrolling', '1');
  if (scrollFreezeTimer) clearTimeout(scrollFreezeTimer);
  scrollFreezeTimer = setTimeout(() => {
    document.documentElement.removeAttribute('data-glass-scrolling');
    scrollFreezeTimer = null;
  }, holdMs);
}

/**
 * Congela temporalmente el coste del backdrop-filter mientras un drawer, modal o popover
 * viaja en pantalla (técnica Square `55af88a` / `0a2b5df`: cero re-blur frame a frame durante el movimiento).
 */
export function notifyGlassMotionActivity(holdMs = 190): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-glass-moving', '1');
  if (motionFreezeTimer) clearTimeout(motionFreezeTimer);
  motionFreezeTimer = setTimeout(() => {
    document.documentElement.removeAttribute('data-glass-moving');
    motionFreezeTimer = null;
  }, holdMs);
}

// Aplicar configuración guardada al iniciar la app
if (typeof document !== 'undefined') {
  applyGlassAppearanceToDom(current);
}

export const glassAppearanceService = {
  get(): GlassAppearanceSettings {
    return current;
  },
  update(patch: Partial<GlassAppearanceSettings>): GlassAppearanceSettings {
    const prevUiStyle = current.uiStyle;
    current = { ...current, ...patch };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
      } catch {
        /* ignorar */
      }
      // Al cambiar de arquitectura (Liquid Glass <-> Liner), liberar cachés temporales de RAM/VRAM al instante
      if (patch.uiStyle && patch.uiStyle !== prevUiStyle) {
        window.dispatchEvent(new CustomEvent('aura:purge-memory-caches'));
      }
    }
    applyGlassAppearanceToDom(current);
    listeners.forEach((fn) => fn());
    return { ...current };
  },
  setProfile(profile: GlassGpuProfile): GlassAppearanceSettings {
    const preset = GLASS_PROFILE_PRESETS[profile];
    return this.update({
      profile,
      blurPx: preset.blurPx,
      tintOpacity: preset.tintOpacity,
      frostLevel: preset.frostLevel,
      liteMode: preset.liteMode,
      rainbowEdge: preset.rainbowEdge,
      causticBevel: preset.causticBevel,
    });
  },
  reset(): GlassAppearanceSettings {
    return this.update({ ...DEFAULT_GLASS_APPEARANCE });
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
