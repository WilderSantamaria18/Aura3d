import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import {
  PositionClock,
  MAX_EXTRAPOLATION_MS,
  SPOTIFY_CONNECT_EXTRAPOLATION_MS,
} from '../services/playbackClock';
import {
  YouTubeSeekGuard,
  YOUTUBE_SEEK_TRUST_WINDOW_MS,
  YOUTUBE_SEEK_ARRIVAL_TOLERANCE_S,
  setPendingYouTubeStartSeek,
  consumePendingYouTubeStartSeek,
} from '../services/playback/youtubeSeekGuard';
import { resetLyricsForTrack, subscribeLyricsReset, getActiveLyricsTrackId } from '../services/lyrics/lyricsSyncBus';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

const makeTrack = (id: string, title: string): Track => ({
  id,
  title,
  artist: 'Test Artist',
  duration: 200,
  sourceType: 'youtube',
  youtubeId: id.replace(/^yt_/, ''),
});

describe('PositionClock (extrapolación acotada a 350 ms)', () => {
  it('extrapola durante reproducción con tope estricto de 350 ms', () => {
    const clock = new PositionClock();
    expect(MAX_EXTRAPOLATION_MS).toBe(350);

    clock.sync(10_000, true, 1, 1000);
    expect(clock.now(1120)).toBe(10_120);
    expect(clock.now(1350)).toBe(10_350);
    // Aunque pasen 2 segundos sin re-anclaje (p. ej. buffering), jamás excede +350 ms
    expect(clock.now(3000)).toBe(10_350);
  });

  it('no extrapola cuando está en pausa y resetea al instante al cambiar de pista', () => {
    const clock = new PositionClock();
    clock.sync(45_000, false, 1, 1000);
    expect(clock.now(5000)).toBe(45_000);

    clock.reset(0, false, 5000);
    expect(clock.now(6000)).toBe(0);
    expect(clock.nowSeconds(6000)).toBe(0);
  });

  it('extrapola suavemente en Spotify Connect (hasta 1800ms) y filtra jitter sin retroceder palabras', () => {
    const clock = new PositionClock();
    clock.sync(10_000, true, 1, 1000, SPOTIFY_CONNECT_EXTRAPOLATION_MS);
    // A los 950 ms entre sondeos HTTP de Spotify, sigue avanzando sin congelarse en +350 ms
    expect(clock.now(1950)).toBe(10_950);

    // Un sondeo con -80 ms de jitter de red NO hace retroceder el reloj hacia atrás
    clock.syncSmooth(10_870, true, { nowMs: 1950, maxExtrapolationMs: SPOTIFY_CONNECT_EXTRAPOLATION_MS });
    expect(clock.now(1950)).toBe(10_950);

    // Un seek real (+5 segundos) ancla inmediatamente al nuevo punto
    clock.syncSmooth(16_000, true, { nowMs: 2000, maxExtrapolationMs: SPOTIFY_CONNECT_EXTRAPOLATION_MS });
    expect(clock.now(2000)).toBe(16_000);
  });
});

describe('YouTubeSeekGuard (ventana optimista de 2000 ms + pendingSeek)', () => {
  it('ignora lecturas viejas durante la ventana de confianza y limpia al llegar o expirar', () => {
    const guard = new YouTubeSeekGuard();
    expect(YOUTUBE_SEEK_TRUST_WINDOW_MS).toBe(2000);
    expect(YOUTUBE_SEEK_ARRIVAL_TOLERANCE_S).toBe(1.5);

    const req = guard.requestSeek(90, true, 1000);
    expect(req.shouldExecuteNow).toBe(true);

    // Lectura vieja (12s) dentro de los 2000ms -> ignorada
    expect(guard.shouldAcceptTick(12, 1400)).toBe(false);
    // Lectura a 1.6s del objetivo (>= 1.5s) -> aún ignorada
    expect(guard.shouldAcceptTick(88.4, 1800)).toBe(false);
    // Lectura dentro de < 1.5s del objetivo -> aceptada y limpia ventana
    expect(guard.shouldAcceptTick(89.1, 1900)).toBe(true);
    expect(guard.getState().seekTarget).toBeNull();

    // Si vence el deadline de 2000ms, acepta y limpia
    guard.requestSeek(120, true, 2000);
    expect(guard.shouldAcceptTick(40, 3999)).toBe(false);
    expect(guard.shouldAcceptTick(40, 4000)).toBe(true);
    expect(guard.getState().seekTarget).toBeNull();
  });

  it('guarda pendingSeek cuando el player aún no está ready y lo consume en onReady()', () => {
    const guard = new YouTubeSeekGuard();
    const res = guard.requestSeek(64.5, false, 500);
    expect(res.shouldExecuteNow).toBe(false);
    expect(guard.getState().pendingSeek).toBe(64.5);

    const onReadySec = guard.consumePendingOnReady(900);
    expect(onReadySec).toBe(64.5);
    expect(guard.getState().pendingSeek).toBeNull();
    expect(guard.getState().seekTarget).toBe(64.5);
    expect(guard.consumePendingOnReady(950)).toBeNull();

    setPendingYouTubeStartSeek('abc12345678', 33);
    expect(consumePendingYouTubeStartSeek('otro')).toBeNull();
    expect(consumePendingYouTubeStartSeek('abc12345678')).toBe(33);
    expect(consumePendingYouTubeStartSeek('abc12345678')).toBeNull();
  });
});

describe('Lyrics reset bus y estabilidad de cola al editar/shuffle/repeat', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      queue: [makeTrack('yt_1', 'One'), makeTrack('yt_2', 'Two'), makeTrack('yt_3', 'Three')],
      queueIndex: 0,
      currentTrack: makeTrack('yt_1', 'One'),
      currentTime: 57.5,
      isPlaying: true,
      repeatMode: 'off',
      shuffleMode: 'off',
      isShuffled: false,
    });
  });

  it('notifica el reseteo inmediato de letras al cambiar de trackId', () => {
    const spy = vi.fn();
    const unsub = subscribeLyricsReset(spy);
    resetLyricsForTrack('spotify:track:next123');
    expect(spy).toHaveBeenCalledWith('spotify:track:next123');
    expect(getActiveLyricsTrackId()).toBe('spotify:track:next123');
    unsub();
  });

  it('editar la cola, activar shuffle o cambiar repeat jamás reinicia la pista en curso', () => {
    const store = usePlayerStore.getState();
    store.toggleShuffle();
    store.setRepeatMode('all');
    store.reorderQueue(2, 1);
    store.removeFromQueue(2);

    const after = usePlayerStore.getState();
    expect(after.currentTrack?.id).toBe('yt_1');
    expect(after.currentTime).toBe(57.5);
    expect(after.isPlaying).toBe(true);
    expect(after.repeatMode).toBe('all');
    expect(after.isShuffled).toBe(true);
  });
});
