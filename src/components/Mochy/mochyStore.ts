import { create } from 'zustand';
import { audioEngine } from '../../services/audioEngine';

export type MochyTab = 'home' | 'search' | 'library' | 'local';
export type MochyRightPane = 'queue' | 'lyrics' | null;
export type MochyPlayerLayout = 'square' | 'edge';
export type MochyBackdropStyle = 'ambient' | 'warp';
export type MochyGlassPreset = 'obsidian' | 'sapphire' | 'mercury' | 'solid';
export type MochyGlassIntensity = 'subtle' | 'balanced' | 'deep';
export type MochyAudioQuality = 'auto' | 'high' | 'low';
export type MochyCoverRounding = 'sharp' | 'rounded' | 'soft';
export type MochyAppLanguage = 'es' | 'en';
export type MochyEqGains = [number, number, number, number, number, number];

export interface MochyEqPreset {
  id: string;
  name: string;
  gains: MochyEqGains;
}

/** Layout exacto de 6 bandas de `ryukeicii/Mochy-Desktop` (`settings_prefs.rs`) */
export const MOCHY_EQ_FREQS: readonly number[] = [60, 230, 910, 3600, 7500, 14000];
export const MOCHY_EQ_LABELS: readonly string[] = ['60', '230', '910', '3.6k', '7.5k', '14k'];

