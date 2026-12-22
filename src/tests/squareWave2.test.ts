import { describe, it, expect } from 'vitest';
import { upgradeCoverUrl } from '../utils/coverUrlUpgrade';
import { extractAllArtists, stripEditionNoise } from '../utils/musicMetadata';
import { computeDuetCentreGain, computePerceptualReverbSend } from '../utils/dspTuning';
import {
  rankLyricsQuality,
  shouldUpgradeCachedLyrics,
} from '../services/lyrics/lyricsSourceComparator';
import {
  followedReleasesService,
  isWithinLastMonths,
  runWithConcurrencyLimit,
} from '../services/followedReleasesService';
import type { EnhancedLyricsData } from '../types/lyrics';

describe('Fase A — upgradeCoverUrl & TrackTitle', () => {
  it('reescribe miniaturas pequeñas de Google/YouTube a alta definición', () => {
    expect(
      upgradeCoverUrl('https://lh3.googleusercontent.com/abc123=w60-h60-l90-rj', 720)
    ).toBe('https://lh3.googleusercontent.com/abc123=w720-h720-p-l95-rj');

    expect(
      upgradeCoverUrl('https://yt3.googleusercontent.com/xyz=w120-h120', 720)
    ).toBe('https://yt3.googleusercontent.com/xyz=w720-h720-p-l95-rj');

    expect(
      upgradeCoverUrl('https://yt3.ggpht.com/avatar=s88-c-k-c0x00ffffff-no-rj', 512)
    ).toBe('https://yt3.ggpht.com/avatar=s512');

    expect(
      upgradeCoverUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
  });

  it('extrae todos los artistas de colaboraciones y limpia sufijos de edición', () => {
    expect(extractAllArtists('Daft Punk, Pharrell Williams feat. Nile Rodgers')).toEqual([
      'Daft Punk, Pharrell Williams feat. Nile Rodgers',
      'Daft Punk',
      'Pharrell Williams',
      'Nile Rodgers',
    ]);
    expect(stripEditionNoise('Bohemian Rhapsody - 2011 Remaster')).toBe('Bohemian Rhapsody');
    expect(stripEditionNoise('Blinding Lights (feat. Rosalía) - Radio Edit')).toBe('Blinding Lights');
  });
});

describe('Fase B — DUET STFT CentreExtractor y ReverbTuning cuadrático', () => {
  it('atenúa frecuencias centradas en L/R y conserva instrumentos paneados', () => {
    // Voz centrada exacta (L === R en magnitud y fase) con supresión 1.0 → ganancia ≈ 0
    const centredGain = computeDuetCentreGain(0.5, 0.2, 0.5, 0.2, 1.0);
    expect(centredGain).toBeLessThan(0.05);

    // Guitarra paneada solo a la izquierda (R ≈ 0) → ganancia cercana a 1 (intacta)
    const pannedGain = computeDuetCentreGain(0.8, 0.1, 0.02, 0.0, 1.0);
    expect(pannedGain).toBeGreaterThan(0.95);

    // Sin supresión (amount = 0) → siempre 1.0
    expect(computeDuetCentreGain(0.5, 0.2, 0.5, 0.2, 0)).toBe(1);
  });

  it('aplica curva cuadrática perceptual de envío de Reverb (x²·0.85 + x·0.15)', () => {
    expect(computePerceptualReverbSend(0)).toBe(0);
    expect(computePerceptualReverbSend(0.5)).toBeCloseTo(0.2875, 4);
    expect(computePerceptualReverbSend(1)).toBeCloseTo(1.0, 4);
    expect(computePerceptualReverbSend(0.5)).toBeLessThan(0.5);
  });
});

describe('Fase C — Ranking de calidad de letras y auto-upgrade a 30 días', () => {
  it('clasifica Palabra×Palabra (2) > Sincronizada (1) > Plana (0) > Vacía (-1)', () => {
    const wordSynced: EnhancedLyricsData = {
      synced: true,
      isWordSynced: true,
      source: 'api',
      lines: [{ time: 1, text: 'hola', words: [{ text: 'hola', startTime: 1, endTime: 1.5 }] }],
    };
    const lineSynced: EnhancedLyricsData = {
      synced: true,
      isWordSynced: false,
      source: 'api',
      lines: [{ time: 1, text: 'hola' }],
    };
    const plain: EnhancedLyricsData = {
      synced: false,
      isWordSynced: false,
      source: 'api',
      lines: [{ time: 0, text: 'hola' }],
    };
    expect(rankLyricsQuality(wordSynced)).toBe(2);
    expect(rankLyricsQuality(lineSynced)).toBe(1);
    expect(rankLyricsQuality(plain)).toBe(0);
    expect(rankLyricsQuality({ synced: false, isWordSynced: false, source: 'none', lines: [] })).toBe(-1);

    const now = Date.now();
    const fortyDaysAgo = now - 40 * 24 * 60 * 60 * 1000;
    expect(shouldUpgradeCachedLyrics(lineSynced, fortyDaysAgo, now)).toBe(true);
    expect(shouldUpgradeCachedLyrics(wordSynced, fortyDaysAgo, now)).toBe(false);
    expect(shouldUpgradeCachedLyrics(lineSynced, now - 5 * 24 * 60 * 60 * 1000, now)).toBe(false);
  });
});

describe('Fase E — FollowedReleases semáforo ×5 y ventana de 12 meses', () => {
  it('respeta el límite estricto de concurrencia del semáforo', async () => {
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 12 }, (_, i) => i);
    const out = await runWithConcurrencyLimit(items, 3, async (x) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 8));
      inFlight -= 1;
      return x * 2;
    });
    expect(peak).toBeLessThanOrEqual(3);
    expect(out).toEqual(items.map((x) => x * 2));
  });

  it('filtra estrenos a 12 meses, ordena más reciente primero y aísla por plataforma', async () => {
    const now = Date.now();
    const recentDate = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const olderRecentDate = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const ancientDate = '2018-05-01';

    expect(isWithinLastMonths(recentDate, 12, now)).toBe(true);
    expect(isWithinLastMonths(ancientDate, 12, now)).toBe(false);

    const result = await followedReleasesService.loadForArtists(
      [{ id: 'ar1', name: 'Artista A' }],
      'youtube',
      async () => [
        {
          id: 'r_old',
          title: 'Viejo',
          artist: 'Artista A',
          coverUrl: '',
          releaseDate: ancientDate,
          platform: 'youtube',
          uri: 'youtube:album:old',
        },
        {
          id: 'r_older',
          title: 'Hace 3 meses',
          artist: 'Artista A',
          coverUrl: '',
          releaseDate: olderRecentDate,
          platform: 'youtube',
          uri: 'youtube:album:r2',
        },
        {
          id: 'r_new',
          title: 'Nuevo',
          artist: 'Artista A',
          coverUrl: 'https://lh3.googleusercontent.com/x=w60-h60',
          releaseDate: recentDate,
          platform: 'youtube',
          uri: 'youtube:album:r1',
        },
        {
          id: 'r_wrong_platform',
          title: 'Spotify Leak',
          artist: 'Artista A',
          coverUrl: '',
          releaseDate: recentDate,
          platform: 'spotify',
          uri: 'spotify:album:leak',
        },
      ],
      { force: true }
    );

    expect(result.releases.map((r) => r.id)).toEqual(['r_new', 'r_older']);
    expect(result.releases[0].coverUrl).toContain('=w540-h540');
  });
});
