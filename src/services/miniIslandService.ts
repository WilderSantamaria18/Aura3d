import { getDesktopApi, type MiniIslandConfig, type MiniIslandPosition, type MiniIslandPreset } from './desktopBridge';

const STORAGE_KEY = 'aura3d_mini_island_v1';

export const MINI_ISLAND_PRESETS: ReadonlyArray<{
  id: MiniIslandPreset;
  label: string;
  description: string;
}> = [
  { id: 'island', label: 'Píldora Dinámica', description: 'Carátula con halo cromático, progreso teñido y controles táctiles' },
  { id: 'compact', label: 'Barra de Estudio', description: 'Perfil bajo en una línea con scrub inferior integrado' },
  { id: 'editorial', label: 'Editorial con Letra', description: 'Layout asimétrico con el verso sincronizado en vivo' },
  { id: 'minimal', label: 'Micro-indicador', description: 'Solo carátula, halo de portada y play/pause al hover' },
];

export const MINI_ISLAND_POSITIONS: ReadonlyArray<{
  id: MiniIslandPosition;
  label: string;
}> = [
  { id: 'top-center', label: 'Arriba' },
  { id: 'bottom-center', label: 'Abajo' },
  { id: 'bottom-right', label: 'Esquina' },
];

const DEFAULT_CONFIG: MiniIslandConfig = {
  enabled: true,
  preset: 'island',
  position: 'top-center',
};

function loadConfig(): MiniIslandConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CONFIG };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<MiniIslandConfig>;
    const validPreset = MINI_ISLAND_PRESETS.some((p) => p.id === parsed.preset)
      ? (parsed.preset as MiniIslandPreset)
      : DEFAULT_CONFIG.preset;
    const validPos = MINI_ISLAND_POSITIONS.some((p) => p.id === parsed.position)
      ? (parsed.position as MiniIslandPosition)
      : DEFAULT_CONFIG.position;
    return {
      enabled: parsed.enabled !== false,
      preset: validPreset,
      position: validPos,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

class MiniIslandService {
  private config: MiniIslandConfig = loadConfig();
  private readonly listeners = new Set<() => void>();
  private syncedOnce = false;

  get(): MiniIslandConfig {
    if (!this.syncedOnce) {
      this.syncedOnce = true;
      this.syncDesktop();
    }
    return this.config;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(patch: Partial<MiniIslandConfig>): void {
    this.config = { ...this.config, ...patch };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
      } catch {
        /* ignorar */
      }
    }
    this.syncDesktop();
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignorar */
      }
    });
  }

  preview(): void {
    const api = getDesktopApi();
    if (api?.miniIsland?.preview) {
      api.miniIsland.preview(this.config);
    }
  }

  private syncDesktop(): void {
    const api = getDesktopApi();
    if (api?.miniIsland?.setConfig) {
      api.miniIsland.setConfig(this.config);
    }
  }
}

export const miniIslandService = new MiniIslandService();
