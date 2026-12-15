import { describe, it, expect, beforeEach } from 'vitest';
import {
  streamingPrefsService,
  formatYouTubeQualityLabel,
  computeYouTubeVirtualViewport,
} from '../services/streamingPrefsService';
import { YouTubeSeekGuard } from '../services/playback/youtubeSeekGuard';

describe('streamingPrefsService — Calidad de video YouTube (Más alta / Medio / Ahorro)', () => {
  beforeEach(() => {
    streamingPrefsService.setQualityMode('high');
  });

  it('devuelve resoluciones máximas (4K/1440p/1080p) y viewport virtual 4K en modo Más alta', () => {
    streamingPrefsService.setQualityMode('high');
    const pref = streamingPrefsService.getYouTubeQualityPreference(true);
    expect(pref.mode).toBe('high');
    expect(pref.preferredOrder).toContain('hd2160');
    expect(pref.preferredOrder).toContain('hd1080');
    expect(pref.fallback).toBe('hd1080');
    expect(pref.targetVirtualWidth).toBeGreaterThanOrEqual(3840);

    const vp = computeYouTubeVirtualViewport(1040, 585, 'high', 1);
    expect(vp.iframeWidthPx).toBe(3840);
    expect(vp.iframeHeightPx).toBe(2160);
    expect(vp.scale).toBeCloseTo(1040 / 3840, 4);
    expect(vp.leftPx).toBe(0);
  });

  it('devuelve calidad equilibrada (720p/480p) en modo Medio y migra "auto" a "medium"', () => {
    streamingPrefsService.setQualityMode('auto');
    expect(streamingPrefsService.get().qualityMode).toBe('medium');

    const pref = streamingPrefsService.getYouTubeQualityPreference(true);
    expect(pref.mode).toBe('medium');
    expect(pref.preferredOrder[0]).toBe('hd720');
    expect(pref.preferredOrder).toContain('medium');
    expect(pref.targetVirtualWidth).toBe(1280);

    const vp = computeYouTubeVirtualViewport(1920, 1080, 'medium', 1);
    expect(vp.iframeWidthPx).toBe(1280);
    expect(vp.iframeHeightPx).toBe(720);
  });

  it('devuelve niveles ligeros (240p/360p) en modo Ahorro de datos y conserva recorte 1:1 HD', () => {
    streamingPrefsService.setQualityMode('saver');
    const videoPref = streamingPrefsService.getYouTubeQualityPreference(true);
    const audioPref = streamingPrefsService.getYouTubeQualityPreference(false);
    expect(videoPref.mode).toBe('saver');
    expect(videoPref.preferredOrder[0]).toBe('small');
    expect(audioPref.fallback).toBe('tiny');

    const vpSaver = computeYouTubeVirtualViewport(1040, 585, 'saver', 1);
    expect(vpSaver.iframeWidthPx).toBe(426);
    expect(vpSaver.iframeHeightPx).toBe(240);

    // Recorte 1:1 HD en modo Más alta conserva desplazamiento izquierdo centrado sin perder calidad
    const vpCrop = computeYouTubeVirtualViewport(500, 500, 'high', 1.778);
    expect(vpCrop.iframeWidthPx).toBe(3840);
    expect(vpCrop.leftPx).toBeCloseTo(((1 - 1.778) / 2) * 500, 1);
    expect(formatYouTubeQualityLabel('hd2160')).toBe('4K');
    expect(formatYouTubeQualityLabel('hd1080')).toBe('1080p');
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
