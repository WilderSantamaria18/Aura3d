import { AudioEngine } from './audioEngine';
import { usePlayerStore } from '../stores/playerStore';
import { sleepTimerService } from './sleepTimerService';

const STORAGE_KEY = 'aura3d_skip_trailing_silence_v1';

let enabled = false;
if (typeof window !== 'undefined') {
  try {
    enabled = localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    enabled = false;
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
let silentStreakMs = 0;
let lastSkippedTrackId: string | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function stopWatcher() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  silentStreakMs = 0;
}

function startWatcher() {
  stopWatcher();
  pollTimer = setInterval(() => {
    if (!enabled) return;
    const st = usePlayerStore.getState();
    const track = st.currentTrack;
    if (!st.isPlaying || !track || track.sourceType === 'spotify' || track.sourceType === 'youtube') {
      silentStreakMs = 0;
      return;
    }
    const engine = AudioEngine.getInstance();
    const dur = engine.getDuration();
    const cur = engine.getCurrentTime();
    if (!Number.isFinite(dur) || dur < 20 || !Number.isFinite(cur)) {
      silentStreakMs = 0;
      return;
    }
    const remaining = dur - cur;
    if (remaining > 12 || remaining < 0.8) {
      silentStreakMs = 0;
      return;
    }
    const rms = engine.getRealtimeRms();
    if (rms < 0.012) {
      silentStreakMs += 300;
      if (silentStreakMs >= 1800 && lastSkippedTrackId !== track.id) {
        lastSkippedTrackId = track.id;
        silentStreakMs = 0;
        if (sleepTimerService.consumeEndOfTrack()) return;
        if (st.isCrossfadeActive) {
          void engine.crossfade(Math.min(1.6, st.crossfadeDuration || 1.2));
        }
        st.nextTrack();
      }
    } else {
      silentStreakMs = 0;
    }
  }, 300);
}

if (enabled && typeof window !== 'undefined') {
  startWatcher();
}

export const skipSilenceService = {
  isEnabled(): boolean {
    return enabled;
  },
  setEnabled(next: boolean): void {
    enabled = next;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* ignorar */
      }
    }
    if (next) startWatcher();
    else stopWatcher();
    notify();
  },
  toggle(): boolean {
    this.setEnabled(!enabled);
    return enabled;
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
