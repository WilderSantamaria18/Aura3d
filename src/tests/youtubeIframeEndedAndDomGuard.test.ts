import { describe, expect, it, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
    getCurrentTime: () => 0,
    getDuration: () => 0,
    setIframeMode: vi.fn(),
    releaseSources: vi.fn(),
    loadTrack: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    seek: vi.fn(),
    onError: () => () => {},
    onCaptureEnd: () => () => {},
    onTimeUpdate: () => () => {},
    onEnded: () => () => {},
    onStateChange: () => () => {},
    onClockResync: () => () => {},
    isSystemCaptureActive: () => false,
    setVolume: vi.fn(),
  },
}));

import {
  canInvokeYouTubePlayerApi,
  shouldAllowIdleReset,
  shouldHandleYouTubeEnded,
  resetYouTubeEndedGuard,
} from '../components/Player/GlobalYouTubePlayer';
import { usePlayerStore } from '../stores/playerStore';

const globalYtSource = readFileSync(
  resolve(process.cwd(), 'src/components/Player/GlobalYouTubePlayer.tsx'),
  'utf-8'
);

const useAudioPlayerSource = readFileSync(
  resolve(process.cwd(), 'src/hooks/useAudioPlayer.ts'),
  'utf-8'
);

describe('YouTube IFrame ENDED auto-advance & DOM attachment guards', () => {
  beforeEach(() => {
    resetYouTubeEndedGuard();
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      repeatMode: 'off',
      isShuffled: false,
      isPlaying: true,
      queue: [],
      queueIndex: 0,
      currentTrack: null,
    });
  });

  it('canInvokeYouTubePlayerApi bloquea llamadas si no está listo o el iframe no está conectado al DOM', () => {
    const connectedPlayer = { getIframe: () => ({ isConnected: true }) };
    const detachedPlayer = { getIframe: () => ({ isConnected: false }) };
    const nullIframePlayer = { getIframe: () => null };
    const throwingPlayer = {
      getIframe: () => {
        throw new Error('detached');
      },
    };

    expect(canInvokeYouTubePlayerApi(null, true)).toBe(false);
    expect(canInvokeYouTubePlayerApi(connectedPlayer, false)).toBe(false);
    expect(canInvokeYouTubePlayerApi(detachedPlayer, true)).toBe(false);
    expect(canInvokeYouTubePlayerApi(nullIframePlayer, true)).toBe(false);
    expect(canInvokeYouTubePlayerApi(throwingPlayer, true)).toBe(false);
    expect(canInvokeYouTubePlayerApi(connectedPlayer, true)).toBe(true);
  });

  it('shouldAllowIdleReset nunca libera el iframe mientras fallback IFrame o carga/reproducción estén activos', () => {
    expect(
      shouldAllowIdleReset({
        latestVideoId: 'abc12345678',
        isIframePlayback: false,
        isPlaying: false,
      })
    ).toBe(false);

    expect(
      shouldAllowIdleReset({
        latestVideoId: undefined,
        isIframePlayback: true,
        isPlaying: false,
      })
    ).toBe(false);

    expect(
      shouldAllowIdleReset({
        latestVideoId: undefined,
        isIframePlayback: false,
        isPlaying: true,
        sourceType: 'youtube',
      })
    ).toBe(false);

    expect(
      shouldAllowIdleReset({
        latestVideoId: undefined,
        isIframePlayback: false,
        isPlaying: false,
        playbackStatus: 'loading',
      })
    ).toBe(false);

    expect(
      shouldAllowIdleReset({
        latestVideoId: undefined,
        isIframePlayback: false,
        isPlaying: false,
        playbackStatus: 'idle',
        sourceType: 'local',
      })
    ).toBe(true);
  });

  it('shouldHandleYouTubeEnded deduplica eventos ENDED del mismo videoId dentro de 1.5s', () => {
    expect(shouldHandleYouTubeEnded('vidAAA11111', 1000)).toBe(true);
    expect(shouldHandleYouTubeEnded('vidAAA11111', 1800)).toBe(false);
    expect(shouldHandleYouTubeEnded('vidAAA11111', 2600)).toBe(true);
    expect(shouldHandleYouTubeEnded('vidBBB22222', 2700)).toBe(true);
  });

  it('YT.PlayerState.ENDED avanza en la cola respetando repeatMode one y all', () => {
    const t1 = {
      id: 'yt_vid1',
      youtubeId: 'vid1',
      title: 'Track 1',
      artist: 'Artist 1',
      duration: 180,
      sourceType: 'youtube' as const,
      isIframePlayback: true,
    };
    const t2 = {
      id: 'yt_vid2',
      youtubeId: 'vid2',
      title: 'Track 2',
      artist: 'Artist 2',
      duration: 200,
      sourceType: 'youtube' as const,
      isIframePlayback: true,
    };

    // repeatMode: 'off' avanza de t1 -> t2
    usePlayerStore.setState({ queue: [t1, t2], queueIndex: 0, currentTrack: t1, repeatMode: 'off' });
    const nextFrom1 = usePlayerStore.getState().nextTrack();
    expect(nextFrom1?.id).toBe('yt_vid2');
    expect(usePlayerStore.getState().queueIndex).toBe(1);

    // repeatMode: 'one' mantiene la pista actual
    usePlayerStore.setState({ repeatMode: 'one', queueIndex: 1, currentTrack: t2 });
    const repeatOne = usePlayerStore.getState().nextTrack();
    expect(repeatOne?.id).toBe('yt_vid2');

    // repeatMode: 'all' vuelve al inicio de la cola (espera >250ms de dedupe en store)
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    usePlayerStore.setState({ repeatMode: 'all', queueIndex: 1, currentTrack: t2 });
    const wrapped = usePlayerStore.getState().nextTrack();
    expect(wrapped?.id).toBe('yt_vid1');
    expect(usePlayerStore.getState().queueIndex).toBe(0);
    nowSpy.mockRestore();
  });

  it('GlobalYouTubePlayer incluye origin seguro en playerVars y useAudioPlayer ignora errores tardíos en modo IFrame', () => {
    expect(globalYtSource).toContain('origin: safeOrigin');
    expect(globalYtSource).toContain('shouldAllowIdleReset({');
    expect(globalYtSource).toContain('shouldHandleYouTubeEnded(');
    expect(useAudioPlayerSource).toContain('cur.isIframePlayback === true');
    expect(useAudioPlayerSource).toContain('startStream(streamUrl, true)');
  });
});
