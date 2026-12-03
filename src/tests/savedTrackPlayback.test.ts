import { describe, expect, it } from 'vitest';
import type { Track } from '../types/audio';
import {
  buildSavedTrackSearchQuery,
  canPlaySavedTrackDirectly,
  clearUnplayableYouTubeVideos,
  createTrackFromYouTubeCandidate,
  isYouTubeVideoUnplayable,
  markYouTubeVideoUnplayable,
  rankYouTubeCandidates,
  scoreYouTubeCandidate,
  selectBestYouTubeCandidate,
  replaceResolvedFavorite,
} from '../utils/savedTrackPlayback';

const savedTrack: Track = {
  id: 'local_saved',
  title: 'Midnight City',
  artist: 'M83',
  duration: 0,
  sourceType: 'local',
  addedAt: 100,
  isFavorite: true,
};

describe('saved track YouTube playback', () => {
  it('searches stale local favorites by title and artist', () => {
    expect(canPlaySavedTrackDirectly(savedTrack)).toBe(false);
    expect(canPlaySavedTrackDirectly({ ...savedTrack, url: 'blob:http://localhost/expired' })).toBe(
      false
    );
    expect(buildSavedTrackSearchQuery(savedTrack)).toBe('Midnight City M83 audio');
  });

  it('does not pollute the query with a generic local artist', () => {
    expect(buildSavedTrackSearchQuery({ ...savedTrack, artist: 'Archivo local' })).toBe(
      'Midnight City audio'
    );
  });

  it('converts the first YouTube result into a persistent playable favorite', () => {
    const resolved = createTrackFromYouTubeCandidate(
      {
        id: 'dX3k_QDnzHE',
        title: 'M83 - Midnight City (Official Video)',
        artist: 'M83',
        duration: 244,
        thumbnail: 'https://example.com/cover.jpg',
      },
      savedTrack
    );

    expect(resolved).toMatchObject({
      id: 'local_saved',
      youtubeId: 'dX3k_QDnzHE',
      sourceType: 'youtube',
      duration: 244,
      isFavorite: true,
    });
    expect(resolved.file).toBeUndefined();
    expect(resolved.url).toBeUndefined();
  });

  it('prioritizes the official song over karaoke, remixes and long mixes', () => {
    const official = {
      id: 'official123',
      title: 'M83 - Midnight City (Official Audio)',
      artist: 'M83VEVO',
      duration: 245,
    };
    const candidates = [
      { id: 'karaoke123', title: 'Midnight City Karaoke', artist: 'Karaoke Hits', duration: 244 },
      { id: 'remix12345', title: 'M83 Midnight City slowed remix', artist: 'Night Mix', duration: 420 },
      { id: 'longmix1234', title: 'M83 Midnight City 1 hour mix', artist: 'Mixes', duration: 3600 },
      official,
    ];

    expect(scoreYouTubeCandidate(official, { ...savedTrack, duration: 244 })).toBeGreaterThan(
      scoreYouTubeCandidate(candidates[0], { ...savedTrack, duration: 244 })
    );
    expect(selectBestYouTubeCandidate(candidates, { ...savedTrack, duration: 244 })).toEqual(
      official
    );
  });

  it('excludes an unavailable video when selecting a replacement', () => {
    const candidates = [
      { id: 'blocked1234', title: 'Midnight City Official Audio', artist: 'M83' },
      { id: 'working1234', title: 'M83 - Midnight City', artist: 'M83' },
    ];
    expect(selectBestYouTubeCandidate(candidates, savedTrack, ['blocked1234'])?.id).toBe(
      'working1234'
    );
  });

  it('replaces the stale favorite and removes duplicate YouTube entries', () => {
    const resolved = createTrackFromYouTubeCandidate(
      { id: 'dX3k_QDnzHE', title: savedTrack.title, artist: savedTrack.artist },
      savedTrack
    );
    const duplicate = { ...resolved, id: 'old_duplicate' };

    expect(replaceResolvedFavorite([savedTrack, duplicate], savedTrack, resolved)).toEqual([resolved]);
  });

  it('keeps the favorite in its original list position after resolving it', () => {
    const before = { ...savedTrack, id: 'before', title: 'Before' };
    const after = { ...savedTrack, id: 'after', title: 'After' };
    const resolved = createTrackFromYouTubeCandidate(
      { id: 'dX3k_QDnzHE', title: savedTrack.title, artist: savedTrack.artist },
      savedTrack
    );

    expect(replaceResolvedFavorite([before, savedTrack, after], savedTrack, resolved)).toEqual([
      before,
      resolved,
      after,
    ]);
  });

  it('updates a broken YouTube favorite video while keeping its identity stable', () => {
    const brokenYouTubeFavorite = {
      ...savedTrack,
      id: 'yt_oldVideo01',
      youtubeId: 'oldVideo01',
      sourceType: 'youtube' as const,
    };
    const resolved = createTrackFromYouTubeCandidate(
      { id: 'newVideo02', title: savedTrack.title, artist: savedTrack.artist },
      brokenYouTubeFavorite
    );

    // El vídeo se actualiza…
    expect(resolved.youtubeId).toBe('newVideo02');
    // …y la identidad de la pista se mantiene: el fallback acumula los vídeos que ya
    // fallaron usando el id de la pista, así que no puede cambiar entre reintentos.
    expect(resolved.id).toBe('yt_oldVideo01');
  });

  it('no pisa el artista real de la pista con el canal del vídeo', () => {
    const resolved = createTrackFromYouTubeCandidate(
      { id: 'dX3k_QDnzHE', title: 'M83 - Midnight City (Official Video)', artist: 'LatinHype' },
      savedTrack
    );

    expect(resolved.artist).toBe('M83');
    expect(resolved.uploader).toBe('LatinHype');
  });

  it('usa el canal como artista sólo si la pista no tenía ninguno aprovechable', () => {
    const resolved = createTrackFromYouTubeCandidate(
      { id: 'dX3k_QDnzHE', title: 'Midnight City', artist: 'sweetblue.' },
      { ...savedTrack, artist: 'Archivo local' }
    );

    expect(resolved.artist).toBe('sweetblue.');
    expect(resolved.uploader).toBe('sweetblue.');
  });

  it('recuerda vídeos marcados como NOT_EMBEDDABLE y prioriza Topic/Audio sobre Official Video', () => {
    clearUnplayableYouTubeVideos();
    markYouTubeVideoUnplayable('4X4uckVyk9o');
    expect(isYouTubeVideoUnplayable('4X4uckVyk9o')).toBe(true);
    expect(isYouTubeVideoUnplayable('yt_4X4uckVyk9o')).toBe(true);

    const candidates = [
      { id: '4X4uckVyk9o', title: 'M83 - Midnight City (Official Audio)', artist: 'M83 - Topic' },
      { id: 'vevoVideo01', title: 'M83 - Midnight City (Official Video)', artist: 'M83VEVO' },
      { id: 'topicAudio1', title: 'M83 - Midnight City (Official Audio)', artist: 'M83 - Topic' },
    ];
    const ranked = rankYouTubeCandidates(candidates, savedTrack);
    expect(ranked.map((c) => c.id)).toEqual(['topicAudio1', 'vevoVideo01']);
    clearUnplayableYouTubeVideos();
  });
});
