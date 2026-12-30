import crypto from 'node:crypto';
import zlib from 'node:zlib';

/**
 * perfMiddleware — Compresión gzip asíncrona (libuv threadpool, sin bloquear el event loop)
 * + ETag débil con 304 Not Modified para endpoints JSON de catálogo/letras (Fase 17).
 */
export function createJsonPerfMiddleware() {
  return (req, res, next) => {
    if (
      req.path.includes('/stream') ||
      req.path.includes('video-stream') ||
      req.path.includes('/socket.io')
    ) {
      return next();
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const supportsGzip = /\bgzip\b/i.test(acceptEncoding);
    const isGet = req.method === 'GET';
    const originalJson = res.json.bind(res);

    res.json = (body) => {
      try {
        const payload = JSON.stringify(body);
        const buf = Buffer.from(payload, 'utf8');

        // ETag ligero para GET >= 1 KB (evita re-enviar catálogos/artistas/álbumes idénticos)
        if (isGet && buf.length >= 1024) {
          const hash = crypto.createHash('sha1').update(buf).digest('base64url').slice(0, 14);
          const etag = `W/"${buf.length}-${hash}"`;
          res.setHeader('ETag', etag);
          if (req.headers['if-none-match'] === etag) {
            return res.status(304).end();
          }
        }

        if (!supportsGzip || buf.length < 1024) {
          return originalJson(body);
        }

        // Compresión gzip asíncrona (nivel 4: ~2× más rápida que nivel 5 con casi igual ratio)
        zlib.gzip(buf, { level: 4 }, (err, compressed) => {
          if (err || res.headersSent) {
            if (!res.headersSent) originalJson(body);
            return;
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(compressed.length));
          res.send(compressed);
        });
        return res;
      } catch {
        return originalJson(body);
      }
    };

    return next();
  };
}
