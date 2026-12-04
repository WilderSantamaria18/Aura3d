import { describe, it, expect, beforeEach } from 'vitest';
import type { Track } from '../types/audio';
import {
  buildCustomSyncTrackMeta,
  buildTapTargets,
  carryTimings,
  createDraft,
  deleteCustomSync,
  draftToEnhancedLyrics,
  draftToLrc,
  getCustomSyncForTrack,
  isDraftFullySynced,
  listCustomSyncs,
  lrcToDraft,
  parseImportedCustomSyncJson,
  parsePlainText,
  saveCustomSync,
  tokenizeWords,
  type EditorLineLyric,
} from '../services/lyrics/customSync';

const memoryStorage = new Map<string, string>();
const localStorageMock = {
  getItem: (k: string) => (memoryStorage.has(k) ? memoryStorage.get(k)! : null),
  setItem: (k: string, v: string) => {
    memoryStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memoryStorage.delete(k);
  },
  clear: () => memoryStorage.clear(),
  key: (i: number) => Array.from(memoryStorage.keys())[i] ?? null,
  get length() {
    return memoryStorage.size;
  },
};

Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  writable: true,
});

const ytTrack: Track = {
  id: 'yt_abc12345678',
  youtubeId: 'abc12345678',
  title: 'Bad Bunny - Un Preview (Official Video)',
  artist: 'CanalFan',
  duration: 175,
  sourceType: 'youtube',
  addedAt: 1000,
};

describe('customSync · creación y sincronización manual de letras (Liquid-Lyrics)', () => {
  beforeEach(() => {
    memoryStorage.clear();
  });

  it('tokeniza texto latino y CJK correctamente', () => {
    expect(tokenizeWords('Hola mundo cruel')).toEqual(['Hola', 'mundo', 'cruel']);
    expect(tokenizeWords('夜に駆ける run')).toEqual(['夜', 'に', '駆', 'け', 'る', 'run']);
  });

  it('parsea texto plano con #interlude y conserva marcas de tiempo con carryTimings', () => {
    const initial = parsePlainText('Primer verso\n#interlude\nSegundo verso');
    expect(initial).toHaveLength(3);
    expect(initial[1].kind).toBe('interlude');
    initial[0].start = 4200;
    initial[1].start = 8500;
    initial[2].start = 12300;

    const edited = parsePlainText('Primer verso\nVerso nuevo\n#interlude\nSegundo verso');
    const carried = carryTimings(initial, edited);
    expect(carried[0].start).toBe(4200);
    expect(carried[1].start).toBeNull();
    expect(carried[2].kind).toBe('interlude');
    expect(carried[2].start).toBe(8500);
    expect(carried[3].start).toBe(12300);
  });

  it('compila modo Bloque (línea) y modo Karaoke (palabra) a EnhancedLyricsData', () => {
    const meta = buildCustomSyncTrackMeta(ytTrack);
    const wordDraft = createDraft(meta, 'word');
    wordDraft.lines = parsePlainText('Hola mundo');
    const line = wordDraft.lines[0] as EditorLineLyric;
    line.start = 1000;
    line.end = 2600;
    line.tokens[0].start = 1000;
    line.tokens[1].start = 1800;

    expect(isDraftFullySynced(wordDraft)).toBe(true);
    expect(buildTapTargets(wordDraft)).toHaveLength(3); // 2 palabras + lineEnd

    const enhanced = draftToEnhancedLyrics(wordDraft);
    expect(enhanced.synced).toBe(true);
    expect(enhanced.isWordSynced).toBe(true);
    expect(enhanced.lines).toHaveLength(1);
    expect(enhanced.lines[0].words).toEqual([
      { text: 'Hola', startTime: 1, endTime: 1.8 },
      { text: 'mundo', startTime: 1.8, endTime: 2.6 },
    ]);
  });

  it('exporta e importa archivos .LRC (estándar y palabra por palabra) y JSON de Liquid-Lyrics', () => {
    const meta = buildCustomSyncTrackMeta(ytTrack);
    const draft = createDraft(meta, 'word');
    draft.credit = 'Wilder';
    draft.lines = parsePlainText('Bajo la luna');
    const line = draft.lines[0] as EditorLineLyric;
    line.start = 5250;
    line.end = 7400;
    line.tokens[0].start = 5250;
    line.tokens[1].start = 6000;
    line.tokens[2].start = 6650;

    const lrc = draftToLrc(draft);
    expect(lrc).toContain('[00:05.25] <00:05.25>Bajo <00:06.00>la <00:06.65>luna');

    const reimported = lrcToDraft(lrc, meta);
    expect(reimported).not.toBeNull();
    expect(reimported?.mode).toBe('word');
    const firstLine = reimported?.lines[0] as EditorLineLyric | undefined;
    expect(firstLine?.tokens).toHaveLength(3);

    const liquidJson = JSON.stringify({
      version: 1,
      durationMs: 175000,
      draft: {
        mode: 'line',
        credit: 'Comunidad',
        lines: [{ kind: 'lyric', text: 'verso importado', start: 3000, end: null }],
        endMs: 9000,
      },
    });
    const fromJson = parseImportedCustomSyncJson(liquidJson, meta);
    expect(fromJson.lines).toHaveLength(1);
    expect(fromJson.lines[0].start).toBe(3000);
    expect(fromJson.credit).toBe('Comunidad');
  });

  it('persiste y recupera letras entre YouTube y Spotify por metadatos normalizados', () => {
    const meta = buildCustomSyncTrackMeta(ytTrack);
    const draft = createDraft(meta, 'line');
    draft.credit = 'Aura';
    draft.lines = parsePlainText('primer verso\nsegundo verso');
    draft.lines[0].start = 2000;
    draft.lines[1].start = 6000;

    const stored = saveCustomSync(draft);
    expect(stored.lyrics.lines[0].text).toBe('Primer verso'); // capitalización automática
    expect(listCustomSyncs()).toHaveLength(1);

    // Misma pista en YouTube
    expect(getCustomSyncForTrack(ytTrack)?.lyrics.lines).toHaveLength(2);

    // Misma canción reproduciéndose desde Spotify
    const spotifySameSong: Track = {
      id: 'spotify:track:999',
      spotifyUri: 'spotify:track:999',
      title: 'Un Preview',
      artist: 'Bad Bunny',
      duration: 175,
      sourceType: 'spotify',
      addedAt: 2000,
    };
    const crossMatch = getCustomSyncForTrack(spotifySameSong);
    expect(crossMatch?.credit).toBe('Aura');
    expect(crossMatch?.lyrics.lines).toHaveLength(2);

    deleteCustomSync(stored.trackKey);
    expect(getCustomSyncForTrack(ytTrack)).toBeNull();
    expect(listCustomSyncs()).toHaveLength(0);
  });
});
