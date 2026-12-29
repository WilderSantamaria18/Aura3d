/**
 * coverUrlUpgrade — Reescritura HD universal de portadas YouTube / Google (inspirado en Square Thumbnails.kt).
 *
 * YouTube Music y Google sirven miniaturas pequeñas (=w60-h60, =w120-h120, hqdefault.jpg 480x360)
 * pensadas para filas pequeñas que se ven borrosas al ampliarlas en el reproductor o Cover Flow.
 * Reescribir el tamaño en la propia URL entrega portadas nítidas sin peticiones extra.
 */

const GOOGLE_USER_CONTENT_RE =
  /^(https:\/\/(?:lh3|yt3)\.googleusercontent\.com\/.*?)(?:=w\d+-h\d+.*|=s\d+.*)$/i;
const GGPHT_SIZE_RE =
  /^(https:\/\/yt3\.ggpht\.com\/.*?)(?:=s\d+.*|=w\d+-h\d+.*)$/i;
const YTIMG_LOW_RE =
  /^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([a-zA-Z0-9_-]{11})\/(?:default|mqdefault|hqdefault|sddefault|hq720|maxresdefault)\.jpg(?:\?.*)?$/i;
const MZSTATIC_SIZE_RE =
  /^(https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/.*?\/)\d+x\d+([a-z0-9_-]*\.(?:jpg|jpeg|webp|png))(\?.*)?$/i;

export interface ArtworkImageCandidate {
  url?: string | null;
  width?: number | null;
  height?: number | null;
}

export interface ArtworkTrackInput {
  coverUrl?: string | null;
  ytMusicCoverUrl?: string | null;
  youtubeId?: string | null;
  sourceType?: string | null;
  spotifyUri?: string | null;
  album?: string | { name?: string; images?: ArtworkImageCandidate[] } | null;
  images?: ArtworkImageCandidate[] | null;
}

export interface ResolvedHighResArtwork {
  url: string;
  fallbackUrls: string[];
  isSquareMaster: boolean;
  isSpotify: boolean;
  isLetterboxed: boolean;
}

const YT_MUSIC_SQUARE_HOST_RE = /^https:\/\/(?:lh3|yt3)\.googleusercontent\.com\//i;
const GGPHT_HOST_RE = /^https:\/\/yt3\.ggpht\.com\//i;
const SPOTIFY_CDN_HOST_RE = /^https:\/\/i\.scdn\.co\//i;

/**
 * Selecciona siempre la imagen de mayor resolución de Spotify (`640×640`),
 * nunca `300×300` ni `64×64` si existe una más grande. Si no trae dimensiones, toma `images[0]`.
 */
export function pickHighestResSpotifyImage(
  images?: ArtworkImageCandidate[] | null
): string {
  if (!Array.isArray(images) || images.length === 0) return '';
  const valid = images.filter(
    (img): img is { url: string; width?: number | null; height?: number | null } =>
      Boolean(img && typeof img.url === 'string' && img.url.trim())
  );
  if (valid.length === 0) return '';
  const hasDimensions = valid.some(
    (img) => (typeof img.width === 'number' && img.width > 0) || (typeof img.height === 'number' && img.height > 0)
  );
  if (!hasDimensions) return valid[0].url.trim();
  const sorted = [...valid].sort((a, b) => {
    const aMax = Math.max(Number(a.width || 0), Number(a.height || 0));
    const bMax = Math.max(Number(b.width || 0), Number(b.height || 0));
    return bMax - aMax;
  });
  return sorted[0].url.trim();
}

export const DEFAULT_COVER_SIZE = 1200;

/**
 * Solicita el tamaño exacto para miniaturas pequeñas (filas de 44-56px, tarjetas de 180-240px)
 * evitando descargar y decodificar portadas de 1200x1200 en RAM.
 */
