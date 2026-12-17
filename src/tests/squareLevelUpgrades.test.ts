import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
  if (typeof globalThis.document === 'undefined') {
    const attrs = new Map<string, string>();
    (globalThis as unknown as { document: unknown }).document = {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        removeAttribute: (k: string) => attrs.delete(k),
        style: { setProperty: () => {}, removeProperty: () => {} },
      },
    };
  }
});

import { notifyGlassMotionActivity } from '../services/glassAppearanceService';
import { resolveUpcomingTrack } from '../services/nextTrackPrefetchService';
import { lyricsOutputDelayService } from '../services/lyricsOutputDelayService';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

const makeTrack = (id: string, title: string): Track => ({
  id,
  title,
  artist: 'Artist',
  duration: 200,
  sourceType: 'youtube',
  youtubeId: id,
  addedAt: 1,
});

describe('Plano 1 — Mejoras inspiradas en Square (Glass Freeze, Prefetch 0ms, Cola y Delay)', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      queue: [],
      queueIndex: 0,
      currentTrack: null,
      shuffleMode: 'off',
      isShuffled: false,
      repeatMode: 'off',
    });
  });

  it('Glass Freeze: aplica y retira data-glass-moving durante el viaje de paneles', async () => {
    notifyGlassMotionActivity(25);
    expect(document.documentElement.getAttribute('data-glass-moving')).toBe('1');
    await new Promise((r) => setTimeout(r, 45));
    expect(document.documentElement.getAttribute('data-glass-moving')).toBeNull();
  });

  it('Prefetch 0ms: resuelve correctamente la siguiente pista según modo repeat', () => {
    const q = [makeTrack('t1', 'Uno'), makeTrack('t2', 'Dos'), makeTrack('t3', 'Tres')];
    expect(resolveUpcomingTrack(q, q[0], 'off')?.id).toBe('t2');
    expect(resolveUpcomingTrack(q, q[2], 'off')).toBeNull();
    expect(resolveUpcomingTrack(q, q[2], 'all')?.id).toBe('t1');
    expect(resolveUpcomingTrack(q, q[1], 'one')?.id).toBe('t2');
  });

  it('Cola determinista: Shuffle preserva la pista activa y restaura el orden original al desactivar', () => {
    const q = [
      makeTrack('a', 'A'),
      makeTrack('b', 'B'),
      makeTrack('c', 'C'),
      makeTrack('d', 'D'),
      makeTrack('e', 'E'),
    ];
    usePlayerStore.setState({ queue: q, queueIndex: 0, currentTrack: q[0], shuffleMode: 'off', isShuffled: false });

    usePlayerStore.getState().setShuffleMode('on');
    const shuffled = usePlayerStore.getState();
    expect(shuffled.isShuffled).toBe(true);
    expect(shuffled.queue[0].id).toBe('a');
    expect(shuffled.queue).toHaveLength(5);

    usePlayerStore.getState().setShuffleMode('off');
    const restored = usePlayerStore.getState();
    expect(restored.isShuffled).toBe(false);
    expect(restored.queue.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(restored.queueIndex).toBe(0);
  });

  it('Delay de letras por dispositivo: guarda offsets independientes para Bluetooth y altavoces', () => {
    lyricsOutputDelayService.saveOffsetForDevice(0.25, 'bluetooth_earbuds');
    lyricsOutputDelayService.saveOffsetForDevice(0, 'pc_speakers');
    expect(lyricsOutputDelayService.getOffsetForDevice('bluetooth_earbuds')).toBe(0.25);
    expect(lyricsOutputDelayService.getOffsetForDevice('pc_speakers')).toBe(0);
  });

  it('Plano 2 — LyricsPlus (KPoe): convierte filas word-synced y line-synced a Enhanced LRC', async () => {
    const { convertLyricsPlusToLrc } = await import('../../server/routes/lyricsRoutes.js');
    const lrc = convertLyricsPlusToLrc({
      type: 'Word',
      lyrics: [
        {
          time: 12500,
          text: 'Hello world',
          syllabus: [
            { time: 12500, text: 'Hello' },
            { time: 13100, text: 'world' },
          ],
        },
        {
          time: 15000,
          text: 'Plain synced line',
        },
      ],
    });
    expect(lrc).toBe('[00:12.50] <00:12.50>Hello <00:13.10>world\n[00:15.00] Plain synced line');
    expect(convertLyricsPlusToLrc({ lyrics: [] })).toBeNull();
  });
});
