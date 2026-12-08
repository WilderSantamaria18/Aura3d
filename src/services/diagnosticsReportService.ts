/**
 * diagnosticsReportService.ts — Reporte técnico limpio y sin secretos (inspirado en `Report.kt` de Square).
 *
 * Recopila estado de audio, caché offline, red, visualizador y preferencias
 * para diagnóstico rápido y soporte sin incluir tokens ni datos sensibles.
 */

import { AudioEngine } from './audioEngine';
import { offlineAudioCache } from './offlineAudioCache';
import { streamingPrefsService } from './streamingPrefsService';
import { usePlayerStore } from '../stores/playerStore';
import { getCurrentLocale } from '../i18n';

export interface DiagnosticsSnapshot {
  generatedAt: string;
  locale: string;
  online: boolean;
  networkType: string;
  visualizerMode: string;
  performanceTier: string;
  audioSource: string;
  audioLatencyMs: number;
  loudnessMode: string;
  measuredLufs: number | null;
  queueSize: number;
  favoritesCount: number;
  playlistsCount: number;
  offlineTracksCount: number;
  offlineCacheMb: number;
  wifiOnlyDownloads: boolean;
  offlineOnlyMode: boolean;
  spotifyConnected: boolean;
}

export async function collectDiagnosticsSnapshot(): Promise<DiagnosticsSnapshot> {
  const st = usePlayerStore.getState();
  const engine = AudioEngine.getInstance();
  const loudness = engine.getLoudnessStats();
  const prefs = streamingPrefsService.get();

  let offlineTracksCount = 0;
  let offlineBytes = 0;
  try {
    const list = await offlineAudioCache.listTracks();
    offlineTracksCount = list.length;
    offlineBytes = list.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  } catch {
    // IndexedDB unavailable in restricted environments
  }

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const conn = (nav as (Navigator & { connection?: { effectiveType?: string; type?: string } }) | undefined)
    ?.connection;

  return {
    generatedAt: new Date().toISOString(),
    locale: getCurrentLocale(),
    online: nav ? nav.onLine !== false : true,
    networkType: conn?.type || conn?.effectiveType || 'unknown',
    visualizerMode: st.visualizerMode,
    performanceTier: st.performanceTier,
    audioSource: st.currentTrack?.sourceType || 'none',
    audioLatencyMs: Math.round(engine.getOutputLatency() * 1000),
    loudnessMode: engine.getLoudnessNormMode(),
    measuredLufs: loudness.measuredLufs,
    queueSize: st.queue.length,
    favoritesCount: st.favorites.length,
    playlistsCount: st.playlists.length,
    offlineTracksCount,
    offlineCacheMb: Math.round((offlineBytes / (1024 * 1024)) * 100) / 100,
    wifiOnlyDownloads: prefs.wifiOnlyDownloads,
    offlineOnlyMode: prefs.offlineOnly,
    spotifyConnected: st.isSpotifyConnected,
  };
}

export function formatDiagnosticsReport(snap: DiagnosticsSnapshot): string {
  return [
    '=== Aura3D Studio — Reporte de Diagnóstico ===',
    `Fecha: ${snap.generatedAt}`,
    `Idioma: ${snap.locale}`,
    `Red: ${snap.online ? 'Online' : 'Offline'} (${snap.networkType})`,
    `Modo Solo Offline: ${snap.offlineOnlyMode ? 'Activo' : 'Inactivo'} · Solo Wi-Fi: ${snap.wifiOnlyDownloads ? 'Sí' : 'No'}`,
    `Visualizador: ${snap.visualizerMode} · Rendimiento: ${snap.performanceTier}`,
    `Fuente activa: ${snap.audioSource} · Spotify: ${snap.spotifyConnected ? 'Conectado' : 'Desconectado'}`,
    `Latencia Web Audio: ${snap.audioLatencyMs} ms`,
    `Normalización LUFS: ${snap.loudnessMode}${snap.measuredLufs != null ? ` (${snap.measuredLufs.toFixed(1)} LUFS)` : ''}`,
    `Biblioteca: ${snap.queueSize} en cola · ${snap.favoritesCount} favoritos · ${snap.playlistsCount} listas`,
    `Caché Offline: ${snap.offlineTracksCount} pistas (${snap.offlineCacheMb.toFixed(2)} MB)`,
  ].join('\n');
}
