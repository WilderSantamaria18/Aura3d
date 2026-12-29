import { describe, it, expect, vi } from 'vitest';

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

import { fetchLrclibWithFallbacks, pickBestLrclibRecord } from '../services/lyrics/lyricsProviders';
import { cleanLrclibQueryText } from '../utils/musicMetadata';
import { getProfileAvatarInitial, resolveProfileDisplayName } from '../utils/profileAvatar';
import { canCommitLyricsForTrack } from '../hooks/useLyrics';
import { getFallbackCoverUrl, upgradeCoverUrl } from '../utils/coverUrlUpgrade';

describe('LRCLIB fallbacks y selección ±6s', () => {
  it('limpia tags (Official Video), (Lyrics) y feat. antes de consultar', () => {
    expect(cleanLrclibQueryText('Dile (Official Video)')).toBe('Dile');
    expect(cleanLrclibQueryText('Tití Me Preguntó [Lyrics]')).toBe('Tití Me Preguntó');
    expect(cleanLrclibQueryText('Ella Baila Sola feat. Peso Pluma')).toBe('Ella Baila Sola');
  });

  it('elige syncedLyrics con duración más cercana dentro de ±6s', () => {
    const picked = pickBestLrclibRecord(
      [
        {
          trackName: 'Dile',
          artistName: 'Anuel AA',
          duration: 168,
          plainLyrics: 'Solo texto',
          syncedLyrics: null,
        },
        {
          trackName: 'Dile (Official Video)',
          artistName: 'Anuel AA',
          duration: 173,
          syncedLyrics: '[00:01.00] Versión lejana',
        },
        {
          trackName: 'Dile',
          artistName: 'Anuel AA',
          duration: 169,
          syncedLyrics: '[00:01.00] Versión exacta',
        },
      ],
      { title: 'Dile', artist: 'Anuel AA', duration: 168, durationTrusted: true }
    );
    expect(picked?.syncedLyrics).toBe('[00:01.00] Versión exacta');
  });

  it('hace fallback 1 (/api/search?track_name&artist_name) y fallback 2 (/api/search?q=) tras 404 en /api/get', async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/get?')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('/api/search?track_name=')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/search?q=')) {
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
      return new Response('Unexpected', { status: 500 });
    }) as unknown as typeof fetch;

    const result = await fetchLrclibWithFallbacks(
      {
        title: 'Dile (Official Video)',
        artist: 'Anuel AA feat. Someone',
        album: 'Real Hasta la Muerte 2',
        duration: 168,
      },
      undefined,
      mockFetch
    );

    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain('https://lrclib.net/api/get?');
    expect(calls[1]).toContain('https://lrclib.net/api/search?track_name=Dile&artist_name=Anuel+AA');
    expect(calls[1]).not.toContain('album_name=');
    expect(calls[2]).toContain('https://lrclib.net/api/search?q=Dile%20Anuel%20AA');
    expect(result?.data.synced).toBe(true);
    expect(result?.data.lines[0]?.text).toBe('Dile que solo yo');
  });
});

describe('Inicial del avatar de perfil', () => {
  it('toma la inicial del nombre real y nunca de placeholders ni correos distintos', () => {
    expect(
      getProfileAvatarInitial({
        customName: 'Alex SAD',
        accountName: 'Cuenta YouTube',
        fallbackEmail: 'correo@ejemplo.com',
      })
    ).toBe('A');

    expect(
      getProfileAvatarInitial({
        displayName: 'María',
        accountName: 'Cuenta YouTube',
      })
    ).toBe('M');

    expect(getProfileAvatarInitial({ accountName: 'Cuenta YouTube' })).toBe('');
    expect(getProfileAvatarInitial({ accountName: 'User' })).toBe('');
    expect(getProfileAvatarInitial({ accountName: 'Invitado' })).toBe('');
    expect(getProfileAvatarInitial({ accountName: 'alguien@gmail.com' })).toBe('');
    expect(resolveProfileDisplayName({ customName: '  ', accountName: 'Cuenta YouTube' })).toBe('');
  });
});

describe('Guard contra race condition al cambiar de pista', () => {
  it('descarta respuestas lentas de una pista anterior o canceladas', () => {
    expect(canCommitLyricsForTrack('yt_old', 'yt_new', false)).toBe(false);
    expect(canCommitLyricsForTrack('yt_new', 'yt_new', true)).toBe(false);
    expect(canCommitLyricsForTrack(undefined, 'yt_new', false)).toBe(false);
    expect(canCommitLyricsForTrack('yt_new', 'yt_new', false)).toBe(true);
  });
});

describe('Portadas HD YouTube / YT Music', () => {
  it('escala lh3.googleusercontent.com a =w1200-h1200-l90-rj y hace fallback maxresdefault -> sddefault -> hq720', () => {
    expect(
      upgradeCoverUrl('https://lh3.googleusercontent.com/abc123=w60-h60-l90-rj')
    ).toBe('https://lh3.googleusercontent.com/abc123=w1200-h1200-l90-rj');

    expect(
      getFallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg');
    expect(
      getFallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg');
  });
});
