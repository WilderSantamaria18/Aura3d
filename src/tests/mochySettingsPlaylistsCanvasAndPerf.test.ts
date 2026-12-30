import { describe, expect, it, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => {
      mem.set(k, String(v));
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => {
      mem.clear();
    },
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() {
      return mem.size;
    },
  };
  if (typeof globalThis.localStorage === 'undefined') {
    Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true });
  }
  if (typeof globalThis.Audio === 'undefined') {
    class MockAudio {
      crossOrigin = '';
      preload = '';
      src = '';
      volume = 1;
      muted = false;
      currentTime = 0;
      duration = 0;
      paused = true;
      playbackRate = 1;
      addEventListener() {}
      removeEventListener() {}
      load() {}
      pause() {
        this.paused = true;
      }
      play() {
        this.paused = false;
        return Promise.resolve();
      }
    }
    Object.defineProperty(globalThis, 'Audio', { value: MockAudio, configurable: true });
  }
});

import { resolveCanvasProviderOrder, buildCanvasCacheKey } from '../../server/routes/canvasRoutes.js';
import { diversifyYouTubeRadioTracks } from '../../server/utils/recommendationAlgorithm.js';
import { StorageService } from '../services/storageService';
import { usePlayerStore } from '../stores/playerStore';
import { DEFAULT_GLASS_APPEARANCE, glassAppearanceService } from '../services/glassAppearanceService';
import { linerAccentService } from '../services/linerAccentService';

const readSrc = (relPath: string) => readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Ajustes de Mochy y accesos globales', () => {
  it('MochySettingsModal renderiza con portal, z-[120], fondo transparente y ErrorBoundary', () => {
    const src = readSrc('src/components/Mochy/MochySettingsModal.tsx');
    expect(src).toContain('createPortal(dialogContent, document.body)');
    expect(src).toContain('z-[120]');
    expect(src).toContain("backgroundColor: 'transparent'");
    expect(src).toContain('MochySettingsErrorBoundary');
    expect(src).toContain('useSpotifyPlayer({ subscribeCatalog: false })');
  });

  it('hay accesos directos a Ajustes de Mochy desde TopMiniBar, PlayerSheet, ProfileModal y atajo de teclado', () => {
    expect(readSrc('src/components/Mochy/MochyTopMiniBar.tsx')).toContain('setSettingsOpen(true)');
    expect(readSrc('src/components/Mochy/MochyPlayerSheet.tsx')).toContain('onOpenSettings');
    expect(readSrc('src/components/Mochy/MochyFullPlayer.tsx')).toContain('onOpenSettings=');
    expect(readSrc('src/components/Mochy/MochyProfileModal.tsx')).toContain('setSettingsOpen(true)');
    expect(readSrc('src/hooks/useKeyboardShortcuts.ts')).toContain('mochy.setSettingsOpen');
  });
});

describe('Recomendaciones de cola con historial (activado por defecto)', () => {
  it('useHistoryForQueueRecommendations arranca activado y es configurable', () => {
    expect(StorageService.getUseHistoryForQueueRecommendations()).toBe(true);
    expect(usePlayerStore.getState().useHistoryForQueueRecommendations).toBe(true);

    usePlayerStore.getState().setUseHistoryForQueueRecommendations(false);
    expect(usePlayerStore.getState().useHistoryForQueueRecommendations).toBe(false);
    usePlayerStore.getState().setUseHistoryForQueueRecommendations(true);
    expect(usePlayerStore.getState().useHistoryForQueueRecommendations).toBe(true);
  });

  it('diversifyYouTubeRadioTracks prioriza artistas afines del historial sin repetir recientes', () => {
    const tracks = [
      { youtubeId: 's1', title: 'Semilla', artist: 'Artista Base', duration: 200 },
      { youtubeId: 'r1', title: 'Reciente', artist: 'Favorito A', duration: 200 },
      { youtubeId: 'x1', title: 'Random 1', artist: 'Otro 1', duration: 200 },
      { youtubeId: 'x2', title: 'Random 2', artist: 'Otro 2', duration: 200 },
      { youtubeId: 'x3', title: 'Random 3', artist: 'Otro 3', duration: 200 },
      { youtubeId: 'x4', title: 'Random 4', artist: 'Otro 4', duration: 200 },
      { youtubeId: 't1', title: 'Afin 1', artist: 'Favorito A', duration: 200 },
      { youtubeId: 't2', title: 'Afin 2', artist: 'Favorito B', duration: 200 },
    ];
    const out = diversifyYouTubeRadioTracks({
      tracks,
      seedVideoId: 's1',
      excludeIds: new Set(['r1']),
      tasteArtistKeys: new Set(['favorito a', 'favorito b']),
      maxPerArtist: 2,
      limit: 6,
    });
    const ids = out.map((t) => t.youtubeId);
    expect(ids).not.toContain('s1');
    expect(ids).not.toContain('r1');
    expect(ids.slice(0, 2)).toContain('t1');
  });

  it('linerRadioService e infiniteRadioService envían tasteArtists al backend', () => {
    expect(readSrc('src/services/linerRadioService.ts')).toContain("params.set('tasteArtists'");
    expect(readSrc('src/services/infiniteRadioService.ts')).toContain("qs.set('tasteArtists'");
    expect(readSrc('server/index.js')).toContain('tasteArtistKeys: new Set(rawTasteArtists)');
  });
});

