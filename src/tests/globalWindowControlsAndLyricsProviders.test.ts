import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ORDERED_LYRICS_PROVIDERS } from '../services/lyrics/lyricsSourceComparator';

const readSrc = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Proveedores de letras unificados globalmente (Liner -> Mochy)', () => {
  it('ORDERED_LYRICS_PROVIDERS expone los 13 proveedores canónicos incluyendo lossless y lyrics-ovh', () => {
    expect(ORDERED_LYRICS_PROVIDERS).toHaveLength(13);
    const ids = ORDERED_LYRICS_PROVIDERS.map((p) => p.id);
    expect(ids).toEqual([
      'amll',
      'betterlyrics',
      'unison',
      'lyricsplus',
      'simpmusic',
      'lrcred',
      'lrclib',
      'deezer',
      'netease',
      'qqmusic',
      'kugou',
      'lossless',
      'lyrics-ovh',
    ]);
  });

  it('LinerLyricsProviderMenu y MochyLyricsSourceMenu comparten ORDERED_LYRICS_PROVIDERS sin listas locales divergentes', () => {
    const linerMenu = readSrc('src/components/Liner/LinerLyricsProviderMenu.tsx');
    const mochyMenu = readSrc('src/components/Mochy/MochyLyricsSourceMenu.tsx');
    const useLyricsSrc = readSrc('src/hooks/useLyrics.ts');

    expect(linerMenu).toContain('ORDERED_LYRICS_PROVIDERS');
    expect(linerMenu).not.toContain('const ORDERED_PROVIDERS');
    expect(mochyMenu).toContain('ORDERED_LYRICS_PROVIDERS');
    expect(mochyMenu).not.toContain('const ORDERED_PROVIDERS');
    expect(mochyMenu).toContain('− retrasa · + adelanta');
    expect(mochyMenu).toContain('deviceDelaySec');
    expect(mochyMenu).toContain('preferredProvider');
    expect(mochyMenu).toContain('cand.lineCount');
    expect(mochyMenu).toContain("'Sílaba'");
    expect(mochyMenu).toContain("'Sin resultado'");
    expect(useLyricsSrc).toContain('ORDERED_LYRICS_PROVIDERS');
  });

  it('MochyFullPlayer y MochyRightPane conectan preferredProvider, resetToAutoProvider y deviceDelaySec', () => {
    const fullPlayer = readSrc('src/components/Mochy/MochyFullPlayer.tsx');
    const rightPane = readSrc('src/components/Mochy/MochyRightPane.tsx');

    for (const src of [fullPlayer, rightPane]) {
      expect(src).toContain('preferredProvider={preferredProvider}');
      expect(src).toContain('deviceDelaySec={deviceDelaySec}');
      expect(src).toContain('onResetAuto={resetToAutoProvider}');
      expect(src).toContain('lyricsOutputDelayService.getOffsetForDevice()');
      expect(src).not.toContain('saveLyricsProviderForTrack');
    }
  });
});

describe('Controles de ventana globales estilo Mochy (Liner + Mochy)', () => {
  it('MochyWindowControls está montado una sola vez en App.tsx y no duplicado en LiquidGlassShell.tsx', () => {
    const appSrc = readSrc('src/App.tsx');
    const lgShell = readSrc('src/shells/LiquidGlassShell.tsx');

    expect(appSrc).toContain('<MochyWindowControls />');
    expect(lgShell).not.toContain('MochyWindowControls');
  });

  it('MochyWindowControls observa data-liner-fullscreen y usa estilos globales en index.css', () => {
    const controlsSrc = readSrc('src/components/Mochy/MochyWindowControls.tsx');
    const indexCss = readSrc('src/index.css');

    expect(controlsSrc).toContain('hasFramelessWindowControls');
    expect(controlsSrc).toContain('data-liner-fullscreen');
    expect(controlsSrc).toContain('MutationObserver');
    expect(indexCss).toContain('.lg-window-drag-strip');
    expect(indexCss).toContain('.lg-window-controls');
    expect(indexCss).toContain(':root[data-ui-style="liner"][data-liner-theme="light"] .lg-window-controls');
  });

  it('las vistas superiores de Liner reservan espacio para los controles de ventana frameless', () => {
    for (const path of [
      'src/components/Liner/LinerStageView.tsx',
      'src/components/Liner/LinerRightDrawer.tsx',
      'src/components/Liner/LinerExploreView.tsx',
      'src/components/Liner/LinerCollectionView.tsx',
      'src/components/Liner/LinerSearchIsland.tsx',
    ]) {
      expect(readSrc(path)).toContain('hasFramelessWindowControls()');
    }
  });
});
