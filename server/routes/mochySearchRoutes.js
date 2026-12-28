/**
 * mochySearchRoutes.js — Port 1:1 del motor de búsqueda de `ryukeicii/Mochy-Desktop`
 * (`core/src/youtube/search.rs` + `core/src/youtube/innertube.rs`):
 *
 *  - GET /api/mochy/search?q=...&filter=all|songs|videos|albums|artists|playlists&continuation=...
 *  - GET /api/mochy/search/suggestions?q=...
 *  - GET /api/mochy/moods
 *  - GET /api/mochy/moods/category?browseId=...&params=...
 */

import express from 'express';

const WEB_REMIX_CLIENT = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20250101.01.00',
  hl: 'es',
  gl: 'US',
};

const INNERTUBE_HEADERS = {
  'Content-Type': 'application/json',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
  'X-YouTube-Client-Name': '67',
  'X-YouTube-Client-Version': WEB_REMIX_CLIENT.clientVersion,
};

// Exact InnerTube `params` tokens from `ryukeicii/Mochy-Desktop/core/src/youtube/innertube.rs`
const FILTER_PARAMS = {
  songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==',
  videos: 'EgWKAQIQAWoKEAkQChAFEAMQBA==',
  albums: 'EgWKAQIYAWoKEAkQChAFEAMQBA==',
  artists: 'EgWKAQIgAWoKEAkQChAFEAMQBA==',
  playlists_featured: 'EgeKAQQoADgBagwQDhAKEAMQBRAJEAQ=',
  playlists_community: 'EgeKAQQoAEABagoQAxAEEAoQCRAF',
};

const VARIANT_WORDS = new Set([
  'video', 'mv', 'official', 'live', 'remix', 'cover', 'karaoke', 'sped', 'slowed',
  'reverb', 'nightcore', 'acoustic', 'instrumental', '8d', 'mashup', 'reaction',
  'lyrics', 'lyric', 'concert', 'tour', 'tiktok', 'mmv', 'amv', 'parody', 'tribute',
  'lullaby', 'piano', 'guitar', 'drum', 'bass', 'hour', 'loop', 'edit', 'extended',
  'clean', 'radio', 'demo', 'unplugged',
]);

const VIDEO_INTENT_WORDS = new Set([
  'video', 'mv', 'live', 'concert', 'tour', 'performance', 'clip', 'session',
  'tiny', 'desk', 'colors', 'vevo', 'mmv', 'amv', 'reaction',
]);

const VIDEO_MUSIC_TYPES = new Set([
  'MUSIC_VIDEO_TYPE_OMV',
  'MUSIC_VIDEO_TYPE_UGC',
  'MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC',
]);

const searchCache = new Map();
const suggestCache = new Map();
let moodsCache = { data: null, ts: 0 };
const categoryCache = new Map();
const artistCache = new Map();
const homeCache = new Map();
const albumCache = new Map();
const playlistCache = new Map();
let visitorDataCache = { value: null, ts: 0 };
let visitorDataInFlight = null;

function getCached(map, key, ttlMs) {
  const hit = map.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data;
  return null;
}

function setCached(map, key, data, maxSize = 120) {
  if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { data, ts: Date.now() });
}

// ── Text folding & popularity helpers (exact port of search.rs) ─────────────────────────

export function foldPhrase(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function searchWords(raw) {
  const p = foldPhrase(raw);
  return p ? p.split(/\s+/) : [];
}

function coreTitleWords(raw) {
  const cleaned = String(raw || '').replace(/(\([^)]*\)|\[[^\]]*\]|【[^】]*】|「[^」]*」)/g, ' ');
  return searchWords(cleaned);
}

export function parsePopularity(text) {
  const lower = String(text || '').toLowerCase();
  const isMetric =
    lower.includes('play') ||
    lower.includes('view') ||
    lower.includes('audience') ||
    lower.includes('listener') ||
    lower.includes('subscriber') ||
    lower.includes('reproduccion') ||
    lower.includes('vista') ||
    lower.includes('oyente') ||
    lower.includes('suscriptor');
  if (!isMetric) return 0;
  const m = lower.match(/(\d+(?:[.,]\d+)?)\s*([bmk])?/);
  if (!m) return 0;
  const num = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) return 0;
  const mult = m[2] === 'b' ? 1e9 : m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1;
  return Math.round(num * mult);
}

function parseDurationSeconds(text) {
  const s = String(text || '').trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  if (m[3] !== undefined) {
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

function isMetaToken(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  const lower = t.toLowerCase();
  if (
    [
      'song', 'canción', 'cancion', 'video', 'vídeo', 'episode', 'episodio',
      'podcast', 'single', 'sencillo', 'album', 'álbum', 'ep', 'artist',
      'artista', 'playlist', 'lista', 'profile', 'perfil', '•', '·', '-',
    ].includes(lower)
  ) {
    return true;
  }
  if (parsePopularity(t) > 0) return true;
  if (/\b(songs?|tracks?|canciones|pistas)\s*$/i.test(lower)) return true;
  if (/^\d{4}$/.test(t)) return true;
  if (parseDurationSeconds(t) !== null) return true;
  return false;
}

export function parseYouTubeUrl(input) {
  const raw = String(input || '').trim();
  if (!raw.includes('youtu.be') && !raw.includes('youtube.com')) return null;
  const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'youtu.be' && host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;
  const validVid = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id);

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0];
    return validVid(id) ? { kind: 'video', id } : null;
  }
  const v = parsed.searchParams.get('v');
  if (validVid(v)) return { kind: 'video', id: v };
  const segs = parsed.pathname.split('/').filter(Boolean);
  if (['shorts', 'live', 'embed'].includes(segs[0]) && validVid(segs[1])) {
    return { kind: 'video', id: segs[1] };
  }
  if (segs[0] === 'channel' && segs[1]?.startsWith('UC') && segs[1].length >= 10) {
    return { kind: 'artist', id: segs[1] };
  }
  if (segs[0] === 'browse' && segs[1]) {
    if (segs[1].startsWith('MPREb_')) return { kind: 'album', id: segs[1] };
    if (segs[1].startsWith('UC')) return { kind: 'artist', id: segs[1] };
    if (segs[1].startsWith('VL')) return { kind: 'playlist', id: segs[1].slice(2) };
  }
  const list = parsed.searchParams.get('list');
  if (list) return { kind: 'playlist', id: list };
  return null;
}

// ── InnerTube HTTP & JSON parsing helpers ────────────────────────────────────────────────

async function ensureVisitorData() {
  if (visitorDataCache.value && Date.now() - visitorDataCache.ts < 30 * 60 * 1000) {
    return visitorDataCache.value;
  }
  if (visitorDataInFlight) return visitorDataInFlight;
  visitorDataInFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch('https://music.youtube.com/sw.js_data', {
        headers: {
          'User-Agent': INNERTUBE_HEADERS['User-Agent'],
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
        },
        signal: controller.signal,
      });
      if (!resp.ok) return null;
      const text = await resp.text();
      if (text.length <= 5) return null;
      const parsed = JSON.parse(text.slice(5));
      const arr = parsed?.[0]?.[2];
      if (Array.isArray(arr)) {
        const found = arr.find(
          (v) => typeof v === 'string' && (v.startsWith('Cgt') || v.startsWith('Cgs'))
        );
        if (found) {
          visitorDataCache = { value: found, ts: Date.now() };
          return found;
        }
      }
      return null;
    } catch {
      return visitorDataCache.value || null;
    } finally {
      clearTimeout(timer);
      visitorDataInFlight = null;
    }
  })();
  return visitorDataInFlight;
}

