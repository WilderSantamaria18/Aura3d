import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  extractEmbeddedLyricsFromBytes,
  pairSidecarLrcFiles,
} from '../services/lyrics/localAudioLyrics';
import {
  measureBufferLoudnessLufs,
  computeNormalizationGain,
  LOUDNESS_TARGETS_LUFS,
} from '../services/loudnessNormalizationService';
import {
  parseMediaDeepLink,
  readPendingDeepLinkFromLocation,
} from '../services/deepLinkService';
import { streamingPrefsService } from '../services/streamingPrefsService';
import { SUPPORTED_LANGUAGES } from '../i18n';

function encodeAscii(str: string): number[] {
  return Array.from(str).map((ch) => ch.charCodeAt(0));
}

function buildId3v23WithUslt(lyrics: string): Uint8Array {
  const lyricsBytes = Array.from(new TextEncoder().encode(lyrics));
  // Frame body: encoding (3 = UTF-8) + lang ('eng') + empty description (0x00) + lyrics
  const body = [0x03, ...encodeAscii('eng'), 0x00, ...lyricsBytes];
  const frameSize = body.length;
  const frameHeader = [
    ...encodeAscii('USLT'),
    (frameSize >>> 24) & 0xff,
    (frameSize >>> 16) & 0xff,
    (frameSize >>> 8) & 0xff,
    frameSize & 0xff,
    0x00,
    0x00,
  ];
  const tagSize = frameHeader.length + body.length;
  const syncsafe = [
    (tagSize >>> 21) & 0x7f,
    (tagSize >>> 14) & 0x7f,
    (tagSize >>> 7) & 0x7f,
    tagSize & 0x7f,
  ];
  const header = [...encodeAscii('ID3'), 0x03, 0x00, 0x00, ...syncsafe];
  return new Uint8Array([...header, ...frameHeader, ...body]);
}

function buildFlacWithVorbisLyrics(lyrics: string): Uint8Array {
  const vendor = new TextEncoder().encode('AuraTest');
  const comment = new TextEncoder().encode(`LYRICS=${lyrics}`);
  const le32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
  const blockData = [
    ...le32(vendor.length),
    ...Array.from(vendor),
    ...le32(1),
    ...le32(comment.length),
    ...Array.from(comment),
  ];
  const blockLen = blockData.length;
  // Last metadata block flag (0x80) | type 4 (VORBIS_COMMENT)
  const blockHeader = [0x84, (blockLen >>> 16) & 0xff, (blockLen >>> 8) & 0xff, blockLen & 0xff];
  return new Uint8Array([...encodeAscii('fLaC'), ...blockHeader, ...blockData]);
}

function buildMp4WithLyricsAtom(lyrics: string): Uint8Array {
  const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  const ftyp = [...be32(16), ...encodeAscii('ftyp'), ...encodeAscii('M4A '), ...be32(0)];
  const lyricsBytes = Array.from(new TextEncoder().encode(lyrics));
  const dataSize = 16 + lyricsBytes.length;
  const dataAtom = [
    ...be32(dataSize),
    ...encodeAscii('data'),
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x00,
    0x00,
    0x00,
    ...lyricsBytes,
  ];
  const lyrAtomSize = 8 + dataAtom.length;
  const lyrAtom = [...be32(lyrAtomSize), 0xa9, 0x6c, 0x79, 0x72, ...dataAtom];
  return new Uint8Array([...ftyp, ...lyrAtom]);
}

