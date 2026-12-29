import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: vi.fn(() => ({ active: false, playing: false, time: 0, sourceKind: 'none' })),
    getOutputLatency: vi.fn(() => 0.18),
    onClockResync: () => () => {},
  },
  AudioEngine: {
    getInstance: () => ({
      setOutputDevice: vi.fn().mockResolvedValue(true),
      getDirectMediaTime: () => ({ active: false, playing: false, time: 0, sourceKind: 'none' }),
      getOutputLatency: () => 0.18,
      onClockResync: () => () => {},
    }),
  },
}));

import { inFlightLyrics, raceLyricsProviders } from '../services/lyrics/lyricsRaceEngine';
import { audioEngine } from '../services/audioEngine';
import { registerLiveTimeProvider } from '../services/playbackClock';
import { getLyricTime } from '../hooks/useLyricSync';
import { usePlayerStore } from '../stores/playerStore';
import {
  buildCanvasCacheKey,
  isGenericCanvasAlbum,
  resolveCanvasProviderOrder,
} from '../../server/routes/canvasRoutes.js';

describe('Jerarquía de letras: sílaba (rank 3) > línea (rank 2) > plano (rank 1)', () => {
  beforeEach(() => {
    inFlightLyrics.clear();
  });

  it('no cancela el backend de sílabas cuando LRCLIB line-synced llega primero y hace upgrade automático a palabra/sílaba', async () => {
    let backendAborted = false;
    const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const signal = init?.signal as AbortSignal | undefined;

      if (url.includes('/api/lyrics/lossless')) {
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({
                  source: 'betterlyrics-ttml',
                  syncedLyrics: '[00:02.00] <00:02.00>Hola <00:02.45>mundo',
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              )
            );
          }, 55);
          signal?.addEventListener(
            'abort',
            () => {
              backendAborted = true;
              clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true }
          );
        });
      }

      if (url.includes('lrclib.net/api/search?track_name=')) {
        return new Promise<Response>((resolve) => {
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify([
                    {
                      trackName: 'Hola Mundo',
                      artistName: 'Artista',
                      duration: 180,
                      syncedLyrics: '[00:02.00] Hola mundo',
                    },
                  ]),
                  { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
              ),
            10
          );
        });
      }

      return Promise.resolve(new Response('[]', { status: 200 }));
    }) as unknown as typeof fetch;

    const ranks: number[] = [];
    const res = await raceLyricsProviders(
      {
        title: 'Hola Mundo',
        artist: 'Artista',
        duration: 180,
        includeBackend: true,
      },
      {
        fetchImpl: mockFetch,
        timeoutMs: 1500,
        backendUrl: 'http://localhost:4000',
        onResult: (c) => ranks.push(c.rank),
      }
    );

    expect(backendAborted).toBe(false);
    expect(ranks).toEqual([2, 3]);
    expect(res.found).toBe(true);
    expect(res.winner?.rank).toBe(3);
    expect(res.winner?.data.isWordSynced).toBe(true);
    expect(res.winner?.source).toBe('BetterLyrics');
  });

  it('cuando llega sílaba (rank 3) primero, aborta los demás proveedores y nunca degrada a línea', async () => {
    let lrclibAborted = false;
    const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const signal = init?.signal as AbortSignal | undefined;

      if (url.includes('/api/lyrics/lossless')) {
        return new Promise<Response>((resolve) => {
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify({
                    source: 'unison',
                    syncedLyrics: '[00:01.00] <00:01.00>Una <00:01.30>sílaba',
                  }),
                  { status: 200, headers: { 'Content-Type': 'application/json' } }
                )
              ),
            10
          );
        });
      }

      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener(
          'abort',
          () => {
            lrclibAborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      });
    }) as unknown as typeof fetch;

    const res = await raceLyricsProviders(
      {
        title: 'Tema Rápido',
        artist: 'Artista',
        duration: 180,
        includeBackend: true,
      },
      {
        fetchImpl: mockFetch,
        timeoutMs: 1500,
        backendUrl: 'http://localhost:4000',
      }
    );

    expect(lrclibAborted).toBe(true);
    expect(res.winner?.rank).toBe(3);
    expect(res.winner?.data.isWordSynced).toBe(true);
  });
});

