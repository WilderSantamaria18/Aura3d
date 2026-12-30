/**
 * canvasRoutes.js — Portadas Animadas / Canvas estilo Apple Music (`Mochy-Desktop/native/src/canvas.rs`).
 *
 * Cascada:
 *   1. artwork.boidu.dev (API rápida de portadas animadas BetterLyrics/Boidu)
 *   2. Apple Music Web Catalog API (`amp-api.music.apple.com` -> `editorialVideo.motionDetailSquare` / `motionSquareVideo1x1`)
 *
 * Para playlists HLS (`.m3u8`) de Apple Music, resuelve la variante H.264 (`avc1`) de mejor balance
 * calidad/RAM y, si es fMP4 segmentado, la sirve vía `/api/music/canvas/stream` como `video/mp4`
 * progresivo nativo para Chromium/Electron sin necesitar `hls.js` en el cliente.
 */

import express from 'express';

const router = express.Router();

const MAX_CANVAS_CACHE = 48;
const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 10 * 60 * 1000;

const MAX_STREAM_BUFFER_CACHE = 4;
const MAX_SINGLE_VIDEO_BYTES = 16 * 1024 * 1024; // 16 MB tope para fallback multi-segmento

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  '.apple.com',
  '.mzstatic.com',
  '.boidu.dev',
  '.monochrome.tf',
  '.tidal.com',
  '.koiiverse.cloud',
  '.scdn.co',
];

const GENERIC_CANVAS_ALBUMS = new Set([
  'musica',
  'music',
  'unknown',
  'unknown album',
  'single',
  'youtube',
  'youtube music',
  'desconocido',
  'album desconocido',
]);

export function isGenericCanvasAlbum(album) {
  if (!album || typeof album !== 'string') return true;
  const normalized = album
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return true;
  return GENERIC_CANVAS_ALBUMS.has(normalized);
}

/**
 * Orden estricto de proveedores de Canvas:
 * - Entorno Spotify: SIEMPRE solo Apple Music (ignora preferredSource).
 * - Entorno YouTube / local: soporta Apple Music + Spotify Canvas + Tidal + Boidu + Koiiverse.
 */
export function resolveCanvasProviderOrder(platform = 'youtube', preferredSource = 'auto') {
  const plat = String(platform || '').trim().toLowerCase();
  if (plat === 'spotify') {
    return ['apple-music'];
  }
  const pref = String(preferredSource || 'auto').trim().toLowerCase();
  if (pref === 'apple-music-only') {
    return ['apple-music'];
  }
  if (pref === 'apple-music') {
    return ['apple-music', 'tidal', 'boidu', 'koiiverse'];
  }
  if (pref === 'spotify-canvas') {
    return ['spotify-canvas', 'apple-music', 'tidal', 'boidu', 'koiiverse'];
  }
  return ['apple-music', 'spotify-canvas', 'tidal', 'boidu', 'koiiverse'];
}

export function buildCanvasCacheKey({
  platform = 'youtube',
  preferredSource = 'auto',
  artist = '',
  title = '',
  album = '',
  spotifyId = '',
  youtubeId = '',
} = {}) {
  const plat = String(platform || 'youtube').trim().toLowerCase();
  const pref =
    plat === 'spotify'
      ? 'apple-music'
      : String(preferredSource || 'auto').trim().toLowerCase();
  const realAlbum = isGenericCanvasAlbum(album) ? '' : cleanMetadataText(album).toLowerCase();
  const normArtist = cleanMetadataText(artist).toLowerCase();
  const normTitle = cleanMetadataText(title).toLowerCase();
  const idPart = spotifyId ? `sp:${spotifyId}` : youtubeId ? `yt:${youtubeId}` : '';
  return `${plat}::${pref}::${idPart}::${normArtist}::${normTitle}::${realAlbum}`;
}

// Token público del reproductor web de Apple Music (mismo fallback de `Mochy-Desktop/native/src/canvas.rs`)
const FALLBACK_APPLE_TOKEN =
  'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiIsImtpZCI6IldlYlBsYXlLaWQifQ.eyJpc3MiOiJBTVBXZWJQbGF5IiwiaWF0IjoxNzkwODk0NTM2LCJleHAiOjE3OTY5NDI1MzYsInJvb3RfaHR0cHNfb3JpZ2luIjpbImFwcGxlLmNvbSJdfQ.VPhwMsGxew0uPgpC1HvhCyQmaWNI5AmJsCxSRT3NFlbF79Gtfdg2O1r-QZv6Gbj7lzYtCSxsmcVDbWA9ujHsHA';

const TIDAL_INSTANCES = [
  'https://eu-central.monochrome.tf/',
  'https://us-west.monochrome.tf/',
  'https://arran.monochrome.tf/',
  'https://api.monochrome.tf/',
];

