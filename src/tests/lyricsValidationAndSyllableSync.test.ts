import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/audioEngine', () => ({
  DEFAULT_EQ_BANDS: [],
  audioEngine: {
    getDirectMediaTime: () => ({ active: false, playing: false, time: 0 }),
  },
}));

import {
  compareLyricsCandidates,
  scoreLyricsCandidate,
} from '../services/lyrics/lyricsCandidateScoring';
import {
  MIN_SYLLABLE_DURATION_MS,
  normalizeEnhancedLyricsTimings,
  parseEnhancedLRC,
} from '../services/lyrics/lyricsParsing';
import { LYRICS_CACHE_VERSION } from '../services/lyrics/lyricsCacheStore';
import { findActiveLine } from '../hooks/useLyricSync';
import { groupTokensIntoVisualWords } from '../components/Mochy/MochyLyricsStage';
import {
  convertLyricsPlusToLrc,
  convertTtmlToEnhancedLrc,
} from '../../server/routes/lyricsRoutes.js';

describe('Validación estricta de letras y sincronización silábica', () => {
  it('1. Descarta comentarios de álbum o pistas con duración distinta aunque tengan sync silábico', () => {
    const target = {
      title: 'BAILE INoLVIDABLE',
      artist: 'Bad Bunny',
      album: 'DeBÍ TiRAR MáS FOToS',
      duration: 367,
    };

    const commentary = scoreLyricsCandidate(
      {
        title: 'BAILE INoLVIDABLE (Track by Track Commentary)',
        artist: 'Bad Bunny',
        album: 'DeBÍ TiRAR MáS FOToS',
        duration: 62,
        syncTier: 3, // Incluso con sílabas debe rechazarse
      },
      target
    );
    expect(commentary.valid).toBe(false);
    expect(commentary.rejectReason).toContain('forbidden_keyword');

    const wrongDuration = scoreLyricsCandidate(
      {
        title: 'BAILE INoLVIDABLE',
        artist: 'Bad Bunny',
        album: 'DeBÍ TiRAR MáS FOToS',
        duration: 350, // > ±7s
        syncTier: 3,
      },
      target
    );
    expect(wrongDuration.valid).toBe(false);
    expect(wrongDuration.rejectReason).toBe('duration_mismatch');

    const truncated = scoreLyricsCandidate(
      {
        title: 'BAILE INoLVIDABLE',
        artist: 'Bad Bunny',
        duration: undefined,
        maxTimestampSec: 45, // Muy corto para canción de 367s
        syncTier: 3,
      },
      target
    );
    expect(truncated.valid).toBe(false);
    expect(truncated.rejectReason).toBe('truncated_timestamps');
  });

  it('2. Gana la coincidencia real sin depender del orden del proveedor; syncTier solo desempata', () => {
    const target = {
      title: 'BAILE INoLVIDABLE',
      artist: 'Bad Bunny',
      duration: 367,
    };

    const plainExact = scoreLyricsCandidate(
      { title: 'BAILE INoLVIDABLE', artist: 'Bad Bunny', duration: 367, syncTier: 1 },
      target
    );
    const wordSlightlyDifferent = scoreLyricsCandidate(
      { title: 'BAILE INoLVIDABLE', artist: 'Bad Bunny', duration: 366, syncTier: 3 },
      target
    );
    expect(plainExact.valid).toBe(true);
    expect(wordSlightlyDifferent.valid).toBe(true);
    // Ambos tienen coincidencia real excelente (diferencia <= 8): desempata syncTier
    expect(compareLyricsCandidates(wordSlightlyDifferent, plainExact)).toBeGreaterThan(0);

    const invalidWord = scoreLyricsCandidate(
      { title: 'BAILE INoLVIDABLE (Interview)', artist: 'Bad Bunny', duration: 367, syncTier: 3 },
      target
    );
    expect(compareLyricsCandidates(plainExact, invalidWord)).toBeGreaterThan(0);

    // La clave de caché está versionada con v2: para invalidar entradas corruptas previas
    expect(LYRICS_CACHE_VERSION).toBe('v2:');
  });

  it('3. Las sílabas de una misma palabra no se separan con espacios', () => {
    const ttml = `<tt><body><div><p begin="00:01.00"><span begin="00:01.00">ex</span><span begin="00:01.20">pe</span><span begin="00:01.40">ri</span><span begin="00:01.60">en</span><span begin="00:01.80">cia</span> <span begin="00:02.10">in</span><span begin="00:02.30">ol</span><span begin="00:02.50">vi</span><span begin="00:02.70">da</span><span begin="00:02.90">ble</span></p></div></body></tt>`;
    const lrcFromTtml = convertTtmlToEnhancedLrc(ttml);
    expect(lrcFromTtml).toBe(
      '[00:01.00] <00:01.00>ex<00:01.20>pe<00:01.40>ri<00:01.60>en<00:01.80>cia <00:02.10>in<00:02.30>ol<00:02.50>vi<00:02.70>da<00:02.90>ble'
    );

    const lrcFromLyricsPlus = convertLyricsPlusToLrc({
      lyrics: [
        {
          time: 1000,
          text: 'experiencia inolvidable',
          syllabus: [
            { time: 1000, text: 'ex' },
            { time: 1200, text: 'pe' },
            { time: 1400, text: 'ri' },
            { time: 1600, text: 'en' },
            { time: 1800, text: 'cia' },
            { time: 2100, text: 'in' },
            { time: 2300, text: 'ol' },
            { time: 2500, text: 'vi' },
            { time: 2700, text: 'da' },
            { time: 2900, text: 'ble' },
          ],
        },
      ],
    });
    expect(lrcFromLyricsPlus).toBe(
      '[00:01.00] <00:01.00>ex<00:01.20>pe<00:01.40>ri<00:01.60>en<00:01.80>cia <00:02.10>in<00:02.30>ol<00:02.50>vi<00:02.70>da<00:02.90>ble'
    );

    const parsed = parseEnhancedLRC(lrcFromTtml || '');
    expect(parsed.lines).toHaveLength(1);
    const visualGroups = groupTokensIntoVisualWords(parsed.lines[0].words || []);
    expect(visualGroups).toHaveLength(2);
    expect(visualGroups[0].tokens.map((t) => t.word.text).join('')).toBe('experiencia');
    expect(visualGroups[1].tokens.map((t) => t.word.text).join('')).toBe('inolvidable');
  });

  it('4. Normaliza tiempos silábicos (>= 40ms, acotados a nextLine.time) y findActiveLine salta al instante', () => {
    const normalized = normalizeEnhancedLyricsTimings([
      {
        id: 1,
        time: 10.0,
        text: 'primera linea',
        words: [
          { text: 'primera', startTime: 10.0, endTime: 10.01 }, // < 40ms
          { text: 'linea', startTime: 10.5, endTime: 15.0 },   // se pasa de nextLine (12.0)
        ],
      },
      {
        id: 2,
        time: 12.0,
        text: 'segunda linea',
        words: [{ text: 'segunda', startTime: 12.0, endTime: 0 }],
      },
      {
        id: 3,
        time: 14.5,
        text: 'tercera linea',
      },
    ]);

    const firstWords = normalized[0].words || [];
    expect((firstWords[0].endMs ?? 0) - (firstWords[0].startMs ?? 0)).toBeGreaterThanOrEqual(
      MIN_SYLLABLE_DURATION_MS
    );
    expect(firstWords[1].endMs).toBeLessThanOrEqual(12000);
    expect(normalized[0].endMs).toBeLessThanOrEqual(12000);

    const secondWords = normalized[1].words || [];
    expect(secondWords[0].endMs).toBe(14500);

    // Búsqueda binaria instantánea ante saltos rápidos / seek
    expect(findActiveLine(normalized, 5.0)).toBe(-1);
    expect(findActiveLine(normalized, 10.2)).toBe(0);
    expect(findActiveLine(normalized, 14.6)).toBe(2);
    expect(findActiveLine(normalized, 12.1)).toBe(1);
  });
});
