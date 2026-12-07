/**
 * youtubeAuthService — Cliente gratuito para Google/YouTube OAuth 2.0 y
 * carga de playlists personales de YouTube / YouTube Music.
 */
import type { Track } from '../types/audio';

function getBackendUrl(): string {
  return (
    (import.meta.env.VITE_BACKEND_URL as string | undefined) ||
    (typeof window !== 'undefined'
      ? `${window.location.protocol}//${window.location.hostname || 'localhost'}:4000`
      : 'http://localhost:4000')
  );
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

async function ensureBackendSessionCookie(): Promise<void> {
  const base = getBackendUrl();
  try {
    await fetch(`${base}/api/auth/session`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    /* ignorar si ya existe */
  }
}

export const youtubeAuthService = {
  async getStatus(): Promise<YouTubeAuthStatus> {
    const base = getBackendUrl();
    try {
      let res = await fetch(`${base}/api/youtube/auth/status`, { credentials: 'include' });
      if (res.status === 401) {
        await ensureBackendSessionCookie();
        res = await fetch(`${base}/api/youtube/auth/status`, { credentials: 'include' });
      }
      if (!res.ok) return { configured: false, connected: false, user: null };
      return (await res.json()) as YouTubeAuthStatus;
    } catch {
      return { configured: false, connected: false, user: null };
    }
  },

  async connect(): Promise<{ ok: boolean; error?: string; needsSetup?: boolean }> {
    const base = getBackendUrl();
    try {
      await ensureBackendSessionCookie();
      const res = await fetch(`${base}/api/youtube/auth`, {
        method: 'POST',
        credentials: 'include',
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
    const base = getBackendUrl();
    try {
      await fetch(`${base}/api/youtube/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      /* ignorar */
    }
  },

  async getPlaylists(): Promise<YouTubePlaylistSummary[]> {
    const base = getBackendUrl();
    try {
      const res = await fetch(`${base}/api/youtube/playlists`, { credentials: 'include' });
      if (!res.ok) return [];
      const data = (await res.json()) as { items?: YouTubePlaylistSummary[] };
      return Array.isArray(data.items) ? data.items : [];
    } catch {
      return [];
    }
  },

  async getPlaylistTracks(playlistId: string): Promise<Track[]> {
    const base = getBackendUrl();
    try {
      const res = await fetch(
        `${base}/api/youtube/playlists/${encodeURIComponent(playlistId)}/items`,
        { credentials: 'include' }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as { tracks?: Track[] };
      return Array.isArray(data.tracks) ? data.tracks : [];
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
