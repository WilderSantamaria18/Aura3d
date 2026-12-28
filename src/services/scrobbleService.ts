import { resolveBackendBaseUrl } from './desktopBridge';
import type { Track } from '../types/audio';

const SCROBBLE_PREFS_KEY = 'aura3d_mochy_scrobble_v1';

export interface ScrobblePrefs {
  discordRpcEnabled: boolean;
  listenBrainzEnabled: boolean;
  listenBrainzToken: string;
}

const DEFAULT_PREFS: ScrobblePrefs = {
  discordRpcEnabled: true,
  listenBrainzEnabled: false,
  listenBrainzToken: '',
};

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}

/**
 * Regla estándar de scrobbling (ListenBrainz / Last.fm):
 *  - La pista debe durar al menos 30 s.
 *  - Se envía cuando se escucha >= 50% de la pista o >= 240 s (4 minutos).
 */
export function shouldScrobbleTrack(currentTimeSec: number, durationSec: number): boolean {
  if (!Number.isFinite(currentTimeSec) || !Number.isFinite(durationSec)) return false;
  if (durationSec < 30) return false;
  const threshold = Math.min(240, durationSec * 0.5);
  return currentTimeSec >= threshold;
}

export const scrobbleService = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  getPrefs(): ScrobblePrefs {
    if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
    try {
      const raw = localStorage.getItem(SCROBBLE_PREFS_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw) as Partial<ScrobblePrefs>;
      return {
        discordRpcEnabled: parsed.discordRpcEnabled !== false,
        listenBrainzEnabled: Boolean(parsed.listenBrainzEnabled),
        listenBrainzToken: typeof parsed.listenBrainzToken === 'string' ? parsed.listenBrainzToken : '',
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  },

  updatePrefs(patch: Partial<ScrobblePrefs>): ScrobblePrefs {
    const next = { ...this.getPrefs(), ...patch };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(SCROBBLE_PREFS_KEY, JSON.stringify(next));
      } catch {
        /* ignorar */
      }
    }
    notify();
    return next;
  },

  async submitListen(track: Track, listenType: 'playing_now' | 'single'): Promise<boolean> {
    const prefs = this.getPrefs();
    if (!prefs.listenBrainzEnabled || !prefs.listenBrainzToken.trim()) return false;
    if (!track.title || !track.artist) return false;
    try {
      const base = resolveBackendBaseUrl();
      const r = await fetch(`${base}/api/integrations/scrobble`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'listenbrainz',
          token: prefs.listenBrainzToken.trim(),
          listenType,
          track: {
            title: track.title,
            artist: track.artist,
            album: track.album || '',
          },
        }),
      });
      return r.ok;
    } catch {
      return false;
    }
  },
};