/** @type {Map<string, { payload: any, expiresAt: number }>} */
const canvasCache = new Map();
/** @type {Map<string, { buffer: Buffer, contentType: string, expiresAt: number }>} */
const streamBufferCache = new Map();

let cachedAppleToken = '';
let appleTokenExpiresAt = 0;

function isAllowedMediaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
  } catch {
    return false;
  }
}

export function isAppleMusicMediaUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'mvod.itunes.apple.com' ||
      host.endsWith('.itunes.apple.com') ||
      host.endsWith('.apple.com') ||
      host.endsWith('.mzstatic.com')
    );
  } catch {
    return false;
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function cleanMetadataText(value) {
  if (!value) return '';
  return String(value)
    .replace(/\s*[\(\[]\s*(official|video|audio|lyric|lyrics|visualizer|hd|4k|hq|mv|m\/v|remaster(?:ed)?|explicit|clean|deluxe|radio edit|version|live|feat\.?[^\)\]]*|ft\.?[^\)\]]*)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*(feat\.|ft\.|with)\s+.+$/i, '')
    .replace(/\s+-\s+(topic|vevo|official)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTokens(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function tokenOverlapScore(expected, candidate) {
  const a = new Set(normalizeTokens(expected));
  const b = new Set(normalizeTokens(candidate));
  if (a.size === 0 || b.size === 0) return 0;
  let hits = 0;
  for (const tok of a) {
    if (b.has(tok)) hits += 1;
  }
  return hits / a.size;
}

function setBoundedCache(map, key, value, maxSize) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

export function pruneCanvasCaches() {
  const now = Date.now();
  for (const [k, v] of canvasCache.entries()) {
    if (v.expiresAt <= now) canvasCache.delete(k);
  }
  for (const [k, v] of streamBufferCache.entries()) {
    if (v.expiresAt <= now) streamBufferCache.delete(k);
  }
}

/**
 * Obtiene y cachea el JWT público del reproductor web de Apple Music (`music.apple.com`).
 * Escanea todos los `<script>` del HTML (priorizando `index*.js`) y valida `iss === "AMPWebPlay"`
 * en el payload base64url, exactamente como `Mochy-Desktop/native/src/canvas.rs`.
 */
async function getAppleMusicWebToken(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedAppleToken && now < appleTokenExpiresAt) {
    return cachedAppleToken;
  }
  try {
    const browseRes = await fetchWithTimeout(
      'https://music.apple.com/us/browse',
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
      },
      7000
    );
    if (browseRes.ok) {
      const html = await browseRes.text();
      const rawScripts = [...html.matchAll(/(?:src|href)=["']([^"']+\.js(?:\?[^"']*)?)["']/gi)].map(
        (m) => m[1]
      );
      const uniqueScripts = [...new Set(rawScripts)].sort(
        (a, b) => (b.includes('index') ? 1 : 0) - (a.includes('index') ? 1 : 0)
      );

      let fallbackJwt = '';
      for (const scriptPath of uniqueScripts.slice(0, 6)) {
        const absUrl = /^https?:\/\//i.test(scriptPath)
          ? scriptPath
          : `https://music.apple.com${scriptPath.startsWith('/') ? '' : '/'}${scriptPath}`;
        const jsRes = await fetchWithTimeout(
          absUrl,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
            },
          },
          8000
        );
        if (!jsRes.ok) continue;
        const js = await jsRes.text();
        for (const m of js.matchAll(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g)) {
          const tok = m[0];
          if (tok.length < 80) continue;
          try {
            const payload = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString('utf8'));
            const expMs = typeof payload?.exp === 'number' ? payload.exp * 1000 : now + 6 * 3600 * 1000;
            if (expMs <= now + 60_000) continue;
            if (payload?.iss === 'AMPWebPlay') {
              cachedAppleToken = tok;
              appleTokenExpiresAt = Math.min(expMs - 60_000, now + 6 * 60 * 60 * 1000);
              return cachedAppleToken;
            }
            if (!fallbackJwt && payload?.root_https_origin) {
              fallbackJwt = tok;
            }
          } catch {
            /* ignorar coincidencias no-JWT */
          }
        }
        if (fallbackJwt) {
          cachedAppleToken = fallbackJwt;
          appleTokenExpiresAt = now + 6 * 60 * 60 * 1000;
          return cachedAppleToken;
        }
      }
    }
  } catch {
    /* fallback silencioso */
  }
  return FALLBACK_APPLE_TOKEN;
}

/**
 * Proveedor Boidu (`Mochy-Desktop/native/src/canvas.rs::lookup_boidu_album`):
 * Endpoint real: `https://artwork.boidu.dev/?s=<album|title>&a=<artist>` -> `{ animated, videoUrl }`.
 */
