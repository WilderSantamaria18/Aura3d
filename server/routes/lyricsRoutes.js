/**
 * server/routes/lyricsRoutes.js — Rutas modulares de letras sincronizadas y traducción.
 *
 * Cascada inspirada en Lelonio/Square:
 *  1. AMLL TTML DB (búsqueda exacta por Spotify Track ID → palabra-por-palabra)
 *  2. BetterLyrics TTML (palabra-por-palabra con título + artista + duración)
 *  3. lossless.wtf (LRC sincronizado / texto plano)
 *  4. NetEase Cloud Music (LRC con milisegundos, excelente cobertura J-Pop/K-Pop/C-Pop/indie)
 *  + Endpoint de traducción por bloques `/api/lyrics/translate`.
 */

import express from 'express';
import zlib from 'node:zlib';

const router = express.Router();

const losslessLyricsCache = new Map();
const translateLyricsCache = new Map();

const AMLL_BASE = 'https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/spotify-lyrics';
const UNISON_URL = 'https://unison.betterlyrics.org/lyrics';
const LYRICSPLUS_URLS = [
  'https://lyricsplus.binimum.org/v2/lyrics/get',
  'https://lyricsplus.prjktla.my.id/v2/lyrics/get',
  'https://lyricsplus.prjktla.workers.dev/v2/lyrics/get',
];
const LRCRED_BASE = 'https://lrc.red';
const SIMPMUSIC_URLS = [
  'https://api-lyrics.simpmusic.org/v1',
  'https://musicfy-yt-music-server.onrender.com/v1',
];
const LYRICA_URL = 'https://lyrica.vercel.app/api/lyrics';
const LRCLIB_SEARCH_URL = 'https://lrclib.net/api/search';
const LYRICS_OVH_URL = 'https://api.lyrics.ovh/v1';
const NETEASE_SEARCH_URL = 'https://music.163.com/api/search/pc';
const NETEASE_LYRIC_URL = 'https://music.163.com/api/song/lyric';
const NETEASE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const NETEASE_COOKIE = 'os=pc; NMTID=00OAVK3xqDG726ITU6jopU6jF2yMk0AAAGCO8l1BA;';
const MOCHY_UA = 'Mochy (+https://github.com/realidkroo/Mochy-Music)';
const MAX_LOSSLESS_CACHE = 48;

let cachedDeezerJwt = { token: '', exp: 0 };

export function parseTtmlTimestampToSec(raw) {
  if (!raw || typeof raw !== 'string') return 0;
  const s = raw.trim();
  if (s.endsWith('s')) return parseFloat(s.slice(0, -1)) || 0;
  const parts = s.split(':').map((p) => parseFloat(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function formatLrcTag(sec) {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(safe / 60).toString().padStart(2, '0');
  const s = (safe % 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

export function convertTtmlToEnhancedLrc(ttml) {
  if (typeof ttml !== 'string' || !ttml.includes('<p')) return null;
  const decodeXml = (str) =>
    str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;/g, "'");
  const lines = [];
  const pRegex = /<p\b[^>]*\bbegin="([^"]+)"[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = pRegex.exec(ttml)) !== null) {
    const lineStart = parseTtmlTimestampToSec(match[1]);
    const inner = match[2];
    const spanRegex = /<span\b[^>]*\bbegin="([^"]+)"[^>]*>([\s\S]*?)<\/span>/gi;
    const words = [];
    let sm;
    while ((sm = spanRegex.exec(inner)) !== null) {
      const wStart = parseTtmlTimestampToSec(sm[1]);
      const wText = decodeXml(sm[2].replace(/<[^>]+>/g, '')).trim();
      if (wText) words.push(`<${formatLrcTag(wStart)}>${wText}`);
    }
    if (words.length > 0) {
      lines.push(`[${formatLrcTag(lineStart)}] ${words.join(' ')}`);
    } else {
      const plain = decodeXml(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (plain) lines.push(`[${formatLrcTag(lineStart)}] ${plain}`);
    }
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

export function cleanTrackTitleForLyrics(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // Eliminar sufijos de álbum/canal separados por barra vertical (`| nadie sabe...`, `| Official Video`)
  s = s.replace(/\s*\|\s*.*$/, '');
  // Eliminar etiquetas de vídeo/audio en inglés y español (paréntesis y corchetes)
  s = s.replace(
    /\s*\((?:official|oficial|lyric|lyrics|letra|audio|video|v[ií]deo|videoclip|visualizer|visualizador|hd|4k|mv|m\/v|explicit|clean|en\s+vivo|live|music\s+video|video\s+oficial|audio\s+oficial|letra\s+oficial)[^)]*\)/gi,
    ''
  );
  s = s.replace(
    /\s*\[(?:official|oficial|lyric|lyrics|letra|audio|video|v[ií]deo|videoclip|visualizer|visualizador|hd|4k|mv|m\/v|remaster[^\]]*|explicit|clean|en\s+vivo|live|music\s+video|video\s+oficial|audio\s+oficial|letra\s+oficial)[^\]]*\]/gi,
    ''
  );
  s = s.replace(/\s*\((?:feat\.?|ft\.?|featuring|with|con)\s+[^)]+\)/gi, '');
  s = s.replace(
    /\s*[-–—]\s*(?:\d{4}\s+)?(?:remaster(?:ed)?|live(?:\s+at\s+.*)?|en\s+vivo|radio\s+edit|deluxe(?:\s+edition)?|single\s+version|album\s+version|official\s+(?:music\s+)?video|video\s+oficial|audio\s+oficial|lyric\s+video|explicit|clean).*$/i,
    ''
  );
  return s.replace(/\s+/g, ' ').trim();
}

