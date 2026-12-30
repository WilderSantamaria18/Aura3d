import { create } from 'zustand';
import { audioEngine } from '../../services/audioEngine';
import type { Track } from '../../types/audio';

export type MochyTab = 'home' | 'search' | 'library' | 'downloads' | 'local';
export type MochyRightPane = 'queue' | 'lyrics' | null;
export type MochyPlayerLayout = 'square' | 'edge';
export type MochyBackdropStyle = 'ambient' | 'warp';
export type MochyGlassPreset = 'obsidian' | 'sapphire' | 'mercury' | 'aurora' | 'crystal' | 'solid';
export type MochyGlassIntensity = 'subtle' | 'balanced' | 'deep';
export type MochyGlassVibrancy = 'soft' | 'vivid' | 'ultra';
export type MochyCanvasSource = 'auto' | 'apple-music' | 'spotify-canvas';
export type MochyAudioQuality = 'auto' | 'high' | 'low';
export type MochyCoverRounding = 'sharp' | 'rounded' | 'soft';
export type MochyAppLanguage = 'es' | 'en';
export type MochyLyricsSyncMode = 'auto' | 'line';
export type MochyLyricsTargetLang = 'es' | 'en' | 'pt';
export type MochyAccentMode = 'album' | 'custom';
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
  kind: 'liked' | 'local-playlist' | 'spotify-playlist' | 'spotify-album' | 'youtube-playlist' | 'youtube-album';
  id: string;
  title: string;
  artist?: string;
  coverUrl?: string;
  uri?: string;
}

const GLASS_PREFS_KEY = 'aura3d_mochy_glass_v1';

interface PersistedGlassPrefs {
  glassPreset: MochyGlassPreset;
  glassIntensity: MochyGlassIntensity;
  glassBlurPx: number;
  glassTransparency: number;
  glassVibrancy: MochyGlassVibrancy;
  glassSpecularRim: boolean;
  ambientCoverTint: boolean;
  animatedCoversEnabled: boolean;
  canvasSource: MochyCanvasSource;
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
  accentMode: MochyAccentMode;
  customAccentHex: string;
  compactDensity: boolean;
  homeHiddenSections: string[];
  playerLayout: MochyPlayerLayout;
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
    glassBlurPx: 24,
    glassTransparency: 35,
    glassVibrancy: 'vivid',
    glassSpecularRim: true,
    ambientCoverTint: true,
    animatedCoversEnabled: true,
    canvasSource: 'auto',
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
    accentMode: 'album',
    customAccentHex: '#e4e4e7',
    compactDensity: false,
    homeHiddenSections: [],
    playerLayout: 'edge',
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
      parsed.glassPreset === 'aurora' ||
      parsed.glassPreset === 'crystal' ||
      parsed.glassPreset === 'solid'
        ? parsed.glassPreset
        : defaults.glassPreset;
    const intensity: MochyGlassIntensity =
      parsed.glassIntensity === 'subtle' ||
      parsed.glassIntensity === 'balanced' ||
      parsed.glassIntensity === 'deep'
        ? parsed.glassIntensity
        : defaults.glassIntensity;
    const glassBlurPx = Number.isFinite(Number(parsed.glassBlurPx))
      ? Math.max(12, Math.min(44, Math.round(Number(parsed.glassBlurPx))))
      : defaults.glassBlurPx;
    const glassTransparency = Number.isFinite(Number(parsed.glassTransparency))
      ? Math.max(0, Math.min(100, Math.round(Number(parsed.glassTransparency))))
      : defaults.glassTransparency;
    const glassVibrancy: MochyGlassVibrancy =
      parsed.glassVibrancy === 'soft' ||
      parsed.glassVibrancy === 'vivid' ||
      parsed.glassVibrancy === 'ultra'
        ? parsed.glassVibrancy
        : defaults.glassVibrancy;
    const glassSpecularRim = parsed.glassSpecularRim !== false;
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
      glassBlurPx,
      glassTransparency,
      glassVibrancy,
      glassSpecularRim,
      ambientCoverTint: parsed.ambientCoverTint !== false,
      animatedCoversEnabled: parsed.animatedCoversEnabled !== false,
      canvasSource:
        parsed.canvasSource === 'apple-music' || parsed.canvasSource === 'spotify-canvas'
          ? parsed.canvasSource
          : 'auto',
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
      accentMode: parsed.accentMode === 'custom' ? 'custom' : 'album',
      customAccentHex:
        typeof parsed.customAccentHex === 'string' && /^#[0-9a-f]{6}$/i.test(parsed.customAccentHex)
          ? parsed.customAccentHex
          : defaults.customAccentHex,
      compactDensity: Boolean(parsed.compactDensity),
      homeHiddenSections: Array.isArray(parsed.homeHiddenSections)
        ? parsed.homeHiddenSections.filter((x): x is string => typeof x === 'string')
        : [],
      playerLayout: parsed.playerLayout === 'square' ? 'square' : 'edge',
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
    glassBlurPx: s.glassBlurPx,
    glassTransparency: s.glassTransparency,
    glassVibrancy: s.glassVibrancy,
    glassSpecularRim: s.glassSpecularRim,
    ambientCoverTint: s.ambientCoverTint,
    animatedCoversEnabled: s.animatedCoversEnabled,
    canvasSource: s.canvasSource,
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
    accentMode: s.accentMode,
    customAccentHex: s.customAccentHex,
    compactDensity: s.compactDensity,
    homeHiddenSections: s.homeHiddenSections,
    playerLayout: s.playerLayout,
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
  songDetailsTrack: Track | null;
  playlistFormOpen: boolean;
  remoteModalOpen: boolean;
  collectionRoute: MochyCollectionRoute | null;
  artistRoute: { name: string; imageUrl?: string } | null;
  playerLayout: MochyPlayerLayout;
  backdropStyle: MochyBackdropStyle;
  glassPreset: MochyGlassPreset;
  glassIntensity: MochyGlassIntensity;
  glassBlurPx: number;
  glassTransparency: number;
  glassVibrancy: MochyGlassVibrancy;
  glassSpecularRim: boolean;
  ambientCoverTint: boolean;
  animatedCoversEnabled: boolean;
  canvasSource: MochyCanvasSource;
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
  accentMode: MochyAccentMode;
  customAccentHex: string;
  compactDensity: boolean;
  homeHiddenSections: string[];
  lyricsSyncMode: MochyLyricsSyncMode;
  lyricsRomanize: boolean;
  lyricsTranslate: boolean;
  lyricsTargetLang: MochyLyricsTargetLang;