async function queryBoiduCanvas(title, artist, album) {
  const candidates = [];
  if (album) candidates.push(album);
  if (title && title !== album) candidates.push(title);

  for (const queryName of candidates) {
    try {
      const url = new URL('https://artwork.boidu.dev/');
      url.searchParams.set('s', queryName);
      if (artist) url.searchParams.set('a', artist);

      const res = await fetchWithTimeout(
        url.toString(),
        {
          headers: {
            Accept: 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          },
        },
        6000
      );
      if (!res.ok) continue;
      const json = await res.json();
      const candidate =
        json?.animated ||
        json?.videoUrl ||
        json?.video ||
        json?.animatedArtwork?.square ||
        json?.animatedArtwork?.url ||
        null;
      if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate)) {
        return { rawUrl: candidate, source: 'boidu', aspectRatio: 'square' };
      }
    } catch {
      /* continuar */
    }
  }
  return null;
}

/**
 * Proveedor Tidal / Monochrome (`Mochy-Desktop/native/src/canvas.rs::lookup_tidal`):
 * Devuelve MP4 nativo `1280x1280.mp4` directo sin necesidad de remux HLS.
 */
async function queryTidalCanvas(title, artist, album) {
  if (!title || !artist) return null;
  const query = album ? `${artist} - ${title} - ${album}` : `${artist} - ${title}`;

  const findItems = (v) => {
    if (!v || typeof v !== 'object') return null;
    if (Array.isArray(v.items)) return v.items;
    if (v.tracks) {
      const nested = findItems(v.tracks);
      if (nested) return nested;
    }
    if (v.data) {
      const nested = findItems(v.data);
      if (nested) return nested;
    }
    return null;
  };

  for (const base of TIDAL_INSTANCES) {
    try {
      const url = `${base}search/?s=${encodeURIComponent(query)}`;
      const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 5000);
      if (!res.ok) continue;
      const root = await res.json();
      const items = findItems(root);
      if (!Array.isArray(items)) continue;

      for (const track of items.slice(0, 8)) {
        const tTitle = track?.title || '';
        if (tokenOverlapScore(title, tTitle) < 0.45) continue;
        const tArtists = Array.isArray(track?.artists)
          ? track.artists.map((a) => a?.name || '').join(' ')
          : track?.artist?.name || '';
        if (tokenOverlapScore(artist, tArtists) < 0.45) continue;
        const vc = track?.album?.videoCover;
        if (typeof vc === 'string') {
          const parts = vc.split('-');
          if (parts.length === 5) {
            return {
              rawUrl: `https://resources.tidal.com/videos/${parts[0]}/${parts[1]}/${parts[2]}/${parts[3]}/${parts[4]}/1280x1280.mp4`,
              source: 'tidal',
              aspectRatio: 'square',
            };
          }
        }
      }
    } catch {
      /* intentar siguiente instancia */
    }
  }
  return null;
}

/**
 * Proveedor Koiiverse (`Mochy-Desktop/native/src/canvas.rs::lookup_koiiverse`).
 */
async function queryKoiiverseCanvas(title, artist, album) {
  if (!title || !artist) return null;
  try {
    const url = new URL('https://artwork-archivetune.koiiverse.cloud/');
    url.searchParams.set('s', title);
    url.searchParams.set('a', artist);
    if (album) url.searchParams.set('al', album);
    const res = await fetchWithTimeout(
      url.toString(),
      { headers: { Accept: 'application/json' } },
      5500
    );
    if (!res.ok) return null;
    const json = await res.json();
    const candidate = json?.animated || json?.videoUrl || null;
    if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate)) {
      return { rawUrl: candidate, source: 'koiiverse', aspectRatio: 'square' };
    }
  } catch {
    /* ignorar */
  }
  return null;
}

/**
 * Proveedor Spotify Canvas (`canvaz.scdn.co` `.mp4` vertical) para entorno YouTube / local.
 * Resuelve `spotifyTrackId` directo o vía Odesli (`api.song.link`) desde `youtubeId`.
 */