async function ytMusicPost(endpoint, body, queryParams = {}, opts = {}) {
  const qs = new URLSearchParams({ prettyPrint: 'false', ...queryParams });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 8000);
  const visitorData = opts.skipVisitor ? null : await ensureVisitorData();
  const headers = { ...INNERTUBE_HEADERS };
  const client = visitorData
    ? { ...WEB_REMIX_CLIENT, visitorData }
    : WEB_REMIX_CLIENT;
  if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;
  try {
    const resp = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?${qs.toString()}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ context: { client }, ...body }),
      signal: controller.signal,
    });
    if (!resp.ok) throw new Error(`InnerTube ${endpoint} HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function getRunsText(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r?.text || '').join('');
  return '';
}

function bestThumb(renderer) {
  const thumbs =
    renderer?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    renderer?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
    renderer?.thumbnail?.thumbnails ||
    [];
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  const url = String(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '');
  if (!url) return '';
  if (url.includes('googleusercontent.com')) {
    return url.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-p-l95-rj');
  }
  return url;
}

function isExplicitRenderer(renderer) {
  const badges = renderer?.badges || renderer?.subtitleBadges || [];
  if (!Array.isArray(badges)) return false;
  return badges.some(
    (b) =>
      b?.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE' ||
      /explicit/i.test(String(b?.musicInlineBadgeRenderer?.accessibilityData?.accessibilityData?.label || ''))
  );
}

function extractContinuation(container) {
  if (!container) return null;
  const conts = Array.isArray(container) ? container : container?.continuations;
  if (Array.isArray(conts) && conts.length > 0) {
    const first = conts[0];
    const tok =
      first?.nextContinuationData?.continuation ||
      first?.nextRadioContinuationData?.continuation ||
      first?.reloadContinuationData?.continuation ||
      null;
    if (tok) return tok;
    const last = conts[conts.length - 1];
    const itemTok = last?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (itemTok) return itemTok;
  }
  const contents = container?.contents;
  if (Array.isArray(contents) && contents.length > 0) {
    const last = contents[contents.length - 1];
    const itemTok = last?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (itemTok) return itemTok;
  }
  return null;
}

function getPlayButtonEndpoint(overlayNode) {
  const play =
    overlayNode?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint;
  if (!play) return null;
  return play.watchPlaylistEndpoint || play.watchEndpoint || null;
}

/**
 * Port 1:1 de `renderers::two_row_item` de `Mochy-Desktop` (`core/src/youtube/renderers.rs`).
 * Clasifica tarjetas de Home/Secciones en song, video, album, playlist (incl. Mixes/Radios) o artist.
 */
function parseHomeTwoRowItem(r) {
  if (!r) return null;
  const titleRuns = r.title?.runs || [];
  const title = titleRuns.map((x) => x?.text || '').join('').trim();
  if (!title) return null;

  const nav = r.navigationEndpoint || {};
  const subRuns = r.subtitle?.runs || [];
  const subParts = subRuns
    .map((x) => String(x?.text || '').trim())
    .filter((t) => t && t !== '•' && t !== '·');
  const subText = subParts.join(' · ');
  const thumbnail = bestThumb(r);
  const explicit = isExplicitRenderer(r);

  // 1) Watch endpoint direct (Song or Music Video)
  const watchEp = nav.watchEndpoint;
  if (watchEp?.videoId) {
    const mvt =
      watchEp?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType || '';
    const isVideo = VIDEO_MUSIC_TYPES.has(mvt);
    const artistRuns = subRuns.filter((run, idx) => {
      const t = String(run?.text || '').trim();
      if (!t || t === '•' || t === '·' || isMetaToken(t)) return false;
      const bId = run?.navigationEndpoint?.browseEndpoint?.browseId || '';
      if (bId.startsWith('MPREb_')) return false;
      return bId.length > 0 || idx % 2 === 0;
    });
    const artist =
      artistRuns.map((x) => String(x?.text || '').trim()).filter(Boolean).join(', ') ||
      subParts.find((t) => !isMetaToken(t)) ||
      'YouTube Music';
    const albumRun = subRuns.find((run) =>
      String(run?.navigationEndpoint?.browseEndpoint?.browseId || '').startsWith('MPREb_')
    );
    return {
      kind: isVideo ? 'video' : 'song',
      id: watchEp.videoId,
      youtubeId: watchEp.videoId,
      title,
      artist,
      album: albumRun ? String(albumRun.text || '').trim() : '',
      duration: 0,
      explicit,
      musicVideoType: mvt || undefined,
      isVideo,
      subtitle: subText || artist,
      thumbnail: thumbnail || `https://i.ytimg.com/vi/${watchEp.videoId}/hqdefault.jpg`,
    };
  }

  // 2) Watch Playlist endpoint direct (Mixes y Radios de YouTube Music en Home)
  const watchPlId =
    nav.watchPlaylistEndpoint?.playlistId ||
    getPlayButtonEndpoint(r.thumbnailOverlay)?.playlistId ||
    '';
  const browseEp = nav.browseEndpoint;
  const browseId = browseEp?.browseId || '';
  const pageType =
    browseEp?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';

  if (!browseId && watchPlId) {
    return {
      kind: 'playlist',
      id: watchPlId,
      playlistId: watchPlId,
      title,
      author: subParts[0] || 'YouTube Music',
      subtitle: subText || 'Mix de YouTube Music',
      thumbnail,
      isRadio: true,
    };
  }

  if (!browseId) return null;

  // 3) Album
  if (
    pageType === 'MUSIC_PAGE_TYPE_ALBUM' ||
    pageType === 'MUSIC_PAGE_TYPE_AUDIOBOOK' ||
    browseId.startsWith('MPREb_')
  ) {
    const yearTok = subParts.find((t) => /^\d{4}$/.test(t)) || null;
    const artistRuns = subRuns.filter((run) => {
      const bid = run?.navigationEndpoint?.browseEndpoint?.browseId || '';
      return bid.startsWith('UC');
    });
    const fallbackArtists = subParts.filter((t) => !isMetaToken(t));
    const artist =
      artistRuns.length > 0
        ? artistRuns.map((x) => String(x?.text || '').trim()).join(', ')
        : fallbackArtists.join(', ') || 'Álbum';
    return {
      kind: 'album',
      id: browseId,
      browseId,
      playlistId: watchPlId || undefined,
      title,
      artist,
      year: yearTok ? Number(yearTok) : null,
      subtitle: subText || artist,
      explicit,
      thumbnail,
    };
  }

  // 4) Artist
  if (
    pageType === 'MUSIC_PAGE_TYPE_ARTIST' ||
    pageType === 'MUSIC_PAGE_TYPE_LIBRARY_ARTIST' ||
    pageType === 'MUSIC_PAGE_TYPE_USER_CHANNEL' ||
    browseId.startsWith('UC')
  ) {
    return {
      kind: 'artist',
      id: browseId,
      browseId,
      title: String(titleRuns[titleRuns.length - 1]?.text || title).trim(),
      subtitle: subText || 'Artista',
      thumbnail,
    };
  }

  // 5) Playlist / Mix / Radio
  if (
    pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' ||
    browseId.startsWith('VL') ||
    browseId.startsWith('PL') ||
    browseId.startsWith('RDCLAK') ||
    browseId.startsWith('RDAMVM') ||
    browseId.startsWith('RDTMAK') ||
    browseId.startsWith('OLAK5uy_')
  ) {
    const cleanId = browseId.startsWith('VL') ? browseId.slice(2) : browseId;
    const author = subParts[0] || 'YouTube Music';
    return {
      kind: 'playlist',
      id: cleanId,
      playlistId: cleanId,
      title,
      author,
      subtitle: subText || 'Playlist',
      thumbnail,
      isRadio: /^RD/i.test(cleanId),
    };
  }

  // Fallback radio playlist overlay
  if (watchPlId) {
    return {
      kind: 'playlist',
      id: watchPlId,
      playlistId: watchPlId,
      title,
      author: subParts[0] || 'YouTube Music',
      subtitle: subText || 'Mix',
      thumbnail,
      isRadio: /^RD/i.test(watchPlId),
    };
  }

  return null;
}

/**
 * Port 1:1 de `renderers::queue_item` de `Mochy-Desktop` para radios/mixes (`RD...`) y fallback de álbumes.
 */
function parseQueueItem(renderer) {
  if (!renderer) return null;
  const videoId = renderer.videoId || '';
  const title = getRunsText(renderer.title).trim();
  if (!videoId || !title) return null;

  const bylineRuns = renderer.longBylineText?.runs || renderer.shortBylineText?.runs || [];
  const groups = [[]];
  for (const r of bylineRuns) {
    if (r?.text === ' • ') groups.push([]);
    else groups[groups.length - 1].push(r);
  }
  const artistRuns = (groups[0] || []).filter(
    (r, idx) => idx % 2 === 0 && parseDurationSeconds(r?.text) === null
  );
  const artist =
    artistRuns.map((r) => String(r?.text || '').trim()).filter(Boolean).join(', ') ||
    'YouTube Music';
  const albumRun = groups[1]?.[0];
  const album = albumRun?.text ? String(albumRun.text).trim() : '';
  const durStr = getRunsText(renderer.lengthText).trim();
  const duration = durStr ? parseDurationSeconds(durStr) || 0 : 0;
  const thumbs = renderer.thumbnail?.thumbnails || [];
  const rawThumb = String(thumbs[thumbs.length - 1]?.url || '');
  const thumbnail = rawThumb
    ? rawThumb.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj')
    : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const mvt =
    renderer.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
      ?.watchEndpointMusicConfig?.musicVideoType || '';

  return {
    kind: VIDEO_MUSIC_TYPES.has(mvt) ? 'video' : 'song',
    id: `yt_${videoId}`,
    youtubeId: videoId,
    title,
    artist,
    album,
    duration,
    explicit: isExplicitRenderer(renderer),
    musicVideoType: mvt || undefined,
    isVideo: VIDEO_MUSIC_TYPES.has(mvt),
    thumbnail,
  };
}

/**
 * Port 1:1 de `renderers::section` de `Mochy-Desktop`.
 */
function parseHomeSection(content) {
  if (!content) return null;
  if (content.musicCarouselShelfRenderer) {
    const shelf = content.musicCarouselShelfRenderer;
    const header = shelf.header?.musicCarouselShelfBasicHeaderRenderer || {};
    const title = getRunsText(header.title).trim();
    if (!title) return null;
    const items = [];
    for (const entry of shelf.contents || []) {
      if (entry?.musicTwoRowItemRenderer) {
        const it = parseHomeTwoRowItem(entry.musicTwoRowItemRenderer);
        if (it) items.push(it);
      } else if (entry?.musicResponsiveListItemRenderer) {
        const parsed = parseListItem(entry.musicResponsiveListItemRenderer, null);
        if (parsed?.item) items.push(parsed.item);
      }
    }
    if (items.length === 0) return null;
    const moreEp = header.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint;
    return {
      title,
      label: getRunsText(header.strapline).trim() || null,
      thumbnail: bestThumb(header) || null,
      moreBrowseId: moreEp?.browseId || null,
      moreParams: moreEp?.params || null,
      items,
    };
  }
  if (content.musicShelfRenderer) {
    const shelf = content.musicShelfRenderer;
    const items = [];
    for (const entry of shelf.contents || []) {
      if (entry?.musicResponsiveListItemRenderer) {
        const parsed = parseListItem(entry.musicResponsiveListItemRenderer, null);
        if (parsed?.item) items.push(parsed.item);
      }
    }
    if (items.length === 0) return null;
    const moreEp = shelf.bottomEndpoint?.browseEndpoint;
    return {
      title: getRunsText(shelf.title).trim() || 'Recomendados',
      label: null,
      thumbnail: null,
      moreBrowseId: moreEp?.browseId || null,
      moreParams: moreEp?.params || null,
      items,
    };
  }
  return null;
}

