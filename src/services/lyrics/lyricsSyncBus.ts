/**
 * Bus ligero de sincronización de letras:
 * - Reseteo inmediato al cambiar de pista (`resetLyricsForTrack`), usado por los backends
 *   (Spotify SDK `player_state_changed`, `playTrack`, `playUri`).
 * - Publicación del verso activo (`publishActiveLyric`) para consumidores fuera de React
 *   como la Isla Dinámica de Electron sin provocar re-renders.
 */

type LyricsResetListener = (trackId: string | null) => void;
type ActiveLyricListener = (lineText: string) => void;

const resetListeners = new Set<LyricsResetListener>();
const activeLyricListeners = new Set<ActiveLyricListener>();
let activeTrackToken: string | null = null;
let currentActiveLyric = '';

export function resetLyricsForTrack(trackId: string | null): void {
  activeTrackToken = trackId;
  publishActiveLyric('');
  resetListeners.forEach((fn) => {
    try {
      fn(trackId);
    } catch {
      /* no romper otros suscriptores */
    }
  });
}

export function subscribeLyricsReset(fn: LyricsResetListener): () => void {
  resetListeners.add(fn);
  return () => {
    resetListeners.delete(fn);
  };
}

export function getActiveLyricsTrackId(): string | null {
  return activeTrackToken;
}

export function publishActiveLyric(lineText: string): void {
  const normalized = typeof lineText === 'string' ? lineText.trim() : '';
  if (normalized === currentActiveLyric) return;
  currentActiveLyric = normalized;
  activeLyricListeners.forEach((fn) => {
    try {
      fn(normalized);
    } catch {
      /* no romper otros suscriptores */
    }
  });
}

export function subscribeActiveLyric(fn: ActiveLyricListener): () => void {
  activeLyricListeners.add(fn);
  return () => {
    activeLyricListeners.delete(fn);
  };
}

export function getActiveLyric(): string {
  return currentActiveLyric;
}