async function querySpotifyCanvas(title, artist, spotifyId, youtubeId) {
  let trackId = String(spotifyId || '')
    .replace(/^spotify:track:/i, '')
    .trim();

  if (!/^[A-Za-z0-9]{22}$/.test(trackId) && youtubeId) {
    try {
      const odesliUrl = `https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${youtubeId}`
      )}`;
      const odRes = await fetchWithTimeout(odesliUrl, { headers: { Accept: 'application/json' } }, 3500);
      if (odRes.ok) {
        const odJson = await odRes.json();
        const spKey = odJson?.linksByPlatform?.spotify?.entityUniqueId;
        const spEntity = spKey ? odJson?.entitiesByUniqueId?.[spKey] : null;
        if (spEntity?.id && /^[A-Za-z0-9]{22}$/.test(String(spEntity.id))) {
          trackId = String(spEntity.id);
        }
      }
    } catch {
      /* continuar */
    }
  }

  if (!/^[A-Za-z0-9]{22}$/.test(trackId)) return null;

  const endpoints = [
    `https://canvas.paxsenix.org/api/canvas?trackId=${encodeURIComponent(trackId)}`,
    `https://api.paxsenix.org/spotify/canvas?url=${encodeURIComponent(
      `https://open.spotify.com/track/${trackId}`
    )}`,
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetchWithTimeout(endpoint, { headers: { Accept: 'application/json' } }, 3500);
      if (!res.ok) continue;
      const json = await res.json();
      const rawUrl =
        json?.data?.canvasesList?.[0]?.canvasUrl ||
        json?.canvasesList?.[0]?.canvasUrl ||
        json?.canvasUrl ||
        json?.data?.canvasUrl ||
        json?.videoUrl ||
        json?.url ||
        null;
      if (typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl) && isAllowedMediaUrl(rawUrl)) {
        return {
          rawUrl,
          source: 'spotify-canvas',
          aspectRatio: 'tall',
        };
      }
    } catch {
      /* intentar siguiente endpoint */
    }
  }

  void title;
  void artist;
  return null;
}

/**
 * Extrae el stream HLS oficial de Apple Music (`mvod.itunes.apple.com/...m3u8`)
 * directamente de la página web pública del álbum en `music.apple.com`, cuando
 * `amp-api.music.apple.com` omite `editorialVideo` para tokens web anónimos.
 */
async function extractAppleMusicCanvasFromAlbumPage(albumUrl) {
  if (!albumUrl || !/^https:\/\/music\.apple\.com\//i.test(albumUrl)) return null;
  try {
    const res = await fetchWithTimeout(
      albumUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
      },
      6500
    );
    if (!res.ok) return null;
    const html = await res.text();
    const unescaped = html.replace(/\\\//g, '/');
    const matches = unescaped.match(/https:\/\/mvod\.itunes\.apple\.com\/[^"'\\\s<>]+?\.m3u8/gi);
    if (!matches || matches.length === 0) return null;

    const unique = [...new Set(matches)].filter(
      (u) => !/trickplay|_iframes/i.test(u) && isAppleMusicMediaUrl(u)
    );
    if (unique.length === 0) return null;

    const scored = unique.map((u) => {
      let score = 0;
      if (/_default\.m3u8$/i.test(u)) score += 100;
      if (/1x1|square/i.test(u)) score += 60;
      if (/tall|3x4/i.test(u)) score -= 40;
      return { url: u, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const chosen = scored[0].url;
    return {
      rawUrl: chosen,
      source: 'apple-music',
      aspectRatio: /tall|3x4/i.test(chosen) && !/1x1|square/i.test(chosen) ? 'tall' : 'square',
    };
  } catch {
    return null;
  }
}

/**
 * Fallback estrictamente Apple Music vía Boidu: acepta el resultado ÚNICAMENTE
 * si la URL apunta al CDN oficial de Apple Music (`mvod.itunes.apple.com`, `*.apple.com`, `*.mzstatic.com`).
 */
async function queryBoiduAppleMusicOnly(albumName, title, artist) {
  const hit = await queryBoiduCanvas(title, artist, albumName);
  if (hit && hit.rawUrl && isAppleMusicMediaUrl(hit.rawUrl)) {
    return {
      rawUrl: hit.rawUrl,
      source: 'apple-music',
      aspectRatio: hit.aspectRatio || 'square',
    };
  }
  return null;
}

/**
 * Proveedor Apple Music Web Catalog API (`editorialVideo`) + página web del álbum + fallback CDN oficial Apple Music.
 * Busca primero la canción exacta (`songs`) y resuelve el `albumId` real al que pertenece,
 * evitando asignar el canvas de OTRO álbum del mismo artista cuando el álbum viene genérico.
 */
async function queryAppleMusicCanvas(title, artist, rawAlbum) {
  const token = await getAppleMusicWebToken();
  if (!token) return null;

  const realAlbum = isGenericCanvasAlbum(rawAlbum) ? '' : cleanMetadataText(rawAlbum);
  const queries = [];
  if (title && artist) queries.push({ term: `${title} ${artist}`, types: 'songs' });
  else if (title) queries.push({ term: title, types: 'songs' });
  if (realAlbum && artist) queries.push({ term: `${realAlbum} ${artist}`, types: 'albums' });

  /** @type {Array<{ albumId: string, albumName: string, artistName: string, albumUrl: string }>} */
  const matchedAlbumCandidates = [];
  const seenAlbumIds = new Set();
  const pushAlbumCandidate = (cand) => {
    if (!cand?.albumId || cand.albumId.startsWith('pl.') || seenAlbumIds.has(cand.albumId)) return;
    seenAlbumIds.add(cand.albumId);
    matchedAlbumCandidates.push({
      albumId: cand.albumId,
      albumName: cand.albumName || '',
      artistName: cand.artistName || artist,
      albumUrl: cand.albumUrl || `https://music.apple.com/us/album/id${cand.albumId}`,
    });
  };

  for (const q of queries) {
    try {
      const url = new URL('https://amp-api.music.apple.com/v1/catalog/us/search');
      url.searchParams.set('term', q.term);
      url.searchParams.set('types', q.types);
      url.searchParams.set('limit', '8');
      url.searchParams.set('extend', 'editorialVideo');
      if (q.types === 'songs') url.searchParams.set('include', 'albums');

      const res = await fetchWithTimeout(
        url.toString(),
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Origin: 'https://music.apple.com',
            Referer: 'https://music.apple.com/',
            Accept: 'application/json',
          },
        },
        5500
      );
      if (!res.ok) continue;
      const data = await res.json();

      const albums = data?.results?.albums?.data || [];
      const songs = data?.results?.songs?.data || [];

      const extractVideo = (ev) => {
        if (!ev) return null;
        const videoObj =
          ev.motionDetailSquare ||
          ev.motionSquareVideo1x1 ||
          ev.motionArtwork ||
          ev.motionDetailTall ||
          null;
        if (!videoObj?.video || typeof videoObj.video !== 'string') return null;
        return {
          rawUrl: videoObj.video,
          source: 'apple-music',
          aspectRatio:
            videoObj === ev.motionDetailTall && !ev.motionDetailSquare ? 'tall' : 'square',
        };
      };

      if (q.types === 'songs') {
        // 1) Coincidencia estricta de canción (exigir artista Y título)
        const matchedSongs = songs.filter((s) => {
          const attrs = s?.attributes;
          if (!attrs) return false;
          if (artist && tokenOverlapScore(artist, attrs.artistName || '') < 0.45) return false;
          if (title && tokenOverlapScore(title, attrs.name || '') < 0.45) return false;
          return true;
        });

        for (const s of matchedSongs) {
          const direct = extractVideo(s?.attributes?.editorialVideo);
          if (direct) return direct;
        }

        // 2) Buscar editorialVideo y recopilar álbumes REALES de las canciones coincidentes
        // (Priorizar álbumes de estudio frente a "- Single" / "Live" / "Remix")
        const rankedSongs = [...matchedSongs].sort((a, b) => {
          const albA = String(a?.attributes?.albumName || '');
          const albB = String(b?.attributes?.albumName || '');
          const scoreAlb = (name, sName) => {
            let sc = 0;
            if (/-\s*single\b/i.test(name)) sc -= 40;
            if (/-\s*ep\b/i.test(name)) sc -= 15;
            if (/\b(live|remix|karaoke|instrumental|tribute)\b/i.test(name + ' ' + sName)) sc -= 30;
            if (name && !/-\s*single\b/i.test(name)) sc += 30;
            return sc;
          };
          return (
            scoreAlb(albB, String(b?.attributes?.name || '')) -
            scoreAlb(albA, String(a?.attributes?.name || ''))
          );
        });

        const triedAlbums = new Set();
        for (const s of rankedSongs.slice(0, 6)) {
          const relAlb = s?.relationships?.albums?.data?.[0];
          const songUrlRaw = String(s?.attributes?.url || '');
          const urlAlbMatch = songUrlRaw.match(/https:\/\/music\.apple\.com\/[^?]+\/album\/[^/]+\/(\d+)/i);
          const albumId = relAlb?.id || (urlAlbMatch ? urlAlbMatch[1] : '');
          const cleanAlbumUrl =
            relAlb?.attributes?.url ||
            (urlAlbMatch ? urlAlbMatch[0] : albumId ? `https://music.apple.com/us/album/id${albumId}` : '');
          const cleanAlbumName = String(relAlb?.attributes?.name || s?.attributes?.albumName || '')
            .replace(/\s*-\s*(single|ep)$/i, '')
            .trim();

          if (!albumId || albumId.startsWith('pl.') || triedAlbums.has(albumId)) continue;
          triedAlbums.add(albumId);
          pushAlbumCandidate({
            albumId,
            albumName: cleanAlbumName,
            artistName: relAlb?.attributes?.artistName || s?.attributes?.artistName || artist,
            albumUrl: cleanAlbumUrl,
          });
          try {
            const albRes = await fetchWithTimeout(
              `https://amp-api.music.apple.com/v1/catalog/us/albums/${encodeURIComponent(albumId)}?extend=editorialVideo`,
              {
                headers: {
                  Authorization: `Bearer ${token}`,
                  Origin: 'https://music.apple.com',
                  Referer: 'https://music.apple.com/',
                  Accept: 'application/json',
                },
              },
              5000
            );
            if (!albRes.ok) continue;
            const albJson = await albRes.json();
            const albData = albJson?.data?.[0];
            if (albData?.attributes?.url) {
              const existing = matchedAlbumCandidates.find((c) => c.albumId === albumId);
              if (existing) {
                existing.albumUrl = albData.attributes.url;
                if (!existing.albumName && albData.attributes.name) {
                  existing.albumName = albData.attributes.name;
                }
              }
            }
            const found = extractVideo(albData?.attributes?.editorialVideo);
            if (found) return found;
          } catch {
            /* continuar */
          }
        }
      } else if (q.types === 'albums' && realAlbum) {
        // Solo aceptar álbum si coincide TANTO artista (>=0.45) COMO nombre del álbum (>=0.55)
        let best = null;
        let bestScore = 0;
        for (const a of albums) {
          const attrs = a?.attributes;
          const artistScore = artist ? tokenOverlapScore(artist, attrs?.artistName || '') : 0.6;
          const albumScore = tokenOverlapScore(realAlbum, attrs?.name || '');
          if (artist && artistScore < 0.45) continue;
          if (albumScore < 0.55) continue;
          pushAlbumCandidate({
            albumId: a?.id,
            albumName: attrs?.name || realAlbum,
            artistName: attrs?.artistName || artist,
            albumUrl: attrs?.url || (a?.id ? `https://music.apple.com/us/album/id${a.id}` : ''),
          });
          const extracted = extractVideo(attrs?.editorialVideo);
          if (!extracted) continue;
          const score = artistScore * 0.45 + albumScore * 0.55;
          if (score > bestScore) {
            bestScore = score;
            best = extracted;
          }
        }
        if (best) return best;
      }
    } catch {
      /* continuar */
    }
  }

  // 3) Si amp-api devolvió editorialVideo: null, extraer el mvod.itunes.apple.com/.m3u8 de la página oficial del álbum
  for (const cand of matchedAlbumCandidates.slice(0, 4)) {
    const pageHit = await extractAppleMusicCanvasFromAlbumPage(cand.albumUrl);
    if (pageHit) return pageHit;
  }

  // 4) Fallback rápido vía artwork.boidu.dev usando los nombres de álbum resueltos (priorizando álbum de estudio),
  // aceptando SOLO URLs de Apple Music CDN
  const candidateAlbumNames = [
    ...new Set(
      [realAlbum, ...matchedAlbumCandidates.map((c) => c.albumName)]
        .map((n) => String(n || '').trim())
        .filter((n) => n && !isGenericCanvasAlbum(n))
    ),
  ];
  for (const albName of candidateAlbumNames.slice(0, 3)) {
    const boiduAppleHit = await queryBoiduAppleMusicOnly(albName, title, artist);
    if (boiduAppleHit) return boiduAppleHit;
  }
  const boiduTitleHit = await queryBoiduAppleMusicOnly('', title, artist);
  if (boiduTitleHit) return boiduTitleHit;

  return null;
}

