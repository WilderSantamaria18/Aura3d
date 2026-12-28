import { describe, it, expect, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [
    { freq: 32, gain: 0, label: '32' },
    { freq: 64, gain: 0, label: '64' },
    { freq: 125, gain: 0, label: '125' },
    { freq: 250, gain: 0, label: '250' },
    { freq: 500, gain: 0, label: '500' },
    { freq: 1000, gain: 0, label: '1k' },
    { freq: 2000, gain: 0, label: '2k' },
    { freq: 4000, gain: 0, label: '4k' },
    { freq: 8000, gain: 0, label: '8k' },
    { freq: 16000, gain: 0, label: '16k' },
  ],
  audioEngine: {
    setBandGain: vi.fn(),
  },
}));

import {
  cleanVideoTitle,
  detectShelfLook,
  buildCollectionRouteForItem,
  arrangeHomeRows,
  type HomeFeedItem,
} from '../components/Mochy/MochyHomeShelves';
import { cleanCollectionId } from '../components/Mochy/MochyCollectionView';

const song = (id: string, explicit = false): HomeFeedItem => ({
  kind: 'song',
  id,
  title: `Song ${id}`,
  artist: 'Artist',
  explicit,
});

const video = (id: string): HomeFeedItem => ({
  kind: 'video',
  id,
  youtubeId: id,
  title: `Video ${id} (Official Music Video)`,
  artist: 'Artist',
  isVideo: true,
});

const playlist = (id: string): HomeFeedItem => ({
  kind: 'playlist',
  id,
  playlistId: id,
  title: `Playlist ${id}`,
});

const album = (id: string): HomeFeedItem => ({
  kind: 'album',
  id,
  browseId: id,
  title: `Album ${id}`,
  artist: 'Artist',
});

describe('Mochy Home & Collections 1:1', () => {
  describe('cleanVideoTitle (port of shelves.rs::video_title)', () => {
    it('strips official video, lyric, and 4K tags while keeping feat. and CJK', () => {
      expect(cleanVideoTitle('Song (Official Music Video)')).toBe('Song');
      expect(cleanVideoTitle('Song [Lyric Video] (4K)')).toBe('Song');
      expect(cleanVideoTitle('Song (feat. Hudson) (Official Video)')).toBe('Song (feat. Hudson)');
      expect(cleanVideoTitle('夜に駆ける (Official Music Video)')).toBe('夜に駆ける');
      expect(cleanVideoTitle('Track [Official Audio]')).toBe('Track');
    });
  });

  describe('detectShelfLook (port of shelves.rs::kind)', () => {
    it('detects videos, tracks, collections, and covers accurately', () => {
      expect(detectShelfLook([video('v1'), video('v2')])).toBe('videos');
      expect(detectShelfLook([song('s1'), song('s2'), song('s3')])).toBe('tracks');
      expect(detectShelfLook([song('s1'), song('s2')])).toBe('covers');
      expect(detectShelfLook([playlist('p1'), playlist('p2')])).toBe('collections');
      expect(detectShelfLook([album('a1'), album('a2')])).toBe('covers');
      expect(detectShelfLook([song('s1'), song('s2'), song('s3')], 'ranked')).toBe('ranked');
    });
  });

  describe('buildCollectionRouteForItem & cleanCollectionId', () => {
    it('strips VL and spotify: prefixes for playlists and albums', () => {
      expect(cleanCollectionId('VLPL12345')).toBe('PL12345');
      expect(cleanCollectionId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M')).toBe(
        '37i9dQZF1DXcBWIGoYBM5M'
      );
      expect(cleanCollectionId('spotify:album:4aawyAB9vmqN3uQ7FjRGTy')).toBe(
        '4aawyAB9vmqN3uQ7FjRGTy'
      );

      expect(buildCollectionRouteForItem(playlist('VLPLabc'), false)).toEqual({
        kind: 'youtube-playlist',
        id: 'PLabc',
        title: 'Playlist VLPLabc',
        coverUrl: undefined,
      });

      expect(buildCollectionRouteForItem(album('MPREb_123'), false)).toEqual({
        kind: 'youtube-album',
        id: 'MPREb_123',
        title: 'Album MPREb_123',
        artist: 'Artist',
        coverUrl: undefined,
      });

      expect(
        buildCollectionRouteForItem(
          {
            kind: 'album',
            id: 'spotify:album:xyz123',
            title: 'Test Album',
            artist: 'Test Artist',
            sourceType: 'spotify',
            spotifyUri: 'spotify:album:xyz123',
          },
          true
        )
      ).toEqual({
        kind: 'spotify-album',
        id: 'xyz123',
        title: 'Test Album',
        artist: 'Test Artist',
        coverUrl: undefined,
        uri: 'spotify:album:xyz123',
      });
    });
  });

  describe('arrangeHomeRows (port of sections.rs::arrange)', () => {
    it('orders rows cleanly, deduplicates items, and honors hideExplicit & hiddenSections', () => {
      const rows = arrangeHomeRows({
        recentlyPlayed: [song('s1'), song('s1'), song('s_exp', true)],
        mostPlayed: [song('m1')],
        history: [song('h1')],
        yourPlaylists: [playlist('p1')],
        liveShows: [video('lv1')],
        musicVideos: [video('mv1')],
        feedSections: [
          {
            key: 'f1',
            title: 'Quick picks',
            look: 'auto',
            items: [song('q1'), song('q2'), song('q3')],
          },
        ],
        hideExplicit: true,
        hiddenSections: ['videos'],
      });

      expect(rows.map((r) => r.key)).toEqual([
        'recent',
        'most-played',
        'history',
        'your-playlists',
        'f1',
      ]);
      expect(rows[0].items.map((i) => i.id)).toEqual(['s1']);
    });
  });
});
