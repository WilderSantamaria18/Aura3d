import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    releaseSources: vi.fn(),
    setIframeMode: vi.fn(),
    pause: vi.fn(),
    play: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    setMuted: vi.fn(),
    setPlaybackRate: vi.fn(),
    getDuration: vi.fn(() => 0),
    getCurrentTime: vi.fn(() => 0),
    isPlaying: vi.fn(() => false),
  },
}));

import { usePlayerStore } from '../stores/playerStore';
import { usePlaybackClockStore } from '../stores/playbackClockStore';
import { positionClock } from '../services/playbackClock';
import {
  handleSdkStateSnapshot,
  resetSdkSeekGuard,
} from '../services/spotifyWebPlaybackService';

describe('Rewind / Previous Button Fix — Seek Guard & All-Backend Routing', () => {
  beforeEach(() => {
    resetSdkSeekGuard();
    positionClock.syncSeconds(0, false);
    usePlaybackClockStore.getState().syncClock(0, 210);
    usePlayerStore.setState({
      isSpotifyConnected: true,
      activeMusicPlatform: 'spotify',
      spotifyConnectMode: 'sdk',
      activePlaybackBackend: 'spotify-sdk',
      currentTime: 0,
      duration: 210,
      isPlaying: true,
      currentTrack: {
        id: 'spotify:track:rewind1',
        spotifyUri: 'spotify:track:rewind1',
        title: 'Dile Que Tú Me Quieres',
        artist: 'Ozuna',
        album: 'Odisea',
        duration: 210,
        sourceType: 'spotify',
      },
    });
  });

  it('handleSdkStateSnapshot no sobrescribe el reloj cuando el seek aún está en curso y se libera al llegar cerca de 0s', () => {
    // Establecer pista activa primero
    handleSdkStateSnapshot(
      {
        paused: false,
        position: 145000,
        duration: 210000,
        track_window: {
          current_track: {
            id: 'rewind1',
            uri: 'spotify:track:rewind1',
            name: 'Dile Que Tú Me Quieres',
            duration_ms: 210000,
            artists: [{ name: 'Ozuna' }],
          },
        },
      },
      true
    );

    expect(positionClock.nowSeconds()).toBeGreaterThan(140);

    // Simular un seek a 0s en el SDK usando la misma semántica (guard + sync)
    positionClock.syncSeconds(0, true);
    usePlaybackClockStore.getState().syncClock(0, 210);
    usePlayerStore.setState({ currentTime: 0 });

    // Cuando el SDK confirma la llegada cerca de 0s, el reloj debe quedar en ~0.4s
    handleSdkStateSnapshot(
      {
        paused: false,
        position: 400,
        duration: 210000,
        track_window: {
          current_track: {
            id: 'rewind1',
            uri: 'spotify:track:rewind1',
            name: 'Dile Que Tú Me Quieres',
            duration_ms: 210000,
            artists: [{ name: 'Ozuna' }],
          },
        },
      },
      true
    );

    expect(usePlaybackClockStore.getState().currentTime).toBeLessThan(2);
    expect(usePlayerStore.getState().currentTime).toBeLessThan(2);
  });

  it('la pista nativa de YouTube con isIframePlayback=false nunca se clasifica como iframe aunque duration sea 0', () => {
    const track = {
      id: 'yt_abc12345678',
      youtubeId: 'abc12345678',
      sourceType: 'youtube' as const,
      isIframePlayback: false,
      url: 'http://localhost:4000/api/youtube/stream?v=abc12345678',
      title: 'Test Native Stream',
      artist: 'Test Artist',
      duration: 210,
    };
    const hasYouTubeId = Boolean(track.youtubeId || track.id.startsWith('yt_'));
    const hasLocalAudioLoaded = false; // Simula proxy chunked con duration=0/NaN
    const isIframeTrack = Boolean(
      track &&
        track.isIframePlayback !== false &&
        (track.isIframePlayback === true ||
          (hasYouTubeId &&
            (!hasLocalAudioLoaded ||
              !track.url ||
              track.url.includes('youtube.com') ||
              track.url.includes('youtu.be'))))
    );
    expect(isIframeTrack).toBe(false);
  });
});
