import type { Track } from '../types/audio';
import { resolveBackendBaseUrl } from './desktopBridge';
import { playbackHistoryService } from './playbackHistoryService';
import { usePlayerStore } from '../stores/playerStore';

const STORAGE_KEY = 'aura3d_infinite_radio_v1';

export interface ActiveRadioSeed {
  title: string;
  artist: string;
  videoId: string;
}

let enabled = (() => {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
})();

let activeRadioSeed: ActiveRadioSeed | null = null;
let isStartingRadioInFlight = false;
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
  return resolveBackendBaseUrl();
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

  getActiveRadioSeed(): ActiveRadioSeed | null {
    return activeRadioSeed;
  },

  clearActiveRadio(): void {
    if (!activeRadioSeed) return;
    activeRadioSeed = null;
    notify();
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /**
   * Obtiene recomendaciones reales del Mix / Radio oficial de YouTube Music (`RDAMVM`)
   * para la canción actual, evitando duplicar pistas ya presentes en la cola.
   */
  async fetchNextTracks(seedTrack: Track, existingQueue: Track[], limit = 14): Promise<Track[]> {
    let seedVid =
      seedTrack.youtubeId ||
      (seedTrack.id?.startsWith('yt_') ? seedTrack.id.replace(/^yt_/, '') : '');

    // Si la pista semilla no tiene youtubeId (ej. Spotify o local), resolverla primero
    if (!seedVid && (seedTrack.title || seedTrack.artist)) {
      try {
        const q = `${seedTrack.artist || ''} ${seedTrack.title || ''}`.trim();
        const sr = await fetch(
          `${getBackendUrl()}/api/youtube/search?q=${encodeURIComponent(q)}&filter=song&limit=3`
        );
        if (sr.ok) {
          const sd = await sr.json();
          const list = Array.isArray(sd?.results) ? sd.results : Array.isArray(sd?.items) ? sd.items : [];
          seedVid = list[0]?.id || list[0]?.videoId || '';
        }
      } catch {
        /* continuar con búsqueda por título */
      }
    }

    const existingIds = new Set(
      existingQueue.flatMap((t) => [t.id, t.youtubeId, t.youtubeId ? `yt_${t.youtubeId}` : ''].filter(Boolean))
    );
    if (seedVid) {
      existingIds.add(seedVid);
      existingIds.add(`yt_${seedVid}`);
    }
    const recentExcludeIds: string[] = [];
    for (const entry of playbackHistoryService.getAll().slice(0, 25)) {
      const tr = entry?.track;
      if (!tr || tr.sourceType === 'spotify') continue;
      const vid = (tr.youtubeId || (tr.id?.startsWith('yt_') ? tr.id.slice(3) : '')).trim();
      if (vid && !recentExcludeIds.includes(vid)) {
        recentExcludeIds.push(vid);
        existingIds.add(vid);
        existingIds.add(`yt_${vid}`);
      }
    }

    // 1. Mix oficial de YouTube Music (RDAMVM<videoId> — 2 páginas estilo Square)
    try {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (seedVid) qs.set('v', seedVid);
      if (seedTrack.title) qs.set('title', seedTrack.title);
      if (seedTrack.artist) qs.set('artist', seedTrack.artist);
      if (recentExcludeIds.length > 0) qs.set('excludeIds', recentExcludeIds.join(','));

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
        `${getBackendUrl()}/api/youtube/search?q=${encodeURIComponent(query)}&limit=10`
      );
      if (!res.ok) return [];
      const data = await res.json();
      const rawList = Array.isArray(data?.results)
        ? data.results
        : Array.isArray(data?.items)
          ? data.items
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
        if (nextTracks.length >= 10) break;
      }
      return nextTracks;
    } catch {
      return [];
    }
  },

  /**
   * Inicia una Radio estilo Square (`YouTubeQueue` / `startRadio`):
   * - Conserva la canción semilla sonando en el índice 0 sin interrumpir el audio.
   * - Reemplaza la cola siguiente con el Mix oficial `RDAMVM` (deduplicado).
   * - Activa la Radio Infinita para auto-rellenar al acercarse al final de la cola.
   */
  async startRadioFromTrack(seedTrack: Track): Promise<{ tracks: Track[]; count: number }> {
    if (isStartingRadioInFlight) return { tracks: [], count: 0 };
    isStartingRadioInFlight = true;
    try {
      const st = usePlayerStore.getState();
      st.setPlaybackStatus('loading', `Creando Radio desde «${seedTrack.title}»…`);

      const mixTracks = await this.fetchNextTracks(seedTrack, [seedTrack], 16);
      if (mixTracks.length === 0) {
        st.setPlaybackStatus('idle', 'No se encontraron pistas relacionadas para esta radio.');
        return { tracks: [], count: 0 };
      }

      const latest = usePlayerStore.getState();
      const seedSig = `${(seedTrack.title || '').toLowerCase().trim()}|${(seedTrack.artist || '').toLowerCase().trim()}`;
      const seenVids = new Set<string>(
        [seedTrack.youtubeId, seedTrack.id?.replace(/^yt_/, '')].filter(Boolean) as string[]
      );
      const uniqueMix = mixTracks.filter((t) => {
        const vid = t.youtubeId || t.id?.replace(/^yt_/, '') || '';
        const sig = `${(t.title || '').toLowerCase().trim()}|${(t.artist || '').toLowerCase().trim()}`;
        if (vid && seenVids.has(vid)) return false;
        if (sig && sig === seedSig) return false;
        if (vid) seenVids.add(vid);
        return true;
      });

      if (uniqueMix.length === 0) {
        latest.setPlaybackStatus('idle', 'No se encontraron pistas nuevas para el Mix.');
        return { tracks: [], count: 0 };
      }

      // Conservar la canción semilla intacta en índice 0 (sin robar el youtubeId de otra pista)
      const normalizedSeed: Track =
        seedTrack.sourceType === 'spotify'
          ? { ...seedTrack, sourceType: 'youtube' }
          : seedTrack;

      const radioQueue: Track[] = [normalizedSeed, ...uniqueMix];

      // Desactivar aleatorio al iniciar un Mix curado para que «Siguiente» respete el orden exacto de la cola
      usePlayerStore.setState({
        activeMusicPlatform: 'youtube',
        currentTrack: normalizedSeed,
        queue: radioQueue,
        queueIndex: 0,
        youtubeSession: {
          queue: radioQueue,
          queueIndex: 0,
          currentTrack: normalizedSeed,
        },
        isShuffled: false,
        shuffleMode: 'off',
        shuffleHistory: [],
        isInfiniteRadioActive: true,
        playbackStatus: 'playing',
        playbackMessage: `Radio Mix · ${uniqueMix.length} pistas en cola`,
      });

      enabled = true;
      activeRadioSeed = {
        title: seedTrack.title,
        artist: seedTrack.artist || '',
        videoId: normalizedSeed.youtubeId || '',
      };
      notify();

      return { tracks: uniqueMix, count: uniqueMix.length };
    } finally {
      isStartingRadioInFlight = false;
    }
  },
};
