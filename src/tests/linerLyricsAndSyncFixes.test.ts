import { describe, expect, it, beforeEach, vi } from 'vitest';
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

import { parseEnhancedLRC, parseLRC } from '../services/lyrics/lyricsParsing';
import {
  feedPlaybackClock,
  getLiveIframeMediaTime,
  registerLiveTimeProvider,
  resetIframeSmoothAnchor,
} from '../services/playbackClock';
import { getLyricTime } from '../hooks/useLyricSync';
import { lyricsOutputDelayService } from '../services/lyricsOutputDelayService';
import { lyricsCacheStore } from '../services/lyrics/lyricsCacheStore';
import { raceLyricsProviders } from '../services/lyrics/lyricsRaceEngine';
import { usePlayerStore } from '../stores/playerStore';
import {
  computeProgressiveLyricStyle,
  isDuplicateInterludeLine,
  shouldShowLeadingInterlude,
  shouldShowTrailingInterlude,
} from '../components/Lyrics/SyllableWaveLine';

describe('Parseo LRC / Enhanced LRC robusto', () => {
  it('acepta minutos de 1 dígito y separador ":" en timestamps de línea y palabra', () => {
    const lineParsed = parseLRC('[0:12.50]Verso uno\n[1:05:250]Verso dos');
    expect(lineParsed.synced).toBe(true);
    expect(lineParsed.lines).toHaveLength(2);
    expect(lineParsed.lines[0].time).toBeCloseTo(12.5, 2);
    expect(lineParsed.lines[1].time).toBeCloseTo(65.25, 2);

    const enhanced = parseEnhancedLRC('[0:04.00]<0:04.00>Ho<0:04.20>la <0:04.50>mundo');
    expect(enhanced.synced).toBe(true);
    expect(enhanced.isWordSynced).toBe(true);
    expect(enhanced.lines[0].time).toBeCloseTo(4.0, 2);
    expect(enhanced.lines[0].words?.length).toBe(3);
  });
});

describe('Sincronía exacta: lyricsOffset + lyricsOutputDelayService + iframe smoothing', () => {
  beforeEach(() => {
    lyricsOutputDelayService.setActiveDeviceKey('default', 'Salida predeterminada');
    lyricsOutputDelayService.saveOffsetForDevice(0, 'default');
    usePlayerStore.setState({
      currentTrack: {
        id: 'local_sync',
        title: 'Sync Test',
        artist: 'Artist',
        duration: 180,
        sourceType: 'local',
      },
      lyricsOffset: 0,
      isSpotifyConnected: false,
      isSpotifyYouTubeFallback: false,
    });
    feedPlaybackClock(20.0, false, true);
  });

  it('suma lyricsOffset y el delay del dispositivo de salida activo', () => {
    lyricsOutputDelayService.saveOffsetForDevice(0.3, 'default');
    usePlayerStore.setState({ lyricsOffset: -0.1 });
    expect(getLyricTime()).toBeCloseTo(20.2, 2);
  });

  it('micro-interpola getLiveIframeMediaTime() hasta 260ms y se reinicia al pausar o cambiar', () => {
    resetIframeSmoothAnchor();
    let sample = { active: true, playing: true, time: 10.0 };
    const unregister = registerLiveTimeProvider(() => sample);
    try {
      expect(getLiveIframeMediaTime(1000).time).toBeCloseTo(10.0, 3);
      expect(getLiveIframeMediaTime(1150).time).toBeCloseTo(10.15, 3);
      // Tope máximo de extrapolación: 260ms
      expect(getLiveIframeMediaTime(2000).time).toBeCloseTo(10.26, 3);

      // Nueva muestra del iframe reinicia el ancla
      sample = { active: true, playing: true, time: 10.5 };
      expect(getLiveIframeMediaTime(2010).time).toBeCloseTo(10.5, 3);

      // En pausa no extrapola
      sample = { active: true, playing: false, time: 10.5 };
      expect(getLiveIframeMediaTime(2500).time).toBeCloseTo(10.5, 3);
    } finally {
      unregister();
      resetIframeSmoothAnchor();
    }
  });
});

