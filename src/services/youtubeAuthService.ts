/**
 * youtubeAuthService — Cliente gratuito para Google/YouTube OAuth 2.0 y
 * carga de playlists personales de YouTube / YouTube Music.
 *
 * Usa el mismo token JWT (`aura3d_auth_token`) que `useSpotifyPlayer` para
 * autenticarse contra `authMiddleware` del backend local.
 */
import type { Track } from '../types/audio';

const AUTH_TOKEN_KEY = 'aura3d_auth_token';

function getBackendUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
}

async function ensureAuthToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!forceRefresh) {
    const existing = localStorage.getItem(AUTH_TOKEN_KEY);
    if (existing) return existing;
  }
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
  }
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
  if (res.status === 401 || res.status === 403) {
    token = await ensureAuthToken(true);
    if (token) {
      res = await doFetch(token);
    }
  }
  return res;
}

export interface YouTubeAuthStatus {
  configured: boolean;
  connected: boolean;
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

export const youtubeAuthService = {
  async getStatus(): Promise<YouTubeAuthStatus> {
    try {
      const res = await authedFetch('/api/youtube/auth/status');
      if (!res.ok) return { configured: false, connected: false, user: null };
      return (await res.json()) as YouTubeAuthStatus;
    } catch {
      return { configured: false, connected: false, user: null };
    }
  },

  async connect(): Promise<{ ok: boolean; error?: string; needsSetup?: boolean }> {
    try {
      const res = await authedFetch('/api/youtube/auth', { method: 'POST' });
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
      window.location.assign(data.authUrl);
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'Backend no disponible en http://localhost:4000 (inicia con npm run server).',
      };
    }
  },

  async logout(): Promise<void> {
    try {
      await authedFetch('/api/youtube/logout', { method: 'POST' });
    } catch {
      /* ignorar */
    }
  },

  async getPlaylists(): Promise<YouTubePlaylistSummary[]> {
    try {
      const res = await authedFetch('/api/youtube/playlists');
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubePlaylistSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getPlaylistTracks(playlistId: string): Promise<Track[]> {
    try {
      const res = await authedFetch(
        `/api/youtube/playlists/${encodeURIComponent(playlistId)}/items`
      );
      if (!res.ok) return [];
      const data = (await res.json()) as { tracks?: Track[] };
      return Array.isArray(data.tracks) ? data.tracks : [];
    } catch {
      return [];
    }
  },

  async getArtists(): Promise<YouTubeArtistSummary[]> {
    try {
      const res = await authedFetch('/api/youtube/artists');
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubeArtistSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async searchAlbums(query = ''): Promise<YouTubeAlbumSummary[]> {
    const base = getBackendUrl();
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`${base}/api/youtube/albums/search${qs}`);
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubeAlbumSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getAlbumTracks(browseId: string, title: string): Promise<Track[]> {
    const base = getBackendUrl();
    try {
      const qs = new URLSearchParams({
        section: 'charts',
        id: `album_${browseId}`,
        browseId,
        title,
      });
      const res = await fetch(`${base}/api/youtube/discover?${qs.toString()}`);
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

  async searchArtists(query: string): Promise<YouTubeArtistSummary[]> {
    const q = query.trim();
    if (q.length < 2) return [];
    const base = getBackendUrl();
    try {
      const res = await fetch(`${base}/api/youtube/artists/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubeArtistSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getArtistTopTracks(browseId: string, artistName: string): Promise<Track[]> {
    const base = getBackendUrl();
    try {
      const res = await fetch(
        `${base}/api/youtube/artist/${encodeURIComponent(browseId)}?name=${encodeURIComponent(artistName)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          return data.tracks.map((t) => ({ ...t, addedAt: t.addedAt || Date.now() }));
        }
      }
    } catch {
      /* fallback a búsqueda */
    }
    return this.getArtistTracks(artistName);
  },

  async getArtistTracks(artistName: string): Promise<Track[]> {
    const base = getBackendUrl();
    const q = `${artistName} official music`.trim();
    if (!q) return [];
    try {
      const res = await fetch(`${base}/api/youtube/search?q=${encodeURIComponent(q)}`);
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
    const base = getBackendUrl();
    const query = `${track.artist || ''} ${track.title || ''} audio`.trim();
    if (!query) return null;
    try {
      const res = await fetch(`${base}/api/youtube/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) return null;
      type SearchHit = {
        id?: string;
        videoId?: string;
        title?: string;
        artist?: string;
        channelTitle?: string;
        thumbnail?: string;
      };
      const data = (await res.json()) as {
        items?: SearchHit[];
        results?: SearchHit[];
      };
      const first = (data.results || data.items || [])[0];
      const videoId = first?.videoId || first?.id || '';
      if (!videoId) return null;
      return {
        videoId,
        title: track.title || first?.title || 'Pista',
        artist: track.artist || first?.artist || first?.channelTitle || 'YouTube',
        thumbnail: first?.thumbnail,
      };
    } catch {
      return null;
    }
  },
};
