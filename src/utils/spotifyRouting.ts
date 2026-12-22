import type { Track } from '../types/audio';

interface SourceState {
  isSpotifyConnected: boolean;
  currentTrack: Track | null;
  activeMusicPlatform?: 'youtube' | 'spotify' | 'local';
}

/**
 * ¿Los controles (play, siguiente, seek…) deben ir a Spotify?
 * Solo si está conectado Y la pista actual es de Spotify (o estamos en el entorno Spotify sin pista aún).
 * Estar conectado no basta: con un archivo local, el micrófono o YouTube sonando, los controles son del motor local.
 */
export const isSpotifyActiveSource = (s: SourceState): boolean =>
  s.isSpotifyConnected &&
  (s.currentTrack?.sourceType === 'spotify' ||
    (!s.currentTrack && s.activeMusicPlatform === 'spotify'));

/**
 * Clave canónica estable para comparar e indexar pistas aunque una provenga de
 * `updateFromSpotify` (`id: 'spotify_...'`) y otra de `/queue` o `/playlists` (`id: 'spotify:track:...'`).
 */
export function getTrackCanonicalKey(track: Pick<Track, 'id' | 'spotifyUri'>): string {
  return track.spotifyUri || track.id;
}

/**
 * Determina si dos objetos Track representan la misma canción (por ID, Spotify URI,
 * o título+artista normalizados en pistas de Spotify).
 */
export function isSameTrack(a?: Track | null, b?: Track | null): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  if (a.spotifyUri && b.spotifyUri && a.spotifyUri === b.spotifyUri) return true;
  if (a.sourceType === 'spotify' && b.sourceType === 'spotify') {
    const titleA = a.title.trim().toLowerCase();
    const titleB = b.title.trim().toLowerCase();
    const artistA = (a.artist || '').trim().toLowerCase();
    const artistB = (b.artist || '').trim().toLowerCase();
    if (titleA && titleA === titleB && artistA === artistB) return true;
  }
  return false;
}

/**
 * Obtiene la siguiente canción real de un mazo/cola evitando devolver la canción
 * que se está reproduciendo actualmente (aunque tenga un formato de ID distinto).
 */
export function getNextTrackFromDeck(deck: Track[], currentTrack: Track | null): Track | null {
  if (!deck.length) return null;
  if (!currentTrack) return deck[0] ?? null;
  const curIdx = deck.findIndex((t) => isSameTrack(t, currentTrack));
  if (curIdx >= 0) {
    return deck.slice(curIdx + 1).find((t) => !isSameTrack(t, currentTrack)) || null;
  }
  return deck.find((t) => !isSameTrack(t, currentTrack)) || null;
}