export function optimizeThumbnailUrl(url?: string | null, size = 128): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;

  const safeSize = Math.max(64, Math.min(600, Math.round(size)));

  const guc = trimmed.match(GOOGLE_USER_CONTENT_RE);
  if (guc) {
    return `${guc[1]}=w${safeSize}-h${safeSize}-p-l85-rj`;
  }

  const gg = trimmed.match(GGPHT_SIZE_RE);
  if (gg) {
    return `${gg[1]}=s${safeSize}`;
  }

  const yt = trimmed.match(YTIMG_LOW_RE);
  if (yt) {
    return safeSize <= 240
      ? `https://i.ytimg.com/vi/${yt[1]}/mqdefault.jpg`
      : `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`;
  }

  const mz = trimmed.match(MZSTATIC_SIZE_RE);
  if (mz) {
    return `${mz[1]}${safeSize}x${safeSize}${mz[2]}${mz[3] || ''}`;
  }

  return trimmed;
}

export function upgradeCoverUrl(url?: string | null, size = DEFAULT_COVER_SIZE): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  const safeSize = Math.max(120, Math.min(1400, Math.round(size)));

  const guc = trimmed.match(GOOGLE_USER_CONTENT_RE);
  if (guc) {
    return `${guc[1]}=w${safeSize}-h${safeSize}-l90-rj`;
  }

  const gg = trimmed.match(GGPHT_SIZE_RE);
  if (gg) {
    return `${gg[1]}=s${safeSize}`;
  }

  const mz = trimmed.match(MZSTATIC_SIZE_RE);
  if (mz) {
    return `${mz[1]}${safeSize}x${safeSize}${mz[2]}${mz[3] || ''}`;
  }

  // Alta resolución real para portadas grandes: maxresdefault -> sddefault -> hqdefault (cascada automática en onError)
  const yt = trimmed.match(YTIMG_LOW_RE);
  if (yt) {
    if (safeSize <= 320) return `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`;
    if (safeSize < 600) return `https://i.ytimg.com/vi/${yt[1]}/sddefault.jpg`;
    return `https://i.ytimg.com/vi/${yt[1]}/maxresdefault.jpg`;
  }

  return trimmed;
}

/**
 * Devuelve la siguiente URL de respaldo HD cuando una portada falla o devuelve el placeholder 120×90:
 * `maxresdefault.jpg` → `sddefault.jpg` → `hq720.jpg` → `hqdefault.jpg` → `mqdefault.jpg`.
 */
