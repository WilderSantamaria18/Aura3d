import { resolveBackendBaseUrl } from './desktopBridge';
import type { Track } from '../types/audio';

export interface ImportedAppleMusicPlaylist {
  playlist: {
    id: string;
    kind: 'playlist' | 'album';
    title: string;
    owner: string;
    coverUrl: string;
    total: number;
  };
  tracks: Track[];
}

/**
 * Importa una playlist o álbum público de Apple Music (`https://music.apple.com/...`)
 * sin requerir clave de Apple Developer ni login de Apple ID (100 % gratuito y seguro).
 */
export async function importAppleMusicUrl(url: string): Promise<{
  data: ImportedAppleMusicPlaylist | null;
  error: string | null;
}> {
  const cleaned = url.trim();
  if (!cleaned) {
    return { data: null, error: 'Pega un enlace público de Apple Music.' };
  }
  const base = resolveBackendBaseUrl();
  try {
    const res = await fetch(`${base}/api/apple-music/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: cleaned }),
    });
    const body = (await res.json().catch(() => ({}))) as Partial<ImportedAppleMusicPlaylist> & {
      error?: string;
    };
    if (!res.ok || !body.playlist || !Array.isArray(body.tracks) || body.tracks.length === 0) {
      return {
        data: null,
        error: body.error || 'No se pudo importar esa playlist de Apple Music. Verifica que sea pública.',
      };
    }
    return {
      data: {
        playlist: body.playlist,
        tracks: body.tracks,
      },
      error: null,
    };
  } catch {
    return {
      data: null,
      error: 'No se pudo conectar con el servidor local para importar de Apple Music.',
    };
  }
}
