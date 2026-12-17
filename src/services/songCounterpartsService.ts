/**
 * songCounterpartsService — Resolución automática Video Musical ↔ Canción de Estudio
 * (inspirado en Square SongCounterparts.kt).
 *
 * Evita que videos con intros hablados, skits o títulos "(Official Music Video)" rompan
 * las letras o el audio limpio, preservando intencionalmente ediciones como slowed, sped up,
 * remix, live o acoustic para nunca reemplazar una versión buscada por el usuario.
 */

import type { Track } from '../types/audio';
import { resolveBackendBaseUrl } from './desktopBridge';

export type EditVariant =
  | 'original'
  | 'slowed'
  | 'sped_up'
  | 'remix'
  | 'live'
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'cover';

export interface CounterpartCandidate {
  videoId: string;
  title: string;
  artist: string;
  duration?: number;
  thumbnail?: string;
}

const STORAGE_KEY = 'aura3d_song_counterparts_v1';
const DURATION_SLACK_S = 25;
const MAX_CACHED_PAIRS = 150;

const VIDEO_TAG_REGEX =
  /\s*[([【]\s*(?:official\s+)?(?:music\s+)?(?:video|m\/?v|video\s+oficial|videoclip|lyric\s+video|visuali[sz]er|hd|4k|uhd)\b[^)\]】]*[)\]】]/gi;

const CHANNEL_NOISE_REGEX = /(?:vevo|official|music|records|topic|channel|tv|hd)$/i;