/**
 * Selecciona la mejor variante H.264 (`avc1`) de un master `.m3u8` de Apple Music.
 * Prioriza resolución 720–1080p en AVC1 para máxima compatibilidad en Chromium/Electron y baja RAM.
 */
async function pickBestHlsVariant(masterUrl) {
  const res = await fetchWithTimeout(masterUrl, {}, 5500);
  if (!res.ok) return null;
  const text = await res.text();
  if (!text.includes('#EXT-X-STREAM-INF')) {
    return { variantUrl: masterUrl, variantText: text };
  }

  const lines = text.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const uri = (lines[i + 1] || '').trim();
    if (!uri || uri.startsWith('#') || /trickplay|_iframes/i.test(uri)) continue;

    const codecsMatch = line.match(/CODECS="([^"]+)"/i);
    const codecs = codecsMatch ? codecsMatch[1].toLowerCase() : '';
    const resMatch = line.match(/RESOLUTION=(\d+)x(\d+)/i);
    const width = resMatch ? Number(resMatch[1]) : 0;
    const height = resMatch ? Number(resMatch[2]) : 0;
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;

    const isAvc = codecs.includes('avc1') || (!codecs.includes('hvc1') && !codecs.includes('hev1'));
    const isSquare = width > 0 && height > 0 && Math.abs(width - height) <= 32;

    // Puntuación: preferir AVC1, cuadrado, idealmente ~720–1080px
    let score = 0;
    if (isAvc) score += 1000;
    if (isSquare) score += 200;
    if (width >= 600 && width <= 1120) score += 300;
    else if (width > 1120 && width <= 1600) score += 150;
    else if (width > 0) score += 50;
    score += Math.min(100, bandwidth / 50000);

    variants.push({
      url: new URL(uri, masterUrl).toString(),
      score,
    });
  }

  if (variants.length === 0) return null;
  variants.sort((a, b) => b.score - a.score);
  const chosenUrl = variants[0].url;
  const varRes = await fetchWithTimeout(chosenUrl, {}, 5500);
  if (!varRes.ok) return null;
  return { variantUrl: chosenUrl, variantText: await varRes.text() };
}

