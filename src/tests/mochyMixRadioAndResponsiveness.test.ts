import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Mochy — Mixear (YouTube) e Iniciar radio (Spotify)', () => {
  it('mochyMixRadioService enruta YouTube a fetchSimilarTracksForSeed y Spotify a /next-candidates', () => {
    const svc = readRepoFile('src/services/mochyMixRadioService.ts');
    expect(svc).toContain('export async function startMochyMixOrRadio');
    expect(svc).toContain('fetchSimilarTracksForSeed');
    expect(svc).toContain('/next-candidates?');
    expect(svc).toContain('const out: Track[] = [track];');
  });

  it('muestra Mixear / Iniciar radio en MochyPlayerSheet, MochyFullPlayer, MochyTopMiniBar y MochyRightPane', () => {
    for (const rel of [
      'src/components/Mochy/MochyPlayerSheet.tsx',
      'src/components/Mochy/MochyTopMiniBar.tsx',
      'src/components/Mochy/MochyRightPane.tsx',
    ]) {
      const src = readRepoFile(rel);
      expect(src).toContain('Iniciar radio');
      expect(src).toContain('Mixear');
    }
    const fp = readRepoFile('src/components/Mochy/MochyFullPlayer.tsx');
    expect(fp).toContain('handleStartMixOrRadio');
    expect(fp).toContain('onStartMixOrRadio=');
  });
});

describe('Mochy — Responsividad proporcional de bordes y componentes', () => {
  it('usa padding y gaps fluidos con clamp() y auto-colapso de sidebar en < 1080px', () => {
    const shell = readRepoFile('src/shells/LiquidGlassShell.tsx');
    const rail = readRepoFile('src/components/Mochy/MochySidebarRail.tsx');
    const pane = readRepoFile('src/components/Mochy/MochyRightPane.tsx');
    const topBar = readRepoFile('src/components/Mochy/MochyTopMiniBar.tsx');
    const home = readRepoFile('src/components/Mochy/MochyHomePage.tsx');
    const lib = readRepoFile('src/components/Mochy/MochyLibraryPage.tsx');
    const col = readRepoFile('src/components/Mochy/MochyCollectionView.tsx');

    expect(shell).toContain('p-[clamp(6px,0.75vw,12px)]');
    expect(shell).toContain('gap-[clamp(6px,0.75vw,12px)]');
    expect(shell).toContain('w < 1080');
    expect(shell).toContain('setSidebarExpanded(false)');
    expect(rail).toContain("clamp(188px, 15.5vw, 224px)");
    expect(pane).toContain('w-[clamp(268px,24vw,344px)]');
    expect(topBar).toContain('max-w-[clamp(280px,42vw,452px)]');
    expect(home).toContain('px-[clamp(16px,2.2vw,32px)]');
    expect(lib).toContain('px-[clamp(16px,2.2vw,32px)]');
    expect(col).toContain('px-[clamp(16px,2.2vw,32px)]');
  });
});
