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
const LYRICSPLUS_URLS = [
  'https://lyricsplus.prjktla.my.id/v2/lyrics/get',
  'https://lyricsplus.prjktla.workers.dev/v2/lyrics/get',
];
const LYRICA_URL = 'https://lyrica.vercel.app/api/lyrics';
const LRCLIB_SEARCH_URL = 'https://lrclib.net/api/search';
const LYRICS_OVH_URL = 'https://api.lyrics.ovh/v1';
const NETEASE_SEARCH_URL = 'https://music.163.com/api/search/pc';
const NETEASE_LYRIC_URL = 'https://music.163.com/api/song/lyric';
const NETEASE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const NETEASE_COOKIE = 'os=pc; NMTID=00OAVK3xqDG726ITU6jopU6jF2yMk0AAAGCO8l1BA;';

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

router.get(['/api/lyrics/lossless', '/lyrics/lossless'], async (req, res) => {
  const rawArtist = (req.query.artist || '').toString().trim();
  const rawTitle = (req.query.title || '').toString().trim();
  const rawAlbum = (req.query.album || '').toString().trim();
  const rawSpotifyId = (req.query.spotifyId || '').toString().trim();
  const rawProvider = (req.query.provider || 'auto').toString().trim().toLowerCase();
  const durationNum = Number(req.query.duration);
  const durationSec = Number.isFinite(durationNum) && durationNum > 10 ? Math.round(durationNum) : 0;

  const { title, artist } = extractCleanTitleAndArtist(rawTitle, rawArtist);
  if (!title && !rawSpotifyId) return res.status(400).json({ error: 'title requerido' });

  const key = `${rawProvider}::${rawSpotifyId || ''}::${artist.toLowerCase()}::${title.toLowerCase()}::${durationSec || 'any'}`;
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

      // Oleada 1 EN PARALELO (proveedores palabra-por-palabra / sílaba estilo Square + Liner)
      const wave1Tasks = [
        allow('amll') && rawSpotifyId
          ? fetchAmllTtml(rawSpotifyId, ctrl.signal)
          : Promise.resolve(null),
        allow('betterlyrics') && title
          ? fetchBetterLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : Promise.resolve(null),
        allow('lyricsplus') && title
          ? fetchLyricsPlusLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : Promise.resolve(null),
        allow('lyrica') && title
          ? fetchLyricaLyrics(title, artist, durationSec, ctrl.signal)
          : Promise.resolve(null),
      ];

      const wave1Results = await Promise.all(wave1Tasks);
      const wave1Best = wave1Results.find((r) => r && r.syncedLyrics);
      if (wave1Best) {
        payload = wave1Best;
      }

      // Oleada 2 EN PARALELO (respaldo masivo: lossless.wtf, NetEase, KuGou, LRCLIB y Lyrics.ovh)
      if (!payload.syncedLyrics && title) {
        const wave2Tasks = [
          allow('lossless') ? fetchLosslessWtf(title, artist, ctrl.signal) : Promise.resolve(null),
          allow('netease') ? fetchNetEaseLyrics(title, artist, durationSec, ctrl.signal) : Promise.resolve(null),
          allow('kugou') ? fetchKuGouLyrics(title, artist, durationSec, ctrl.signal) : Promise.resolve(null),
          allow('lrclib') ? fetchLrclibBackend(title, artist, durationSec, ctrl.signal) : Promise.resolve(null),
          rawProvider === 'auto' ? fetchLyricsOvhBackend(title, artist, ctrl.signal) : Promise.resolve(null),
        ];
        const wave2Results = await Promise.all(wave2Tasks);
        const syncedFallback = wave2Results.find((r) => r && r.syncedLyrics);
        const plainFallback = wave2Results.find((r) => r && r.plainLyrics);
        if (syncedFallback) {
          payload = syncedFallback;
        } else if (plainFallback) {
          payload = plainFallback;
        }
      }

      if (losslessLyricsCache.size >= 250) {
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
