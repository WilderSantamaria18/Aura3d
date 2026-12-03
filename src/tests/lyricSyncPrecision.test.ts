import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Audio: unknown }).Audio = function () {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  };
});

import { getLyricTime, LYRIC_LEAD_S, SPOTIFY_SYNC_COMPENSATION_S, findActiveLine } from '../hooks/useLyricSync';
import { feedPlaybackClock } from '../services/playbackClock';
import { audioEngine } from '../services/audioEngine';
import { parseLRC, parseEnhancedLRC } from '../services/lyrics/lyricsParsing';
import { usePlayerStore } from '../stores/playerStore';

describe('Precisión de sincronización de letras', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      currentTrack: null,
      isSpotifyConnected: false,
      isPlaying: false,
      currentTime: 0,
      lyricsOffset: 0,
    });
    feedPlaybackClock(0, false, true);
  });

  it('mantiene sincronía exacta (0s de adelanto artificial) en pistas locales y YouTube', () => {
    expect(LYRIC_LEAD_S).toBe(0);
    usePlayerStore.setState({
      currentTrack: {
        id: 'local_1',
        title: 'Test',
        artist: 'Artist',
        duration: 180,
        sourceType: 'local',
      },
      lyricsOffset: 0,
    });
    feedPlaybackClock(42.5, false, true);
    expect(getLyricTime()).toBeCloseTo(42.5, 2);
  });

  it('compensa la latencia adelantada de Spotify Connect únicamente para pistas de Spotify', () => {
    usePlayerStore.setState({
      currentTrack: {
        id: 'spotify_1',
        title: 'Test Spotify',
        artist: 'Artist',
        duration: 200,
        sourceType: 'spotify',
        spotifyUri: 'spotify:track:abc',
      },
      isSpotifyConnected: true,
      lyricsOffset: 0,
    });
    feedPlaybackClock(20.0, false, true);
    expect(getLyricTime()).toBeCloseTo(20.0 - SPOTIFY_SYNC_COMPENSATION_S, 2);

    // No produce tiempos negativos al inicio de la pista
    feedPlaybackClock(0.5, false, true);
    expect(getLyricTime()).toBe(0);
  });

  it('aplica el tag [offset:ms] estándar LRC en parseLRC y parseEnhancedLRC', () => {
    const lrcWithNegativeOffset = '[offset:-1500]\n[00:10.00]Primer verso\n[00:15.00]Segundo verso';
    const parsed = parseLRC(lrcWithNegativeOffset);
    expect(parsed.lines[0].time).toBeCloseTo(11.5, 2);
    expect(parsed.lines[1].time).toBeCloseTo(16.5, 2);

    const enhanced = parseEnhancedLRC('[offset:500]\n[00:10.00]<00:10.00>Hola <00:11.00>mundo');
    expect(enhanced.lines[0].time).toBeCloseTo(9.5, 2);
    expect(enhanced.lines[0].words?.[0].startTime).toBeCloseTo(9.5, 2);
    expect(enhanced.lines[0].words?.[1].startTime).toBeCloseTo(10.5, 2);
  });

  it('compensa la latencia de salida de hardware/Bluetooth en audio local sin afectar YouTube', () => {
    const latencySpy = vi.spyOn(audioEngine, 'getOutputLatency').mockReturnValue(0.25);

    usePlayerStore.setState({
      currentTrack: {
        id: 'local_bt',
        title: 'Bluetooth Test',
        artist: 'Artist',
        duration: 180,
        sourceType: 'local',
      },
      lyricsOffset: 0,
    });
    feedPlaybackClock(30.0, false, true);
    expect(getLyricTime()).toBeCloseTo(29.75, 2);

    // En YouTube el iframe gestiona su propio reloj A/V: no se resta outputLatency de Web Audio
    usePlayerStore.setState({
      currentTrack: {
        id: 'yt_abc',
        youtubeId: 'abc',
        title: 'YouTube Test',
        artist: 'Artist',
        duration: 180,
        sourceType: 'youtube',
        isIframePlayback: true,
      },
      lyricsOffset: 0,
    });
    feedPlaybackClock(30.0, false, true);
    expect(getLyricTime()).toBeCloseTo(30.0, 2);

    latencySpy.mockRestore();
  });

  it('selecciona el verso exacto sin adelantarse antes del timestamp', () => {
    const lines = [
      { time: 10.0 },
      { time: 14.0 },
      { time: 18.0 },
    ];
    expect(findActiveLine(lines, 9.95)).toBe(-1);
    expect(findActiveLine(lines, 10.0)).toBe(0);
    expect(findActiveLine(lines, 13.99)).toBe(0);
    expect(findActiveLine(lines, 14.0)).toBe(1);
  });
});
