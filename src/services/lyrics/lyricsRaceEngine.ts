import type { EnhancedLyricsData } from '../../types/lyrics';
import { cleanLrclibQueryText, isValidRealAlbumForLrclib } from '../../utils/musicMetadata';
import { parseEnhancedLRC, plainTextToLines } from './lyricsParsing';
import { pickBestLrclibRecord } from './lyricsProviders';
import {
  compareLyricsCandidates,
  extractMaxLrcTimestampSec,
  scoreLyricsCandidate,
  type LyricsCandidateMeta,
  type LyricsCandidateScore,
  type LyricsTargetMeta,
} from './lyricsCandidateScoring';
import { resolveBackendBaseUrl } from '../desktopBridge';

export const RACE_REQUEST_TIMEOUT_MS = 3800;
export const BACKEND_RACE_TIMEOUT_MS = 7000;
const STRICT_MODE_ABORT_GRACE_MS = 15;

/** Deduplicación de peticiones en vuelo indexada por `cleanArtist::cleanTitle::duration`. */
export const inFlightLyrics = new Map<string, Promise<LyricsRaceResult>>();

interface InFlightRaceMeta {
  controller: AbortController;
  waiters: number;
  abortTimer: ReturnType<typeof setTimeout> | null;
  subscribers: Set<(candidate: LyricsRaceCandidate) => void>;
  latestCandidate: LyricsRaceCandidate | null;
}

const inFlightMeta = new Map<string, InFlightRaceMeta>();

function normalizeKeyPart(raw: string): string {
  return (cleanLrclibQueryText(raw || '') || raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildInFlightLyricsKey(
  artist: string,
  title: string,
  duration?: number,
  preferredProvider?: string
): string {
  const normArtist = normalizeKeyPart(artist);
  const normTitle = normalizeKeyPart(title);
  const roundedDuration = duration && duration > 0 ? Math.round(duration) : 0;
  const base = `${normArtist}::${normTitle}::${roundedDuration}`;
  return preferredProvider && preferredProvider !== 'auto'
    ? `${base}::${preferredProvider}`
    : base;
}

export interface LyricsRaceParams {
  title: string;
  artist?: string;
  album?: string;
  duration?: number;
  durationTrusted?: boolean;
  spotifyId?: string;
  videoId?: string;
  preferredProvider?: string;
  includeBackend?: boolean;
  forceRefresh?: boolean;
}

export interface LyricsRaceCandidate {
  data: EnhancedLyricsData;
  source: string;
  rank: 1 | 2 | 3; // 1 = plain, 2 = line-synced, 3 = word-synced
  score?: LyricsCandidateScore;
  meta?: LyricsCandidateMeta;
}

export interface LyricsRaceResult {
  found: boolean;
  winner: LyricsRaceCandidate | null;
  allNotFound: boolean;
}

export interface LyricsRaceDeps {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
  onResult?: (candidate: LyricsRaceCandidate) => void;
  backendUrl?: string;
}

function getRank(data: EnhancedLyricsData): 1 | 2 | 3 {
  if (data.synced && data.isWordSynced) return 3;
  if (data.synced) return 2;
  return 1;
}

function isBetterCandidate(a: LyricsRaceCandidate, b: LyricsRaceCandidate): boolean {
  if (a.score && b.score) {
    return compareLyricsCandidates(a.score, b.score) > 0;
  }
  if (a.score && !b.score) return a.score.valid;
  if (!a.score && b.score) return !b.score.valid;
  return a.rank > b.rank;
}

function mapBackendSourceLabel(source?: string): string {
  switch (source) {
    case 'amll-ttml':
      return 'AMLL';
    case 'betterlyrics-ttml':
      return 'BetterLyrics';
    case 'unison':
      return 'Unison';
    case 'lyricsplus':
      return 'YouLyPlus';
    case 'simpmusic':
      return 'SimpMusic';
    case 'lrcred':
      return 'LrcRed';
    case 'deezer':
      return 'Deezer';
    case 'qqmusic':
      return 'QQMusic';
    case 'lyrica':
      return 'Lyrica';
    case 'kugou-krc':
      return 'KuGou';
    case 'netease-lrc':
      return 'NetEase';
    case 'lrclib':
      return 'LRCLIB';
    case 'lossless.wtf':
      return 'Lossless';
    case 'lyrics-ovh':
      return 'Lyrics.ovh';
    default:
      return 'Lossless';
  }
}

async function fetchJsonWithTimeout(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  timeoutMs: number
): Promise<{ status: number; json: unknown | null; transient: boolean }> {
  if (signal.aborted) return { status: 0, json: null, transient: true };
  const localCtrl = new AbortController();
  const onParentAbort = () => localCtrl.abort();
  signal.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => localCtrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      signal: localCtrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        status: res.status,
        json: null,
        transient: res.status === 429 || res.status >= 500,
      };
    }
    const json = await res.json().catch(() => null);
    return { status: res.status, json, transient: false };
  } catch {
    return { status: 0, json: null, transient: true };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onParentAbort);
  }
}