  setTab: (tab: MochyTab) => void;
  toggleSidebar: () => void;
  setSidebarExpanded: (expanded: boolean) => void;
  setRightPane: (pane: MochyRightPane) => void;
  toggleRightPane: (pane: Exclude<MochyRightPane, null>) => void;
  setFullPlayerOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setLyricsEditorOpen: (open: boolean) => void;
  setSongDetailsTrack: (track: Track | null) => void;
  setPlaylistFormOpen: (open: boolean) => void;
  setRemoteModalOpen: (open: boolean) => void;
  openCollection: (route: MochyCollectionRoute | null) => void;
  openArtist: (artist: { name: string; imageUrl?: string } | null) => void;
  setPlayerLayout: (layout: MochyPlayerLayout) => void;
  setBackdropStyle: (style: MochyBackdropStyle) => void;
  setGlassPreset: (preset: MochyGlassPreset) => void;
  setGlassIntensity: (intensity: MochyGlassIntensity) => void;
  setGlassBlurPx: (px: number) => void;
  setGlassTransparency: (pct: number) => void;
  setGlassVibrancy: (vibrancy: MochyGlassVibrancy) => void;
  setGlassSpecularRim: (enabled: boolean) => void;
  setAmbientCoverTint: (enabled: boolean) => void;
  setAnimatedCoversEnabled: (enabled: boolean) => void;
  setCanvasSource: (source: MochyCanvasSource) => void;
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
  setLyricsSyncMode: (mode: MochyLyricsSyncMode) => void;
  setLyricsRomanize: (enabled: boolean) => void;
  setLyricsTranslate: (enabled: boolean) => void;
  setLyricsTargetLang: (lang: MochyLyricsTargetLang) => void;
  setCoverRounding: (rounding: MochyCoverRounding) => void;
  setAutoAdvanceHero: (enabled: boolean) => void;
  setAnimatedAmbientBackdrop: (enabled: boolean) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  setBlurEnabled: (enabled: boolean) => void;
  setHideExplicitSongs: (enabled: boolean) => void;
  setDataSaver: (enabled: boolean) => void;
  setAppLanguage: (lang: MochyAppLanguage) => void;
  setBackgroundRestriction: (enabled: boolean) => void;
  setAccentMode: (mode: MochyAccentMode) => void;
  setCustomAccentHex: (hex: string) => void;
  setCompactDensity: (enabled: boolean) => void;
  toggleHomeSectionHidden: (sectionId: string) => void;
  resetAppearanceDefaults: () => void;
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
    songDetailsTrack: null,
    playlistFormOpen: false,
    remoteModalOpen: false,
    collectionRoute: null,
    artistRoute: null,
    playerLayout: initialGlass.playerLayout,
    backdropStyle: 'warp',
    glassPreset: initialGlass.glassPreset,
    glassIntensity: initialGlass.glassIntensity,
    glassBlurPx: initialGlass.glassBlurPx,
    glassTransparency: initialGlass.glassTransparency,
    glassVibrancy: initialGlass.glassVibrancy,
    glassSpecularRim: initialGlass.glassSpecularRim,
    ambientCoverTint: initialGlass.ambientCoverTint,
    animatedCoversEnabled: initialGlass.animatedCoversEnabled,
    canvasSource: initialGlass.canvasSource,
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
    lyricsSyncMode: 'auto',
    lyricsRomanize: false,
    lyricsTranslate: false,
    lyricsTargetLang: 'es',
    coverRounding: initialGlass.coverRounding,
    autoAdvanceHero: initialGlass.autoAdvanceHero,
    animatedAmbientBackdrop: initialGlass.animatedAmbientBackdrop,
    animationsEnabled: initialGlass.animationsEnabled,
    blurEnabled: initialGlass.blurEnabled,
    hideExplicitSongs: initialGlass.hideExplicitSongs,
    dataSaver: initialGlass.dataSaver,
    appLanguage: initialGlass.appLanguage,
    backgroundRestriction: initialGlass.backgroundRestriction,
    accentMode: initialGlass.accentMode,
    customAccentHex: initialGlass.customAccentHex,
    compactDensity: initialGlass.compactDensity,
    homeHiddenSections: initialGlass.homeHiddenSections,

