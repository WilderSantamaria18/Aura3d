import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  forgetEmbeddableMirror,
  getCachedEmbeddableMirror,
  rememberEmbeddableMirror,
  resetEmbeddableMirrorCache,
  resolveEmbeddableYouTubeMirror,
} from '../services/youtubeEmbedMirror';

describe('youtubeEmbedMirror', () => {
  beforeEach(() => {
    resetEmbeddableMirrorCache();
    vi.restoreAllMocks();
  });

  it('guarda, normaliza prefijo yt_ y olvida espejos incrustables', () => {
    expect(getCachedEmbeddableMirror('ZAW9358S9rY')).toBeNull();

    rememberEmbeddableMirror('yt_ZAW9358S9rY', 'OCwqVPC1wb8');
    expect(getCachedEmbeddableMirror('ZAW9358S9rY')).toBe('OCwqVPC1wb8');
    expect(getCachedEmbeddableMirror('yt_ZAW9358S9rY')).toBe('OCwqVPC1wb8');

    // No permite auto-mapeo
    rememberEmbeddableMirror('abc12345678', 'abc12345678');
    expect(getCachedEmbeddableMirror('abc12345678')).toBeNull();

    // Olvidar por el mirrorId también limpia la entrada original
    forgetEmbeddableMirror('OCwqVPC1wb8');
    expect(getCachedEmbeddableMirror('ZAW9358S9rY')).toBeNull();
  });

  it('deduplica llamadas en vuelo y cachea el espejo resuelto por el backend', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        embeddable: true,
        videoId: 'OCwqVPC1wb8',
        originalVideoId: 'ZAW9358S9rY',
        mirrored: true,
        title: 'CÓMO SE SIENTE (Remix)',
        duration: 232,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      resolveEmbeddableYouTubeMirror({
        videoId: 'ZAW9358S9rY',
        title: 'Cómo Se Siente Remix',
        artist: 'Bad Bunny',
        duration: 228,
        excludeIds: ['yt_ZAW9358S9rY'],
      }),
      resolveEmbeddableYouTubeMirror({
        videoId: 'ZAW9358S9rY',
        title: 'Cómo Se Siente Remix',
        artist: 'Bad Bunny',
        duration: 228,
        excludeIds: ['ZAW9358S9rY'],
      }),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] || '');
    expect(calledUrl).toContain('/api/youtube/embeddable-mirror?');
    expect(calledUrl).toContain('v=ZAW9358S9rY');
    expect(calledUrl).toContain('exclude=ZAW9358S9rY');
    expect(a?.videoId).toBe('OCwqVPC1wb8');
    expect(b?.videoId).toBe('OCwqVPC1wb8');
    expect(getCachedEmbeddableMirror('ZAW9358S9rY')).toBe('OCwqVPC1wb8');
  });

  it('devuelve null si el backend no encuentra versión incrustable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          embeddable: false,
          videoId: '',
          originalVideoId: 'ZAW9358S9rY',
          mirrored: false,
        }),
      })
    );

    const res = await resolveEmbeddableYouTubeMirror({ videoId: 'ZAW9358S9rY' });
    expect(res).toBeNull();
    expect(getCachedEmbeddableMirror('ZAW9358S9rY')).toBeNull();
  });
});
