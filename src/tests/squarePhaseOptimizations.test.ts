import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import { bandwidthWatchService } from '../services/bandwidthWatchService';
import { persistentContextCache } from '../services/persistentContextCache';
import {
  cleanSongTitleFromVideo,
  detectEditVariant,
  isLikelyMusicVideoTitle,
  isStudioCounterpartMatch,
} from '../services/songCounterpartsService';
import { effectPresetsService, matchesEffectPreset } from '../services/effectPresetsService';
import { playlistOrderService } from '../services/playlistOrderService';
import { getOfflineCanonicalId } from '../services/offlineAudioCache';
import { glassAppearanceService } from '../services/glassAppearanceService';
import { sleepTimerService } from '../services/sleepTimerService';
import type { Track } from '../types/audio';

const makeTrack = (overrides: Partial<Track> = {}): Track => ({
  id: 'yt_abc12345678',
  youtubeId: 'abc12345678',
  title: 'Blinding Lights',
  artist: 'The Weeknd',
  duration: 200,
  sourceType: 'youtube',
  addedAt: 1,
  ...overrides,
});

describe('BandwidthWatch (calidad adaptativa por comportamiento real)', () => {
  beforeEach(() => {
    bandwidthWatchService.reset('high');
  });

  it('baja inmediatamente ante carga lenta (>= 6s) o stall y exige 4 pistas rápidas para subir', () => {
    bandwidthWatchService.loading('t1', 1000);
    bandwidthWatchService.playing('t1', 7500); // 6500ms -> slow load
    expect(bandwidthWatchService.getCurrentTier()).toBe('medium');

    bandwidthWatchService.stalled();
    expect(bandwidthWatchService.getCurrentTier()).toBe('low');

    // 3 pistas rápidas NO deben subir todavía (histéresis anti-oscilación)
    for (let i = 1; i <= 3; i++) {
      bandwidthWatchService.loading(`fast_${i}`, i * 10000);
      bandwidthWatchService.playing(`fast_${i}`, i * 10000 + 800);
    }
    expect(bandwidthWatchService.getCurrentTier()).toBe('low');

    // La 4ta pista rápida sube un escalón (low -> medium)
    bandwidthWatchService.loading('fast_4', 50000);
    bandwidthWatchService.playing('fast_4', 50700);
    expect(bandwidthWatchService.getCurrentTier()).toBe('medium');
  });
});

describe('persistentContextCache (caché L1/L2 + snapshotId + pertenencia a playlists)', () => {
  beforeEach(async () => {
    await persistentContextCache.clear();
  });

  it('guarda, valida snapshotId e indexa pistas que pertenecen a playlists', async () => {
    const t1 = makeTrack({
      id: 'spotify:track:t1',
      spotifyUri: 'spotify:track:t1',
      youtubeId: undefined,
      sourceType: 'spotify',
    });
    await persistentContextCache.write('spotify:playlist:pl1', [t1], 'snap_v1');

    const hit = await persistentContextCache.read('spotify:playlist:pl1', 'snap_v1');
    expect(hit?.tracks).toHaveLength(1);

    // snapshotId distinto invalida lectura para forzar refresco
    const stale = await persistentContextCache.read('spotify:playlist:pl1', 'snap_v2');
    expect(stale).toBeNull();

    // Índice de pertenencia a playlists
    expect(persistentContextCache.isTrackInAnyPlaylist(t1)).toBe(true);
    expect(persistentContextCache.getPlaylistsWithTrack(t1)).toEqual(['spotify:playlist:pl1']);
  });
});

describe('songCounterpartsService (Video Musical ↔ Canción de Estudio)', () => {
  it('limpia etiquetas de video y protege variantes slowed/remix/live', () => {
    expect(isLikelyMusicVideoTitle('The Weeknd - Blinding Lights (Official Music Video)')).toBe(true);
    expect(
      cleanSongTitleFromVideo('The Weeknd - Blinding Lights (Official Music Video)', 'The Weeknd')
    ).toBe('Blinding Lights');
    expect(detectEditVariant('Don Toliver - No Idea (s l o w e d + r e v e r b)')).toBe('slowed');
    expect(detectEditVariant('Daft Punk - One More Time (Live)')).toBe('live');

    // Coincide versión de estudio limpia con video oficial
    expect(
      isStudioCounterpartMatch(
        {
          title: 'The Weeknd - Blinding Lights (Official Music Video)',
          artist: 'The Weeknd',
          duration: 215,
        },
        {
          videoId: 'clean123',
          title: 'Blinding Lights',
          artist: 'The Weeknd',
          duration: 200,
        }
      )
    ).toBe(true);

    // Jamás intercambia una versión slowed por la canción original
    expect(
      isStudioCounterpartMatch(
        {
          title: 'No Idea (Slowed + Reverb)',
          artist: 'Don Toliver',
          duration: 185,
        },
        {
          videoId: 'orig123',
          title: 'No Idea',
          artist: 'Don Toliver',
          duration: 165,
        }
      )
    ).toBe(false);
  });
});

describe('effectPresetsService (presets DSP guardables)', () => {
  it('guarda, detecta coincidencia por tolerancia y elimina presets propios', () => {
    const saved = effectPresetsService.save({
      name: 'Dreamy Club',
      speed: 0.86,
      preservePitch: false,
      reverbMix: 62,
      karaokeDial: 10,
    });
    expect(
      matchesEffectPreset(saved, {
        speed: 0.865,
        preservePitch: false,
        reverbMix: 63,
        karaokeDial: 10,
      })
    ).toBe(true);

    effectPresetsService.delete(saved.id);
    expect(effectPresetsService.getCustom().some((p) => p.id === saved.id)).toBe(false);
  });
});

describe('playlistOrderService, deduplicación offline, GlassProfile y SleepTimer', () => {
  it('ordena priorizando playlists fijadas y respetando el orden personalizado', () => {
    playlistOrderService.setOrder(['c', 'a', 'b']);
    if (!playlistOrderService.isPinned('b')) playlistOrderService.togglePin('b');
    const sorted = playlistOrderService.sortByOrder([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(sorted.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    playlistOrderService.togglePin('b');
  });

  it('deduplica claves offline de la misma canción de YouTube en diferentes playlists', () => {
    const fromPl1 = makeTrack({ id: 'yt_xyz99999999_1700001_0', youtubeId: 'xyz99999999' });
    const fromPl2 = makeTrack({ id: 'yt_xyz99999999_1700999_4', youtubeId: 'xyz99999999' });
    expect(getOfflineCanonicalId(fromPl1)).toBe(getOfflineCanonicalId(fromPl2));
  });

  it('aplica perfiles GPU de cristal (performance / balanced / quality)', () => {
    const perf = glassAppearanceService.setProfile('performance');
    expect(perf.profile).toBe('performance');
    expect(perf.liteMode).toBe(true);

    const qual = glassAppearanceService.setProfile('quality');
    expect(qual.profile).toBe('quality');
    expect(qual.liteMode).toBe(false);
    expect(qual.blurPx).toBeGreaterThanOrEqual(32);

    glassAppearanceService.setProfile('balanced');
  });

  it('consumeEndOfTrack detiene limpiamente el temporizador al terminar la pista', () => {
    sleepTimerService.startEndOfTrack();
    expect(sleepTimerService.isEndOfTrackActive()).toBe(true);
    expect(sleepTimerService.consumeEndOfTrack()).toBe(true);
    expect(sleepTimerService.isEndOfTrackActive()).toBe(false);
    expect(sleepTimerService.consumeEndOfTrack()).toBe(false);
  });
});
