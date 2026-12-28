import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: new Proxy({}, { get: () => () => undefined }),
}));

describe('Mochy playerLayout (encuadre) persistence', () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    vi.resetModules();
  });

  it('persiste el encuadre y lo restaura', async () => {
    const mod = await import('../components/Mochy/mochyStore');
    expect(mod.useMochyStore.getState().playerLayout).toBe('edge');
    mod.useMochyStore.getState().setPlayerLayout('square');
    expect(mod.useMochyStore.getState().playerLayout).toBe('square');
    const saved = JSON.parse(localStorage.getItem('aura3d_mochy_glass_v1') || '{}');
    expect(saved.playerLayout).toBe('square');

    vi.resetModules();
    const again = await import('../components/Mochy/mochyStore');
    expect(again.useMochyStore.getState().playerLayout).toBe('square');
  });
});
