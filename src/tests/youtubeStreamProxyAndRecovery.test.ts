import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  if (typeof globalThis.Audio === 'undefined') {
    globalThis.Audio = class FakeAudio {
      crossOrigin = '';
      preload = '';
      src = '';
      currentTime = 0;
      duration = 0;
      volume = 1;
      paused = true;
      ended = false;
      readyState = 0;
      addEventListener() {}
      removeEventListener() {}
      getAttribute() {
        return this.src || null;
      }
      setAttribute(_k: string, v: string) {
        if (_k === 'src') this.src = v;
      }
      removeAttribute() {
        this.src = '';
      }
      load() {}
      play() {
        return Promise.resolve();
      }
      pause() {}
    } as unknown as typeof Audio;
  }
});

import {
  INNERTUBE_FALLBACK_ORDER,
  buildProxyResponseHeaders,
  buildUpstreamRangeHeader,
  fetchYouTubeStreamWithRotation,
  isValidMediaUpstreamResponse,
} from '../../server/routes/youtubeStreamProxy.js';
import {
  buildRefreshStreamUrl,
  isYouTubeProxyStreamUrl,
} from '../services/audioEngine';

function fakeBody() {
  return { cancel: vi.fn().mockResolvedValue(undefined) } as unknown as ReadableStream<Uint8Array>;
}

describe('YouTube Stream Proxy (Range/206, validación y rotación InnerTube)', () => {
  it('mantiene el orden canónico IOS → ANDROID_VR → TVHTML5 → WEB_REMIX', () => {
    expect(INNERTUBE_FALLBACK_ORDER).toEqual(['IOS', 'ANDROID_VR', 'TVHTML5', 'WEB_REMIX']);
  });

  it('reenvía cabeceras Range/206 estrictas sin compresión ni transformaciones', () => {
    expect(buildUpstreamRangeHeader('bytes=0-1048575', 5_000_000, 1_048_576)).toBe(
      'bytes=0-1048575'
    );
    expect(buildUpstreamRangeHeader('bytes=2000000-', 5_000_000, 1_048_576)).toBe(
      'bytes=2000000-3048575'
    );
    expect(buildUpstreamRangeHeader('', 5_000_000, 0)).toBe('bytes=0-');

    const mockRes = {
      status: 206,
      headers: new Headers({
        'content-type': 'audio/mp4; codecs="mp4a.40.2"',
        'content-length': '1048576',
        'content-range': 'bytes 0-1048575/5000000',
      }),
      body: fakeBody(),
    };
    const headers = buildProxyResponseHeaders(mockRes, 'audio/mp4');
    expect(headers['Accept-Ranges']).toBe('bytes');
    expect(headers['Cache-Control']).toBe('no-store, no-transform');
    expect(headers['Content-Type']).toContain('audio/mp4');
    expect(headers['Content-Length']).toBe('1048576');
    expect(headers['Content-Range']).toBe('bytes 0-1048575/5000000');
    expect(headers['Content-Encoding']).toBeUndefined();
  });

  it('rechaza 403/404/410 y respuestas HTML antes de hacer pipe', () => {
    expect(
      isValidMediaUpstreamResponse(
        { status: 403, headers: new Headers({ 'content-type': 'audio/mp4' }), body: fakeBody() },
        'audio'
      )
    ).toBe(false);
    expect(
      isValidMediaUpstreamResponse(
        { status: 410, headers: new Headers({ 'content-type': 'video/mp4' }), body: fakeBody() },
        'video'
      )
    ).toBe(false);
    expect(
      isValidMediaUpstreamResponse(
        { status: 200, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }), body: fakeBody() },
        'audio'
      )
    ).toBe(false);
    expect(
      isValidMediaUpstreamResponse(
        { status: 206, headers: new Headers({ 'content-type': 'audio/mp4' }), body: fakeBody() },
        'audio'
      )
    ).toBe(true);
  });

  it('rota IOS (403) → ANDROID_VR (200 HTML) → TVHTML5 (206 audio/mp4) invalidando caché y cancelando cuerpos malos', async () => {
    const clients = [
      { name: 'IOS', ua: 'UA-IOS' },
      { name: 'ANDROID_VR', ua: 'UA-VR' },
      { name: 'TVHTML5', ua: 'UA-TV' },
      { name: 'WEB_REMIX', ua: 'UA-WEB' },
    ];
    const invalidateCache = vi.fn();
    const resolveStream = vi.fn(async (_id: string, _refresh: boolean, excluded: Set<string>) => {
      const next = clients.find((c) => !excluded.has(c.name));
      return next
        ? {
            url: `https://rr1.googlevideo.com/videoplayback?c=${next.name}`,
            ua: next.ua,
            mimeType: 'audio/mp4',
            contentLength: 4_000_000,
            clientName: next.name,
          }
        : null;
    });

    const iosBadBody = fakeBody();
    const vrHtmlBody = fakeBody();
    const tvGoodBody = fakeBody();
    const fetchUas: string[] = [];

    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const ua = new Headers(init?.headers).get('User-Agent') || '';
      fetchUas.push(ua);
      const u = String(url);
      if (u.includes('c=IOS')) {
        return { status: 403, headers: new Headers({ 'content-type': 'text/plain' }), body: iosBadBody } as Response;
      }
      if (u.includes('c=ANDROID_VR')) {
        return { status: 200, headers: new Headers({ 'content-type': 'text/html' }), body: vrHtmlBody } as Response;
      }
      return {
        status: 206,
        headers: new Headers({
          'content-type': 'audio/mp4',
          'content-length': '1048576',
          'content-range': 'bytes 0-1048575/4000000',
        }),
        body: tvGoodBody,
      } as Response;
    }) as unknown as typeof fetch;

    const res = await fetchYouTubeStreamWithRotation({
      videoId: 'dQw4w9WgXcQ',
      expectedKind: 'audio',
      clientRange: 'bytes=0-1048575',
      forceRefresh: false,
      resolveStream,
      invalidateCache,
      fetchImpl,
    });

    expect(res.ok).toBe(true);
    expect(res.clientName).toBe('TVHTML5');
    expect(res.status).toBe(206);
    expect(fetchUas).toEqual(['UA-IOS', 'UA-VR', 'UA-TV']);
    expect(invalidateCache).toHaveBeenCalledTimes(2);
    expect((iosBadBody as unknown as { cancel: ReturnType<typeof vi.fn> }).cancel).toHaveBeenCalledTimes(1);
    expect((vrHtmlBody as unknown as { cancel: ReturnType<typeof vi.fn> }).cancel).toHaveBeenCalledTimes(1);
    expect((tvGoodBody as unknown as { cancel: ReturnType<typeof vi.fn> }).cancel).not.toHaveBeenCalled();
  });
});

describe('Frontend recuperación automática ?refresh=1 en MediaError code 4', () => {
  it('identifica URLs de proxy de YouTube y agrega refresh=1 limpiamente', () => {
    expect(isYouTubeProxyStreamUrl('http://localhost:4000/api/youtube/stream?v=dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeProxyStreamUrl('http://localhost:4000/api/youtube/video-stream?v=dQw4w9WgXcQ')).toBe(true);
    expect(isYouTubeProxyStreamUrl('https://radio.example.com/stream')).toBe(false);

    expect(buildRefreshStreamUrl('http://localhost:4000/api/youtube/stream?v=dQw4w9WgXcQ')).toBe(
      'http://localhost:4000/api/youtube/stream?v=dQw4w9WgXcQ&refresh=1'
    );
  });
});