function normalizeLyricsTokens(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCleanTitleAndArtist(rawTitle, rawArtist) {
  let cleanArtist = String(rawArtist || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\bVEVO$/i, '')
    .replace(/\s+Official$/i, '')
    .trim();
  let cleanTitle = cleanTrackTitleForLyrics(rawTitle) || String(rawTitle || '').trim();

  // Si el título de YouTube viene en formato «Artista - Canción», separar para no confundir a los proveedores
  const dashMatch = cleanTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    const left = dashMatch[1].trim();
    const right = dashMatch[2].trim();
    const leftNorm = normalizeLyricsTokens(left);
    const artistNorm = normalizeLyricsTokens(cleanArtist);
    const isGenericArtist = !artistNorm || artistNorm === 'youtube' || artistNorm === 'youtube music';
    if (
      right.length >= 2 &&
      (isGenericArtist ||
        (artistNorm && (leftNorm.includes(artistNorm) || artistNorm.includes(leftNorm))))
    ) {
      cleanTitle = cleanTrackTitleForLyrics(right) || right;
      if (isGenericArtist || left.length <= 40) {
        cleanArtist = left;
      }
    }
  }

  const primaryArtist =
    cleanArtist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|×|\by\b)\s*/i)[0]?.trim() || cleanArtist;

  return { title: cleanTitle, artist: primaryArtist };
}

function isLrclibCandidateMatch(row, targetTitle, targetArtist, targetDurationSec) {
  const candTitle = normalizeLyricsTokens(cleanTrackTitleForLyrics(row?.trackName || row?.name || ''));
  const wantTitle = normalizeLyricsTokens(targetTitle);
  if (!candTitle || !wantTitle) return false;

  const wantWords = wantTitle.split(' ').filter((w) => w.length >= 2);
  const titleOverlap =
    candTitle.includes(wantTitle) ||
    wantTitle.includes(candTitle) ||
    (wantWords.length > 0 &&
      wantWords.filter((w) => candTitle.includes(w)).length / wantWords.length >= 0.6);
  if (!titleOverlap) return false;

  const wantArtist = normalizeLyricsTokens(targetArtist);
  const candArtist = normalizeLyricsTokens(row?.artistName || '');
  if (wantArtist && candArtist) {
    const artistWords = wantArtist.split(' ').filter((w) => w.length >= 2);
    const artistMatch =
      candArtist.includes(wantArtist) ||
      wantArtist.includes(candArtist) ||
      (artistWords.length > 0 && artistWords.some((w) => candArtist.includes(w)));
    if (!artistMatch) return false;
  }

  if (targetDurationSec > 10 && Number(row?.duration) > 10) {
    if (Math.abs(Number(row.duration) - targetDurationSec) > 18) return false;
  }
  return true;
}

function cleanNetEaseLrc(rawLrc) {
  if (typeof rawLrc !== 'string' || !rawLrc.trim()) return null;
  const lineRe = /^\[(\d{1,2}):(\d{2})[.:](\d{2,3})\](.*)$/;
  const out = [];
  for (const rawLine of rawLrc.split(/\r?\n/)) {
    const m = rawLine.trim().match(lineRe);
    if (!m) continue;
    const text = m[4].trim();
    if (!text) continue;
    if (/^(?:作词|作曲|编曲|制作人|混音|母带|录音)\s*[:：]/i.test(text)) continue;
    const frac = m[3].padEnd(2, '0').slice(0, 2);
    out.push(`[${m[1].padStart(2, '0')}:${m[2]}.${frac}] ${text}`);
  }
  return out.length > 0 ? out.join('\n') : null;
}

async function fetchAmllTtml(spotifyTrackId, signal) {
  const cleanId = String(spotifyTrackId || '')
    .replace(/^spotify:track:/i, '')
    .trim();
  if (!/^[A-Za-z0-9]{22}$/.test(cleanId)) return null;
  try {
    const res = await fetch(`${AMLL_BASE}/${cleanId}.ttml`, {
      headers: { Accept: 'application/xml, text/plain', 'User-Agent': 'Aura3D/2.0' },
      signal,
    });
    if (!res.ok) return null;
    const ttml = await res.text();
    const enhancedLrc = convertTtmlToEnhancedLrc(ttml);
    return enhancedLrc
      ? { syncedLyrics: enhancedLrc, plainLyrics: null, source: 'amll-ttml' }
      : null;
  } catch {
    return null;
  }
}

async function fetchNetEaseLyrics(title, artist, durationSec, signal) {
  try {
    const q = artist ? `${title} ${artist}` : title;
    const searchRes = await fetch(
      `${NETEASE_SEARCH_URL}?s=${encodeURIComponent(q)}&type=1&offset=0&limit=6`,
      {
        headers: {
          'User-Agent': NETEASE_UA,
          Referer: 'https://music.163.com',
          Cookie: NETEASE_COOKIE,
        },
        signal,
      }
    );
    if (!searchRes.ok) return null;
    const searchJson = await searchRes.json();
    const songs = searchJson?.result?.songs;
    if (!Array.isArray(songs) || songs.length === 0) return null;

    const targetArtistLower = (artist || '').toLowerCase().trim();
    const durationMs = durationSec > 0 ? durationSec * 1000 : 0;

    let bestId = null;
    let minDiff = Infinity;

    for (const song of songs.slice(0, 6)) {
      const id = Number(song?.id);
      if (!Number.isFinite(id) || id <= 0) continue;

      const songArtistStr = Array.isArray(song.artists)
        ? song.artists.map((a) => String(a?.name || '')).filter(Boolean).join(', ')
        : '';
      const songDurSec = Number(song?.duration || 0) / 1000;
      if (
        !isLrclibCandidateMatch(
          { trackName: song?.name || '', artistName: songArtistStr, duration: songDurSec },
          title,
          artist,
          durationSec
        )
      ) {
        continue;
      }

      const songDurMs = Number(song?.duration || 0);
      const diff = durationMs > 0 && songDurMs > 0 ? Math.abs(songDurMs - durationMs) : 0;
      if (diff < minDiff) {
        minDiff = diff;
        bestId = id;
      }
    }

    if (!bestId || (durationMs > 0 && minDiff > 8000)) return null;

    const lyricRes = await fetch(`${NETEASE_LYRIC_URL}?id=${bestId}&lv=1&kv=1&tv=-1`, {
      headers: {
        'User-Agent': NETEASE_UA,
        Referer: 'https://music.163.com',
      },
      signal,
    });
    if (!lyricRes.ok) return null;
    const lyricJson = await lyricRes.json();
    const cleaned = cleanNetEaseLrc(lyricJson?.lrc?.lyric);
    return cleaned ? { syncedLyrics: cleaned, plainLyrics: null, source: 'netease-lrc' } : null;
  } catch {
    return null;
  }
}

