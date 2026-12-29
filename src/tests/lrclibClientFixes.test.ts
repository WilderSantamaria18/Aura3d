import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildLyricsQueries,
  isValidRealAlbumForLrclib,
  normalizeMusicMetadata,
} from '../utils/musicMetadata';
import {
  fetchLrclibWithFallbacks,
  inFlightLrclibRequests,
} from '../services/lyrics/lyricsProviders';
import {
  inFlightLyrics,
  raceLyricsProviders,
} from '../services/lyrics/lyricsRaceEngine';

const GENERIC_ALBUMS = [
  'Música',
  'musica',
  'Music',
  'Unknown',
  'Unknown Album',
  'Single',
  'YouTube',
  'YouTube Music',
  'Desconocido',
  'Álbum desconocido',
  '',
  '   ',
];

describe('LRCLIB Fix 1 · Bloqueo de album_name genérico en /api/get', () => {
  beforeEach(() => {
    inFlightLyrics.clear();
    inFlightLrclibRequests.clear();
  });

  it('rechaza álbumes genéricos o vacíos (insensible a mayúsculas y acentos) y acepta álbumes reales', () => {
    for (const album of GENERIC_ALBUMS) {
      expect(isValidRealAlbumForLrclib(album)).toBe(false);
    }
    expect(isValidRealAlbumForLrclib('Un Verano Sin Ti')).toBe(true);
    expect(isValidRealAlbumForLrclib('Real Hasta la Muerte 2')).toBe(true);
  });

  it('con album_name "Música", buildLyricsQueries omite /api/get y va directo a /api/search', () => {
    const meta = normalizeMusicMetadata({
      title: 'Dile',
      artist: 'Anuel AA',
      album: 'Música',
      duration: 168,
    });
    const steps = buildLyricsQueries(meta);
    expect(steps.some((s) => s.url.includes('/api/get'))).toBe(false);
    expect(steps[0].url).toContain('https://lrclib.net/api/search?track_name=Dile&artist_name=Anuel+AA');
  });

  it('con album_name "Música", fetchLrclibWithFallbacks NO llama a /api/get', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/search?track_name=')) {
        return new Response(
          JSON.stringify([
            {
              trackName: 'Dile',
              artistName: 'Anuel AA',
              duration: 168,
              syncedLyrics: '[00:05.00] Dile que solo yo',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;

    const result = await fetchLrclibWithFallbacks(
      {
        title: 'Dile',
        artist: 'Anuel AA',
        album: 'Música',
        duration: 168,
      },
      undefined,
      mockFetch
    );

    expect(calls.some((u) => u.includes('/api/get'))).toBe(false);
    expect(calls[0]).toContain('https://lrclib.net/api/search?track_name=Dile&artist_name=Anuel+AA');
    expect(result?.data.synced).toBe(true);
    expect(inFlightLrclibRequests.size).toBe(0);
  });

  it('con album_name "Música", raceLyricsProviders NO llama a /api/get', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/search?track_name=')) {
        return new Response(
          JSON.stringify([
            {
              trackName: 'Dile',
              artistName: 'Anuel AA',
              duration: 168,
              syncedLyrics: '[00:05.00] Desde search directo',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;

    const res = await raceLyricsProviders(
      {
        title: 'Dile',
        artist: 'Anuel AA',
        album: 'Música',
        duration: 168,
        includeBackend: false,
      },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );

    expect(calls.some((u) => u.includes('/api/get'))).toBe(false);
    expect(calls.some((u) => u.includes('/api/search?track_name='))).toBe(true);
    expect(res.found).toBe(true);
    expect(res.winner?.data.lines[0]?.text).toBe('Desde search directo');
    expect(inFlightLyrics.size).toBe(0);
  });
});

describe('LRCLIB Fix 2 · Evitar HTTP 400 cuando falta artist_name', () => {
  beforeEach(() => {
    inFlightLyrics.clear();
    inFlightLrclibRequests.clear();
  });

  it('sin artist_name ("Sigue Bailandome"), salta directo a /api/search?q= y elige por título y duración (±6s)', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      return new Response(
        JSON.stringify([
          {
            trackName: 'Sigue Bailandome',
            artistName: 'Otro Remix',
            duration: 260, // fuera de ±6s
            syncedLyrics: '[00:01.00] Versión equivocada',
          },
          {
            trackName: 'Sigue Bailandome',
            artistName: 'Artista Correcto',
            duration: 214, // dentro de ±6s de 215
            syncedLyrics: '[00:04.00] Sigue bailandome',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await raceLyricsProviders(
      {
        title: 'Sigue Bailandome',
        artist: '',
        duration: 215,
        includeBackend: false,
      },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('https://lrclib.net/api/search?q=Sigue%20Bailandome');
    expect(calls[0]).not.toContain('/api/get');
    expect(calls[0]).not.toContain('track_name=');
    expect(res.found).toBe(true);
    expect(res.winner?.data.lines[0]?.text).toBe('Sigue bailandome');
  });

  it('fetchLrclibWithFallbacks sin artist_name NO llama /api/get ni genera 400', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(
        JSON.stringify([
          {
            trackName: 'Sigue Bailandome',
            artistName: 'Artista',
            duration: 215,
            syncedLyrics: '[00:02.00] Exacta por título',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await fetchLrclibWithFallbacks(
      {
        title: 'Sigue Bailandome',
        artist: '   ',
        duration: 215,
      },
      undefined,
      mockFetch
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe('https://lrclib.net/api/search?q=Sigue%20Bailandome');
    expect(res?.data.lines[0]?.text).toBe('Exacta por título');
  });
});

describe('LRCLIB Fix 3 · Deduplicación en vuelo (inFlightLyrics)', () => {
  beforeEach(() => {
    inFlightLyrics.clear();
    inFlightLrclibRequests.clear();
  });

  it('reutiliza la misma promesa para llamadas concurrentes (cero fetches dobles) y limpia el Map en finally', async () => {
    let fetchCount = 0;
    const mockFetch = vi.fn((input: RequestInfo | URL) => {
      fetchCount += 1;
      const url = String(input);
      return new Promise<Response>((resolve) => {
        setTimeout(() => {
          if (url.includes('/api/search?track_name=')) {
            resolve(
              new Response(
                JSON.stringify([
                  {
                    trackName: 'Dile',
                    artistName: 'Anuel AA',
                    duration: 168,
                    syncedLyrics: '[00:05.00] Una sola petición',
                  },
                ]),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          } else {
            resolve(new Response('[]', { status: 200 }));
          }
        }, 30);
      });
    }) as unknown as typeof fetch;

    const p1 = raceLyricsProviders(
      { title: 'Dile', artist: 'Anuel AA', album: 'Música', duration: 168, includeBackend: false },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );
    const p2 = raceLyricsProviders(
      { title: 'Dile (Official Video)', artist: 'Anuel AA', duration: 168, includeBackend: false },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );
    const p3 = raceLyricsProviders(
      { title: 'dile', artist: 'anuel aa', duration: 168, includeBackend: false },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );

    expect(inFlightLyrics.size).toBe(1);
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    // Solo 2 fetches (search?track_name&artist_name + search?q=), jamás 6
    expect(fetchCount).toBe(2);
    expect(r1.winner?.data.lines[0]?.text).toBe('Una sola petición');
    expect(r2.winner?.data.lines[0]?.text).toBe('Una sola petición');
    expect(r3.winner?.data.lines[0]?.text).toBe('Una sola petición');
    expect(inFlightLyrics.size).toBe(0);
  });

  it('StrictMode: si el primer caller aborta justo antes de que entre el segundo, reutiliza la promesa sin duplicar fetches', async () => {
    let fetchCount = 0;
    const mockFetch = vi.fn((input: RequestInfo | URL) => {
      fetchCount += 1;
      const url = String(input);
      return new Promise<Response>((resolve) => {
        setTimeout(() => {
          if (url.includes('/api/search?track_name=')) {
            resolve(
              new Response(
                JSON.stringify([
                  {
                    trackName: 'Callaita',
                    artistName: 'Bad Bunny',
                    duration: 250,
                    syncedLyrics: '[00:08.00] StrictMode dedupe',
                  },
                ]),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          } else {
            resolve(new Response('[]', { status: 200 }));
          }
        }, 35);
      });
    }) as unknown as typeof fetch;

    const c1 = new AbortController();
    const p1 = raceLyricsProviders(
      { title: 'Callaita', artist: 'Bad Bunny', duration: 250, includeBackend: false },
      { fetchImpl: mockFetch, signal: c1.signal, timeoutMs: 1500 }
    );
    // Simula unmount inmediato de StrictMode
    c1.abort();
    // Remount inmediato
    const p2 = raceLyricsProviders(
      { title: 'Callaita', artist: 'Bad Bunny', duration: 250, includeBackend: false },
      { fetchImpl: mockFetch, timeoutMs: 1500 }
    );

    const [, r2] = await Promise.all([p1, p2]);
    expect(fetchCount).toBe(2);
    expect(r2.found).toBe(true);
    expect(r2.winner?.data.lines[0]?.text).toBe('StrictMode dedupe');
    expect(inFlightLyrics.size).toBe(0);
  });
});