function parseListItem(r, fallbackArtist = null) {
  if (!r) return null;
  const flexCols = Array.isArray(r.flexColumns) ? r.flexColumns : [];
  const titleRuns = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const subRuns = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
  const thirdRuns = flexCols[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];

  const title = titleRuns.map((x) => x?.text || '').join('').trim();
  if (!title) return null;

  const nav = r.navigationEndpoint || titleRuns[0]?.navigationEndpoint || {};
  const watchEp =
    r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint ||
    nav.watchEndpoint ||
    null;
  const browseEp = nav.browseEndpoint || null;
  const browseId = browseEp?.browseId || '';
  const pageType =
    browseEp?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';

  const thumbnail = bestThumb(r);
  const explicit = isExplicitRenderer(r);
  const allSubTokens = [...subRuns, ...thirdRuns].map((x) => String(x?.text || '').trim()).filter(Boolean);
  let popularity = 0;
  for (const tok of allSubTokens) {
    const p = parsePopularity(tok);
    if (p > popularity) popularity = p;
  }

  // 1) Artist
  if (pageType === 'MUSIC_PAGE_TYPE_ARTIST' || (!watchEp?.videoId && browseId.startsWith('UC'))) {
    const cleanSubs = allSubTokens.filter((t) => t !== '•' && t !== '·');
    return {
      item: {
        kind: 'artist',
        id: browseId || `artist-${foldPhrase(title)}`,
        browseId: browseId || undefined,
        title,
        subtitle: cleanSubs.join(' · ') || 'Artista',
        thumbnail,
      },
      popularity,
    };
  }

  // 2) Album
  if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || (!watchEp?.videoId && browseId.startsWith('MPREb_'))) {
    let year = null;
    const artists = [];
    for (const run of subRuns) {
      const txt = String(run?.text || '').trim();
      if (!txt || txt === '•' || txt === '·') continue;
      if (/^\d{4}$/.test(txt)) {
        year = Number(txt);
        continue;
      }
      if (!isMetaToken(txt)) {
        artists.push({
          name: txt,
          id: run?.navigationEndpoint?.browseEndpoint?.browseId || undefined,
        });
      }
    }
    const artistNames = artists.map((a) => a.name).join(', ') || fallbackArtist || '';
    return {
      item: {
        kind: 'album',
        id: browseId,
        browseId,
        title,
        artist: artistNames,
        subtitle: [artistNames, year].filter(Boolean).join(' · ') || 'Álbum',
        year,
        explicit,
        thumbnail,
      },
      popularity,
    };
  }

  // 3) Playlist
  if (
    pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' ||
    (!watchEp?.videoId && (browseId.startsWith('VL') || browseId.startsWith('PL') || browseId.startsWith('RDCLAK')))
  ) {
    const cleanId = browseId.startsWith('VL') ? browseId.slice(2) : browseId;
    const cleanSubs = allSubTokens.filter(
      (t) => t !== '•' && t !== '·' && !/^(playlist|lista)$/i.test(t)
    );
    return {
      item: {
        kind: 'playlist',
        id: cleanId,
        playlistId: cleanId,
        title,
        author: cleanSubs[0] || '',
        subtitle: cleanSubs.join(' · ') || 'Playlist',
        thumbnail,
      },
      popularity,
    };
  }

  // 4) Song or Video
  const videoId = watchEp?.videoId || r.playlistItemData?.videoId || '';
  if (!videoId) return null;

  const musicVideoType =
    watchEp?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType || null;
  let duration = null;
  let album = null;
  const artists = [];
  let explicitVideoHint = false;

  for (const run of subRuns) {
    const txt = String(run?.text || '').trim();
    if (!txt || txt === '•' || txt === '·') continue;
    if (/^(video|vídeo)$/i.test(txt)) {
      explicitVideoHint = true;
      continue;
    }
    const dur = parseDurationSeconds(txt);
    if (dur !== null) {
      duration = dur;
      continue;
    }
    const runPageType =
      run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType || '';
    const runBrowseId = run?.navigationEndpoint?.browseEndpoint?.browseId || '';
    if (runPageType === 'MUSIC_PAGE_TYPE_ALBUM' || runBrowseId.startsWith('MPREb_')) {
      album = { name: txt, id: runBrowseId };
      continue;
    }
    if (runPageType === 'MUSIC_PAGE_TYPE_ARTIST' || runBrowseId.startsWith('UC') || !isMetaToken(txt)) {
      artists.push({ name: txt, id: runBrowseId || undefined });
    }
  }
  if (duration === null) {
    for (const run of thirdRuns) {
      const dur = parseDurationSeconds(run?.text);
      if (dur !== null) {
        duration = dur;
        break;
      }
    }
  }

  const artistStr = artists.map((a) => a.name).join(', ') || fallbackArtist || 'YouTube Music';
  const isVideo =
    musicVideoType === 'MUSIC_VIDEO_TYPE_OMV' ||
    musicVideoType === 'MUSIC_VIDEO_TYPE_UGC' ||
    (musicVideoType !== 'MUSIC_VIDEO_TYPE_ATV' && explicitVideoHint);

  return {
    item: {
      kind: isVideo ? 'video' : 'song',
      id: videoId,
      youtubeId: videoId,
      title,
      artist: artistStr,
      artists,
      album: album?.name || '',
      albumId: album?.id || undefined,
      duration: duration || 0,
      explicit,
      musicVideoType,
      isVideo,
      subtitle: [artistStr, album?.name && album.name.toLowerCase() !== title.toLowerCase() ? album.name : '']
        .filter(Boolean)
        .join(' · '),
      thumbnail: thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    },
    popularity,
  };
}

function parseTopCard(card) {
  if (!card) return null;
  const title = getRunsText(card.title).trim();
  if (!title) return null;
  const subRuns = card.subtitle?.runs || [];
  const subTokens = subRuns.map((r) => String(r?.text || '').trim()).filter((t) => t && t !== '•' && t !== '·');
  let popularity = 0;
  for (const tok of subTokens) {
    const p = parsePopularity(tok);
    if (p > popularity) popularity = p;
  }

  const titleNav = card.title?.runs?.[0]?.navigationEndpoint || card.onTap || {};
  const playNav =
    card.buttons?.[0]?.buttonRenderer?.command ||
    card.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint ||
    {};
  const watchEp = titleNav.watchEndpoint || playNav.watchEndpoint || null;
  const browseEp = titleNav.browseEndpoint || null;
  const browseId = browseEp?.browseId || '';
  const pageType =
    browseEp?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
  const thumbnail = bestThumb(card);
  const explicit = isExplicitRenderer(card);

  if (pageType === 'MUSIC_PAGE_TYPE_ARTIST' || browseId.startsWith('UC')) {
    return {
      item: {
        kind: 'artist',
        id: browseId || `artist-${foldPhrase(title)}`,
        browseId: browseId || undefined,
        title,
        subtitle: subTokens.join(' · ') || 'Artista',
        thumbnail,
      },
      popularity,
    };
  }
  if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || browseId.startsWith('MPREb_')) {
    const cleanSubs = subTokens.filter((t) => !isMetaToken(t));
    const yearTok = subTokens.find((t) => /^\d{4}$/.test(t));
    return {
      item: {
        kind: 'album',
        id: browseId,
        browseId,
        title,
        artist: cleanSubs[0] || '',
        subtitle: [cleanSubs[0], yearTok].filter(Boolean).join(' · ') || 'Álbum',
        year: yearTok ? Number(yearTok) : null,
        explicit,
        thumbnail,
      },
      popularity,
    };
  }
  if (pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' || browseId.startsWith('VL') || browseId.startsWith('PL')) {
    const cleanId = browseId.startsWith('VL') ? browseId.slice(2) : browseId;
    return {
      item: {
        kind: 'playlist',
        id: cleanId,
        playlistId: cleanId,
        title,
        author: subTokens.find((t) => !isMetaToken(t)) || '',
        subtitle: subTokens.filter((t) => !/^(playlist|lista)$/i.test(t)).join(' · ') || 'Playlist',
        thumbnail,
      },
      popularity,
    };
  }
  if (watchEp?.videoId) {
    const mvt =
      watchEp?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType || null;
    const durTok = subTokens.find((t) => parseDurationSeconds(t) !== null);
    const artistToks = subTokens.filter((t) => !isMetaToken(t));
    const artistStr = artistToks[0] || 'YouTube Music';
    const isVideo = mvt === 'MUSIC_VIDEO_TYPE_OMV' || mvt === 'MUSIC_VIDEO_TYPE_UGC';
    return {
      item: {
        kind: isVideo ? 'video' : 'song',
        id: watchEp.videoId,
        youtubeId: watchEp.videoId,
        title,
        artist: artistStr,
        album: '',
        duration: durTok ? parseDurationSeconds(durTok) || 0 : 0,
        explicit,
        musicVideoType: mvt,
        isVideo,
        subtitle: artistStr,
        thumbnail: thumbnail || `https://i.ytimg.com/vi/${watchEp.videoId}/hqdefault.jpg`,
      },
      popularity,
    };
  }
  return null;
}