/**
 * Resuelve la URL `.mp4` directa de un playlist HLS fMP4 de Apple Music cuando todos los
 * byte-ranges apuntan al mismo archivo `.mp4` (caso estándar de Apple Music CDN con CORS `*`).
 * Evita buffering en RAM del backend y reproduce instantáneamente en `<video src="...">`.
 */
async function resolveDirectMp4FromM3u8(m3u8Url) {
  try {
    const picked = await pickBestHlsVariant(m3u8Url);
    if (!picked) return null;
    const { variantUrl, variantText } = picked;
    const lines = variantText.split(/\r?\n/);

    let mapUri = null;
    const segmentUris = new Set();
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('#EXT-X-MAP:')) {
        const uriMatch = line.match(/URI="([^"]+)"/i);
        if (uriMatch) mapUri = new URL(uriMatch[1], variantUrl).toString();
        continue;
      }
      if (line.startsWith('#')) continue;
      segmentUris.add(new URL(line, variantUrl).toString());
    }

    if (
      mapUri &&
      /\.mp4(\?|$)/i.test(mapUri) &&
      segmentUris.size === 1 &&
      segmentUris.has(mapUri) &&
      isAllowedMediaUrl(mapUri)
    ) {
      return mapUri;
    }
  } catch {
    /* usar fallback proxy */
  }
  return null;
}

