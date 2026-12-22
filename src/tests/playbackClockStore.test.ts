import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  EQ_PRESETS: {},
  audioEngine: {
    setVolume: vi.fn(),
    setMuted: vi.fn(),
    getCurrentTime: vi.fn(() => 0),
    getDuration: vi.fn(() => 0),
  },
  AudioEngine: {
    getInstance: () => ({}),
  },
}));

import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';

describe('Fase 5: playbackClockStore & playerStore equality guards', () => {
  beforeEach(() => {
    usePlayerStore.getState().setCurrentTime(0);
    usePlayerStore.getState().setDuration(0);
    usePlayerStore.getState().setIsPlaying(false);
    usePlayerStore.getState().setAudioError(null);
  });

  it('sincroniza setCurrentTime y setDuration hacia playbackClockStore sin emitir si el valor no cambia', () => {
    let clockEmits = 0;
    let playerEmits = 0;
    const unsubClock = usePlaybackClockStore.subscribe(() => {
      clockEmits += 1;
    });
    const unsubPlayer = usePlayerStore.subscribe(() => {
      playerEmits += 1;
    });

    try {
      usePlayerStore.getState().setCurrentTime(42.5);
      usePlayerStore.getState().setCurrentTime(42.5); // duplicado: no debe emitir
      usePlayerStore.getState().setDuration(210);
      usePlayerStore.getState().setDuration(210); // duplicado: no debe emitir

      expect(usePlaybackClockStore.getState().currentTime).toBe(42.5);
      expect(usePlaybackClockStore.getState().duration).toBe(210);
      expect(clockEmits).toBe(2);
      expect(playerEmits).toBe(2);
    } finally {
      unsubClock();
      unsubPlayer();
    }
  });

  it('guardas de igualdad en setIsPlaying y setAudioError evitan re-renders por polling redundante', () => {
    let emits = 0;
    const unsub = usePlayerStore.subscribe(() => {
      emits += 1;
    });

    try {
      usePlayerStore.getState().setIsPlaying(false);
      usePlayerStore.getState().setAudioError(null);
      expect(emits).toBe(0);

      usePlayerStore.getState().setIsPlaying(true);
      usePlayerStore.getState().setIsPlaying(true);
      expect(emits).toBe(1);
    } finally {
      unsub();
    }
  });
});
