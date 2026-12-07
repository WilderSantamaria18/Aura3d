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
   * Obtiene recomendaciones reales del Mix / Radio oficial de YouTube Music (`RDAMVM`)
   * para la canción actual, evitando duplicar pistas ya presentes en la cola.
   */
  async fetchNextTracks(seedTrack: Track, existingQueue: Track[], limit = 12): Promise<Track[]> {
    const seedVid =
      seedTrack.youtubeId ||
      (seedTrack.id?.startsWith('yt_') ? seedTrack.id.replace(/^yt_/, '') : '');
    const existingIds = new Set(
      existingQueue.flatMap((t) => [t.id, t.youtubeId, t.youtubeId ? `yt_${t.youtubeId}` : ''].filter(Boolean))
    );
    if (seedVid) {
      existingIds.add(seedVid);
      existingIds.add(`yt_${seedVid}`);
    }

    // 1. Mix oficial de YouTube Music (RDAMVM<videoId>)
    try {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (seedVid) qs.set('v', seedVid);
      if (seedTrack.title) qs.set('title', seedTrack.title);
      if (seedTrack.artist) qs.set('artist', seedTrack.artist);

      const radioRes = await fetch(`${getBackendUrl()}/api/youtube/radio?${qs.toString()}`);
      if (radioRes.ok) {
        const data = (await radioRes.json()) as {
          tracks?: Array<{
            id?: string;
            youtubeId?: string;
            title?: string;
            artist?: string;
            album?: string;
            duration?: number;
            coverUrl?: string;
          }>;
        };
        const mixTracks: Track[] = [];
        for (const item of data.tracks || []) {
          const vid = item.youtubeId || (item.id ? item.id.replace(/^yt_/, '') : '');
          if (!vid || existingIds.has(vid) || existingIds.has(`yt_${vid}`)) continue;
          existingIds.add(vid);
          mixTracks.push({
            id: `yt_${vid}`,
            youtubeId: vid,
            title: item.title || 'Pista recomendada',
            artist: item.artist || seedTrack.artist || 'YouTube Music',
            album: item.album || 'Mix de YouTube',
            duration: Number(item.duration) || 0,
            coverUrl: item.coverUrl || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            sourceType: 'youtube',
            addedAt: Date.now(),
          });
          if (mixTracks.length >= limit) break;
        }
        if (mixTracks.length > 0) return mixTracks;
      }
    } catch {
      /* fallback a búsqueda */
    }

    // 2. Respaldo por búsqueda si el Mix oficial no respondió
    const query = `${seedTrack.artist || ''} ${seedTrack.title || ''}`.trim();
    if (query.length < 3) return [];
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
          album: 'Mix de YouTube',
          duration: Number(item.duration) || 0,
          coverUrl: item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          sourceType: 'youtube',
          addedAt: Date.now(),
        });
        if (nextTracks.length >= 6) break;
      }
      return nextTracks;
    } catch {
      return [];
    }
  },
};
