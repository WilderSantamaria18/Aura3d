import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';

vi.mock('../stores/playerStore', () => ({
  usePlayerStore: {
    getState: () => ({ queue: [], currentTrack: null, repeatMode: 'off' }),
    subscribe: () => () => {},
  },
}));
vi.mock('../hooks/useLyrics', () => ({
  prefetchLyricsIntoCache: vi.fn().mockResolvedValue(undefined),
}));

import * as chameleonService from '../services/chameleonPaletteService';
import { prewarmTrackPalette } from '../services/nextTrackPrefetchService';
import type { Track } from '../types/audio';

const require = createRequire(import.meta.url);
const {
  isAllowedCoverUrl,
  fetchCoverDataUrl,
  clearCoverCache,
} = require('../../electron/coverFetch.cjs');
const {
  drawThumbarGlyph,
  createThumbarController,
} = require('../../electron/thumbar.cjs');

describe('Electron Cover Fetch Proxy (Liner cover-fetch)', () => {
  beforeEach(() => {
    clearCoverCache();
  });

  it('valida estrictamente dominios HTTPS permitidos y rechaza URLs inseguras', () => {
    expect(isAllowedCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg')).toBe(true);
    expect(isAllowedCoverUrl('https://lh3.googleusercontent.com/abc=w544-h544')).toBe(true);
    expect(isAllowedCoverUrl('https://yt3.ggpht.com/avatar')).toBe(true);
    expect(isAllowedCoverUrl('https://i.scdn.co/image/ab67616d0000b273')).toBe(true);

    expect(isAllowedCoverUrl('http://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg')).toBe(false);
    expect(isAllowedCoverUrl('https://i.ytimg.com:8443/vi/abc/mqdefault.jpg')).toBe(false);
    expect(isAllowedCoverUrl('https://user:pass@i.ytimg.com/vi/abc/mqdefault.jpg')).toBe(false);
    expect(isAllowedCoverUrl('https://evil.example.com/ytimg.com/cover.jpg')).toBe(false);
    expect(isAllowedCoverUrl('file:///C:/secret.png')).toBe(false);
  });

  it('descarga imagen válida, devuelve data URL y usa caché LRU en llamadas repetidas', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      url: 'https://lh3.googleusercontent.com/cover1',
      headers: {
        get: (h: string) =>
          h.toLowerCase() === 'content-type'
            ? 'image/jpeg; charset=utf-8'
            : h.toLowerCase() === 'content-length'
              ? '4'
              : null,
      },
      arrayBuffer: async () => bytes,
    });

    const first = await fetchCoverDataUrl('https://lh3.googleusercontent.com/cover1', mockFetch);
    const second = await fetchCoverDataUrl('https://lh3.googleusercontent.com/cover1', mockFetch);

    expect(first).toBe(`data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`);
    expect(second).toBe(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('rechaza respuestas que no son imagen o superan el límite de 5 MB', async () => {
    const htmlFetch = vi.fn().mockResolvedValue({
      ok: true,
      url: 'https://i.ytimg.com/not-image',
      headers: { get: () => 'text/html' },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    expect(await fetchCoverDataUrl('https://i.ytimg.com/not-image', htmlFetch)).toBeNull();

    const hugeFetch = vi.fn().mockResolvedValue({
      ok: true,
      url: 'https://i.ytimg.com/huge.jpg',
      headers: {
        get: (h: string) =>
          h.toLowerCase() === 'content-type'
            ? 'image/jpeg'
            : h.toLowerCase() === 'content-length'
              ? String(6 * 1024 * 1024)
              : null,
      },
      arrayBuffer: async () => new Uint8Array([1]).buffer,
    });
    expect(await fetchCoverDataUrl('https://i.ytimg.com/huge.jpg', hugeFetch)).toBeNull();
  });
});

describe('Electron Windows Thumbar Controller (Liner thumbar)', () => {
  it('rasteriza glifos RGBA supersampleados 4x con píxeles visibles para los 4 iconos', () => {
    for (const glyph of ['prev', 'play', 'pause', 'next'] as const) {
      const buf16 = drawThumbarGlyph(glyph, 16);
      const buf32 = drawThumbarGlyph(glyph, 32);
      expect(buf16.length).toBe(16 * 16 * 4);
      expect(buf32.length).toBe(32 * 32 * 4);
      const hasOpaquePixel = Array.from(buf16 as Buffer).some((v) => v > 200);
      expect(hasOpaquePixel).toBe(true);
    }
  });

  it('memoiza setThumbarButtons, alterna Play/Pausa y despacha comandos de reproducción', () => {
    const setThumbarButtons = vi.fn();
    const sendCommand = vi.fn();
    const fakeNativeImage = {
      createFromBitmap: vi.fn((_buf, opts) => ({
        opts,
        addRepresentation: vi.fn(),
      })),
    };
    const controller = createThumbarController({
      getWindow: () => ({ isDestroyed: () => false, setThumbarButtons }),
      sendCommand,
      nativeImage: fakeNativeImage,
      platform: 'win32',
    });

    expect(controller.update(true, true)).toBe(true);
    expect(controller.update(true, true)).toBe(false); // memoizado: no vuelve a llamar Win32
    expect(setThumbarButtons).toHaveBeenCalledTimes(1);

    const firstButtons = setThumbarButtons.mock.calls[0][0];
    expect(firstButtons).toHaveLength(3);
    expect(firstButtons[1].tooltip).toBe('Pausar');
    firstButtons[0].click();
    firstButtons[1].click();
    firstButtons[2].click();
    expect(sendCommand).toHaveBeenNthCalledWith(1, 'previous');
    expect(sendCommand).toHaveBeenNthCalledWith(2, 'play-pause');
    expect(sendCommand).toHaveBeenNthCalledWith(3, 'next');

    expect(controller.update(true, false)).toBe(true);
    expect(setThumbarButtons).toHaveBeenCalledTimes(2);
    expect(setThumbarButtons.mock.calls[1][0][1].tooltip).toBe('Reproducir');
  });

  it('no ejecuta llamadas Win32 en Linux o macOS', () => {
    const setThumbarButtons = vi.fn();
    const controller = createThumbarController({
      getWindow: () => ({ isDestroyed: () => false, setThumbarButtons }),
      sendCommand: vi.fn(),
      nativeImage: { createFromBitmap: vi.fn() },
      platform: 'linux',
    });
    expect(controller.update(true, true)).toBe(false);
    expect(setThumbarButtons).not.toHaveBeenCalled();
  });
});

describe('Next Track Palette Prefetch', () => {
  it('precalienta la paleta extrayendo el youtubeId cuando la pista viene con prefijo yt_', async () => {
    const spy = vi
      .spyOn(chameleonService, 'extractChameleonPalette')
      .mockResolvedValue(chameleonService.DEFAULT_PALETTE);

    const track: Track = {
      id: 'yt_dQw4w9WgXcQ',
      title: 'Test Track',
      artist: 'Test Artist',
      coverUrl: 'https://lh3.googleusercontent.com/sample',
      duration: 210,
      sourceType: 'youtube',
    };

    await prewarmTrackPalette(track);
    expect(spy).toHaveBeenCalledWith(
      'https://lh3.googleusercontent.com/sample',
      undefined,
      undefined,
      'dQw4w9WgXcQ'
    );
    spy.mockRestore();
  });
});
