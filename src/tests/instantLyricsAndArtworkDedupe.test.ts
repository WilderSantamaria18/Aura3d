import { describe, it, expect, vi, beforeEach } from 'vitest';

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
  buildNormalizedSongKey,
  lyricsCacheStore,
} from '../services/lyrics/lyricsCacheStore';
import { raceLyricsProviders } from '../services/lyrics/lyricsRaceEngine';
import { prefetchNextTrackLyrics } from '../hooks/useLyrics';
import {
  clearArtworkResolverCache,
  resolveSingleArtworkUrl,
} from '../services/artworkResolverCache';
import type { EnhancedLyricsData } from '../types/lyrics';
import type { Track } from '../types/audio';

const SAMPLE_SYNCED: EnhancedLyricsData = {
  synced: true,
  isWordSynced: false,
  source: 'api',
  lines: [{ time: 1, text: 'Dile que solo yo' }],
};

describe('Caché de 2 niveles (RAM + IndexedDB fallback) y reutilización cross-platform', () => {
  beforeEach(() => {
    lyricsCacheStore.clear();
  });

  it('reutiliza la letra entre Spotify y YouTube mediante clave normalizada cleanArtist::cleanTitle', async () => {
    const songKey = buildNormalizedSongKey('Anuel AA feat. Someone', 'Dile (Official Video)');
    expect(songKey).toBe('anuel aa::dile');

    lyricsCacheStore.set('spotify:track:111', songKey, SAMPLE_SYNCED, 'LRCLIB');

    // Mismo track, distinto ID (ahora en YouTube)
    const ytHit = lyricsCacheStore.getSync('yt_abc12345678', buildNormalizedSongKey('Anuel AA', 'Dile'));
    expect(ytHit?.hit).toBe('positive');
    if (ytHit?.hit === 'positive') {
      expect(ytHit.entry.data.lines[0]?.text).toBe('Dile que solo yo');
      expect(ytHit.entry.source).toBe('LRCLIB');
    }

    const asyncHit = await lyricsCacheStore.getAsync('yt_abc12345678', songKey);
    expect(asyncHit?.hit).toBe('positive');
  });

  it('respeta caché negativo temporal de 10 minutos', () => {
    const now = 1_000_000;
    lyricsCacheStore.setNegative('yt_inst', 'artista::instrumental', 10 * 60 * 1000, now);
    expect(lyricsCacheStore.getSync('yt_inst', 'artista::instrumental', now + 60_000)).toEqual({
      hit: 'negative',
    });
    expect(lyricsCacheStore.getSync('yt_inst', 'artista::instrumental', now + 11 * 60 * 1000)).toBeNull();
  });
});

describe('Carrera paralela de letras con cancelación y mejora progresiva', () => {
  it('entrega el primer syncedLyrics ganador y aborta las peticiones más lentas', async () => {
    const abortedSignals: boolean[] = [];

    const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const signal = init?.signal as AbortSignal | undefined;
      if (url.includes('/api/get?')) {
        return new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  trackName: 'Dile',
                  artistName: 'Anuel AA',
                  duration: 168,
                  syncedLyrics: '[00:02.00] Ganador rápido',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          }, 15);
        });
      }
      // Los otros proveedores son lentos y deben ser cancelados por AbortController
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener(
          'abort',
          () => {
            abortedSignals.push(true);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      });
    }) as unknown as typeof fetch;

    const updates: string[] = [];
    const res = await raceLyricsProviders(
      {
        title: 'Dile (Official Video)',
        artist: 'Anuel AA',
        album: 'Real Hasta la Muerte 2',
        duration: 168,
        includeBackend: false,
      },
      {
        fetchImpl: mockFetch,
        timeoutMs: 1500,
        onResult: (c) => updates.push(c.data.lines[0]?.text || ''),
      }
    );

    expect(res.found).toBe(true);
    expect(res.winner?.data.lines[0]?.text).toBe('Ganador rápido');
    expect(updates).toEqual(['Ganador rápido']);
    expect(abortedSignals.length).toBeGreaterThanOrEqual(2);
  });

  it('actualiza suavemente de plainLyrics a syncedLyrics cuando el sincronizado llega después', async () => {
    const mockFetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/get?')) {
        return new Promise<Response>((resolve) => {
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify({
                    trackName: 'Tema',
                    artistName: 'Artista',
                    duration: 180,
                    plainLyrics: 'Verso plano',
                  }),
                  { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
              ),
            10
          );
        });
      }
      if (url.includes('/api/search?track_name=')) {
        return new Promise<Response>((resolve) => {
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify([
                    {
                      trackName: 'Tema',
                      artistName: 'Artista',
                      duration: 180,
                      syncedLyrics: '[00:05.00] Verso sincronizado',
                    },
                  ]),
                  { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
              ),
            55
          );
        });
      }
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    }) as unknown as typeof fetch;

    const ranks: number[] = [];
    const res = await raceLyricsProviders(
      { title: 'Tema', artist: 'Artista', album: 'Álbum Real', duration: 180, includeBackend: false },
      {
        fetchImpl: mockFetch,
        timeoutMs: 1500,
        onResult: (c) => ranks.push(c.rank),
      }
    );

    expect(ranks).toEqual([1, 2]);
    expect(res.winner?.data.synced).toBe(true);
    expect(res.winner?.data.lines[0]?.text).toBe('Verso sincronizado');
  });
});