describe('Sincronización de letras (getLyricTime)', () => {
  beforeEach(() => {
    registerLiveTimeProvider(null);
    usePlayerStore.setState({
      lyricsOffset: 0,
      isSpotifyYouTubeFallback: false,
      activeMusicPlatform: 'youtube',
      isSpotifyConnected: false,
      currentTrack: {
        id: 'yt_test1',
        title: 'Test',
        artist: 'Artist',
        duration: 180,
        sourceType: 'youtube',
        youtubeId: 'test1',
        isIframePlayback: false,
        addedAt: 1,
      },
    });
  });

  it('no resta outputLatency en audio nativo HTMLMediaElement (evita retraso duplicado)', () => {
    vi.mocked(audioEngine.getDirectMediaTime).mockReturnValue({
      active: true,
      playing: true,
      time: 42.5,
      sourceKind: 'media',
    } as { active: boolean; playing: boolean; time: number });

    expect(getLyricTime()).toBeCloseTo(42.5, 4);
  });

  it('sí resta outputLatency en WebAudio AudioBuffer', () => {
    vi.mocked(audioEngine.getDirectMediaTime).mockReturnValue({
      active: true,
      playing: true,
      time: 42.5,
      sourceKind: 'buffer',
    } as { active: boolean; playing: boolean; time: number });

    expect(getLyricTime()).toBeCloseTo(42.5 - 0.18, 4);
  });

  it('usa el lector directo del iframe de YouTube en modo isIframePlayback', () => {
    vi.mocked(audioEngine.getDirectMediaTime).mockReturnValue({
      active: false,
      playing: false,
      time: 0,
      sourceKind: 'none',
    } as { active: boolean; playing: boolean; time: number });

    usePlayerStore.setState((s) => ({
      currentTrack: s.currentTrack ? { ...s.currentTrack, isIframePlayback: true } : null,
    }));
    const unsub = registerLiveTimeProvider(() => ({ active: true, playing: true, time: 18.75 }));
    try {
      expect(getLyricTime()).toBeCloseTo(18.75, 4);
    } finally {
      unsub();
    }
  });
});

describe('Reglas de Canvas (Apple Music + Spotify Canvas en YouTube, solo Apple Music en Spotify)', () => {
  it('detecta álbumes genéricos correctamente', () => {
    expect(isGenericCanvasAlbum('Música')).toBe(true);
    expect(isGenericCanvasAlbum('YouTube Music')).toBe(true);
    expect(isGenericCanvasAlbum('')).toBe(true);
    expect(isGenericCanvasAlbum('Un Verano Sin Ti')).toBe(false);
  });

  it('genera claves de caché distintas para dos canciones diferentes del mismo artista con álbum genérico', () => {
    const k1 = buildCanvasCacheKey({
      platform: 'youtube',
      preferredSource: 'auto',
      artist: 'Anuel AA',
      title: 'Dile',
      album: 'Música',
      youtubeId: 'vid1',
    });
    const k2 = buildCanvasCacheKey({
      platform: 'youtube',
      preferredSource: 'auto',
      artist: 'Anuel AA',
      title: 'China',
      album: 'Música',
      youtubeId: 'vid2',
    });
    expect(k1).not.toBe(k2);
  });

  it('en el entorno Spotify fuerza SIEMPRE solo Apple Music', () => {
    expect(resolveCanvasProviderOrder('spotify', 'auto')).toEqual(['apple-music']);
    expect(resolveCanvasProviderOrder('spotify', 'spotify-canvas')).toEqual(['apple-music']);
    expect(resolveCanvasProviderOrder('spotify', 'apple-music')).toEqual(['apple-music']);
  });

  it('en el entorno YouTube soporta Apple Music y Spotify Canvas según preferencia', () => {
    expect(resolveCanvasProviderOrder('youtube', 'auto')).toEqual([
      'apple-music',
      'spotify-canvas',
      'tidal',
      'boidu',
      'koiiverse',
    ]);
    expect(resolveCanvasProviderOrder('youtube', 'spotify-canvas')).toEqual([
      'spotify-canvas',
      'apple-music',
      'tidal',
      'boidu',
      'koiiverse',
    ]);
    expect(resolveCanvasProviderOrder('youtube', 'apple-music')).toEqual([
      'apple-music',
      'tidal',
      'boidu',
      'koiiverse',
    ]);
  });
});
