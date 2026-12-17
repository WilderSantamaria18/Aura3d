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

export type LiquifyCoverAnim = 'flip' | 'swipe' | 'off';

interface AestheticState {
  edgeLightMode: EdgeLightMode;
  studioMood: StudioMoodId;
  isCoverFlowOpen: boolean;
  /** Apartado independiente de Álbumes (carrusel) + Playlists + Buscador de artistas/playlists */
  isSpotifyHubOpen: boolean;
  /** Apartado independiente de Colección (Recientes, Favoritos, Mis Listas/Offline y Radio 24/7) */
  isCollectionOpen: boolean;
  /** True mientras algún hueco visible (MiniPlayer, Theater, CoverFlow) muestra el iframe de YouTube */
  isYouTubeVideoVisible: boolean;
  /** True mientras algún menú del HeaderBar (Estilos / Visualizadores / Fuentes / DJ) está abierto */
  isHeaderMenuOpen: boolean;
  livingAlbumBackdrop: boolean;
  floatingLyricsStrip: boolean;
  /** Refracción óptica SVG con aberración cromática RGB (Liquify glassSurface) */
  liquifyRefraction: boolean;
  /** Carátula giratoria estilo vinilo con surcos radiales */
  liquifyVinylMode: boolean;
  /** Brazo fonocaptor SVG metálico sobre el vinilo */
  liquifyTonearm: boolean;
  /** Animación de cambio de carátula: flip 3D, swipe con overshoot u off */
  liquifyCoverAnim: LiquifyCoverAnim;
  /** Mini-EQ reactivo acoplado al borde superior del Dock flotante */
  liquifyPlaybarEq: boolean;
  /** Fondo animado de discos de carátula contrarrotantes (Liquify Cover Tiles) */
  liquifyCoverTiles: boolean;
  setEdgeLightMode: (mode: EdgeLightMode) => void;
  cycleEdgeLightMode: () => void;
  setStudioMood: (mood: StudioMoodId) => void;
  setCoverFlowOpen: (open: boolean) => void;
  toggleCoverFlow: () => void;
  setSpotifyHubOpen: (open: boolean) => void;
  toggleSpotifyHub: () => void;
  setCollectionOpen: (open: boolean) => void;
  toggleCollection: () => void;
  setYouTubeVideoVisible: (visible: boolean) => void;
  setHeaderMenuOpen: (open: boolean) => void;
  setLivingAlbumBackdrop: (enabled: boolean) => void;
  toggleLivingAlbumBackdrop: () => void;
  setFloatingLyricsStrip: (enabled: boolean) => void;
  toggleFloatingLyricsStrip: () => void;
  setLiquifyRefraction: (enabled: boolean) => void;
  setLiquifyVinylMode: (enabled: boolean) => void;
  setLiquifyTonearm: (enabled: boolean) => void;
  setLiquifyCoverAnim: (mode: LiquifyCoverAnim) => void;
  setLiquifyPlaybarEq: (enabled: boolean) => void;
  setLiquifyCoverTiles: (enabled: boolean) => void;
}

const STORAGE_KEY = 'aura3d_aesthetic_v3';
const LEGACY_STORAGE_KEY = 'aura3d_aesthetic_v2';
const EDGE_MODES: EdgeLightMode[] = ['perimeter25', 'orbit', 'pulse', 'off'];

type PersistedAesthetic = Pick<
  AestheticState,
  | 'edgeLightMode'
  | 'studioMood'
  | 'livingAlbumBackdrop'
  | 'floatingLyricsStrip'
  | 'liquifyRefraction'
  | 'liquifyVinylMode'
  | 'liquifyTonearm'
  | 'liquifyCoverAnim'
  | 'liquifyPlaybarEq'
  | 'liquifyCoverTiles'
>;

function snapshotPersisted(s: AestheticState): PersistedAesthetic {
  return {
    edgeLightMode: s.edgeLightMode,
    studioMood: s.studioMood,
    livingAlbumBackdrop: s.livingAlbumBackdrop,
    floatingLyricsStrip: s.floatingLyricsStrip,
    liquifyRefraction: s.liquifyRefraction,
    liquifyVinylMode: s.liquifyVinylMode,
    liquifyTonearm: s.liquifyTonearm,
    liquifyCoverAnim: s.liquifyCoverAnim,
    liquifyPlaybarEq: s.liquifyPlaybarEq,
    liquifyCoverTiles: s.liquifyCoverTiles,
  };
}