function parseLrclibPayload(
  payload: unknown,
  hints: { title: string; artist: string; duration?: number; durationTrusted?: boolean },
  target: LyricsTargetMeta
): { data: EnhancedLyricsData; meta: LyricsCandidateMeta; score: LyricsCandidateScore } | null {
  if (!payload) return null;
  const rec = Array.isArray(payload)
    ? pickBestLrclibRecord(payload, hints)
    : (payload as {
        syncedLyrics?: string | null;
        plainLyrics?: string | null;
        trackName?: string;
        artistName?: string;
        albumName?: string;
        duration?: number;
      });
  if (!rec) return null;
  const recAny = rec as {
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
    trackName?: string;
    artistName?: string;
    albumName?: string;
    duration?: number;
  };
  let parsed: EnhancedLyricsData | null = null;
  let maxTimestampSec: number | null = null;
  if (typeof recAny.syncedLyrics === 'string' && recAny.syncedLyrics.trim()) {
    const candidate = parseEnhancedLRC(recAny.syncedLyrics);
    if (candidate.lines.length > 0) {
      parsed = { ...candidate, source: 'api' };
      maxTimestampSec = extractMaxLrcTimestampSec(recAny.syncedLyrics);
    }
  } else if (typeof recAny.plainLyrics === 'string' && recAny.plainLyrics.trim()) {
    const candidate = plainTextToLines(recAny.plainLyrics);
    if (candidate.lines.length > 0) parsed = { ...candidate, source: 'api' };
  }
  if (!parsed) return null;

  const syncTier = getRank(parsed);
  const meta: LyricsCandidateMeta = {
    title: recAny.trackName,
    artist: recAny.artistName,
    album: recAny.albumName,
    duration: typeof recAny.duration === 'number' ? recAny.duration : undefined,
    syncTier,
    maxTimestampSec,
    lineCount: parsed.lines.length,
    source: 'LRCLIB',
  };
  const score = scoreLyricsCandidate(meta, target);
  if (!score.valid) return null;
  return { data: parsed, meta, score };
}

/**
 * Carrera paralela de letras (0 cascadas lentas) con deduplicación en vuelo (`inFlightLyrics`):
 * - Si falta `artist_name`: salta directo a `/api/search?q=${cleanTitle}` (evita HTTP 400).
 * - Si `album_name` está vacío o es genérico: NO usa `/api/get`, va directo a `/api/search`.
 * - Si ya existe una petición en curso para la misma canción (`cleanArtist::cleanTitle::duration`),
 *   reutiliza la misma promesa (cero llamadas dobles por StrictMode, re-renders o prefetch).
 */
