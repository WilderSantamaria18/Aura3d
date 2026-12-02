import { create } from 'zustand';

export type EdgeLightMode = 'perimeter25' | 'orbit' | 'pulse' | 'off';

export type StudioMoodId = 'cover' | 'obsidian' | 'amber' | 'cobalt' | 'emerald' | 'rose';

export interface StudioMood {
  id: StudioMoodId;
  label: string;
  desc: string;
  primary: string;
  secondary: string;
}

export const STUDIO_MOODS: StudioMood[] = [
  {
    id: 'cover',
    label: 'Portada',
    desc: 'Se adapta automáticamente a cada canción',
    primary: '#f4f6fb',
    secondary: '#64748b',
  },
  {
    id: 'obsidian',
    label: 'Obsidiana',
    desc: 'Monocromo nítido de estudio',
    primary: '#f8fafc',
    secondary: '#94a3b8',
  },
  {
    id: 'amber',
    label: 'Vinilo Ámbar',
    desc: 'Calidez analógica dorada',
    primary: '#ffb340',
    secondary: '#c2410c',
  },
  {
    id: 'cobalt',
    label: 'Cobalto',
    desc: 'Profundidad nocturna azul',
    primary: '#38bdf8',
    secondary: '#1e40af',
  },
  {
    id: 'emerald',
    label: 'Esmeralda',
    desc: 'Tono orgánico de consola',
    primary: '#34c759',
    secondary: '#0f766e',
  },
  {
    id: 'rose',
    label: 'Terciopelo',
    desc: 'Carmesí suave de escenario',
    primary: '#fb7185',
    secondary: '#9f1239',
  },
];

export function getStudioMood(id: StudioMoodId): StudioMood {
  return STUDIO_MOODS.find((m) => m.id === id) || STUDIO_MOODS[0];
}

interface AestheticState {
  edgeLightMode: EdgeLightMode;
  studioMood: StudioMoodId;
  isCoverFlowOpen: boolean;
  livingAlbumBackdrop: boolean;
  floatingLyricsStrip: boolean;
  setEdgeLightMode: (mode: EdgeLightMode) => void;
  cycleEdgeLightMode: () => void;
  setStudioMood: (mood: StudioMoodId) => void;
  setCoverFlowOpen: (open: boolean) => void;
  toggleCoverFlow: () => void;
  setLivingAlbumBackdrop: (enabled: boolean) => void;
  toggleLivingAlbumBackdrop: () => void;
  setFloatingLyricsStrip: (enabled: boolean) => void;
  toggleFloatingLyricsStrip: () => void;
}

const STORAGE_KEY = 'aura3d_aesthetic_v2';
const EDGE_MODES: EdgeLightMode[] = ['perimeter25', 'orbit', 'pulse', 'off'];

type PersistedAesthetic = Pick<
  AestheticState,
  'edgeLightMode' | 'studioMood' | 'livingAlbumBackdrop' | 'floatingLyricsStrip'
>;

function loadSaved(): Partial<PersistedAesthetic> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function persist(next: PersistedAesthetic) {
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
  studioMood: initial.studioMood ?? 'cover',
  isCoverFlowOpen: false,
  livingAlbumBackdrop: initial.livingAlbumBackdrop ?? true,
  floatingLyricsStrip: initial.floatingLyricsStrip ?? true,

  setEdgeLightMode: (edgeLightMode) => {
    set({ edgeLightMode });
    const s = get();
    persist({
      edgeLightMode,
      studioMood: s.studioMood,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
    });
  },

  cycleEdgeLightMode: () => {
    const current = get().edgeLightMode;
    const next = EDGE_MODES[(EDGE_MODES.indexOf(current) + 1) % EDGE_MODES.length];
    get().setEdgeLightMode(next);
  },

  setStudioMood: (studioMood) => {
    set({ studioMood });
    const s = get();
    persist({
      edgeLightMode: s.edgeLightMode,
      studioMood,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      floatingLyricsStrip: s.floatingLyricsStrip,
    });
  },

  setCoverFlowOpen: (isCoverFlowOpen) => set({ isCoverFlowOpen }),
  toggleCoverFlow: () => set((s) => ({ isCoverFlowOpen: !s.isCoverFlowOpen })),

  setLivingAlbumBackdrop: (livingAlbumBackdrop) => {
    set({ livingAlbumBackdrop });
    const s = get();
    persist({
      edgeLightMode: s.edgeLightMode,
      studioMood: s.studioMood,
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
      studioMood: s.studioMood,
      livingAlbumBackdrop: s.livingAlbumBackdrop,
      floatingLyricsStrip,
    });
  },

  toggleFloatingLyricsStrip: () => get().setFloatingLyricsStrip(!get().floatingLyricsStrip),
}));