const KUGOU_XOR_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];

/** Descifra un buffer KRC de KuGou (cabecera `krc1` + XOR 16 bytes + zlib). */
export function decryptKugouKrc(rawBuf) {
  if (!rawBuf || rawBuf.length <= 4) return null;
  if (rawBuf.subarray(0, 4).toString('ascii') !== 'krc1') return null;
  const xored = Buffer.allocUnsafe(rawBuf.length - 4);
  for (let i = 0; i < xored.length; i++) {
    xored[i] = rawBuf[i + 4] ^ KUGOU_XOR_KEY[i % KUGOU_XOR_KEY.length];
  }
  try {
    return zlib.inflateSync(xored).toString('utf8');
  } catch {
    return null;
  }
}

/** Convierte KRC de KuGou (`[start,len]<offset,len,0>text`) a Enhanced LRC palabra-por-palabra. */
export function convertKrcToEnhancedLrc(krcText, title = '') {
  if (!krcText || typeof krcText !== 'string') return null;
  const parsedLines = [];
  const lineRe = /^\[(\d+),(\d+)\](.*)$/;
  const wordRe = /<(\d+),(\d+),\d+>([^<]*)/g;

  for (const rawLine of krcText.split(/\r?\n/)) {
    const m = rawLine.trim().match(lineRe);
    if (!m) continue;
    const startMs = Number(m[1]);
    const rest = m[3] || '';
    const pieces = [];
    let fullText = '';
    for (const wm of rest.matchAll(wordRe)) {
      const offsetMs = Number(wm[1]);
      const chunk = wm[3] || '';
      fullText += chunk;
      if (chunk.trim()) {
        pieces.push({ timeMs: startMs + offsetMs, text: chunk });
      }
    }
    const cleanText = fullText.trim();
    if (!cleanText) continue;
    parsedLines.push({ startMs, text: cleanText, pieces });
  }

  const titleLower = (title || '').trim().toLowerCase();
  const firstSungIdx = parsedLines.findIndex((line) => {
    const t = line.text;
    if (t.includes('：') || t.includes(':')) return false;
    if (titleLower && t.toLowerCase().startsWith(titleLower) && t.includes(' - ')) return false;
    return true;
  });
  const sung = firstSungIdx >= 0 ? parsedLines.slice(firstSungIdx) : [];
  if (sung.length === 0) return null;

  const out = sung.map((line) => {
    const head = `[${formatLrcTag(line.startMs / 1000)}]`;
    if (line.pieces.length > 1) {
      const wordsStr = line.pieces
        .map((p) => `<${formatLrcTag(p.timeMs / 1000)}>${p.text}`)
        .join('');
      return `${head}${wordsStr}`;
    }
    return `${head}${line.text}`;
  });
  return out.join('\n');
}

/** Consulta KuGou (letras KRC sincronizadas por palabra — portado de Square `KuGou.kt`). */
async function fetchKuGouLyrics(title, artist, durationSec, signal) {
  try {
    const durationMs = durationSec > 10 ? durationSec * 1000 : 0;
    const keyword = `${artist} - ${title}`.trim();
    const searchUrl =
      `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&hash=&keyword=${encodeURIComponent(keyword)}` +
      (durationMs > 0 ? `&duration=${durationMs}` : '');
    const searchRes = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal,
    });
    if (!searchRes.ok) return null;
    const searchData = await searchRes.json();
    const candidates = Array.isArray(searchData?.candidates) ? searchData.candidates : [];
    const valid = candidates.filter((c) => {
      if (!c?.id || !c?.accesskey) return false;
      const candDurSec = Number.isFinite(Number(c.duration)) ? Number(c.duration) / 1000 : 0;
      if (durationMs > 0 && candDurSec > 0 && Math.abs(Number(c.duration) - durationMs) > 4500) {
        return false;
      }
      // Validar estrictamente título y artista para jamás devolver una canción equivocada de KuGou
      return isLrclibCandidateMatch(
        {
          trackName: c.song || c.title || '',
          artistName: c.singer || c.artist || '',
          duration: candDurSec,
        },
        title,
        artist,
        durationSec
      );
    });
    if (valid.length === 0) return null;
    valid.sort((a, b) => {
      if (durationMs <= 0) return 0;
      return Math.abs(Number(a.duration || 0) - durationMs) - Math.abs(Number(b.duration || 0) - durationMs);
    });
    const best = valid[0];
    const dlUrl = `https://lyrics.kugou.com/download?ver=1&client=pc&fmt=krc&charset=utf8&id=${encodeURIComponent(best.id)}&accesskey=${encodeURIComponent(best.accesskey)}`;
    const dlRes = await fetch(dlUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal,
    });
    if (!dlRes.ok) return null;
    const dlJson = await dlRes.json();
    if (!dlJson?.content) return null;
    const decrypted = decryptKugouKrc(Buffer.from(dlJson.content, 'base64'));
    const enhancedLrc = convertKrcToEnhancedLrc(decrypted, title);
    return enhancedLrc ? { syncedLyrics: enhancedLrc, plainLyrics: null, source: 'kugou-krc' } : null;
  } catch {
    return null;
  }
}

/**
 * Convierte la respuesta JSON de LyricsPlus / KPoe (word-synced o line-synced) a Enhanced LRC.
 */
