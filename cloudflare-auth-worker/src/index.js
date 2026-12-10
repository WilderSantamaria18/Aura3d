/**
 * Auralis Free OAuth Broker — Cloudflare Workers (100,000 req/día gratis · 0 ms cold start)
 *
 * Mantiene `SPOTIFY_CLIENT_SECRET` y `GOOGLE_CLIENT_SECRET` 100 % fuera del instalador `.exe`
 * de escritorio, intercambiando códigos OAuth 2.0 y redirigiendo el callback a `aura3d://auth`.
 *
 * Secretos en Cloudflare (`npx wrangler secret put ...`):
 *   - SPOTIFY_CLIENT_ID
 *   - SPOTIFY_CLIENT_SECRET
 *   - GOOGLE_CLIENT_ID
 *   - GOOGLE_CLIENT_SECRET
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function redirectHtml(deepLinkUrl, provider) {
  const safeHref = deepLinkUrl.replace(/"/g, '&quot;');
  return new Response(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Auralis Auth</title>
<meta http-equiv="refresh" content="0;url=${safeHref}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05070e;color:#fff;font-family:system-ui,sans-serif;text-align:center}a{display:inline-block;margin-top:16px;padding:10px 22px;border-radius:999px;background:#fff;color:#05080f;font-weight:700;text-decoration:none}</style>
</head><body><div><h2>Conectado con ${provider}</h2><p>Volviendo a Aura3D Studio…</p><a href="${safeHref}">Abrir Aura3D Studio</a></div>
<script>window.location.href=${JSON.stringify(deepLinkUrl)};</script></body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/health') {
      return json({
        ok: true,
        service: 'auralis-auth-worker',
        spotifyConfigured: Boolean(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET),
        youtubeConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      });
    }

    // Client IDs públicos (nunca secretos) para que el .exe funcione con cero .env local
    if (pathname === '/config') {
      return json({
        spotifyClientId: env.SPOTIFY_CLIENT_ID || '',
        googleClientId: env.GOOGLE_CLIENT_ID || '',
      });
    }

    // Callbacks OAuth → Deep Link `aura3d://auth?provider=...&code=...&state=...`
    if (pathname === '/callback/spotify' || pathname === '/callback/youtube') {
      const provider = pathname.endsWith('/spotify') ? 'spotify' : 'youtube';
      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      const error = url.searchParams.get('error') || '';
      const params = new URLSearchParams({ provider });
      if (code) params.set('code', code);
      if (state) params.set('state', state);
      if (error) params.set('error', error);
      return redirectHtml(`aura3d://auth?${params.toString()}`, provider === 'spotify' ? 'Spotify' : 'YouTube');
    }

    // Spotify Token Exchange (PKCE + Secret seguro en Worker)
    if (pathname === '/spotify/exchange' && request.method === 'POST') {
      if (!env.SPOTIFY_CLIENT_ID) return json({ error: 'SPOTIFY_CLIENT_ID no configurado' }, 503);
      const body = await request.json().catch(() => ({}));
      const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(body.code || ''),
        redirect_uri: String(body.redirect_uri || `${url.origin}/callback/spotify`),
        client_id: env.SPOTIFY_CLIENT_ID,
      });
      if (body.code_verifier) params.set('code_verifier', String(body.code_verifier));
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      if (env.SPOTIFY_CLIENT_SECRET) {
        headers.Authorization = `Basic ${btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`)}`;
      }
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers,
        body: params.toString(),
      });
      return json(await r.json(), r.status);
    }

    // Spotify Token Refresh
    if (pathname === '/spotify/refresh' && request.method === 'POST') {
      if (!env.SPOTIFY_CLIENT_ID) return json({ error: 'SPOTIFY_CLIENT_ID no configurado' }, 503);
      const body = await request.json().catch(() => ({}));
      const params = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: String(body.refresh_token || ''),
        client_id: env.SPOTIFY_CLIENT_ID,
      });
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
      if (env.SPOTIFY_CLIENT_SECRET) {
        headers.Authorization = `Basic ${btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`)}`;
      }
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers,
        body: params.toString(),
      });
      return json(await r.json(), r.status);
    }

    // YouTube / Google Token Exchange
    if (pathname === '/youtube/exchange' && request.method === 'POST') {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return json({ error: 'GOOGLE_CLIENT_ID/SECRET no configurados' }, 503);
      }
      const body = await request.json().catch(() => ({}));
      const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(body.code || ''),
        redirect_uri: String(body.redirect_uri || `${url.origin}/callback/youtube`),
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
      });
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      return json(await r.json(), r.status);
    }

    // YouTube / Google Token Refresh
    if (pathname === '/youtube/refresh' && request.method === 'POST') {
      if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
        return json({ error: 'GOOGLE_CLIENT_ID/SECRET no configurados' }, 503);
      }
      const body = await request.json().catch(() => ({}));
      const params = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: String(body.refresh_token || ''),
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
      });
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      return json(await r.json(), r.status);
    }

    return json({ error: 'Ruta no encontrada' }, 404);
  },
};
