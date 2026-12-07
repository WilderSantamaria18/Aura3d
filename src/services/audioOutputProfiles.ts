export type AudioOutputProfileId = 'speakers' | 'headphones' | 'bluetooth' | 'studio';

export interface AudioOutputProfileMeta {
  id: AudioOutputProfileId;
  label: string;
  defaultLyricsOffset: number;
}

export const AUDIO_OUTPUT_PROFILES: ReadonlyArray<AudioOutputProfileMeta> = [
  { id: 'speakers', label: 'Altavoces', defaultLyricsOffset: 0 },
  { id: 'headphones', label: 'Auriculares', defaultLyricsOffset: 0 },
  { id: 'bluetooth', label: 'Bluetooth', defaultLyricsOffset: -0.25 },
  { id: 'studio', label: 'Estudio', defaultLyricsOffset: 0 },
];

export interface CustomEqPreset {
  id: string;
  name: string;
  gains: number[];
}

interface StoredOutputState {
  activeOutput: AudioOutputProfileId;
  eqByOutput: Partial<Record<AudioOutputProfileId, number[]>>;
  lyricsOffsetByOutput: Partial<Record<AudioOutputProfileId, number>>;
  customPresets: CustomEqPreset[];
}

const STORAGE_KEY = 'aura3d_output_profiles_v1';

function loadState(): StoredOutputState {
  if (typeof window === 'undefined') {
    return { activeOutput: 'speakers', eqByOutput: {}, lyricsOffsetByOutput: {}, customPresets: [] };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { activeOutput: 'speakers', eqByOutput: {}, lyricsOffsetByOutput: {}, customPresets: [] };
    const parsed = JSON.parse(raw) as Partial<StoredOutputState>;
    return {
      activeOutput: parsed.activeOutput || 'speakers',
      eqByOutput: parsed.eqByOutput || {},
      lyricsOffsetByOutput: parsed.lyricsOffsetByOutput || {},
      customPresets: Array.isArray(parsed.customPresets) ? parsed.customPresets : [],
    };
  } catch {
    return { activeOutput: 'speakers', eqByOutput: {}, lyricsOffsetByOutput: {}, customPresets: [] };
  }
}

function saveState(next: StoredOutputState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignorar */
  }
}

export const audioOutputProfiles = {
  getState: loadState,

  setActiveOutput(id: AudioOutputProfileId): { gains: number[] | null; lyricsOffset: number } {
    const st = loadState();
    st.activeOutput = id;
    saveState(st);
    const meta = AUDIO_OUTPUT_PROFILES.find((o) => o.id === id) || AUDIO_OUTPUT_PROFILES[0];
    const gains = st.eqByOutput[id] || null;
    const lyricsOffset =
      typeof st.lyricsOffsetByOutput[id] === 'number'
        ? st.lyricsOffsetByOutput[id]!
        : meta.defaultLyricsOffset;
    return { gains, lyricsOffset };
  },

  saveOutputEq(id: AudioOutputProfileId, gains: number[]): void {
    const st = loadState();
    st.eqByOutput[id] = [...gains];
    saveState(st);
  },

  saveOutputLyricsOffset(id: AudioOutputProfileId, offset: number): void {
    const st = loadState();
    st.lyricsOffsetByOutput[id] = offset;
    saveState(st);
  },

  addCustomPreset(name: string, gains: number[]): CustomEqPreset[] {
    const st = loadState();
    const clean = name.trim().slice(0, 24);
    if (!clean) return st.customPresets;
    const preset: CustomEqPreset = {
      id: `custom_${Date.now()}`,
      name: clean,
      gains: [...gains],
    };
    st.customPresets = [preset, ...st.customPresets].slice(0, 8);
    saveState(st);
    return st.customPresets;
  },

  removeCustomPreset(id: string): CustomEqPreset[] {
    const st = loadState();
    st.customPresets = st.customPresets.filter((p) => p.id !== id);
    saveState(st);
    return st.customPresets;
  },
};
