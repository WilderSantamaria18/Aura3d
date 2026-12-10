# Auralis Auth Worker (Cloudflare Workers · 100 % Gratis)

Micro-servidor OAuth 2.0 gratuito (**100,000 peticiones/día**, **0 ms cold start**, sin tarjeta de crédito) para que cualquier usuario de **Aura3D Studio Desktop (`.exe`)** pueda iniciar sesión con **Spotify** y **YouTube** sin incluir ningún Client Secret en el instalador.

## Despliegue en 3 minutos

```bash
cd cloudflare-auth-worker
npx wrangler login
npx wrangler secret put SPOTIFY_CLIENT_ID
npx wrangler secret put SPOTIFY_CLIENT_SECRET
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler deploy
```

Al terminar te dará una URL gratuita tipo:
`https://auralis-auth-worker.<tu-subdominio>.workers.dev`

### Redirect URIs a añadir una sola vez
- **Spotify Developer Dashboard**: `https://auralis-auth-worker.<tu-subdominio>.workers.dev/callback/spotify`
- **Google Cloud Console (OAuth Web Client)**: `https://auralis-auth-worker.<tu-subdominio>.workers.dev/callback/youtube`
