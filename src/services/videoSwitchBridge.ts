import type { Track } from '../types/audio';

export interface VideoSwitchSnapshot {
  originalTrack: Track;
  queue: Track[];
  queueIndex: number;
  wasSpotify: boolean;
}

let snapshot: VideoSwitchSnapshot | null = null;
const listeners = new Set<() => void>();

export function saveVideoSwitchSnapshot(next: VideoSwitchSnapshot | null): void {
  snapshot = next;
  listeners.forEach((fn) => fn());
}

export function getVideoSwitchSnapshot(): VideoSwitchSnapshot | null {
  return snapshot;
}

export function subscribeVideoSwitchSnapshot(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