export function convertLyricsPlusToLrc(data) {
  const rows = Array.isArray(data?.lyrics) ? data.lyrics : [];
  if (rows.length === 0) return null;
  const out = [];
  for (const row of rows) {
    const startMs = Number(row?.time);
    if (!Number.isFinite(startMs) || startMs < 0) continue;
    const lineTag = `[${formatLrcTag(startMs / 1000)}]`;
    const syllabus = Array.isArray(row?.syllabus) ? row.syllabus : [];
    if (syllabus.length > 0) {
      const words = [];
      for (const syl of syllabus) {
        const wMs = Number(syl?.time);
        const wText = typeof syl?.text === 'string' ? syl.text.trim() : '';
        if (!wText) continue;
        const t = Number.isFinite(wMs) && wMs >= 0 ? wMs / 1000 : startMs / 1000;
        words.push(`<${formatLrcTag(t)}>${wText}`);
      }
      if (words.length > 0) {
        out.push(`${lineTag} ${words.join(' ')}`);
        continue;
      }
    }
    const text = typeof row?.text === 'string' ? row.text.replace(/\s+/g, ' ').trim() : '';
    if (text) out.push(`${lineTag} ${text}`);
  }
  return out.length > 0 ? out.join('\n') : null;
}

/**
 * LyricsPlus (KPoe v2 federado estilo Square: Apple / Musixmatch / Spotify word-synced).
 * Prueba primero `prjktla.my.id` (primario en Square) y cae a `workers.dev`.
 */
