import { create } from 'zustand';

export type EdgeLightMode = 'perimeter25' | 'orbit' | 'pulse' | 'off';

interface AestheticState {
  edgeLightMode: EdgeLightMode;
  isCoverFlowOpen: boolean;
  livingAlbumBackdrop: boolean;
  floatingLyricsStrip: boolean;
  setEdgeLightMode: (mode: EdgeLightMode) => void;
  cycleEdgeLightMode: () => void;
  setCoverFlowOpen: (open: boolean) => void;
  toggleCoverFlow: () => void;
  setLivingAlbumBackdrop: (enabled: boolean) => void;
  toggleLivingAlbumBackdrop: () => void;
  setFloatingLyricsStrip: (enabled: boolean) => void;
  toggleFloatingLyricsStrip: () => void;
}

const STORAGE_KEY = 'aura3d_aesthetic_v1';
const EDGE_MODES: EdgeLightMode[] = ['perimeter25', 'orbit', 'pulse', 'off'];

function loadSaved(): Partial<Pick<AestheticState, 'edgeLightMode' | 'livingAlbumBackdrop' | 'floatingLyricsStrip'>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function persist(next: Pick<AestheticState, 'edgeLightMode' | 'livingAlbumBackdrop' | 'floatingLyricsStrip'>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* almacenamiento restringido */
  }
}

const initial = loadSaved();

export const useAestheticStore = create<AestheticState>((set, get) => ({
  edgeLightMode: initial.edgeLightMode ?? 'perimeter25',
  isCoverFlowOpen: false,
  livingAlbumBackdrop: initial.livingAlbumBackdrop ?? true,
  floatingLyricsStrip: initial.floatingLyricsStrip ?? false,

  setEdgeLightMode: (edgeLightMode) => {
    set({ edgeLightMode });
    const s = get();
    persist({
      edgeLightMode,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
    });
  },

  cycleEdgeLightMode: () => {
    const current = get().edgeLightMode;
    const next = EDGE_MODES[(EDGE_MODES.indexOf(current) + 1) % EDGE_MODES.length];
    get().setEdgeLightMode(next);
  },

  setCoverFlowOpen: (isCoverFlowOpen) => set({ isCoverFlowOpen }),
  toggleCoverFlow: () => set((s) => ({ isCoverFlowOpen: !s.isCoverFlowOpen })),

  setLivingAlbumBackdrop: (livingAlbumBackdrop) => {
    set({ livingAlbumBackdrop });
    const s = get();
    persist({
      edgeLightMode: s.edgeLightMode,
      livingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
    });
  },

  toggleLivingAlbumBackdrop: () => get().setLivingAlbumBackdrop(!get().livingAlbumBackdrop),

  setFloatingLyricsStrip: (floatingLyricsStrip) => {
    set({ floatingLyricsStrip });
    const s = get();
    persist({
      edgeLightMode: s.edgeLightMode,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      floatingLyricsStrip,
    });
  },

  toggleFloatingLyricsStrip: () => get().setFloatingLyricsStrip(!get().floatingLyricsStrip),
}));
