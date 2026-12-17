import { describe, it, expect, beforeEach } from 'vitest';
import {
  compareSemver,
  isNewerVersion,
  parseReleaseNotes,
  selectPlatformReleaseAssets,
} from '../services/appUpdaterService';
import { glassAppearanceService } from '../services/glassAppearanceService';
import { getVizSchema } from '../config/vizControls';
import { backgroundPowerService } from '../services/backgroundPowerService';
import {
  buildSessionSnapshotFromState,
  sessionRestoreService,
} from '../services/sessionRestoreService';
import { selectEvictionsForBudget } from '../services/cacheBudgetService';
import { getAppVersion, isDesktopApp } from '../services/desktopBridge';
import type { Track } from '../types/audio';

const sampleYtTrack: Track = {
  id: 'yt_abc12345678',
  youtubeId: 'abc12345678',
  title: 'Midnight City',
  artist: 'M83',
  duration: 243,
  sourceType: 'youtube',
  addedAt: 1,
};

describe('appUpdaterService — Comparación Semver OTA', () => {
  it('compara versiones estándar, prefijo v y canales prerelease (beta vs estable)', () => {
    expect(compareSemver('1.0.1', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('v2.0.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareSemver('1.1.0', '1.1.0-beta.1')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0);
    expect(isNewerVersion('1.2.0', '1.1.9')).toBe(true);
    expect(isNewerVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isNewerVersion('0.9.5', '1.0.0')).toBe(false);
  });

  it('aísla estrictamente instaladores de Windows vs Linux sin mezclarlos', () => {
    const mixedAssets = [
      { name: 'Aura3D-Studio-1.0.16-linux-amd64.deb', browser_download_url: 'https://gh/app.deb', size: 100 },
      { name: 'Aura3D-Studio-1.0.16-linux-x86_64.AppImage', browser_download_url: 'https://gh/app.AppImage', size: 110 },
      { name: 'Aura3D-Studio-1.0.16-win-x64.exe', browser_download_url: 'https://gh/app.exe', size: 120 },
      { name: 'Aura3D-Studio-1.0.16-win-x64.zip', browser_download_url: 'https://gh/app-win.zip', size: 115 },
    ];

    const win = selectPlatformReleaseAssets(mixedAssets, 'windows');
    expect(win.primary?.name).toBe('Aura3D-Studio-1.0.16-win-x64.exe');
    expect(win.alternate?.name).toBe('Aura3D-Studio-1.0.16-win-x64.zip');

    const lin = selectPlatformReleaseAssets(mixedAssets, 'linux');
    expect(lin.primary?.name).toBe('Aura3D-Studio-1.0.16-linux-x86_64.AppImage');
    expect(lin.alternate?.name).toBe('Aura3D-Studio-1.0.16-linux-amd64.deb');

    // Si un release solo tiene archivos de Linux, Windows devuelve null (jamás descarga .AppImage)
    const linuxOnly = mixedAssets.slice(0, 2);
    expect(selectPlatformReleaseAssets(linuxOnly, 'windows').primary).toBeNull();
  });

  it('parsea notas de GitHub Releases en viñetas limpias y fallback cuando viene vacío', () => {
    const parsed = parseReleaseNotes(
      `## What's Changed\n- **Liquid Glass**: difuminado por defecto\n- Video sin lag al cambiar a Cover Flow\nFull Changelog: https://example.com`,
      '1.0.18'
    );
    expect(parsed.items).toEqual([
      'Liquid Glass: difuminado por defecto',
      'Video sin lag al cambiar a Cover Flow',
    ]);
    expect(parsed.summary).toBe('Liquid Glass: difuminado por defecto');

    const empty = parseReleaseNotes('', '1.0.18');
    expect(empty.items.length).toBe(1);
    expect(empty.items[0]).toContain('v1.0.18');

    // Notas entregadas como HTML por electron-updater (GitHub Releases feed) -> texto limpio sin etiquetas
    const htmlParsed = parseReleaseNotes(
      `<h2>What&#39;s Changed</h2><ul><li><strong>Seek mejorado</strong>: adelantar y retroceder en YouTube &amp; Spotify</li><li>Colores reales al pasar a la siguiente pista</li></ul><p>Full Changelog: <a href="https://example.com">v1.0.26...v1.0.27</a></p>`,
      '1.0.27'
    );
    expect(htmlParsed.items).toEqual([
      'Seek mejorado: adelantar y retroceder en YouTube & Spotify',
      'Colores reales al pasar a la siguiente pista',
    ]);
    expect(htmlParsed.summary).not.toContain('<');
    expect(htmlParsed.summary).not.toContain('&amp;');
  });
});

describe('glassAppearanceService y presets de Letras Líquidas', () => {
  it('activa Cromo Líquido en perfil Calidad, permite Bisel Dispersivo y expone 7 presets de escena en Letras Líquidas', () => {
    const quality = glassAppearanceService.setProfile('quality');
    expect(quality.rainbowEdge).toBe(true);
    const caustic = glassAppearanceService.update({ causticBevel: true });
    expect(caustic.causticBevel).toBe(true);
    const perf = glassAppearanceService.setProfile('performance');
    expect(perf.rainbowEdge).toBe(false);
    glassAppearanceService.reset();

    const lyricsSchema = getVizSchema('lyrics_stage');
    expect(lyricsSchema).not.toBeNull();
    expect(lyricsSchema?.presets.length).toBe(7);
    expect(lyricsSchema?.presets.some((p) => p.id === 'obsidian_caustic')).toBe(true);
  });
});

describe('backgroundPowerService — Suspensión GPU en segundo plano', () => {
  it('notifica correctamente al minimizar/restaurar la ventana', () => {
    const events: boolean[] = [];
    const unsub = backgroundPowerService.subscribe((s) => events.push(s));
    backgroundPowerService.setSuspendedForTest(true);
    expect(backgroundPowerService.isSuspended()).toBe(true);
    backgroundPowerService.setSuspendedForTest(false);
    expect(backgroundPowerService.isSuspended()).toBe(false);
    unsub();
    expect(events).toEqual([true, false]);
  });
});

describe('sessionRestoreService — Restauración exacta tras actualización/cierre', () => {
  beforeEach(() => {
    sessionRestoreService.clear();
  });

  it('construye snapshots válidos para YouTube/Spotify y omite fuentes efímeras (mic/local)', () => {
    const valid = buildSessionSnapshotFromState({
      activeMusicPlatform: 'youtube',
      currentTrack: sampleYtTrack,
      currentTime: 84.7,
      duration: 243,
      volume: 0.72,
    });
    expect(valid).not.toBeNull();
    expect(valid?.platform).toBe('youtube');
    expect(valid?.currentTime).toBe(84);

    const ephemeral = buildSessionSnapshotFromState({
      activeMusicPlatform: 'youtube',
      currentTrack: { ...sampleYtTrack, sourceType: 'mic', youtubeId: undefined },
      currentTime: 10,
      duration: 0,
      volume: 0.8,
    });
    expect(ephemeral).toBeNull();
  });
});

describe('cacheBudgetService — Purga LRU por cuota de disco', () => {
  it('selecciona primero las pistas más antiguas hasta volver por debajo del límite', () => {
    const tracks = [
      { id: 'newest', sizeBytes: 400, savedAt: 300 },
      { id: 'oldest', sizeBytes: 350, savedAt: 100 },
      { id: 'middle', sizeBytes: 300, savedAt: 200 },
    ];
    // Total = 1050, presupuesto = 600 -> debe purgar oldest (350) y middle (300) para quedar en 400
    expect(selectEvictionsForBudget(tracks, 600)).toEqual(['oldest', 'middle']);
    // Si ya está dentro del límite, no purga nada
    expect(selectEvictionsForBudget(tracks, 2000)).toEqual([]);
  });
});

describe('desktopBridge — Detección de entorno seguro', () => {
  it('degrada limpiamente fuera de Electron y devuelve versión válida', () => {
    expect(isDesktopApp()).toBe(false);
    expect(typeof getAppVersion()).toBe('string');
    expect(getAppVersion().length).toBeGreaterThan(0);
  });
});