async function fetchLyricsPlusLyrics(title, artist, album, durationSec, outerSignal) {
  const params = new URLSearchParams({
    title,
    artist,
    source: 'apple,lyricsplus,musixmatch-word,musixmatch,spotify',
  });
  if (album) params.set('album', album);
  if (durationSec > 0) params.set('duration', String(durationSec));
  const qs = params.toString();

  for (const baseUrl of LYRICSPLUS_URLS) {
    if (outerSignal?.aborted) return null;
    const localCtrl = new AbortController();
    const onOuterAbort = () => localCtrl.abort();
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => localCtrl.abort(), 3800);
    try {
      const res = await fetch(`${baseUrl}?${qs}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Lyricify-Android/2.0 (Android; Cloud-Music-Sync)',
          'X-Client-Package': 'Lyricify-Android',
        },
        signal: localCtrl.signal,
      });
      if (!res.ok) continue;
      const data = await res.json();
      const lrc = convertLyricsPlusToLrc(data);
      if (lrc) return { syncedLyrics: lrc, plainLyrics: null, source: 'lyricsplus' };
    } catch {
      /* probar siguiente mirror */
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
    }
  }
  return null;
}

/**
 * Convierte la respuesta JSON de Lyrica (sílabas/palabras o líneas) a Enhanced LRC.
 */
export function convertLyricaToEnhancedLrc(root) {
  const linesArr = Array.isArray(root?.lines) ? root.lines : [];
  if (linesArr.length === 0) return null;
  const out = [];
  for (const lineObj of linesArr) {
    const startMs = Number(lineObj?.startMs ?? lineObj?.startTimeMs);
    if (!Number.isFinite(startMs) || startMs < 0) continue;
    const lineTag = `[${formatLrcTag(startMs / 1000)}]`;
    const rawWords = Array.isArray(lineObj?.words)
      ? lineObj.words
      : Array.isArray(lineObj?.syllables)
        ? lineObj.syllables
        : [];
    if (rawWords.length > 0) {
      const words = [];
      for (const w of rawWords) {
        const wText = typeof (w?.text ?? w?.word) === 'string' ? String(w.text ?? w.word).trim() : '';
        if (!wText) continue;
        const wMs = Number(w?.startMs ?? w?.startTimeMs ?? startMs);
        const t = Number.isFinite(wMs) && wMs >= 0 ? wMs / 1000 : startMs / 1000;
        words.push(`<${formatLrcTag(t)}>${wText}`);
      }
      if (words.length > 0) {
        out.push(`${lineTag} ${words.join(' ')}`);
        continue;
      }
    }
    const text = typeof lineObj?.text === 'string' ? lineObj.text.replace(/\s+/g, ' ').trim() : '';
    if (text) out.push(`${lineTag} ${text}`);
  }
  return out.length > 0 ? out.join('\n') : null;
}

/**
 * Lyrica (multi-fuente sílaba/palabra estilo Square, sin API key, timeout 3500 ms).
 */
async function fetchLyricaLyrics(title, artist, durationSec, outerSignal) {
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3500);
  try {
    const params = new URLSearchParams({ track: title, artist, sync: 'syllable' });
    if (durationSec > 0) params.set('duration', String(durationSec));
    const res = await fetch(`${LYRICA_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Aura3D/2.0' },
      signal: localCtrl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const lrc = convertLyricaToEnhancedLrc(data);
    return lrc ? { syncedLyrics: lrc, plainLyrics: null, source: 'lyrica' } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function fetchBetterLyrics(title, artist, rawAlbum, durationSec, outerSignal) {
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3800);
  try {
    const blParams = new URLSearchParams({ s: title, a: artist });
    if (durationSec > 0) blParams.set('d', String(durationSec));
    if (rawAlbum) blParams.set('al', rawAlbum);
    const blRes = await fetch(`https://lyrics-api.boidu.dev/getLyrics?${blParams.toString()}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Aura3D/2.0' },
      signal: localCtrl.signal,
    });
    if (!blRes.ok) return null;
    const blData = await blRes.json();
    if (typeof blData?.ttml === 'string' && blData.ttml.startsWith('<')) {
      const enhancedLrc = convertTtmlToEnhancedLrc(blData.ttml);
      if (enhancedLrc) {
        return { syncedLyrics: enhancedLrc, plainLyrics: null, source: 'betterlyrics-ttml' };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function fetchLosslessWtf(title, artist, outerSignal) {
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3500);
  try {
    const url = `https://lyrics.lossless.wtf/api/lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}`;
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Aura3D/2.0' },
      signal: localCtrl.signal,
    });
    if (!r.ok) return null;
    const data = await r.json();
    const synced =
      typeof data?.syncedLyrics === 'string'
        ? data.syncedLyrics
        : typeof data?.lrc === 'string'
          ? data.lrc
          : null;
    const plain =
      typeof data?.plainLyrics === 'string'
        ? data.plainLyrics
        : typeof data?.lyrics === 'string'
          ? data.lyrics
          : null;
    if (synced || plain) {
      return { syncedLyrics: synced, plainLyrics: plain, source: 'lossless.wtf' };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function fetchLrclibBackend(title, artist, durationSec, outerSignal) {
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3800);
  try {
    const q = artist ? `${artist} ${title}` : title;
    const res = await fetch(`${LRCLIB_SEARCH_URL}?q=${encodeURIComponent(q)}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Aura3D/2.0' },
      signal: localCtrl.signal,
    });
    if (!res.ok) return null;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const usable = rows.filter(
      (r) => r && (r.syncedLyrics || r.plainLyrics) && isLrclibCandidateMatch(r, title, artist, durationSec)
    );
    if (usable.length === 0) return null;
    usable.sort((a, b) => {
      const aScore = (a.syncedLyrics ? 40 : 0) - (durationSec > 0 && a.duration ? Math.abs(a.duration - durationSec) : 0);
      const bScore = (b.syncedLyrics ? 40 : 0) - (durationSec > 0 && b.duration ? Math.abs(b.duration - durationSec) : 0);
      return bScore - aScore;
    });
    const best = usable[0];
    return {
      syncedLyrics: typeof best.syncedLyrics === 'string' ? best.syncedLyrics : null,
      plainLyrics: typeof best.plainLyrics === 'string' ? best.plainLyrics : null,
      source: 'lrclib',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

async function fetchLyricsOvhBackend(title, artist, outerSignal) {
  if (!artist || !title) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3200);
  try {
    const res = await fetch(
      `${LYRICS_OVH_URL}/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'Aura3D/2.0' },
        signal: localCtrl.signal,
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.lyrics === 'string' && data.lyrics.trim()) {
      return { syncedLyrics: null, plainLyrics: data.lyrics.trim(), source: 'lyrics-ovh' };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Unison (BetterLyrics federado — portado de `Mochy-Desktop/core/src/lyrics/providers.rs`).
 */
async function fetchUnisonLyrics(title, artist, album, durationSec, outerSignal) {
  if (!title) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3800);
  try {
    const params = new URLSearchParams({ song: title, artist });
    if (album) params.set('album', album);
    if (durationSec > 0) params.set('duration', String(durationSec));
    const res = await fetch(`${UNISON_URL}?${params.toString()}`, {
      headers: { Accept: 'application/json, text/plain', 'User-Agent': MOCHY_UA },
      signal: localCtrl.signal,
    });
    if (!res.ok) return null;
    const raw = await res.text();
    if (!raw || !raw.trim()) return null;
    if (raw.trim().startsWith('<')) {
      const lrc = convertTtmlToEnhancedLrc(raw);
      return lrc ? { syncedLyrics: lrc, plainLyrics: null, source: 'unison' } : null;
    }
    try {
      const json = JSON.parse(raw);
      if (typeof json?.ttml === 'string' && json.ttml.includes('<p')) {
        const lrc = convertTtmlToEnhancedLrc(json.ttml);
        if (lrc) return { syncedLyrics: lrc, plainLyrics: null, source: 'unison' };
      }
      if (typeof json?.syncedLyrics === 'string' && json.syncedLyrics.trim()) {
        return { syncedLyrics: json.syncedLyrics.trim(), plainLyrics: null, source: 'unison' };
      }
      if (typeof json?.lrc === 'string' && json.lrc.trim()) {
        return { syncedLyrics: json.lrc.trim(), plainLyrics: null, source: 'unison' };
      }
      const lp = convertLyricsPlusToLrc(json);
      if (lp) return { syncedLyrics: lp, plainLyrics: null, source: 'unison' };
    } catch {
      if (/\[\d{1,2}:\d{2}/.test(raw)) {
        return { syncedLyrics: raw.trim(), plainLyrics: null, source: 'unison' };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * SimpMusic Lyrics API (match exacto por `videoId` de YouTube o búsqueda por título/artista).
 */
async function fetchSimpMusicLyrics(title, artist, videoId, durationSec, outerSignal) {
  const cleanVid = String(videoId || '').replace(/^yt_/, '').trim();
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3800);
  try {
    for (const base of SIMPMUSIC_URLS) {
      if (localCtrl.signal.aborted) break;
      const url = cleanVid
        ? `${base}/${encodeURIComponent(cleanVid)}`
        : `${base}/search?q=${encodeURIComponent(`${artist} ${title}`.trim())}`;
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': MOCHY_UA },
          signal: localCtrl.signal,
        });
        if (!res.ok) continue;
        const json = await res.json();
        const rows = Array.isArray(json?.data)
          ? json.data
          : Array.isArray(json)
            ? json
            : json?.data
              ? [json.data]
              : [json];
        for (const row of rows) {
          if (!row) continue;
          if (
            !cleanVid &&
            !isLrclibCandidateMatch(
              {
                trackName: row.songTitle || row.title || '',
                artistName: row.artistName || row.artist || '',
                duration: Number(row.durationSeconds || row.duration || 0),
              },
              title,
              artist,
              durationSec
            )
          ) {
            continue;
          }
          const synced = typeof row.syncedLyrics === 'string' && row.syncedLyrics.trim() ? row.syncedLyrics.trim() : null;
          const plain = typeof row.plainLyrics === 'string' && row.plainLyrics.trim() ? row.plainLyrics.trim() : null;
          if (synced || plain) {
            return { syncedLyrics: synced, plainLyrics: plain, source: 'simpmusic' };
          }
        }
      } catch {
        /* probar siguiente mirror */
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * LrcRed (`https://lrc.red` — portado de Mochy-Desktop `lrcred_lyrics`).
 */
async function fetchLrcRedLyrics(title, artist, album, durationSec, outerSignal) {
  if (!title) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 3600);
  try {
    const params = new URLSearchParams({ title, artist });
    if (album) params.set('album', album);
    if (durationSec > 0) params.set('duration', String(durationSec));
    const res = await fetch(`${LRCRED_BASE}/api/lyrics?${params.toString()}`, {
      headers: { Accept: 'application/json, text/plain', 'User-Agent': MOCHY_UA },
      signal: localCtrl.signal,
    });
    if (!res.ok) return null;
    const raw = await res.text();
    if (!raw.trim()) return null;
    try {
      const json = JSON.parse(raw);
      const synced = typeof (json?.syncedLyrics || json?.lrc) === 'string' ? (json.syncedLyrics || json.lrc).trim() : null;
      const plain = typeof (json?.plainLyrics || json?.plain) === 'string' ? (json.plainLyrics || json.plain).trim() : null;
      if (synced || plain) return { syncedLyrics: synced, plainLyrics: plain, source: 'lrcred' };
    } catch {
      if (/\[\d{1,2}:\d{2}/.test(raw)) {
        return { syncedLyrics: raw.trim(), plainLyrics: null, source: 'lrcred' };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * Deezer Lyrics vía JWT anónimo + GraphQL (`pipe.deezer.com/api`, portado de Mochy-Desktop).
 */
async function fetchDeezerLyrics(title, artist, durationSec, outerSignal) {
  if (!title) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 4500);
  try {
    const q = artist ? `artist:"${artist}" track:"${title}"` : title;
    const sRes = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=5`,
      { headers: { 'User-Agent': MOCHY_UA }, signal: localCtrl.signal }
    );
    if (!sRes.ok) return null;
    const sData = await sRes.json();
    const items = Array.isArray(sData?.data) ? sData.data : [];
    const match = items.find((it) =>
      isLrclibCandidateMatch(
        {
          trackName: it?.title || '',
          artistName: it?.artist?.name || '',
          duration: Number(it?.duration || 0),
        },
        title,
        artist,
        durationSec
      )
    );
    if (!match?.id) return null;

    if (!cachedDeezerJwt.token || Date.now() > cachedDeezerJwt.exp) {
      const authRes = await fetch('https://auth.deezer.com/login/anonymous?jo=p&rto=c&i=c', {
        headers: { 'User-Agent': MOCHY_UA },
        signal: localCtrl.signal,
      });
      if (!authRes.ok) return null;
      const authJson = await authRes.json();
      if (!authJson?.jwt) return null;
      cachedDeezerJwt = { token: String(authJson.jwt), exp: Date.now() + 25 * 60 * 1000 };
    }

    const gqlRes = await fetch('https://pipe.deezer.com/api', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cachedDeezerJwt.token}`,
        'User-Agent': MOCHY_UA,
      },
      body: JSON.stringify({
        operationName: 'SynchronizedTrackById',
        variables: { trackId: String(match.id) },
        query:
          'query SynchronizedTrackById($trackId: String!) { track(trackId: $trackId) { lyrics { text synchronizedLines { lrcTimestamp line } } } }',
      }),
      signal: localCtrl.signal,
    });
    if (!gqlRes.ok) return null;
    const gqlJson = await gqlRes.json();
    const lyr = gqlJson?.data?.track?.lyrics;
    const syncLines = Array.isArray(lyr?.synchronizedLines) ? lyr.synchronizedLines : [];
    if (syncLines.length > 0) {
      const lrc = syncLines
        .filter((l) => l?.lrcTimestamp && typeof l?.line === 'string')
        .map((l) => `${l.lrcTimestamp} ${l.line.trim()}`)
        .join('\n');
      if (lrc) return { syncedLyrics: lrc, plainLyrics: null, source: 'deezer' };
    }
    if (typeof lyr?.text === 'string' && lyr.text.trim()) {
      return { syncedLyrics: null, plainLyrics: lyr.text.trim(), source: 'deezer' };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

/**
 * QQMusic Lyrics (`u.y.qq.com/cgi-bin/musicu.fcg`, portado de Mochy-Desktop).
 */
async function fetchQqMusicLyrics(title, artist, durationSec, outerSignal) {
  if (!title) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  if (outerSignal?.aborted) return null;
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 4000);
  try {
    const searchRes = await fetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://y.qq.com/',
        'User-Agent': NETEASE_UA,
      },
      body: JSON.stringify({
        req: {
          module: 'music.search.SearchCgiService',
          method: 'DoSearchForQQMusicDesktop',
          param: {
            query: artist ? `${title} ${artist}` : title,
            search_type: 0,
            num_per_page: 5,
            page_num: 1,
          },
        },
      }),
      signal: localCtrl.signal,
    });
    if (!searchRes.ok) return null;
    const searchJson = await searchRes.json();
    const list = searchJson?.req?.data?.body?.song?.list || [];
    const match = list.find((s) => {
      const singers = Array.isArray(s?.singer) ? s.singer.map((x) => x.name).join(', ') : '';
      return isLrclibCandidateMatch(
        { trackName: s?.name || s?.title || '', artistName: singers, duration: Number(s?.interval || 0) },
        title,
        artist,
        durationSec
      );
    });
    if (!match?.mid) return null;

    const lyrRes = await fetch(
      `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=${encodeURIComponent(match.mid)}&format=json&nobase64=0`,
      {
        headers: { Referer: 'https://y.qq.com/', 'User-Agent': NETEASE_UA },
        signal: localCtrl.signal,
      }
    );
    if (!lyrRes.ok) return null;
    const lyrJson = await lyrRes.json();
    if (!lyrJson?.lyric) return null;
    const decoded = Buffer.from(String(lyrJson.lyric), 'base64').toString('utf8');
    const cleaned = cleanNetEaseLrc(decoded);
    return cleaned ? { syncedLyrics: cleaned, plainLyrics: null, source: 'qqmusic' } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
}

function scoreLyricsPayload(payload) {
  if (!payload) return 0;
  if (typeof payload.syncedLyrics === 'string' && payload.syncedLyrics.trim()) {
    if (/<\d{1,2}:\d{2}/.test(payload.syncedLyrics)) return 3; // Word-synced
    return 2; // Line-synced
  }
  if (typeof payload.plainLyrics === 'string' && payload.plainLyrics.trim()) return 1;
  return 0;
}

const SCAN_PROVIDER_META = {
  amll: 'AMLL TTML',
  betterlyrics: 'BetterLyrics',
  unison: 'Unison',
  lyricsplus: 'YouLyPlus',
  simpmusic: 'SimpMusic',
  lrcred: 'LrcRed',
  lrclib: 'LRCLIB',
  deezer: 'Deezer',
  netease: 'NetEase',
  qqmusic: 'QQMusic',
  kugou: 'KuGou',
  lossless: 'Lossless',
};

router.get(['/api/lyrics/scan', '/lyrics/scan'], async (req, res) => {
  const rawArtist = (req.query.artist || '').toString().trim();
  const rawTitle = (req.query.title || '').toString().trim();
  const rawAlbum = (req.query.album || '').toString().trim();
  const rawSpotifyId = (req.query.spotifyId || '').toString().trim();
  const rawVideoId = (req.query.videoId || '').toString().trim();
  const durationNum = Number(req.query.duration);
  const durationSec = Number.isFinite(durationNum) && durationNum > 10 ? Math.round(durationNum) : 0;

  const { title, artist } = extractCleanTitleAndArtist(rawTitle, rawArtist);
  if (!title && !rawSpotifyId && !rawVideoId) {
    return res.json({ candidates: [] });
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5200);
  try {
    const tasks = [
      rawSpotifyId
        ? fetchAmllTtml(rawSpotifyId, ctrl.signal).then((r) => ({ id: 'amll', r }))
        : Promise.resolve({ id: 'amll', r: null }),
      fetchBetterLyrics(title, artist, rawAlbum, durationSec, ctrl.signal).then((r) => ({ id: 'betterlyrics', r })),
      fetchUnisonLyrics(title, artist, rawAlbum, durationSec, ctrl.signal).then((r) => ({ id: 'unison', r })),
      fetchLyricsPlusLyrics(title, artist, rawAlbum, durationSec, ctrl.signal).then((r) => ({ id: 'lyricsplus', r })),
      fetchSimpMusicLyrics(title, artist, rawVideoId, durationSec, ctrl.signal).then((r) => ({ id: 'simpmusic', r })),
      fetchLrcRedLyrics(title, artist, rawAlbum, durationSec, ctrl.signal).then((r) => ({ id: 'lrcred', r })),
      fetchLrclibBackend(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'lrclib', r })),
      fetchDeezerLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'deezer', r })),
      fetchNetEaseLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'netease', r })),
      fetchQqMusicLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'qqmusic', r })),
      fetchKuGouLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'kugou', r })),
    ];

    const settled = await Promise.all(tasks);
    const candidates = settled
      .map(({ id, r }) => {
        const syncRank = scoreLyricsPayload(r);
        if (!r || syncRank <= 0) return null;
        const textSample = r.syncedLyrics || r.plainLyrics || '';
        const lineCount = textSample.split(/\r?\n/).filter((l) => l.trim()).length;
        return {
          provider: id,
          label: SCAN_PROVIDER_META[id] || id,
          syncRank,
          lineCount,
          syncedLyrics: r.syncedLyrics || null,
          plainLyrics: r.plainLyrics || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.syncRank - a.syncRank || b.lineCount - a.lineCount);

    return res.json({ candidates });
  } catch {
    return res.json({ candidates: [] });
  } finally {
    clearTimeout(timer);
  }
});

