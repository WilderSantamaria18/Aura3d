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
  /^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([a-zA-Z0-9_-]{11})\/(?:default|mqdefault|hqdefault)\.jpg(?:\?.*)?$/i;

export const DEFAULT_COVER_SIZE = 720;

export function upgradeCoverUrl(url?: string | null, size = DEFAULT_COVER_SIZE): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  const safeSize = Math.max(120, Math.min(1200, Math.round(size)));

  const guc = trimmed.match(GOOGLE_USER_CONTENT_RE);
  if (guc) {
    return `${guc[1]}=w${safeSize}-h${safeSize}-p-l90-rj`;
  }

  const gg = trimmed.match(GGPHT_SIZE_RE);
  if (gg) {
    return `${gg[1]}=s${safeSize}`;
  }

  // `sddefault.jpg` (640x480) existe garantizado en todos los vídeos (a diferencia de maxresdefault que da 404)
  const yt = trimmed.match(YTIMG_LOW_RE);
  if (yt) {
    return `https://i.ytimg.com/vi/${yt[1]}/sddefault.jpg`;
  }

  return trimmed;
}
