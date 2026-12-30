import { fetchSimilarTracksForSeed } from './linerRadioService';
import { spotifyFetch } from '../hooks/useSpotifyPlayer';
import type { Track } from '../types/audio';

/**
 * Genera una cola tipo Radio / Mix a partir de la pista actual:
 *  - YouTube / local ("Mixear"): usa InnerTube Radio vía `fetchSimilarTracksForSeed`.
 *  - Spotify ("Iniciar radio"): consulta `/api/spotify/next-candidates`.
 * Siempre mantiene la pista actual al frente (`index 0`) sin interrumpir la reproducción.
 */
export async function startMochyMixOrRadio(
  track: Track,
  options: { spotifyActive: boolean }
): Promise<Track[]> {
  if (!track) return [];
  const seedKey = options.spotifyActive
    ? track.spotifyUri || track.id
    : track.youtubeId || track.id;

  if (!options.spotifyActive) {
    const similar = await fetchSimilarTracksForSeed({
      youtubeId: track.youtubeId,
      title: track.title,
      artist: track.artist,
    }).catch(() => [] as Track[]);

    const seen = new Set<string>(seedKey ? [seedKey] : []);
    const out: Track[] = [track];
    for (const item of similar) {
      const k = item.youtubeId || item.id;
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  }

  try {
    const qs = new URLSearchParams({
      excludeUri: track.spotifyUri || '',
      artist: track.artist || '',
      title: track.title || '',
    });
    const res = await spotifyFetch(`/next-candidates?${qs.toString()}`, undefined, {
      bypassBackoff: true,
    });
    if (!res.ok) return [track];
    const data = (await res.json().catch(() => ({}))) as { tracks?: Array<Record<string, unknown>> };
    const rawList = Array.isArray(data?.tracks) ? data.tracks : [];
    const seen = new Set<string>(seedKey ? [seedKey] : []);
    const out: Track[] = [track];

    for (let i = 0; i < rawList.length; i += 1) {
      const item = rawList[i];
      const uri = String(item?.spotifyUri || item?.uri || item?.id || '').trim();
      if (!uri) continue;
      const spotifyUri = uri.startsWith('spotify:') ? uri : `spotify:track:${uri}`;
      if (seen.has(spotifyUri)) continue;
      seen.add(spotifyUri);
      out.push({
        id: spotifyUri,
        spotifyUri,
        title: String(item?.title || item?.name || `Pista ${i + 1}`),
        artist: String(item?.artist || 'Spotify'),
        album: String(item?.album || ''),
        duration: Number(item?.duration) || Math.round((Number(item?.duration_ms) || 0) / 1000),
        coverUrl: String(item?.coverUrl || ''),
        sourceType: 'spotify',
        addedAt: Date.now(),
      });
    }
    return out;
  } catch {
    return [track];
  }
}