router.get(['/api/lyrics/lossless', '/lyrics/lossless'], async (req, res) => {
  const rawArtist = (req.query.artist || '').toString().trim();
  const rawTitle = (req.query.title || '').toString().trim();
  const rawAlbum = (req.query.album || '').toString().trim();
  const rawSpotifyId = (req.query.spotifyId || '').toString().trim();
  const rawVideoId = (req.query.videoId || '').toString().trim();
  const rawProvider = (req.query.provider || 'auto').toString().trim().toLowerCase();
  const durationNum = Number(req.query.duration);
  const durationSec = Number.isFinite(durationNum) && durationNum > 10 ? Math.round(durationNum) : 0;

  const { title, artist } = extractCleanTitleAndArtist(rawTitle, rawArtist);
  if (!title && !rawSpotifyId && !rawVideoId) return res.status(400).json({ error: 'title requerido' });

  const key = `${rawProvider}::${rawSpotifyId || rawVideoId || ''}::${artist.toLowerCase()}::${title.toLowerCase()}::${durationSec || 'any'}`;
  const cached = losslessLyricsCache.get(key);
  const cacheTtlMs = cached?.payload?.source === 'none' ? 2 * 60 * 1000 : 30 * 60 * 1000;
  if (cached && Date.now() - cached.ts < cacheTtlMs) {
    return res.json(cached.payload);
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      let payload = { syncedLyrics: null, plainLyrics: null, source: 'none' };
      const allow = (name) => rawProvider === 'auto' || rawProvider === name;

      // Oleada 1 EN PARALELO: proveedores palabra-por-palabra / TTML de Mochy-Desktop
      const wave1Tasks = [
        allow('amll') && rawSpotifyId
          ? fetchAmllTtml(rawSpotifyId, ctrl.signal)
          : Promise.resolve(null),
        allow('betterlyrics') && title
          ? fetchBetterLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : Promise.resolve(null),
        allow('unison') && title
          ? fetchUnisonLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : Promise.resolve(null),
        allow('lyricsplus') && title
          ? fetchLyricsPlusLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : Promise.resolve(null),
        allow('lyrica') && title
          ? fetchLyricaLyrics(title, artist, durationSec, ctrl.signal)
          : Promise.resolve(null),
      ];

      const wave1Results = await Promise.all(wave1Tasks);
      const wave1Best = wave1Results
        .filter((r) => r && r.syncedLyrics)
        .sort((a, b) => scoreLyricsPayload(b) - scoreLyricsPayload(a))[0];
      if (wave1Best) {
        payload = wave1Best;
      }

      // Oleada 2 EN PARALELO: SimpMusic, LrcRed, LRCLIB, Deezer, KuGou, NetEase, QQMusic, lossless.wtf
      if (!payload.syncedLyrics && (title || rawVideoId)) {
        const wave2Tasks = [
          allow('simpmusic')
            ? fetchSimpMusicLyrics(title, artist, rawVideoId, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('lrcred') && title
            ? fetchLrcRedLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('lrclib') && title
            ? fetchLrclibBackend(title, artist, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('deezer') && title
            ? fetchDeezerLyrics(title, artist, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('kugou') && title
            ? fetchKuGouLyrics(title, artist, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('netease') && title
            ? fetchNetEaseLyrics(title, artist, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('qqmusic') && title
            ? fetchQqMusicLyrics(title, artist, durationSec, ctrl.signal)
            : Promise.resolve(null),
          allow('lossless') && title
            ? fetchLosslessWtf(title, artist, ctrl.signal)
            : Promise.resolve(null),
          rawProvider === 'auto' && title
            ? fetchLyricsOvhBackend(title, artist, ctrl.signal)
            : Promise.resolve(null),
        ];
        const wave2Results = await Promise.all(wave2Tasks);
        const syncedFallback = wave2Results
          .filter((r) => r && r.syncedLyrics)
          .sort((a, b) => scoreLyricsPayload(b) - scoreLyricsPayload(a))[0];
        const plainFallback = wave2Results.find((r) => r && r.plainLyrics);
        if (syncedFallback) {
          payload = syncedFallback;
        } else if (plainFallback) {
          payload = plainFallback;
        }
      }

      if (losslessLyricsCache.size >= MAX_LOSSLESS_CACHE) {
        const oldest = losslessLyricsCache.keys().next().value;
        if (oldest) losslessLyricsCache.delete(oldest);
      }
      losslessLyricsCache.set(key, { ts: Date.now(), payload });
      return res.json(payload);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return res.json({ syncedLyrics: null, plainLyrics: null, source: 'none' });
  }
});

function chunkIndexedLinesByChars(indexedLines, maxChars = 1200) {
  const batches = [];
  let batch = [];
  let length = 0;
  for (const entry of indexedLines) {
    if (batch.length > 0 && length + entry.text.length > maxChars) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(entry);
    length += entry.text.length;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

router.post(['/api/lyrics/translate', '/lyrics/translate'], async (req, res) => {
  try {
    const lines = Array.isArray(req.body?.lines) ? req.body.lines.slice(0, 160) : [];
    const target = ((req.body?.target || 'es').toString().trim().toLowerCase().slice(0, 5)) || 'es';
    if (lines.length === 0) return res.json({ translations: [] });

    const cleanLines = lines.map((l) => (typeof l === 'string' ? l.trim() : ''));
    const cacheKey = `${target}::${cleanLines.join('\n').slice(0, 500)}::${cleanLines.length}`;
    const cached = translateLyricsCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
      return res.json({ translations: cached.translations });
    }

    // Estilo Square Translate.kt: enviar únicamente líneas no vacías con parámetros `q` repetidos
    // (1:1 por línea) para que el traductor jamás fusione ni desplace líneas posteriores.
    const indexedWanted = [];
    for (let idx = 0; idx < cleanLines.length; idx++) {
      if (cleanLines[idx]) indexedWanted.push({ idx, text: cleanLines[idx] });
    }
    if (indexedWanted.length === 0) {
      return res.json({ translations: cleanLines.map(() => '') });
    }

    const translatedAll = new Array(cleanLines.length).fill('');
    const batches = chunkIndexedLinesByChars(indexedWanted, 1200);

    for (const batch of batches) {
      const params = new URLSearchParams({ client: 'dict-chrome-ex', sl: 'auto', tl: target });
      for (const item of batch) params.append('q', item.text);
      const url = `https://clients5.google.com/translate_a/t?${params.toString()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      try {
        const r = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36',
          },
          signal: ctrl.signal,
        });
        if (r.ok) {
          const raw = await r.json();
          if (Array.isArray(raw)) {
            for (let j = 0; j < batch.length; j++) {
              const entry = raw[j];
              const answer = Array.isArray(entry)
                ? String(entry[0] || '').trim()
                : typeof entry === 'string'
                  ? entry.trim()
                  : '';
              // Suprimir traducciones idénticas al original (ya está en el idioma destino)
              if (answer && answer.toLowerCase() !== batch[j].text.toLowerCase()) {
                translatedAll[batch[j].idx] = answer;
              }
            }
            continue;
          }
        }
      } catch {
        /* fallback al endpoint clásico */
      } finally {
        clearTimeout(timer);
      }

      // Fallback seguro si clients5 no respondió
      const joined = batch.map((b) => b.text).join('\n');
      const fallbackUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(joined)}`;
      const fbCtrl = new AbortController();
      const fbTimer = setTimeout(() => fbCtrl.abort(), 5000);
      try {
        const r = await fetch(fallbackUrl, { signal: fbCtrl.signal });
        if (r.ok) {
          const raw = await r.json();
          const combined = Array.isArray(raw?.[0])
            ? raw[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('')
            : '';
          const parts = combined.split('\n');
          for (let j = 0; j < batch.length; j++) {
            const answer = (parts[j] || '').trim();
            if (answer && answer.toLowerCase() !== batch[j].text.toLowerCase()) {
              translatedAll[batch[j].idx] = answer;
            }
          }
        }
      } catch {
        /* ignorar fallo de lote */
      } finally {
        clearTimeout(fbTimer);
      }
    }

    if (translateLyricsCache.size >= 150) {
      const oldest = translateLyricsCache.keys().next().value;
      if (oldest) translateLyricsCache.delete(oldest);
    }
    translateLyricsCache.set(cacheKey, { ts: Date.now(), translations: translatedAll });
    return res.json({ translations: translatedAll });
  } catch {
    return res.status(500).json({ translations: [] });
  }
});

export function pruneLyricsCaches() {
  const now = Date.now();
  for (const [k, v] of losslessLyricsCache.entries()) {
    if (!v || now - (v.ts || 0) > 30 * 60 * 1000) losslessLyricsCache.delete(k);
  }
  for (const [k, v] of translateLyricsCache.entries()) {
    if (!v || now - (v.ts || 0) > 60 * 60 * 1000) translateLyricsCache.delete(k);
  }
}

export default router;
