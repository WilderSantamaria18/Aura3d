import { describe, it, expect, vi } from 'vitest';
import {
  computeHybridPulse,
  createHybridAudioEnergySampler,
  extractFftEnergy,
} from '../services/hybridAudioEnergy';
import {
  getActiveLyric,
  publishActiveLyric,
  resetLyricsForTrack,
  subscribeActiveLyric,
} from '../services/lyrics/lyricsSyncBus';
import { KEYBOARD_SHORTCUTS } from '../config/keyboardShortcuts';

describe('hybridAudioEnergy (Local FFT + YouTube/Spotify BPM pulse)', () => {
  it('usa FFT real cuando recibe señal audible', () => {
    const fft = new Uint8Array(64);
    fft.fill(180, 0, 8);
    fft.fill(120, 8, 28);
    fft.fill(90, 28, 64);

    const extracted = extractFftEnergy(fft);
    expect(extracted).not.toBeNull();
    expect(extracted!.bass).toBeGreaterThan(0.6);

    const sampler = createHybridAudioEnergySampler();
    const res = sampler.sample({ isPlaying: true, fftInput: fft, dtSec: 0.05, nowMs: 1000 });
    expect(res.source).toBe('fft');
    expect(res.energy).toBeGreaterThan(0.15);

    const freqObj = sampler.sample({
      isPlaying: true,
      fftInput: { bass: 0.8, mids: 0.5, highs: 0.3, energy: 0.6 },
      dtSec: 0.05,
      nowMs: 1050,
    });
    expect(freqObj.source).toBe('fft');
  });

  it('activa pulso híbrido por BPM cuando reproduce sin FFT (YouTube/Spotify)', () => {
    const silentFft = new Uint8Array(64);
    expect(extractFftEnergy(silentFft)).toBeNull();

    const pulse = computeHybridPulse(1250, 124);
    expect(pulse.energy).toBeGreaterThan(0.15);
    expect(pulse.energy).toBeLessThanOrEqual(1);

    const sampler = createHybridAudioEnergySampler();
    const res = sampler.sample({ isPlaying: true, bpm: 124, fftInput: silentFft, dtSec: 0.05, nowMs: 1250 });
    expect(res.source).toBe('hybrid');
    expect(res.bass).toBeGreaterThan(0.05);
  });

  it('desacelera suavemente a reposo al pausar', () => {
    const sampler = createHybridAudioEnergySampler();
    for (let i = 0; i < 12; i++) {
      sampler.sample({ isPlaying: true, bpm: 120, fftInput: null, dtSec: 0.05, nowMs: i * 50 });
    }
    const peak = sampler.sample({ isPlaying: true, bpm: 120, fftInput: null, dtSec: 0.05, nowMs: 700 }).energy;
    expect(peak).toBeGreaterThan(0.2);

    let afterPause = peak;
    for (let i = 0; i < 30; i++) {
      afterPause = sampler.sample({ isPlaying: false, fftInput: null, dtSec: 0.08, nowMs: 800 + i * 80 }).energy;
    }
    expect(afterPause).toBeLessThan(0.01);
  });
});

describe('lyricsSyncBus (verso activo para Isla Dinámica Electron)', () => {
  it('publica cambios de verso, deduplica repetidos y limpia al resetear pista', () => {
    resetLyricsForTrack('track-init');
    const listener = vi.fn();
    const unsub = subscribeActiveLyric(listener);

    publishActiveLyric('Brilla la luz sobre el cristal');
    publishActiveLyric('Brilla la luz sobre el cristal');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getActiveLyric()).toBe('Brilla la luz sobre el cristal');

    resetLyricsForTrack('track-next');
    expect(getActiveLyric()).toBe('');
    expect(listener).toHaveBeenLastCalledWith('');

    unsub();
  });
});

describe('Atajo H (Hide UI) sin colisión con G (Radio) ni ? (Ayuda)', () => {
  it('asigna H a TOGGLE_UI_HIDDEN, ? a OPEN_HELP y G a START_RADIO', () => {
    const hideUi = KEYBOARD_SHORTCUTS.find((s) => s.action === 'TOGGLE_UI_HIDDEN');
    const help = KEYBOARD_SHORTCUTS.find((s) => s.action === 'OPEN_HELP');
    const radio = KEYBOARD_SHORTCUTS.find((s) => s.action === 'START_RADIO');

    expect(hideUi?.keys).toEqual(['H']);
    expect(help?.keys).toEqual(['?']);
    expect(radio?.keys).toEqual(['G']);
  });
});