export const MOCHY_EQ_PRESETS: readonly MochyEqPreset[] = [
  { id: 'flat', name: 'Flat', gains: [0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Bass Boost', gains: [5.5, 3.0, 0, -0.5, 0.5, 1.0] },
  { id: 'vocal', name: 'Vocal', gains: [-1.5, 0.5, 3.5, 4.0, 1.5, -0.5] },
  { id: 'warm', name: 'Warm', gains: [3.0, 2.5, 0.5, -1.5, -2.0, -2.5] },
  { id: 'bright', name: 'Bright', gains: [-1.0, 0, 1.0, 2.5, 4.0, 4.5] },
  { id: 'vshape', name: 'V-Shape', gains: [4.5, 1.5, -2.5, -1.0, 2.5, 4.5] },
  { id: 'late', name: 'Late Night', gains: [-3.5, 1.0, 2.0, 1.5, -1.0, -3.0] },
];

const ENGINE_10_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/**
 * Mapea las 6 bandas de Mochy + Auto-Preamp anti-clipping sobre la cadena
 * biquad de 10 bandas de `audioEngine` usando interpolación logarítmica de frecuencia.
 */
export function applyMochyEqToAudioEngine(params: {
  eqEnabled: boolean;
  eqAutoPreamp: boolean;
  eqPreampDb: number;
  eqGains: MochyEqGains;
}): void {
  const { eqEnabled, eqAutoPreamp, eqPreampDb, eqGains } = params;
  if (!eqEnabled) {
    for (let i = 0; i < ENGINE_10_FREQS.length; i++) {
      audioEngine.setBandGain(i, 0);
    }
    return;
  }

  const logSrc = MOCHY_EQ_FREQS.map((f) => Math.log2(f));
  const peakBoost = Math.max(0, ...eqGains);
  const effectivePreamp = eqAutoPreamp ? eqPreampDb - peakBoost : eqPreampDb;

  for (let i = 0; i < ENGINE_10_FREQS.length; i++) {
    const lf = Math.log2(ENGINE_10_FREQS[i]);
    let interpolated: number;
    if (lf <= logSrc[0]) {
      interpolated = eqGains[0];
    } else if (lf >= logSrc[logSrc.length - 1]) {
      interpolated = eqGains[eqGains.length - 1];
    } else {
      let seg = 0;
      while (seg < logSrc.length - 2 && lf > logSrc[seg + 1]) seg++;
      const t = (lf - logSrc[seg]) / (logSrc[seg + 1] - logSrc[seg]);
      interpolated = eqGains[seg] + (eqGains[seg + 1] - eqGains[seg]) * t;
    }
    const finalDb = Math.max(-12, Math.min(12, interpolated + effectivePreamp));
    audioEngine.setBandGain(i, Math.round(finalDb * 10) / 10);
  }
}

export interface MochyCollectionRoute {
  kind: 'liked' | 'local-playlist' | 'spotify-playlist' | 'spotify-album' | 'youtube-playlist';
  id: string;
  title: string;
  coverUrl?: string;
  uri?: string;
}

const GLASS_PREFS_KEY = 'aura3d_mochy_glass_v1';

interface PersistedGlassPrefs {
  glassPreset: MochyGlassPreset;
  glassIntensity: MochyGlassIntensity;
  ambientCoverTint: boolean;
  animatedCoversEnabled: boolean;
  pauseWhenMuted: boolean;
  audioQuality: MochyAudioQuality;
  eqEnabled: boolean;
  eqAutoPreamp: boolean;
  eqPreampDb: number;
  eqPresetId: string;
  eqGains: MochyEqGains;
  saveLastState: boolean;
  keepShuffleOn: boolean;
  lyricsTextScale: number;
  lyricsDistanceBlur: boolean;
  lyricsHighQualityBloom: boolean;
  coverRounding: MochyCoverRounding;
  autoAdvanceHero: boolean;
  animatedAmbientBackdrop: boolean;
  animationsEnabled: boolean;
  blurEnabled: boolean;
  hideExplicitSongs: boolean;
  dataSaver: boolean;
  appLanguage: MochyAppLanguage;
  backgroundRestriction: boolean;
}

function sanitizeEqGains(raw: unknown): MochyEqGains {
  if (!Array.isArray(raw) || raw.length !== 6) return [0, 0, 0, 0, 0, 0];
  return [0, 1, 2, 3, 4, 5].map((i) => {
    const n = Number(raw[i]);
    return Number.isFinite(n) ? Math.max(-12, Math.min(12, Math.round(n * 10) / 10)) : 0;
  }) as MochyEqGains;
}

function loadGlassPrefs(): PersistedGlassPrefs {
  const defaults: PersistedGlassPrefs = {
    glassPreset: 'obsidian',
    glassIntensity: 'balanced',
    ambientCoverTint: true,
    animatedCoversEnabled: true,
    pauseWhenMuted: false,
    audioQuality: 'auto',
    eqEnabled: false,
    eqAutoPreamp: true,
    eqPreampDb: 0,
    eqPresetId: 'flat',
    eqGains: [0, 0, 0, 0, 0, 0],
    saveLastState: true,
    keepShuffleOn: false,
    lyricsTextScale: 1.0,
    lyricsDistanceBlur: true,
    lyricsHighQualityBloom: true,
    coverRounding: 'rounded',
    autoAdvanceHero: true,
    animatedAmbientBackdrop: true,
    animationsEnabled: true,
    blurEnabled: true,
    hideExplicitSongs: false,
    dataSaver: false,
    appLanguage: 'es',
    backgroundRestriction: true,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(GLASS_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedGlassPrefs>;
    const preset: MochyGlassPreset =
      parsed.glassPreset === 'obsidian' ||
      parsed.glassPreset === 'sapphire' ||
      parsed.glassPreset === 'mercury' ||
      parsed.glassPreset === 'solid'
        ? parsed.glassPreset
        : defaults.glassPreset;
    const intensity: MochyGlassIntensity =
      parsed.glassIntensity === 'subtle' ||
      parsed.glassIntensity === 'balanced' ||
      parsed.glassIntensity === 'deep'
        ? parsed.glassIntensity
        : defaults.glassIntensity;
    const audioQuality: MochyAudioQuality =
      parsed.audioQuality === 'auto' ||
      parsed.audioQuality === 'high' ||
      parsed.audioQuality === 'low'
        ? parsed.audioQuality
        : defaults.audioQuality;
    const eqPreampDb = Number.isFinite(Number(parsed.eqPreampDb))
      ? Math.max(-12, Math.min(12, Math.round(Number(parsed.eqPreampDb) * 10) / 10))
      : 0;
    const lyricsTextScale = Number.isFinite(Number(parsed.lyricsTextScale))
      ? Math.max(0.8, Math.min(1.35, Math.round(Number(parsed.lyricsTextScale) * 20) / 20))
      : 1.0;
    const coverRounding: MochyCoverRounding =
      parsed.coverRounding === 'sharp' ||
      parsed.coverRounding === 'rounded' ||
      parsed.coverRounding === 'soft'
        ? parsed.coverRounding
        : defaults.coverRounding;
    const appLanguage: MochyAppLanguage =
      parsed.appLanguage === 'es' || parsed.appLanguage === 'en'
        ? parsed.appLanguage
        : defaults.appLanguage;
    return {
      glassPreset: preset,
      glassIntensity: intensity,
      ambientCoverTint: parsed.ambientCoverTint !== false,
      animatedCoversEnabled: parsed.animatedCoversEnabled !== false,
      pauseWhenMuted: Boolean(parsed.pauseWhenMuted),
      audioQuality,
      eqEnabled: Boolean(parsed.eqEnabled),
      eqAutoPreamp: parsed.eqAutoPreamp !== false,
      eqPreampDb,
      eqPresetId: typeof parsed.eqPresetId === 'string' ? parsed.eqPresetId : 'flat',
      eqGains: sanitizeEqGains(parsed.eqGains),
      saveLastState: parsed.saveLastState !== false,
      keepShuffleOn: Boolean(parsed.keepShuffleOn),
      lyricsTextScale,
      lyricsDistanceBlur: parsed.lyricsDistanceBlur !== false,
      lyricsHighQualityBloom: parsed.lyricsHighQualityBloom !== false,
      coverRounding,
      autoAdvanceHero: parsed.autoAdvanceHero !== false,
      animatedAmbientBackdrop: parsed.animatedAmbientBackdrop !== false,
      animationsEnabled: parsed.animationsEnabled !== false,
      blurEnabled: parsed.blurEnabled !== false,
      hideExplicitSongs: Boolean(parsed.hideExplicitSongs),
      dataSaver: Boolean(parsed.dataSaver),
      appLanguage,
      backgroundRestriction: parsed.backgroundRestriction !== false,
    };
  } catch {
    return defaults;
  }
}

function persistGlassPrefs(prefs: PersistedGlassPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GLASS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignorar */
  }
}

function extractPersisted(s: MochyShellState): PersistedGlassPrefs {
  return {
    glassPreset: s.glassPreset,
    glassIntensity: s.glassIntensity,
    ambientCoverTint: s.ambientCoverTint,
    animatedCoversEnabled: s.animatedCoversEnabled,
    pauseWhenMuted: s.pauseWhenMuted,
    audioQuality: s.audioQuality,
    eqEnabled: s.eqEnabled,
    eqAutoPreamp: s.eqAutoPreamp,
    eqPreampDb: s.eqPreampDb,
    eqPresetId: s.eqPresetId,
    eqGains: s.eqGains,
    saveLastState: s.saveLastState,
    keepShuffleOn: s.keepShuffleOn,
    lyricsTextScale: s.lyricsTextScale,
    lyricsDistanceBlur: s.lyricsDistanceBlur,
    lyricsHighQualityBloom: s.lyricsHighQualityBloom,
    coverRounding: s.coverRounding,
    autoAdvanceHero: s.autoAdvanceHero,
    animatedAmbientBackdrop: s.animatedAmbientBackdrop,
    animationsEnabled: s.animationsEnabled,
    blurEnabled: s.blurEnabled,
    hideExplicitSongs: s.hideExplicitSongs,
    dataSaver: s.dataSaver,
    appLanguage: s.appLanguage,
    backgroundRestriction: s.backgroundRestriction,
  };
}

const initialGlass = loadGlassPrefs();

interface MochyShellState {
  tab: MochyTab;
  sidebarExpanded: boolean;
  rightPane: MochyRightPane;
  fullPlayerOpen: boolean;
  settingsOpen: boolean;
  lyricsEditorOpen: boolean;
  collectionRoute: MochyCollectionRoute | null;
  artistRoute: { name: string; imageUrl?: string } | null;
  playerLayout: MochyPlayerLayout;
  backdropStyle: MochyBackdropStyle;
  glassPreset: MochyGlassPreset;
  glassIntensity: MochyGlassIntensity;
  ambientCoverTint: boolean;
  animatedCoversEnabled: boolean;
  pauseWhenMuted: boolean;
  audioQuality: MochyAudioQuality;
  eqEnabled: boolean;
  eqAutoPreamp: boolean;
  eqPreampDb: number;
  eqPresetId: string;
  eqGains: MochyEqGains;
  saveLastState: boolean;
  keepShuffleOn: boolean;
  lyricsTextScale: number;
  lyricsDistanceBlur: boolean;
  lyricsHighQualityBloom: boolean;
  coverRounding: MochyCoverRounding;
  autoAdvanceHero: boolean;
  animatedAmbientBackdrop: boolean;
  animationsEnabled: boolean;
  blurEnabled: boolean;
  hideExplicitSongs: boolean;
  dataSaver: boolean;
  appLanguage: MochyAppLanguage;
  backgroundRestriction: boolean;

  setTab: (tab: MochyTab) => void;
  toggleSidebar: () => void;
  setSidebarExpanded: (expanded: boolean) => void;
  setRightPane: (pane: MochyRightPane) => void;
  toggleRightPane: (pane: Exclude<MochyRightPane, null>) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setLyricsEditorOpen: (open: boolean) => void;
  openCollection: (route: MochyCollectionRoute | null) => void;
  openArtist: (artist: { name: string; imageUrl?: string } | null) => void;
  setPlayerLayout: (layout: MochyPlayerLayout) => void;
  setBackdropStyle: (style: MochyBackdropStyle) => void;
  setGlassPreset: (preset: MochyGlassPreset) => void;
  setGlassIntensity: (intensity: MochyGlassIntensity) => void;
  setAmbientCoverTint: (enabled: boolean) => void;
  setAnimatedCoversEnabled: (enabled: boolean) => void;
  setPauseWhenMuted: (enabled: boolean) => void;
  setAudioQuality: (quality: MochyAudioQuality) => void;
  setEqEnabled: (enabled: boolean) => void;
  setEqAutoPreamp: (enabled: boolean) => void;
  setEqPreampDb: (db: number) => void;
  setEqBandGain: (bandIndex: number, db: number) => void;
  applyEqPreset: (presetId: string) => void;
  setSaveLastState: (enabled: boolean) => void;
  setKeepShuffleOn: (enabled: boolean) => void;
  setLyricsTextScale: (scale: number) => void;
  setLyricsDistanceBlur: (enabled: boolean) => void;
  setLyricsHighQualityBloom: (enabled: boolean) => void;
  setCoverRounding: (rounding: MochyCoverRounding) => void;
  setAutoAdvanceHero: (enabled: boolean) => void;
  setAnimatedAmbientBackdrop: (enabled: boolean) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  setBlurEnabled: (enabled: boolean) => void;
  setHideExplicitSongs: (enabled: boolean) => void;
  setDataSaver: (enabled: boolean) => void;
  setAppLanguage: (lang: MochyAppLanguage) => void;
  setBackgroundRestriction: (enabled: boolean) => void;
}

export const useMochyStore = create<MochyShellState>((set) => {
  const updatePersisted = (patch: Partial<PersistedGlassPrefs>) =>
    set((s) => {
      const next = { ...s, ...patch };
      persistGlassPrefs(extractPersisted(next));
      return patch;
    });

  return {
    tab: 'home',
    sidebarExpanded: true,
    rightPane: 'queue',
    fullPlayerOpen: false,
    settingsOpen: false,
    lyricsEditorOpen: false,
    collectionRoute: null,
    artistRoute: null,
    playerLayout: 'square',
    backdropStyle: 'ambient',
    glassPreset: initialGlass.glassPreset,
    glassIntensity: initialGlass.glassIntensity,
    ambientCoverTint: initialGlass.ambientCoverTint,
    animatedCoversEnabled: initialGlass.animatedCoversEnabled,
    pauseWhenMuted: initialGlass.pauseWhenMuted,
    audioQuality: initialGlass.audioQuality,
    eqEnabled: initialGlass.eqEnabled,
    eqAutoPreamp: initialGlass.eqAutoPreamp,
    eqPreampDb: initialGlass.eqPreampDb,
    eqPresetId: initialGlass.eqPresetId,
    eqGains: initialGlass.eqGains,
    saveLastState: initialGlass.saveLastState,
    keepShuffleOn: initialGlass.keepShuffleOn,
    lyricsTextScale: initialGlass.lyricsTextScale,
    lyricsDistanceBlur: initialGlass.lyricsDistanceBlur,
    lyricsHighQualityBloom: initialGlass.lyricsHighQualityBloom,
    coverRounding: initialGlass.coverRounding,
    autoAdvanceHero: initialGlass.autoAdvanceHero,
    animatedAmbientBackdrop: initialGlass.animatedAmbientBackdrop,
    animationsEnabled: initialGlass.animationsEnabled,
    blurEnabled: initialGlass.blurEnabled,
    hideExplicitSongs: initialGlass.hideExplicitSongs,
    dataSaver: initialGlass.dataSaver,
    appLanguage: initialGlass.appLanguage,
    backgroundRestriction: initialGlass.backgroundRestriction,

    setTab: (tab) => set({ tab, collectionRoute: null, artistRoute: null }),
    toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),
    setSidebarExpanded: (sidebarExpanded) => set({ sidebarExpanded }),
    setRightPane: (rightPane) => set({ rightPane }),
    toggleRightPane: (pane) =>
      set((s) => ({ rightPane: s.rightPane === pane ? null : pane })),
    setFullPlayerOpen: (fullPlayerOpen) => set({ fullPlayerOpen }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setLyricsEditorOpen: (lyricsEditorOpen) => set({ lyricsEditorOpen }),
    openCollection: (collectionRoute) => set({ collectionRoute, artistRoute: null }),
    openArtist: (artistRoute) => set({ artistRoute, collectionRoute: null }),
    setPlayerLayout: (playerLayout) => set({ playerLayout }),
    setBackdropStyle: (backdropStyle) => set({ backdropStyle }),
    setGlassPreset: (glassPreset) => updatePersisted({ glassPreset }),
    setGlassIntensity: (glassIntensity) => updatePersisted({ glassIntensity }),
    setAmbientCoverTint: (ambientCoverTint) => updatePersisted({ ambientCoverTint }),
    setAnimatedCoversEnabled: (animatedCoversEnabled) => updatePersisted({ animatedCoversEnabled }),
    setPauseWhenMuted: (pauseWhenMuted) => updatePersisted({ pauseWhenMuted }),
    setAudioQuality: (audioQuality) => updatePersisted({ audioQuality }),
    setEqEnabled: (eqEnabled) => updatePersisted({ eqEnabled }),
    setEqAutoPreamp: (eqAutoPreamp) => updatePersisted({ eqAutoPreamp }),
    setEqPreampDb: (db) =>
      updatePersisted({
        eqPreampDb: Math.max(-12, Math.min(12, Math.round(db * 10) / 10)),
      }),
    setEqBandGain: (bandIndex, db) =>
      set((s) => {
        if (bandIndex < 0 || bandIndex >= 6) return s;
        const clamped = Math.max(-12, Math.min(12, Math.round(db * 10) / 10));
        const eqGains = [...s.eqGains] as MochyEqGains;
        eqGains[bandIndex] = clamped;
        const patch = { eqGains, eqPresetId: 'custom' };
        persistGlassPrefs(extractPersisted({ ...s, ...patch }));
        return patch;
      }),
    applyEqPreset: (presetId) =>
      set((s) => {
        const preset = MOCHY_EQ_PRESETS.find((p) => p.id === presetId) ?? MOCHY_EQ_PRESETS[0];
        const patch = {
          eqPresetId: preset.id,
          eqGains: [...preset.gains] as MochyEqGains,
        };
        persistGlassPrefs(extractPersisted({ ...s, ...patch }));
        return patch;
      }),
    setSaveLastState: (saveLastState) => updatePersisted({ saveLastState }),
    setKeepShuffleOn: (keepShuffleOn) => updatePersisted({ keepShuffleOn }),
    setLyricsTextScale: (scale) =>
      updatePersisted({
        lyricsTextScale: Math.max(0.8, Math.min(1.35, Math.round(scale * 20) / 20)),
      }),
    setLyricsDistanceBlur: (lyricsDistanceBlur) => updatePersisted({ lyricsDistanceBlur }),
    setLyricsHighQualityBloom: (lyricsHighQualityBloom) =>
      updatePersisted({ lyricsHighQualityBloom }),
    setCoverRounding: (coverRounding) => updatePersisted({ coverRounding }),
    setAutoAdvanceHero: (autoAdvanceHero) => updatePersisted({ autoAdvanceHero }),
    setAnimatedAmbientBackdrop: (animatedAmbientBackdrop) =>
      updatePersisted({ animatedAmbientBackdrop }),
    setAnimationsEnabled: (animationsEnabled) => updatePersisted({ animationsEnabled }),
    setBlurEnabled: (blurEnabled) => updatePersisted({ blurEnabled }),
    setHideExplicitSongs: (hideExplicitSongs) => updatePersisted({ hideExplicitSongs }),
    setDataSaver: (dataSaver) => updatePersisted({ dataSaver }),
    setAppLanguage: (appLanguage) => updatePersisted({ appLanguage }),
    setBackgroundRestriction: (backgroundRestriction) =>
      updatePersisted({ backgroundRestriction }),
  };
});
