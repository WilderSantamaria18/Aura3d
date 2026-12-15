export type GlassGpuProfile = 'performance' | 'balanced' | 'quality';

export interface GlassAppearanceSettings {
  profile: GlassGpuProfile;
  blurPx: number;      // 12..40 (default 32)
  tintOpacity: number; // 0.04..0.28 (default 0.16)
  frostLevel: number;  // 0.8..2.0 saturate (default 1.55)
  liteMode: boolean;       // lighter glass for low-end devices
  oledBlack: boolean;      // pure #000000 background for AMOLED
  canvasBackdrop: boolean; // Spotify Canvas-style ambient muted video loop
  rainbowEdge: boolean;    // Prismatic iridescent rim on cards and playback dock
}

export const GLASS_PROFILE_PRESETS: Record<
  GlassGpuProfile,
  Pick<GlassAppearanceSettings, 'blurPx' | 'tintOpacity' | 'frostLevel' | 'liteMode' | 'rainbowEdge'>
> = {
  performance: { blurPx: 10, tintOpacity: 0.24, frostLevel: 1.05, liteMode: true, rainbowEdge: false },
  balanced: { blurPx: 32, tintOpacity: 0.16, frostLevel: 1.55, liteMode: false, rainbowEdge: true },
  quality: { blurPx: 40, tintOpacity: 0.18, frostLevel: 1.85, liteMode: false, rainbowEdge: true },
};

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
  if (settings.rainbowEdge && !settings.liteMode) {
    root.setAttribute('data-glass-rainbow', '1');
  } else {
    root.removeAttribute('data-glass-rainbow');
  }
  root.setAttribute('data-glass-profile', settings.profile);
}

let scrollFreezeTimer: ReturnType<typeof setTimeout> | null = null;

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

// Aplicar configuración guardada al iniciar la app
if (typeof document !== 'undefined') {
  applyGlassAppearanceToDom(current);
}

export const glassAppearanceService = {
  get(): GlassAppearanceSettings {
    return { ...current };
  },
  update(patch: Partial<GlassAppearanceSettings>): GlassAppearanceSettings {
    current = { ...current, ...patch };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
      } catch {
        /* ignorar */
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
