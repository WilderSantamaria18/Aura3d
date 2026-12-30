import { resolveBackendBaseUrl } from './desktopBridge';
import { playbackHistoryService } from './playbackHistoryService';
import { usePlayerStore } from '../stores/playerStore';
import type { Track } from '../types/audio';

interface RelatedApiItem {
  id?: string;
  videoId?: string;
  youtubeId?: string;
  title?: string;
  artist?: string;
  author?: string;
  channel?: string;
  duration?: number;
  thumbnail?: string;
  coverUrl?: string;
}

interface RelatedCacheEntry {
  ts: number;
  tracks: Track[];
}

export const RADIO_QUEUE_SIZE = 20;
/** Recarga preventiva cuando quedan 3 o menos canciones en «A continuación» (cola infinita real sin cortes) */
export const RADIO_REFILL_THRESHOLD = 3;

const RELATED_CACHE_TTL_MS = 15 * 60 * 1000;
const RELATED_CACHE_MAX = 32;
const relatedCache = new Map<string, RelatedCacheEntry>();

const JUNK_RADIO_RE =
  /\b(1\s*hour|2\s*hours|full\s*album|megamix|nonstop|compilation|compilado|enganchado|podcast|interview|entrevista|reaction|reacci[oó]n|lo\s*mejor\s*de\s*\d{4}|top\s*\d{2,}\s*canciones)\b/i;

function normalizeSongSignature(artist: string, title: string): string {
  return `${artist}::${title}`
    .toLowerCase()
    .replace(/\((?:official|video|audio|lyric|visualizer|hd|4k)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9áéíóúñ]+/gi, ' ')
    .trim();
}

function buildSeedKey(seed: { youtubeId?: string; title?: string; artist?: string }): string {
  const id = (seed.youtubeId || '').trim();
  if (id) return `yt:${id}`;
  return `q:${(seed.artist || '').toLowerCase().trim()}::${(seed.title || '').toLowerCase().trim()}`;
}

function toYouTubeTrack(item: RelatedApiItem): Track | null {
  const rawVid = (item.youtubeId || item.videoId || item.id || '').trim().replace(/^yt_/, '');
  const title = (item.title || '').trim();
  if (!rawVid || !title || JUNK_RADIO_RE.test(title)) return null;
  const artist = (item.artist || item.author || item.channel || 'YouTube')
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
  const duration = Number(item.duration);
  if (Number.isFinite(duration) && duration > 660) return null; // Evitar mixes/podcasts > 11 min
  return {
    id: `yt_${rawVid}`,
    youtubeId: rawVid,
    sourceType: 'youtube',
    title,
    artist,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    coverUrl: item.coverUrl || item.thumbnail || `https://i.ytimg.com/vi/${rawVid}/hqdefault.jpg`,
    addedAt: Date.now(),
  };
}

/**
 * Obtiene canciones del mismo estilo/género vía el motor oficial de Radio de YouTube Music
 * (`/api/youtube/radio` → InnerTube `RDAMVM<videoId>`, réplica 1:1 de `catalogRadio` de Liner Desktop),
 * con respaldo a `/api/youtube/related` solo si la radio no devuelve pistas.
 */
export interface ListeningTasteProfile {
  excludeIds: string[];
  excludeSigs: string[];
  tasteArtists: string[];
}

/**
 * Construye el perfil de escucha reciente y gustos para alimentar la cola recomendada.
 * Respeta la preferencia global `useHistoryForQueueRecommendations` (activada por defecto).
 */