/**
 * Empaqueta un playlist fMP4 corto de Apple Music en un único Buffer `video/mp4` nativo.
 */
async function buildMp4BufferFromM3u8(m3u8Url) {
  const picked = await pickBestHlsVariant(m3u8Url);
  if (!picked) return null;

  const { variantUrl, variantText } = picked;
  const lines = variantText.split(/\r?\n/);

  let mapEntry = null;
  const segments = [];
  let pendingByteRange = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-MAP:')) {
      const uriM = line.match(/URI="([^"]+)"/i);
      const brM = line.match(/BYTERANGE="(\d+)(?:@(\d+))?"/i);
      if (uriM) {
        mapEntry = {
          url: new URL(uriM[1], variantUrl).toString(),
          byteRange: brM ? { length: Number(brM[1]), offset: Number(brM[2] || 0) } : null,
        };
      }
      continue;
    }

    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      const brM = line.match(/(\d+)(?:@(\d+))?/);
      if (brM) {
        pendingByteRange = {
          length: Number(brM[1]),
          offset: brM[2] !== undefined ? Number(brM[2]) : null,
        };
      }
      continue;
    }

    if (!line.startsWith('#')) {
      segments.push({
        url: new URL(line, variantUrl).toString(),
        byteRange: pendingByteRange,
      });
      pendingByteRange = null;
    }
  }

  if (segments.length === 0) return null;

  // Caso óptimo: todos los segmentos + MAP apuntan al MISMO archivo .mp4 por byteranges -> descargar el .mp4 completo una sola vez
  const uniqueUrls = new Set([
    ...(mapEntry ? [mapEntry.url] : []),
    ...segments.map((s) => s.url),
  ]);
  if (uniqueUrls.size === 1) {
    const singleUrl = [...uniqueUrls][0];
    if (!isAllowedMediaUrl(singleUrl)) return null;
    const singleRes = await fetchWithTimeout(singleUrl, {}, 8000);
    if (!singleRes.ok) return null;
    const arr = new Uint8Array(await singleRes.arrayBuffer());
    if (arr.byteLength === 0 || arr.byteLength > MAX_SINGLE_VIDEO_BYTES) return null;
    return Buffer.from(arr);
  }

  // Caso multi-segmento fMP4 (init + pocos .m4s/.mp4): descargar en orden (máximo 12 segmentos)
  const itemsToFetch = [
    ...(mapEntry ? [mapEntry] : []),
    ...segments.slice(0, 12),
  ];

  const chunks = [];
  let totalBytes = 0;

  for (const item of itemsToFetch) {
    if (!isAllowedMediaUrl(item.url)) return null;
    const headers = {};
    if (item.byteRange && item.byteRange.offset !== null) {
      const end = item.byteRange.offset + item.byteRange.length - 1;
      headers.Range = `bytes=${item.byteRange.offset}-${end}`;
    }
    const segRes = await fetchWithTimeout(item.url, { headers }, 6500);
    if (!segRes.ok) return null;
    const buf = Buffer.from(await segRes.arrayBuffer());
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_SINGLE_VIDEO_BYTES) return null;
    chunks.push(buf);
  }

  if (chunks.length === 0) return null;
  return Buffer.concat(chunks, totalBytes);
}

/**
 * GET /api/music/canvas?title=...&artist=...&album=...&platform=youtube|spotify&preferredSource=auto|apple-music|spotify-canvas&spotifyId=...&youtubeId=...
 */
