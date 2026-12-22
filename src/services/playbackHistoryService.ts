import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';
import { asyncKvStore, scheduleDeferredPersist } from './asyncKvStore';

export interface PlaybackHistoryEntry {
  track: Track;
  playedAt: number;
}

const STORAGE_KEY = 'aura3d_playback_history_v1';
const MAX_ITEMS = 50;

function loadHistory(): PlaybackHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e): e is PlaybackHistoryEntry => Boolean(e?.track?.id && typeof e.playedAt === 'number'))
      .slice(0, MAX_ITEMS);
  } catch {
    return [];
  }
}

let entries: PlaybackHistoryEntry[] = loadHistory();
let lastRecordedId: string | null = entries[0]?.track?.id ?? null;
const listeners = new Set<() => void>();

function persist() {
  const snapshot = entries;
  if (typeof window !== 'undefined') {
    scheduleDeferredPersist(
      STORAGE_KEY,
      () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
        } catch {
          /* ignorar */
        }
        void asyncKvStore.set(STORAGE_KEY, snapshot);
      },
      600
    );
  }
  listeners.forEach((fn) => fn());
}

function recordTrack(track: Track | null) {
  if (!track || !track.id) return;
  if (track.sourceType === 'mic' || track.sourceType === 'system' || track.sourceType === 'demo') return;
  if (track.id === lastRecordedId) return;
  lastRecordedId = track.id;

  const cleanTrack: Track = {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    duration: track.duration || 0,
    coverUrl: track.coverUrl,
    youtubeId: track.youtubeId,
    spotifyUri: track.spotifyUri,
    sourceType: track.sourceType,
    addedAt: track.addedAt || Date.now(),
  };

  entries = [
    { track: cleanTrack, playedAt: Date.now() },
    ...entries.filter((e) => e.track.id !== cleanTrack.id),
  ].slice(0, MAX_ITEMS);
  persist();
}

// Suscripción ligera al cambio de pista activa (sin re-renders de React)
if (typeof window !== 'undefined') {
  usePlayerStore.subscribe((state, prev) => {
    if (state.currentTrack?.id !== prev.currentTrack?.id && state.currentTrack) {
      recordTrack(state.currentTrack);
    }
  });
}

export const playbackHistoryService = {
  getAll(): PlaybackHistoryEntry[] {
    return entries;
  },
  clear(): void {
    entries = [];
    lastRecordedId = null;
    persist();
  },
  remove(trackId: string): void {
    entries = entries.filter((e) => e.track.id !== trackId);
    persist();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