describe('Prefetch de siguiente canción en cola', () => {
  beforeEach(() => {
    lyricsCacheStore.clear();
  });

  it('precarga queue[currentIndex + 1] en caché RAM y no repite HTTP al consultarla', async () => {
    const queue: Track[] = [
      { id: 'yt_1', title: 'Primera', artist: 'A', album: 'Disco Uno', duration: 180, sourceType: 'youtube', addedAt: 1 },
      { id: 'yt_2', title: 'Segunda', artist: 'B', album: 'Disco Dos', duration: 200, sourceType: 'youtube', addedAt: 2 },
    ];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/get?')) {
        return new Response(
          JSON.stringify({
            trackName: 'Segunda',
            artistName: 'B',
            duration: 200,
            syncedLyrics: '[00:03.00] Ya precargada',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as unknown as typeof fetch;

    const ok = await prefetchNextTrackLyrics(queue, 0, 'yt_1', mockFetch);
    expect(ok).toBe(true);
    const hit = lyricsCacheStore.getSync('yt_2', buildNormalizedSongKey('B', 'Segunda'));
    expect(hit?.hit).toBe('positive');
    if (hit?.hit === 'positive') {
      expect(hit.entry.data.lines[0]?.text).toBe('Ya precargada');
    }

    const callsBefore = (mockFetch as ReturnType<typeof vi.fn>).mock.calls.length;
    const secondOk = await prefetchNextTrackLyrics(queue, 0, 'yt_1', mockFetch);
    expect(secondOk).toBe(false);
    expect((mockFetch as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
  });
});

describe('Resolución única de portadas por videoId (sin 404 duplicados)', () => {
  beforeEach(() => {
    clearArtworkResolverCache();
  });

  it('deduplica 5 llamadas concurrentes para el mismo videoId en una sola petición', async () => {
    const mockFetch = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(
        JSON.stringify({
          videoId: 'dQw4w9WgXcQ',
          url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const results = await Promise.all([
      resolveSingleArtworkUrl({ youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' }, { fetchImpl: mockFetch }),
      resolveSingleArtworkUrl({ youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' }, { fetchImpl: mockFetch }),
      resolveSingleArtworkUrl({ youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' }, { fetchImpl: mockFetch }),
      resolveSingleArtworkUrl({ youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' }, { fetchImpl: mockFetch }),
      resolveSingleArtworkUrl({ youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' }, { fetchImpl: mockFetch }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(results.every((u) => u === 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg')).toBe(true);

    // Una 6ta llamada usa la caché sin volver a llamar a fetch
    const cachedUrl = await resolveSingleArtworkUrl(
      { youtubeId: 'dQw4w9WgXcQ', sourceType: 'youtube' },
      { fetchImpl: mockFetch }
    );
    expect(cachedUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('usa directamente carátula cuadrada de YT Music sin consultar i.ytimg.com', async () => {
    const mockFetch = vi.fn();
    const url = await resolveSingleArtworkUrl(
      {
        youtubeId: 'dQw4w9WgXcQ',
        coverUrl: 'https://lh3.googleusercontent.com/abc=w120-h120-l90-rj',
        sourceType: 'youtube',
      },
      { fetchImpl: mockFetch as unknown as typeof fetch }
    );
    expect(url).toBe('https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj');
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
