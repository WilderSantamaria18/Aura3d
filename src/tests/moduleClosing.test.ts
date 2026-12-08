import { describe, it, expect, beforeEach, vi } from 'vitest';
import zlib from 'node:zlib';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import {
  decryptKugouKrc,
  convertKrcToEnhancedLrc,
} from '../../server/routes/lyricsRoutes.js';
import { usePlayerStore } from '../stores/playerStore';
import { searchHistoryService } from '../services/searchHistoryService';
import {
  buildBaseTrackCredits,
  buildShareableTrackUrl,
} from '../services/trackCreditsService';
import { formatDiagnosticsReport } from '../services/diagnosticsReportService';
import { EXTRA_LOCALE_RESOURCES } from '../i18n/locales/extraLocales';
import type { Track } from '../types/audio';

const KUGOU_XOR_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];

function encodeKugouKrc(text: string): Buffer {
  const deflated = zlib.deflateSync(Buffer.from(text, 'utf8'));
  const xored = Buffer.alloc(deflated.length);
  for (let i = 0; i < deflated.length; i++) {
    xored[i] = deflated[i] ^ KUGOU_XOR_KEY[i % KUGOU_XOR_KEY.length];
  }
  return Buffer.concat([Buffer.from('krc1', 'ascii'), xored]);
}

function makeTrack(id: string, title = `Song ${id}`, artist = 'Artist A'): Track {
  return {
    id,
    title,
    artist,
    duration: 210,
    sourceType: 'youtube',
    youtubeId: `yt_${id}`,
  };
}

describe('Module closing: KuGou KRC decoder & Enhanced LRC converter', () => {
  it('decrypts a valid krc1 XOR+zlib payload and strips leading credit lines', () => {
    const krcSource = [
      '[0,1200]<0,600,0>Lyrics by: <600,600,0>Author',
      '[5000,3000]<0,800,0>Hello <800,900,0>Liquid <1700,1300,0>Glass',
      '[9000,2000]<0,1000,0>Second <1000,1000,0>verse',
    ].join('\n');

    const encrypted = encodeKugouKrc(krcSource);
    const decrypted = decryptKugouKrc(encrypted);
    expect(decrypted).toBe(krcSource);

    const enhancedLrc = convertKrcToEnhancedLrc(decrypted, 'Hello');
    expect(enhancedLrc).toBeTruthy();
    expect(enhancedLrc).not.toContain('Lyrics by');
    expect(enhancedLrc).toContain('[00:05.00]');
    expect(enhancedLrc).toContain('<00:05.80>Liquid ');
    expect(enhancedLrc).toContain('[00:09.00]');
  });

  it('rejects non-krc1 buffers safely', () => {
    expect(decryptKugouKrc(Buffer.from('not-krc', 'utf8'))).toBeNull();
  });
});

describe('Module closing: Smart Shuffle & interleaveSmartPicks', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      shuffleMode: 'off',
      isShuffled: false,
      queue: [makeTrack('1'), makeTrack('2'), makeTrack('3'), makeTrack('4')],
      queueIndex: 0,
    });
  });

  it('cycles shuffleMode off -> on -> smart -> off keeping isShuffled synced', () => {
    const st = usePlayerStore.getState();
    st.toggleShuffle();
    expect(usePlayerStore.getState().shuffleMode).toBe('on');
    expect(usePlayerStore.getState().isShuffled).toBe(true);

    st.toggleShuffle();
    expect(usePlayerStore.getState().shuffleMode).toBe('smart');
    expect(usePlayerStore.getState().isShuffled).toBe(true);

    st.toggleShuffle();
    expect(usePlayerStore.getState().shuffleMode).toBe('off');
    expect(usePlayerStore.getState().isShuffled).toBe(false);
  });

  it('interleaves unique smart recommendations ahead of queueIndex without duplicates', () => {
    const added = usePlayerStore.getState().interleaveSmartPicks([
      makeTrack('2'), // duplicate
      makeTrack('99', 'Smart Pick 1'),
      makeTrack('100', 'Smart Pick 2'),
    ]);
    expect(added).toBe(2);
    const ids = usePlayerStore.getState().queue.map((t) => t.id);
    expect(ids).toContain('99');
    expect(ids).toContain('100');
    expect(ids.filter((id) => id === '2')).toHaveLength(1);
  });
});

describe('Module closing: searchHistoryService, credits, diagnostics & 13 locales', () => {
  beforeEach(() => {
    searchHistoryService.clear();
  });

  it('deduplicates search history case-insensitively and ignores raw URLs', () => {
    searchHistoryService.add('Daft Punk');
    searchHistoryService.add('Bad Bunny');
    searchHistoryService.add('daft punk');
    searchHistoryService.add('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');

    expect(searchHistoryService.getAll()).toEqual(['daft punk', 'Bad Bunny']);
    searchHistoryService.remove('Bad Bunny');
    expect(searchHistoryService.getAll()).toEqual(['daft punk']);
  });

  it('builds track credits and shareable Spotify/YouTube links', () => {
    const spTrack: Track = {
      id: 'sp_1',
      title: 'Instant Crush',
      artist: 'Daft Punk, Julian Casablancas',
      duration: 337,
      sourceType: 'spotify',
      spotifyUri: 'spotify:track:2cGxRwrMyEAp8dEbuZaVv6',
      bpm: 110,
      camelotKey: '7A',
    };
    const credits = buildBaseTrackCredits(spTrack);
    expect(credits.artists).toEqual(['Daft Punk', 'Julian Casablancas']);
    expect(credits.sourceLabel).toBe('Spotify');
    expect(buildShareableTrackUrl(spTrack)).toBe(
      'https://open.spotify.com/track/2cGxRwrMyEAp8dEbuZaVv6'
    );
  });

  it('formats a clean privacy-safe diagnostics report', () => {
    const report = formatDiagnosticsReport({
      generatedAt: '2026-12-08T00:00:00.000Z',
      locale: 'es',
      online: true,
      networkType: 'wifi',
      visualizerMode: 'blob',
      performanceTier: 'high',
      audioSource: 'local',
      audioLatencyMs: 24,
      loudnessMode: 'normal',
      measuredLufs: -13.8,
      queueSize: 12,
      favoritesCount: 5,
      playlistsCount: 2,
      offlineTracksCount: 3,
      offlineCacheMb: 18.4,
      wifiOnlyDownloads: true,
      offlineOnlyMode: false,
      spotifyConnected: false,
    });
    expect(report).toContain('Aura3D Studio');
    expect(report).toContain('-13.8 LUFS');
    expect(report).toContain('18.40 MB');
  });

  it('provides complete localized strings for all 11 extra Square languages', () => {
    const keys = Object.keys(EXTRA_LOCALE_RESOURCES) as Array<keyof typeof EXTRA_LOCALE_RESOURCES>;
    expect(keys).toHaveLength(11);
    for (const lang of keys) {
      const dict = EXTRA_LOCALE_RESOURCES[lang];
      expect(dict.controls.play.length).toBeGreaterThan(0);
      expect(dict.equalizer.title.length).toBeGreaterThan(0);
      expect(dict.commandPalette.placeholder.length).toBeGreaterThan(0);
      expect(dict.pwa.offlineReady.length).toBeGreaterThan(0);
    }
  });
});
