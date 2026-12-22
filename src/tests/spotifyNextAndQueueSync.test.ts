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
import { isSpotifyActiveSource } from '../utils/spotifyRouting';
import { usePlayerStore } from '../stores/playerStore';
import { positionClock } from '../services/playbackClock';

describe('Spotify Square-style Sync, Next/Previous Recovery & Context Routing', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    positionClock.syncSeconds(0, false);
    usePlayerStore.setState({
      isSpotifyConnected: true,
      activeMusicPlatform: 'spotify',
      spotifyConnectMode: 'remote',
      spotifyActiveDeviceId: 'dev_test_1',
      spotifyActiveDeviceName: 'Aura Studio',
      currentTrack: {
        id: 'spotify:track:aaa111',
        spotifyUri: 'spotify:track:aaa111',
        title: 'Track One',
        artist: 'Bad Bunny',
        album: 'Un Verano Sin Ti',
        duration: 210,
        sourceType: 'spotify',
        coverUrl: 'https://i.scdn.co/image/cover1',
      },
      isPlaying: true,
    });
  });

  it('enruta controles a Spotify cuando activeMusicPlatform es spotify incluso antes de cargar la primera pista', () => {
    expect(
      isSpotifyActiveSource({
        isSpotifyConnected: true,
        currentTrack: null,
        activeMusicPlatform: 'spotify',
      })
    ).toBe(true);
    expect(
      isSpotifyActiveSource({
        isSpotifyConnected: true,
        currentTrack: null,
        activeMusicPlatform: 'youtube',
      })
    ).toBe(false);
  });

  it('setSpotifyConnectStatus evita escrituras redundantes en Zustand cuando no hay cambios', () => {
    const spy = vi.fn();
    const unsub = usePlayerStore.subscribe(spy);
    usePlayerStore.getState().setSpotifyConnectStatus({
      mode: 'remote',
      deviceId: 'dev_test_1',
      deviceName: 'Aura Studio',
      fallbackReason: usePlayerStore.getState().spotifyFallbackReason,
    });
    unsub();
    expect(spy).not.toHaveBeenCalled();
  });

  it('setSpotifyConnectStatus notifica solo cuando cambia realmente el modo o dispositivo', () => {
    const spy = vi.fn();
    const unsub = usePlayerStore.subscribe(spy);
    usePlayerStore.getState().setSpotifyConnectStatus({
      mode: 'sdk',
      deviceId: 'dev_sdk_2',
    });
    unsub();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().spotifyConnectMode).toBe('sdk');
    expect(usePlayerStore.getState().spotifyActiveDeviceId).toBe('dev_sdk_2');
  });

  it('positionClock refleja correctamente el umbral de 3 s usado por previous() estilo Square', () => {
    positionClock.syncSeconds(1.5, false);
    expect(positionClock.nowSeconds() > 3).toBe(false);
    positionClock.syncSeconds(8.2, false);
    expect(positionClock.nowSeconds() > 3).toBe(true);
  });
});
