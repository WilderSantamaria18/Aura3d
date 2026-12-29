import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getCurrentTime: () => 0,
  },
  AudioEngine: {
    getInstance: () => ({
      getCurrentTime: () => 0,
    }),
  },
}));

import { getFallbackCoverUrl } from '../utils/coverUrlUpgrade';
import {
  buildYouTubeFallbackEmbedUrl,
  probeVideoStreamHealth,
} from '../components/Player/NativeYouTubeVideo';
import { SpatialVisionService } from '../services/spatialVisionService';

describe('Resiliencia de portadas ante proxy :4000 caído', () => {
  it('reemplaza URLs de proxy local por https://i.ytimg.com/vi/<id>/hqdefault.jpg', () => {
    expect(
      getFallbackCoverUrl('http://localhost:4000/api/youtube/thumbnail?v=dQw4w9WgXcQ')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    expect(
      getFallbackCoverUrl('/api/music/cover?id=abc123DEF45')
    ).toBe('https://i.ytimg.com/vi/abc123DEF45/hqdefault.jpg');

    expect(
      getFallbackCoverUrl('http://127.0.0.1:4000/api/cover/proxy', 'dQw4w9WgXcQ')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  });
});

describe('Reproductor de video YouTube limpio y fallback automático', () => {
  it('probeVideoStreamHealth valida 200/206 video/* y detecta 403 o :4000 caído', async () => {
    const ok206 = vi.fn(
      async () =>
        new Response(new Uint8Array([0, 1]), {
          status: 206,
          headers: { 'content-type': 'video/mp4' },
        })
    ) as unknown as typeof fetch;
    expect(await probeVideoStreamHealth('http://localhost:4000/v', undefined, ok206)).toEqual({
      ok: true,
      reachable: true,
      status: 206,
    });

    const err403 = vi.fn(async () => new Response('Forbidden', { status: 403 })) as unknown as typeof fetch;
    expect(await probeVideoStreamHealth('http://localhost:4000/v', undefined, err403)).toEqual({
      ok: false,
      reachable: true,
      status: 403,
    });

    const json200 = vi.fn(
      async () =>
        new Response('{"error":"no stream"}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    ) as unknown as typeof fetch;
    expect(await probeVideoStreamHealth('http://localhost:4000/v', undefined, json200)).toEqual({
      ok: false,
      reachable: true,
      status: 200,
    });

    const refused = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await probeVideoStreamHealth('http://localhost:4000/v', undefined, refused)).toEqual({
      ok: false,
      reachable: false,
      status: 0,
    });
  });

  it('buildYouTubeFallbackEmbedUrl oculta controles y mantiene autoplay limpio', () => {
    const url = buildYouTubeFallbackEmbedUrl('dQw4w9WgXcQ', 42.9);
    expect(url).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?');
    expect(url).toContain('controls=0');
    expect(url).toContain('disablekb=1');
    expect(url).toContain('fs=0');
    expect(url).toContain('iv_load_policy=3');
    expect(url).toContain('rel=0');
    expect(url).toContain('autoplay=1');
    expect(url).toContain('mute=1');
    expect(url).toContain('start=42');
  });
});

describe('Aislamiento de MediaPipe', () => {
  it('loadModels() no hace nada si el usuario no activó explícitamente la cámara', async () => {
    const svc = SpatialVisionService.getInstance();
    await expect(svc.loadModels()).resolves.toBeUndefined();
  });
});
