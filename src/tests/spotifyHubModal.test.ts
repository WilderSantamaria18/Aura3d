import { describe, it, expect, beforeEach } from 'vitest';
import { useAestheticStore } from '../stores/aestheticStore';

if (typeof globalThis.Audio === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).Audio = class {
    crossOrigin = '';
    preload = '';
    addEventListener() {}
    removeEventListener() {}
    pause() {}
  };
}

describe('SpotifyHubModal (Catálogo)', () => {
  beforeEach(() => {
    useAestheticStore.getState().setSpotifyHubOpen(false);
  });

  it('exporta default y SpotifyHubModal válidos para React.lazy y cambia isSpotifyHubOpen', async () => {
    const mod = await import('../components/UI/SpotifyHubModal');
    expect(typeof mod.default).toBe('function');
    expect(typeof mod.SpotifyHubModal).toBe('function');
    expect(mod.default).toBe(mod.SpotifyHubModal);

    useAestheticStore.getState().setSpotifyHubOpen(true);
    expect(useAestheticStore.getState().isSpotifyHubOpen).toBe(true);
    useAestheticStore.getState().setSpotifyHubOpen(false);
    expect(useAestheticStore.getState().isSpotifyHubOpen).toBe(false);
  }, 15000);
});
