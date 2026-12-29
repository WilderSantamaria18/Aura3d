import { describe, it, expect } from 'vitest';
import {
  getFallbackCoverUrl,
  isLetterboxedYouTubeCover,
  pickHighestResSpotifyImage,
  resolveHighResArtwork,
  upgradeCoverUrl,
} from '../utils/coverUrlUpgrade';

describe('resolveHighResArtwork', () => {
  it('escala portadas de YouTube Music (lh3.googleusercontent.com / yt3.ggpht.com) a máxima resolución cuadrada', () => {
    const wRes = resolveHighResArtwork({
      coverUrl: 'https://lh3.googleusercontent.com/track123=w120-h120-l90-rj',
      youtubeId: 'dQw4w9WgXcQ',
      sourceType: 'youtube',
    });
    expect(wRes.url).toBe('https://lh3.googleusercontent.com/track123=w1200-h1200-l90-rj');
    expect(wRes.isSquareMaster).toBe(true);
    expect(wRes.isSpotify).toBe(false);
    expect(wRes.isLetterboxed).toBe(false);

    const sRes = resolveHighResArtwork({
      coverUrl: 'https://lh3.googleusercontent.com/track456=s226-c-k-c0x00ffffff-no-rj',
      sourceType: 'youtube',
    });
    expect(sRes.url).toBe('https://lh3.googleusercontent.com/track456=w1200-h1200-l90-rj');

    expect(upgradeCoverUrl('https://yt3.ggpht.com/avatar789=s88-c-k')).toBe(
      'https://yt3.ggpht.com/avatar789=s1200'
    );
  });

  it('prioriza maxresdefault.jpg en YouTube estándar con cascada sddefault → hq720 → hqdefault', () => {
    const yt = resolveHighResArtwork({
      coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      youtubeId: 'dQw4w9WgXcQ',
      sourceType: 'youtube',
    });
    expect(yt.url).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
    expect(yt.fallbackUrls).toEqual([
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    ]);
    expect(getFallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg'
    );
    expect(getFallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg'
    );
    expect(getFallbackCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
  });

  it('prefiere carátula cuadrada 1:1 de YT Music sobre i.ytimg.com cuando ambas están presentes', () => {
    const res = resolveHighResArtwork({
      coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      ytMusicCoverUrl: 'https://lh3.googleusercontent.com/square999=w120-h120-l90-rj',
      youtubeId: 'dQw4w9WgXcQ',
      sourceType: 'youtube',
    });
    expect(res.url).toBe('https://lh3.googleusercontent.com/square999=w1200-h1200-l90-rj');
    expect(res.isSquareMaster).toBe(true);
    expect(res.isLetterboxed).toBe(false);
  });

  it('elige siempre la imagen 640×640 de mayor resolución en Spotify (nunca 300×300 ni 64×64)', () => {
    const picked = pickHighestResSpotifyImage([
      { url: 'https://i.scdn.co/image/small300', width: 300, height: 300 },
      { url: 'https://i.scdn.co/image/tiny64', width: 64, height: 64 },
      { url: 'https://i.scdn.co/image/hd640', width: 640, height: 640 },
    ]);
    expect(picked).toBe('https://i.scdn.co/image/hd640');

    const sp = resolveHighResArtwork({
      sourceType: 'spotify',
      spotifyUri: 'spotify:track:123',
      coverUrl: 'https://i.scdn.co/image/small300',
      album: {
        name: 'Álbum',
        images: [
          { url: 'https://i.scdn.co/image/small300', width: 300, height: 300 },
          { url: 'https://i.scdn.co/image/hd640', width: 640, height: 640 },
        ],
      },
    });
    expect(sp.url).toBe('https://i.scdn.co/image/hd640');
    expect(sp.isSpotify).toBe(true);
    expect(sp.isSquareMaster).toBe(true);
    expect(sp.isLetterboxed).toBe(false);
  });

  it('detecta letterboxing solo en miniaturas 4:3 de YouTube y nunca en portadas cuadradas 1:1', () => {
    expect(isLetterboxedYouTubeCover('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')).toBe(true);
    expect(isLetterboxedYouTubeCover('https://i.ytimg.com/vi/dQw4w9WgXcQ/sddefault.jpg')).toBe(true);
    expect(isLetterboxedYouTubeCover('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg')).toBe(false);
    expect(isLetterboxedYouTubeCover('https://i.ytimg.com/vi/dQw4w9WgXcQ/hq720.jpg')).toBe(false);
    expect(isLetterboxedYouTubeCover('https://lh3.googleusercontent.com/abc=w1200-h1200-l90-rj')).toBe(false);
  });
});
