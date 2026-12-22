import { create } from 'zustand';

/**
 * playbackClockStore — Store dedicado de alta frecuencia para el reloj de reproducción.
 * Permite que barras de progreso, letras y cápsulas lean `currentTime` / `duration`
 * sin evaluar selectores en el monolito `playerStore`.
 */
export interface PlaybackClockState {
  currentTime: number;
  duration: number;
  setCurrentTime: (currentTime: number) => void;
  setDuration: (duration: number) => void;
  syncClock: (currentTime: number, duration?: number) => void;
}

export const usePlaybackClockStore = create<PlaybackClockState>((set) => ({
  currentTime: 0,
  duration: 0,
  setCurrentTime: (currentTime) =>
    set((state) => {
      const safe = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
      return state.currentTime === safe ? state : { currentTime: safe };
    }),
  setDuration: (duration) =>
    set((state) => {
      const safe = Number.isFinite(duration) && duration >= 0 ? duration : 0;
      return state.duration === safe ? state : { duration: safe };
    }),
  syncClock: (currentTime, duration) =>
    set((state) => {
      const nextTime = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
      const nextDur =
        typeof duration === 'number' && Number.isFinite(duration) && duration >= 0
          ? duration
          : state.duration;
      if (state.currentTime === nextTime && state.duration === nextDur) return state;
      return { currentTime: nextTime, duration: nextDur };
    }),
}));
