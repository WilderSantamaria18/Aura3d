import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
    getOutputLatency: () => 0,
    onClockResync: () => () => {},
  },
}));

import { pickBestLrclibRecord } from '../services/lyrics/lyricsProviders';

const audioEngineSource = readFileSync(
  resolve(process.cwd(), 'src/services/audioEngine.ts'),
  'utf-8'
);
const useAudioPlayerSource = readFileSync(
  resolve(process.cwd(), 'src/hooks/useAudioPlayer.ts'),
  'utf-8'
);
const useLyricsSource = readFileSync(
  resolve(process.cwd(), 'src/hooks/useLyrics.ts'),
  'utf-8'
);
const syllableWaveLineSource = readFileSync(
  resolve(process.cwd(), 'src/components/Lyrics/SyllableWaveLine.tsx'),
  'utf-8'
);
const mochyLyricsStageSource = readFileSync(
  resolve(process.cwd(), 'src/components/Mochy/MochyLyricsStage.tsx'),
  'utf-8'
);
const mochyTopMiniBarSource = readFileSync(
  resolve(process.cwd(), 'src/components/Mochy/MochyTopMiniBar.tsx'),
  'utf-8'
);
const mochyFullPlayerSource = readFileSync(
  resolve(process.cwd(), 'src/components/Mochy/MochyFullPlayer.tsx'),
  'utf-8'
);
const lyricsPipelineSource = readFileSync(
  resolve(process.cwd(), 'src/services/lyrics/lyricsPipeline.ts'),
  'utf-8'
);

describe('Seek en reproductor/letras y validación estricta LRCLIB', () => {
  it('audioEngine.seek permite adelantar en streams chunked con duration Infinity y emite clockResync', () => {
    expect(audioEngineSource).toContain('hasFiniteDur');
    expect(audioEngineSource).toContain("this.emitClockResync(appliedSec, isActivePlaying, 'seeked')");
  });

  it('useAudioPlayer, useLyrics, MochyLyricsStage, MochyFullPlayer y MochyTopMiniBar cablean seek y resync inmediato', () => {
    expect(useAudioPlayerSource).toContain("new CustomEvent('aura:playback-seek'");
    expect(useLyricsSource).toContain("window.addEventListener('aura:playback-seek', resyncNow)");
    expect(mochyLyricsStageSource).toContain("from '../Lyrics/SyllableWaveLine'");
    expect(syllableWaveLineSource).toContain("window.addEventListener('aura:playback-seek', onSeekRefresh)");
    expect(mochyTopMiniBarSource).toContain('commitSeekFromClientX');
    expect(mochyFullPlayerSource).toContain('timeSec - totalOffset');
  });

  it('lyricsPipeline invalida aura3d_lyrics_cache_v1 y usa aura3d_lyrics_cache_v2', () => {
    expect(lyricsPipelineSource).toContain("PERSISTENT_STORAGE_KEY = 'aura3d_lyrics_cache_v2'");
    expect(lyricsPipelineSource).toContain('localStorage.removeItem(LEGACY_PERSISTENT_STORAGE_KEY)');
  });

  it('pickBestLrclibRecord descarta comentarios/duración distinta aunque tengan syncedLyrics y elige la canción real', () => {
    const picked = pickBestLrclibRecord(
      [
        {
          trackName: 'BAILE INoLVIDABLE (Track by Track Commentary)',
          artistName: 'Bad Bunny',
          duration: 62,
          syncedLyrics: '[00:01.00] Hola amigos este es el comentario',
        },
        {
          trackName: 'BAILE INoLVIDABLE',
          artistName: 'Bad Bunny',
          duration: 340,
          syncedLyrics: '[00:01.00] Wrong duration version',
        },
        {
          trackName: 'BAILE INoLVIDABLE',
          artistName: 'Bad Bunny',
          duration: 367,
          plainLyrics: 'Pensaba que contigo iba a envejecer',
        },
      ],
      { title: 'BAILE INoLVIDABLE', artist: 'Bad Bunny', duration: 367 }
    );

    expect(picked?.duration).toBe(367);
    expect(picked?.plainLyrics).toContain('Pensaba');
  });
});