function loadSaved(): Partial<PersistedAesthetic> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
    // Migrar preferencias de usuario preservando mood/letras/vinilo pero con fondos desactivados por defecto
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacyRaw) return {};
    const legacy = JSON.parse(legacyRaw) as Partial<PersistedAesthetic>;
    return {
      studioMood: legacy.studioMood,
      floatingLyricsStrip: legacy.floatingLyricsStrip,
      liquifyRefraction: legacy.liquifyRefraction,
      liquifyVinylMode: legacy.liquifyVinylMode,
      liquifyTonearm: legacy.liquifyTonearm,
      liquifyCoverAnim: legacy.liquifyCoverAnim,
      liquifyPlaybarEq: legacy.liquifyPlaybarEq,
      livingAlbumBackdrop: false,
      edgeLightMode: 'off',
      liquifyCoverTiles: false,
    };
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
  edgeLightMode: initial.edgeLightMode ?? 'off',
  studioMood: initial.studioMood ?? 'cover',
  isCoverFlowOpen: false,
  isSpotifyHubOpen: false,
  isCollectionOpen: false,
  isYouTubeVideoVisible: false,
  isHeaderMenuOpen: false,
  livingAlbumBackdrop: initial.livingAlbumBackdrop ?? false,
  floatingLyricsStrip: initial.floatingLyricsStrip ?? true,
  // Refracción SVG `feDisplacementMap` desactivada por defecto para evitar readbacks GPU->CPU en Windows DWM
  liquifyRefraction: initial.liquifyRefraction ?? false,
  liquifyVinylMode: initial.liquifyVinylMode ?? false,
  liquifyTonearm: initial.liquifyTonearm ?? true,
  liquifyCoverAnim: initial.liquifyCoverAnim ?? 'flip',
  liquifyPlaybarEq: initial.liquifyPlaybarEq ?? true,
  liquifyCoverTiles: initial.liquifyCoverTiles ?? false,

  setEdgeLightMode: (edgeLightMode) => {
    set({ edgeLightMode });
    persist(snapshotPersisted(get()));
  },

  cycleEdgeLightMode: () => {
    const current = get().edgeLightMode;
    const next = EDGE_MODES[(EDGE_MODES.indexOf(current) + 1) % EDGE_MODES.length];
    get().setEdgeLightMode(next);
  },

  setStudioMood: (studioMood) => {
    set({ studioMood });
    persist(snapshotPersisted(get()));
  },

  setCoverFlowOpen: (isCoverFlowOpen) => set({ isCoverFlowOpen }),
  toggleCoverFlow: () => set((s) => ({ isCoverFlowOpen: !s.isCoverFlowOpen })),
  setSpotifyHubOpen: (isSpotifyHubOpen) => set({ isSpotifyHubOpen }),
  toggleSpotifyHub: () => set((s) => ({ isSpotifyHubOpen: !s.isSpotifyHubOpen })),
  setCollectionOpen: (isCollectionOpen) => set({ isCollectionOpen }),
  toggleCollection: () => set((s) => ({ isCollectionOpen: !s.isCollectionOpen })),
  setYouTubeVideoVisible: (isYouTubeVideoVisible) =>
    set((s) => (s.isYouTubeVideoVisible === isYouTubeVideoVisible ? s : { isYouTubeVideoVisible })),
  setHeaderMenuOpen: (isHeaderMenuOpen) =>
    set((s) => (s.isHeaderMenuOpen === isHeaderMenuOpen ? s : { isHeaderMenuOpen })),

  setLivingAlbumBackdrop: (livingAlbumBackdrop) => {
    set({ livingAlbumBackdrop });
    persist(snapshotPersisted(get()));
  },

  toggleLivingAlbumBackdrop: () => get().setLivingAlbumBackdrop(!get().livingAlbumBackdrop),

  setFloatingLyricsStrip: (floatingLyricsStrip) => {
    set({ floatingLyricsStrip });
    persist(snapshotPersisted(get()));
  },

  toggleFloatingLyricsStrip: () => get().setFloatingLyricsStrip(!get().floatingLyricsStrip),

  setLiquifyRefraction: (liquifyRefraction) => {
    set({ liquifyRefraction });
    persist(snapshotPersisted(get()));
  },

  setLiquifyVinylMode: (liquifyVinylMode) => {
    set({ liquifyVinylMode });
    persist(snapshotPersisted(get()));
  },

  setLiquifyTonearm: (liquifyTonearm) => {
    set({ liquifyTonearm });
    persist(snapshotPersisted(get()));
  },

  setLiquifyCoverAnim: (liquifyCoverAnim) => {
    set({ liquifyCoverAnim });
    persist(snapshotPersisted(get()));
  },

  setLiquifyPlaybarEq: (liquifyPlaybarEq) => {
    set({ liquifyPlaybarEq });
    persist(snapshotPersisted(get()));
  },

  setLiquifyCoverTiles: (liquifyCoverTiles) => {
    set({ liquifyCoverTiles });
    persist(snapshotPersisted(get()));
  },
}));
