import { create } from 'zustand';

export type MochyTab = 'home' | 'search' | 'library' | 'local';
export type MochyRightPane = 'queue' | 'lyrics' | null;
export type MochyPlayerLayout = 'square' | 'edge';
export type MochyBackdropStyle = 'ambient' | 'warp';
export type MochyGlassPreset = 'obsidian' | 'sapphire' | 'mercury' | 'solid';
export type MochyGlassIntensity = 'subtle' | 'balanced' | 'deep';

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
}

function loadGlassPrefs(): PersistedGlassPrefs {
  const defaults: PersistedGlassPrefs = {
    glassPreset: 'obsidian',
    glassIntensity: 'balanced',
    ambientCoverTint: true,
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
    return {
      glassPreset: preset,
      glassIntensity: intensity,
      ambientCoverTint: parsed.ambientCoverTint !== false,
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
}

export const useMochyStore = create<MochyShellState>((set) => ({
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
  setGlassPreset: (glassPreset) =>
    set((s) => {
      persistGlassPrefs({
        glassPreset,
        glassIntensity: s.glassIntensity,
        ambientCoverTint: s.ambientCoverTint,
      });
      return { glassPreset };
    }),
  setGlassIntensity: (glassIntensity) =>
    set((s) => {
      persistGlassPrefs({
        glassPreset: s.glassPreset,
        glassIntensity,
        ambientCoverTint: s.ambientCoverTint,
      });
      return { glassIntensity };
    }),
  setAmbientCoverTint: (ambientCoverTint) =>
    set((s) => {
      persistGlassPrefs({
        glassPreset: s.glassPreset,
        glassIntensity: s.glassIntensity,
        ambientCoverTint,
      });
      return { ambientCoverTint };
    }),
}));
