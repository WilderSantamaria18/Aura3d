import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SPOTIFY_AI_DJ_URI, isSpotifyDjContext } from '../utils/spotifyRouting';

const readSrc = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Letras sílaba por sílaba en Mochy (paridad con Liner)', () => {
  it('MochyLyricsStage usa ActiveSyllableWaveLine para cualquier proveedor sincronizado en modo auto', () => {
    const src = readSrc('src/components/Mochy/MochyLyricsStage.tsx');
    expect(src).toContain("isActive && lyricsSyncMode !== 'line'");
    expect(src).not.toContain('Boolean(line.words && line.words.length > 0)');
    expect(src).toContain('<ActiveSyllableWaveLine');
  });
});

describe('Cola de Spotify con DJ Fabi en Mochy y Liner', () => {
  it('isSpotifyDjContext detecta DJ Fabi / DJ X y descarta playlists normales', () => {
    expect(isSpotifyDjContext(SPOTIFY_AI_DJ_URI, null)).toBe(true);
    expect(isSpotifyDjContext('spotify:playlist:37i9dQZF1EYkqdzj48dyYq', '')).toBe(true);
    expect(isSpotifyDjContext('', 'DJ Fabi')).toBe(true);
    expect(isSpotifyDjContext('', 'DJ Livi')).toBe(true);
    expect(isSpotifyDjContext('', 'DJ X')).toBe(true);
    expect(isSpotifyDjContext('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M', 'Today’s Top Hits')).toBe(false);
    expect(isSpotifyDjContext(null, null)).toBe(false);
  });

  it('server/index.js devuelve source: dj con únicamente la pista actual cuando el contexto es DJ Fabi', () => {
    const serverSrc = readSrc('server/index.js');
    expect(serverSrc).toContain('37i9dqzf1eykqdzj48dyyq');
    expect(serverSrc).toContain("source: 'dj'");
    expect(serverSrc).toContain('isDj: true');
  });

  it('useSpotifyPlayer no preserva colas anteriores ni llama advanceViaFallback en DJ Fabi', () => {
    const hookSrc = readSrc('src/hooks/useSpotifyPlayer.ts');
    expect(hookSrc).toContain("queueSource: 'dj'");
    expect(hookSrc).toContain('if (!isDjActive) {');
    expect(hookSrc).toContain('isSpotifyDjActive: isSpotifyDjContext(catalog.contextUri, catalog.contextName)');
  });

  it('Mochy y Liner muestran únicamente la canción actual y el aviso de DJ Fabi en la cola', () => {
    for (const file of [
      'src/components/Mochy/MochyRightPane.tsx',
      'src/components/Mochy/MochyFullPlayer.tsx',
      'src/components/Liner/LinerRightDrawer.tsx',
    ]) {
      expect(readSrc(file)).toContain('DJ Fabi está gestionando la cola en Spotify');
    }
  });
});
