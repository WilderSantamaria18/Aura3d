import { AudioEngine } from './audioEngine';
import { usePlayerStore } from '../stores/playerStore';

export interface SleepTimerSnapshot {
  active: boolean;
  mode: 'off' | 'minutes' | 'end_of_track';
  requestedMinutes: number | null;
  remainingMs: number;
}

let mode: 'off' | 'minutes' | 'end_of_track' = 'off';
let requestedMinutes: number | null = null;
let endsAtMs: number | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let trackUnsub: (() => void) | null = null;
let savedVolumeBeforeFade: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function stopPlaybackNow() {
  try {
    AudioEngine.getInstance().pause();
  } catch {
    /* ignorar */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('aura:youtube-pause'));
  }
  const st = usePlayerStore.getState();
  st.setIsPlaying(false);
  // Restaurar volumen original tras el fade-out para la próxima vez que el usuario pulse Play
  if (savedVolumeBeforeFade !== null) {
    st.setVolume(savedVolumeBeforeFade);
    try {
      AudioEngine.getInstance().setVolume(savedVolumeBeforeFade);
    } catch {
      /* ignorar */
    }
    savedVolumeBeforeFade = null;
  }
}

function clearInternal() {
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
  if (trackUnsub) {
    trackUnsub();
    trackUnsub = null;
  }
  if (savedVolumeBeforeFade !== null) {
    const restore = savedVolumeBeforeFade;
    savedVolumeBeforeFade = null;
    usePlayerStore.getState().setVolume(restore);
    try {
      AudioEngine.getInstance().setVolume(restore);
    } catch {
      /* ignorar */
    }
  }
}

export const sleepTimerService = {
  getSnapshot(): SleepTimerSnapshot {
    const remainingMs =
      mode === 'minutes' && endsAtMs !== null ? Math.max(0, endsAtMs - performance.now()) : 0;
    return {
      active: mode !== 'off',
      mode,
      requestedMinutes,
      remainingMs,
    };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  startMinutes(minutes: number): void {
    clearInternal();
    const safeMin = Math.max(1, Math.min(180, Math.round(minutes)));
    mode = 'minutes';
    requestedMinutes = safeMin;
    endsAtMs = performance.now() + safeMin * 60_000;
    notify();

    tickTimer = setInterval(() => {
      if (mode !== 'minutes' || endsAtMs === null) {
        clearInternal();
        return;
      }
      const rem = endsAtMs - performance.now();
      // Fade-out suave en los últimos 10 segundos para audio local y YouTube (como Lelonio/Square)
      if (rem <= 10000 && rem > 0) {
        const st = usePlayerStore.getState();
        if (savedVolumeBeforeFade === null) {
          savedVolumeBeforeFade = st.volume;
        }
        const factor = Math.max(0.02, rem / 10000);
        const fadedVol = savedVolumeBeforeFade * factor;
        st.setVolume(fadedVol);
        try {
          AudioEngine.getInstance().setVolume(fadedVol);
        } catch {
          /* ignorar */
        }
      }
      if (rem <= 0) {
        mode = 'off';
        requestedMinutes = null;
        endsAtMs = null;
        if (tickTimer) {
          clearInterval(tickTimer);
          tickTimer = null;
        }
        stopPlaybackNow();
      }
      notify();
    }, 1000);
  },

  startEndOfTrack(): void {
    clearInternal();
    mode = 'end_of_track';
    requestedMinutes = null;
    endsAtMs = null;
    let initialTrackId = usePlayerStore.getState().currentTrack?.id ?? null;

    trackUnsub = usePlayerStore.subscribe((state) => {
      const nextId = state.currentTrack?.id ?? null;
      if (initialTrackId && nextId && nextId !== initialTrackId) {
        mode = 'off';
        clearInternal();
        stopPlaybackNow();
        notify();
      } else if (!initialTrackId && nextId) {
        initialTrackId = nextId;
      }
    });
    notify();
  },

  isEndOfTrackActive(): boolean {
    return mode === 'end_of_track';
  },

  /**
   * Consume el temporizador "Al final de esta canción" cuando la pista acaba naturalmente
   * (sin disparar crossfade ni avanzar a la siguiente canción, como Square YouTubeFadeController).
   */
  consumeEndOfTrack(): boolean {
    if (mode !== 'end_of_track') return false;
    mode = 'off';
    requestedMinutes = null;
    endsAtMs = null;
    clearInternal();
    stopPlaybackNow();
    notify();
    return true;
  },

  cancel(): void {
    mode = 'off';
    requestedMinutes = null;
    endsAtMs = null;
    clearInternal();
    notify();
  },
};
