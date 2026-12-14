import { describe, it, expect, beforeEach } from 'vitest';
import { streamingPrefsService } from '../services/streamingPrefsService';
import { YouTubeSeekGuard } from '../services/playback/youtubeSeekGuard';

describe('streamingPrefsService — Calidad de video YouTube (Más alta / Medio / Ahorro)', () => {
  beforeEach(() => {
    streamingPrefsService.setQualityMode('high');
  });

  it('devuelve resoluciones máximas (4K/1440p/1080p) en modo Más alta', () => {
    streamingPrefsService.setQualityMode('high');
    const pref = streamingPrefsService.getYouTubeQualityPreference(true);
    expect(pref.mode).toBe('high');
    expect(pref.preferredOrder).toContain('hd2160');
    expect(pref.preferredOrder).toContain('hd1080');
    expect(pref.fallback).toBe('hd1080');
  });

  it('devuelve calidad equilibrada (720p/480p) en modo Medio y migra "auto" a "medium"', () => {
    streamingPrefsService.setQualityMode('auto');
    expect(streamingPrefsService.get().qualityMode).toBe('medium');

    const pref = streamingPrefsService.getYouTubeQualityPreference(true);
    expect(pref.mode).toBe('medium');
    expect(pref.preferredOrder[0]).toBe('hd720');
    expect(pref.preferredOrder).toContain('medium');
  });

  it('devuelve niveles ligeros (240p/360p) en modo Ahorro de datos', () => {
    streamingPrefsService.setQualityMode('saver');
    const videoPref = streamingPrefsService.getYouTubeQualityPreference(true);
    const audioPref = streamingPrefsService.getYouTubeQualityPreference(false);
    expect(videoPref.mode).toBe('saver');
    expect(videoPref.preferredOrder[0]).toBe('small');
    expect(audioPref.fallback).toBe('tiny');
  });
});

describe('YouTubeSeekGuard — adelantar y atrasar sin rebote', () => {
  it('mantiene el seek pendiente antes de onReady y bloquea lecturas viejas tras el salto', () => {
    const guard = new YouTubeSeekGuard();
    const pending = guard.requestSeek(75, false, 1000);
    expect(pending.shouldExecuteNow).toBe(false);
    expect(guard.consumePendingOnReady(1200)).toBe(75);

    // Tick viejo antes de que el iframe llegue al segundo 75: ignorar
    expect(guard.shouldAcceptTick(12, 1800)).toBe(false);
    // Tick confirmado cerca de 75s: aceptar y limpiar ventana
    expect(guard.shouldAcceptTick(74.8, 2100)).toBe(true);
    expect(guard.hasActiveWindow(2200)).toBe(false);
  });
});
