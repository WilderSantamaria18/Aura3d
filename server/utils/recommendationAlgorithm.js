/**
 * recommendationAlgorithm.js — Motor de descubrimiento por género y gusto musical
 *
 * Objetivo:
 *  - Evitar repetir canciones escuchadas recientemente en la cuenta o sesión.
 *  - Priorizar descubrimientos del mismo género que está escuchando el usuario y artistas afines a su gusto.
 *  - Filtrar contenido basura (karaoke, mixes largos, slowed/sped up no pedidos, uploads de spam).
 *  - Limitar repeticiones por artista (máx. 2) e intercalar para no poner dos seguidas del mismo artista.
 */

const JUNK_GENERIC_RE =
  /\b(1\s*hour|2\s*hours?|3\s*hours?|full\s+album|[aá]lbum\s+completo|megamix|non[- ]?stop|compilation|compilado|enganchados?|dj\s+mix|dj\s+set|podcast|interview|entrevista|reaction|reacci[oó]n|karaoke|ringtone|8d\s+audio|lullaby|canciones\s+de\s+cuna|tribute\s+to|lo\s*mejor\s*de\s*\d{4}|top\s*\d{2,}\s*canciones)\b/i;

const ALTERED_SPEED_RE = /\b(slowed|sped\s*up|speed\s*up|nightcore|reverb\s*version|8d)\b/i;

