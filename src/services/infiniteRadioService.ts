import type { Track } from '../types/audio';

const STORAGE_KEY = 'aura3d_infinite_radio_v1';

let enabled = (() => {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
})();

const listeners = new Set<() => void>();

function notify() {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignorar */
  }
  listeners.forEach((fn) => fn());
}

function getBackendUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
}

export const infiniteRadioService = {
  isEnabled(): boolean {
    return enabled;
  },

  setEnabled(next: boolean): void {
    enabled = next;
    notify();
  },

  toggle(): boolean {
    enabled = !enabled;
    notify();
    return enabled;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /**
   * Obtiene pistas relacionadas desde YouTube para encadenar reproducción infinita
   * evitando duplicar pistas ya presentes en la cola.
   */
  async fetchNextTracks(seedTrack: Track, existingQueue: Track[]): Promise<Track[]> {
    const query = `${seedTrack.artist || ''} ${seedTrack.title || ''} mix`.trim();
    if (query.length < 3) return [];

    const existingIds = new Set(existingQueue.map((t) => t.youtubeId || t.id));
    try {
      const res = await fetch(
        `${getBackendUrl()}/api/youtube/search?q=${encodeURIComponent(query)}&limit=8`
      );
      if (!res.ok) return [];
      const data = await res.json();
      const rawList = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.videos)
          ? data.videos
          : Array.isArray(data)
            ? data
            : [];

      const nextTracks: Track[] = [];
      for (const item of rawList) {
        const vid = item?.id || item?.videoId;
        if (!vid || existingIds.has(vid) || existingIds.has(`yt_${vid}`)) continue;
        existingIds.add(vid);
        nextTracks.push({
          id: `yt_${vid}`,
          youtubeId: vid,
          title: item.title || 'Pista sugerida',
          artist: item.artist || item.author || seedTrack.artist || '',
          album: 'Radio Infinita',
          duration: Number(item.duration) || 0,
          coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          sourceType: 'youtube',
          addedAt: Date.now(),
        });
        if (nextTracks.length >= 5) break;
      }
      return nextTracks;
    } catch {
      return [];
    }
  },
};
