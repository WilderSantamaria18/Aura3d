import { describe, expect, it, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  buildRefreshStreamUrl: (url: string) => `${url}${url.includes('?') ? '&' : '?'}refresh=1`,
  isYouTubeProxyStreamUrl: (url: string) => /\/(?:api\/)?youtube\/(?:stream|video-stream)\b/i.test(url),
  audioEngine: {
    init: vi.fn().mockResolvedValue(undefined),
    loadTrack: vi.fn().mockResolvedValue(undefined),
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    seek: vi.fn(),
    releaseSources: vi.fn(),
    setIframeMode: vi.fn(),
    getDuration: vi.fn(() => 204),
    getCurrentTime: vi.fn(() => 0),
    getDirectMediaTime: vi.fn(() => ({ active: false, playing: false, time: 0 })),
    onError: () => () => {},
    onCaptureEnd: () => () => {},
    onTimeUpdate: () => () => {},
    onEnded: () => () => {},
    onStateChange: () => () => {},
    onClockResync: () => () => {},
    isSystemCaptureActive: () => false,
    setVolume: vi.fn(),
  },
  AudioEngine: {
    getInstance: () => ({
      getCurrentTime: () => 0,
    }),
  },
}));

import {
  clearSpotifyYtBridgeCache,
  playSpotifyTrackViaYtBridge,
  resolveSpotifyTrackToYouTubeId,
} from '../services/spotifyYtBridge';
import { canBrowserPlayH264 } from '../components/Player/NativeYouTubeVideo';
import {
  selectPreferredAudioFormat,
  selectPreferredVideoFormat,
} from '../../server/routes/youtubeStreamProxy.js';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

const sampleSpotifyTrack: Track = {
  id: 'spotify:track:extasy123',
  spotifyUri: 'spotify:track:extasy123',
  title: 'Extasy',
  artist: 'Artista Demo',
  album: 'Album Demo',
  duration: 204,
  coverUrl: 'https://i.scdn.co/image/hd-cover',
  sourceType: 'spotify',
  addedAt: 1,
};

describe('Selección prioritaria WebM VP9/Opus para Windows/Linux', () => {
  it('prefiere WebM/Opus en audio y WebM/VP9 en video cuando el cliente no fuerza mp4', () => {
    const audio = selectPreferredAudioFormat([
      { url: 'https://cdn/audio.mp4', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 256000 },
      { url: 'https://cdn/audio.webm', mimeType: 'audio/webm; codecs="opus"', bitrate: 160000 },
    ]);
    expect(audio?.url).toBe('https://cdn/audio.webm');

    const video = selectPreferredVideoFormat(
      [
        { url: 'https://cdn/v.mp4', mimeType: 'video/mp4', height: 1080, bitrate: 4000000, codecScore: 3 },
        { url: 'https://cdn/v.webm', mimeType: 'video/webm', height: 720, bitrate: 1800000, codecScore: 4 },
      ],
      null,
      'high',
      'webm'
    );
    expect(video?.url).toBe('https://cdn/v.webm');
  });

  it('canBrowserPlayH264() devuelve false de forma segura sin DOM y NativeYouTubeVideo usa codec=webm', () => {
    expect(canBrowserPlayH264()).toBe(false);
    const nativeSrc = readFileSync(
      resolve(process.cwd(), 'src/components/Player/NativeYouTubeVideo.tsx'),
      'utf8'
    );
    expect(nativeSrc).toContain('&codec=webm');
    expect(nativeSrc).toContain('canBrowserPlayH264');
  });

  it('electron/main.cjs usa http://127.0.0.1 en producción y espera /api/health', () => {
    const mainSrc = readFileSync(resolve(process.cwd(), 'electron/main.cjs'), 'utf8');
    expect(mainSrc).toContain('http://127.0.0.1:${backendPort}');
    expect(mainSrc).toContain('waitForBackendReady(backendPort, 15000)');
  });
});