export function buildListeningTasteProfile(): ListeningTasteProfile {
  const st = usePlayerStore.getState();
  if (st.useHistoryForQueueRecommendations === false) {
    return { excludeIds: [], excludeSigs: [], tasteArtists: [] };
  }

  const excludeIds: string[] = [];
  const seenIds = new Set<string>();
  const excludeSigs: string[] = [];
  const seenSigs = new Set<string>();
  const artistCounts = new Map<string, number>();

  const bumpArtist = (rawArtist?: string, weight = 1) => {
    const primary = String(rawArtist || '')
      .split(/\s*(?:,|&|·|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)[0]
      .replace(/\s*-\s*topic$/i, '')
      .trim()
      .toLowerCase();
    if (!primary || primary === 'youtube' || primary === 'youtube music' || primary === 'aura3d') {
      return;
    }
    artistCounts.set(primary, (artistCounts.get(primary) || 0) + weight);
  };

  const history = playbackHistoryService.getAll();
  for (let i = 0; i < history.length && excludeIds.length < 25; i++) {
    const tr = history[i]?.track;
    if (!tr) continue;
    bumpArtist(tr.artist, i < 10 ? 2 : 1);
    if (tr.sourceType === 'spotify') continue;
    const vid = (tr.youtubeId || (tr.id?.startsWith('yt_') ? tr.id.slice(3) : '')).trim();
    if (vid && !seenIds.has(vid)) {
      seenIds.add(vid);
      excludeIds.push(vid);
    }
    const sig = normalizeSongSignature(tr.artist || '', tr.title || '');
    if (sig && !seenSigs.has(sig) && excludeSigs.length < 25) {
      seenSigs.add(sig);
      excludeSigs.push(sig);
    }
  }

  const favorites = Array.isArray(st.favorites) ? st.favorites : [];
  for (let i = 0; i < favorites.length && i < 20; i++) {
    bumpArtist(favorites[i]?.artist, 2);
  }

  const tasteArtists = Array.from(artistCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([name]) => name);

  return { excludeIds, excludeSigs, tasteArtists };
}

function getRecentYouTubeExclusions(): { ids: string[]; sigs: Set<string>; tasteArtists: string[] } {
  const profile = buildListeningTasteProfile();
  return {
    ids: profile.excludeIds,
    sigs: new Set(profile.excludeSigs),
    tasteArtists: profile.tasteArtists,
  };
}

export async function fetchSimilarTracksForSeed(
  seed: { youtubeId?: string; title?: string; artist?: string },
  signal?: AbortSignal
): Promise<Track[]> {
  const key = buildSeedKey(seed);
  if (!key || key === 'q:::') return [];

  const recentExcl = getRecentYouTubeExclusions();
  const recentIdSet = new Set(recentExcl.ids);
  const filterAgainstRecent = (list: Track[]) => {
    const fresh = list.filter((t) => {
      const vid = (t.youtubeId || '').replace(/^yt_/, '');
      const sig = normalizeSongSignature(t.artist, t.title);
      return (!vid || !recentIdSet.has(vid)) && (!sig || !recentExcl.sigs.has(sig));
    });
    return fresh.length >= 5 ? fresh : list;
  };

  const cached = relatedCache.get(key);
  if (cached && Date.now() - cached.ts < RELATED_CACHE_TTL_MS) {
    return filterAgainstRecent(cached.tracks);
  }

  const base = resolveBackendBaseUrl();
  const params = new URLSearchParams({ limit: String(RADIO_QUEUE_SIZE) });
  if (seed.youtubeId) params.set('v', seed.youtubeId);
  if (seed.artist) params.set('artist', seed.artist);
  if (seed.title) params.set('title', seed.title);
  if (recentExcl.ids.length > 0) params.set('excludeIds', recentExcl.ids.join(','));
  if (recentExcl.sigs.size > 0) params.set('excludeSigs', Array.from(recentExcl.sigs).slice(0, 25).join('|'));
  if (recentExcl.tasteArtists.length > 0) params.set('tasteArtists', recentExcl.tasteArtists.join(','));

  const seenIds = new Set<string>(seed.youtubeId ? [seed.youtubeId] : []);
  const seenSigs = new Set<string>(
    seed.title ? [normalizeSongSignature(seed.artist || '', seed.title)] : []
  );
  const tracks: Track[] = [];

  const absorb = (raw: RelatedApiItem[]) => {
    for (const item of raw) {
      const t = toYouTubeTrack(item);
      if (!t || !t.youtubeId || seenIds.has(t.youtubeId)) continue;
      const sig = normalizeSongSignature(t.artist, t.title);
      if (sig && seenSigs.has(sig)) continue;
      seenIds.add(t.youtubeId);
      if (sig) seenSigs.add(sig);
      tracks.push(t);
      if (tracks.length >= RADIO_QUEUE_SIZE - 1) break;
    }
  };

  try {
    // 1) Motor principal: YouTube Music Radio oficial `RDAMVM<videoId>` (mismo género, idioma y vibra)
    const radioRes = await fetch(`${base}/api/youtube/radio?${params.toString()}`, { signal });
    if (radioRes.ok) {
      const data = (await radioRes.json()) as { tracks?: RelatedApiItem[]; results?: RelatedApiItem[] };
      absorb(Array.isArray(data?.tracks) ? data.tracks : Array.isArray(data?.results) ? data.results : []);
    }

    // 2) Respaldo secundario solo si RDAMVM no devolvió ninguna pista
    if (tracks.length === 0 && !signal?.aborted) {
      const relRes = await fetch(`${base}/api/youtube/related?${params.toString()}`, { signal });
      if (relRes.ok) {
        const data = (await relRes.json()) as { results?: RelatedApiItem[]; tracks?: RelatedApiItem[] };
        absorb(Array.isArray(data?.results) ? data.results : Array.isArray(data?.tracks) ? data.tracks : []);
      }
    }

    if (tracks.length > 0) {
      if (relatedCache.size >= RELATED_CACHE_MAX) {
        const oldest = relatedCache.keys().next().value;
        if (oldest) relatedCache.delete(oldest);
      }
      relatedCache.set(key, { ts: Date.now(), tracks });
    }
    return filterAgainstRecent(tracks);
  } catch {
    return [];
  }
}

export function clearLinerRadioCache(): void {
  relatedCache.clear();
  resolvedYtIdCache.clear();
}

const resolvedYtIdCache = new Map<string, string>();

/**
 * Resuelve el `youtubeId` oficial más limpio para una canción reconocida de álbum o Top Chart
 * vía `/api/music/resolve-track` (con caché LRU en memoria).
 */
export async function resolveYouTubeIdForTrack(
  artist: string,
  title: string,
  signal?: AbortSignal
): Promise<string | null> {
  const key = `${(artist || '').toLowerCase().trim()}::${(title || '').toLowerCase().trim()}`;
  if (!title.trim()) return null;
  const cached = resolvedYtIdCache.get(key);
  if (cached) return cached;
  try {
    const params = new URLSearchParams({ artist, title });
    const res = await fetch(`${resolveBackendBaseUrl()}/api/music/resolve-track?${params.toString()}`, {
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { youtubeId?: string };
    if (data?.youtubeId) {
      if (resolvedYtIdCache.size >= 200) {
        const oldest = resolvedYtIdCache.keys().next().value;
        if (oldest) resolvedYtIdCache.delete(oldest);
      }
      resolvedYtIdCache.set(key, data.youtubeId);
      return data.youtubeId;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Auto-relleno continuo estilo Liner (`playerEngine.ts` → `fetchAndAppendSimilarTracks`):
 * cuando la pista actual (YouTube) está en la última o penúltima posición de la cola
 * y `repeatMode !== 'one'`, añade automáticamente canciones similares sin duplicar.
 */
export function installLinerAutoplaySimilar(
  subscribeStore: (listener: () => void) => () => void,
  getState: () => {
    currentTrack: Track | null;
    queue: Track[];
    repeatMode: 'off' | 'all' | 'one';
    isSpotifyConnected: boolean;
    activeMusicPlatform: string;
    addToQueue: (track: Track) => void;
  }
): () => void {
  let lastSeedKey = '';
  let inFlight = false;
  const sessionPlayedIds = new Set<string>();
  const sessionPlayedSigs = new Set<string>();

  const checkAndRefill = () => {
    const st = getState();
    const cur = st.currentTrack;
    if (!cur || !cur.youtubeId) return;
    if (st.activeMusicPlatform === 'spotify' && st.isSpotifyConnected) return;
    if (st.repeatMode === 'one') return;

    sessionPlayedIds.add(cur.id);
    sessionPlayedIds.add(`yt_${cur.youtubeId}`);
    const curSig = normalizeSongSignature(cur.artist, cur.title);
    if (curSig) sessionPlayedSigs.add(curSig);

    const idx = st.queue.findIndex((t) => t.id === cur.id || (cur.youtubeId && t.youtubeId === cur.youtubeId));
    const remainingAfter = idx >= 0 ? st.queue.length - 1 - idx : st.queue.length;
    if (remainingAfter > RADIO_REFILL_THRESHOLD) return;

    const seedKey = `${cur.youtubeId}::${st.queue.length}`;
    if (inFlight || seedKey === lastSeedKey) return;

    lastSeedKey = seedKey;
    inFlight = true;
    void fetchSimilarTracksForSeed({
      youtubeId: cur.youtubeId,
      title: cur.title,
      artist: cur.artist,
    })
      .then((similar) => {
        if (similar.length === 0) return;
        const latest = getState();
        const existingIds = new Set([
          ...sessionPlayedIds,
          ...latest.queue.flatMap((t) => [t.id, t.youtubeId ? `yt_${t.youtubeId}` : '']).filter(Boolean),
        ]);
        const existingSigs = new Set([
          ...sessionPlayedSigs,
          ...latest.queue.map((t) => normalizeSongSignature(t.artist, t.title)).filter(Boolean),
        ]);
        if (latest.currentTrack?.id) {
          existingIds.add(latest.currentTrack.id);
          existingSigs.add(
            normalizeSongSignature(latest.currentTrack.artist, latest.currentTrack.title)
          );
        }
        const targetToAdd = latest.queue.length <= 1 ? RADIO_QUEUE_SIZE - 1 : RADIO_QUEUE_SIZE;
        let added = 0;
        for (const t of similar) {
          const sig = normalizeSongSignature(t.artist, t.title);
          if (existingIds.has(t.id) || (sig && existingSigs.has(sig))) continue;
          existingIds.add(t.id);
          if (sig) existingSigs.add(sig);
          latest.addToQueue(t);
          added += 1;
          if (added >= targetToAdd) break;
        }
      })
      .finally(() => {
        inFlight = false;
      });
  };

  const unsub = subscribeStore(checkAndRefill);
  return unsub;
}
