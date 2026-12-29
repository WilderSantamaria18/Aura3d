const YT_TV_PAGE_URL = 'https://www.youtube.com/tv';
const YT_TV_USER_AGENT =
  'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)';
const YT_TV_TOKEN_URL = 'https://www.youtube.com/o/oauth2/token';
const YT_TV_DEVICE_GRANT = 'http://oauth.net/grant_type/device/1.0';

let cachedClient = null;

async function getTvClient() {
  if (cachedClient && Date.now() - cachedClient.fetchedAt < 6 * 60 * 60 * 1000) {
    return cachedClient;
  }
  const pageRes = await fetch(YT_TV_PAGE_URL, { headers: { 'User-Agent': YT_TV_USER_AGENT } });
  if (!pageRes.ok) throw new Error(`YouTube TV page HTTP ${pageRes.status}`);
  const tvHtml = await pageRes.text();
  const baseMatch = tvHtml.match(/\/s\/_\/kabuki\/_\/js\/[^'"\\]+?m=base/);
  if (!baseMatch) throw new Error('No se encontró el script base de YouTube TV');
  const baseUrl = new URL(baseMatch[0], YT_TV_PAGE_URL).toString();
  const jsRes = await fetch(baseUrl, { headers: { 'User-Agent': YT_TV_USER_AGENT } });
  if (!jsRes.ok) throw new Error(`YouTube TV base script HTTP ${jsRes.status}`);
  const baseJs = await jsRes.text();
  const credMatch = baseJs.match(/clientId:"([^"]+)",[^"]*?:"([^"]+)"/);
  if (!credMatch || !credMatch[1] || !credMatch[2]) {
    throw new Error('No se encontraron las credenciales OAuth de YouTube TV');
  }
  cachedClient = { clientId: credMatch[1], clientSecret: credMatch[2], fetchedAt: Date.now() };
  return cachedClient;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const remoteBackend = process.env.AURA_BACKEND_URL || process.env.BACKEND_URL;
  if (remoteBackend) {
    try {
      const cleanUrl = remoteBackend.replace(/\/+$/, '');
      const r = await fetch(`${cleanUrl}/api/youtube/tv-auth/poll`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
        },
        body: JSON.stringify(req.body || {}),
      });
      const data = await r.json().catch(() => ({}));
      return res.status(r.status).json(data);
    } catch {
      return res.status(502).json({ status: 'pending' });
    }
  }

  const deviceCode = String(req.body?.device_code || req.body?.sessionId || '').trim();
  if (!deviceCode) {
    return res.status(400).json({ status: 'expired', error: 'device_code requerido.' });
  }

  try {
    const client = await getTvClient();
    const tokenRes = await fetch(YT_TV_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_TV_USER_AGENT },
      body: JSON.stringify({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code: deviceCode,
        grant_type: YT_TV_DEVICE_GRANT,
      }),
    });
    const body = await tokenRes.json().catch(() => ({}));
    if (body.error === 'authorization_pending') {
      return res.status(200).json({ status: 'pending' });
    }
    if (body.error === 'slow_down') {
      return res.status(200).json({ status: 'pending', interval: 10, intervalMs: 10000 });
    }
    if (!tokenRes.ok || !body.access_token) {
      return res.status(200).json({ status: 'failed', error: body.error || 'Autorización rechazada.' });
    }
    const expiresIn = Number(body.expires_in || 3600);
    return res.status(200).json({
      status: 'granted',
      connected: true,
      authMode: 'tv-device',
      access_token: body.access_token,
      refresh_token: body.refresh_token || '',
      expires_in: expiresIn,
      expiresAt: Date.now() + expiresIn * 1000,
    });
  } catch (err) {
    return res.status(200).json({ status: 'pending', detail: String(err?.message || '') });
  }
}