function squash(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Detecta si el título indica un video musical (OMV/UGC) y no una pista de audio limpia. */
export function isLikelyMusicVideoTitle(title: string): boolean {
  if (!title) return false;
  return /\b(?:official\s+(?:music\s+)?video|video\s+oficial|videoclip|music\s+video|m\/v|lyric\s+video|visuali[sz]er)\b/i.test(
    title
  );
}

/** Clasifica variantes intencionales para jamás intercambiar un remix/slowed/live por el original. */
export function detectEditVariant(title: string): EditVariant {
  const lower = title.toLowerCase();
  if (/\b(?:slowed|s\s*l\s*o\s*w\s*e\s*d|chopped|screwed)\b/i.test(lower)) return 'slowed';
  if (/\b(?:sped\s*up|speed\s*up|nightcore|fast\s*version)\b/i.test(lower)) return 'sped_up';
  if (/\b(?:remix|bootleg|flip|vip\s+mix|mashup)\b/i.test(lower)) return 'remix';
  if (/\b(?:live|en\s+vivo|concert|unplugged|tiny\s+desk|session)\b/i.test(lower)) return 'live';
  if (/\b(?:acoustic|ac[uú]stico|piano\s+version)\b/i.test(lower)) return 'acoustic';
  if (/\b(?:instrumental|beat\s+only)\b/i.test(lower)) return 'instrumental';
  if (/\b(?:karaoke)\b/i.test(lower)) return 'karaoke';
  if (/\b(?:cover)\b/i.test(lower)) return 'cover';
  return 'original';
}

/** Limpia etiquetas de video y prefijo `Artista - ` para obtener el título limpio de estudio. */
export function cleanSongTitleFromVideo(title: string, artist = ''): string {
  let clean = title.replace(VIDEO_TAG_REGEX, ' ');
  const trimmedArtist = artist.trim();
  if (trimmedArtist) {
    const escaped = trimmedArtist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    clean = clean.replace(new RegExp(`^\\s*${escaped}\\s*[-–—:|]\\s*`, 'i'), '');
  }
  clean = clean.replace(/\s+/g, ' ').trim();
  return clean || title.trim();
}

/** Evalúa si `candidate` es la contraparte de estudio real de `video`. */
export function isStudioCounterpartMatch(
  video: Pick<Track, 'title' | 'artist' | 'duration'>,
  candidate: CounterpartCandidate
): boolean {
  const cleanedTitle = cleanSongTitleFromVideo(video.title, video.artist);
  const wanted = squash(cleanedTitle);
  const got = squash(cleanSongTitleFromVideo(candidate.title, candidate.artist));
  if (!wanted || !got) return false;

  const sameTitle =
    wanted === got ||
    (Math.min(wanted.length, got.length) >= 4 && (wanted.includes(got) || got.includes(wanted)));
  if (!sameTitle) return false;

  // Proteger ediciones: slowed != original, live != original, remix != original
  if (detectEditVariant(video.title) !== detectEditVariant(candidate.title)) {
    return false;
  }

  const videoArtistSquashed = squash(video.artist || '').replace(CHANNEL_NOISE_REGEX, '');
  const candArtistSquashed = squash(candidate.artist || '').replace(CHANNEL_NOISE_REGEX, '');
  const titleSquashed = squash(video.title);
  const sameArtist =
    !videoArtistSquashed ||
    !candArtistSquashed ||
    videoArtistSquashed === candArtistSquashed ||
    videoArtistSquashed.includes(candArtistSquashed) ||
    candArtistSquashed.includes(videoArtistSquashed) ||
    titleSquashed.includes(candArtistSquashed);
  if (!sameArtist) return false;

  if (
    typeof video.duration === 'number' &&
    video.duration > 20 &&
    typeof candidate.duration === 'number' &&
    candidate.duration > 20
  ) {
    if (Math.abs(video.duration - candidate.duration) > DURATION_SLACK_S) {
      return false;
    }
  }
  return true;
}

class SongCounterpartsService {
  private readonly cache = new Map<string, CounterpartCandidate | null>();
  private readonly videoCache = new Map<string, CounterpartCandidate | null>();
  private readonly inflight = new Map<string, Promise<CounterpartCandidate | null>>();
  private readonly videoInflight = new Map<string, Promise<CounterpartCandidate | null>>();

  constructor() {
    this.load();
  }

  private load(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, CounterpartCandidate>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.videoId === 'string') {
          this.cache.set(k, v);
        }
      }
    } catch {
      /* ignorar */
    }
  }

  private save(): void {
    if (typeof window === 'undefined') return;
    try {
      const out: Record<string, CounterpartCandidate> = {};
      let count = 0;
      for (const [k, v] of this.cache.entries()) {
        if (!v) continue;
        out[k] = v;
        count += 1;
        if (count >= MAX_CACHED_PAIRS) break;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
    } catch {
      /* ignorar */
    }
  }

  getKnownCounterpart(videoId: string): CounterpartCandidate | null | undefined {
    return this.cache.get(videoId);
  }

  /** Busca la contraparte de audio de estudio para un video musical vía `/api/youtube/search`. */
  async findStudioCounterpart(
    track: Track,
    signal?: AbortSignal
  ): Promise<CounterpartCandidate | null> {
    const videoId =
      track.youtubeId || (track.id.startsWith('yt_') ? track.id.slice(3) : undefined);
    if (!videoId) return null;
    if (this.cache.has(videoId)) return this.cache.get(videoId) ?? null;

    const existing = this.inflight.get(videoId);
    if (existing) return existing;

    const task = (async (): Promise<CounterpartCandidate | null> => {
      const cleanTitle = cleanSongTitleFromVideo(track.title, track.artist);
      const q = `${cleanTitle} ${track.artist || ''} audio`.trim();
      const baseUrl = resolveBackendBaseUrl();
      try {
        const res = await fetch(`${baseUrl}/api/youtube/search?q=${encodeURIComponent(q)}&type=video`, {
          signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          results?: Array<{ id?: string; title?: string; artist?: string; duration?: number; thumbnail?: string }>;
        };
        const items = Array.isArray(data.results) ? data.results : [];
        const match = items
          .filter((item) => item.id && item.id !== videoId)
          .slice(0, 6)
          .map((item) => ({
            videoId: item.id!,
            title: item.title || '',
            artist: item.artist || '',
            duration: item.duration,
            thumbnail: item.thumbnail,
          }))
          .find((cand) => !isLikelyMusicVideoTitle(cand.title) && isStudioCounterpartMatch(track, cand));

        this.cache.set(videoId, match ?? null);
        if (match) this.save();
        return match ?? null;
      } catch {
        return null;
      } finally {
        this.inflight.delete(videoId);
      }
    })();

    this.inflight.set(videoId, task);
    return task;
  }

  /** Busca la contraparte de Videoclip Oficial para una canción de estudio (Spotify/YouTube/Local). */
  async findVideoCounterpart(
    track: Track,
    signal?: AbortSignal
  ): Promise<CounterpartCandidate | null> {
    const key = track.id || `${track.title}::${track.artist}`;
    if (!key) return null;
    if (this.videoCache.has(key)) return this.videoCache.get(key) ?? null;

    const existing = this.videoInflight.get(key);
    if (existing) return existing;

    const task = (async (): Promise<CounterpartCandidate | null> => {
      const cleanTitle = cleanSongTitleFromVideo(track.title, track.artist);
      const q = `${cleanTitle} ${track.artist || ''} official music video`.trim();
      const baseUrl = resolveBackendBaseUrl();
      try {
        const res = await fetch(`${baseUrl}/api/youtube/search?q=${encodeURIComponent(q)}&filter=video`, {
          signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          results?: Array<{ id?: string; title?: string; artist?: string; duration?: number; thumbnail?: string }>;
        };
        const items = Array.isArray(data.results) ? data.results : [];
        const currentYtId = track.youtubeId || (track.id.startsWith('yt_') ? track.id.slice(3) : undefined);
        const candidates = items
          .filter((item) => item.id && item.id !== currentYtId)
          .slice(0, 6)
          .map((item) => ({
            videoId: item.id!,
            title: item.title || '',
            artist: item.artist || '',
            duration: item.duration,
            thumbnail: item.thumbnail,
          }));

        // Priorizar coincidencia oficial de videoclip con misma variante y duración compatible
        const match =
          candidates.find((c) => isLikelyMusicVideoTitle(c.title) && isStudioCounterpartMatch(track, c)) ||
          candidates.find((c) => isStudioCounterpartMatch(track, c)) ||
          candidates[0] ||
          null;

        this.videoCache.set(key, match);
        return match;
      } catch {
        return null;
      } finally {
        this.videoInflight.delete(key);
      }
    })();

    this.videoInflight.set(key, task);
    return task;
  }
}

export const songCounterpartsService = new SongCounterpartsService();
