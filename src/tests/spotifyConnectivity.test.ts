import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
});

import {
  spotifyFetch,
  isBackendInBackoff,
  resetSpotifyBackendStateForTests,
  BackendUnavailableError,
} from '../hooks/useSpotifyPlayer';

describe('spotifyFetch circuit breaker & offline resilience', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    resetSpotifyBackendStateForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('activa el circuit breaker tras ERR_CONNECTION_REFUSED y evita llamadas duplicadas', async () => {
    localStorage.setItem('auralis_jwt_token', 'jwt-test');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(spotifyFetch('/seek', { method: 'POST' })).rejects.toBeInstanceOf(BackendUnavailableError);
    expect(isBackendInBackoff()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // La siguiente llamada durante el backoff NO debe disparar fetch ni ERR_CONNECTION_REFUSED
    await expect(spotifyFetch('/current')).rejects.toBeInstanceOf(BackendUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('no dispara una segunda petición a Spotify si /api/auth/session ya falló por red', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(spotifyFetch('/current')).rejects.toBeInstanceOf(BackendUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/auth/session');
  });

  it('permite reintento explícito con bypassBackoff y limpia el estado al responder el servidor', async () => {
    localStorage.setItem('auralis_jwt_token', 'jwt-test');
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(spotifyFetch('/seek', { method: 'POST' })).rejects.toBeInstanceOf(BackendUnavailableError);
    expect(isBackendInBackoff()).toBe(true);

    const res = await spotifyFetch('/play', { method: 'POST' }, { bypassBackoff: true });
    expect(res.ok).toBe(true);
    expect(isBackendInBackoff()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
