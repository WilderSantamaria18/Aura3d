import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  fetchYouTubeCaptions,
  parseYouTubeCaptionsPayload,
  resetYouTubeCaptionsCacheForTests,
} from '../services/lyrics/youtubeCaptions';

describe('youtubeCaptions fallback sincronizado', () => {
  beforeEach(() => {
    resetYouTubeCaptionsCacheForTests();
  });

  it('convierte líneas y timestamps por palabra de /api/youtube/captions en EnhancedLyricsData', () => {
    const parsed = parseYouTubeCaptionsPayload({
      videoId: 'dQw4w9WgXcQ',
      lang: 'es',
      isAuto: false,
      synced: true,
      lines: [
        {
          time: 12.5,
          text: 'Nunca te abandonaré',
          words: [
            { text: 'Nunca', startTime: 12.5, endTime: 12.9 },
            { text: 'te', startTime: 12.9, endTime: 13.1 },
            { text: 'abandonaré', startTime: 13.1, endTime: 13.9 },
          ],
        },
        { time: 16.0, text: 'Segunda línea' },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.synced).toBe(true);
    expect(parsed?.isWordSynced).toBe(true);
    expect(parsed?.lines).toHaveLength(2);
    expect(parsed?.lines[0].words).toHaveLength(3);
    expect(parsed?.lines[1].time).toBe(16.0);
  });

  it('devuelve null cuando el vídeo no tiene subtítulos y cachea la respuesta', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ videoId: 'dQw4w9WgXcQ', synced: false, lines: [] }), { status: 200 })
    );

    const first = await fetchYouTubeCaptions('yt_dQw4w9WgXcQ', {
      fetchImpl: fetchMock as unknown as typeof fetch,
      lang: 'es',
    });
    const second = await fetchYouTubeCaptions('dQw4w9WgXcQ', {
      fetchImpl: fetchMock as unknown as typeof fetch,
      lang: 'es',
    });

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('activa backoff silencioso si el backend no está disponible', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const res1 = await fetchYouTubeCaptions('dQw4w9WgXcQ', {
      fetchImpl: fetchMock as unknown as typeof fetch,
      lang: 'es',
    });
    const res2 = await fetchYouTubeCaptions('abcdefghijk', {
      fetchImpl: fetchMock as unknown as typeof fetch,
      lang: 'es',
    });

    expect(res1).toBeNull();
    expect(res2).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
