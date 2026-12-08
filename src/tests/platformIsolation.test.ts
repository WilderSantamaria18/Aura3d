import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

const ytTrack = (id: string, title = `YT ${id}`): Track => ({
  id: `yt_${id}`,
  youtubeId: id,
  title,
  artist: 'YouTube Artist',
  duration: 210,
  sourceType: 'youtube',
  addedAt: 1,
});

const spTrack = (id: string, title = `SP ${id}`): Track => ({
  id: `spotify:track:${id}`,
  spotifyUri: `spotify:track:${id}`,
  title,
  artist: 'Spotify Artist',
  duration: 195,
  sourceType: 'spotify',
  addedAt: 2,
});

describe('Aislamiento estricto YouTube ↔ Spotify en playerStore', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      activeMusicPlatform: 'youtube',
      youtubeSession: { queue: [], queueIndex: 0, currentTrack: null },
      spotifySession: { queue: [], queueIndex: 0, currentTrack: null },
      queue: [],
      queueIndex: 0,
      currentTrack: null,
      isPlaying: false,
      isMicActive: false,
      isSpotifyConnected: true,
    });
  });

  it('mantiene colas completamente separadas al cambiar entre YouTube y Spotify', () => {
    const y1 = ytTrack('aaa11111111');
    const y2 = ytTrack('bbb22222222');
    const s1 = spTrack('sp1');
    const s2 = spTrack('sp2');

    usePlayerStore.getState().setQueue([y1, y2], 0);
    expect(usePlayerStore.getState().activeMusicPlatform).toBe('youtube');
    expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([y1.id, y2.id]);

    usePlayerStore.getState().switchMusicPlatform('spotify');
    expect(usePlayerStore.getState().activeMusicPlatform).toBe('spotify');
    expect(usePlayerStore.getState().queue).toEqual([]);
    expect(usePlayerStore.getState().currentTrack).toBeNull();
    expect(usePlayerStore.getState().youtubeSession.queue.map((t) => t.id)).toEqual([y1.id, y2.id]);

    usePlayerStore.getState().setQueue([s1, s2], 1);
    expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([s1.id, s2.id]);
    expect(usePlayerStore.getState().currentTrack?.id).toBe(s2.id);

    // Volver a YouTube restaura exactamente la cola de YouTube sin pistas de Spotify
    usePlayerStore.getState().switchMusicPlatform('youtube');
    const st = usePlayerStore.getState();
    expect(st.activeMusicPlatform).toBe('youtube');
    expect(st.queue.map((t) => t.id)).toEqual([y1.id, y2.id]);
    expect(st.currentTrack?.id).toBe(y1.id);
    expect(st.spotifySession.queue.map((t) => t.id)).toEqual([s1.id, s2.id]);
    expect(st.spotifySession.currentTrack?.id).toBe(s2.id);
  });

  it('addToQueue y playNext de otra plataforma jamás contaminan la cola activa', () => {
    const y1 = ytTrack('ccc33333333');
    const s1 = spTrack('sp_only');
    const s2 = spTrack('sp_next');

    usePlayerStore.getState().setQueue([y1], 0);
    usePlayerStore.getState().addToQueue(s1);
    usePlayerStore.getState().playNext(s2);

    const st = usePlayerStore.getState();
    expect(st.activeMusicPlatform).toBe('youtube');
    expect(st.queue.map((t) => t.id)).toEqual([y1.id]);
    expect(st.queue.some((t) => t.sourceType === 'spotify')).toBe(false);
    expect(st.spotifySession.queue.map((t) => t.id)).toEqual([s1.id, s2.id]);
  });

  it('setQueue filtra arreglos mixtos para impedir mezclar YouTube y Spotify', () => {
    const y1 = ytTrack('ddd44444444');
    const s1 = spTrack('mixed_sp');
    const y2 = ytTrack('eee55555555');

    usePlayerStore.getState().setQueue([y1, s1, y2], 0);
    const st = usePlayerStore.getState();
    expect(st.activeMusicPlatform).toBe('youtube');
    expect(st.queue.map((t) => t.id)).toEqual([y1.id, y2.id]);
  });

  it('cuando la plataforma activa es YouTube, updateFromSpotify nunca pisa YouTube incluso en pausa', () => {
    const y1 = ytTrack('fff66666666');
    usePlayerStore.getState().setQueue([y1], 0);
    usePlayerStore.setState({ isPlaying: false });

    usePlayerStore.getState().updateFromSpotify({
      title: 'Tema Spotify',
      artist: 'Spotify Artist',
      album: 'Album',
      duration: 200,
      coverUrl: '',
      spotifyUri: 'spotify:track:no_hijack',
      currentTime: 42,
      isPlaying: true,
    });

    const st = usePlayerStore.getState();
    expect(st.activeMusicPlatform).toBe('youtube');
    expect(st.currentTrack?.id).toBe(y1.id);
    expect(st.isPlaying).toBe(false);
    // Solo actualiza la sesión de Spotify en segundo plano
    expect(st.spotifySession.currentTrack?.spotifyUri).toBe('spotify:track:no_hijack');
  });

  it('setPlatformSessionQueue actualiza únicamente la sesión de su propia plataforma', () => {
    const y1 = ytTrack('ggg77777777');
    const s1 = spTrack('sp_sync_1');
    const s2 = spTrack('sp_sync_2');

    usePlayerStore.getState().setQueue([y1], 0);
    usePlayerStore.getState().setPlatformSessionQueue('spotify', [s1, s2], 1);

    const st = usePlayerStore.getState();
    expect(st.activeMusicPlatform).toBe('youtube');
    expect(st.queue.map((t) => t.id)).toEqual([y1.id]);
    expect(st.spotifySession.queue.map((t) => t.id)).toEqual([s1.id, s2.id]);
    expect(st.spotifySession.queueIndex).toBe(1);
  });
});
