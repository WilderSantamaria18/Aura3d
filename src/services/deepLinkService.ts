/**
 * deepLinkService.ts — Resolución unificada de enlaces directos Spotify y YouTube/YouTube Music.
 *
 * Inspirado en los deep links de Lelonio/Square:
 *  - Soporta `open.spotify.com/{track|album|playlist|artist}/<id>` y URIs `spotify:...`
 *  - Soporta `youtube.com/watch?v=`, `music.youtube.com/watch?v=`, `youtu.be/`, `/shorts/` y `list=`
 *  - Lee parámetros de arranque en URL (`?open=...`, `?v=...`, `?spotify_uri=...`)
 */

export type ParsedDeepLink =
  | { source: 'youtube'; kind: 'video'; id: string }
  | { source: 'youtube'; kind: 'playlist'; id: string }
  | { source: 'spotify'; kind: 'track' | 'album' | 'playlist' | 'artist'; id: string; uri: string };

const YT_VIDEO_RE =
  /(?:(?:music\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
const YT_LIST_RE = /[?&]list=([a-zA-Z0-9_-]{10,})/;
const SPOTIFY_RE =
  /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist|artist)\/|spotify:(track|album|playlist|artist):)([a-zA-Z0-9]{22})/;

export function parseMediaDeepLink(raw: string): ParsedDeepLink | null {
  const input = (raw || '').trim();
  if (!input) return null;
  if (!/^https?:\/\//i.test(input) && !input.startsWith('spotify:')) return null;

  const sp = input.match(SPOTIFY_RE);
  if (sp) {
    const kind = (sp[1] || sp[2]) as 'track' | 'album' | 'playlist' | 'artist';
    const id = sp[3];
    return { source: 'spotify', kind, id, uri: `spotify:${kind}:${id}` };
  }

  const ytVideo = input.match(YT_VIDEO_RE);
  if (ytVideo?.[1]) {
    return { source: 'youtube', kind: 'video', id: ytVideo[1] };
  }

  const ytList = input.match(YT_LIST_RE);
  if (ytList?.[1]) {
    return { source: 'youtube', kind: 'playlist', id: ytList[1] };
  }

  return null;
}

export function readPendingDeepLinkFromLocation(search: string = typeof window !== 'undefined' ? window.location.search : ''): ParsedDeepLink | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const openParam = params.get('open') || params.get('url');
  if (openParam) {
    const parsed = parseMediaDeepLink(openParam);
    if (parsed) return parsed;
  }
  const ytParam = params.get('v');
  if (ytParam && /^[a-zA-Z0-9_-]{11}$/.test(ytParam)) {
    return { source: 'youtube', kind: 'video', id: ytParam };
  }
  const spUri = params.get('spotify_uri');
  if (spUri) {
    return parseMediaDeepLink(spUri);
  }
  return null;
}