function createFakeAudioBuffer(amplitude: number, sampleRate = 44100, seconds = 2): AudioBuffer {
  const length = sampleRate * seconds;
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    data[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude;
  }
  return {
    numberOfChannels: 2,
    length,
    sampleRate,
    duration: seconds,
    getChannelData: () => data,
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as unknown as AudioBuffer;
}

describe('Square upgrades: localAudioLyrics', () => {
  it('extracts UTF-8 USLT lyrics from ID3v2.3 headers', () => {
    const sample = '[00:05.00] Hello Liquid Glass\n[00:10.00] Second line';
    const bytes = buildId3v23WithUslt(sample);
    expect(extractEmbeddedLyricsFromBytes(bytes)).toBe(sample);
  });

  it('extracts LYRICS Vorbis Comment from FLAC headers', () => {
    const sample = '[00:01.50] FLAC embedded verse';
    const bytes = buildFlacWithVorbisLyrics(sample);
    expect(extractEmbeddedLyricsFromBytes(bytes)).toBe(sample);
  });

  it('extracts ©lyr atom from MP4/M4A headers', () => {
    const sample = '[00:02.00] M4A embedded lyric line';
    const bytes = buildMp4WithLyricsAtom(sample);
    expect(extractEmbeddedLyricsFromBytes(bytes)).toBe(sample);
  });

  it('pairs audio files with matching accent-insensitive sidecar .lrc files', () => {
    const mp3 = { name: 'Canción Uno.mp3', type: 'audio/mpeg' } as File;
    const lrc = { name: 'cancion uno.lrc', type: 'text/plain' } as File;
    const flac = { name: 'Instrumental.flac', type: 'audio/flac' } as File;
    const paired = pairSidecarLrcFiles([lrc, mp3, flac]);
    expect(paired.audioFiles).toHaveLength(2);
    expect(paired.audioFiles[0].file.name).toBe('Canción Uno.mp3');
    expect(paired.audioFiles[0].sidecarLrcFile?.name).toBe('cancion uno.lrc');
    expect(paired.audioFiles[1].sidecarLrcFile).toBeUndefined();
  });
});

describe('Square upgrades: loudnessNormalizationService', () => {
  it('measures integrated LUFS and truePeakDb for sine wave buffers', () => {
    const quiet = measureBufferLoudnessLufs(createFakeAudioBuffer(0.05));
    const loud = measureBufferLoudnessLufs(createFakeAudioBuffer(0.8));
    expect(loud.integratedLufs).toBeGreaterThan(quiet.integratedLufs);
    expect(loud.truePeakDb).toBeGreaterThan(-3);
    expect(quiet.truePeakDb).toBeLessThan(-20);
  });

  it('returns unity gain when mode is off and applies anti-clipping ceiling when active', () => {
    const offRes = computeNormalizationGain({ integratedLufs: -22, truePeakDb: -6 }, 'off');
    expect(offRes).toEqual({ gainLinear: 1, gainDb: 0, targetLufs: null });

    // Hot peak (-0.5 dBTP) should clamp positive gain so peak never exceeds -1.0 dBTP
    const hotClip = computeNormalizationGain({ integratedLufs: -20, truePeakDb: -0.5 }, 'normal');
    expect(hotClip.targetLufs).toBe(LOUDNESS_TARGETS_LUFS.normal);
    expect(hotClip.gainDb).toBeLessThanOrEqual(-0.5);

    // Quiet track with headroom gets boosted toward -14 LUFS
    const boosted = computeNormalizationGain({ integratedLufs: -22, truePeakDb: -12 }, 'normal');
    expect(boosted.gainDb).toBeCloseTo(8, 1);
    expect(boosted.gainLinear).toBeGreaterThan(2);
  });
});

describe('Square upgrades: deepLinkService', () => {
  it('parses Spotify web URLs (including intl-* locales) and spotify: URIs', () => {
    expect(
      parseMediaDeepLink('https://open.spotify.com/intl-es/track/4cOdK2wGLETKBW3PvgPWqT?si=abc')
    ).toEqual({
      source: 'spotify',
      kind: 'track',
      id: '4cOdK2wGLETKBW3PvgPWqT',
      uri: 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
    });

    expect(parseMediaDeepLink('spotify:album:1DFixLWuPkv3KT3TnV35m3')).toEqual({
      source: 'spotify',
      kind: 'album',
      id: '1DFixLWuPkv3KT3TnV35m3',
      uri: 'spotify:album:1DFixLWuPkv3KT3TnV35m3',
    });
  });

  it('parses YouTube, YouTube Music, Shorts, youtu.be, and playlists', () => {
    expect(parseMediaDeepLink('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      source: 'youtube',
      kind: 'video',
      id: 'dQw4w9WgXcQ',
    });
    expect(parseMediaDeepLink('https://youtu.be/dQw4w9WgXcQ?t=42')).toEqual({
      source: 'youtube',
      kind: 'video',
      id: 'dQw4w9WgXcQ',
    });
    expect(
      parseMediaDeepLink('https://music.youtube.com/playlist?list=PL1234567890abcdef')
    ).toEqual({
      source: 'youtube',
      kind: 'playlist',
      id: 'PL1234567890abcdef',
    });
  });

  it('reads pending deep link from query string', () => {
    expect(readPendingDeepLinkFromLocation('?v=dQw4w9WgXcQ')).toEqual({
      source: 'youtube',
      kind: 'video',
      id: 'dQw4w9WgXcQ',
    });
    expect(
      readPendingDeepLinkFromLocation('?open=https%3A%2F%2Fopen.spotify.com%2Fplaylist%2F37i9dQZF1DXcBWIGoYBM5M')
    ).toEqual({
      source: 'spotify',
      kind: 'playlist',
      id: '37i9dQZF1DXcBWIGoYBM5M',
      uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M',
    });
  });
});

describe('Square upgrades: streamingPrefsService & i18n', () => {
  const originalNavigator = globalThis.navigator;

  beforeEach(() => {
    streamingPrefsService.setWifiOnlyDownloads(true);
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
  });

  it('blocks downloads on cellular or saveData when wifiOnlyDownloads is enabled', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true, connection: { type: 'cellular', saveData: false } },
      configurable: true,
    });
    expect(streamingPrefsService.canDownloadNow().allowed).toBe(false);

    streamingPrefsService.setWifiOnlyDownloads(false);
    expect(streamingPrefsService.canDownloadNow().allowed).toBe(true);
  });

  it('exposes all 13 Square languages in SUPPORTED_LANGUAGES', () => {
    const codes = SUPPORTED_LANGUAGES.map((l) => l.id);
    for (const expected of ['es', 'en', 'pt', 'fr', 'de', 'it', 'ja', 'ko', 'ru', 'tr', 'hi', 'vi', 'zh']) {
      expect(codes).toContain(expected);
    }
    expect(SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(13);
  });
});