    setTab: (tab) => set({ tab, collectionRoute: null, artistRoute: null }),
    toggleSidebar: () => set((s) => ({ sidebarExpanded: !s.sidebarExpanded })),
    setSidebarExpanded: (sidebarExpanded) => set({ sidebarExpanded }),
    setRightPane: (rightPane) => set({ rightPane }),
    toggleRightPane: (pane) =>
      set((s) => ({ rightPane: s.rightPane === pane ? null : pane })),
    setFullPlayerOpen: (fullPlayerOpen) => set({ fullPlayerOpen }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    setLyricsEditorOpen: (lyricsEditorOpen) => set({ lyricsEditorOpen }),
    setSongDetailsTrack: (songDetailsTrack) => set({ songDetailsTrack }),
    setPlaylistFormOpen: (playlistFormOpen) => set({ playlistFormOpen }),
    setRemoteModalOpen: (remoteModalOpen) => set({ remoteModalOpen }),
    openCollection: (collectionRoute) => set({ collectionRoute, artistRoute: null }),
    openArtist: (artistRoute) => set({ artistRoute, collectionRoute: null }),
    setPlayerLayout: (playerLayout) => updatePersisted({ playerLayout }),
    setBackdropStyle: (backdropStyle) => set({ backdropStyle }),
    setGlassPreset: (glassPreset) => updatePersisted({ glassPreset }),
    setGlassIntensity: (glassIntensity) => updatePersisted({ glassIntensity }),
    setGlassBlurPx: (px) =>
      updatePersisted({ glassBlurPx: Math.max(12, Math.min(44, Math.round(px))) }),
    setGlassTransparency: (pct) =>
      updatePersisted({ glassTransparency: Math.max(0, Math.min(100, Math.round(pct))) }),
    setGlassVibrancy: (glassVibrancy) => updatePersisted({ glassVibrancy }),
    setGlassSpecularRim: (glassSpecularRim) => updatePersisted({ glassSpecularRim }),
    setAmbientCoverTint: (ambientCoverTint) => updatePersisted({ ambientCoverTint }),
    setAnimatedCoversEnabled: (animatedCoversEnabled) => updatePersisted({ animatedCoversEnabled }),
    setCanvasSource: (canvasSource) => updatePersisted({ canvasSource }),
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
    setLyricsSyncMode: (lyricsSyncMode) => set({ lyricsSyncMode }),
    setLyricsRomanize: (lyricsRomanize) => set({ lyricsRomanize }),
    setLyricsTranslate: (lyricsTranslate) => set({ lyricsTranslate }),
    setLyricsTargetLang: (lyricsTargetLang) => set({ lyricsTargetLang }),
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
    setAccentMode: (accentMode) => updatePersisted({ accentMode }),
    setCustomAccentHex: (customAccentHex) => updatePersisted({ customAccentHex }),
    setCompactDensity: (compactDensity) => updatePersisted({ compactDensity }),
    toggleHomeSectionHidden: (sectionId) =>
      set((s) => {
        const exists = s.homeHiddenSections.includes(sectionId);
        const homeHiddenSections = exists
          ? s.homeHiddenSections.filter((x) => x !== sectionId)
          : [...s.homeHiddenSections, sectionId];
        const patch = { homeHiddenSections };
        persistGlassPrefs(extractPersisted({ ...s, ...patch }));
        return patch;
      }),
    resetAppearanceDefaults: () =>
      updatePersisted({
        glassPreset: 'obsidian',
        glassIntensity: 'balanced',
        glassBlurPx: 24,
        glassTransparency: 35,
        glassVibrancy: 'vivid',
        glassSpecularRim: true,
        ambientCoverTint: true,
        blurEnabled: true,
        animatedAmbientBackdrop: true,
        accentMode: 'album',
        customAccentHex: '#e4e4e7',
        compactDensity: false,
        homeHiddenSections: [],
      }),
  };
});
