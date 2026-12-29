/**
 * youtubeAuthService — Cliente gratuito optimizado para Google/YouTube OAuth 2.0,
 * YouTube Music InnerTube (álbumes, artistas, playlists) y fallback Spotify Free.
 *
 * Optimizaciones PC/RAM:
 * - Deduplicación de peticiones en vuelo (`inFlight`) y TTL breve para `getStatus()`.
 * - Cancelación real con `AbortSignal` al desplazarse rápido por Cover Flow o buscar.
 * - `clearMemoryCache()` integrado con el limpiador de RAM en Ajustes → Sistema.
 */
import type { Track } from '../types/audio';
import { getDesktopApi, resolveBackendBaseUrl } from './desktopBridge';
import { asyncKvStore } from './asyncKvStore';

const AUTH_TOKEN_KEY = 'aura3d_auth_token';
const YT_PLAYLISTS_CACHE_KEY = 'aura3d_yt_playlists_cache_v1';
const YT_SESSION_META_KEY = 'aura3d_yt_session_meta_v1';
const STATUS_TTL_MS = 60_000;

function getBackendUrl(): string {
  return resolveBackendBaseUrl();
}

const YT_AVATAR_HOSTS = new Set([
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
  'lh3.googleusercontent.com',
  'lh4.googleusercontent.com',
  'lh5.googleusercontent.com',
  'lh6.googleusercontent.com',
]);

/**
 * Normaliza la URL del avatar de YouTube (`//...` -> `https://...`, tamaño `s256`) y la enruta
 * por `/api/youtube/avatar` para evitar bloqueos de hotlink/429/CORS de Google en Web y Electron.
 */
export function resolveYouTubeAvatarUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let clean = rawUrl.trim();
  if (!clean) return '';
  if (clean.startsWith('//')) clean = `https:${clean}`;
  if (!/^https?:\/\//i.test(clean)) return '';
  try {
    const u = new URL(clean);
    if (YT_AVATAR_HOSTS.has(u.hostname.toLowerCase())) {
      return `${getBackendUrl()}/api/youtube/avatar?u=${encodeURIComponent(clean)}`;
    }
    return clean;
  } catch {
    return '';
  }
}

let inFlightTokenPromise: Promise<string | null> | null = null;

