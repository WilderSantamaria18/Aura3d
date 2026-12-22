import { usePlayerStore } from '../stores/playerStore';
import { prefetchLyricsIntoCache } from '../hooks/useLyrics';
import { extractChameleonPalette } from './chameleonPaletteService';
import { upgradeCoverUrl } from '../utils/coverUrlUpgrade';
import type { Track } from '../types/audio';

const DWELL_MS = 450;
const MAX_DECODED_COVERS = 18;
const decodedCoverCache = new Set<string>();

if (typeof window !== 'undefined') {
  window.addEventListener('aura:purge-memory-caches', () => {
    decodedCoverCache.clear();
  });
}

/**
 * Resuelve la siguiente pista real en la cola a partir del estado actual.
 */
export function resolveUpcomingTrack(
  queue: Track[],
  currentTrack: Track | null,
  repeatMode: 'off' | 'all' | 'one'
): Track | null {
  if (!queue || queue.length === 0) return null;
  if (!currentTrack) return queue[0] ?? null;
  if (repeatMode === 'one') return currentTrack;
  const idx = queue.findIndex(
    (t) =>
      t.id === currentTrack.id ||
      (Boolean(currentTrack.spotifyUri) && t.spotifyUri === currentTrack.spotifyUri)
  );
  if (idx < 0) return queue[0] ?? null;
  const next = queue[idx + 1];
  if (next) return next;
  return repeatMode === 'all' ? (queue[0] ?? null) : null;
}

/**
 * Descarga y decodifica en GPU la carátula HD de la siguiente pista antes del cambio
 * para eliminar parpadeos al pasar de canción.
 */
export function prewarmCoverImage(rawUrl: string | undefined): void {
  if (typeof Image === 'undefined' || !rawUrl) return;
  const url = upgradeCoverUrl(rawUrl) || rawUrl;
  if (decodedCoverCache.has(url)) return;
  if (decodedCoverCache.size >= MAX_DECODED_COVERS) {
    const oldest = decodedCoverCache.values().next().value;
    if (oldest) decodedCoverCache.delete(oldest);
  }
  decodedCoverCache.add(url);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      void img.decode().catch(() => {
        /* ignorar si la imagen falla */
      });
    }
  } catch {
    /* entorno sin DOM */
  }
}

/**
 * Extrae y almacena en caché LRU la paleta dominante de la siguiente pista antes del cambio
 * para que los colores del reproductor y fondos reactivos respondan en 0 ms al pulsar Siguiente.
 */
export function prewarmTrackPalette(track: Track | null | undefined): Promise<void> {
  if (!track) return Promise.resolve();
  const ytId =
    track.youtubeId || (track.id?.startsWith('yt_') ? track.id.replace(/^yt_/, '') : undefined);
  if (!track.coverUrl && !ytId) return Promise.resolve();
  return extractChameleonPalette(track.coverUrl, undefined, undefined, ytId)
    .then(() => undefined)
    .catch(() => undefined);
}

let installed = false;
let dwellTimer: ReturnType<typeof setTimeout> | null = null;
let activeAbort: AbortController | null = null;
let lastPrefetchedTrackId = '';

/**
 * Instala el motor de precarga predictiva 0 ms (inspirado en Square `PagePrefetch.kt`):
 * tras 350 ms de estabilidad en la pista actual, precarga la portada HD, su paleta de color
 * dominante y las letras sincronizadas de la siguiente canción en la cola.
 */
export function installNextTrackPrefetch(): () => void {
  if (installed) return () => {};
  installed = true;

  const schedulePrefetch = () => {
    if (dwellTimer) clearTimeout(dwellTimer);
    dwellTimer = setTimeout(() => {
      dwellTimer = null;
      const st = usePlayerStore.getState();
      // Fase 18: evitar precargas de red/GPU en pausa, segundo plano o con ahorro de datos activo
      if (!st.isPlaying) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      if (conn?.saveData) return;

      const upcoming = resolveUpcomingTrack(st.queue, st.currentTrack, st.repeatMode);
      if (!upcoming || upcoming.id === st.currentTrack?.id) return;
      if (upcoming.id === lastPrefetchedTrackId) return;
      lastPrefetchedTrackId = upcoming.id;

      if (activeAbort) {
        try {
          activeAbort.abort();
        } catch {
          /* ignorar */
        }
      }
      const controller = new AbortController();
      activeAbort = controller;

      prewarmCoverImage(upcoming.coverUrl);
      void prewarmTrackPalette(upcoming);
      void prefetchLyricsIntoCache(upcoming, controller.signal);
    }, DWELL_MS);
  };

  schedulePrefetch();
  const unsub = usePlayerStore.subscribe((state, prev) => {
    if (
      state.currentTrack?.id !== prev.currentTrack?.id ||
      state.queue !== prev.queue ||
      state.repeatMode !== prev.repeatMode
    ) {
      schedulePrefetch();
    }
  });

  return () => {
    installed = false;
    unsub();
    if (dwellTimer) clearTimeout(dwellTimer);
    if (activeAbort) activeAbort.abort();
    dwellTimer = null;
    activeAbort = null;
    lastPrefetchedTrackId = '';
  };
}