// ── Ranking & Top Result Selection (exact port of search.rs) ─────────────────────────────

function itemKey(item) {
  return `${item.kind}:${item.id}`;
}

function scoreCandidate(c, qWords, qPhrase, qSet, wantsVideo, wantsAlbum, wantsPlaylist) {
  const rawTitle = c.item.title || '';
  const titleWords = searchWords(rawTitle);
  const coreWords = coreTitleWords(rawTitle);
  const titlePhrase = titleWords.join(' ');
  const corePhrase = coreWords.join(' ');
  const creditWords = searchWords(c.item.artist || c.item.author || '');
  const albumWords = searchWords(c.item.album || '');

  const known = new Set([...titleWords, ...creditWords]);
  let matched = 0;
  let prefixMatched = 0;
  for (const qw of qWords) {
    if (known.has(qw)) {
      matched += 1;
    } else if ([...known].some((k) => k.startsWith(qw) || (qw.length >= 4 && qw.startsWith(k)))) {
      prefixMatched += 1;
    } else if (albumWords.includes(qw)) {
      prefixMatched += 1;
    }
  }

  const total = Math.max(1, qWords.length);
  let score = Math.trunc((matched * 120 + prefixMatched * 60) / total);
  if (matched === qWords.length) score += 55;

  if (titlePhrase === qPhrase) score += 140;
  else if (corePhrase && corePhrase === qPhrase) score += 105;
  else if (titlePhrase && (titlePhrase.startsWith(qPhrase) || qPhrase.startsWith(titlePhrase))) score += 45;

  const titleHits = qWords.filter((w) => titleWords.includes(w)).length;
  const creditHits = qWords.filter((w) => creditWords.includes(w)).length;
  if (titleHits > 0 && creditHits > 0 && matched === qWords.length) score += 85;

  if (c.item.kind === 'song' || c.item.kind === 'video') {
    const mvt = c.item.musicVideoType;
    if (wantsVideo) {
      if (mvt === 'MUSIC_VIDEO_TYPE_OMV') score += 55;
      else if (mvt === 'MUSIC_VIDEO_TYPE_UGC') score += 15;
    } else if (mvt === 'MUSIC_VIDEO_TYPE_ATV') {
      score += 65;
    } else if (mvt === 'MUSIC_VIDEO_TYPE_OMV') {
      score -= 25;
    } else if (mvt === 'MUSIC_VIDEO_TYPE_UGC') {
      score -= 75;
    }
    for (const tw of titleWords) {
      if (VARIANT_WORDS.has(tw) && !qSet.has(tw)) score -= 32;
    }
    for (const cw of creditWords) {
      if (['karaoke', 'covers', 'tribute', 'lullaby'].includes(cw) && !qSet.has(cw)) score -= 50;
    }
    if (c.item.album) score += 8;
    if (c.item.duration > 0) score += 4;
  } else if (c.item.kind === 'artist') {
    if (c.popularity > 0 && c.popularity < 500 && !c.fromCard) score -= 120;
    if (titlePhrase === qPhrase && (c.fromCard || c.popularity >= 10_000)) score += 40;
  } else if (c.item.kind === 'album') {
    if (wantsAlbum) score += 75;
  } else if (c.item.kind === 'playlist') {
    if (wantsPlaylist) score += 60;
    else score -= 25;
  }

  if (c.popularity > 0) {
    score += Math.round(Math.log10(c.popularity) * 11);
  }
  if (c.fromCard) score += 22;
  score += Math.max(0, 18 - c.order);
  return score;
}

function dedupCandidates(candidates) {
  const out = [];
  const index = new Map();
  for (const cand of candidates) {
    if (!cand?.item?.id) continue;
    const k = itemKey(cand.item);
    const pos = index.get(k);
    if (pos !== undefined) {
      const ex = out[pos];
      ex.popularity = Math.max(ex.popularity, cand.popularity);
      ex.fromCard = ex.fromCard || cand.fromCard;
      if ((ex.item.kind === 'song' || ex.item.kind === 'video') && cand.item.kind === ex.item.kind) {
        if (!ex.item.album && cand.item.album) ex.item.album = cand.item.album;
        if (!ex.item.duration && cand.item.duration) ex.item.duration = cand.item.duration;
        if (!ex.item.explicit && cand.item.explicit) ex.item.explicit = true;
        if (!ex.item.thumbnail && cand.item.thumbnail) ex.item.thumbnail = cand.item.thumbnail;
      }
    } else {
      index.set(k, out.length);
      out.push(cand);
    }
  }
  return out;
}

function pickTopResult(candidates, query) {
  if (!candidates.length) return null;
  const qWords = searchWords(query);
  if (!qWords.length) return candidates[0].item;
  const qPhrase = qWords.join(' ');
  const qSet = new Set(qWords);
  const wantsVideo = qWords.some((w) => VIDEO_INTENT_WORDS.has(w));
  const wantsAlbum = qSet.has('album') || qSet.has('ep') || qSet.has('soundtrack') || qSet.has('ost');
  const wantsPlaylist = qSet.has('playlist') || qSet.has('mix');

  if (!wantsVideo && !wantsAlbum && !wantsPlaylist) {
    const exactArtists = candidates.filter(
      (c) =>
        c.item.kind === 'artist' &&
        foldPhrase(c.item.title) === qPhrase &&
        (c.fromCard || c.order <= 3 || c.popularity >= 10_000)
    );
    if (exactArtists.length > 0) {
      exactArtists.sort(
        (a, b) => Number(b.fromCard) - Number(a.fromCard) || b.popularity - a.popularity || a.order - b.order
      );
      return exactArtists[0].item;
    }
  }

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const c of candidates) {
    const s = scoreCandidate(c, qWords, qPhrase, qSet, wantsVideo, wantsAlbum, wantsPlaylist);
    if (
      s > bestScore ||
      (s === bestScore && (c.popularity > best.popularity || (c.popularity === best.popularity && c.order < best.order)))
    ) {
      best = c;
      bestScore = s;
    }
  }

  // Swap music video top result to official studio audio companion when not explicitly asking for a video
  if (!wantsVideo && best.item.kind === 'video') {
    const vidArtist = foldPhrase(best.item.artist);
    const vidTitle = foldPhrase(best.item.title);
    const companion = candidates
      .filter(
        (c) =>
          c.item.kind === 'song' &&
          foldPhrase(c.item.artist) === vidArtist &&
          (vidTitle.includes(foldPhrase(c.item.title)) || foldPhrase(c.item.title).includes(vidTitle))
      )
      .sort((a, b) => b.popularity - a.popularity || a.order - b.order)[0];
    if (companion) return companion.item;
  }

  return best.item;
}

function rankSongs(candidates, query) {
  const qWords = searchWords(query);
  if (!qWords.length) return candidates;
  const qPhrase = qWords.join(' ');
  const qSet = new Set(qWords);
  const wantsVideo = qWords.some((w) => VIDEO_INTENT_WORDS.has(w));
  return [...candidates].sort((a, b) => {
    const sa = scoreCandidate(a, qWords, qPhrase, qSet, wantsVideo, false, false);
    const sb = scoreCandidate(b, qWords, qPhrase, qSet, wantsVideo, false, false);
    return sb - sa || b.popularity - a.popularity || a.order - b.order;
  });
}

async function searchFilteredCandidates(query, params) {
  const data = await ytMusicPost('search', { query, params });
  const contents =
    data?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer
      ?.contents || [];
  const shelf = contents.find((c) => c?.musicShelfRenderer)?.musicShelfRenderer;
  if (!shelf) return { candidates: [], continuation: null };
  const rows = Array.isArray(shelf.contents) ? shelf.contents : [];
  const candidates = [];
  for (let i = 0; i < rows.length; i += 1) {
    const parsed = parseListItem(rows[i]?.musicResponsiveListItemRenderer);
    if (parsed) {
      candidates.push({ item: parsed.item, order: i, fromCard: false, popularity: parsed.popularity });
    }
  }
  return { candidates, continuation: extractContinuation(shelf) };
}

async function searchContinuation(token) {
  const data = await ytMusicPost('search', {}, { continuation: token, ctoken: token });
  const shelf = data?.continuationContents?.musicShelfContinuation;
  if (!shelf) return { items: [], continuation: null };
  const rows = Array.isArray(shelf.contents) ? shelf.contents : [];
  const items = [];
  for (const row of rows) {
    const parsed = parseListItem(row?.musicResponsiveListItemRenderer);
    if (parsed) items.push(parsed.item);
  }
  return { items, continuation: extractContinuation(shelf) };
}