async function ensureAuthToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!forceRefresh) {
    const existing = localStorage.getItem(AUTH_TOKEN_KEY);
    if (existing) return existing;
  }
  if (inFlightTokenPromise) return inFlightTokenPromise;
  inFlightTokenPromise = (async () => {
    try {
      const res = await fetch(`${getBackendUrl()}/api/auth/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string };
      if (data?.token) {
        localStorage.setItem(AUTH_TOKEN_KEY, data.token);
        return data.token;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightTokenPromise = null;
    }
  })();
  return inFlightTokenPromise;
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getBackendUrl();
  let token = await ensureAuthToken(false);
  const doFetch = (t: string | null) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        ...(t ? { Authorization: `Bearer ${t}` } : {}),
      },
    });

  let res = await doFetch(token);
  if ((res.status === 401 || res.status === 403) && !init.signal?.aborted) {
    token = await ensureAuthToken(true);
    if (token) {
      res = await doFetch(token);
    }
  }
  return res;
}

export interface YouTubeDeviceCodeSession {
  sessionId: string;
  deviceCode?: string;
  userCode: string;
  verificationUrl: string;
  activationUrl: string;
  expiresAt: number;
  intervalMs: number;
}

export interface YouTubeAuthStatus {
  configured: boolean;
  connected: boolean;
  authMode?: 'tv-device' | 'innertube-cookie' | 'oauth' | null;
  user: { name: string; picture: string } | null;
}

export interface YouTubePlaylistSummary {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  total: number;
  owner: string;
}

export interface YouTubeArtistSummary {
  id: string;
  name: string;
  subtitle?: string;
  imageUrl: string;
}

export interface YouTubeAlbumSummary {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
}

const DEFAULT_YT_STATUS: YouTubeAuthStatus = Object.freeze({
  configured: false,
  connected: false,
  authMode: null,
  user: null,
});

let cachedStatus: { ts: number; value: YouTubeAuthStatus } | null = null;
let inFlightStatus: Promise<YouTubeAuthStatus> | null = null;
let inFlightPlaylists: Promise<YouTubePlaylistSummary[]> | null = null;
let inFlightArtists: Promise<YouTubeArtistSummary[]> | null = null;
let cachedArtists: YouTubeArtistSummary[] | null = null;
let cachedArtistsExpiresAt = 0;
let artistsAuthDeniedUntil = 0;
const statusListeners = new Set<(status: YouTubeAuthStatus) => void>();
const playlistListeners = new Set<(playlists: YouTubePlaylistSummary[]) => void>();

function readInitialCachedPlaylists(): YouTubePlaylistSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(YT_PLAYLISTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let cachedPlaylists: YouTubePlaylistSummary[] = readInitialCachedPlaylists();

function persistPlaylistsCache(list: YouTubePlaylistSummary[]): void {
  cachedPlaylists = list;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(YT_PLAYLISTS_CACHE_KEY, JSON.stringify(list));
    } catch {
      /* ignorar cuota */
    }
  }
  void asyncKvStore.set(YT_PLAYLISTS_CACHE_KEY, list);
  playlistListeners.forEach((fn) => {
    try {
      fn(list);
    } catch {
      /* noop */
    }
  });
}

function clearPlaylistsCache(): void {
  cachedPlaylists = [];
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(YT_PLAYLISTS_CACHE_KEY);
      localStorage.removeItem(YT_SESSION_META_KEY);
    } catch {
      /* ignorar */
    }
  }
  void asyncKvStore.delete(YT_PLAYLISTS_CACHE_KEY);
  try {
    void getDesktopApi()?.vault?.delete?.('yt_tv_session');
  } catch {
    /* ignorar */
  }
  playlistListeners.forEach((fn) => {
    try {
      fn([]);
    } catch {
      /* noop */
    }
  });
}

async function persistSessionMeta(meta: {
  connected: boolean;
  authMode: 'tv-device' | 'innertube-cookie' | 'oauth' | null;
  expiresAt?: number;
  user?: { name: string; picture: string } | null;
}): Promise<void> {
  const serialized = JSON.stringify({ ...meta, updatedAt: Date.now() });
  const desktop = getDesktopApi();
  if (desktop?.vault?.set) {
    try {
      await desktop.vault.set('yt_tv_session', serialized);
    } catch {
      /* fallback a localStorage */
    }
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(YT_SESSION_META_KEY, serialized);
    } catch {
      /* ignorar */
    }
  }
}

function setCachedStatusAndNotify(next: YouTubeAuthStatus): void {
  const prev = cachedStatus?.value;
  const unchanged =
    prev &&
    prev.connected === next.connected &&
    prev.configured === next.configured &&
    prev.authMode === next.authMode &&
    prev.user?.name === next.user?.name &&
    prev.user?.picture === next.user?.picture;
  if (unchanged && cachedStatus) {
    cachedStatus.ts = Date.now();
    return;
  }
  cachedStatus = { ts: Date.now(), value: next };
  statusListeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      /* noop */
    }
  });
}

export const youtubeAuthService = {
  getCachedStatus(): YouTubeAuthStatus {
    return cachedStatus?.value ?? DEFAULT_YT_STATUS;
  },

  getCachedPlaylists(): YouTubePlaylistSummary[] {
    return cachedPlaylists;
  },

  subscribePlaylists(listener: (playlists: YouTubePlaylistSummary[]) => void): () => void {
    playlistListeners.add(listener);
    return () => {
      playlistListeners.delete(listener);
    };
  },

  async hydrateCachedPlaylists(): Promise<YouTubePlaylistSummary[]> {
    if (cachedPlaylists.length > 0) return cachedPlaylists;
    const fromIdb = await asyncKvStore.get<YouTubePlaylistSummary[]>(YT_PLAYLISTS_CACHE_KEY);
    if (Array.isArray(fromIdb) && fromIdb.length > 0) {
      cachedPlaylists = fromIdb;
      playlistListeners.forEach((fn) => {
        try {
          fn(fromIdb);
        } catch {
          /* noop */
        }
      });
    }
    return cachedPlaylists;
  },

  subscribe(listener: (status: YouTubeAuthStatus) => void): () => void {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  },

  clearMemoryCache(): void {
    cachedStatus = null;
    inFlightStatus = null;
    inFlightPlaylists = null;
    inFlightArtists = null;
    cachedArtists = null;
    cachedArtistsExpiresAt = 0;
    artistsAuthDeniedUntil = 0;
  },

  async getStatus(force = false): Promise<YouTubeAuthStatus> {
    if (!force && cachedStatus && Date.now() - cachedStatus.ts < STATUS_TTL_MS) {
      return cachedStatus.value;
    }
    if (!force && inFlightStatus) return inFlightStatus;
    inFlightStatus = (async () => {
      try {
        const path = force ? '/api/youtube/auth/status?force=1' : '/api/youtube/auth/status';
        const res = await authedFetch(path);
        if (!res.ok) {
          setCachedStatusAndNotify(DEFAULT_YT_STATUS);
          return DEFAULT_YT_STATUS;
        }
        const value = (await res.json()) as YouTubeAuthStatus;
        setCachedStatusAndNotify(value);
        return value;
      } catch {
        return cachedStatus?.value ?? DEFAULT_YT_STATUS;
      } finally {
        inFlightStatus = null;
      }
    })();
    return inFlightStatus;
  },

  async refreshTvAuth(): Promise<boolean> {
    try {
      const res = await authedFetch('/api/youtube/tv-auth/refresh', { method: 'POST' });
      if (!res.ok) return false;
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        access_token?: string;
        expiresAt?: number;
        user?: { name: string; picture: string } | null;
      };
      if (!data.ok && !data.access_token) return false;
      const nextStatus: YouTubeAuthStatus = {
        configured: true,
        connected: true,
        authMode: 'tv-device',
        user: data.user ?? cachedStatus?.value?.user ?? null,
      };
      setCachedStatusAndNotify(nextStatus);
      void persistSessionMeta({
        connected: true,
        authMode: 'tv-device',
        expiresAt: data.expiresAt,
        user: nextStatus.user,
      });
      return true;
    } catch {
      return false;
    }
  },

  async startDeviceSignIn(): Promise<
    { ok: true; session: YouTubeDeviceCodeSession } | { ok: false; error: string }
  > {
    cachedStatus = null;
    try {
      const res = await authedFetch('/api/youtube/tv-auth/start', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as Partial<YouTubeDeviceCodeSession> & {
        device_code?: string;
        user_code?: string;
        verification_url?: string;
        interval?: number;
        expires_in?: number;
        error?: string;
      };
      const userCode = data.userCode || data.user_code || '';
      const sessionId = data.sessionId || data.device_code || '';
      const verificationUrl =
        data.verificationUrl || data.verification_url || 'https://www.google.com/device';
      const activationUrl =
        data.activationUrl || `${verificationUrl}?user_code=${encodeURIComponent(userCode)}`;
      const intervalMs = Number(
        data.intervalMs || (data.interval ? data.interval * 1000 : 5000)
      );
      if (!res.ok || !sessionId || !userCode) {
        return {
          ok: false,
          error: data.error || 'No se pudo generar el código de acceso de YouTube.',
        };
      }
      return {
        ok: true,
        session: {
          sessionId,
          deviceCode: data.device_code || sessionId,
          userCode,
          verificationUrl,
          activationUrl,
          expiresAt: Number(
            data.expiresAt || Date.now() + Number(data.expires_in || 1800) * 1000
          ),
          intervalMs: Math.max(3000, intervalMs),
        },
      };
    } catch {
      return {
        ok: false,
        error: 'Backend no disponible en http://localhost:4000 (inicia con npm run server).',
      };
    }
  },

  async pollDeviceSignIn(
    sessionId: string,
    deviceCode?: string
  ): Promise<{
    status: 'pending' | 'granted' | 'expired' | 'failed';
    intervalMs?: number;
    user?: { name: string; picture: string };
    error?: string;
  }> {
    try {
      const res = await authedFetch('/api/youtube/tv-auth/poll', {
        method: 'POST',
        body: JSON.stringify({ sessionId, device_code: deviceCode || sessionId }),
      });
      const data = (await res.json().catch(() => ({ status: 'pending' }))) as {
        status?: 'pending' | 'granted' | 'expired' | 'failed';
        interval?: number;
        intervalMs?: number;
        expiresAt?: number;
        user?: { name: string; picture: string };
        error?: string;
      };
      if (data.status === 'granted') {
        const nextStatus: YouTubeAuthStatus = {
          configured: true,
          connected: true,
          authMode: 'tv-device',
          user: data.user ?? null,
        };
        setCachedStatusAndNotify(nextStatus);
        void persistSessionMeta({
          connected: true,
          authMode: 'tv-device',
          expiresAt: data.expiresAt,
          user: data.user ?? null,
        });
        void this.getPlaylists(true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('aura:oauth-completed', { detail: { provider: 'youtube' } })
          );
        }
      }
      return {
        status: data.status || 'pending',
        intervalMs:
          data.intervalMs || (data.interval ? data.interval * 1000 : undefined),
        user: data.user,
        error: data.error,
      };
    } catch {
      return { status: 'pending' };
    }
  },

  async connect(): Promise<{ ok: boolean; error?: string; needsSetup?: boolean }> {
    cachedStatus = null;
    try {
      const desktop = getDesktopApi();
      // En escritorio (Windows / Linux Electron): usar ventana nativa de Google / YouTube Music
      // estilo Lelonio/Square (captura SAPISID + VISITOR_DATA + DATASYNC_ID sin requerir verificación OAuth).
      if (desktop?.auth?.signInYouTube) {
        const result = await desktop.auth.signInYouTube();
        if (result?.cancelled) {
          return { ok: false, error: 'Inicio de sesión cancelado.' };
        }
        if (result?.ok && result.cookie) {
          const saveRes = await authedFetch('/api/youtube/session/cookie', {
            method: 'POST',
            body: JSON.stringify({
              cookie: result.cookie,
              visitorData: result.visitorData || '',
              dataSyncId: result.dataSyncId || '',
              user: result.user || null,
            }),
          });
          if (saveRes.ok) {
            setCachedStatusAndNotify({
              configured: true,
              connected: true,
              authMode: 'innertube-cookie',
              user: result.user || null,
            });
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('aura:oauth-completed', { detail: { provider: 'youtube' } }));
            }
            return { ok: true };
          }
          const errJson = (await saveRes.json().catch(() => ({}))) as { error?: string };
          return { ok: false, error: errJson.error || 'No se pudo guardar la sesión de YouTube Music.' };
        }
        if (result?.error) {
          return { ok: false, error: result.error };
        }
      }

      // En Web / PWA (Vercel / navegador): flujo OAuth 2.0 estándar de Google
      const res = await authedFetch('/api/youtube/auth', {
        method: 'POST',
        body: JSON.stringify({ desktop: Boolean(desktop) }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        authUrl?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (!res.ok || !data.authUrl) {
        return {
          ok: false,
          needsSetup: Boolean(data.needsSetup),
          error: data.error || 'No se pudo iniciar sesión con YouTube.',
        };
      }
      if (desktop?.auth?.openExternal) {
        await desktop.auth.openExternal(data.authUrl);
      } else {
        window.location.assign(data.authUrl);
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Backend no disponible en http://localhost:4000 (inicia con npm run server).',
      };
    }
  },

  async logout(): Promise<void> {
    this.clearMemoryCache();
    clearPlaylistsCache();
    setCachedStatusAndNotify(DEFAULT_YT_STATUS);
    try {
      await getDesktopApi()?.auth?.clearYouTubeCookies?.();
    } catch {
      /* ignorar */
    }
    try {
      await authedFetch('/api/youtube/logout', { method: 'POST' });
    } catch {
      /* ignorar */
    }
  },

  async getPlaylists(force = false): Promise<YouTubePlaylistSummary[]> {
    if (!force && inFlightPlaylists) return inFlightPlaylists;
    inFlightPlaylists = (async () => {
      try {
        let res = await authedFetch('/api/youtube/playlists');
        if (res.status === 401) {
          const refreshed = await this.refreshTvAuth();
          if (refreshed) {
            res = await authedFetch('/api/youtube/playlists');
          }
        }
        if (!res.ok) {
          return cachedPlaylists;
        }
        const data = (await res.json()) as {
          items?: YouTubePlaylistSummary[];
          playlists?: YouTubePlaylistSummary[];
        };
        const list = Array.isArray(data.items)
          ? data.items
          : Array.isArray(data.playlists)
            ? data.playlists
            : [];
        if (list.length > 0 || cachedPlaylists.length === 0) {
          persistPlaylistsCache(list);
        }
        return list.length > 0 ? list : cachedPlaylists;
      } catch {
        return cachedPlaylists;
      } finally {
        inFlightPlaylists = null;
      }
    })();
    return inFlightPlaylists;
  },

  async getHistory(signal?: AbortSignal): Promise<Track[]> {
    try {
      const res = await authedFetch('/api/youtube/history', { signal });
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: Track[] };
      return Array.isArray(data.items)
        ? data.items.map((t) => ({ ...t, addedAt: t.addedAt || Date.now() }))
        : [];
    } catch {
      return [];
    }
  },

  async getPlaylistTracks(playlistId: string, signal?: AbortSignal): Promise<Track[]> {
    try {
      const res = await authedFetch(
        `/api/youtube/playlists/${encodeURIComponent(playlistId)}/items`,
        { signal }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as { tracks?: Track[] };
      return Array.isArray(data.tracks)
        ? data.tracks.map((t) => ({ ...t, addedAt: t.addedAt || Date.now() }))
        : [];
    } catch {
      return [];
    }
  },

  async importPublicPlaylist(
    urlOrId: string,
    signal?: AbortSignal
  ): Promise<{ playlist: YouTubePlaylistSummary; tracks: Track[] } | null> {
    const clean = urlOrId.trim();
    if (!clean) return null;
    try {
      const res = await authedFetch(
        `/api/youtube/playlist/import?url=${encodeURIComponent(clean)}`,
        { signal }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as {
        playlist?: YouTubePlaylistSummary;
        tracks?: Track[];
      };
      if (!data.playlist || !Array.isArray(data.tracks) || data.tracks.length === 0) {
        return null;
      }
      return {
        playlist: data.playlist,
        tracks: data.tracks.map((t) => ({ ...t, addedAt: t.addedAt || Date.now() })),
      };
    } catch {
      return null;
    }
  },

  async getArtists(): Promise<YouTubeArtistSummary[]> {
    // Evitar spam 401/403 cuando YouTube OAuth no está conectado o fue rechazado recientemente
    if (!cachedStatus?.value.connected) return [];
    if (Date.now() < artistsAuthDeniedUntil) return [];
    if (cachedArtists && Date.now() < cachedArtistsExpiresAt) return cachedArtists;
    if (inFlightArtists) return inFlightArtists;
    inFlightArtists = (async () => {
      try {
        const res = await authedFetch('/api/youtube/artists');
        if (res.status === 401 || res.status === 403) {
          artistsAuthDeniedUntil = Date.now() + 120_000;
          return [];
        }
        if (!res.ok) return [];
        const data = (await res.json()) as { items?: YouTubeArtistSummary[] };
        const items = Array.isArray(data.items) ? data.items : [];
        cachedArtists = items;
        cachedArtistsExpiresAt = Date.now() + 180_000;
        return items;
      } catch {
        return [];
      } finally {
        inFlightArtists = null;
      }
    })();
    return inFlightArtists;
  },

  async searchAlbums(query = '', signal?: AbortSignal): Promise<YouTubeAlbumSummary[]> {
    const base = getBackendUrl();
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`${base}/api/youtube/albums/search${qs}`, { signal });
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubeAlbumSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getAlbumTracks(browseId: string, title: string, signal?: AbortSignal): Promise<Track[]> {
    const base = getBackendUrl();
    try {
      const qs = new URLSearchParams({
        section: 'charts',
        id: `album_${browseId}`,
        browseId,
        title,
      });
      const res = await fetch(`${base}/api/youtube/discover?${qs.toString()}`, { signal });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        tracks?: Array<{
          id: string;
          title: string;
          artist: string;
          duration: number;
          thumbnail: string;
        }>;
      };
      return (data.tracks || []).map((v) => ({
        id: `yt_${v.id}`,
        youtubeId: v.id,
        sourceType: 'youtube',
        title: v.title,
        artist: v.artist || title,
        album: title,
        duration: Number(v.duration) || 0,
        coverUrl: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        addedAt: Date.now(),
      }));
    } catch {
      return [];
    }
  },

  async searchArtists(query: string, signal?: AbortSignal): Promise<YouTubeArtistSummary[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const base = getBackendUrl();
    try {
      const res = await fetch(`${base}/api/youtube/artists/search?q=${encodeURIComponent(q)}`, {
        signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubeArtistSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getArtistTopTracks(
    browseId: string,
    artistName: string,
    signal?: AbortSignal
  ): Promise<Track[]> {
    const base = getBackendUrl();
    try {
      const res = await fetch(
        `${base}/api/youtube/artist/${encodeURIComponent(browseId)}?name=${encodeURIComponent(artistName)}`,
        { signal }
      );
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          return data.tracks.map((t) => ({ ...t, addedAt: t.addedAt || Date.now() }));
        }
      }
    } catch {
      if (signal?.aborted) return [];
    }
    return this.getArtistTracks(artistName, signal);
  },

  async getArtistTracks(artistName: string, signal?: AbortSignal): Promise<Track[]> {
    const base = getBackendUrl();
    const q = `${artistName} official music`.trim();
    if (!q) return [];
    try {
      const res = await fetch(`${base}/api/youtube/search?q=${encodeURIComponent(q)}`, { signal });
      if (!res.ok) return [];
      type SearchHit = {
        id?: string;
        videoId?: string;
        title?: string;
        artist?: string;
        channelTitle?: string;
        duration?: number;
        thumbnail?: string;
      };
      const data = (await res.json()) as { items?: SearchHit[]; results?: SearchHit[] };
      const list = data.results || data.items || [];
      return list
        .map((v): Track | null => {
          const videoId = v.videoId || v.id || '';
          if (!videoId) return null;
          return {
            id: `yt_${videoId}`,
            youtubeId: videoId,
            sourceType: 'youtube',
            title: v.title || artistName,
            artist: v.artist || v.channelTitle || artistName,
            coverUrl: v.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            duration: Number(v.duration || 0),
            addedAt: Date.now(),
          };
        })
        .filter((t): t is Track => Boolean(t));
    } catch {
      return [];
    }
  },

  /**
   * Resuelve una pista de Spotify (para cuentas Spotify Free sin SDK Premium)
   * buscando su equivalente de audio en YouTube de forma 100 % gratuita.
   */
  async resolveTrackToYouTube(track: Pick<Track, 'title' | 'artist'>): Promise<{
    videoId: string;
    title: string;
    artist: string;
    thumbnail?: string;
  } | null> {
    const query = `${track.artist || ''} ${track.title || ''} audio`.trim();
    if (!query) return null;

    const isVercel =
      typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('.vercel.app') ||
        (window.location.protocol === 'https:' && !window.location.hostname.includes('localhost')));
    const candidates = isVercel
      ? [`/api/youtube/search?q=${encodeURIComponent(query)}`]
      : [
          `${getBackendUrl()}/api/youtube/search?q=${encodeURIComponent(query)}`,
          `/api/youtube/search?q=${encodeURIComponent(query)}`,
        ];

    type SearchHit = {
      id?: string;
      videoId?: string;
      title?: string;
      artist?: string;
      channelTitle?: string;
      thumbnail?: string;
    };

    for (const url of candidates) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = (await res.json()) as {
          items?: SearchHit[];
          results?: SearchHit[];
        };
        const first = (data.results || data.items || [])[0];
        const videoId = first?.videoId || first?.id || '';
        if (!videoId) continue;
        return {
          videoId,
          title: track.title || first?.title || 'Pista',
          artist: track.artist || first?.artist || first?.channelTitle || 'YouTube',
          thumbnail: first?.thumbnail,
        };
      } catch {
        /* intentar siguiente endpoint */
      }
    }
    return null;
  },
};
