/**
 * sessionRestoreService — Persistencia y restauración exacta de sesión (inspirado en Square SessionKeeper).
 *
 * Guarda plataforma activa (`youtube` | `spotify`), pista en reproducción, segundo exacto y volumen
 * para sobrevivir reinicios por actualización OTA o cierre de la app de escritorio.
 */

import type { MusicPlatform } from '../stores/playerStore.types';
import type { Track } from '../types/audio';

export interface RestorableSessionSnapshot {
  platform: MusicPlatform;
  trackId: string;
  title: string;
  artist: string;
  coverUrl?: string;
  youtubeId?: string;
  spotifyUri?: string;
  currentTime: number;
  duration: number;
  volume: number;
  savedAt: number;
}

const STORAGE_KEY = 'aura3d_session_snapshot_v1';
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function buildSessionSnapshotFromState(state: {
  activeMusicPlatform: MusicPlatform;
  currentTrack: Track | null;
  currentTime: number;
  duration: number;
  volume: number;
}): RestorableSessionSnapshot | null {
  const track = state.currentTrack;
  if (!track || track.sourceType === 'mic' || track.sourceType === 'system' || track.sourceType === 'local') {
    return null;
  }
  return {
    platform: state.activeMusicPlatform,
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    coverUrl: track.coverUrl,
    youtubeId: track.youtubeId,
    spotifyUri: track.spotifyUri,
    currentTime: Math.max(0, Math.floor(state.currentTime || 0)),
    duration: Math.max(0, Math.floor(state.duration || track.duration || 0)),
    volume: Math.max(0, Math.min(1, Number.isFinite(state.volume) ? state.volume : 0.85)),
    savedAt: Date.now(),
  };
}

export const sessionRestoreService = {
  save(snapshot: RestorableSessionSnapshot | null): void {
    if (typeof window === 'undefined') return;
    try {
      if (!snapshot) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      /* ignorar */
    }
  },

  load(maxAgeMs = DEFAULT_MAX_AGE_MS, nowMs = Date.now()): RestorableSessionSnapshot | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<RestorableSessionSnapshot>;
      if (!parsed || typeof parsed.trackId !== 'string' || typeof parsed.savedAt !== 'number') {
        return null;
      }
      if (nowMs - parsed.savedAt > maxAgeMs) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return {
        platform: parsed.platform === 'spotify' ? 'spotify' : 'youtube',
        trackId: parsed.trackId,
        title: typeof parsed.title === 'string' ? parsed.title : 'Sin título',
        artist: typeof parsed.artist === 'string' ? parsed.artist : '',
        coverUrl: typeof parsed.coverUrl === 'string' ? parsed.coverUrl : undefined,
        youtubeId: typeof parsed.youtubeId === 'string' ? parsed.youtubeId : undefined,
        spotifyUri: typeof parsed.spotifyUri === 'string' ? parsed.spotifyUri : undefined,
        currentTime: typeof parsed.currentTime === 'number' ? Math.max(0, parsed.currentTime) : 0,
        duration: typeof parsed.duration === 'number' ? Math.max(0, parsed.duration) : 0,
        volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.85,
        savedAt: parsed.savedAt,
      };
    } catch {
      return null;
    }
  },

  clear(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignorar */
    }
  },
};