async function searchSummary(query) {
  // Exact Mochy `tokio::join!`: unfiltered summary + filtered official studio songs
  const [summaryData, songsRes] = await Promise.all([
    ytMusicPost('search', { query }),
    searchFilteredCandidates(query, FILTER_PARAMS.songs).catch(() => ({ candidates: [], continuation: null })),
  ]);

  const contents =
    summaryData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer
      ?.contents || [];

  let correctedQuery = null;
  let didYouMean = null;
  const candidates = [];
  let order = 0;

  for (const content of contents) {
    if (content?.musicCardShelfRenderer) {
      const card = content.musicCardShelfRenderer;
      const topCard = parseTopCard(card);
      let cardArtist = null;
      if (topCard) {
        if (topCard.item.kind === 'artist') cardArtist = topCard.item.title;
        candidates.push({ item: topCard.item, order: order++, fromCard: true, popularity: topCard.popularity });
      }
      for (const entry of card.contents || []) {
        const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, cardArtist);
        if (parsed) {
          candidates.push({ item: parsed.item, order: order++, fromCard: false, popularity: parsed.popularity });
        }
      }
    } else if (content?.itemSectionRenderer) {
      for (const entry of content.itemSectionRenderer.contents || []) {
        if (entry?.showingResultsForRenderer) {
          correctedQuery = getRunsText(entry.showingResultsForRenderer.correctedQuery).trim() || null;
        } else if (entry?.didYouMeanRenderer) {
          didYouMean = getRunsText(entry.didYouMeanRenderer.correctedQuery).trim() || null;
        } else if (entry?.musicResponsiveListItemRenderer) {
          const parsed = parseListItem(entry.musicResponsiveListItemRenderer);
          if (parsed) {
            candidates.push({ item: parsed.item, order: order++, fromCard: false, popularity: parsed.popularity });
          }
        }
      }
    } else if (content?.musicShelfRenderer) {
      for (const entry of content.musicShelfRenderer.contents || []) {
        const parsed = parseListItem(entry?.musicResponsiveListItemRenderer);
        if (parsed) {
          candidates.push({ item: parsed.item, order: order++, fromCard: false, popularity: parsed.popularity });
        }
      }
    }
  }

  // Merge top 12 official studio songs to enrich album, duration, explicit & popularity
  for (const sc of songsRes.candidates.slice(0, 12)) {
    candidates.push({ ...sc, order: order++ });
  }

  const effectiveQuery = correctedQuery || query;
  const deduped = dedupCandidates(candidates);
  const top = pickTopResult(deduped, effectiveQuery);
  const topKey = top ? itemKey(top) : null;
  const topTitleFold = top ? foldPhrase(top.title) : '';
  const topArtistFold = top ? foldPhrase(top.artist || '') : '';

  const remaining = deduped.filter((c) => {
    if (!top) return true;
    if (itemKey(c.item) === topKey) return false;
    // Skip duplicate explicit/clean edition of same track
    if (
      c.item.kind === top.kind &&
      (c.item.kind === 'song' || c.item.kind === 'video') &&
      foldPhrase(c.item.title) === topTitleFold &&
      topArtistFold &&
      foldPhrase(c.item.artist || '') === topArtistFold
    ) {
      return false;
    }
    return true;
  });

  const songs = rankSongs(remaining.filter((c) => c.item.kind === 'song'), effectiveQuery);
  const videos = remaining.filter((c) => c.item.kind === 'video');
  const albums = remaining.filter((c) => c.item.kind === 'album');
  const playlists = remaining.filter((c) => c.item.kind === 'playlist');
  const artists = remaining
    .filter((c) => c.item.kind === 'artist')
    .sort((a, b) => {
      const aReal = a.popularity >= 1000 || a.order <= 4 ? 1 : 0;
      const bReal = b.popularity >= 1000 || b.order <= 4 ? 1 : 0;
      return bReal - aReal || b.popularity - a.popularity || a.order - b.order;
    });

  const sections = [];
  if (songs.length) sections.push({ key: 'songs', title: 'Canciones', items: songs.map((c) => c.item) });
  if (artists.length) sections.push({ key: 'artists', title: 'Artistas', items: artists.map((c) => c.item) });
  if (albums.length) sections.push({ key: 'albums', title: 'Álbumes', items: albums.map((c) => c.item) });
  if (videos.length) sections.push({ key: 'videos', title: 'Vídeos', items: videos.map((c) => c.item) });
  if (playlists.length) sections.push({ key: 'playlists', title: 'Playlists', items: playlists.map((c) => c.item) });

  return { top, sections, items: [], correctedQuery, didYouMean, continuation: null };
}

// ── Express Router ──────────────────────────────────────────────────────────────────────