export function getFallbackCoverUrl(failedSrc?: string | null, youtubeId?: string | null): string | null {
  const src = (failedSrc || '').trim();
  const isLocalProxy =
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/api\//i.test(src) ||
    src.startsWith('/api/');
  const vidFromSrc =
    src.match(/\/vi\/([a-zA-Z0-9_-]{11})\//)?.[1] ||
    src.match(/[?&](?:v|videoId|id)=([a-zA-Z0-9_-]{11})(?:&|$)/)?.[1] ||
    (youtubeId ? youtubeId.replace(/^yt_/, '').trim() : '');

  if (vidFromSrc && vidFromSrc.length === 11) {
    if (isLocalProxy) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/hqdefault.jpg`;
    }
    if (src.includes('/maxresdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/sddefault.jpg`;
    }
    if (src.includes('/sddefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/hq720.jpg`;
    }
    if (src.includes('/hq720.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/hqdefault.jpg`;
    }
    if (!src.includes('/hqdefault.jpg') && !src.includes('/mqdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/hqdefault.jpg`;
    }
    if (!src.includes('/mqdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/mqdefault.jpg`;
    }
  }
  return null;
}

/**
 * Resuelve siempre la portada de máxima resolución disponible para una pista:
 * - Spotify: `album.images` de mayor resolución (`640×640`), nunca `300×300`/`64×64`.
 * - YT Music (`lh3.googleusercontent.com` / `yt3.ggpht.com`): carátula cuadrada 1:1 a `=w1200-h1200-l90-rj` / `=s1200`.
 * - YouTube estándar (`i.ytimg.com`): prioriza `maxresdefault.jpg` con cascada `sddefault → hq720 → hqdefault`.
 */
export function resolveHighResArtwork(
  track?: ArtworkTrackInput | null,
  options?: { size?: number; fallbackCoverUrl?: string | null }
): ResolvedHighResArtwork {
  if (!track) {
    const fb = options?.fallbackCoverUrl ? upgradeCoverUrl(options.fallbackCoverUrl, options.size) : '';
    return {
      url: fb,
      fallbackUrls: [],
      isSquareMaster: false,
      isSpotify: false,
      isLetterboxed: isLetterboxedYouTubeCover(fb),
    };
  }

  const size = options?.size ?? DEFAULT_COVER_SIZE;
  const rawCover = (track.coverUrl || options?.fallbackCoverUrl || '').trim();
  const ytMusicCandidate = (track.ytMusicCoverUrl || '').trim();
  const albumImages =
    track.album && typeof track.album === 'object' && Array.isArray(track.album.images)
      ? track.album.images
      : Array.isArray(track.images)
        ? track.images
        : null;

  const isSpotify =
    track.sourceType === 'spotify' ||
    Boolean(track.spotifyUri) ||
    SPOTIFY_CDN_HOST_RE.test(rawCover);

  // 1) Spotify: siempre la mayor resolución (640×640)
  if (isSpotify) {
    const bestSpotify = pickHighestResSpotifyImage(albumImages) || rawCover;
    return {
      url: bestSpotify,
      fallbackUrls: [],
      isSquareMaster: true,
      isSpotify: true,
      isLetterboxed: false,
    };
  }

  // 2) YT Music 1:1: siempre preferida sobre i.ytimg.com si está disponible
  const squareSource =
    YT_MUSIC_SQUARE_HOST_RE.test(ytMusicCandidate) || GGPHT_HOST_RE.test(ytMusicCandidate)
      ? ytMusicCandidate
      : YT_MUSIC_SQUARE_HOST_RE.test(rawCover) || GGPHT_HOST_RE.test(rawCover)
        ? rawCover
        : '';

  if (squareSource) {
    const upgraded = upgradeCoverUrl(squareSource, size);
    return {
      url: upgraded,
      fallbackUrls: track.youtubeId
        ? [`https://i.ytimg.com/vi/${track.youtubeId.replace(/^yt_/, '')}/maxresdefault.jpg`]
        : [],
      isSquareMaster: true,
      isSpotify: false,
      isLetterboxed: false,
    };
  }

  // 3) YouTube estándar: maxresdefault.jpg -> sddefault.jpg -> hq720.jpg -> hqdefault.jpg
  const vidFromCover = rawCover.match(/\/vi\/([a-zA-Z0-9_-]{11})\//)?.[1] || '';
  const cleanVid = (track.youtubeId || '').replace(/^yt_/, '').trim() || vidFromCover;
  if (cleanVid && cleanVid.length === 11 && (!rawCover || YTIMG_LOW_RE.test(rawCover))) {
    return {
      url: `https://i.ytimg.com/vi/${cleanVid}/maxresdefault.jpg`,
      fallbackUrls: [
        `https://i.ytimg.com/vi/${cleanVid}/sddefault.jpg`,
        `https://i.ytimg.com/vi/${cleanVid}/hq720.jpg`,
        `https://i.ytimg.com/vi/${cleanVid}/hqdefault.jpg`,
      ],
      isSquareMaster: false,
      isSpotify: false,
      isLetterboxed: false,
    };
  }

  const upgraded = rawCover ? upgradeCoverUrl(rawCover, size) : '';
  return {
    url: upgraded,
    fallbackUrls: [],
    isSquareMaster: false,
    isSpotify: false,
    isLetterboxed: isLetterboxedYouTubeCover(upgraded),
  };
}

/**
 * Detecta miniaturas 4:3 de YouTube (`hqdefault.jpg` 480×360, `sddefault.jpg` 640×480, `0.jpg`, `default.jpg`)
 * que contienen franjas negras horizontales arriba y abajo (~12.5 % cada una) para recortarlas limpiamente.
 */
export function isLetterboxedYouTubeCover(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/[a-zA-Z0-9_-]{11}\/(?:hqdefault|sddefault|0|default)\.jpg(?:\?.*)?$/i.test(
    url.trim()
  );
}

/**
 * YouTube devuelve una imagen gris de exactamente 120×90 cuando `maxresdefault.jpg` no existe.
 */
export function isYouTubePlaceholderDimensions(naturalWidth: number, naturalHeight: number): boolean {
  return naturalWidth === 120 && naturalHeight === 90;
}