router.get('/api/music/canvas', async (req, res) => {
  const rawTitle = String(req.query.title || '').trim();
  const rawArtist = String(req.query.artist || '').trim();
  const rawAlbum = String(req.query.album || '').trim();
  const platform = String(req.query.platform || 'youtube').trim().toLowerCase();
  const preferredSource = String(req.query.preferredSource || 'auto').trim().toLowerCase();
  const spotifyId = String(req.query.spotifyId || '').trim();
  const youtubeId = String(req.query.youtubeId || '').trim();

  if (!rawTitle && !rawAlbum && !spotifyId && !youtubeId) {
    return res.json({ videoUrl: null, streamType: 'none', source: 'none' });
  }

  const title = cleanMetadataText(rawTitle);
  const artist = cleanMetadataText(rawArtist);
  const album = isGenericCanvasAlbum(rawAlbum) ? '' : cleanMetadataText(rawAlbum);
  const cacheKey = buildCanvasCacheKey({
    platform,
    preferredSource,
    artist,
    title,
    album,
    spotifyId,
    youtubeId,
  });

  const cached = canvasCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json(cached.payload);
  }

  try {
    const providerOrder = resolveCanvasProviderOrder(platform, preferredSource);
    let found = null;
    for (const provider of providerOrder) {
      if (provider === 'apple-music') {
        found = await queryAppleMusicCanvas(title, artist, album);
      } else if (provider === 'spotify-canvas') {
        found = await querySpotifyCanvas(title, artist, spotifyId, youtubeId);
      } else if (provider === 'tidal') {
        found = await queryTidalCanvas(title, artist, album);
      } else if (provider === 'boidu') {
        found = await queryBoiduCanvas(title, artist, album);
      } else if (provider === 'koiiverse') {
        found = await queryKoiiverseCanvas(title, artist, album);
      }
      if (found && found.rawUrl) break;
    }

    if (!found || !found.rawUrl) {
      const missPayload = { videoUrl: null, streamType: 'none', source: 'none' };
      setBoundedCache(
        canvasCache,
        cacheKey,
        { payload: missPayload, expiresAt: Date.now() + MISS_TTL_MS },
        MAX_CANVAS_CACHE
      );
      return res.json(missPayload);
    }

    const isM3u8 = /\.m3u8(\?|$)/i.test(found.rawUrl);
    let payload;
    if (isM3u8) {
      const directMp4 = await resolveDirectMp4FromM3u8(found.rawUrl);
      payload = directMp4
        ? {
            videoUrl: directMp4,
            streamType: 'mp4',
            source: found.source,
            aspectRatio: found.aspectRatio || 'square',
          }
        : {
            videoUrl: `/api/music/canvas/stream?m3u8=${encodeURIComponent(found.rawUrl)}`,
            streamType: 'proxy-mp4',
            source: found.source,
            aspectRatio: found.aspectRatio || 'square',
          };
    } else {
      payload = {
        videoUrl: found.rawUrl,
        streamType: 'mp4',
        source: found.source,
        aspectRatio: found.aspectRatio || 'square',
      };
    }

    setBoundedCache(
      canvasCache,
      cacheKey,
      { payload, expiresAt: Date.now() + HIT_TTL_MS },
      MAX_CANVAS_CACHE
    );
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.json(payload);
  } catch {
    return res.json({ videoUrl: null, streamType: 'none', source: 'none' });
  }
});

/**
 * GET /api/music/canvas/stream?m3u8=<url>
 * Convierte un loop fMP4 `.m3u8` de Apple Music en `video/mp4` con soporte Range para `<video loop>`.
 */
router.get('/api/music/canvas/stream', async (req, res) => {
  const m3u8Url = String(req.query.m3u8 || '').trim();
  if (!m3u8Url || !isAllowedMediaUrl(m3u8Url)) {
    return res.status(400).end();
  }

  try {
    let entry = streamBufferCache.get(m3u8Url);
    if (!entry || entry.expiresAt <= Date.now()) {
      const buffer = await buildMp4BufferFromM3u8(m3u8Url);
      if (!buffer || buffer.byteLength === 0) {
        return res.status(404).end();
      }
      entry = {
        buffer,
        contentType: 'video/mp4',
        expiresAt: Date.now() + 30 * 60 * 1000,
      };
      setBoundedCache(streamBufferCache, m3u8Url, entry, MAX_STREAM_BUFFER_CACHE);
    }

    const { buffer, contentType } = entry;
    const total = buffer.byteLength;
    const rangeHeader = req.headers.range;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (rangeHeader) {
      const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
      if (match) {
        const start = Math.min(Number(match[1]), total - 1);
        const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
        const chunk = buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        return res.end(chunk);
      }
    }

    res.setHeader('Content-Length', String(total));
    return res.end(buffer);
  } catch {
    return res.status(502).end();
  }
});

export default router;