describe('Proveedores aislados, timedOut sin veneno de caché y clearNegative()', () => {
  beforeEach(() => {
    lyricsCacheStore.clear();
  });

  it('no llama a lrclib.net cuando el usuario seleccionó explícitamente otro proveedor', async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      return new Response(
        JSON.stringify({
          syncedLyrics: '[00:05.00] Desde KuGou',
          plainLyrics: null,
          source: 'kugou-krc',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await raceLyricsProviders(
      {
        title: 'Mi Cancion',
        artist: 'Mi Artista',
        preferredProvider: 'kugou',
        includeBackend: true,
        forceRefresh: true,
      },
      { fetchImpl: fetchMock, backendUrl: 'http://127.0.0.1:4000' }
    );

    expect(res.found).toBe(true);
    expect(res.winner?.source).toBe('KuGou');
    expect(calledUrls.some((u) => u.includes('lrclib.net'))).toBe(false);
    expect(calledUrls.some((u) => u.includes('provider=kugou'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('refresh=1'))).toBe(true);
  });

  it('cuando el backend responde timedOut=true, allNotFound es false para no envenenar caché negativa', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/lyrics/lossless')) {
        return new Response(
          JSON.stringify({ syncedLyrics: null, plainLyrics: null, source: 'none', timedOut: true }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await raceLyricsProviders(
      {
        title: 'Cancion Lenta',
        artist: 'Artista X',
        preferredProvider: 'kugou',
        includeBackend: true,
      },
      { fetchImpl: fetchMock, backendUrl: 'http://127.0.0.1:4000' }
    );

    expect(res.found).toBe(false);
    expect(res.allNotFound).toBe(false);
  });

  it('lyricsCacheStore.clearNegative() elimina entradas negativas sin borrar las positivas', () => {
    lyricsCacheStore.setNegative('yt_neg', 'art::neg');
    lyricsCacheStore.set('yt_pos', 'art::pos', {
      synced: true,
      isWordSynced: false,
      source: 'api',
      lines: [{ time: 1, text: 'Ok' }],
    }, 'LRCLIB');

    expect(lyricsCacheStore.getSync('yt_neg', 'art::neg')?.hit).toBe('negative');
    lyricsCacheStore.clearNegative('yt_neg', 'art::neg');
    expect(lyricsCacheStore.getSync('yt_neg', 'art::neg')).toBeNull();
    expect(lyricsCacheStore.getSync('yt_pos', 'art::pos')?.hit).toBe('positive');
  });
});

describe('Integración UI de LinerStageView y LinerLyricsProviderMenu', () => {
  const stageSrc = readFileSync(
    resolve(process.cwd(), 'src/components/Liner/LinerStageView.tsx'),
    'utf8'
  );
  const menuSrc = readFileSync(
    resolve(process.cwd(), 'src/components/Liner/LinerLyricsProviderMenu.tsx'),
    'utf8'
  );

  it('usa menú interactivo de proveedores, tooltips correctos de desfase y transiciones 60fps', () => {
    expect(stageSrc).toContain('<LinerLyricsProviderMenu');
    expect(stageSrc).toContain('title="Retrasar letra -0.1s"');
    expect(stageSrc).toContain('title="Adelantar letra +0.1s"');
    expect(stageSrc).toContain('<ActiveSyllableWaveLine');
    expect(stageSrc).toContain('<InterludeDots');
    expect(stageSrc).toContain('SCROLL_FOLLOW_TAU_SEC');
    expect(stageSrc).toContain('HANDS_OFF_MS');
    expect(stageSrc).toContain('Proveedores');
    expect(menuSrc).toContain('− retrasa · + adelanta');
    expect(menuSrc).toContain('Automático (mejor fuente)');
  });
});

describe('Interludios únicos y difuminado progresivo estilo Mochy', () => {
  it('jamás renderiza dos bloques consecutivos de 3 puntitos', () => {
    const linesWithDup = [
      { time: 6.0, text: '• • •' },
      { time: 8.0, text: '' },
      { time: 12.0, text: 'Verso normal' },
      { time: 25.0, text: '♪' },
      { time: 36.0, text: 'Siguiente verso' },
    ];
    expect(shouldShowLeadingInterlude(linesWithDup, true, -1)).toBe(false);
    expect(isDuplicateInterludeLine(linesWithDup, 0)).toBe(false);
    expect(isDuplicateInterludeLine(linesWithDup, 1)).toBe(true);
    expect(isDuplicateInterludeLine(linesWithDup, 2)).toBe(false);
    expect(shouldShowTrailingInterlude(linesWithDup[2], linesWithDup[3], true)).toBe(false);
    expect(shouldShowTrailingInterlude(linesWithDup[3], linesWithDup[4], true)).toBe(false);

    const linesWithIntroGap = [
      { time: 8.0, text: 'Inicio vocal' },
      { time: 22.0, text: 'Segundo verso' },
    ];
    expect(shouldShowLeadingInterlude(linesWithIntroGap, true, -1)).toBe(true);
    expect(shouldShowTrailingInterlude(linesWithIntroGap[0], linesWithIntroGap[1], true)).toBe(true);
  });

  it('aplica blur estrictamente progresivo por distancia y 0 al hacer scroll manual (handsOff)', () => {
    const s0 = computeProgressiveLyricStyle(4, 4, { isSynced: true, handsOff: false });
    const s1 = computeProgressiveLyricStyle(5, 4, { isSynced: true, handsOff: false });
    const s2 = computeProgressiveLyricStyle(6, 4, { isSynced: true, handsOff: false });
    const s3 = computeProgressiveLyricStyle(7, 4, { isSynced: true, handsOff: false });
    const s4 = computeProgressiveLyricStyle(8, 4, { isSynced: true, handsOff: false });
    expect(s0.blurPx).toBe(0);
    expect(s0.opacity).toBe(1);
    expect(s1.blurPx).toBeGreaterThan(s0.blurPx);
    expect(s2.blurPx).toBeGreaterThan(s1.blurPx);
    expect(s3.blurPx).toBeGreaterThan(s2.blurPx);
    expect(s4.blurPx).toBeGreaterThan(s3.blurPx);

    const manual = computeProgressiveLyricStyle(8, 4, { isSynced: true, handsOff: true });
    expect(manual.blurPx).toBe(0);
  });
});
