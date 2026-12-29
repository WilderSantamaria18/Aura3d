import { describe, it, expect } from 'vitest';
import {
  buildGenreDiscoveryTracks,
  diversifyYouTubeRadioTracks,
  isJunkRecommendationTrack,
  normalizeArtistKey,
  normalizeSongSig,
} from '../../server/utils/recommendationAlgorithm.js';

describe('recommendationAlgorithm — Descubrimiento por género y gusto', () => {
  it('normaliza firmas de canción y claves de artista ignorando tags y colaboradores', () => {
    expect(normalizeArtistKey('Ozuna, Anuel AA')).toBe('ozuna');
    expect(normalizeArtistKey('Feid - Topic')).toBe('feid');
    expect(normalizeSongSig('Ozuna feat. Anuel AA', 'Se Preparó (Official Video)')).toBe(
      'ozuna::se preparo'
    );
  });

  it('filtra contenido basura (karaoke, mixes largos, slowed/sped up no pedidos y spam de baja popularidad)', () => {
    expect(isJunkRecommendationTrack({ title: 'Song Karaoke Version', duration: 200, popularity: 60 })).toBe(true);
    expect(isJunkRecommendationTrack({ title: 'Reggaeton 1 Hour Mix', duration: 3600, popularity: 70 })).toBe(true);
    expect(isJunkRecommendationTrack({ title: 'Normal Song (Slowed + Reverb)', duration: 220, popularity: 55 }, 'Normal Song')).toBe(true);
    expect(isJunkRecommendationTrack({ title: 'Normal Song (Slowed + Reverb)', duration: 220, popularity: 55 }, 'Otro Tema Slowed')).toBe(false);
    expect(isJunkRecommendationTrack({ title: 'Fake Upload', duration: 190, popularity: 5 })).toBe(true);
    expect(isJunkRecommendationTrack({ title: 'Dile Que Tú Me Quieres', duration: 226, popularity: 82 })).toBe(false);
  });

  it('excluye canciones recién escuchadas, prioriza género/gusto y no repite artistas seguidos', () => {
    const candidates = [
      { sourceTag: 'seed_artist', track: { spotifyUri: 'spotify:track:seed1', title: 'Seed Song', artist: 'Ozuna', popularity: 80 } },
      { sourceTag: 'seed_artist', track: { spotifyUri: 'spotify:track:recent1', title: 'Recently Played', artist: 'Ozuna', popularity: 90 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:g1', title: 'Genre Hit 1', artist: 'Feid', popularity: 85 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:g2', title: 'Genre Hit 2', artist: 'Feid', popularity: 83 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:g3', title: 'Genre Hit 3', artist: 'Feid', popularity: 82 } },
      { sourceTag: 'taste_peer', track: { spotifyUri: 'spotify:track:t1', title: 'Taste Peer 1', artist: 'Rauw Alejandro', popularity: 86 } },
      { sourceTag: 'taste_peer', track: { spotifyUri: 'spotify:track:t2', title: 'Taste Peer 2', artist: 'Myke Towers', popularity: 84 } },
      { sourceTag: 'related_artist', track: { spotifyUri: 'spotify:track:r1', title: 'Related 1', artist: 'J Balvin', popularity: 81 } },
      { sourceTag: 'related_artist', track: { spotifyUri: 'spotify:track:r2', title: 'Related 2', artist: 'Maluma', popularity: 79 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:junk1', title: 'Mix Karaoke 1 Hour', artist: 'Unknown', popularity: 70 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:spam1', title: 'Spam Track', artist: 'Bot', popularity: 2 } },
    ];

    const result = buildGenreDiscoveryTracks({
      candidates,
      seedUri: 'spotify:track:seed1',
      seedTitle: 'Seed Song',
      seedArtist: 'Ozuna',
      recentUris: new Set(['spotify:track:recent1']),
      tasteArtistKeys: new Set(['rauw alejandro', 'myke towers']),
      maxPerArtist: 2,
      maxSeedArtist: 2,
      limit: 10,
    });

    const uris = result.map((t) => t.spotifyUri);
    expect(uris).not.toContain('spotify:track:seed1');
    expect(uris).not.toContain('spotify:track:recent1');
    expect(uris).not.toContain('spotify:track:junk1');
    expect(uris).not.toContain('spotify:track:spam1');

    // Máximo 2 canciones por artista
    const feidCount = result.filter((t) => normalizeArtistKey(t.artist) === 'feid').length;
    expect(feidCount).toBeLessThanOrEqual(2);

    // No deben sonar dos canciones seguidas del mismo artista principal
    for (let i = 1; i < result.length; i++) {
      expect(normalizeArtistKey(result[i].artist)).not.toBe(
        normalizeArtistKey(result[i - 1].artist)
      );
    }

    // Artistas de género/gusto deben aparecer antes que el artista semilla
    expect(['rauw alejandro', 'myke towers', 'feid', 'j balvin', 'maluma']).toContain(
      normalizeArtistKey(result[0].artist)
    );
  });

  it('solo recurre a recientes como último respaldo si hay menos de 6 pistas frescas', () => {
    const candidates = [
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:f1', title: 'Fresh 1', artist: 'A', popularity: 70 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:f2', title: 'Fresh 2', artist: 'B', popularity: 70 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:r1', title: 'Recent 1', artist: 'C', popularity: 70 } },
      { sourceTag: 'genre', track: { spotifyUri: 'spotify:track:r2', title: 'Recent 2', artist: 'D', popularity: 70 } },
    ];
    const result = buildGenreDiscoveryTracks({
      candidates,
      recentUris: new Set(['spotify:track:r1', 'spotify:track:r2']),
      limit: 10,
    });
    expect(result.length).toBe(4);
    expect(result[0].spotifyUri).toMatch(/f1|f2/);
    expect(result[1].spotifyUri).toMatch(/f1|f2/);
  });

  it('diversifica la radio de YouTube excluyendo IDs recién escuchados', () => {
    const tracks = [
      { youtubeId: 'seed0000001', title: 'Seed', artist: 'Ozuna', duration: 200 },
      { youtubeId: 'rec00000001', title: 'Reciente', artist: 'Feid', duration: 200 },
      { youtubeId: 'trk00000001', title: 'Tema 1', artist: 'Rauw Alejandro', duration: 200 },
      { youtubeId: 'trk00000002', title: 'Tema 2', artist: 'Rauw Alejandro', duration: 200 },
      { youtubeId: 'trk00000003', title: 'Tema 3', artist: 'Rauw Alejandro', duration: 200 },
      { youtubeId: 'trk00000004', title: 'Tema 4', artist: 'Myke Towers', duration: 200 },
      { youtubeId: 'trk00000005', title: 'Tema 5', artist: 'J Balvin', duration: 200 },
      { youtubeId: 'trk00000006', title: 'Tema 6', artist: 'Karol G', duration: 200 },
      { youtubeId: 'trk00000007', title: 'Tema 7', artist: 'Mora', duration: 200 },
      { youtubeId: 'junk0000001', title: 'Song Karaoke', artist: 'Test', duration: 200 },
    ];

    const out = diversifyYouTubeRadioTracks({
      tracks,
      seedVideoId: 'seed0000001',
      seedTitle: 'Seed',
      seedArtist: 'Ozuna',
      excludeIds: new Set(['rec00000001']),
      maxPerArtist: 2,
      limit: 10,
    });

    const ids = out.map((t) => t.youtubeId);
    expect(ids).not.toContain('seed0000001');
    expect(ids).not.toContain('rec00000001');
    expect(ids).not.toContain('junk0000001');
    expect(out.filter((t) => normalizeArtistKey(t.artist) === 'rauw alejandro').length).toBeLessThanOrEqual(2);
    for (let i = 1; i < out.length; i++) {
      expect(normalizeArtistKey(out[i].artist)).not.toBe(normalizeArtistKey(out[i - 1].artist));
    }
  });
});
