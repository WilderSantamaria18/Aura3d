import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import { usePlayerStore } from '../stores/playerStore';
import { infiniteRadioService } from '../services/infiniteRadioService';
import type { Track } from '../types/audio';

const makeTrack = (id: string, title: string): Track => ({
  id: `yt_${id}`,
  youtubeId: id,
  title,
  artist: 'Test Artist',
  duration: 200,
  sourceType: 'youtube',
  addedAt: Date.now(),
});

describe('Radio Mix → orden exacto de Siguiente canción', () => {
  beforeAll(() => {
    vi.useFakeTimers();
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.advanceTimersByTime(1000);
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      currentTrack: null,
      queue: [],
      queueIndex: 0,
      isShuffled: true,
      shuffleMode: 'standard',
      shuffleHistory: [0, 2],
      repeatMode: 'off',
      isInfiniteRadioActive: false,
    });
  });

  it('al iniciar un Mix desactiva Aleatorio y nextTrack reproduce exactamente queue[1] y luego queue[2]', async () => {
    const seed = makeTrack('seed01', 'Seed Song');
    const mix1 = makeTrack('mix01', 'Mix First');
    const mix2 = makeTrack('mix02', 'Mix Second');
    const mix3 = makeTrack('mix03', 'Mix Third');

    vi.spyOn(infiniteRadioService, 'fetchNextTracks').mockResolvedValueOnce([mix1, mix2, mix3]);

    const res = await infiniteRadioService.startRadioFromTrack(seed);
    expect(res.count).toBe(3);

    const afterStart = usePlayerStore.getState();
    expect(afterStart.isShuffled).toBe(false);
    expect(afterStart.queueIndex).toBe(0);
    expect(afterStart.queue.map((t) => t.id)).toEqual(['yt_seed01', 'yt_mix01', 'yt_mix02', 'yt_mix03']);

    // Simular clic en Siguiente
    vi.advanceTimersByTime(400);
    const firstNext = usePlayerStore.getState().nextTrack();
    expect(firstNext?.id).toBe('yt_mix01');
    expect(usePlayerStore.getState().queueIndex).toBe(1);
    expect(usePlayerStore.getState().youtubeSession.queueIndex).toBe(1);

    // Aunque se añadan más pistas en segundo plano sin pasar queueIndex, no se resetea el índice
    const mix4 = makeTrack('mix04', 'Mix Fourth');
    usePlayerStore.getState().setPlatformSessionQueue('youtube', [...usePlayerStore.getState().queue, mix4]);
    expect(usePlayerStore.getState().queueIndex).toBe(1);

    // Segundo clic en Siguiente → debe ser mix2 (índice 2)
    vi.advanceTimersByTime(400);
    const secondNext = usePlayerStore.getState().nextTrack();
    expect(secondNext?.id).toBe('yt_mix02');
    expect(usePlayerStore.getState().queueIndex).toBe(2);
  });

  it('nextTrack sincroniza el índice real si queueIndex quedó desfasado respecto a currentTrack', () => {
    const t0 = makeTrack('a0', 'Track 0');
    const t1 = makeTrack('a1', 'Track 1');
    const t2 = makeTrack('a2', 'Track 2');

    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      queue: [t0, t1, t2],
      queueIndex: 0, // desfasado intencionalmente
      currentTrack: t1, // pista realmente sonando es índice 1
      isShuffled: false,
      repeatMode: 'off',
    });

    vi.advanceTimersByTime(400);
    const next = usePlayerStore.getState().nextTrack();
    expect(next?.id).toBe('yt_a2');
    expect(usePlayerStore.getState().queueIndex).toBe(2);
  });
});
