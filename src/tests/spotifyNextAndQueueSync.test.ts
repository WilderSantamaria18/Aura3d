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
import {
  handleSdkStateSnapshot,
  spotifyWebPlaybackService,
} from '../services/spotifyWebPlaybackService';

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

  it('handleSdkStateSnapshot sincroniza track_window.next_tracks con portadas', () => {
    usePlayerStore.setState({ activeMusicPlatform: 'spotify' });
    try {
      handleSdkStateSnapshot(
        {
          paused: false,
          position: 1200,
          duration: 180000,
          track_window: {
            current_track: {
              id: 'trackA',
              uri: 'spotify:track:trackA',
              name: 'Canción A',
              duration_ms: 180000,
              artists: [{ name: 'Artista A' }],
              album: { name: 'Álbum A', images: [{ url: 'https://i.scdn.co/image/coverA' }] },
            },
            next_tracks: [
              {
                id: 'trackB',
                uri: 'spotify:track:trackB',
                name: 'Canción B',
                duration_ms: 210000,
                artists: [{ name: 'Artista B' }],
                album: { name: 'Álbum B', images: [{ url: 'https://i.scdn.co/image/coverB' }] },
              },
            ],
          },
        },
        true
      );

      const sdkQueue = spotifyWebPlaybackService.getSdkQueueTracks();
      expect(sdkQueue.length).toBe(2);
      expect(sdkQueue[0].coverUrl).toBe('https://i.scdn.co/image/coverA');
      expect(sdkQueue[1].coverUrl).toBe('https://i.scdn.co/image/coverB');
    } finally {
      spotifyWebPlaybackService.disconnect();
    }
  });

  it('resetSdkSession limpia fallos previos para permitir reactivar Aura Studio sin reiniciar', () => {
    spotifyWebPlaybackService.resetSdkSession();
    expect(spotifyWebPlaybackService.getFailureReason()).toBeNull();
  });
});