describe('Puente automático Spotify → YT Music (sin bloqueo Connect)', () => {
  beforeEach(() => {
    clearSpotifyYtBridgeCache();
    usePlayerStore.setState({
      activeMusicPlatform: 'spotify',
      activeSource: 'spotify',
      currentTrack: null,
      queue: [],
      queueIndex: 0,
      isPlaying: false,
      audioError: 'No hay ningún dispositivo Spotify Connect activo',
      isSpotifyYouTubeFallback: false,
      spotifyConnectMode: 'idle',
      spotifyActiveDeviceId: null,
      spotifyActiveDeviceName: null,
      spotifyFallbackReason: null,
    });
  });

  it('resolveSpotifyTrackToYouTubeId envía título, artista y duración y cachea el resultado', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ youtubeId: 'abcDEF12345' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const first = await resolveSpotifyTrackToYouTubeId(sampleSpotifyTrack, { fetchImpl: fetchMock });
    const second = await resolveSpotifyTrackToYouTubeId(sampleSpotifyTrack, { fetchImpl: fetchMock });

    expect(first).toBe('abcDEF12345');
    expect(second).toBe('abcDEF12345');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String((fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] || '');
    expect(calledUrl).toContain('artist=Artista+Demo');
    expect(calledUrl).toContain('title=Extasy');
    expect(calledUrl).toContain('duration=204');
  });

  it('playSpotifyTrackViaYtBridge preserva metadata/portada/cola de Spotify y limpia audioError', async () => {
    const secondTrack: Track = {
      ...sampleSpotifyTrack,
      id: 'spotify:track:second999',
      spotifyUri: 'spotify:track:second999',
      title: 'Segunda Pista',
    };
    const startStreamFn = vi.fn().mockResolvedValue(undefined);

    const res = await playSpotifyTrackViaYtBridge(sampleSpotifyTrack, {
      reason: 'Sin dispositivo Spotify Connect activo',
      queueTracks: [sampleSpotifyTrack, secondTrack],
      resolveVideoId: async () => 'vidXYZ98765',
      startStreamFn,
      baseUrl: 'http://127.0.0.1:4000',
    });

    expect(res).toEqual({ ok: true, videoId: 'vidXYZ98765', mode: 'native' });
    expect(startStreamFn).toHaveBeenCalledWith(
      'http://127.0.0.1:4000/api/youtube/stream?v=vidXYZ98765'
    );

    const st = usePlayerStore.getState();
    expect(st.audioError).toBeNull();
    expect(st.isPlaying).toBe(true);
    expect(st.isSpotifyYouTubeFallback).toBe(true);
    expect(st.spotifyConnectMode).toBe('youtube-fallback');
    expect(st.spotifyActiveDeviceName).toBe('YT Music Bridge');
    expect(st.currentTrack?.sourceType).toBe('spotify');
    expect(st.currentTrack?.coverUrl).toBe('https://i.scdn.co/image/hd-cover');
    expect(st.currentTrack?.youtubeId).toBe('vidXYZ98765');
    expect(st.queue.map((t) => t.id)).toEqual([sampleSpotifyTrack.id, secondTrack.id]);
  });

  it('reintenta 1 vez con ?refresh=1 y si vuelve a fallar cae a IFrame manteniendo sourceType=spotify', async () => {
    const calls: string[] = [];
    const startStreamFn = vi.fn(async (url: string) => {
      calls.push(url);
      throw new Error('503 Service Unavailable');
    });

    const res = await playSpotifyTrackViaYtBridge(sampleSpotifyTrack, {
      resolveVideoId: async () => 'vidFALLBACK1',
      startStreamFn,
      baseUrl: 'http://127.0.0.1:4000',
    });

    expect(calls).toEqual([
      'http://127.0.0.1:4000/api/youtube/stream?v=vidFALLBACK1',
      'http://127.0.0.1:4000/api/youtube/stream?v=vidFALLBACK1&refresh=1',
    ]);
    expect(res).toEqual({ ok: true, videoId: 'vidFALLBACK1', mode: 'iframe' });
    const st = usePlayerStore.getState();
    expect(st.audioError).toBeNull();
    expect(st.currentTrack?.isIframePlayback).toBe(true);
    expect(st.currentTrack?.sourceType).toBe('spotify');
    expect(st.isSpotifyYouTubeFallback).toBe(true);
  });
});
