import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import {
  cacheSpotifyCover,
  dedupeSpotifyTracks,
  isSpotifyQueueDetached,
  resetSpotifyQueueDetachment,
  resolveSpotifyCover,
} from '../hooks/useSpotifyPlayer';
import {
  clearUnplayableYouTubeVideos,
  isSameTrackCandidate,
  rankYouTubeCandidates,
} from '../utils/savedTrackPlayback';
import type { Track } from '../types/audio';

const sp = (id: string, title: string, coverUrl = ''): Track => ({
  id: `spotify:track:${id}`,
  spotifyUri: `spotify:track:${id}`,
  title,
  artist: 'Artist',
  duration: 200,
  coverUrl,
  sourceType: 'spotify',
  addedAt: 1,
});

describe('Estabilización: Spotify (deduplicación, portadas y desacoplo) + YouTube (coincidencia estricta)', () => {
  beforeEach(() => {
    resetSpotifyQueueDetachment();
    clearUnplayableYouTubeVideos();
  });

  it('dedupeSpotifyTracks elimina duplicados, pistas no-Spotify y conserva/resuelve portadas cacheadas', () => {
    const t1 = sp('aaa', 'Song A', 'https://i.scdn.co/image/coverA');
    const t1DupNoCover = sp('aaa', 'Song A', '');
    const t2Cached = sp('bbb', 'Song B', '');
    cacheSpotifyCover(sp('bbb', 'Song B', 'https://i.scdn.co/image/coverB'));
    const foreignYt: Track = {
      id: 'yt_12345678901',
      youtubeId: '12345678901',
      title: 'Foreign YT',
      artist: 'YT',
      duration: 180,
      sourceType: 'youtube',
      addedAt: 1,
    };

    const clean = dedupeSpotifyTracks([t1, t1DupNoCover, foreignYt, t2Cached]);
    expect(clean.map((t) => t.spotifyUri)).toEqual(['spotify:track:aaa', 'spotify:track:bbb']);
    expect(clean[0].coverUrl).toBe('https://i.scdn.co/image/coverA');
    expect(clean[1].coverUrl).toBe('https://i.scdn.co/image/coverB');
    expect(resolveSpotifyCover(sp('aaa', 'Song A', ''))).toBe('https://i.scdn.co/image/coverA');
    expect(isSpotifyQueueDetached()).toBe(false);
  });

  it('YouTube fallback estricto rechaza canciones ajenas y solo acepta versiones de la misma canción', () => {
    const requested: Track = {
      id: 'yt_orig0000001',
      youtubeId: 'orig0000001',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      duration: 200,
      sourceType: 'youtube',
      addedAt: 1,
    };

    const unrelated = {
      id: 'other000001',
      title: 'Completely Different Song',
      artist: 'Random DJ',
      duration: 210,
    };
    const sameAudio = {
      id: 'valid000002',
      title: 'The Weeknd - Blinding Lights (Official Audio)',
      artist: 'The Weeknd - Topic',
      duration: 201,
    };

    expect(isSameTrackCandidate(unrelated, requested)).toBe(false);
    expect(isSameTrackCandidate(sameAudio, requested)).toBe(true);

    const ranked = rankYouTubeCandidates([unrelated, sameAudio], requested, ['orig0000001']);
    expect(ranked.map((c) => c.id)).toEqual(['valid000002']);
  });
});
