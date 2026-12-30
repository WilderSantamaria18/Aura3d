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
    const segments = [];
    let lastEnd = 0;
    let sm;
    while ((sm = spanRegex.exec(inner)) !== null) {
      const gap = inner.slice(lastEnd, sm.index);
      const hasGapSpace = /\s/.test(gap.replace(/<[^>]+>/g, ''));
      const wStart = parseTtmlTimestampToSec(sm[1]);
      const rawText = decodeXml(sm[2].replace(/<[^>]+>/g, ''));
      const hasLeadingSpace = /^\s/.test(rawText);
      const hasTrailingSpace = /\s$/.test(rawText);
      const wText = rawText.trim();
      lastEnd = spanRegex.lastIndex;
      if (!wText) continue;
      if (segments.length > 0 && (hasGapSpace || hasLeadingSpace) && !segments[segments.length - 1].endsWith(' ')) {
        segments[segments.length - 1] += ' ';
      }
      segments.push(`<${formatLrcTag(wStart)}>${wText}${hasTrailingSpace ? ' ' : ''}`);
    }
    if (segments.length > 0) {
      lines.push(`[${formatLrcTag(lineStart)}] ${segments.join('').trim()}`);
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

const FORBIDDEN_LYRICS_KEYWORDS_BACKEND = [
  'commentary',
  'track by track',
  'behind the',
  'interview',
  'entrevista',
  'voice note',
  'story',
  'explanation',
  'karaoke version',
  'tribute',
  'cover',
];
const MAX_LYRICS_DURATION_DIFF_SEC_BACKEND = 7;

function containsForbiddenKwBackend(haystack, kw) {
  if (!haystack || !kw) return false;
  if (kw.includes(' ')) return haystack.includes(kw);
  return new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(haystack);
}

function computeBackendTextSim(wantRaw, candRaw) {
  const want = normalizeLyricsTokens(cleanTrackTitleForLyrics(wantRaw || ''));
  const cand = normalizeLyricsTokens(cleanTrackTitleForLyrics(candRaw || ''));
  if (!want || !cand) return 0;
  if (want === cand) return 1;
  const wantSet = new Set(want.split(' ').filter(Boolean));
  const candSet = new Set(cand.split(' ').filter(Boolean));
  if (wantSet.size === 0 || candSet.size === 0) return 0;
  let matched = 0;
  for (const t of wantSet) if (candSet.has(t)) matched += 1;
  const recall = matched / wantSet.size;
  const precision = matched / candSet.size;
  if (cand.includes(want) || want.includes(cand)) {
    const ratio = Math.min(want.length, cand.length) / Math.max(want.length, cand.length);
    return Math.max(0.75 * ratio + 0.25 * recall, (2 * recall * precision) / Math.max(0.0001, recall + precision));
  }
  if (matched === 0) return 0;
  return (2 * recall * precision) / (recall + precision);
}

export function scoreLyricsCandidateBackend(candidate, target) {
  const syncTier = candidate?.syncTier === 3 || candidate?.syncTier === 2 ? candidate.syncTier : 1;
  const targetCombined = `${normalizeLyricsTokens(target?.title)} ${normalizeLyricsTokens(target?.album)}`.trim();
  const candCombined = `${normalizeLyricsTokens(candidate?.title)} ${normalizeLyricsTokens(candidate?.album)}`.trim();

  if (candCombined) {
    for (const kw of FORBIDDEN_LYRICS_KEYWORDS_BACKEND) {
      if (containsForbiddenKwBackend(candCombined, kw) && !containsForbiddenKwBackend(targetCombined, kw)) {
        return { valid: false, rejectReason: `forbidden_keyword:${kw}`, matchScore: 0, syncTier, durationDiffSec: null };
      }
    }
  }

  const targetDur = Number(target?.duration);
  const candDur = Number(candidate?.duration);
  const hasTargetDur = Number.isFinite(targetDur) && targetDur > 10;
  const hasCandDur = Number.isFinite(candDur) && candDur > 10;
  const durationDiffSec = hasTargetDur && hasCandDur ? Math.abs(candDur - targetDur) : null;
  if (durationDiffSec !== null && durationDiffSec > MAX_LYRICS_DURATION_DIFF_SEC_BACKEND) {
    return { valid: false, rejectReason: 'duration_mismatch', matchScore: 0, syncTier, durationDiffSec };
  }

  const hasTargetTitle = Boolean(normalizeLyricsTokens(target?.title));
  const hasCandTitle = Boolean(normalizeLyricsTokens(candidate?.title));
  const titleSim = hasTargetTitle && hasCandTitle ? computeBackendTextSim(target.title, candidate.title) : 1;
  if (hasTargetTitle && hasCandTitle && titleSim < 0.55) {
    return { valid: false, rejectReason: 'title_mismatch', matchScore: Math.round(titleSim * 40), syncTier, durationDiffSec };
  }

  const hasTargetArtist = Boolean(normalizeLyricsTokens(target?.artist));
  const hasCandArtist = Boolean(normalizeLyricsTokens(candidate?.artist));
  const artistSim = hasTargetArtist && hasCandArtist ? computeBackendTextSim(target.artist, candidate.artist) : 1;
  if (hasTargetArtist && hasCandArtist && artistSim < 0.45) {
    return { valid: false, rejectReason: 'artist_mismatch', matchScore: Math.round(titleSim * 40 + artistSim * 20), syncTier, durationDiffSec };
  }

  const titlePoints = hasTargetTitle && hasCandTitle ? titleSim * 50 : 40;
  const artistPoints = hasTargetArtist && hasCandArtist ? artistSim * 35 : 24;
  const durationPoints =
    durationDiffSec !== null ? Math.max(0, 1 - durationDiffSec / MAX_LYRICS_DURATION_DIFF_SEC_BACKEND) * 15 : 8;
  return {
    valid: true,
    matchScore: Math.min(100, Math.round(titlePoints + artistPoints + durationPoints)),
    syncTier,
    durationDiffSec,
  };
}

function scoreLyricsCandidateRelaxedDuration(candidate, target) {
  const syncTier = candidate?.syncTier === 3 || candidate?.syncTier === 2 ? candidate.syncTier : 1;
  const targetCombined = `${normalizeLyricsTokens(target?.title)} ${normalizeLyricsTokens(target?.album)}`.trim();
  const candCombined = `${normalizeLyricsTokens(candidate?.title)} ${normalizeLyricsTokens(candidate?.album)}`.trim();
  if (candCombined) {
    for (const kw of FORBIDDEN_LYRICS_KEYWORDS_BACKEND) {
      if (containsForbiddenKwBackend(candCombined, kw) && !containsForbiddenKwBackend(targetCombined, kw)) {
        return { valid: false, rejectReason: `forbidden_keyword:${kw}`, matchScore: 0, syncTier, durationDiffSec: null };
      }
    }
  }
  const hasTargetTitle = Boolean(normalizeLyricsTokens(target?.title));
  const hasCandTitle = Boolean(normalizeLyricsTokens(candidate?.title));
  const titleSim = hasTargetTitle && hasCandTitle ? computeBackendTextSim(target.title, candidate.title) : 1;
  const hasTargetArtist = Boolean(normalizeLyricsTokens(target?.artist));
  const hasCandArtist = Boolean(normalizeLyricsTokens(candidate?.artist));
  const artistSim = hasTargetArtist && hasCandArtist ? computeBackendTextSim(target.artist, candidate.artist) : 1;
  if (hasTargetTitle && hasCandTitle && titleSim < 0.72) {
    return { valid: false, rejectReason: 'title_mismatch', matchScore: Math.round(titleSim * 40), syncTier, durationDiffSec: null };
  }
  if (hasTargetArtist && hasCandArtist && artistSim < 0.65) {
    return { valid: false, rejectReason: 'artist_mismatch', matchScore: Math.round(titleSim * 40 + artistSim * 20), syncTier, durationDiffSec: null };
  }
  const matchScore = Math.min(92, Math.round(titleSim * 52 + artistSim * 38));
  return { valid: true, matchScore, syncTier, durationDiffSec: null };
}

function compareLyricsCandidatesBackend(a, b) {
  if (a.valid !== b.valid) return a.valid ? 1 : -1;
  if (!a.valid && !b.valid) return a.matchScore - b.matchScore;
  const scoreDiff = a.matchScore - b.matchScore;
  if (Math.abs(scoreDiff) > 8) return scoreDiff;
  if (a.syncTier !== b.syncTier) return a.syncTier - b.syncTier;
  if (a.durationDiffSec !== null && b.durationDiffSec !== null && a.durationDiffSec !== b.durationDiffSec) {
    return b.durationDiffSec - a.durationDiffSec;
  }
  return scoreDiff;
}

function isLrclibCandidateMatch(row, targetTitle, targetArtist, targetDurationSec) {
  return scoreLyricsCandidateBackend(
    {
      title: row?.trackName || row?.name || '',
      artist: row?.artistName || '',
      album: row?.albumName || '',
      duration: Number(row?.duration || 0),
      syncTier: row?.syncedLyrics ? 2 : 1,
    },
    {
      title: targetTitle,
      artist: targetArtist,
      duration: targetDurationSec,
    }
  ).valid;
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
 * Reconstruye Enhanced LRC respetando espacios reales entre sílabas/palabras.
 * Cuando los tokens no traen espacio explícito ni bandera `part`, se alinean contra `rowText`
 * para mantener `Hello world` separado y `experiencia` unido (`ex`+`pe`+`ri`+`en`+`cia`).
 */
function buildJoinedSyllableTags(items, rowText = '') {
  const hasExplicitSpaces = items.some((it) => /^\s|\s$/.test(it.raw));
  const hasExplicitPart = items.some((it) => typeof it.isPart === 'boolean');
  const fullRef = typeof rowText === 'string' ? rowText : '';
  let refCursor = 0;

  const out = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const clean = it.raw.trim();
    if (!clean) continue;
    const tag = `<${formatLrcTag(it.sec)}>${clean}`;
    const next = items[i + 1];

    let appendSpace = false;
    if (next) {
      if (hasExplicitSpaces) {
        appendSpace = /\s$/.test(it.raw) || /^\s/.test(next.raw);
      } else if (hasExplicitPart) {
        appendSpace = !it.isPart;
      } else if (fullRef) {
        const pos = fullRef.indexOf(clean, refCursor);
        if (pos !== -1) {
          refCursor = pos + clean.length;
          const nextClean = next.raw.trim();
          const nextPos = nextClean ? fullRef.indexOf(nextClean, refCursor) : -1;
          if (nextPos !== -1) {
            appendSpace = /\s/.test(fullRef.slice(refCursor, nextPos));
          }
        }
      } else {
        appendSpace = true;
      }
    }

    out.push(appendSpace ? `${tag} ` : tag);
  }
  return out.join('');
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
      const items = [];
      for (const syl of syllabus) {
        const wMs = Number(syl?.time);
        const raw = typeof syl?.text === 'string' ? syl.text : '';
        if (!raw.trim()) continue;
        const t = Number.isFinite(wMs) && wMs >= 0 ? wMs / 1000 : startMs / 1000;
        const isPart =
          typeof syl?.isPart === 'boolean'
            ? syl.isPart
            : typeof syl?.part === 'boolean'
              ? syl.part
              : undefined;
        items.push({ sec: t, raw, isPart });
      }
      if (items.length > 0) {
        const joined = buildJoinedSyllableTags(items, row?.text || '');
        if (joined) {
          out.push(`${lineTag} ${joined}`);
          continue;
        }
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

  if (outerSignal?.aborted) return null;
  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 4200);
  try {
    const tasks = LYRICSPLUS_URLS.map(async (baseUrl) => {
      const res = await fetch(`${baseUrl}?${qs}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Lyricify-Android/2.0 (Android; Cloud-Music-Sync)',
          'X-Client-Package': 'Lyricify-Android',
        },
        signal: localCtrl.signal,
      });
      if (!res.ok) throw new Error('not_ok');
      const data = await res.json();
      const lrc = convertLyricsPlusToLrc(data);
      if (!lrc) throw new Error('empty');
      return { syncedLyrics: lrc, plainLyrics: null, source: 'lyricsplus' };
    });
    const winner = await Promise.any(tasks);
    localCtrl.abort();
    return winner;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onOuterAbort);
  }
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
      const items = [];
      for (const w of rawWords) {
        const raw = typeof (w?.text ?? w?.word) === 'string' ? String(w.text ?? w.word) : '';
        if (!raw.trim()) continue;
        const wMs = Number(w?.startMs ?? w?.startTimeMs ?? startMs);
        const t = Number.isFinite(wMs) && wMs >= 0 ? wMs / 1000 : startMs / 1000;
        const isPart =
          typeof w?.isPart === 'boolean'
            ? w.isPart
            : typeof w?.part === 'boolean'
              ? w.part
              : undefined;
        items.push({ sec: t, raw, isPart });
      }
      if (items.length > 0) {
        const joined = buildJoinedSyllableTags(items, lineObj?.text || '');
        if (joined) {
          out.push(`${lineTag} ${joined}`);
          continue;
        }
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

function cleanLrclibBackendText(raw) {
  return String(raw || '')
    .replace(/\s*[\[(][^)\]]*\b(?:official|oficial|video|audio|lyric|lyrics|letra|visualizer|mv|hd|4k|remaster(?:ed)?|version|live|en vivo)\b[^)\]]*[\])]/gi, ' ')
    .replace(/\s*(?:\bfeat\.?|\bft\.?|\bfeaturing)\s+[^|()[\]]+$/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestLrclibRowBackend(rows, title, artist, durationSec) {
  const usable = (Array.isArray(rows) ? rows : []).filter(
    (r) => r && (r.syncedLyrics || r.plainLyrics) && isLrclibCandidateMatch(r, title, artist, durationSec)
  );
  if (usable.length === 0) return null;
  const syncedClose =
    durationSec > 0
      ? usable.filter((r) => r.syncedLyrics && r.duration && Math.abs(r.duration - durationSec) <= 6)
      : usable.filter((r) => r.syncedLyrics);
  const pool = syncedClose.length > 0 ? syncedClose : usable;
  pool.sort((a, b) => {
    const aScore = (a.syncedLyrics ? 60 : 0) - (durationSec > 0 && a.duration ? Math.abs(a.duration - durationSec) : 0);
    const bScore = (b.syncedLyrics ? 60 : 0) - (durationSec > 0 && b.duration ? Math.abs(b.duration - durationSec) : 0);
    return bScore - aScore;
  });
  return pool[0] || null;
}

const GENERIC_LRCLIB_ALBUMS_BACKEND = new Set([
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

const inFlightLrclibBackend = new Map();

function isValidRealAlbumForLrclibBackend(album) {
  if (!album || typeof album !== 'string') return false;
  const normalized = album
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  return !GENERIC_LRCLIB_ALBUMS_BACKEND.has(normalized);
}

async function fetchLrclibBackend(title, artist, durationSec, outerSignal, album = '') {
  if (outerSignal?.aborted) return null;
  const cleanTitle = cleanLrclibBackendText(title) || String(title || '').trim();
  const cleanArtist = cleanLrclibBackendText(artist) || String(artist || '').trim();
  if (!cleanTitle) return null;

  const dedupeKey = `${normalizeLyricsTokens(cleanArtist)}::${normalizeLyricsTokens(cleanTitle)}::${
    durationSec > 0 ? Math.round(durationSec) : 0
  }`;
  if (inFlightLrclibBackend.has(dedupeKey)) {
    return inFlightLrclibBackend.get(dedupeKey);
  }

  const localCtrl = new AbortController();
  const onOuterAbort = () => localCtrl.abort();
  outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), 5000);
  const headers = { Accept: 'application/json', 'User-Agent': 'Aura3D/2.0' };

  const requestPromise = (async () => {
    try {
      // Regla 2: Sin artist_name -> saltar directo a /api/search?q=cleanTitle (evita 400)
      if (!cleanArtist) {
        const res = await fetch(`${LRCLIB_SEARCH_URL}?q=${encodeURIComponent(cleanTitle)}`, {
          headers,
          signal: localCtrl.signal,
        });
        if (!res.ok) return null;
        const rows = await res.json();
        const best = pickBestLrclibRowBackend(rows, cleanTitle, '', durationSec);
        if (!best) return null;
        return {
          syncedLyrics: typeof best.syncedLyrics === 'string' ? best.syncedLyrics : null,
          plainLyrics: typeof best.plainLyrics === 'string' ? best.plainLyrics : null,
          source: 'lrclib',
          matchedTitle: best.trackName || best.name || undefined,
          matchedArtist: best.artistName || undefined,
          matchedAlbum: best.albumName || undefined,
          matchedDuration: typeof best.duration === 'number' ? best.duration : undefined,
        };
      }

      // Regla 1: Solo usar /api/get cuando hay un álbum real verificado (ni vacío ni genérico)
      if (isValidRealAlbumForLrclibBackend(album)) {
        const getParams = new URLSearchParams({
          track_name: cleanTitle,
          artist_name: cleanArtist,
          album_name: String(album).trim(),
        });
        if (durationSec > 0) getParams.set('duration', String(Math.round(durationSec)));
        const getRes = await fetch(`https://lrclib.net/api/get?${getParams.toString()}`, {
          headers,
          signal: localCtrl.signal,
        }).catch(() => null);
        if (getRes && getRes.ok) {
          const exact = await getRes.json().catch(() => null);
          if (exact && (exact.syncedLyrics || exact.plainLyrics)) {
            const exactValid = scoreLyricsCandidateBackend(
              {
                title: exact.trackName || exact.name || cleanTitle,
                artist: exact.artistName || cleanArtist,
                album: exact.albumName || '',
                duration: Number(exact.duration || 0),
                syncTier: exact.syncedLyrics ? 2 : 1,
              },
              { title: cleanTitle, artist: cleanArtist, duration: durationSec }
            );
            if (exactValid.valid) {
              return {
                syncedLyrics: typeof exact.syncedLyrics === 'string' ? exact.syncedLyrics : null,
                plainLyrics: typeof exact.plainLyrics === 'string' ? exact.plainLyrics : null,
                source: 'lrclib',
                matchedTitle: exact.trackName || exact.name || undefined,
                matchedArtist: exact.artistName || undefined,
                matchedAlbum: exact.albumName || undefined,
                matchedDuration: typeof exact.duration === 'number' ? exact.duration : undefined,
              };
            }
          }
        }
      }

      // Fallback 1 (o entrada directa si no hay álbum real): GET /api/search?track_name=...&artist_name=...
      const fieldParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: cleanArtist,
      });
      const fieldRes = await fetch(`${LRCLIB_SEARCH_URL}?${fieldParams.toString()}`, {
        headers,
        signal: localCtrl.signal,
      }).catch(() => null);
      if (fieldRes && fieldRes.ok) {
        const rows = await fieldRes.json().catch(() => []);
        const best = pickBestLrclibRowBackend(rows, cleanTitle, cleanArtist, durationSec);
        if (best) {
          return {
            syncedLyrics: typeof best.syncedLyrics === 'string' ? best.syncedLyrics : null,
            plainLyrics: typeof best.plainLyrics === 'string' ? best.plainLyrics : null,
            source: 'lrclib',
            matchedTitle: best.trackName || best.name || undefined,
            matchedArtist: best.artistName || undefined,
            matchedAlbum: best.albumName || undefined,
            matchedDuration: typeof best.duration === 'number' ? best.duration : undefined,
          };
        }
      }

      // Fallback 2: GET /api/search?q=cleanTitle cleanArtist
      const q = `${cleanTitle} ${cleanArtist}`.trim();
      const res = await fetch(`${LRCLIB_SEARCH_URL}?q=${encodeURIComponent(q)}`, {
        headers,
        signal: localCtrl.signal,
      }).catch(() => null);
      if (res && res.ok) {
        const rows = await res.json().catch(() => []);
        const best = pickBestLrclibRowBackend(rows, cleanTitle, cleanArtist, durationSec);
        if (best) {
          return {
            syncedLyrics: typeof best.syncedLyrics === 'string' ? best.syncedLyrics : null,
            plainLyrics: typeof best.plainLyrics === 'string' ? best.plainLyrics : null,
            source: 'lrclib',
            matchedTitle: best.trackName || best.name || undefined,
            matchedArtist: best.artistName || undefined,
            matchedAlbum: best.albumName || undefined,
            matchedDuration: typeof best.duration === 'number' ? best.duration : undefined,
          };
        }
      }

      // Fallback 3: GET /api/search?q=cleanTitle (resuelve colaboraciones múltiples o acentos)
      const qTitleRes = await fetch(`${LRCLIB_SEARCH_URL}?q=${encodeURIComponent(cleanTitle)}`, {
        headers,
        signal: localCtrl.signal,
      }).catch(() => null);
      if (!qTitleRes || !qTitleRes.ok) return null;
      const qTitleRows = await qTitleRes.json().catch(() => []);
      const bestByTitle = pickBestLrclibRowBackend(qTitleRows, cleanTitle, cleanArtist, durationSec);
      if (!bestByTitle) return null;
      return {
        syncedLyrics: typeof bestByTitle.syncedLyrics === 'string' ? bestByTitle.syncedLyrics : null,
        plainLyrics: typeof bestByTitle.plainLyrics === 'string' ? bestByTitle.plainLyrics : null,
        source: 'lrclib',
        matchedTitle: bestByTitle.trackName || bestByTitle.name || undefined,
        matchedArtist: bestByTitle.artistName || undefined,
        matchedAlbum: bestByTitle.albumName || undefined,
        matchedDuration: typeof bestByTitle.duration === 'number' ? bestByTitle.duration : undefined,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onOuterAbort);
      if (inFlightLrclibBackend.get(dedupeKey) === requestPromise) {
        inFlightLrclibBackend.delete(dedupeKey);
      }
    }
  })();

  inFlightLrclibBackend.set(dedupeKey, requestPromise);
  return requestPromise;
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
  const timer = setTimeout(() => localCtrl.abort(), 4200);
  try {
    const tasks = SIMPMUSIC_URLS.map(async (base) => {
      const url = cleanVid
        ? `${base}/${encodeURIComponent(cleanVid)}`
        : `${base}/search?q=${encodeURIComponent(`${artist} ${title}`.trim())}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': MOCHY_UA },
        signal: localCtrl.signal,
      });
      if (!res.ok) throw new Error('not_ok');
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
      throw new Error('empty');
    });
    const winner = await Promise.any(tasks);
    localCtrl.abort();
    return winner;
  } catch {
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
  'lyrics-ovh': 'Lyrics.ovh',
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
  const timer = setTimeout(() => ctrl.abort(), 7000);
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
      fetchLrclibBackend(title, artist, durationSec, ctrl.signal, rawAlbum).then((r) => ({ id: 'lrclib', r })),
      fetchDeezerLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'deezer', r })),
      fetchNetEaseLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'netease', r })),
      fetchQqMusicLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'qqmusic', r })),
      fetchKuGouLyrics(title, artist, durationSec, ctrl.signal).then((r) => ({ id: 'kugou', r })),
      fetchLosslessWtf(title, artist, ctrl.signal).then((r) => ({ id: 'lossless', r })),
      fetchLyricsOvhBackend(title, artist, ctrl.signal).then((r) => ({ id: 'lyrics-ovh', r })),
    ];

    const settled = await Promise.all(tasks);
    const buildList = (useRelaxedDuration) =>
      settled
        .map(({ id, r }) => {
          const syncRank = scoreLyricsPayload(r);
          if (!r || syncRank <= 0) return null;
          const meta = {
            title: r.matchedTitle,
            artist: r.matchedArtist,
            album: r.matchedAlbum,
            duration: r.matchedDuration,
            syncTier: syncRank,
          };
          const target = { title, artist, album: rawAlbum, duration: durationSec };
          const candScore = useRelaxedDuration
            ? scoreLyricsCandidateRelaxedDuration(meta, target)
            : scoreLyricsCandidateBackend(meta, target);
          if (!candScore.valid) return null;
          const textSample = r.syncedLyrics || r.plainLyrics || '';
          const lineCount = textSample.split(/\r?\n/).filter((l) => l.trim()).length;
          return {
            provider: id,
            label: SCAN_PROVIDER_META[id] || id,
            syncRank,
            matchScore: candScore.matchScore,
            _score: candScore,
            lineCount,
            syncedLyrics: r.syncedLyrics || null,
            plainLyrics: r.plainLyrics || null,
            matchedTitle: r.matchedTitle,
            matchedArtist: r.matchedArtist,
            matchedAlbum: r.matchedAlbum,
            matchedDuration: r.matchedDuration,
          };
        })
        .filter(Boolean)
        .sort((a, b) => compareLyricsCandidatesBackend(b._score, a._score) || b.lineCount - a.lineCount)
        .map(({ _score, ...rest }) => rest);

    let candidates = buildList(false);
    if (candidates.length === 0 && rawVideoId && durationSec > 0) {
      candidates = buildList(true);
    }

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
  const forceRefresh = req.query.refresh === '1';
  const durationNum = Number(req.query.duration);
  const durationSec = Number.isFinite(durationNum) && durationNum > 10 ? Math.round(durationNum) : 0;

  const { title, artist } = extractCleanTitleAndArtist(rawTitle, rawArtist);
  if (!title && !rawSpotifyId && !rawVideoId) return res.status(400).json({ error: 'title requerido' });

  const key = `${rawProvider}::${rawSpotifyId || rawVideoId || ''}::${artist.toLowerCase()}::${title.toLowerCase()}::${durationSec || 'any'}`;
  const cached = forceRefresh ? null : losslessLyricsCache.get(key);
  const cacheTtlMs = cached?.payload?.source === 'none' ? 2 * 60 * 1000 : 30 * 60 * 1000;
  if (cached && Date.now() - cached.ts < cacheTtlMs) {
    return res.json(cached.payload);
  }

  try {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, 6500);
    try {
      const allow = (name) => rawProvider === 'auto' || rawProvider === name;

      const raceTasks = [
        allow('amll') && rawSpotifyId ? fetchAmllTtml(rawSpotifyId, ctrl.signal) : null,
        allow('betterlyrics') && title
          ? fetchBetterLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : null,
        allow('unison') && title
          ? fetchUnisonLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : null,
        allow('lyricsplus') && title
          ? fetchLyricsPlusLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : null,
        allow('lyrica') && title
          ? fetchLyricaLyrics(title, artist, durationSec, ctrl.signal)
          : null,
        allow('simpmusic')
          ? fetchSimpMusicLyrics(title, artist, rawVideoId, durationSec, ctrl.signal)
          : null,
        allow('lrcred') && title
          ? fetchLrcRedLyrics(title, artist, rawAlbum, durationSec, ctrl.signal)
          : null,
        allow('lrclib') && title
          ? fetchLrclibBackend(title, artist, durationSec, ctrl.signal, rawAlbum)
          : null,
        allow('deezer') && title
          ? fetchDeezerLyrics(title, artist, durationSec, ctrl.signal)
          : null,
        allow('kugou') && title
          ? fetchKuGouLyrics(title, artist, durationSec, ctrl.signal)
          : null,
        allow('netease') && title
          ? fetchNetEaseLyrics(title, artist, durationSec, ctrl.signal)
          : null,
        allow('qqmusic') && title
          ? fetchQqMusicLyrics(title, artist, durationSec, ctrl.signal)
          : null,
        allow('lossless') && title ? fetchLosslessWtf(title, artist, ctrl.signal) : null,
        (rawProvider === 'auto' || rawProvider === 'lyrics-ovh') && title
          ? fetchLyricsOvhBackend(title, artist, ctrl.signal)
          : null,
      ].filter(Boolean);

      const payload = await new Promise((resolve) => {
        let best = { syncedLyrics: null, plainLyrics: null, source: 'none' };
        let bestScore = null;
        const collectedRaw = [];
        let settled = 0;
        let done = false;
        let settleTimer = null;

        const finish = () => {
          if (done) return;
          done = true;
          if (settleTimer) clearTimeout(settleTimer);
          // Fallback relajado de duración únicamente para videoclips de YouTube con intro/outro largo
          if (best.source === 'none' && rawVideoId && durationSec > 0 && collectedRaw.length > 0) {
            let relaxedBest = null;
            let relaxedBestScore = null;
            for (const { cand, rank } of collectedRaw) {
              const rs = scoreLyricsCandidateRelaxedDuration(
                {
                  title: cand.matchedTitle,
                  artist: cand.matchedArtist,
                  album: cand.matchedAlbum,
                  duration: cand.matchedDuration,
                  syncTier: rank,
                },
                { title, artist, album: rawAlbum, duration: durationSec }
              );
              if (!rs.valid) continue;
              if (!relaxedBestScore || compareLyricsCandidatesBackend(rs, relaxedBestScore) > 0) {
                relaxedBest = cand;
                relaxedBestScore = rs;
              }
            }
            if (relaxedBest) best = relaxedBest;
          }
          ctrl.abort();
          if (timedOut && best.source === 'none') {
            resolve({ ...best, timedOut: true });
          } else {
            resolve(best);
          }
        };

        if (raceTasks.length === 0) {
          finish();
          return;
        }

        ctrl.signal.addEventListener('abort', finish, { once: true });

        for (const p of raceTasks) {
          Promise.resolve(p)
            .then((cand) => {
              if (done || !cand) return;
              const rank = scoreLyricsPayload(cand);
              if (rank <= 0) return;
              collectedRaw.push({ cand, rank });
              const candScore = scoreLyricsCandidateBackend(
                {
                  title: cand.matchedTitle,
                  artist: cand.matchedArtist,
                  album: cand.matchedAlbum,
                  duration: cand.matchedDuration,
                  syncTier: rank,
                },
                { title, artist, album: rawAlbum, duration: durationSec }
              );
              if (!candScore.valid) return;
              if (!bestScore || compareLyricsCandidatesBackend(candScore, bestScore) > 0) {
                best = cand;
                bestScore = candScore;
                if (rank >= 3 && candScore.matchScore >= 95) {
                  finish();
                } else if (rank === 2 && !settleTimer) {
                  settleTimer = setTimeout(finish, 900);
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              settled += 1;
              if (settled >= raceTasks.length) finish();
            });
        }
      });

      if (!(payload.timedOut && payload.source === 'none')) {
        if (losslessLyricsCache.size >= MAX_LOSSLESS_CACHE) {
          const oldest = losslessLyricsCache.keys().next().value;
          if (oldest) losslessLyricsCache.delete(oldest);
        }
        losslessLyricsCache.set(key, { ts: Date.now(), payload });
      }
      return res.json(payload);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return res.json({ syncedLyrics: null, plainLyrics: null, source: 'none', timedOut: true });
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
