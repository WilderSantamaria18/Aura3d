import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
    getOutputLatency: () => 0,
    onClockResync: () => () => {},
  },
  AudioEngine: {
    getInstance: () => ({
      setOutputDevice: vi.fn().mockResolvedValue(true),
      getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
      getOutputLatency: () => 0,
      onClockResync: () => () => {},
    }),
  },
}));
import {
  fromPerceptualGain,
  stepPerceptualGain,
  toPerceptualGain,
} from '../utils/volumeCurve';
import {
  buildAudioOutputSnapshot,
  stripDefaultPrefix,
} from '../services/audioOutputDeviceService';
import {
  computeSmartInsertionPoints,
  interleaveNonDestructive,
} from '../services/smartShuffleService';
import {
  pinnedPlaylistService,
  searchHistoryService,
} from '../services/pinnedAndSearchHistoryService';
import { glassAppearanceService } from '../services/glassAppearanceService';
import { linerAccentService } from '../services/linerAccentService';
import { youtubeAuthService } from '../services/youtubeAuthService';
import { clearLinerRadioCache, fetchSimilarTracksForSeed } from '../services/linerRadioService';
import type { Track } from '../types/audio';

const require = createRequire(import.meta.url);
const { isTrustedAppUrl } = require('../../electron/ipcGuard.cjs');

const makeTrack = (id: string): Track => ({
  id,
  title: `Track ${id}`,
  artist: 'Artist',
  duration: 180,
  sourceType: 'youtube',
});

describe('Bloque 1 — Curva perceptual de volumen y salida de audio (Liner)', () => {
  it('mapea slider perceptual a ganancia cuadrática y mantiene ida/vuelta exacta', () => {
    expect(toPerceptualGain(0)).toBe(0);
    expect(toPerceptualGain(0.5)).toBeCloseTo(0.25, 5);
    expect(toPerceptualGain(1)).toBe(1);
    expect(fromPerceptualGain(0.25)).toBeCloseTo(0.5, 5);
    expect(stepPerceptualGain(0.25, 0.1)).toBeCloseTo(0.36, 4);
  });

  it('limpia prefijos localizados y construye snapshot de salidas físicas', () => {
    expect(stripDefaultPrefix('Predeterminado - Auriculares Sony WH-1000XM5')).toBe(
      'Auriculares Sony WH-1000XM5'
    );
    expect(stripDefaultPrefix('Default - USB Audio DAC')).toBe('USB Audio DAC');

    const snap = buildAudioOutputSnapshot([
      { kind: 'audioinput', deviceId: 'mic1', groupId: 'g0', label: 'Mic' },
      { kind: 'audiooutput', deviceId: 'default', groupId: 'g1', label: 'Default - USB DAC' },
      { kind: 'audiooutput', deviceId: 'communications', groupId: 'g1', label: 'Comm' },
      { kind: 'audiooutput', deviceId: 'dev-dac', groupId: 'g1', label: 'USB DAC' },
      { kind: 'audiooutput', deviceId: 'dev-bt', groupId: 'g2', label: 'Bluetooth Headphones' },
    ]);

    expect(snap.defaultDeviceLabel).toBe('USB DAC');
    expect(snap.devices).toHaveLength(2);
    expect(snap.devices[0].isSystemDefault).toBe(true);
    expect(snap.devices[1].isSystemDefault).toBe(false);
  });
});

describe('Bloque 3 — Smart Shuffle no destructivo, Playlists fijadas e Historial (Square)', () => {
  beforeEach(() => {
    searchHistoryService.clear();
  });

  it('calcula inserciones cada 3 pistas sin desplazar entradas explícitas del usuario', () => {
    // 0: actual, 1: manual (no desplazar), 2..7: cola normal
    const flags = [false, true, false, false, false, false, false, false];
    const points = computeSmartInsertionPoints(flags, 0, 2);
    expect(points).toEqual([4, 7]);
  });

  it('intercala recomendaciones evitando duplicados y preservando orden explícito', () => {
    const queue = [makeTrack('a'), makeTrack('manual'), makeTrack('b'), makeTrack('c'), makeTrack('d')];
    const recs = [makeTrack('b'), makeTrack('rec1'), makeTrack('rec2')];
    const out = interleaveNonDestructive(queue, 0, recs, new Set(['manual']));

    expect(out.map((t) => t.id)).toEqual(['a', 'manual', 'b', 'c', 'rec1', 'd']);
  });

  it('mantiene historial deduplicado case-insensitive (máx. 8) y máx. 4 playlists fijadas', () => {
    searchHistoryService.record('Daft Punk');
    searchHistoryService.record('daft punk');
    searchHistoryService.record('Bad Bunny');
    expect(searchHistoryService.getHistory()).toEqual(['Bad Bunny', 'daft punk']);

    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
      if (!pinnedPlaylistService.isPinned(id)) pinnedPlaylistService.togglePin(id);
    }
    expect(pinnedPlaylistService.getPinnedIds().length).toBeLessThanOrEqual(4);
    expect(pinnedPlaylistService.isPinned('p5')).toBe(true);
  });
});