export async function raceLyricsProviders(
  params: LyricsRaceParams,
  deps: LyricsRaceDeps = {}
): Promise<LyricsRaceResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? RACE_REQUEST_TIMEOUT_MS;
  const outerSignal = deps.signal;
  const cleanTitle = cleanLrclibQueryText(params.title) || params.title.trim();
  const cleanArtist = cleanLrclibQueryText(params.artist || '') || (params.artist || '').trim();
  const primaryArtist =
    cleanArtist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b|×)\s*/i)[0]?.trim() || cleanArtist;

  if (!cleanTitle && !params.spotifyId && !params.videoId) {
    return { found: false, winner: null, allNotFound: true };
  }
  if (outerSignal?.aborted) {
    return { found: false, winner: null, allNotFound: false };
  }

  const dedupeKey = buildInFlightLyricsKey(
    primaryArtist,
    cleanTitle,
    params.duration,
    params.preferredProvider
  );

  const attachCaller = (
    sharedPromise: Promise<LyricsRaceResult>,
    meta: InFlightRaceMeta
  ): Promise<LyricsRaceResult> => {
    if (meta.abortTimer !== null) {
      clearTimeout(meta.abortTimer);
      meta.abortTimer = null;
    }
    meta.waiters += 1;

    const subscriber = deps.onResult;
    if (subscriber) {
      meta.subscribers.add(subscriber);
      if (meta.latestCandidate && !outerSignal?.aborted) {
        try {
          subscriber(meta.latestCandidate);
        } catch {
          /* ignorar fallo de suscriptor */
        }
      }
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (subscriber) meta.subscribers.delete(subscriber);
      outerSignal?.removeEventListener('abort', onCallerAbort);
      meta.waiters = Math.max(0, meta.waiters - 1);
      if (meta.waiters === 0 && !meta.controller.signal.aborted && meta.abortTimer === null) {
        // Ventana corta para permitir que React StrictMode (unmount + remount inmediato)
        // reutilice la misma promesa en vuelo sin cancelar ni duplicar fetches.
        meta.abortTimer = setTimeout(() => {
          meta.abortTimer = null;
          if (meta.waiters === 0 && !meta.controller.signal.aborted) {
            meta.controller.abort();
          }
        }, STRICT_MODE_ABORT_GRACE_MS);
      }
    };

    const onCallerAbort = () => release();
    outerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    return sharedPromise.finally(() => {
      release();
    });
  };

  const existingPromise = inFlightLyrics.get(dedupeKey);
  const existingMeta = inFlightMeta.get(dedupeKey);
  if (existingPromise && existingMeta) {
    return attachCaller(existingPromise, existingMeta);
  }

  const raceCtrl = new AbortController();
  const meta: InFlightRaceMeta = {
    controller: raceCtrl,
    waiters: 0,
    abortTimer: null,
    subscribers: new Set(),
    latestCandidate: null,
  };

  const hints = {
    title: cleanTitle,
    artist: primaryArtist,
    duration: params.duration,
    durationTrusted: Boolean(params.durationTrusted ?? (params.duration && params.duration > 0)),
  };

  const targetMeta: LyricsTargetMeta = {
    title: cleanTitle,
    artist: primaryArtist,
    album: params.album,
    duration: params.duration,
  };

  type RaceTask = Promise<LyricsRaceCandidate | null>;
  const tasks: RaceTask[] = [];
  let sawTransient = false;

  const track = (
    promise: Promise<{ candidate: LyricsRaceCandidate | null; transient: boolean }>
  ): RaceTask =>
    promise.then(({ candidate, transient }) => {
      if (transient) sawTransient = true;
      return candidate;
    });

  const allowDirectLrclib =
    !params.preferredProvider ||
    params.preferredProvider === 'auto' ||
    params.preferredProvider === 'lrclib';

  if (cleanTitle && allowDirectLrclib) {
    if (!primaryArtist) {
      // Regla 2: Sin artist_name -> jamás llamar /api/get ni /api/search?track_name&artist_name
      tasks.push(
        track(
          fetchJsonWithTimeout(
            `https://lrclib.net/api/search?q=${encodeURIComponent(cleanTitle)}`,
            fetchImpl,
            raceCtrl.signal,
            timeoutMs
          ).then(({ json, transient }) => {
            const matched = parseLrclibPayload(json, hints, targetMeta);
            return {
              candidate: matched
                ? {
                    data: matched.data,
                    source: 'LRCLIB',
                    rank: getRank(matched.data),
                    score: matched.score,
                    meta: matched.meta,
                  }
                : null,
              transient,
            };
          })
        )
      );
    } else {
      // Regla 1: Solo usar /api/get cuando hay artista válido Y álbum real (ni vacío ni genérico)
      if (isValidRealAlbumForLrclib(params.album)) {
        const getParams = new URLSearchParams({
          track_name: cleanTitle,
          artist_name: primaryArtist,
          album_name: String(params.album).trim(),
        });
        if (params.duration && params.duration > 0) {
          getParams.set('duration', String(Math.round(params.duration)));
        }
        tasks.push(
          track(
            fetchJsonWithTimeout(
              `https://lrclib.net/api/get?${getParams.toString()}`,
              fetchImpl,
              raceCtrl.signal,
              timeoutMs
            ).then(({ json, transient }) => {
              const matched = parseLrclibPayload(json, hints, targetMeta);
              return {
                candidate: matched
                  ? {
                      data: matched.data,
                      source: 'LRCLIB',
                      rank: getRank(matched.data),
                      score: matched.score,
                      meta: matched.meta,
                    }
                  : null,
                transient,
              };
            })
          )
        );
      }

      // 2) LRCLIB /api/search?track_name&artist_name (sin album_name)
      const fieldParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: primaryArtist,
      });
      tasks.push(
        track(
          fetchJsonWithTimeout(
            `https://lrclib.net/api/search?${fieldParams.toString()}`,
            fetchImpl,
            raceCtrl.signal,
            timeoutMs
          ).then(({ json, transient }) => {
            const matched = parseLrclibPayload(json, hints, targetMeta);
            return {
              candidate: matched
                ? {
                    data: matched.data,
                    source: 'LRCLIB',
                    rank: getRank(matched.data),
                    score: matched.score,
                    meta: matched.meta,
                  }
                : null,
              transient,
            };
          })
        )
      );

      // 3) LRCLIB /api/search?q=cleanTitle cleanArtist
      const q = `${cleanTitle} ${primaryArtist}`.trim();
      tasks.push(
        track(
          fetchJsonWithTimeout(
            `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`,
            fetchImpl,
            raceCtrl.signal,
            timeoutMs
          ).then(({ json, transient }) => {
            const matched = parseLrclibPayload(json, hints, targetMeta);
            return {
              candidate: matched
                ? {
                    data: matched.data,
                    source: 'LRCLIB',
                    rank: getRank(matched.data),
                    score: matched.score,
                    meta: matched.meta,
                  }
                : null,
              transient,
            };
          })
        )
      );
    }
  }

  // 4) Backend multi-proveedor en paralelo (si está habilitado)
  let hasBackendTask = false;
  if (params.includeBackend !== false && params.preferredProvider !== 'lrclib') {
    hasBackendTask = true;
    const base = deps.backendUrl ?? resolveBackendBaseUrl();
    const backendTimeoutMs =
      timeoutMs < 2000 ? timeoutMs : Math.max(timeoutMs, BACKEND_RACE_TIMEOUT_MS);
    const llParams = new URLSearchParams({
      artist: cleanArtist,
      title: cleanTitle,
    });
    if (params.preferredProvider && params.preferredProvider !== 'auto') {
      llParams.set('provider', params.preferredProvider);
    }
    if (params.duration && params.duration > 10) {
      llParams.set('duration', String(Math.round(params.duration)));
    }
    if (isValidRealAlbumForLrclib(params.album)) {
      llParams.set('album', String(params.album).trim());
    }
    if (params.spotifyId) llParams.set('spotifyId', params.spotifyId);
    if (params.videoId) llParams.set('videoId', params.videoId);
    if (params.forceRefresh) llParams.set('refresh', '1');

    tasks.push(
      track(
        fetchJsonWithTimeout(
          `${base}/api/lyrics/lossless?${llParams.toString()}`,
          fetchImpl,
          raceCtrl.signal,
          backendTimeoutMs
        ).then(({ json, transient }) => {
          const row = json as {
            syncedLyrics?: string | null;
            plainLyrics?: string | null;
            source?: string;
            timedOut?: boolean;
            matchedTitle?: string;
            matchedArtist?: string;
            matchedAlbum?: string;
            matchedDuration?: number;
          } | null;
          if (!row) return { candidate: null, transient };
          if (row.timedOut === true) return { candidate: null, transient: true };
          const sourceLabel = mapBackendSourceLabel(row.source);
          if (typeof row.syncedLyrics === 'string' && row.syncedLyrics.trim()) {
            const parsed = parseEnhancedLRC(row.syncedLyrics);
            if (parsed.lines.length > 0) {
              const syncTier = getRank(parsed);
              const meta: LyricsCandidateMeta = {
                title: row.matchedTitle,
                artist: row.matchedArtist,
                album: row.matchedAlbum,
                duration: typeof row.matchedDuration === 'number' ? row.matchedDuration : undefined,
                syncTier,
                maxTimestampSec: extractMaxLrcTimestampSec(row.syncedLyrics),
                lineCount: parsed.lines.length,
                source: sourceLabel,
              };
              const score = scoreLyricsCandidate(meta, targetMeta);
              if (!score.valid) return { candidate: null, transient };
              return {
                candidate: {
                  data: parsed,
                  source: sourceLabel,
                  rank: syncTier,
                  score,
                  meta,
                },
                transient,
              };
            }
          }
          if (typeof row.plainLyrics === 'string' && row.plainLyrics.trim()) {
            const parsed = plainTextToLines(row.plainLyrics);
            if (parsed.lines.length > 0) {
              const meta: LyricsCandidateMeta = {
                title: row.matchedTitle,
                artist: row.matchedArtist,
                album: row.matchedAlbum,
                duration: typeof row.matchedDuration === 'number' ? row.matchedDuration : undefined,
                syncTier: 1,
                source: sourceLabel,
              };
              const score = scoreLyricsCandidate(meta, targetMeta);
              if (!score.valid) return { candidate: null, transient };
              return {
                candidate: {
                  data: parsed,
                  source: sourceLabel,
                  rank: 1,
                  score,
                  meta,
                },
                transient,
              };
            }
          }
          return { candidate: null, transient };
        })
      )
    );
  }

  let best: LyricsRaceCandidate | null = null;
  let settledCount = 0;

  const sharedPromise = new Promise<LyricsRaceResult>((resolve) => {
    let finished = false;
    const finalize = () => {
      if (finished) return;
      finished = true;
      if (meta.abortTimer !== null) {
        clearTimeout(meta.abortTimer);
        meta.abortTimer = null;
      }
      if (!raceCtrl.signal.aborted) {
        raceCtrl.abort();
      }
      resolve({
        found: Boolean(best),
        winner: best,
        allNotFound: !best && !sawTransient && !raceCtrl.signal.aborted,
      });
    };

    if (tasks.length === 0) {
      finalize();
      return;
    }

    for (const task of tasks) {
      task
        .then((cand) => {
          if (finished) return;
          if (cand && (!best || isBetterCandidate(cand, best))) {
            best = cand;
            meta.latestCandidate = cand;
            for (const sub of meta.subscribers) {
              try {
                sub(cand);
              } catch {
                /* ignorar fallo de suscriptor */
              }
            }
            // Solo cortar temprano si la coincidencia real es excelente (matchScore >= 90)
            // y ya llegó sincronización por sílaba/palabra (o línea cuando no hay backend).
            const matchScore = cand.score?.matchScore ?? 0;
            if (
              cand.score?.valid !== false &&
              matchScore >= 90 &&
              (cand.rank >= 3 || (cand.rank === 2 && !hasBackendTask))
            ) {
              finalize();
              return;
            }
          }
        })
        .catch(() => {
          /* ignorar fallo individual */
        })
        .finally(() => {
          settledCount += 1;
          if (settledCount >= tasks.length) {
            finalize();
          }
        });
    }
  }).finally(() => {
    if (inFlightLyrics.get(dedupeKey) === sharedPromise) {
      inFlightLyrics.delete(dedupeKey);
    }
    if (inFlightMeta.get(dedupeKey) === meta) {
      inFlightMeta.delete(dedupeKey);
    }
  });

  inFlightLyrics.set(dedupeKey, sharedPromise);
  inFlightMeta.set(dedupeKey, meta);

  return attachCaller(sharedPromise, meta);
}
