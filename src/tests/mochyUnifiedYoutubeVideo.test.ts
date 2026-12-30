import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.localStorage === 'undefined') {
    const store = new Map<string, string>();
    g.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    };
  }
  if (typeof g.Audio === 'undefined') {
    g.Audio = class MockAudio {
      src = '';
      currentTime = 0;
      duration = 0;
      paused = true;
      volume = 1;
      muted = false;
      playbackRate = 1;
      crossOrigin = '';
      preload = 'none';
      load() {}
      pause() {
        this.paused = true;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
      addEventListener() {}
      removeEventListener() {}
      removeAttribute() {}
    };
  }
});

import {
  hasExhaustedIframeFallback,
  promoteCurrentTrackToYouTubeIframeFallback,
  resetIframeFallbackAttempts,
} from '../components/Player/GlobalYouTubePlayer';
import { usePlayerStore } from '../stores/playerStore';
import { audioEngine } from '../services/audioEngine';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Unificación de YouTube Video en Mochy (cero doble audio y sin iframe duplicado)', () => {
  beforeEach(() => {
    resetIframeFallbackAttempts();
  });

  it('promoteCurrentTrackToYouTubeIframeFallback libera AudioEngine, activa IFrame y evita bucles', () => {
    const releaseSpy = vi.spyOn(audioEngine, 'releaseSources').mockImplementation(() => {});
    const iframeSpy = vi.spyOn(audioEngine, 'setIframeMode').mockImplementation(() => {});

    const track = {
      id: 'yt_abc123',
      youtubeId: 'abc123',
      title: 'Test Song',
      artist: 'Artist',
      duration: 210,
      sourceType: 'youtube' as const,
      isIframePlayback: false,
      url: 'http://127.0.0.1:4000/api/youtube/stream?v=abc123',
      addedAt: Date.now(),
    };
    usePlayerStore.setState({
      currentTrack: track,
      queue: [track],
      queueIndex: 0,
      isPlaying: true,
      isSpotifyYouTubeFallback: false,
    });

    const first = promoteCurrentTrackToYouTubeIframeFallback('abc123');
    expect(first).toBe(true);
    expect(releaseSpy).toHaveBeenCalledTimes(1);
    expect(iframeSpy).toHaveBeenCalledWith(true);
    expect(hasExhaustedIframeFallback('abc123')).toBe(true);

    const updated = usePlayerStore.getState();
    expect(updated.currentTrack?.isIframePlayback).toBe(true);
    expect(updated.currentTrack?.url).toBeUndefined();
    expect(updated.activePlaybackBackend).toBe('youtube-iframe');
    expect(updated.queue[0]?.isIframePlayback).toBe(true);

    // Simular rescate de vuelta a audio nativo: no debe entrar en bucle de promoción infinita
    usePlayerStore.setState({
      currentTrack: { ...track, isIframePlayback: false },
    });
    const second = promoteCurrentTrackToYouTubeIframeFallback('abc123');
    expect(second).toBe(false);

    releaseSpy.mockRestore();
    iframeSpy.mockRestore();
  });

  it('NativeYouTubeVideo hace máximo 1 reintento ?refresh=1 y delega al motor unificado sin iframe propio', () => {
    const src = readRepoFile('src/components/Player/NativeYouTubeVideo.tsx');
    expect(src).toContain('promoteCurrentTrackToYouTubeIframeFallback');
    expect(src).toContain('hasExhaustedIframeFallback');
    expect(src).toContain('const [retryCount, setRetryCount] = useState<0 | 1>(0);');
    expect(src).toContain('controls={false}');
    expect(src).toContain('pointer-events-none');
    expect(src).not.toContain('<iframe');
  });

  it('GlobalYouTubePlayer aplica pointer-events none en modo no interactivo y soporta máscara bloom Edge', () => {
    const src = readRepoFile('src/components/Player/GlobalYouTubePlayer.tsx');
    expect(src).toContain('#${PORTAL_ID}[data-interactive="false"] iframe');
    expect(src).toContain('pointer-events: none !important;');
    expect(src).toContain('portal.dataset.interactive = interactive ? "true" : "false";');
    expect(src).toContain('maskImage?: string;');
    expect(src).toContain('maskComposite?: string;');
    expect(src).toContain('controls: 0');
    expect(src).toContain('disablekb: 1');
    expect(src).toContain('fs: 0');
    expect(src).toContain('iv_load_policy: 3');
    expect(src).toContain('rel: 0');
  });

  it('Liner y Mochy comparten SharedInlineYouTubeVideo con zIndex >= 82 en Mochy y máscara bloom Edge', () => {
    const shared = readRepoFile('src/components/Player/SharedInlineYouTubeVideo.tsx');
    const liner = readRepoFile('src/components/Liner/LinerStageView.tsx');
    const mochy = readRepoFile('src/components/Mochy/MochyFullPlayer.tsx');
    const hook = readRepoFile('src/hooks/useAudioPlayer.ts');
    expect(shared).toContain('liner-video-enter');
    expect(shared).toContain('interactive={false}');
    expect(shared).toContain('showFullscreenButton={false}');
    expect(shared).toContain('aura:sync-yt-slot');
    expect(liner).toContain('<SharedInlineYouTubeVideo');
    expect(mochy).toContain('<SharedInlineYouTubeVideo');
    expect(mochy).toContain('zIndex={82}');
    expect(mochy).toContain('MOCHY_EDGE_VIDEO_MASK');
    expect(mochy).toContain('maskImage={MOCHY_EDGE_VIDEO_MASK}');
    expect(mochy).toContain('maskComposite="intersect"');
    expect(mochy).toContain('currentTrack?.isIframePlayback');
    expect(hook).toContain('promoteCurrentTrackToYouTubeIframeFallback(ytId)');
  });
});
