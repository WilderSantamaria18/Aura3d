import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  isAppleMusicMediaUrl,
  resolveCanvasProviderOrder,
} from '../../server/routes/canvasRoutes.js';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Liner Search — aislamiento estricto de Spotify', () => {
  const src = readRepoFile('src/components/Liner/LinerSearchIsland.tsx');

  it('deriva isSpotifyPlatform sin caer a YouTube cuando isSpotifyConnected aún no está listo', () => {
    expect(src).toContain("activeMusicPlatform === 'spotify'");
    expect(src).toContain("currentTrack?.sourceType === 'spotify' && activeMusicPlatform !== 'youtube'");
    expect(src).not.toContain("const useSpotify = activeMusicPlatform === 'spotify' && isSpotifyConnected;");
  });

  it('limpia resultados y reinicia la pestaña videos al cambiar de plataforma', () => {
    expect(src).toContain("setActiveTab((prev) => (prev === 'videos' ? 'all' : prev));");
    expect(src).toContain('if (isSpotifyPlatform) {');
    expect(src).toContain('if (!isSpotifyConnected) {');
    expect(src).toContain('openAccountConnectModal();');
  });

  it('muestra indicador de plataforma y botón de cola en filas de Spotify', () => {
    expect(src).toContain("isSpotifyPlatform ? 'Spotify' : 'YouTube Music'");
    expect(src).toContain('handleQueueSp(item)');
  });
});

describe('Mochy — apariencia, intensidad, acento personalizado y cambio a Liner', () => {
  const css = readRepoFile('src/styles/mochyLiquidGlass.css');
  const shell = readRepoFile('src/shells/LiquidGlassShell.tsx');
  const settings = readRepoFile('src/components/Mochy/MochySettingsModal.tsx');
  const rail = readRepoFile('src/components/Mochy/MochySidebarRail.tsx');
  const topBar = readRepoFile('src/components/Mochy/MochyTopMiniBar.tsx');

  it('preserva el color RGB del preset cuando cambia la intensidad', () => {
    expect(css).toContain('--lg-panel-rgb: 16, 17, 21;');
    expect(css).toContain('--lg-panel-rgb: 12, 18, 30;');
    expect(css).toContain('--lg-panel-rgb: 24, 25, 30;');
    expect(css).toContain('--lg-panel-bg: rgba(var(--lg-panel-rgb), var(--lg-panel-alpha));');
    expect(css).toMatch(/\[data-lg-intensity='subtle'\]:not\(\[data-lg-preset='solid'\]\)\s*\{\s*--lg-panel-alpha:\s*0\.84;/);
    expect(css).toMatch(/\[data-lg-intensity='deep'\]:not\(\[data-lg-preset='solid'\]\)\s*\{\s*--lg-panel-alpha:\s*0\.50;/);
  });

  it('propaga --lg-accent y data-lg-accent-mode en shell y modal portaleado', () => {
    expect(css).toContain(".mochy-lg-root[data-lg-accent-mode='custom'] .lg-pill-active");
    expect(shell).toContain("data-lg-accent-mode={accentMode}");
    expect(shell).toContain("'--lg-accent-rgb'");
    expect(settings).toContain('data-lg-blur={blurEnabled');
    expect(settings).toContain('data-lg-animations={animationsEnabled');
    expect(settings).toContain('data-lg-accent-mode={accentMode}');
    expect(settings).toContain("bg-[var(--lg-accent,#e4e4e7)]");
  });

  it('cierra modales al cambiar de Mochy a Liner y añade acceso rápido en TopMiniBar', () => {
    expect(rail).toContain("<span>Mochy</span>");
    expect(rail).toContain("<span>Liner</span>");
    expect(rail).toContain("st.setSettingsOpen(false);");
    expect(rail).toContain("st.setFullPlayerOpen(false);");
    expect(settings).toContain('setFullPlayerOpen(false);');
    expect(topBar).toContain('Cambiar a Liner');
    expect(topBar).toContain("glassAppearanceService.update({ uiStyle: 'liner' })");
  });
});

describe('Apple Music Canvas en Liner — validación estricta CDN', () => {
  it('restringe apple-music-only y spotify exclusivamente a apple-music', () => {
    expect(resolveCanvasProviderOrder('youtube', 'apple-music-only')).toEqual(['apple-music']);
    expect(resolveCanvasProviderOrder('spotify', 'auto')).toEqual(['apple-music']);
    expect(resolveCanvasProviderOrder('spotify', 'spotify-canvas')).toEqual(['apple-music']);
  });

  it('isAppleMusicMediaUrl acepta únicamente CDNs oficiales de Apple Music', () => {
    expect(
      isAppleMusicMediaUrl(
        'https://mvod.itunes.apple.com/itunes-assets/HLSMusic126/v4/aa/bb/cc/P359476169_default.m3u8'
      )
    ).toBe(true);
    expect(isAppleMusicMediaUrl('https://is1-ssl.mzstatic.com/video/example.mp4')).toBe(true);
    expect(isAppleMusicMediaUrl('https://canvaz.scdn.co/upload/artist/video.mp4')).toBe(false);
    expect(isAppleMusicMediaUrl('https://resources.tidal.com/videos/1/2/3/4/5/1280x1280.mp4')).toBe(false);
    expect(isAppleMusicMediaUrl('https://example.com/fake.m3u8')).toBe(false);
  });

  it('canvasRoutes extrae m3u8 oficial de music.apple.com y filtra trickPlay', () => {
    const src = readRepoFile('server/routes/canvasRoutes.js');
    expect(src).toContain('extractAppleMusicCanvasFromAlbumPage');
    expect(src).toContain('queryBoiduAppleMusicOnly');
    expect(src).toContain('/trickplay|_iframes/i.test(uri)');
  });

  it('MochyAnimatedCover inicia reproducción en onCanPlay sin crossOrigin bloqueante', () => {
    const src = readRepoFile('src/components/Mochy/MochyAnimatedCover.tsx');
    expect(src).not.toContain('crossOrigin="anonymous"');
    expect(src).toContain('e.currentTarget.play().catch');
  });
});
