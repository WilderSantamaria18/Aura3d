/**
 * server/routes/youtubeStreamProxy.js — Proxy HTTP Range/206 estricto para streams
 * de audio/video de YouTube (googlevideo.com) con rotación de clientes InnerTube.
 *
 * Previene `PipelineStatus::PIPELINE_ERROR_READ: FFmpegDemuxer: data source error`:
 *  1. Reenvía cabeceras HTTP `Range` y responde con `200`/`206`, `Content-Type`,
 *     `Content-Length`, `Content-Range`, `Accept-Ranges: bytes` y `no-transform`.
 *  2. Nunca comprime (`gzip`/`br`) ni muta bytes binarios.
 *  3. Jamás hace pipe de respuestas `403`, `404`, `410` o `Content-Type` no multimedia (HTML/JSON).
 *  4. Usa exactamente el `User-Agent` del cliente InnerTube que generó la URL y rota en cascada
 *     `IOS` → `ANDROID_VR` → `TVHTML5` → `WEB_REMIX` invalidando la caché al fallar.
 */

export const INNERTUBE_FALLBACK_ORDER = Object.freeze([
  'IOS',
  'ANDROID_VR',
  'TVHTML5',
  'WEB_REMIX',
]);

/**
 * Construye la cabecera `Range` para `googlevideo.com`.
 * - Si el cliente envía un rango explícito acotado (`bytes=start-end`), lo respeta (acotando
 *   bloques abiertos `bytes=start-` a `chunkBytes` para evitar rechazos HTTP 403).
 * - Si el cliente no envía `Range`, solicita `bytes=0-<chunk>` (o `bytes=0-` si `chunkBytes <= 0`).
 */
export function buildUpstreamRangeHeader(
  rawRange,
  contentLength = 0,
  chunkBytes = 1572864
) {
  let start = 0;
  let end = -1;
  const trimmed = typeof rawRange === 'string' ? rawRange.trim() : '';

  if (trimmed) {
    const suffix = /^bytes=-(\d+)$/i.exec(trimmed);
    if (suffix && contentLength > 0) {
      start = Math.max(0, contentLength - Number.parseInt(suffix[1], 10));
      end = contentLength - 1;
    } else {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(trimmed);
      if (m) {
        start = Math.max(0, Number.parseInt(m[1], 10) || 0);
        if (m[2]) end = Number.parseInt(m[2], 10);
      }
    }
  } else if (chunkBytes <= 0) {
    return 'bytes=0-';
  }

  const maxEnd = chunkBytes > 0 ? start + chunkBytes - 1 : -1;
  let targetEnd;
  if (end >= start) {
    targetEnd = maxEnd >= start ? Math.min(end, maxEnd) : end;
  } else if (maxEnd >= start) {
    targetEnd = maxEnd;
  } else {
    targetEnd = -1;
  }

  if (contentLength > 0) {
    if (start >= contentLength) start = Math.max(0, contentLength - 1);
    targetEnd =
      targetEnd >= 0 ? Math.min(targetEnd, contentLength - 1) : contentLength - 1;
  }

  if (targetEnd >= start) {
    return `bytes=${start}-${targetEnd}`;
  }
  return `bytes=${start}-`;
}

/**
 * Valida que la respuesta upstream de `googlevideo.com` sea realmente un stream binario
 * reproducible por FFmpeg/Chromium antes de hacer pipe.
 */
export function isValidMediaUpstreamResponse(upRes, expectedKind = 'audio') {
  if (!upRes) return false;
  if (upRes.status !== 200 && upRes.status !== 206) return false;
  if (!upRes.body) return false;

  const rawType = String(upRes.headers?.get?.('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (!rawType) return true;

  if (expectedKind === 'video') {
    return rawType.startsWith('video/');
  }
  // Para audio aceptamos `audio/*` y contenedores muxed `video/mp4` / `video/webm`.
  return rawType.startsWith('audio/') || rawType.startsWith('video/');
}

/**
 * Construye las cabeceras de respuesta HTTP del proxy sin compresión ni transformaciones.
 */
export function buildProxyResponseHeaders(
  upRes,
  fallbackMimeType = 'audio/mp4',
  extraHeaders = {}
) {
  const rawType = String(upRes?.headers?.get?.('content-type') || '').trim();
  const baseType = rawType.split(';')[0].trim().toLowerCase();
  const contentType =
    baseType.startsWith('audio/') || baseType.startsWith('video/')
      ? rawType
      : fallbackMimeType;

  const headers = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store, no-transform',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range, Accept',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Content-Type': contentType,
    ...extraHeaders,
  };

  const cl = upRes?.headers?.get?.('content-length');
  const cr = upRes?.headers?.get?.('content-range');
  if (cl) headers['Content-Length'] = cl;
  if (cr) headers['Content-Range'] = cr;
  return headers;
}

/**
 * Obtiene un stream válido desde InnerTube + googlevideo.com rotando automáticamente
 * entre clientes (`IOS` → `ANDROID_VR` → `TVHTML5` → `WEB_REMIX`) ante `403`, `404`, `410`
 * o respuestas HTML/no-multimedia (sin hacer pipe jamás de respuestas inválidas).
 */
export async function fetchYouTubeStreamWithRotation({
  videoId,
  expectedKind = 'audio',
  clientRange = '',
  forceRefresh = false,
  resolveStream,
  invalidateCache,
  fetchImpl = fetch,
  signal,
  chunkBytes = 1048576,
  maxAttempts = INNERTUBE_FALLBACK_ORDER.length,
  extraHeaders = {},
}) {
  const failedClients = new Set();

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx += 1) {
    if (signal?.aborted) {
      return { ok: false, aborted: true, status: 0, clientName: '' };
    }

    const needRefresh = forceRefresh || attemptIdx > 0;
    const resolved = await resolveStream(videoId, needRefresh, failedClients);
    if (!resolved?.url) {
      return { ok: false, aborted: false, status: 404, clientName: '' };
    }

    const clientName = resolved.clientName || '';
    const rangeHeader = buildUpstreamRangeHeader(
      clientRange,
      Number(resolved.contentLength || 0) || 0,
      chunkBytes
    );
    const upstreamHeaders = {
      'User-Agent': resolved.ua,
      'Accept-Encoding': 'identity',
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    };

    let upRes;
    try {
      upRes = await fetchImpl(resolved.url, {
        headers: upstreamHeaders,
        signal,
      });
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        return { ok: false, aborted: true, status: 0, clientName };
      }
      if (clientName) failedClients.add(clientName);
      invalidateCache?.(videoId);
      continue;
    }

    if (isValidMediaUpstreamResponse(upRes, expectedKind)) {
      const fallbackMime = expectedKind === 'video' ? 'video/mp4' : 'audio/mp4';
      return {
        ok: true,
        aborted: false,
        status: upRes.status,
        headers: buildProxyResponseHeaders(
          upRes,
          resolved.mimeType || fallbackMime,
          extraHeaders
        ),
        body: upRes.body,
        resolved,
        clientName,
      };
    }

    // Rechazar respuesta inválida (403/404/410 o HTML/JSON) antes de hacer pipe
    try {
      void upRes?.body?.cancel?.();
    } catch {
      /* ignorar */
    }
    if (clientName) failedClients.add(clientName);
    invalidateCache?.(videoId);
  }

  return { ok: false, aborted: false, status: 503, clientName: '' };
}
