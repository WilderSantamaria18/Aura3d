import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
    getOutputLatency: () => 0,
    onClockResync: () => () => { },
    releaseSources: () => { },
  },
  AudioEngine: {
    getInstance: () => ({
      setOutputDevice: vi.fn().mockResolvedValue(true),
      getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
      getOutputLatency: () => 0,
      onClockResync: () => () => { },
    }),
  },
}));

const require = createRequire(import.meta.url);
const {
  createLibrespotManager,
  buildLibrespotArgs,
  resolveLibrespotBinaryPath,
} = require('../../electron/librespotManager.cjs');

import {
  findAuralisStudioDevice,
  LIBRESPOT_DEVICE_NAME,
  isBackendInBackoff,
  resetSpotifyBackendStateForTests,
} from '../hooks/useSpotifyPlayer';

class FakeChildProcess extends EventEmitter {
  pid = 4242;
  killed = false;
  stderr = new EventEmitter();
  kill = vi.fn(() => {
    this.killed = true;
    this.emit('exit', 0, 'SIGTERM');
    return true;
  });
}

describe('librespotManager sidecar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resuelve rutas dev y producción correctamente', () => {
    expect(
      resolveLibrespotBinaryPath({
        appPath: 'C:/app',
        isPackaged: false,
        platform: 'win32',
      })
    ).toContain('electron\\bin\\librespot.exe'.replace(/\\/g, require('node:path').sep));

    expect(
      resolveLibrespotBinaryPath({
        appPath: 'C:/app',
        resourcesPath: 'C:/dist/resources',
        isPackaged: true,
        platform: 'win32',
      })
    ).toContain(`bin${require('node:path').sep}librespot.exe`);
  });

  it('genera exactamente los flags requeridos para Auralis Studio', () => {
    expect(buildLibrespotArgs('/tmp/cache')).toEqual([
      '--name',
      'Auralis Studio',
      '--device-type',
      'computer',
      '--bitrate',
      '320',
      '--enable-volume-normalisation',
      '--system-cache',
      '/tmp/cache',
      '--cache',
      '/tmp/cache',
    ]);
  });

  it('reporta missing-binary sin crashear cuando librespot.exe no existe', () => {
    const warn = vi.fn();
    const onStatusChange = vi.fn();
    const mgr = createLibrespotManager({
      userDataDir: '/tmp/aura-test',
      appPath: '/tmp/aura-app',
      existsSync: () => false,
      logger: { log: vi.fn(), warn, error: vi.fn() },
      onStatusChange,
    });
    const state = mgr.start();
    expect(state.status).toBe('missing-binary');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'missing-binary' }));
  });

  it('reinicia automáticamente hasta 3 intentos tras salir inesperadamente y limpia en stop()', () => {
    const spawned: FakeChildProcess[] = [];
    const spawnFn = vi.fn(() => {
      const p = new FakeChildProcess();
      spawned.push(p);
      return p;
    });

    const mgr = createLibrespotManager({
      userDataDir: '/tmp/aura-test',
      appPath: '/tmp/aura-app',
      existsSync: () => true,
      spawnFn,
      restartDelaysMs: [100, 200, 300],
      logger: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });

    expect(mgr.start().status).toBe('running');
    expect(spawnFn).toHaveBeenCalledTimes(1);

    // 3 muertes inesperadas → 3 reinicios
    spawned[0].emit('exit', 1, null);
    vi.advanceTimersByTime(100);
    expect(spawnFn).toHaveBeenCalledTimes(2);

    spawned[1].emit('exit', 1, null);
    vi.advanceTimersByTime(200);
    expect(spawnFn).toHaveBeenCalledTimes(3);

    spawned[2].emit('exit', 1, null);
    vi.advanceTimersByTime(300);
    expect(spawnFn).toHaveBeenCalledTimes(4);

    // 4ta muerte → NO reinicia más
    spawned[3].emit('exit', 1, null);
    vi.advanceTimersByTime(1000);
    expect(spawnFn).toHaveBeenCalledTimes(4);
    expect(mgr.getState().status).toBe('stopped');

    // Reinicio manual y stop limpio
    mgr.start();
    expect(spawnFn).toHaveBeenCalledTimes(5);
    mgr.stop();
    expect(spawned[4].kill).toHaveBeenCalled();
    expect(mgr.getState().status).toBe('stopped');
  });
});

describe('Spotify Connect Auralis Studio & backoff', () => {
  it('localiza el dispositivo Auralis Studio ignorando dispositivos restringidos', () => {
    const found = findAuralisStudioDevice([
      { id: 'phone-1', name: 'Mi teléfono', isRestricted: false },
      { id: 'bad-1', name: LIBRESPOT_DEVICE_NAME, isRestricted: true },
      { id: 'librespot-1', name: LIBRESPOT_DEVICE_NAME, isRestricted: false },
    ]);
    expect(found).toEqual({ id: 'librespot-1', name: 'Auralis Studio' });
    expect(findAuralisStudioDevice([{ id: 'phone-1', name: 'Mi teléfono' }])).toBeNull();
  });

  it('resetSpotifyBackendStateForTests limpia correctamente el estado de backoff', () => {
    resetSpotifyBackendStateForTests();
    expect(isBackendInBackoff()).toBe(false);
  });
});