export function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function normalizeArtistKey(artist) {
  const first = String(artist || '')
    .split(/\s*(?:,|&|·|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)[0] || '';
  return stripAccents(first)
    .toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(vevo|official|oficial|music)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSongSig(artist, title) {
  const cleanTitle = stripAccents(String(title || ''))
    .toLowerCase()
    .replace(/\((?:official|video|audio|lyric|lyrics|visualizer|hd|4k|remaster(?:ed)?)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const aKey = normalizeArtistKey(artist);
  if (!cleanTitle) return '';
  return `${aKey}::${cleanTitle}`;
}

export function isJunkRecommendationTrack(track, seedTitle = '') {
  if (!track || !track.title) return true;
  const title = String(track.title || '').trim();
  if (!title) return true;
  const duration = Number(track.duration || 0);
  if (Number.isFinite(duration) && duration > 600) return true;
  if (JUNK_GENERIC_RE.test(title)) return true;

  const seedLower = String(seedTitle || '').toLowerCase();
  if (ALTERED_SPEED_RE.test(title) && !ALTERED_SPEED_RE.test(seedLower)) {
    return true;
  }

  if (
    track.popularity !== undefined &&
    track.popularity !== null &&
    Number.isFinite(Number(track.popularity)) &&
    Number(track.popularity) < 15
  ) {
    return true;
  }

  return false;
}

const SOURCE_BASE_SCORE = {
  taste_peer: 36,
  genre: 35,
  related_artist: 32,
  collaborator: 20,
  seed_artist: 8,
};

function interleaveByArtist(scoredItems, { maxPerArtist = 2, maxSeedArtist = 2, seedArtistKey = '', limit = 20, initialArtistCounts = null }) {
  const pool = [...scoredItems].sort((a, b) => b.score - a.score);
  const artistCounts = new Map(initialArtistCounts || []);
  const ordered = [];
  const overflow = [];

  while (pool.length > 0 && ordered.length < limit) {
    const lastArtist = ordered.length > 0 ? ordered[ordered.length - 1].artistKey : '';
    let pickIdx = -1;

    for (let i = 0; i < pool.length; i++) {
      const item = pool[i];
      const cap = item.artistKey && item.artistKey === seedArtistKey ? maxSeedArtist : maxPerArtist;
      const count = item.artistKey ? artistCounts.get(item.artistKey) || 0 : 0;
      if (item.artistKey && count >= cap) continue;
      if (item.artistKey && item.artistKey === lastArtist) continue;
      pickIdx = i;
      break;
    }

    if (pickIdx >= 0) {
      const [picked] = pool.splice(pickIdx, 1);
      if (picked.artistKey) {
        artistCounts.set(picked.artistKey, (artistCounts.get(picked.artistKey) || 0) + 1);
      }
      ordered.push(picked);
    } else {
      // Si todos los restantes chocan con el último artista o superan el cap, moverlos a overflow
      const candidate = pool.shift();
      if (!candidate) break;
      const cap = candidate.artistKey && candidate.artistKey === seedArtistKey ? maxSeedArtist : maxPerArtist;
      const count = candidate.artistKey ? artistCounts.get(candidate.artistKey) || 0 : 0;
      if (!candidate.artistKey || count < cap) {
        overflow.push(candidate);
      }
    }
  }

  // Si aún faltan pistas y quedaron en overflow respetando caps, rellenar evitando repetir consecutivos si es posible
  while (overflow.length > 0 && ordered.length < limit) {
    const lastArtist = ordered.length > 0 ? ordered[ordered.length - 1].artistKey : '';
    const canPick = (x) => {
      if (!x.artistKey) return true;
      const cap = x.artistKey === seedArtistKey ? maxSeedArtist : maxPerArtist;
      return (artistCounts.get(x.artistKey) || 0) < cap;
    };
    let pickIdx = overflow.findIndex((x) => canPick(x) && (!x.artistKey || x.artistKey !== lastArtist));
    if (pickIdx < 0) pickIdx = overflow.findIndex(canPick);
    if (pickIdx < 0) break;
    const [picked] = overflow.splice(pickIdx, 1);
    if (picked.artistKey) {
      artistCounts.set(picked.artistKey, (artistCounts.get(picked.artistKey) || 0) + 1);
    }
    ordered.push(picked);
  }

  return ordered.map((x) => x.track);
}

/**
 * Ordena y filtra recomendaciones de Spotify por género + gusto del usuario,
 * excluyendo canciones escuchadas recientemente y evitando repetir artistas en racha.
 */
export function buildGenreDiscoveryTracks({
  candidates = [],
  seedUri = '',
  seedTitle = '',
  seedArtist = '',
  recentUris = new Set(),
  recentSigs = new Set(),
  excludeUris = new Set(),
  tasteArtistKeys = new Set(),
  maxPerArtist = 2,
  maxSeedArtist = 2,
  limit = 20,
} = {}) {
  const recentUriSet = recentUris instanceof Set ? recentUris : new Set(recentUris || []);
  const recentSigSet = recentSigs instanceof Set ? recentSigs : new Set(recentSigs || []);
  const excludeUriSet = excludeUris instanceof Set ? excludeUris : new Set(excludeUris || []);
  const tasteSet = tasteArtistKeys instanceof Set ? tasteArtistKeys : new Set(tasteArtistKeys || []);

  const seedArtistKey = normalizeArtistKey(seedArtist);
  const seedSig = seedTitle ? normalizeSongSig(seedArtist, seedTitle) : '';

  const seenUris = new Set();
  const seenSigs = new Set();
  if (seedUri) seenUris.add(seedUri);
  for (const u of excludeUriSet) {
    if (u) seenUris.add(u);
  }
  if (seedSig) seenSigs.add(seedSig);

  const fresh = [];
  const recentOverflow = [];

  for (const entry of candidates) {
    const track = entry?.track || entry;
    const sourceTag = entry?.sourceTag || 'genre';
    if (!track || !track.spotifyUri) continue;
    if (seenUris.has(track.spotifyUri)) continue;
    if (isJunkRecommendationTrack(track, seedTitle)) continue;

    const sig = normalizeSongSig(track.artist, track.title);
    if (sig && seenSigs.has(sig)) continue;

    seenUris.add(track.spotifyUri);
    if (sig) seenSigs.add(sig);

    const artistKey = normalizeArtistKey(track.artist);
    const baseScore = SOURCE_BASE_SCORE[sourceTag] ?? 25;
    const tasteBonus = artistKey && tasteSet.has(artistKey) ? 12 : 0;
    const popVal = Number.isFinite(Number(track.popularity)) ? Number(track.popularity) : 40;
    const popScore = Math.min(25, Math.max(0, popVal * 0.35));
    const jitter = Math.random() * 8;

    const scored = {
      track,
      artistKey,
      score: baseScore + tasteBonus + popScore + jitter,
    };

    const isRecent = recentUriSet.has(track.spotifyUri) || (sig && recentSigSet.has(sig));
    if (isRecent) {
      recentOverflow.push(scored);
    } else {
      fresh.push(scored);
    }
  }

  let selected = interleaveByArtist(fresh, {
    maxPerArtist,
    maxSeedArtist,
    seedArtistKey,
    limit,
  });

  if (selected.length < 6 && recentOverflow.length > 0) {
    const usedUris = new Set(selected.map((t) => t.spotifyUri));
    const extraCandidates = recentOverflow.filter((x) => !usedUris.has(x.track.spotifyUri));
    const initialArtistCounts = new Map();
    for (const t of selected) {
      const ak = normalizeArtistKey(t.artist);
      if (ak) initialArtistCounts.set(ak, (initialArtistCounts.get(ak) || 0) + 1);
    }
    const extra = interleaveByArtist(extraCandidates, {
      maxPerArtist,
      maxSeedArtist,
      seedArtistKey,
      limit: Math.max(0, limit - selected.length),
      initialArtistCounts,
    });
    selected = [...selected, ...extra].slice(0, limit);
  }

  return selected;
}

/**
 * Filtra y diversifica recomendaciones de radio de YouTube Music:
 * - Excluye la semilla y pistas recién escuchadas (`excludeIds`, `excludeSigs`).
 * - Filtra basura (karaoke, mixes largos, slowed/sped up no pedidos).
 * - Preserva relevancia de género manteniendo máx. `maxPerArtist` por artista y evitando consecutivos.
 */
export function diversifyYouTubeRadioTracks({
  tracks = [],
  seedVideoId = '',
  seedTitle = '',
  seedArtist = '',
  excludeIds = new Set(),
  excludeSigs = new Set(),
  tasteArtistKeys = new Set(),
  maxPerArtist = 2,
  limit = 25,
} = {}) {
  const cleanSeedId = String(seedVideoId || '').replace(/^yt_/, '').trim();
  const excludedIdSet = new Set(
    Array.from(excludeIds || []).map((id) => String(id || '').replace(/^yt_/, '').trim()).filter(Boolean)
  );
  if (cleanSeedId) excludedIdSet.add(cleanSeedId);
  const excludedSigSet = new Set(Array.from(excludeSigs || []).filter(Boolean));
  const tasteSet = new Set(
    Array.from(tasteArtistKeys || []).map((a) => normalizeArtistKey(a)).filter(Boolean)
  );
  const seedSig = seedTitle ? normalizeSongSig(seedArtist, seedTitle) : '';
  if (seedSig) excludedSigSet.add(seedSig);

  const seedArtistKey = normalizeArtistKey(seedArtist);
  const seenIds = new Set();
  const seenSigs = new Set();
  const fresh = [];
  const relaxed = [];

  for (let i = 0; i < tracks.length; i++) {
    const tr = tracks[i];
    if (!tr) continue;
    const vid = String(tr.youtubeId || tr.id || '').replace(/^yt_/, '').trim();
    if (!vid || seenIds.has(vid) || vid === cleanSeedId) continue;
    if (isJunkRecommendationTrack(tr, seedTitle)) continue;

    const sig = normalizeSongSig(tr.artist, tr.title);
    if (sig && seenSigs.has(sig)) continue;
    seenIds.add(vid);
    if (sig) seenSigs.add(sig);

    const artistKey = normalizeArtistKey(tr.artist);
    // Preservar el ranking natural de YouTube Music + afinidad con artistas escuchados recientemente
    const tasteBonus = artistKey && tasteSet.has(artistKey) ? 14 : 0;
    const relevanceScore = Math.max(0, 100 - i * 2) + tasteBonus + Math.random() * 4;
    const item = { track: tr, artistKey, score: relevanceScore };

    if (excludedIdSet.has(vid) || (sig && excludedSigSet.has(sig))) {
      relaxed.push(item);
    } else {
      fresh.push(item);
    }
  }

  let selected = interleaveByArtist(fresh, {
    maxPerArtist,
    maxSeedArtist: maxPerArtist,
    seedArtistKey,
    limit,
  });

  if (selected.length < 5 && relaxed.length > 0) {
    const usedIds = new Set(
      selected.map((t) => String(t.youtubeId || t.id || '').replace(/^yt_/, '').trim())
    );
    const extra = interleaveByArtist(
      relaxed.filter((x) => {
        const vid = String(x.track.youtubeId || x.track.id || '').replace(/^yt_/, '').trim();
        return vid && !usedIds.has(vid);
      }),
      {
        maxPerArtist,
        maxSeedArtist: maxPerArtist,
        seedArtistKey,
        limit: Math.max(0, limit - selected.length),
      }
    );
    selected = [...selected, ...extra].slice(0, limit);
  }

  return selected;
}