describe('Bloque 4 — Guardia de origen IPC Electron (Liner ipc-guard)', () => {
  it('acepta únicamente orígenes oficiales de Auralis y bloquea orígenes externos', () => {
    const appRootDir = path.resolve('/opt/auralis');
    const distUrl = pathToFileURL(path.join(appRootDir, 'dist', 'index.html')).href;
    const tempUrl = pathToFileURL(path.resolve('/tmp/evil.html')).href;
    const opts = {
      backendPort: 4123,
      isDev: false,
      devUrl: 'http://localhost:5173',
      appRootDir,
    };

    expect(isTrustedAppUrl('http://localhost:4123/', opts)).toBe(true);
    expect(isTrustedAppUrl('http://127.0.0.1:4123/index.html', opts)).toBe(true);
    expect(isTrustedAppUrl(distUrl, opts)).toBe(true);

    expect(isTrustedAppUrl('http://localhost:9999/', opts)).toBe(false);
    expect(isTrustedAppUrl('https://evil.example.com/', opts)).toBe(false);
    expect(isTrustedAppUrl(tempUrl, opts)).toBe(false);
  });

  it('mantiene referencia estable en glassAppearanceService.get() para useSyncExternalStore', () => {
    const snapA = glassAppearanceService.get();
    const snapB = glassAppearanceService.get();
    expect(Object.is(snapA, snapB)).toBe(true);

    glassAppearanceService.update({ uiStyle: 'liner' });
    const snapLiner = glassAppearanceService.get();
    expect(snapLiner.uiStyle).toBe('liner');
    expect(Object.is(snapLiner, glassAppearanceService.get())).toBe(true);

    glassAppearanceService.update({ uiStyle: 'liquid_glass' });
    expect(glassAppearanceService.get().uiStyle).toBe('liquid_glass');
  });

  it('mantiene referencia estable en linerAccentService y alterna presets y borde cromo', () => {
    const a = linerAccentService.get();
    const b = linerAccentService.get();
    expect(Object.is(a, b)).toBe(true);

    linerAccentService.update({ preset: 'chrome', chromeBorder: true });
    const next = linerAccentService.get();
    expect(next.preset).toBe('chrome');
    expect(next.chromeBorder).toBe(true);
    expect(Object.is(next, linerAccentService.get())).toBe(true);

    linerAccentService.update({ preset: 'pistachio', chromeBorder: false });
    expect(linerAccentService.get().preset).toBe('pistachio');
  });

  it('expone youtubeAuthService.getCachedStatus estable y subscribe sin errores', () => {
    const s1 = youtubeAuthService.getCachedStatus();
    const s2 = youtubeAuthService.getCachedStatus();
    expect(Object.is(s1, s2)).toBe(true);
    expect(typeof youtubeAuthService.subscribe).toBe('function');
    const unsub = youtubeAuthService.subscribe(() => {});
    expect(typeof unsub).toBe('function');
    unsub();
  });

  it('obtiene canciones similares deduplicadas y cacheadas en linerRadioService', async () => {
    clearLinerRadioCache();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          { id: 'seed1234567', title: 'Seed', artist: 'A' },
          { id: 'sim00000001', title: 'Similar 1', artist: 'B', duration: 200 },
          { id: 'sim00000001', title: 'Similar 1 Dup', artist: 'B', duration: 200 },
          { id: 'sim00000002', title: 'Similar 2', artist: 'C', duration: 185 },
        ],
      }),
    } as Response);

    const first = await fetchSimilarTracksForSeed({
      youtubeId: 'seed1234567',
      title: 'Seed',
      artist: 'A',
    });
    expect(first).toHaveLength(2);
    expect(first[0].youtubeId).toBe('sim00000001');
    expect(typeof first[0].addedAt).toBe('number');

    const second = await fetchSimilarTracksForSeed({
      youtubeId: 'seed1234567',
      title: 'Seed',
      artist: 'A',
    });
    expect(second).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });
});