export function createMochySearchRouter() {
  const router = express.Router();

  // 1) Live search suggestions (music/get_search_suggestions)
  router.get('/search/suggestions', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 2) return res.json({ queries: [], items: [] });

    const directUrl = parseYouTubeUrl(q);
    if (directUrl) {
      return res.json({ queries: [], items: [], directUrl });
    }

    const cacheKey = q.toLowerCase();
    const cached = getCached(suggestCache, cacheKey, 5 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const data = await ytMusicPost('music/get_search_suggestions', { input: q });
      const groups = Array.isArray(data?.contents) ? data.contents : [];
      const queries = [];
      const seenQ = new Set();
      const items = [];
      for (const g of groups) {
        const entries = g?.searchSuggestionsSectionRenderer?.contents || [];
        for (const entry of entries) {
          if (entry?.searchSuggestionRenderer) {
            const txt = getRunsText(entry.searchSuggestionRenderer.suggestion).trim();
            const key = txt.toLowerCase();
            if (txt && !seenQ.has(key)) {
              seenQ.add(key);
              queries.push(txt);
            }
          } else if (entry?.musicResponsiveListItemRenderer) {
            const parsed = parseListItem(entry.musicResponsiveListItemRenderer);
            if (parsed) items.push(parsed.item);
          }
        }
      }
      const payload = { queries: queries.slice(0, 8), items: items.slice(0, 6) };
      setCached(suggestCache, cacheKey, payload, 150);
      return res.json(payload);
    } catch (err) {
      return res.json({ queries: [], items: [], error: String(err?.message || '') });
    }
  });

  // 2) Full Mochy Search (All summary + Songs / Videos / Albums / Artists / Playlists + Pagination)
  router.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const filter = String(req.query.filter || 'all').toLowerCase();
    const continuation = String(req.query.continuation || '').trim();

    if (continuation) {
      try {
        const page = await searchContinuation(continuation);
        return res.json({ top: null, sections: [], ...page, correctedQuery: null, didYouMean: null });
      } catch (err) {
        return res.status(502).json({ error: 'No se pudo cargar más resultados', detail: String(err?.message || '') });
      }
    }

    if (!q) {
      return res.json({ top: null, sections: [], items: [], correctedQuery: null, didYouMean: null, continuation: null });
    }

    // Direct YouTube / YouTube Music URL resolution
    const parsedUrl = parseYouTubeUrl(q);
    if (parsedUrl) {
      if (parsedUrl.kind === 'video') {
        const item = {
          kind: 'song',
          id: parsedUrl.id,
          youtubeId: parsedUrl.id,
          title: `YouTube (${parsedUrl.id})`,
          artist: 'Enlace directo de YouTube',
          subtitle: 'Abrir enlace directo',
          duration: 0,
          thumbnail: `https://i.ytimg.com/vi/${parsedUrl.id}/hqdefault.jpg`,
        };
        return res.json({ top: item, sections: [], items: [item], correctedQuery: null, didYouMean: null, continuation: null });
      }
      if (parsedUrl.kind === 'album') {
        const item = { kind: 'album', id: parsedUrl.id, browseId: parsedUrl.id, title: 'Álbum de YouTube Music', subtitle: parsedUrl.id, thumbnail: '' };
        return res.json({ top: item, sections: [], items: [item], correctedQuery: null, didYouMean: null, continuation: null });
      }
      if (parsedUrl.kind === 'playlist') {
        const item = { kind: 'playlist', id: parsedUrl.id, playlistId: parsedUrl.id, title: 'Playlist de YouTube Music', subtitle: parsedUrl.id, thumbnail: '' };
        return res.json({ top: item, sections: [], items: [item], correctedQuery: null, didYouMean: null, continuation: null });
      }
      if (parsedUrl.kind === 'artist') {
        const item = { kind: 'artist', id: parsedUrl.id, browseId: parsedUrl.id, title: 'Artista de YouTube Music', subtitle: parsedUrl.id, thumbnail: '' };
        return res.json({ top: item, sections: [], items: [item], correctedQuery: null, didYouMean: null, continuation: null });
      }
    }

    const cacheKey = `${filter}:${q.toLowerCase()}`;
    const cached = getCached(searchCache, cacheKey, 4 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      let payload;
      if (filter === 'all') {
        payload = await searchSummary(q);
      } else if (filter === 'playlists') {
        const [feat, comm] = await Promise.all([
          searchFilteredCandidates(q, FILTER_PARAMS.playlists_featured).catch(() => ({ candidates: [], continuation: null })),
          searchFilteredCandidates(q, FILTER_PARAMS.playlists_community).catch(() => ({ candidates: [], continuation: null })),
        ]);
        const seen = new Set();
        const combined = [];
        for (const c of [...feat.candidates.slice(0, 6), ...comm.candidates]) {
          if (c?.item?.id && !seen.has(c.item.id)) {
            seen.add(c.item.id);
            combined.push(c.item);
          }
        }
        payload = {
          top: null,
          sections: [],
          items: combined,
          correctedQuery: null,
          didYouMean: null,
          continuation: comm.continuation || feat.continuation || null,
        };
      } else if (FILTER_PARAMS[filter]) {
        const { candidates, continuation: nextCont } = await searchFilteredCandidates(q, FILTER_PARAMS[filter]);
        let deduped = dedupCandidates(candidates);
        if (filter === 'songs') deduped = rankSongs(deduped, q);
        payload = {
          top: null,
          sections: [],
          items: deduped.map((c) => c.item),
          correctedQuery: null,
          didYouMean: null,
          continuation: nextCont,
        };
      } else {
        payload = await searchSummary(q);
      }

      setCached(searchCache, cacheKey, payload, 120);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: 'Error al buscar en YouTube Music', detail: String(err?.message || '') });
    }
  });

  // 3) Moods & Genres Bento Grid (FEmusic_moods_and_genres)
  router.get('/moods', async (_req, res) => {
    if (moodsCache.data && Date.now() - moodsCache.ts < 30 * 60 * 1000) {
      return res.json(moodsCache.data);
    }
    try {
      const data = await ytMusicPost('browse', { browseId: 'FEmusic_moods_and_genres' });
      const rawSections =
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents || [];
      const sections = [];
      for (const sec of rawSections) {
        const grid = sec?.gridRenderer;
        if (!grid) continue;
        const title = getRunsText(grid.header?.gridHeaderRenderer?.title).trim() || 'Explorar';
        const items = [];
        for (const entry of grid.items || []) {
          const btn = entry?.musicNavigationButtonRenderer;
          if (!btn) continue;
          const label = getRunsText(btn.buttonText).trim();
          const browseEp = btn.clickCommand?.browseEndpoint;
          if (!label || !browseEp?.browseId) continue;
          const rawColor = btn.solid?.leftStripeColor;
          const hexColor =
            typeof rawColor === 'number'
              ? `#${(rawColor & 0xffffff).toString(16).padStart(6, '0')}`
              : '#6366f1';
          items.push({
            title: label,
            browseId: browseEp.browseId,
            params: browseEp.params || null,
            color: hexColor,
          });
        }
        if (items.length > 0) sections.push({ title, items });
      }
      const payload = { sections: sections.slice(0, 3) };
      moodsCache = { data: payload, ts: Date.now() };
      return res.json(payload);
    } catch (err) {
      return res.json({ sections: [], error: String(err?.message || '') });
    }
  });

  // 4) Open Mood/Genre Category playlists
  router.get('/moods/category', async (req, res) => {
    const browseId = String(req.query.browseId || '').trim();
    const params = String(req.query.params || '').trim();
    if (!browseId) return res.status(400).json({ error: 'browseId requerido' });

    const cacheKey = `${browseId}:${params}`;
    const cached = getCached(categoryCache, cacheKey, 15 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      const body = params ? { browseId, params } : { browseId };
      const data = await ytMusicPost('browse', body);
      const rawSections =
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents || [];
      const items = [];
      const seen = new Set();

      const pushTwoRow = (twoRow) => {
        if (!twoRow) return;
        const title = getRunsText(twoRow.title).trim();
        const sub = getRunsText(twoRow.subtitle).trim();
        const nav = twoRow.navigationEndpoint || {};
        const bId = nav.browseEndpoint?.browseId || '';
        const vId = nav.watchEndpoint?.videoId || '';
        const thumb = bestThumb(twoRow);
        if (!title) return;
        if (vId && !seen.has(`song:${vId}`)) {
          seen.add(`song:${vId}`);
          items.push({ kind: 'song', id: vId, youtubeId: vId, title, artist: sub || 'YouTube Music', subtitle: sub, thumbnail: thumb });
        } else if (bId.startsWith('MPREb_') && !seen.has(`album:${bId}`)) {
          seen.add(`album:${bId}`);
          items.push({ kind: 'album', id: bId, browseId: bId, title, artist: sub, subtitle: sub || 'Álbum', thumbnail: thumb });
        } else if (bId && !seen.has(`playlist:${bId}`)) {
          const cleanId = bId.startsWith('VL') ? bId.slice(2) : bId;
          seen.add(`playlist:${bId}`);
          items.push({ kind: 'playlist', id: cleanId, playlistId: cleanId, title, author: sub, subtitle: sub || 'Playlist', thumbnail: thumb });
        }
      };

      for (const sec of rawSections) {
        const carousel = sec?.musicCarouselShelfRenderer;
        if (carousel) {
          for (const entry of carousel.contents || []) {
            pushTwoRow(entry?.musicTwoRowItemRenderer);
            const listParsed = parseListItem(entry?.musicResponsiveListItemRenderer);
            if (listParsed && !seen.has(itemKey(listParsed.item))) {
              seen.add(itemKey(listParsed.item));
              items.push(listParsed.item);
            }
          }
        }
        const grid = sec?.gridRenderer;
        if (grid) {
          for (const entry of grid.items || []) {
            pushTwoRow(entry?.musicTwoRowItemRenderer);
          }
        }
      }

      const payload = { items: items.slice(0, 48) };
      setCached(categoryCache, cacheKey, payload, 60);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ items: [], error: String(err?.message || '') });
    }
  });

  // 5) Complete Mochy Artist Page (Songs, Albums, Singles & EPs, Videos, Playlists/Featured On, Similar Artists, Bio)
  router.get('/artist', async (req, res) => {
    const rawName = String(req.query.name || '').trim();
    const rawBrowseId = String(req.query.browseId || '').trim();
    if (!rawName && !rawBrowseId) {
      return res.status(400).json({ error: 'name o browseId requerido' });
    }

    const cacheKey = (rawBrowseId || rawName).toLowerCase();
    const cached = getCached(artistCache, cacheKey, 15 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      let browseId = rawBrowseId.startsWith('UC') ? rawBrowseId : '';
      let fallbackAvatar = '';
      let fallbackSub = '';
      if (!browseId && rawName) {
        const artistSearch = await searchFilteredCandidates(rawName, FILTER_PARAMS.artists).catch(() => ({
          candidates: [],
        }));
        const qFold = foldPhrase(rawName);
        const exact =
          artistSearch.candidates.find((c) => c.item.kind === 'artist' && foldPhrase(c.item.title) === qFold) ||
          artistSearch.candidates.find((c) => c.item.kind === 'artist');
        if (exact?.item?.browseId) {
          browseId = exact.item.browseId;
          fallbackAvatar = exact.item.thumbnail || '';
          fallbackSub = exact.item.subtitle || '';
        }
      }

      if (!browseId) {
        return res.status(404).json({ error: 'Artista no encontrado en YouTube Music' });
      }

      const [browseData, videosFallback] = await Promise.all([
        ytMusicPost('browse', { browseId }),
        rawName
          ? searchFilteredCandidates(rawName, FILTER_PARAMS.videos).catch(() => ({ candidates: [] }))
          : Promise.resolve({ candidates: [] }),
      ]);

      const header =
        browseData?.header?.musicImmersiveHeaderRenderer ||
        browseData?.header?.musicVisualHeaderRenderer ||
        browseData?.header?.musicHeaderRenderer ||
        {};
      const artistTitle = getRunsText(header.title).trim() || rawName || 'Artista';
      const description = getRunsText(header.description).trim() || '';
      const subscribers =
        getRunsText(header.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText).trim() ||
        getRunsText(header.subscriptionButton?.subscribeButtonRenderer?.longSubscriberCountText).trim() ||
        '';
      const monthlyListeners = getRunsText(header.monthlyListenerCount).trim() || '';

      const headerThumbs =
        header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        header?.foregroundThumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
        [];
      const bannerUrl =
        Array.isArray(headerThumbs) && headerThumbs.length > 0
          ? String(headerThumbs[headerThumbs.length - 1]?.url || '')
          : '';
      const avatarUrl =
        fallbackAvatar ||
        (bannerUrl
          ? bannerUrl.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-p-l95-rj')
          : '');

      const rawSections =
        browseData?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer?.contents || [];

      const topTracks = [];
      const albums = [];
      const singles = [];
      const videos = [];
      const playlists = [];
      const similarArtists = [];
      const seenTrack = new Set();
      const seenAlbum = new Set();
      const seenSingle = new Set();
      const seenVideo = new Set();
      const seenPl = new Set();
      const seenArtist = new Set();

      const parseTwoRow = (twoRow) => {
        if (!twoRow) return null;
        const title = getRunsText(twoRow.title).trim();
        if (!title) return null;
        const subRuns = twoRow.subtitle?.runs || [];
        const subText = subRuns.map((r) => String(r?.text || '').trim()).filter(Boolean).join('');
        const subParts = subRuns
          .map((r) => String(r?.text || '').trim())
          .filter((t) => t && t !== '•' && t !== '·');
        const yearTok = subParts.find((t) => /^\d{4}$/.test(t)) || null;
        const nav = twoRow.navigationEndpoint || {};
        const bId = nav.browseEndpoint?.browseId || '';
        const vId = nav.watchEndpoint?.videoId || '';
        const pageType =
          nav.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
        const thumb = bestThumb(twoRow);
        const explicit = isExplicitRenderer(twoRow);

        if (vId) {
          return {
            kind: 'video',
            id: vId,
            youtubeId: vId,
            title,
            artist: artistTitle,
            subtitle: subText || artistTitle,
            duration: 0,
            explicit,
            isVideo: true,
            thumbnail: thumb || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`,
          };
        }
        if (pageType === 'MUSIC_PAGE_TYPE_ARTIST' || bId.startsWith('UC')) {
          return {
            kind: 'artist',
            id: bId || `art-${foldPhrase(title)}`,
            browseId: bId || undefined,
            title,
            subtitle: subText || 'Artista',
            thumbnail: thumb,
          };
        }
        if (pageType === 'MUSIC_PAGE_TYPE_ALBUM' || bId.startsWith('MPREb_')) {
          const isSingle = /\b(single|sencillo|ep)\b/i.test(subText);
          return {
            kind: isSingle ? 'single' : 'album',
            id: bId,
            browseId: bId,
            title,
            artist: artistTitle,
            year: yearTok,
            subtitle: subText || (isSingle ? 'Sencillo' : 'Álbum'),
            explicit,
            thumbnail: thumb,
          };
        }
        if (pageType === 'MUSIC_PAGE_TYPE_PLAYLIST' || bId.startsWith('VL') || bId.startsWith('PL') || bId.startsWith('RDCLAK')) {
          const cleanId = bId.startsWith('VL') ? bId.slice(2) : bId;
          return {
            kind: 'playlist',
            id: cleanId,
            playlistId: cleanId,
            title,
            subtitle: subText || 'Playlist',
            thumbnail: thumb,
          };
        }
        return null;
      };

      for (const sec of rawSections) {
        const shelf = sec?.musicShelfRenderer;
        if (shelf) {
          for (const entry of shelf.contents || []) {
            const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, artistTitle);
            if (parsed?.item?.youtubeId && !seenTrack.has(parsed.item.youtubeId)) {
              seenTrack.add(parsed.item.youtubeId);
              topTracks.push(parsed.item);
            }
          }
          continue;
        }

        const carousel = sec?.musicCarouselShelfRenderer;
        if (carousel) {
          const secTitle = getRunsText(carousel.header?.musicCarouselShelfBasicHeaderRenderer?.title)
            .trim()
            .toLowerCase();
          const isSinglesSec = /single|sencillo|ep\b/i.test(secTitle);
          const isAlbumsSec = /album|álbum|disco/i.test(secTitle);
          const isVideosSec = /video|vídeo/i.test(secTitle);
          const isSimilarSec = /like|similar|también|tambien|fan/i.test(secTitle);
          const isFeaturedSec = /featured|aparece|playlist|lista/i.test(secTitle);

          for (const entry of carousel.contents || []) {
            const parsed = parseTwoRow(entry?.musicTwoRowItemRenderer);
            if (!parsed) continue;
            if (isVideosSec || parsed.kind === 'video') {
              if (!seenVideo.has(parsed.id)) {
                seenVideo.add(parsed.id);
                videos.push(parsed);
              }
            } else if (isSimilarSec || parsed.kind === 'artist') {
              if (!seenArtist.has(parsed.id)) {
                seenArtist.add(parsed.id);
                similarArtists.push(parsed);
              }
            } else if (isSinglesSec || (!isAlbumsSec && parsed.kind === 'single')) {
              if (!seenSingle.has(parsed.id)) {
                seenSingle.add(parsed.id);
                singles.push({ ...parsed, kind: 'single' });
              }
            } else if (isAlbumsSec || parsed.kind === 'album') {
              if (!seenAlbum.has(parsed.id)) {
                seenAlbum.add(parsed.id);
                albums.push({ ...parsed, kind: 'album' });
              }
            } else if (isFeaturedSec || parsed.kind === 'playlist') {
              if (!seenPl.has(parsed.id)) {
                seenPl.add(parsed.id);
                playlists.push({ ...parsed, kind: 'playlist' });
              }
            }
          }
        }
      }

      // Complementar vídeos si la página del artista no trajo el carrusel de vídeos
      if (videos.length === 0 && videosFallback?.candidates?.length) {
        const artistFold = foldPhrase(artistTitle);
        for (const c of videosFallback.candidates) {
          if (c?.item?.youtubeId && !seenVideo.has(c.item.youtubeId)) {
            const matchesArtist =
              foldPhrase(c.item.artist || '').includes(artistFold) ||
              foldPhrase(c.item.title || '').includes(artistFold);
            if (matchesArtist || videos.length < 4) {
              seenVideo.add(c.item.youtubeId);
              videos.push({ ...c.item, kind: 'video', isVideo: true });
              if (videos.length >= 12) break;
            }
          }
        }
      }

      const latestRelease =
        [...albums, ...singles].sort((a, b) => Number(b.year || 0) - Number(a.year || 0))[0] || null;

      const payload = {
        source: 'youtube',
        id: browseId,
        browseId,
        name: artistTitle,
        avatarUrl,
        bannerUrl,
        subscribers: subscribers || fallbackSub,
        monthlyListeners,
        description,
        latestRelease,
        topTracks: topTracks.slice(0, 20),
        albums: albums.slice(0, 20),
        singles: singles.slice(0, 24),
        videos: videos.slice(0, 14),
        playlists: playlists.slice(0, 16),
        similarArtists: similarArtists.slice(0, 16),
      };

      setCached(artistCache, cacheKey, payload, 80);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: 'Error al cargar artista en YouTube Music', detail: String(err?.message || '') });
    }
  });

  // ── GET /api/mochy/home — Port 1:1 de InnerTube::home / home_continuation ───────────────
  router.get('/home', async (req, res) => {
    const params = String(req.query.params || '').trim();
    const continuation = String(req.query.continuation || '').trim();

    const cacheKey = continuation ? `c:${continuation}` : `p:${params}`;
    const cached = getCached(homeCache, cacheKey, 3 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      if (continuation) {
        const data = await ytMusicPost('browse', {}, { continuation, ctoken: continuation });
        const list = data?.continuationContents?.sectionListContinuation || {};
        const sections = (list.contents || []).map(parseHomeSection).filter(Boolean);
        const payload = {
          chips: [],
          sections,
          continuation: extractContinuation(list),
        };
        if (sections.length > 0) setCached(homeCache, cacheKey, payload, 30);
        return res.json(payload);
      }

      const body = params ? { browseId: 'FEmusic_home', params } : { browseId: 'FEmusic_home' };
      const data = await ytMusicPost('browse', body);
      const sectionList =
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content
          ?.sectionListRenderer || {};

      const chips = (sectionList?.header?.chipCloudRenderer?.chips || [])
        .map((c) => {
          const r = c?.chipCloudChipRenderer;
          const title = getRunsText(r?.text).trim();
          const chipParams = r?.navigationEndpoint?.browseEndpoint?.params || '';
          if (!title) return null;
          return { title, params: chipParams || null };
        })
        .filter(Boolean);

      const sections = (sectionList.contents || []).map(parseHomeSection).filter(Boolean);
      const payload = {
        chips,
        sections,
        continuation: extractContinuation(sectionList),
      };
      if (sections.length > 0) setCached(homeCache, cacheKey, payload, 30);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({
        chips: [],
        sections: [],
        continuation: null,
        error: String(err?.message || 'Error cargando inicio'),
      });
    }
  });

  // ── GET /api/mochy/album — Port 1:1 de InnerTube::album (siempre videoIds reales) ───────
  router.get('/album', async (req, res) => {
    let browseId = String(req.query.browseId || '').trim();
    const titleHint = String(req.query.title || '').trim();
    const artistHint = String(req.query.artist || '').trim();

    if (!browseId && !titleHint) {
      return res.status(400).json({ error: 'browseId o title requerido' });
    }

    const cacheKey = `${browseId}|${foldPhrase(titleHint)}|${foldPhrase(artistHint)}`;
    const cached = getCached(albumCache, cacheKey, 15 * 60 * 1000);
    if (cached) return res.json(cached);

    try {
      // Resolver MPREb_... si vino OLAK5uy_..., ID vacío o título/artista
      if (!browseId.startsWith('MPREb_')) {
        const q = [titleHint, artistHint].filter(Boolean).join(' ').trim();
        if (q) {
          const found = await ytMusicPost('search', { query: q, params: FILTER_PARAMS.albums }).catch(
            () => null
          );
          const shelves =
            found?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
              ?.sectionListRenderer?.contents || [];
          let resolved = '';
          for (const s of shelves) {
            const items = s?.musicShelfRenderer?.contents || [];
            for (const entry of items) {
              const b =
                entry?.musicResponsiveListItemRenderer?.navigationEndpoint?.browseEndpoint
                  ?.browseId || '';
              if (b.startsWith('MPREb_')) {
                resolved = b;
                break;
              }
            }
            if (resolved) break;
          }
          if (resolved) browseId = resolved;
        }
      }

      if (!browseId.startsWith('MPREb_')) {
        // Fallback: si era un OLAK5uy_ o playlist de álbum, usar endpoint `next`
        if (browseId) {
          const nextRes = await ytMusicPost('next', {
            playlistId: browseId.replace(/^VL/i, ''),
            enablePersistentPlaylistPanel: true,
            isAudioOnly: true,
          }).catch(() => null);
          const panelContents =
            nextRes?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
              ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
              ?.content?.playlistPanelRenderer?.contents || [];
          const fallbackTracks = [];
          for (const c of panelContents) {
            const r =
              c?.playlistPanelVideoRenderer ||
              c?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
            const parsed = parseQueueItem(r);
            if (parsed) fallbackTracks.push({ ...parsed, trackNumber: fallbackTracks.length + 1 });
          }
          if (fallbackTracks.length > 0) {
            const payload = {
              album: {
                id: browseId,
                browseId,
                playlistId: browseId.replace(/^VL/i, ''),
                title: titleHint || fallbackTracks[0].album || 'Álbum',
                artist: artistHint || fallbackTracks[0].artist,
                year: null,
                subtitle: `${fallbackTracks.length} canciones`,
                thumbnail: fallbackTracks[0].thumbnail || '',
                description: '',
              },
              tracks: fallbackTracks,
              otherVersions: [],
            };
            setCached(albumCache, cacheKey, payload, 80);
            return res.json(payload);
          }
        }
        return res.status(404).json({ error: 'Álbum no encontrado en YouTube Music', tracks: [] });
      }

      const data = await ytMusicPost('browse', { browseId });
      const columns = data?.contents?.twoColumnBrowseResultsRenderer || {};
      const headerContents =
        columns?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
      const header =
        headerContents.find((c) => c?.musicResponsiveHeaderRenderer)?.musicResponsiveHeaderRenderer ||
        {};

      const albumTitle = getRunsText(header.title).trim() || titleHint || 'Álbum';
      const strapRuns = (header.straplineTextOne?.runs || []).filter((_, i) => i % 2 === 0);
      const albumArtist =
        strapRuns.map((r) => String(r?.text || '').trim()).filter(Boolean).join(', ') ||
        artistHint ||
        'Artista';
      const subRuns = header.subtitle?.runs || [];
      const yearTok = subRuns.map((r) => String(r?.text || '').trim()).find((t) => /^\d{4}$/.test(t));
      const albumThumb = bestThumb(header);
      const description =
        getRunsText(header.description?.musicDescriptionShelfRenderer?.description).trim() || '';
      const canonical = data?.microformat?.microformatDataRenderer?.urlCanonical || '';
      const playlistId = canonical.includes('list=') ? canonical.split('list=')[1]?.split('&')[0] : null;

      const secondary = columns?.secondaryContents?.sectionListRenderer?.contents || [];
      const shelfItems =
        secondary.find((c) => c?.musicShelfRenderer)?.musicShelfRenderer?.contents || [];

      const tracks = [];
      for (const entry of shelfItems) {
        const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, albumArtist);
        if (parsed?.item?.youtubeId) {
          tracks.push({
            ...parsed.item,
            id: `yt_${parsed.item.youtubeId}`,
            album: albumTitle,
            artist: parsed.item.artist || albumArtist,
            thumbnail: parsed.item.thumbnail || albumThumb,
            coverUrl: parsed.item.thumbnail || albumThumb,
            trackNumber: tracks.length + 1,
          });
        }
      }

      // Fallback si musicShelfRenderer vino vacío pero hay playlistId (OLAK5uy_...)
      if (tracks.length === 0 && playlistId) {
        const nextRes = await ytMusicPost('next', {
          playlistId,
          enablePersistentPlaylistPanel: true,
          isAudioOnly: true,
        }).catch(() => null);
        const panelContents =
          nextRes?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
            ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
            ?.content?.playlistPanelRenderer?.contents || [];
        for (const c of panelContents) {
          const r =
            c?.playlistPanelVideoRenderer ||
            c?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
          const qItem = parseQueueItem(r);
          if (qItem) {
            tracks.push({
              ...qItem,
              album: albumTitle,
              coverUrl: qItem.thumbnail || albumThumb,
              trackNumber: tracks.length + 1,
            });
          }
        }
      }

      const otherVersions = [];
      for (const sec of secondary) {
        if (sec?.musicCarouselShelfRenderer) {
          const parsedSec = parseHomeSection(sec);
          if (parsedSec?.items?.length) {
            for (const it of parsedSec.items) {
              if (it.kind === 'album' && it.id !== browseId) {
                otherVersions.push(it);
              }
            }
          }
        }
      }

      const payload = {
        album: {
          id: browseId,
          browseId,
          playlistId,
          title: albumTitle,
          artist: albumArtist,
          year: yearTok ? Number(yearTok) : null,
          subtitle: [albumArtist, yearTok, tracks.length > 0 ? `${tracks.length} canciones` : '']
            .filter(Boolean)
            .join(' · '),
          thumbnail: albumThumb,
          description,
        },
        tracks,
        otherVersions: otherVersions.slice(0, 12),
      };

      if (tracks.length > 0) setCached(albumCache, cacheKey, payload, 80);
      return res.json(payload);
    } catch (err) {
      return res.status(502).json({ error: String(err?.message || 'Error cargando álbum'), tracks: [] });
    }
  });

  // ── GET /api/mochy/playlist — Port 1:1 de InnerTube::playlist + Mixes/Radios (`RD...`) ───
  router.get('/playlist', async (req, res) => {
    const rawId = String(req.query.id || '').trim();
    const continuation = String(req.query.continuation || '').trim();

    if (continuation) {
      try {
        const data = await ytMusicPost('browse', {}, { continuation, ctoken: continuation });
        const appended =
          data?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems;
        if (Array.isArray(appended) && appended.length > 0) {
          const tracks = [];
          for (const entry of appended) {
            const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, null);
            if (parsed?.item?.youtubeId) {
              tracks.push({
                ...parsed.item,
                id: `yt_${parsed.item.youtubeId}`,
                coverUrl: parsed.item.thumbnail,
              });
            }
          }
          return res.json({
            tracks,
            continuation: extractContinuation(appended),
          });
        }
        const shelf = data?.continuationContents?.musicPlaylistShelfContinuation || {};
        const tracks = [];
        for (const entry of shelf.contents || []) {
          const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, null);
          if (parsed?.item?.youtubeId) {
            tracks.push({
              ...parsed.item,
              id: `yt_${parsed.item.youtubeId}`,
              coverUrl: parsed.item.thumbnail,
            });
          }
        }
        return res.json({
          tracks,
          continuation: extractContinuation(shelf),
        });
      } catch (err) {
        return res.status(502).json({ tracks: [], continuation: null, error: String(err?.message || '') });
      }
    }

    const cleanId = rawId.replace(/^VL/i, '');
    if (!cleanId) return res.status(400).json({ error: 'id requerido', tracks: [] });

    const cached = getCached(playlistCache, cleanId, 5 * 60 * 1000);
    if (cached) return res.json(cached);

    let title = '';
    let author = '';
    let songCountText = '';
    let thumbnail = '';
    let description = '';
    let tracks = [];
    let nextContinuation = null;

    // Paso A: browse VL<id> para playlists estándar y OLAK5uy_...
    if (!/^RD/i.test(cleanId)) {
      try {
        const data = await ytMusicPost('browse', { browseId: `VL${cleanId}` });
        const columns = data?.contents?.twoColumnBrowseResultsRenderer || {};
        const base =
          columns?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0] || {};
        const header =
          base.musicResponsiveHeaderRenderer ||
          base.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer ||
          {};

        title = getRunsText(header.title).trim();
        author = getRunsText(header.straplineTextOne).trim();
        songCountText =
          (header.secondSubtitle?.runs || [])
            .map((r) => String(r?.text || '').trim())
            .filter(Boolean)
            .join(' ') || '';
        thumbnail = bestThumb(header);
        description =
          getRunsText(header.description?.musicDescriptionShelfRenderer?.description).trim() || '';

        const secContents = columns?.secondaryContents?.sectionListRenderer?.contents || [];
        const plShelf =
          secContents.find((c) => c?.musicPlaylistShelfRenderer)?.musicPlaylistShelfRenderer ||
          secContents.find((c) => c?.musicShelfRenderer)?.musicShelfRenderer ||
          {};

        for (const entry of plShelf.contents || []) {
          const parsed = parseListItem(entry?.musicResponsiveListItemRenderer, null);
          if (parsed?.item?.youtubeId) {
            tracks.push({
              ...parsed.item,
              id: `yt_${parsed.item.youtubeId}`,
              coverUrl: parsed.item.thumbnail,
            });
          }
        }
        nextContinuation = extractContinuation(plShelf);
      } catch {
        /* fallback al Paso B */
      }
    }

    // Paso B: Mixes, Radios (RDAMVM..., RDCLAK..., RDTMAK..., RDEM...) o fallback si VL vino vacío
    if (tracks.length === 0) {
      try {
        const nextRes = await ytMusicPost('next', {
          playlistId: cleanId,
          enablePersistentPlaylistPanel: true,
          isAudioOnly: true,
        });
        const panel =
          nextRes?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
            ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
            ?.content?.playlistPanelRenderer || {};
        const panelContents = panel.contents || [];
        const seen = new Set();
        for (const c of panelContents) {
          const r =
            c?.playlistPanelVideoRenderer ||
            c?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
          const qItem = parseQueueItem(r);
          if (qItem && !seen.has(qItem.youtubeId)) {
            seen.add(qItem.youtubeId);
            tracks.push({ ...qItem, coverUrl: qItem.thumbnail });
          }
        }
        // Automix preview (exacto a innertube.rs::next)
        const automix =
          panelContents[panelContents.length - 1]?.automixPreviewVideoRenderer?.content
            ?.automixPlaylistVideoRenderer?.navigationEndpoint?.watchPlaylistEndpoint;
        if (automix?.playlistId && tracks.length < 15) {
          const mixRes = await ytMusicPost('next', {
            playlistId: automix.playlistId,
            params: automix.params || undefined,
            enablePersistentPlaylistPanel: true,
            isAudioOnly: true,
          }).catch(() => null);
          const mixContents =
            mixRes?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
              ?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer
              ?.content?.playlistPanelRenderer?.contents || [];
          for (const c of mixContents) {
            const r =
              c?.playlistPanelVideoRenderer ||
              c?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
            const qItem = parseQueueItem(r);
            if (qItem && !seen.has(qItem.youtubeId)) {
              seen.add(qItem.youtubeId);
              tracks.push({ ...qItem, coverUrl: qItem.thumbnail });
            }
          }
        }
        if (!title) title = getRunsText(panel.title).trim() || 'Mix de YouTube Music';
        if (!thumbnail && tracks[0]?.thumbnail) thumbnail = tracks[0].thumbnail;
        if (!songCountText && tracks.length > 0) songCountText = `${tracks.length} canciones`;
      } catch {
        /* mantener vacío */
      }
    }

    const payload = {
      playlist: {
        id: cleanId,
        title: title || 'Playlist',
        author: author || 'YouTube Music',
        songCountText: songCountText || `${tracks.length} canciones`,
        thumbnail,
        description,
      },
      tracks,
      continuation: nextContinuation,
    };
    if (tracks.length > 0) setCached(playlistCache, cleanId, payload, 80);
    return res.json(payload);
  });

  return router;
}
