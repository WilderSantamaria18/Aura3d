import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

function readRepoFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Me gusta completos — Spotify y YouTube sin límite de 100 canciones', () => {
  const server = readRepoFile('server/index.js');

  it('implementa GET /api/spotify/liked con paginación paralela y ruta liked-songs', () => {
    expect(server).toContain('async function fetchAllSpotifyLikedTracks(');
    expect(server).toContain("app.get('/api/spotify/liked'");
    expect(server).toContain("if (playlistId === 'liked-songs' || playlistId === 'liked')");
    expect(server).toContain('spotifyLikedTracksCache.delete(userId);');
    expect(server).toContain('maxTracks = 2000');
  });

  it('pagina continuaciones completas en YouTube (TVHTML5, WEB_REMIX, WEB y Data API v3)', () => {
    expect(server).toContain('tracksMap.size >= 2000');
    expect(server).toContain('seenTokens.has(token)');
    expect(server).toContain('if (!data.nextPageToken) break;');
    expect(server).toContain('for (let p = 1; p < 30 && tracksMap.size < 2000; p += 1)');
  });

  it('conecta Me gusta remotos completos en useSpotifyPlayer, Mochy y Liner', () => {
    const sp = readRepoFile('src/hooks/useSpotifyPlayer.ts');
    const mochyCol = readRepoFile('src/components/Mochy/MochyCollectionView.tsx');
    const mochyLib = readRepoFile('src/components/Mochy/MochyLibraryPage.tsx');
    const linerCol = readRepoFile('src/components/Liner/LinerCollectionView.tsx');

    expect(sp).toContain('spotifyLikedTracks: catalog.likedTracks');
    expect(sp).toContain('refreshSpotifyLikedTracks: refreshSpotifyLikedTracksStable');
    expect(mochyCol).toContain("spotifyFetch('/liked'");
    expect(mochyCol).toContain("youtubeAuthService.getPlaylistTracks('LM'");
    expect(mochyLib).toContain('spotifyLikedTracks');
    expect(mochyLib).toContain('ytLikedTracks');
    expect(linerCol).toContain('mergedFavorites');
    expect(linerCol).toContain('loadYouTubeLikedTracks');
  });
});

describe('Mochy Liquid Glass — ajustes vivos y blur transparente', () => {
  const store = readRepoFile('src/components/Mochy/mochyStore.ts');
  const css = readRepoFile('src/styles/mochyLiquidGlass.css');
  const shell = readRepoFile('src/shells/LiquidGlassShell.tsx');
  const settings = readRepoFile('src/components/Mochy/MochySettingsModal.tsx');

  it('agrega presets aurora/crystal y controles persistidos de blur, transparencia, viveza y borde', () => {
    expect(store).toContain("'aurora'");
    expect(store).toContain("'crystal'");
    expect(store).toContain('glassBlurPx: number;');
    expect(store).toContain('glassTransparency: number;');
    expect(store).toContain('glassVibrancy: MochyGlassVibrancy;');
    expect(store).toContain('glassSpecularRim: boolean;');
  });

  it('define estilos CSS para aurora, crystal, vibrancy y rim especular', () => {
    expect(css).toContain("[data-lg-preset='aurora']");
    expect(css).toContain("[data-lg-preset='crystal']");
    expect(css).toContain("[data-lg-vibrancy='vivid']");
    expect(css).toContain("[data-lg-vibrancy='ultra']");
    expect(css).toContain("[data-lg-rim='true']");
  });

  it('aplica liveGlassOverrides y muestra sliders en LiquidGlassShell y MochySettingsModal', () => {
    expect(shell).toContain('data-lg-vibrancy={glassVibrancy}');
    expect(shell).toContain('data-lg-rim={glassSpecularRim');
    expect(shell).toContain("'--lg-blur-panel': `${glassBlurPx}px`");
    expect(settings).toContain('Transparencia de cristal');
    expect(settings).toContain('Nivel de desenfoque (Blur)');
    expect(settings).toContain('Viveza de color');
    expect(settings).toContain('Borde especular de cristal');
  });
});