describe('Persistencia blindada de playlists en 3 capas', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('sanitizePlaylistForStorage limpia blob: y guarda con savePlaylist', () => {
    const clean = StorageService.sanitizePlaylistForStorage({
      id: 'pl_test',
      name: 'Mi Mix',
      createdAt: 1000,
      tracks: [
        {
          id: 't1',
          title: 'Song 1',
          artist: 'Artist 1',
          duration: 180,
          sourceType: 'local',
          url: 'blob:http://localhost/fake',
          addedAt: 1000,
        },
      ],
    });
    expect(clean.tracks[0].url).toBeUndefined();
    expect(clean.tracks[0].title).toBe('Song 1');
  });

  it('server/index.js expone GET/PUT /api/user/playlists en DATA_DIR', () => {
    const serverSrc = readSrc('server/index.js');
    expect(serverSrc).toContain("app.get('/api/user/playlists'");
    expect(serverSrc).toContain("app.put('/api/user/playlists'");
    expect(serverSrc).toContain('user-playlists.json');
  });
});

describe('Desinstalar app instalada desde Actualizaciones', () => {
  it('Electron y las vistas de Actualizaciones (Mochy y Liner) exponen aura:app-uninstall', () => {
    const mainCjs = readSrc('electron/main.cjs');
    const preloadCjs = readSrc('electron/preload.cjs');
    const mochySettings = readSrc('src/components/Mochy/MochySettingsModal.tsx');
    const linerSettings = readSrc('src/components/Liner/LinerSettingsModal.tsx');

    expect(mainCjs).toContain("ipcMain.handle('aura:app-uninstall-info'");
    expect(mainCjs).toContain("ipcMain.handle('aura:app-uninstall'");
    expect(preloadCjs).toContain('getUninstallInfo');
    expect(preloadCjs).toContain('uninstallApp');
    expect(mochySettings).toContain('Desinstalar aplicación');
    expect(linerSettings).toContain('Desinstalar aplicación');
  });
});

describe('Canvas en Liner — Solo Apple Music con toggle', () => {
  it('resolveCanvasProviderOrder("youtube", "apple-music-only") devuelve solo apple-music', () => {
    expect(resolveCanvasProviderOrder('youtube', 'apple-music-only')).toEqual(['apple-music']);
    expect(resolveCanvasProviderOrder('spotify', 'apple-music-only')).toEqual(['apple-music']);
    expect(
      buildCanvasCacheKey({
        platform: 'youtube',
        preferredSource: 'apple-music-only',
        artist: 'Artist',
        title: 'Title',
      })
    ).toContain('apple-music-only');
  });

  it('linerAccentService activa appleMusicCanvas por defecto y LinerStageView lo usa con apple-music-only', () => {
    expect(linerAccentService.get().appleMusicCanvas).toBe(true);
    linerAccentService.update({ appleMusicCanvas: false });
    expect(linerAccentService.get().appleMusicCanvas).toBe(false);
    linerAccentService.update({ appleMusicCanvas: true });

    const stageSrc = readSrc('src/components/Liner/LinerStageView.tsx');
    expect(stageSrc).toContain('forcedCanvasSource="apple-music-only"');
    expect(readSrc('src/components/Liner/LinerSettingsModal.tsx')).toContain(
      'Portadas animadas (Solo Apple Music)'
    );
  });
});

describe('Rendimiento siempre en Alto al iniciar', () => {
  it('arranca en high/quality y permite ajustarse en vivo durante la sesión', () => {
    expect(DEFAULT_GLASS_APPEARANCE.profile).toBe('quality');
    expect(glassAppearanceService.get().profile).toBe('quality');
    expect(usePlayerStore.getState().performanceTier).toBe('high');
    expect(usePlayerStore.getState().effectiveTier).toBe('high');

    usePlayerStore.getState().setPerformanceTier('medium');
    expect(usePlayerStore.getState().performanceTier).toBe('medium');
    expect(glassAppearanceService.get().profile).toBe('balanced');

    usePlayerStore.getState().setPerformanceTier('high');
    expect(usePlayerStore.getState().performanceTier).toBe('high');
    expect(glassAppearanceService.get().profile).toBe('quality');
  });
});
