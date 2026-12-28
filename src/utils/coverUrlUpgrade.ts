/**
 * coverUrlUpgrade — Reescritura HD universal de portadas YouTube / Google (inspirado en Square Thumbnails.kt).
 *
 * YouTube Music y Google sirven miniaturas pequeñas (=w60-h60, =w120-h120, hqdefault.jpg 480x360)
 * pensadas para filas pequeñas que se ven borrosas al ampliarlas en el reproductor o Cover Flow.
 * Reescribir el tamaño en la propia URL entrega portadas nítidas sin peticiones extra.
 */

const GOOGLE_USER_CONTENT_RE =
  /^(https:\/\/(?:lh3|yt3)\.googleusercontent\.com\/.*?)=w\d+-h\d+.*$/i;
const GGPHT_SIZE_RE = /^(https:\/\/yt3\.ggpht\.com\/.*?)=s\d+.*$/i;
const YTIMG_LOW_RE =
  /^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([a-zA-Z0-9_-]{11})\/(?:default|mqdefault|hqdefault|sddefault|maxresdefault)\.jpg(?:\?.*)?$/i;
const MZSTATIC_SIZE_RE =
  /^(https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/.*?\/)\d+x\d+([a-z0-9_-]*\.(?:jpg|jpeg|webp|png))(\?.*)?$/i;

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
    return `${guc[1]}=w${safeSize}-h${safeSize}-p-l95-rj`;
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
 * Devuelve una URL de respaldo confiable cuando una portada falla (404 en sddefault o bloqueo en lh3).
 */
export function getFallbackCoverUrl(failedSrc?: string | null, youtubeId?: string | null): string | null {
  const src = (failedSrc || '').trim();
  const vidFromSrc =
    src.match(/\/vi\/([a-zA-Z0-9_-]{11})\//)?.[1] ||
    (youtubeId ? youtubeId.replace(/^yt_/, '').trim() : '');

  if (vidFromSrc && vidFromSrc.length === 11) {
    if (src.includes('/maxresdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/sddefault.jpg`;
    }
    if (!src.includes('/hqdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/hqdefault.jpg`;
    }
    if (!src.includes('/mqdefault.jpg')) {
      return `https://i.ytimg.com/vi/${vidFromSrc}/mqdefault.jpg`;
    }
  }
  return null;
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
