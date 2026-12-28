const PROFILES_KEY = 'aura3d_mochy_profiles_v1';
const ACTIVE_PROFILE_KEY = 'aura3d_mochy_active_profile_v1';

export interface LocalProfile {
  id: string;
  name: string;
  accentHex: string;
  createdAt: number;
}

const DEFAULT_PROFILE: LocalProfile = {
  id: 'default',
  name: 'Principal',
  accentHex: '#e4e4e7',
  createdAt: 0,
};

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}

export const localProfilesService = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  list(): LocalProfile[] {
    if (typeof window === 'undefined') return [DEFAULT_PROFILE];
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      if (!raw) return [DEFAULT_PROFILE];
      const parsed = JSON.parse(raw) as LocalProfile[];
      if (!Array.isArray(parsed) || parsed.length === 0) return [DEFAULT_PROFILE];
      return parsed;
    } catch {
      return [DEFAULT_PROFILE];
    }
  },

  getActiveId(): string {
    if (typeof window === 'undefined') return DEFAULT_PROFILE.id;
    try {
      const id = localStorage.getItem(ACTIVE_PROFILE_KEY);
      const profiles = this.list();
      if (id && profiles.some((p) => p.id === id)) return id;
      return profiles[0].id;
    } catch {
      return DEFAULT_PROFILE.id;
    }
  },

  getActive(): LocalProfile {
    const id = this.getActiveId();
    return this.list().find((p) => p.id === id) || DEFAULT_PROFILE;
  },

  create(name: string, accentHex = '#e4e4e7'): LocalProfile {
    const clean = name.trim().slice(0, 32) || 'Perfil';
    const profile: LocalProfile = {
      id: `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      accentHex,
      createdAt: Date.now(),
    };
    const next = [...this.list(), profile];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
        localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
      } catch {
        /* ignorar */
      }
    }
    notify();
    return profile;
  },

  setActive(id: string): boolean {
    const profiles = this.list();
    if (!profiles.some((p) => p.id === id)) return false;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_PROFILE_KEY, id);
      } catch {
        /* ignorar */
      }
    }
    notify();
    return true;
  },

  remove(id: string): boolean {
    if (id === DEFAULT_PROFILE.id) return false;
    const profiles = this.list();
    if (profiles.length <= 1) return false;
    const next = profiles.filter((p) => p.id !== id);
    if (next.length === profiles.length) return false;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
        if (this.getActiveId() === id) {
          localStorage.setItem(ACTIVE_PROFILE_KEY, next[0].id);
        }
      } catch {
        /* ignorar */
      }
    }
    notify();
    return true;
  },
};
