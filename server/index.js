import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ytdl from '@distube/ytdl-core';
import wallpapersRouter from './routes/wallpapers.js';
import lyricsRouter, { pruneLyricsCaches } from './routes/lyricsRoutes.js';
import canvasRouter, { pruneCanvasCaches } from './routes/canvasRoutes.js';
import { createMochySearchRouter } from './routes/mochySearchRoutes.js';
import { createRemoteControlController } from './routes/remoteControlRoutes.js';
import { createJsonPerfMiddleware } from './middleware/perfMiddleware.js';
import {
  buildUpstreamRangeHeader,
  fetchYouTubeStreamWithRotation,
  selectPreferredAudioFormat,
  selectPreferredVideoFormat,
} from './routes/youtubeStreamProxy.js';
import {
  supportedAudioMime,
  resolveYtDlpBinaryName,
} from './utils/mochyStreamUtils.js';
import {
  normalizeSongSig,
  normalizeArtistKey,
  buildGenreDiscoveryTracks,
  diversifyYouTubeRadioTracks,
} from './utils/recommendationAlgorithm.js';

const execFileAsync = promisify(execFile);

// Manejadores globales anti-caída: evitan que un error asíncrono no capturado cierre :4000
if (!globalThis.__auraProcessErrorHandlersInstalled) {
  globalThis.__auraProcessErrorHandlersInstalled = true;
  process.on('unhandledRejection', (reason) => {
    console.error(
      '[Auralis Backend] Unhandled Promise Rejection:',
      reason instanceof Error ? reason.stack || reason.message : reason
    );
  });
  process.on('uncaughtException', (err) => {
    console.error('[Auralis Backend] Uncaught Exception:', err?.stack || err);
  });
}

// Native .env support for Node.js 20.12+ / 24+
if (typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    try {
      process.loadEnvFile('.env.example');
    } catch {
      // Ignore if neither is present
    }
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// En modo app de escritorio Electron, AURA_DATA_DIR y AURA_CACHE_DIR apuntan a `%APPDATA%/Aura3D`
// para que tokens, usuarios y caché sobrevivan intactos entre actualizaciones OTA.
const DATA_DIR = process.env.AURA_DATA_DIR
  ? path.resolve(process.env.AURA_DATA_DIR)
  : path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SPOTIFY_TOKENS_FILE = path.join(DATA_DIR, 'spotify_tokens.json');

// High-speed native audio caching directories
const CACHE_ROOT = process.env.AURA_CACHE_DIR
  ? path.resolve(process.env.AURA_CACHE_DIR)
  : path.resolve(__dirname, '..', '.cache');
const YTDLP_BIN = path.join(CACHE_ROOT, 'bin', resolveYtDlpBinaryName());
const AUDIO_CACHE_DIR = path.join(CACHE_ROOT, 'audio');
let ytDlpBootstrapPromise = null;
async function ensureYtDlpBinary() {
  if (fs.existsSync(YTDLP_BIN)) return true;
  if (ytDlpBootstrapPromise) return ytDlpBootstrapPromise;
  ytDlpBootstrapPromise = (async () => {
    try {
      const binDir = path.dirname(YTDLP_BIN);
      if (!fs.existsSync(binDir)) fs.mkdirSync(binDir, { recursive: true });
      const assetName = process.platform === 'win32' ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
      const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`;
      console.log(`[yt-dlp] Binario ausente en ${YTDLP_BIN}; descargando ${assetName}...`);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 90000);
      try {
        const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': 'Aura3D-Studio' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1_000_000) throw new Error(`Binario incompleto (${buf.length} bytes)`);
        const tmpPath = `${YTDLP_BIN}.tmp`;
        fs.writeFileSync(tmpPath, buf);
        if (process.platform !== 'win32') {
          try { fs.chmodSync(tmpPath, 0o755); } catch {}
        }
        fs.renameSync(tmpPath, YTDLP_BIN);
        console.log(`[yt-dlp] Binario listo en ${YTDLP_BIN} (${Math.round(buf.length / 1024 / 1024)} MB).`);
        return true;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      console.warn("[yt-dlp] No se pudo descargar yt-dlp automaticamente:", err?.message || err);
      return false;
    } finally {
      ytDlpBootstrapPromise = null;
    }
  })();
  return ytDlpBootstrapPromise;
}
void ensureYtDlpBinary();

if (!fs.existsSync(AUDIO_CACHE_DIR)) {
  fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
}

const PORT = process.env.PORT || 4000;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_DESKTOP_APP = process.env.AURA_DESKTOP_APP === '1';

/**
 * Fetch con AbortController y timeout automático (evita sockets colgados en Spotify/YouTube).
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const outerSignal = options?.signal;
  const onOuterAbort = () => ctrl.abort();
  if (outerSignal) {
    if (outerSignal.aborted) ctrl.abort();
    else outerSignal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
  }
}

try {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
} catch {
  /* ignorar si solo lectura */
}

// ── 1. Secure JWT Secret Handling ──────────────────────────────────────────
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (IS_DESKTOP_APP) {
    // App de escritorio: generar/persistir secreto local único por equipo dentro de %APPDATA%
    const secretFile = path.join(DATA_DIR, '.jwt_secret');
    try {
      if (fs.existsSync(secretFile)) {
        JWT_SECRET = fs.readFileSync(secretFile, 'utf8').trim();
      }
      if (!JWT_SECRET) {
        JWT_SECRET = crypto.randomBytes(32).toString('hex');
        fs.writeFileSync(secretFile, JWT_SECRET, { encoding: 'utf8', mode: 0o600 });
      }
    } catch {
      JWT_SECRET = crypto.randomBytes(32).toString('hex');
    }
  } else if (IS_PROD) {
    console.error('[FATAL SECURITY ERROR] La variable de entorno JWT_SECRET es obligatoria en producción.');
    process.exit(1);
  } else {
    JWT_SECRET = 'aura3d_dev_fallback_jwt_secret_2026';
    console.log('[Info] Usando clave JWT de desarrollo persistente.');
  }
}

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json());

// Compresión gzip asíncrona (libuv) + ETag 304 para respuestas JSON de catálogo/letras (Fase 17)
app.use(createJsonPerfMiddleware());

app.use('/api/wallpapers', wallpapersRouter);

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

// Control remoto LAN estilo Mochy (`/remote` + `/api/remote/*` + Socket.IO)
const remoteControl = createRemoteControlController(io, PORT);
app.use('/api/remote', remoteControl.router);
app.get('/remote', remoteControl.pageHandler);

// Proxy ligero de scrobbling (ListenBrainz) para evitar CORS en navegador/Electron
app.post('/api/integrations/scrobble', async (req, res) => {
  try {
    const { provider, token, track, listenType } = req.body || {};
    if (provider !== 'listenbrainz' || !token || !track?.title || !track?.artist) {
      return res.status(400).json({ ok: false, error: 'Datos de scrobble incompletos' });
    }
    const type = listenType === 'playing_now' ? 'playing_now' : 'single';
    const listen = {
      track_metadata: {
        artist_name: String(track.artist),
        track_name: String(track.title),
        ...(track.album ? { release_name: String(track.album) } : {}),
      },
      ...(type === 'single' ? { listened_at: Math.floor(Date.now() / 1000) } : {}),
    };
    const resp = await fetchWithTimeout(
      'https://api.listenbrainz.org/1/submit-listens',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Token ${String(token).trim()}`,
        },
        body: JSON.stringify({ listen_type: type, payload: [listen] }),
      },
      6000
    );
    return res.status(resp.ok ? 200 : resp.status).json({ ok: resp.ok });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Error de red' });
  }
});

// ── 2. In-Memory Database with Safe Disk Persistence ──────────────────────
const usersDb = new Map(); // email/id -> userRecord

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (err) {
    console.warn('[Storage] No se pudo crear directorio de datos:', err.message);
  }
}

function saveUsersToDisk() {
  try {
    const list = Array.from(usersDb.values());
    fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Storage] Error al guardar usuarios en disco:', err.message);
  }
}

function loadUsersFromDisk() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      const content = fs.readFileSync(USERS_FILE, 'utf-8');
      const list = JSON.parse(content);
      if (Array.isArray(list)) {
        list.forEach((u) => {
          if (u && u.email) {
            usersDb.set(u.email, u);
          }
        });
        console.log(`[Storage] ${usersDb.size} usuarios cargados desde disco.`);
      }
    }
  } catch (err) {
    console.warn('[Storage] Error al leer usuarios desde disco:', err.message);
  }
}

// Initialize users from disk
loadUsersFromDisk();

// Bootstrap superadmin if none exists
const adminEmail = (process.env.ADMIN_EMAIL || 'admin@auralis.app').toLowerCase().trim();
const adminPassword = process.env.ADMIN_PASSWORD || (IS_PROD ? null : 'AuraAdmin#2026!');

if (!usersDb.has(adminEmail) && adminPassword) {
  const defaultAdminHash = bcrypt.hashSync(adminPassword, 12);
  const initialAdmin = {
    id: 'usr_admin_01',
    username: 'admin',
    email: adminEmail,
    passwordHash: defaultAdminHash,
    role: 'superadmin',
    genres: ['Electrónica / EDM', 'Synthwave'],
    isActive: true,
    createdAt: new Date().toISOString(),
    lastLogin: new Date().toISOString(),
  };
  usersDb.set(adminEmail, initialAdmin);
  saveUsersToDisk();
  console.log(`[Seguridad] Superadmin inicializado para: ${adminEmail}`);
}

// Active connected client sessions: socketId -> Session Data
const activeUsers = new Map(); // userId -> socketId
const activeSessions = new Map(); // socketId -> Session Data

// Session history & stats
const sessionHistory = [];
const songPlayCounts = new Map();
const genreCounts = new Map();

// Seed initial representative demo stats
const INITIAL_DEMO_SONGS = [
  { title: 'Neon Horizon', artist: 'Cyber Wave', count: 48 },
  { title: 'Quantum Drift', artist: 'Aura Collective', count: 35 },
  { title: 'Solar Pulse', artist: 'Lucid Dreams', count: 29 },
  { title: 'Midnight Echoes', artist: 'Synth Vibe', count: 22 },
  { title: 'Bass Resonance', artist: 'Hyper Bass', count: 18 },
];
INITIAL_DEMO_SONGS.forEach((s) => songPlayCounts.set(`${s.title} - ${s.artist}`, s.count));

const INITIAL_GENRES = {
  'Electrónica / EDM': 45,
  'Hip-Hop / Trap': 28,
  'Pop / Moderno': 32,
  'Rock / Metal': 18,
  'Reggaeton / Urbano': 22,
  'Clásica / Acústica': 12,
  'Ambient / Chill': 15,
};
Object.entries(INITIAL_GENRES).forEach(([g, c]) => genreCounts.set(g, c));

// ── 3. Real Client Telemetry Storage ───────────────────────────────────────
let latestClientMetrics = {
  fps: 60,
  latencyMs: 16,
  audioProcessingTimeMs: 0.15,
  gpuName: 'WebGL2 Hardware Renderer',
  performanceMode: 'high',
  lastReportTime: Date.now(),
};

// ── 4. Rate Limiting Middlewares (In-Memory Sliding Window) ────────────────
const loginAttempts = new Map(); // ip -> { count, resetTime }
const globalRequestCounts = new Map(); // ip -> { count, resetTime }

const globalRateLimit = (req, res, next) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  // Exonerar entorno de desarrollo y conexiones locales loopback
  if (!IS_PROD || ip === '127.0.0.1' || ip === '::1' || ip.includes('127.0.0.1') || ip === 'localhost') {
    return next();
  }

  const now = Date.now();
  const windowMs = 60 * 1000; // 1 min
  const maxRequests = 300;

  const record = globalRequestCounts.get(ip) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count++;
  }
  globalRequestCounts.set(ip, record);

  if (record.count > maxRequests) {
    return res.status(429).json({ error: 'Demasiadas peticiones. Intenta de nuevo en un minuto.' });
  }
  next();
};

const loginRateLimit = (req, res, next) => {
  const ip = req.ip || req.connection?.remoteAddress || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 mins
  const maxAttempts = 10;

  const record = loginAttempts.get(ip) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count++;
  }
  loginAttempts.set(ip, record);

  if (record.count > maxAttempts) {
    return res.status(429).json({
      error: 'Demasiados intentos fallidos de inicio de sesión. Bloqueado temporalmente por 15 minutos.',
    });
  }
  next();
};

app.use(globalRateLimit);

// ── 5. Helper: Compute Live Dashboard Metrics ──────────────────────────────
function computeDashboardMetrics() {
  const sessions = Array.from(activeSessions.values());
  const activeUsersCount = Math.max(activeUsers.size, sessions.length);

  let camerasActiveCount = 0;
  let totalScore = 0;

  sessions.forEach((s) => {
    if (s.hasCamera) camerasActiveCount++;
    totalScore += s.score || 0;
  });

  const averageScore = sessions.length > 0 ? Math.round(totalScore / sessions.length) : 72;

  // Top 5 Songs
  const topSongs = Array.from(songPlayCounts.entries())
    .map(([key, count]) => {
      const [title, artist] = key.split(' - ');
      return { _id: title || key, title: title || key, artist: artist || 'Desconocido', count };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // Genre Distribution
  const totalGenreHits = Array.from(genreCounts.values()).reduce((a, b) => a + b, 0) || 1;
  const genreDistribution = Array.from(genreCounts.entries()).map(([genre, count]) => ({
    _id: genre,
    genre,
    count,
    percentage: Math.round((count / totalGenreHits) * 100),
  }));

  return {
    totalUsers: usersDb.size + activeUsersCount,
    activeUsersCount,
    activeNow: activeUsersCount,
    camerasActiveCount,
    averageScore,
    totalSessionsCount: songPlayCounts.size + sessionHistory.length + sessions.length,
    topSongs,
    genreDistribution,
    activeUsersList: sessions,
    recentSessions: sessionHistory.slice(0, 50),
    timestamp: new Date().toISOString(),
  };
}

// ── 6. Authentication & Authorization Middlewares ──────────────────────────
const authMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado. Token no proporcionado.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
};

const adminMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No autorizado. Token no proporcionado.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;

    if (decoded.role !== 'admin' && decoded.role !== 'superadmin') {
      return res.status(403).json({ error: 'Acceso denegado. Se requiere rol de administrador.' });
    }

    next();
  } catch {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
};

// Validation helpers
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ── 7. REST API Routes ─────────────────────────────────────────────────────

// Health Check
app.get(['/api/health', '/health'], (req, res) => {
  const mem = process.memoryUsage();
  res.json({
    status: 'online',
    activeSessions: activeSessions.size,
    activeUsers: activeUsers.size,
    uptimeSec: Math.round(process.uptime()),
    memory: {
      rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
    },
    timestamp: new Date().toISOString(),
  });
});

// In-memory cache & queue for YouTube processing
const ytInfoCache = new Map();
// El caché de metadatos caduca y está acotado: antes crecía sin límite durante toda la sesión.
const YT_INFO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const YT_INFO_CACHE_LIMIT = 500;
const YT_SEARCH_CACHE_LIMIT = 200;

function readInfoCache(videoId) {
  const entry = ytInfoCache.get(videoId);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > YT_INFO_CACHE_TTL_MS) {
    ytInfoCache.delete(videoId);
    return null;
  }
  return entry.info;
}

function writeInfoCache(videoId, info) {
  if (ytInfoCache.size >= YT_INFO_CACHE_LIMIT) {
    const oldest = ytInfoCache.keys().next().value;
    if (oldest !== undefined) ytInfoCache.delete(oldest);
  }
  ytInfoCache.set(videoId, { info, savedAt: Date.now() });
}

const ytSearchCache = new Map();
const ytDownloadQueue = new Map();

/**
 * yt-dlp resiliente: runtime JS explícito (Node), sin auto-actualización implícita y
 * actualización controlada (con lock y cooldown) cuando el binario está obsoleto (HTTP 403).
 */
function ytDlpCommonArgs() {
  const args = ['--no-update'];
  if (process.execPath) args.push('--js-runtimes', `node:${process.execPath}`);
  return args;
}

function ytDlpEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  // Si el servidor corre dentro de Electron, process.execPath es electron.exe: actúa como Node.
  if (process.versions?.electron) env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}

let ytDlpUpdatePromise = null;
let ytDlpLastUpdateAt = 0;
const YTDLP_UPDATE_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function maybeUpdateYtDlp(reason = '') {
  if (ytDlpUpdatePromise) return ytDlpUpdatePromise;
  if (!fs.existsSync(YTDLP_BIN)) return Promise.resolve(false);
  if (Date.now() - ytDlpLastUpdateAt < YTDLP_UPDATE_COOLDOWN_MS) return Promise.resolve(false);
  ytDlpLastUpdateAt = Date.now();
  console.log(`[yt-dlp] Actualizando binario obsoleto (${reason || 'manual'})...`);
  ytDlpUpdatePromise = execFileAsync(YTDLP_BIN, ['-U'], { timeout: 90000, env: ytDlpEnv() })
    .then(({ stdout }) => {
      console.log('[yt-dlp] update:', String(stdout || '').trim().split(/\r?\n/).pop());
      return true;
    })
    .catch((err) => {
      console.warn('[yt-dlp] No se pudo actualizar:', err?.message || err);
      return false;
    })
    .finally(() => {
      ytDlpUpdatePromise = null;
    });
  return ytDlpUpdatePromise;
}

/** Parsea un header Range (incluye `bytes=-N` y `bytes=N-`) contra un tamaño conocido. */
function parseByteRange(rawRange, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(rawRange || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number.parseInt(m[2], 10);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : Math.min(Number.parseInt(m[2], 10), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || start > end) return { invalid: true };
  return { start, end };
}

/** Presupuesto total de una búsqueda: mejor responder rápido que esperar a yt-dlp. */
const YT_SEARCH_BUDGET_MS = 9000;
const YT_SEARCH_CACHE_TTL_MS = 30 * 60 * 1000;

function readSearchCache(key) {
  const entry = ytSearchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > YT_SEARCH_CACHE_TTL_MS) {
    ytSearchCache.delete(key);
    return null;
  }
  return entry.results;
}

function writeSearchCache(key, results) {
  if (ytSearchCache.size >= YT_SEARCH_CACHE_LIMIT) {
    const oldest = ytSearchCache.keys().next().value;
    if (oldest !== undefined) ytSearchCache.delete(oldest);
  }
  ytSearchCache.set(key, { results, savedAt: Date.now() });
}

// ── Fast YouTube Search Helper ─────────────────────────────────────────────
function parseDurationText(str) {
  if (!str) return 0;
  const parts = str.toString().trim().split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function extractTextFromRuns(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (typeof node.content === 'string') return node.content;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || '').join('');
  return '';
}

function collectYouTubePlaylists(node, out, seen) {
  if (!node || typeof node !== 'object' || out.length >= 12) return;
  if (Array.isArray(node)) {
    for (const item of node) collectYouTubePlaylists(item, out, seen);
    return;
  }

  // Formato clásico: playlistRenderer
  const pr = node.playlistRenderer;
  if (pr && pr.playlistId && !seen.has(pr.playlistId)) {
    seen.add(pr.playlistId);
    const title = extractTextFromRuns(pr.title) || 'Playlist de YouTube';
    const artist =
      extractTextFromRuns(pr.shortBylineText) ||
      extractTextFromRuns(pr.longBylineText) ||
      'YouTube';
    const countRaw = pr.videoCount || extractTextFromRuns(pr.videoCountText) || '';
    const countNum = String(countRaw).replace(/[^\d]/g, '');
    const thumb =
      pr.thumbnails?.[0]?.thumbnails?.slice(-1)[0]?.url ||
      pr.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
      '';
    out.push({
      id: pr.playlistId,
      type: 'playlist',
      title,
      artist,
      duration: 0,
      videoCount: countNum ? `${countNum} pistas` : 'Playlist',
      thumbnail: thumb,
      url: `https://www.youtube.com/playlist?list=${pr.playlistId}`,
    });
    return;
  }

  // Formato nuevo de YouTube (2024-2026): lockupViewModel
  const lv = node.lockupViewModel;
  if (lv && lv.contentType === 'LOCKUP_CONTENT_TYPE_PLAYLIST' && lv.contentId && !seen.has(lv.contentId)) {
    seen.add(lv.contentId);
    const meta = lv.metadata?.lockupMetadataViewModel;
    const title = extractTextFromRuns(meta?.title) || 'Playlist de YouTube';
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const artist =
      extractTextFromRuns(rows?.[0]?.metadataParts?.[0]?.text) || 'YouTube';
    const thumbSources =
      lv.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.image?.sources ||
      lv.contentImage?.thumbnailViewModel?.image?.sources ||
      [];
    const thumb = thumbSources.slice(-1)[0]?.url || '';
    const badgeText =
      lv.contentImage?.collectionThumbnailViewModel?.primaryThumbnail?.thumbnailViewModel?.overlays
        ?.flatMap((o) => o.thumbnailOverlayBadgeViewModel?.thumbnailBadges || [])
        ?.map((b) => b.thumbnailBadgeViewModel?.text || '')
        ?.find(Boolean) || '';
    const countNum = String(badgeText).replace(/[^\d]/g, '');
    out.push({
      id: lv.contentId,
      type: 'playlist',
      title,
      artist,
      duration: 0,
      videoCount: countNum ? `${countNum} pistas` : badgeText || 'Playlist',
      thumbnail: thumb,
      url: `https://www.youtube.com/playlist?list=${lv.contentId}`,
    });
    return;
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectYouTubePlaylists(val, out, seen);
      if (out.length >= 12) break;
    }
  }
}

async function searchYouTubePlaylistsDirect(query) {
  // sp=EgIQAw== filtra exclusivamente Playlists en YouTube
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAw%3D%3D`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
      },
    });
    clearTimeout(timeoutId);
    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = ({.*?});<\/script>/);
    if (!match || !match[1]) return [];
    const parsed = JSON.parse(match[1]);
    const out = [];
    collectYouTubePlaylists(
      parsed.contents?.twoColumnSearchResultsRenderer?.primaryContents,
      out,
      new Set()
    );
    return out;
  } catch (e) {
    clearTimeout(timeoutId);
    console.debug('[YouTube Playlist Scrape skipped]:', e.message);
    return [];
  }
}

async function fetchPublicYouTubePlaylistTracks(playlistId) {
  const cleanId = (playlistId || '').toString().trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) return null;

  const tracks = [];
  const seen = new Set();
  let playlistTitle = 'Playlist de YouTube';
  let playlistArtist = 'YouTube';

  const pushVideo = (vr) => {
    if (!vr || !vr.videoId || seen.has(vr.videoId)) return;
    seen.add(vr.videoId);
    const title = extractTextFromRuns(vr.title) || 'Canción de YouTube';
    const artist =
      extractTextFromRuns(vr.shortBylineText) ||
      extractTextFromRuns(vr.longBylineText) ||
      playlistArtist;
    const duration =
      Number(vr.lengthSeconds) || parseDurationText(extractTextFromRuns(vr.lengthText)) || 0;
    const thumbnail =
      vr.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
      `https://img.youtube.com/vi/${vr.videoId}/hqdefault.jpg`;
    tracks.push({
      id: vr.videoId,
      youtubeId: vr.videoId,
      title,
      artist,
      duration,
      thumbnail,
      coverUrl: thumbnail,
    });
  };

  // 1. Innertube /youtubei/v1/browse con VL<playlistId>
  try {
    const browseId = cleanId.startsWith('VL') ? cleanId : `VL${cleanId}`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6500);
    try {
      const r = await fetch('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        },
        body: JSON.stringify({
          browseId,
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20250101.00.00',
              hl: 'es',
              gl: 'US',
            },
          },
        }),
      });
      if (r.ok) {
        const data = await r.json();
        const headerTitle =
          extractTextFromRuns(data?.header?.playlistHeaderRenderer?.title) ||
          data?.metadata?.playlistMetadataRenderer?.title ||
          '';
        if (headerTitle) playlistTitle = headerTitle;
        const owner = extractTextFromRuns(data?.header?.playlistHeaderRenderer?.ownerText);
        if (owner) playlistArtist = owner;

        const walkVideos = (node) => {
          if (!node || typeof node !== 'object' || tracks.length >= 60) return;
          if (Array.isArray(node)) {
            for (const item of node) walkVideos(item);
            return;
          }
          if (node.playlistVideoRenderer) {
            pushVideo(node.playlistVideoRenderer);
            return;
          }
          if (node.playlistPanelVideoRenderer) {
            pushVideo(node.playlistPanelVideoRenderer);
            return;
          }
          for (const v of Object.values(node)) {
            if (v && typeof v === 'object') walkVideos(v);
          }
        };
        walkVideos(data?.contents);
      }
    } finally {
      clearTimeout(t);
    }
  } catch (err) {
    console.debug('[YouTube Playlist Innertube skipped]:', err.message);
  }

  // 2. Fallback con yt-dlp --flat-playlist si Innertube no devolvió pistas
  if (tracks.length === 0 && fs.existsSync(YTDLP_BIN)) {
    try {
      const { stdout } = await execFileAsync(
        YTDLP_BIN,
        [
          '--dump-json',
          '--flat-playlist',
          '--playlist-end',
          '40',
          `https://www.youtube.com/playlist?list=${cleanId}`,
        ],
        { timeout: 10000, env: ytDlpEnv() }
      );
      for (const line of stdout.trim().split(/\r?\n/).filter(Boolean)) {
        try {
          const item = JSON.parse(line);
          if (item?.id && !seen.has(item.id)) {
            seen.add(item.id);
            tracks.push({
              id: item.id,
              youtubeId: item.id,
              title: item.title || 'Canción de YouTube',
              artist: item.uploader || item.channel || playlistArtist,
              duration: Math.round(Number(item.duration) || 0),
              thumbnail:
                item.thumbnail ||
                item.thumbnails?.slice(-1)[0]?.url ||
                `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`,
              coverUrl:
                item.thumbnail ||
                item.thumbnails?.slice(-1)[0]?.url ||
                `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`,
            });
          }
        } catch { }
      }
    } catch { }
  }

  return { id: cleanId, title: playlistTitle, artist: playlistArtist, tracks };
}

async function searchYouTubeDirect(query) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        'Cache-Control': 'no-cache',
      },
    });
    clearTimeout(timeoutId);

    if (!res.ok) return [];
    const html = await res.text();
    const match = html.match(/var ytInitialData = ({.*?});<\/script>/);
    if (!match || !match[1]) return [];

    const parsed = JSON.parse(match[1]);
    const contents =
      parsed.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents?.[0]?.itemSectionRenderer?.contents || [];

    const results = [];
    for (const c of contents) {
      const vr = c.videoRenderer;
      if (vr && vr.videoId && !vr.videoId.startsWith('UC')) {
        const title = vr.title?.runs?.[0]?.text || 'Canción de YouTube';
        const artist =
          vr.ownerText?.runs?.[0]?.text ||
          vr.shortBylineText?.runs?.[0]?.text ||
          'Artista de YouTube';
        const durationSec = parseDurationText(vr.lengthText?.simpleText);
        const thumb =
          vr.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
          `https://img.youtube.com/vi/${vr.videoId}/hqdefault.jpg`;

        results.push({
          id: vr.videoId,
          title,
          artist,
          duration: durationSec,
          thumbnail: thumb,
          url: `https://www.youtube.com/watch?v=${vr.videoId}`,
        });
        if (results.length >= 10) break;
      }
    }
    return results;
  } catch (e) {
    clearTimeout(timeoutId);
    console.debug('[YouTube Direct Scrape skipped]:', e.message);
    return [];
  }
}

// ── YouTube Search Suggestions (InnerTube / Square pattern) ─────────────────
const ytSuggestionsCache = new Map();
const YT_SUGGESTIONS_TTL_MS = 10 * 60 * 1000;

app.get(['/api/youtube/suggestions', '/youtube/suggestions'], async (req, res) => {
  const query = (req.query.q || '').toString().trim();
  if (!query || query.length < 2) {
    return res.json({ suggestions: [] });
  }
  const cacheKey = query.toLowerCase();
  const cached = ytSuggestionsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < YT_SUGGESTIONS_TTL_MS) {
    return res.json({ suggestions: cached.suggestions });
  }

  let suggestions = [];
  // 1. InnerTube YouTube Music suggestions (como Lelonio/Square)
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    try {
      const ytRes = await fetch(
        'https://music.youtube.com/youtubei/v1/music/get_search_suggestions?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
          body: JSON.stringify({
            input: query,
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250101.01.00',
                hl: 'es',
                gl: 'US',
              },
            },
          }),
          signal: ctrl.signal,
        }
      );
      if (ytRes.ok) {
        const data = await ytRes.json();
        const contents = data?.contents?.[0]?.searchSuggestionsSectionRenderer?.contents || [];
        for (const item of contents) {
          const runs = item?.searchSuggestionRenderer?.suggestion?.runs;
          const text = Array.isArray(runs)
            ? runs.map((r) => r?.text || '').join('').trim()
            : item?.searchSuggestionRenderer?.navigationEndpoint?.searchEndpoint?.query || '';
          if (text && !suggestions.includes(text)) {
            suggestions.push(text);
          }
          if (suggestions.length >= 6) break;
        }
      }
    } finally {
      clearTimeout(t);
    }
  } catch {
    /* fallback abajo */
  }

  // 2. Fallback ligero si InnerTube no devolvió sugerencias
  if (suggestions.length === 0) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      try {
        const fbRes = await fetch(
          `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(query)}`,
          { signal: ctrl.signal }
        );
        if (fbRes.ok) {
          const arr = await fbRes.json();
          if (Array.isArray(arr?.[1])) {
            suggestions = arr[1].filter((s) => typeof s === 'string').slice(0, 6);
          }
        }
      } finally {
        clearTimeout(t);
      }
    } catch {
      /* devolver vacío */
    }
  }

  if (ytSuggestionsCache.size >= 150) {
    const oldest = ytSuggestionsCache.keys().next().value;
    if (oldest) ytSuggestionsCache.delete(oldest);
  }
  ytSuggestionsCache.set(cacheKey, { ts: Date.now(), suggestions });
  res.json({ suggestions });
});

// ── Lyrics: AMLL TTML + BetterLyrics TTML + lossless.wtf + NetEase + Live Translation ──
app.use(lyricsRouter);
// ── Portadas Animadas / Canvas estilo Apple Music (`Mochy-Desktop/native/src/canvas.rs`) ──
app.use(canvasRouter);
// ── Buscador completo 1:1 Mochy-Desktop (Canciones, Vídeos, Álbumes, Artistas, Playlists, Sugerencias, Moods) ──
app.use('/api/mochy', createMochySearchRouter());

// ── Descubrimiento real vía YouTube Music InnerTube WEB_REMIX (arquitectura Lelonio/Square) ──
const ytDiscoverCache = new Map();
const YT_DISCOVER_QUERIES = {
  charts: [
    { id: 'top-charts', title: 'Tendencias Globales', subtitle: 'Lo más escuchado ahora en YouTube Music', query: 'top hits music official audio' },
    { id: 'latin-top', title: 'Top Latino & Urbano', subtitle: 'Lo más escuchado en español', query: 'exitos latinos reggaeton official audio' },
    { id: 'new-releases', title: 'Estrenos de la Semana', subtitle: 'Lanzamientos recién salidos', query: 'new music releases this week official audio' },
    { id: 'viral-pop', title: 'Viral Pop & Indie', subtitle: 'Tendencias en streaming', query: 'viral pop indie hits official audio' },
  ],
  moods: [
    { id: 'chill', title: 'Chill & Lo-Fi', subtitle: 'Beats suaves para relajarte', query: 'chill lofi hip hop beats study relax' },
    { id: 'focus', title: 'Deep Focus & Ambient', subtitle: 'Concentración sin distracciones', query: 'deep focus ambient electronic music instrumental' },
    { id: 'workout', title: 'Workout & Energía', subtitle: 'Ritmo alto para entrenar', query: 'workout gym phonk edm hype music' },
    { id: 'party', title: 'Party & Club Mix', subtitle: 'Electrónica y dancefloor', query: 'club dance edm party hits' },
    { id: 'synthwave', title: 'Night Drive Synthwave', subtitle: 'Retrowave y pulso nocturno', query: 'synthwave retrowave night drive music' },
    { id: 'acoustic', title: 'Acústico & Café', subtitle: 'Guitarras y voces íntimas', query: 'acoustic chill indie coffeehouse songs' },
  ],
};

async function ytMusicBrowse(browseId, params) {
  const body = {
    context: {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250317.01.00',
        hl: 'es',
        gl: 'US',
      },
    },
    browseId,
  };
  if (params) body.params = params;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function argbIntToHex(argb) {
  if (typeof argb !== 'number' || !Number.isFinite(argb)) return '';
  const rgb = (argb >>> 0) & 0xffffff;
  return `#${rgb.toString(16).padStart(6, '0')}`;
}

function extractTracksFromInnerTubeBrowse(data, fallbackArtist = '') {
  const tracks = [];
  const seen = new Set();
  const pushTrack = (id, title, artist, duration, thumbnail) => {
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    tracks.push({
      id,
      title,
      artist: artist || fallbackArtist,
      duration: Number.isFinite(duration) ? duration : 0,
      thumbnail: thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    });
  };

  const parseDurationText = (txt) => {
    if (typeof txt !== 'string') return 0;
    const parts = txt.trim().split(':').map((n) => parseInt(n, 10));
    if (parts.some((n) => Number.isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  };

  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 30 || tracks.length >= 25) return;
    if (node.musicResponsiveListItemRenderer) {
      const r = node.musicResponsiveListItemRenderer;
      const vid =
        r.playlistItemData?.videoId ||
        r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
        r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
      const title = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim();
      const artist = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text?.trim() || '';
      const durTxt = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || '';
      const thumb = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '';
      if (vid && title) pushTrack(vid, title, artist, parseDurationText(durTxt), thumb);
      return;
    }
    if (node.musicTwoRowItemRenderer) {
      const r = node.musicTwoRowItemRenderer;
      const vid =
        r.navigationEndpoint?.watchEndpoint?.videoId ||
        r.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
      const title = r.title?.runs?.map((x) => x.text).join('').trim();
      const artist = r.subtitle?.runs?.map((x) => x.text).join('').replace(/•.*$/, '').trim() || '';
      const thumb = r.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '';
      if (vid && title) pushTrack(vid, title, artist, 0, thumb);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
    } else {
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') walk(val, depth + 1);
      }
    }
  };

  walk(data);
  return tracks;
}

function findFirstPlaylistBrowseId(data) {
  let found = null;
  const walk = (node, depth = 0) => {
    if (found || !node || typeof node !== 'object' || depth > 30) return;
    if (node.musicTwoRowItemRenderer) {
      const r = node.musicTwoRowItemRenderer;
      const pid =
        r.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint?.playlistId;
      const bid = r.navigationEndpoint?.browseEndpoint?.browseId;
      if (pid) {
        found = pid.startsWith('VL') ? pid : `VL${pid}`;
        return;
      }
      if (bid && (bid.startsWith('VL') || bid.startsWith('MPREb_'))) {
        found = bid;
        return;
      }
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
    } else {
      for (const val of Object.values(node)) {
        if (val && typeof val === 'object') walk(val, depth + 1);
      }
    }
  };
  walk(data);
  return found;
}

app.get(['/api/youtube/discover', '/youtube/discover'], async (req, res) => {
  const section = req.query.section === 'moods' ? 'moods' : 'charts';
  const categoryId = (req.query.id || '').toString().trim();
  const browseIdParam = (req.query.browseId || '').toString().trim();
  const playlistIdParam = (req.query.playlistId || '').toString().trim();
  const paramsParam = (req.query.params || '').toString().trim();
  const titleParam = (req.query.title || '').toString().trim();
  const defs = YT_DISCOVER_QUERIES[section];

  // 1. Listar categorías reales desde YouTube Music InnerTube (Novedades = Estrenos reales + Charts; Moods = Moods oficiales)
  if (!categoryId) {
    const listCacheKey = `list:${section}`;
    const cachedList = ytDiscoverCache.get(listCacheKey);
    if (cachedList && Date.now() - cachedList.ts < 30 * 60 * 1000) {
      return res.json(cachedList.payload);
    }

    try {
      if (section === 'charts') {
        const nrData = await ytMusicBrowse('FEmusic_new_releases_albums');
        const gridItems =
          nrData?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.gridRenderer?.items || [];

        const realAlbums = gridItems
          .map((it) => it?.musicTwoRowItemRenderer)
          .filter(Boolean)
          .slice(0, 14)
          .map((r, idx) => {
            const title = r.title?.runs?.map((x) => x.text).join('').trim() || '';
            const subtitle = r.subtitle?.runs?.map((x) => x.text).join('').trim() || '';
            const coverUrl = r.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)?.[0]?.url || '';
            const browseId = r.navigationEndpoint?.browseEndpoint?.browseId || '';
            const playlistId =
              r.thumbnailOverlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint?.playlistId || '';
            return {
              id: browseId || playlistId || `nr_${idx}`,
              title,
              subtitle,
              coverUrl,
              browseId,
              playlistId,
              tag: subtitle.toLowerCase().startsWith('single') ? 'SINGLE' : 'ESTRENO',
            };
          })
          .filter((a) => a.title && a.coverUrl);

        const items = [
          {
            id: 'top-charts',
            title: 'Tendencias Globales',
            subtitle: 'Lo más escuchado ahora en YouTube Music',
            coverUrl: '',
            browseId: 'FEmusic_charts',
            params: 'ggMGCgQIgAQ%3D',
            tag: 'TOP CHARTS',
          },
          ...realAlbums,
        ];

        const payload = { section, source: realAlbums.length > 0 ? 'innertube' : 'fallback', items: realAlbums.length > 0 ? items : defs };
        if (realAlbums.length > 0) ytDiscoverCache.set(listCacheKey, { ts: Date.now(), payload });
        return res.json(payload);
      }

      // Moods & Géneros reales de YouTube Music
      const mgData = await ytMusicBrowse('FEmusic_moods_and_genres');
      const grids =
        mgData?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
      const moodButtons = (grids[0]?.gridRenderer?.items || [])
        .map((it) => it?.musicNavigationButtonRenderer)
        .filter(Boolean)
        .slice(0, 14)
        .map((btn, idx) => {
          const title = btn.buttonText?.runs?.map((x) => x.text).join('').trim() || '';
          const browseId = btn.clickCommand?.browseEndpoint?.browseId || 'FEmusic_moods_and_genres_category';
          const params = btn.clickCommand?.browseEndpoint?.params || '';
          const colorHex = argbIntToHex(btn.solid?.leftStripeColor);
          return {
            id: params || `mood_${idx}`,
            title,
            subtitle: 'Selección YouTube Music',
            browseId,
            params,
            colorHex,
            tag: 'MOOD',
          };
        })
        .filter((m) => m.title);

      const payload = { section, source: moodButtons.length > 0 ? 'innertube' : 'fallback', items: moodButtons.length > 0 ? moodButtons : defs };
      if (moodButtons.length > 0) ytDiscoverCache.set(listCacheKey, { ts: Date.now(), payload });
      return res.json(payload);
    } catch {
      return res.json({ section, source: 'fallback', items: defs });
    }
  }

  // 2. Obtener pistas reales de la categoría / estreno / mood seleccionado
  const cacheKey = `tracks:${section}:${categoryId}:${browseIdParam}:${playlistIdParam}:${paramsParam}`;
  const cached = ytDiscoverCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    let videos = [];

    if (categoryId === 'top-charts' || browseIdParam === 'FEmusic_charts') {
      const chartsData = await ytMusicBrowse('FEmusic_charts', paramsParam || 'ggMGCgQIgAQ%3D');
      videos = extractTracksFromInnerTubeBrowse(chartsData, 'YouTube Music');
    } else if (browseIdParam === 'FEmusic_moods_and_genres_category' && paramsParam) {
      const moodData = await ytMusicBrowse(browseIdParam, paramsParam);
      videos = extractTracksFromInnerTubeBrowse(moodData, titleParam);
      if (videos.length === 0) {
        const plBrowseId = findFirstPlaylistBrowseId(moodData);
        if (plBrowseId) {
          const plData = await ytMusicBrowse(plBrowseId);
          videos = extractTracksFromInnerTubeBrowse(plData, titleParam);
        }
      }
    } else if (browseIdParam || playlistIdParam) {
      const targetBrowse = browseIdParam || (playlistIdParam.startsWith('VL') ? playlistIdParam : `VL${playlistIdParam}`);
      const albumData = await ytMusicBrowse(targetBrowse);
      videos = extractTracksFromInnerTubeBrowse(albumData, titleParam);
      if (videos.length === 0 && playlistIdParam) {
        const plData = await ytMusicBrowse(playlistIdParam.startsWith('VL') ? playlistIdParam : `VL${playlistIdParam}`);
        videos = extractTracksFromInnerTubeBrowse(plData, titleParam);
      }
    }

    // Respaldo garantizado con búsqueda directa si InnerTube devolvió vacío
    if (videos.length === 0) {
      const chosen = defs.find((d) => d.id === categoryId) || defs[0];
      const fallbackQuery = titleParam ? `${titleParam} official audio` : chosen.query;
      const rawList = await searchYouTubeDirect(fallbackQuery);
      videos = (Array.isArray(rawList) ? rawList : []).slice(0, 12).map((v) => ({
        id: v.id,
        title: v.title,
        artist: v.artist || titleParam || chosen.title,
        duration: v.duration || 0,
        thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      }));
    }

    const payload = { section, id: categoryId, tracks: videos.slice(0, 18) };
    if (videos.length > 0) {
      ytDiscoverCache.set(cacheKey, { ts: Date.now(), payload });
    }
    return res.json(payload);
  } catch {
    return res.json({ section, id: categoryId, tracks: [] });
  }
});

// ── Filtro anti-mixes basura de YouTube (estilo Liner / YouTube Music) ──────
const JUNK_MIX_RE =
  /\b(1\s*hour|2\s*hours?|3\s*hours?|full\s+album|dj\s+set|megamix|non[- ]?stop|compilation|best\s+of\s+\d{4}|lo-?fi\s+mix|study\s+mix|chill\s+mix|playlist\s+mix|mix\s+\d{4}|enganchado|sesion\s+en\s+vivo)\b/i;

function isCleanMusicTrack(title, durationSec = 0) {
  const t = String(title || '').trim();
  if (!t) return false;
  if (Number.isFinite(durationSec) && durationSec > 600) return false;
  if (JUNK_MIX_RE.test(t)) return false;
  return true;
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── Catálogo de Inicio Limpio (Álbumes reales + Top Canciones + Artistas) ───
const homeCatalogCache = new Map();

app.get(['/api/music/home-catalog', '/music/home-catalog'], async (req, res) => {
  const country = ((req.query.country || 'us').toString().trim().toLowerCase().slice(0, 2)) || 'us';
  const cacheKey = `home_v1_${country}`;
  const cached = homeCatalogCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 25 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const [rssAlbums, rssSongs, ytChartsData] = await Promise.all([
      fetchJsonWithTimeout(
        `https://rss.applemarketingtools.com/api/v2/${country}/music/most-played/20/albums.json`,
        4500
      ),
      fetchJsonWithTimeout(
        `https://rss.applemarketingtools.com/api/v2/${country}/music/most-played/24/songs.json`,
        4500
      ),
      ytMusicBrowse('FEmusic_charts', 'ggMGCgQIgAQ%3D').catch(() => null),
    ]);

    // 1. Álbumes destacados reales (Apple Music Top Albums)
    const rawAlbums = Array.isArray(rssAlbums?.feed?.results) ? rssAlbums.feed.results : [];
    const seenAlb = new Set();
    const featuredAlbums = [];
    for (const a of rawAlbums) {
      const collectionId = String(a?.id || '').trim();
      const title = String(a?.name || '').trim();
      const artist = String(a?.artistName || '').trim();
      if (!title || !artist || seenAlb.has(title.toLowerCase())) continue;
      seenAlb.add(title.toLowerCase());
      const coverUrl = String(a?.artworkUrl100 || '').replace(/\d+x\d+bb/i, '600x600bb');
      const year = typeof a?.releaseDate === 'string' ? a.releaseDate.slice(0, 4) : '';
      featuredAlbums.push({
        id: collectionId ? `it_${collectionId}` : `alb_${featuredAlbums.length}`,
        collectionId,
        title,
        artist,
        year,
        explicit: a?.contentAdvisoryRating === 'Explicit',
        coverUrl,
      });
      if (featuredAlbums.length >= 16) break;
    }

    // 2. Canciones top reales (Apple Music Top Songs + YouTube Music Charts filtrados)
    const ytChartTracks = extractTracksFromInnerTubeBrowse(ytChartsData, '').filter((t) =>
      isCleanMusicTrack(t.title, t.duration)
    );
    const ytByKey = new Map();
    for (const t of ytChartTracks) {
      const k = `${t.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
      if (k && !ytByKey.has(k)) ytByKey.set(k, t);
    }

    const rawSongs = Array.isArray(rssSongs?.feed?.results) ? rssSongs.feed.results : [];
    const seenSongs = new Set();
    const topSongs = [];

    for (const s of rawSongs) {
      const title = String(s?.name || '').trim();
      const artist = String(s?.artistName || '').trim();
      if (!title || !artist || !isCleanMusicTrack(title, 0)) continue;
      const dedupKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;
      if (seenSongs.has(dedupKey)) continue;
      seenSongs.add(dedupKey);
      const normTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const ytMatch = ytByKey.get(normTitle);
      const coverUrl = String(s?.artworkUrl100 || '').replace(/\d+x\d+bb/i, '500x500bb');
      topSongs.push({
        id: ytMatch?.id ? `yt_${ytMatch.id}` : `its_${s.id || topSongs.length}`,
        youtubeId: ytMatch?.id || '',
        title,
        artist,
        duration: ytMatch?.duration || 0,
        explicit: s?.contentAdvisoryRating === 'Explicit',
        coverUrl,
      });
    }

    // Completar con YouTube Music Charts limpios si faltan canciones
    for (const t of ytChartTracks) {
      if (topSongs.length >= 24) break;
      const dedupKey = `${(t.artist || '').toLowerCase()}::${t.title.toLowerCase()}`;
      if (seenSongs.has(dedupKey)) continue;
      seenSongs.add(dedupKey);
      topSongs.push({
        id: `yt_${t.id}`,
        youtubeId: t.id,
        title: t.title,
        artist: t.artist || 'YouTube Music',
        duration: t.duration || 0,
        explicit: false,
        coverUrl: t.thumbnail,
      });
    }

    // 3. Artistas destacados únicos (sin repetir)
    const seenArt = new Set();
    const featuredArtists = [];
    for (const item of [...featuredAlbums, ...topSongs]) {
      const primary = String(item.artist || '').split(/,|&|\bfeat\.?\b/i)[0]?.trim();
      const key = primary.toLowerCase();
      if (!primary || primary === 'Various Artists' || seenArt.has(key)) continue;
      seenArt.add(key);
      featuredArtists.push({
        name: primary,
        coverUrl: item.coverUrl || '',
      });
      if (featuredArtists.length >= 14) break;
    }

    const payload = {
      featuredAlbums,
      topSongs,
      featuredArtists,
    };
    homeCatalogCache.set(cacheKey, { ts: Date.now(), payload });
    return res.json(payload);
  } catch {
    return res.json({ featuredAlbums: [], topSongs: [], featuredArtists: [] });
  }
});

// ── Tracklist Oficial de Álbum (1..N vía iTunes Lookup) ─────────────────────
const albumDetailCache = new Map();

async function fetchAlbumTracksViaYtMusic(artist, title, directBrowseId = '') {
  const q = `${artist || ''} ${title || ''}`.trim();
  if (!directBrowseId && !q) return null;
  try {
    let browseId = String(directBrowseId || '').trim();
    if (!browseId) {
      const searchRes = await fetchWithTimeout(
        'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Origin: 'https://music.youtube.com',
          },
          body: JSON.stringify({
            query: q,
            params: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D',
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20260101.01.00',
                hl: 'es',
                gl: 'US',
              },
            },
          }),
        },
        5500
      );
      if (!searchRes.ok) return null;
      const searchData = await searchRes.json();
      const listItems = collectNodesByKey(searchData, 'musicResponsiveListItemRenderer');
      for (const item of listItems) {
        const bid = String(item?.navigationEndpoint?.browseEndpoint?.browseId || '');
        if (bid.startsWith('MPREb_')) {
          browseId = bid;
          break;
        }
      }
    }
    if (!browseId) return null;

    const browseRes = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Origin: 'https://music.youtube.com',
        },
        body: JSON.stringify({
          browseId,
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20260101.01.00',
              hl: 'es',
              gl: 'US',
            },
          },
        }),
      },
      6000
    );
    if (!browseRes.ok) return null;
    const browseData = await browseRes.json();
    const parsed = parseWebRemixPlaylistPage(browseData, browseId);
    if (!parsed || parsed.tracks.length === 0) return null;

    let totalDurationSec = 0;
    const tracks = parsed.tracks.map((t, idx) => {
      totalDurationSec += Number(t.duration) || 0;
      return {
        id: t.id,
        youtubeId: t.youtubeId,
        trackNumber: idx + 1,
        title: t.title,
        artist: t.artist || artist || 'Artista',
        album: parsed.playlist.title || title,
        duration: Number(t.duration) || 0,
        explicit: false,
        coverUrl: parsed.playlist.coverUrl || t.coverUrl,
      };
    });

    return {
      album: {
        collectionId: browseId,
        title: parsed.playlist.title || title,
        artist: artist || parsed.playlist.author || 'Artista',
        year: '',
        explicit: false,
        trackCount: tracks.length,
        totalDurationSec,
        genre: '',
        coverUrl: parsed.playlist.coverUrl || tracks[0]?.coverUrl || '',
      },
      tracks,
    };
  } catch {
    return null;
  }
}

app.get(['/api/music/album', '/music/album'], async (req, res) => {
  let collectionId = (req.query.collectionId || '').toString().replace(/^it_/i, '').trim();
  const browseId = (req.query.browseId || '').toString().trim();
  const artist = (req.query.artist || '').toString().trim();
  const title = (req.query.title || '').toString().trim();

  if (!collectionId && !browseId && (!title || title.length < 1)) {
    return res.status(400).json({ error: 'collectionId, browseId o title requerido' });
  }

  const cacheKey = `${browseId || collectionId || ''}::${artist.toLowerCase()}::${title.toLowerCase()}`;
  const cached = albumDetailCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000 && cached.payload?.tracks?.length > 0) {
    return res.json(cached.payload);
  }

  try {
    let payload = null;

    // 0) Si viene un browseId oficial de YouTube Music (`MPREb_...`), consultar directo en ~300 ms
    if (browseId && browseId.startsWith('MPREb_')) {
      const ytDirect = await fetchAlbumTracksViaYtMusic(artist, title, browseId);
      if (ytDirect && ytDirect.tracks.length > 0) {
        payload = ytDirect;
      }
    }

    // 1) Intento principal: iTunes Lookup oficial (tracklist numerado exacto 1..N)
    if (!payload && !collectionId && title) {
      const q = artist ? `${artist} ${title}` : title;
      const searchData = await fetchJsonWithTimeout(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&limit=5`,
        4500
      ).catch(() => null);
      const first = Array.isArray(searchData?.results) ? searchData.results[0] : null;
      if (first?.collectionId) collectionId = String(first.collectionId);
    }

    if (!payload && collectionId && /^\d+$/.test(collectionId)) {
      const lookup = await fetchJsonWithTimeout(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song&limit=100`,
        5000
      ).catch(() => null);
      const results = Array.isArray(lookup?.results) ? lookup.results : [];
      const colInfo = results.find((r) => r.wrapperType === 'collection') || results[0];
      const songRows = results
        .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
        .sort(
          (a, b) =>
            Number(a.discNumber || 1) - Number(b.discNumber || 1) ||
            Number(a.trackNumber || 0) - Number(b.trackNumber || 0)
        );

      if (songRows.length > 0) {
        const coverUrl = String(colInfo?.artworkUrl100 || '').replace(/\d+x\d+bb/i, '600x600bb');
        const year = typeof colInfo?.releaseDate === 'string' ? colInfo.releaseDate.slice(0, 4) : '';
        let totalDurationSec = 0;

        const tracks = songRows.map((row, idx) => {
          const durSec = Math.max(0, Math.round(Number(row.trackTimeMillis || 0) / 1000));
          totalDurationSec += durSec;
          return {
            id: `its_${row.trackId || `${collectionId}_${idx}`}`,
            trackNumber: Number(row.trackNumber) || idx + 1,
            title: String(row.trackName || '').trim(),
            artist: String(row.artistName || colInfo?.artistName || artist).trim(),
            album: String(colInfo?.collectionName || title).trim(),
            duration: durSec,
            explicit: row.trackExplicitness === 'explicit',
            coverUrl: String(row.artworkUrl100 || '').replace(/\d+x\d+bb/i, '500x500bb') || coverUrl,
          };
        });

        payload = {
          album: colInfo
            ? {
              collectionId,
              title: String(colInfo.collectionName || title).trim(),
              artist: String(colInfo.artistName || artist).trim(),
              year,
              explicit: colInfo.collectionExplicitness === 'explicit',
              trackCount: tracks.length || Number(colInfo.trackCount) || 0,
              totalDurationSec,
              genre: String(colInfo.primaryGenreName || ''),
              coverUrl,
            }
            : null,
          tracks,
        };
      }
    }

    // 2) Respaldo fiable: YouTube Music InnerTube (`MPREb_` browse oficial) si iTunes no devolvió pistas
    if (!payload || payload.tracks.length === 0) {
      const ytAlbum = await fetchAlbumTracksViaYtMusic(artist, title, browseId);
      if (ytAlbum && ytAlbum.tracks.length > 0) {
        payload = ytAlbum;
      }
    }

    if (!payload || payload.tracks.length === 0) {
      return res.json({ album: payload?.album || null, tracks: [] });
    }

    if (albumDetailCache.size >= 120) {
      const oldest = albumDetailCache.keys().next().value;
      if (oldest) albumDetailCache.delete(oldest);
    }
    albumDetailCache.set(cacheKey, { ts: Date.now(), payload });
    return res.json(payload);
  } catch {
    return res.json({ album: null, tracks: [] });
  }
});

// ── Resolución rápida de YouTube ID oficial para una canción de Álbum/Chart ──
const resolvedTrackCache = new Map();

app.get(['/api/music/resolve-track', '/music/resolve-track'], async (req, res) => {
  const artist = (req.query.artist || '').toString().trim();
  const title = (req.query.title || '').toString().trim();
  const targetDuration = Number(req.query.duration || 0) || 0;
  if (!title) return res.status(400).json({ error: 'title requerido' });

  const key = `${artist.toLowerCase()}::${title.toLowerCase()}::${targetDuration > 0 ? Math.round(targetDuration) : 0}`;
  const cached = resolvedTrackCache.get(key);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const queryBase = artist ? `${artist} ${title}` : title;
    const ytMusicList = await searchYouTubeMusicInnerTube(queryBase, 8, 'songs').catch(() => []);
    const directList =
      Array.isArray(ytMusicList) && ytMusicList.length > 0
        ? ytMusicList
        : await searchYouTubeDirect(artist ? `${artist} - ${title} official audio` : `${title} official audio`).catch(() => []);

    const pool = Array.isArray(directList) ? directList : [];
    const norm = (s) =>
      String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const nTitle = norm(title);
    const nArtist = norm(artist.split(',')[0] || artist);

    const scoreCandidate = (v) => {
      if (!v?.id) return -1e9;
      let score = 0;
      const vt = norm(v.title);
      const va = norm(v.artist);
      if (vt === nTitle) score += 50;
      else if (nTitle && vt.includes(nTitle)) score += 30;
      if (nArtist && (va.includes(nArtist) || vt.includes(nArtist))) score += 25;
      if (isCleanMusicTrack(v.title, v.duration)) score += 20;
      const vd = Number(v.duration || 0);
      if (targetDuration > 0 && vd > 0) {
        const diff = Math.abs(vd - targetDuration);
        if (diff <= 5) score += 30;
        else if (diff <= 15) score += 18;
        else if (diff > 45) score -= 25;
      }
      if (/\b(live|en vivo|cover|karaoke|slowed|reverb|nightcore|remix|8d)\b/i.test(String(v.title || '')) && !/\b(live|en vivo|cover|karaoke|slowed|reverb|nightcore|remix|8d)\b/i.test(title)) {
        score -= 40;
      }
      return score;
    };

    const best = [...pool].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0] || null;
    if (!best?.id) return res.status(404).json({ error: 'No encontrado' });

    const payload = {
      youtubeId: best.id,
      title: best.title || title,
      artist: best.artist || artist,
      duration: best.duration || targetDuration || 0,
      thumbnail: best.thumbnail || best.coverUrl || `https://i.ytimg.com/vi/${best.id}/hqdefault.jpg`,
    };
    if (resolvedTrackCache.size >= 300) {
      const oldest = resolvedTrackCache.keys().next().value;
      if (oldest) resolvedTrackCache.delete(oldest);
    }
    resolvedTrackCache.set(key, { ts: Date.now(), payload });
    return res.json(payload);
  } catch {
    return res.status(500).json({ error: 'Error resolviendo pista' });
  }
});

// ── Página de Artista Completa (Bio + Canciones Populares + Álbumes + Singles) ──
const artistProfileCache = new Map();

async function fetchArtistPlaylistsFromYtMusic(artistName) {
  const q = String(artistName || '').trim();
  if (q.length < 2) return [];
  const results = [];
  const seen = new Set();

  const runSearch = async (params) => {
    try {
      const r = await fetchWithTimeout(
        'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Origin: 'https://music.youtube.com',
          },
          body: JSON.stringify({
            query: q,
            params,
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20260101.01.00',
                hl: 'es',
                gl: 'US',
              },
            },
          }),
        },
        4500
      );
      if (!r.ok) return;
      const data = await r.json();
      const walk = (node, depth = 0) => {
        if (!node || typeof node !== 'object' || depth > 24 || results.length >= 14) return;
        const item = node.musicResponsiveListItemRenderer;
        if (item) {
          const bid = String(item.navigationEndpoint?.browseEndpoint?.browseId || '');
          if (bid.startsWith('VL')) {
            const plId = bid.replace(/^VL/i, '');
            const title = (
              item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
            )
              .map((x) => x.text)
              .join('')
              .trim();
            const sub = (
              item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
            )
              .map((x) => x.text)
              .join('')
              .trim();
            const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const rawImg = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
            const coverUrl = rawImg.replace(/=w\d+-h\d+/i, '=w544-h544');
            if (plId && title && !seen.has(plId)) {
              seen.add(plId);
              results.push({
                id: plId,
                title,
                author: sub || 'YouTube Music',
                coverUrl,
              });
            }
          }
        }
        const twoRow = node.musicTwoRowItemRenderer;
        if (twoRow) {
          const bid = String(twoRow.navigationEndpoint?.browseEndpoint?.browseId || '');
          if (bid.startsWith('VL')) {
            const plId = bid.replace(/^VL/i, '');
            const title = (twoRow.title?.runs || []).map((x) => x.text).join('').trim();
            const sub = (twoRow.subtitle?.runs || []).map((x) => x.text).join('').trim();
            const thumbs = twoRow.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const rawImg = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
            const coverUrl = rawImg.replace(/=w\d+-h\d+/i, '=w544-h544');
            if (plId && title && !seen.has(plId)) {
              seen.add(plId);
              results.push({
                id: plId,
                title,
                author: sub || 'YouTube Music',
                coverUrl,
              });
            }
          }
        }
        for (const val of Object.values(node)) {
          if (val && typeof val === 'object') {
            walk(val, depth + 1);
            if (results.length >= 14) return;
          }
        }
      };
      walk(data);
    } catch {
      /* opcional */
    }
  };

  // Consultar Featured Playlists y Community Playlists en paralelo
  await Promise.all([
    runSearch('Eg-KAQwIABAAGAAgACgBMABqChAEEAMQCRAFEAo%3D'),
    runSearch('EgeKAQQoAEABagoQAxAEEAkQBRAK'),
  ]);
  return results.slice(0, 12);
}

async function fetchArtistAlbumsFromYtMusic(artistName) {
  try {
    const r = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
          Origin: 'https://music.youtube.com',
        },
        body: JSON.stringify({
          query: artistName,
          params: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D',
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250401.01.00',
              hl: 'es',
              gl: 'US',
            },
          },
        }),
      },
      4500
    );
    if (!r.ok) return [];
    const data = await r.json();
    const listItems = collectNodesByKey(data, 'musicResponsiveListItemRenderer');
    const seen = new Set();
    const out = [];
    for (const item of listItems) {
      const browseId = String(item?.navigationEndpoint?.browseEndpoint?.browseId || '');
      if (!browseId.startsWith('MPREb_') || seen.has(browseId)) continue;
      seen.add(browseId);
      const cols = item.flexColumns || [];
      const title = (cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((x) => x.text)
        .join('')
        .trim();
      const subParts = (cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((x) => x.text)
        .join('')
        .split('•')
        .map((s) => s.trim())
        .filter(Boolean);
      const kind = (subParts[0] || '').toLowerCase();
      const year = subParts.find((p) => /^(19|20)\d{2}$/.test(p)) || '';
      const artistLabel =
        subParts.find((p, idx) => idx > 0 && !/^(19|20)\d{2}$/.test(p)) || artistName;
      const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const rawThumb = thumbs[thumbs.length - 1]?.url || '';
      const thumbnail = rawThumb ? rawThumb.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj') : '';
      if (!title) continue;
      out.push({
        id: `ytalb_${browseId}`,
        browseId,
        collectionId: '',
        title,
        artist: artistLabel,
        year,
        trackCount: 0,
        explicit: false,
        thumbnail,
        isSingle: /sencillo|single|\bep\b/i.test(kind),
      });
      if (out.length >= 20) break;
    }
    return out;
  } catch {
    return [];
  }
}

app.get(['/api/music/artist', '/music/artist'], async (req, res) => {
  const rawName = (req.query.name || '').toString().trim();
  if (!rawName || rawName.length < 2) {
    return res.status(400).json({ error: 'Nombre de artista requerido' });
  }
  // Normalizar colaboraciones de YouTube Music (p. ej. "Bad Bunny y Feid", "JHAYCO, J Balvin y Bad Bunny")
  const primaryName =
    rawName
      .replace(/\s*-\s*Topic$/i, '')
      .split(/\s*(?:,|&|\by\b|\band\b|\bx\b|\bfeat\.?\b|\bft\.?\b|\bcon\b)\s*/i)[0]
      ?.trim() || rawName;
  const name = primaryName.length >= 2 ? primaryName : rawName;

  const cacheKey = `v6_${name.toLowerCase()}`;
  const cached = artistProfileCache.get(cacheKey);
  if (
    cached &&
    Date.now() - cached.ts < 30 * 60 * 1000 &&
    (cached.payload?.albums?.length > 0 || cached.payload?.topTracks?.length > 0)
  ) {
    return res.json(cached.payload);
  }

  const withSoftTimeout = (promise, ms, fallback) =>
    Promise.race([
      promise.catch(() => fallback),
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);

  try {
    // 1) Buscar artistId oficial en iTunes + respaldo paralelo en YouTube Music InnerTube (álbumes + canciones)
    const artistLookupPromise = fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=5`,
      3200
    )
      .then(async (d) => {
        const list = Array.isArray(d?.results) ? d.results : [];
        const lowTarget = name.toLowerCase();
        const exact =
          list.find((a) => String(a?.artistName || '').toLowerCase() === lowTarget) ||
          list.find((a) => String(a?.artistName || '').toLowerCase().includes(lowTarget)) ||
          list[0];
        if (!exact?.artistId) return null;
        return fetchJsonWithTimeout(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(String(exact.artistId))}&entity=album&limit=60`,
          3500
        );
      })
      .catch(() => null);

    const [
      itunesArtistAlbumsLookup,
      itunesAlbumsFallback,
      itunesSongsData,
      ytSongsTop,
      ytAlbumsFallback,
      wikiBio,
      artistPlaylists,
    ] = await Promise.all([
      withSoftTimeout(artistLookupPromise, 5000, null),
      withSoftTimeout(
        fetchJsonWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=album&limit=40`,
          3500
        ),
        3800,
        null
      ),
      withSoftTimeout(
        fetchJsonWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=song&limit=25`,
          3500
        ),
        3800,
        null
      ),
      withSoftTimeout(searchYouTubeMusicInnerTube(name, 16, 'songs'), 3800, []),
      withSoftTimeout(fetchArtistAlbumsFromYtMusic(name), 3800, []),
      withSoftTimeout(
        fetch(`https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`, {
          headers: { 'User-Agent': 'Aura3D/1.0' },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => ({
            bio: typeof d?.extract === 'string' ? d.extract.slice(0, 680) : '',
            avatar: d?.thumbnail?.source || '',
          })),
        2400,
        { bio: '', avatar: '' }
      ),
      withSoftTimeout(fetchArtistPlaylistsFromYtMusic(name), 2800, []),
    ]);

    const targetLower = name.toLowerCase();
    const matchesArtistName = (aName) => {
      const low = String(aName || '').toLowerCase();
      return Boolean(low && (low.includes(targetLower) || targetLower.includes(low)));
    };

    // 1. Álbumes de estudio vs Sencillos/EPs (combinando iTunes + respaldo garantizado YouTube Music InnerTube)
    const lookupRows = Array.isArray(itunesArtistAlbumsLookup?.results)
      ? itunesArtistAlbumsLookup.results.filter((r) => r?.wrapperType === 'collection')
      : [];
    const fallbackRows = Array.isArray(itunesAlbumsFallback?.results)
      ? itunesAlbumsFallback.results
      : [];
    const rawAlbums = [...lookupRows, ...fallbackRows];
    const seenAlb = new Set();
    const albums = [];
    const singles = [];

    for (const row of rawAlbums) {
      if (!matchesArtistName(row?.artistName)) continue;
      const colTitle = String(row?.collectionName || '').trim();
      const key = colTitle.toLowerCase().replace(/\s*\((?:deluxe|explicit|clean)[^)]*\)/gi, '').trim();
      if (!colTitle || seenAlb.has(key)) continue;
      seenAlb.add(key);
      const trackCount = Number(row?.trackCount) || 0;
      const year = typeof row?.releaseDate === 'string' ? row.releaseDate.slice(0, 4) : '';
      const cover = String(row?.artworkUrl100 || '').replace(/\d+x\d+bb/i, '600x600bb');
      const item = {
        id: `it_${row.collectionId}`,
        collectionId: String(row.collectionId || ''),
        title: colTitle,
        artist: String(row?.artistName || name),
        year,
        trackCount,
        explicit: row?.collectionExplicitness === 'explicit',
        thumbnail: cover,
      };
      if (trackCount >= 4 && !/\b-\s*Single\b/i.test(colTitle)) {
        albums.push(item);
      } else {
        singles.push(item);
      }
    }

    // Respaldo garantizado de álbumes/sencillos vía YouTube Music InnerTube si iTunes no devolvió resultados o sufrió rate-limit
    if (albums.length < 3 && Array.isArray(ytAlbumsFallback) && ytAlbumsFallback.length > 0) {
      for (const yAlb of ytAlbumsFallback) {
        const key = yAlb.title.toLowerCase().replace(/\s*\((?:deluxe|explicit|clean)[^)]*\)/gi, '').trim();
        if (!key || seenAlb.has(key)) continue;
        seenAlb.add(key);
        if (yAlb.isSingle) singles.push(yAlb);
        else albums.push(yAlb);
      }
    }

    albums.sort((a, b) => Number(b.year || 0) - Number(a.year || 0));
    singles.sort((a, b) => Number(b.year || 0) - Number(a.year || 0));

    // 2. Canciones más populares reales (iTunes Songs enriquecidas con YouTube Music Songs oficiales)
    const cleanYt = filterNonMusicYouTubeResults(Array.isArray(ytSongsTop) ? ytSongsTop : [], name);
    const rawSongs = Array.isArray(itunesSongsData?.results) ? itunesSongsData.results : [];
    const seenTrack = new Set();
    const topTracks = [];

    for (const row of rawSongs) {
      if (!matchesArtistName(row?.artistName)) continue;
      const tName = String(row?.trackName || '').trim();
      if (!tName || !isCleanMusicTrack(tName, 0)) continue;
      const key = tName.toLowerCase();
      if (seenTrack.has(key)) continue;
      seenTrack.add(key);
      const durSec = Math.max(0, Math.round(Number(row.trackTimeMillis || 0) / 1000));
      const cover = String(row?.artworkUrl100 || '').replace(/\d+x\d+bb/i, '500x500bb');
      const ytMatch = cleanYt.find((v) => v.title.toLowerCase().includes(key));
      topTracks.push({
        id: ytMatch?.id ? `yt_${ytMatch.id}` : `its_${row.trackId || topTracks.length}`,
        youtubeId: ytMatch?.id || '',
        title: tName,
        artist: String(row?.artistName || name),
        album: String(row?.collectionName || '').trim(),
        collectionId: String(row?.collectionId || ''),
        duration: durSec || ytMatch?.duration || 0,
        explicit: row?.trackExplicitness === 'explicit',
        thumbnail: cover || ytMatch?.thumbnail || '',
      });
      if (topTracks.length >= 15) break;
    }

    if (topTracks.length < 5) {
      for (const v of cleanYt) {
        const key = v.title.toLowerCase();
        if (seenTrack.has(key)) continue;
        seenTrack.add(key);
        topTracks.push({
          id: `yt_${v.id}`,
          youtubeId: v.id,
          title: v.title,
          artist: v.artist || name,
          album: v.album || '',
          collectionId: '',
          duration: v.duration || 0,
          explicit: false,
          thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        });
        if (topTracks.length >= 12) break;
      }
    }

    const payload = {
      name,
      bio: wikiBio.bio || '',
      avatar: wikiBio.avatar || albums[0]?.thumbnail || topTracks[0]?.thumbnail || '',
      topTracks,
      albums: albums.slice(0, 14),
      singles: singles.slice(0, 12),
      playlists: Array.isArray(artistPlaylists) ? artistPlaylists : [],
    };

    // Solo cachear respuestas con contenido real (jamás envenenar caché con vacíos por timeout)
    if (payload.albums.length > 0 || payload.topTracks.length > 0 || payload.singles.length > 0) {
      if (artistProfileCache.size >= 80) {
        const oldest = artistProfileCache.keys().next().value;
        if (oldest) artistProfileCache.delete(oldest);
      }
      artistProfileCache.set(cacheKey, { ts: Date.now(), payload });
    }
    return res.json(payload);
  } catch {
    return res.status(500).json({ name, bio: '', avatar: '', topTracks: [], albums: [], singles: [], playlists: [] });
  }
});

// ── Búsqueda por Letra (LRCLIB + Respaldo Inteligente por YouTube) ───────────
const lyricsSearchCache = new Map();

app.get(['/api/lyrics/search', '/lyrics/search'], async (req, res) => {
  const q = (req.query.q || '').toString().trim();
  if (!q || q.length < 3) {
    return res.json({ results: [] });
  }
  const cacheKey = q.toLowerCase();
  const cached = lyricsSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) {
    return res.json(cached.payload);
  }

  const seen = new Set();
  const results = [];

  // 1. Consulta en LRCLIB
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Aura3D/2.0' },
    }).finally(() => clearTimeout(timer));

    if (r.ok) {
      const list = await r.json();
      for (const item of Array.isArray(list) ? list : []) {
        const key = `${(item.trackName || '').toLowerCase()}::${(item.artistName || '').toLowerCase()}`;
        if (!item.trackName || !item.artistName || seen.has(key)) continue;
        seen.add(key);

        const plain = (item.plainLyrics || '').toString();
        const lowerQ = q.toLowerCase();
        const idx = plain.toLowerCase().indexOf(lowerQ);
        let snippet = '';
        if (idx >= 0) {
          const start = Math.max(0, idx - 28);
          const end = Math.min(plain.length, idx + q.length + 56);
          snippet = plain.slice(start, end).replace(/\s+/g, ' ').trim();
        } else if (plain) {
          snippet = plain.split('\n').filter(Boolean).slice(0, 2).join(' · ').slice(0, 96);
        }

        results.push({
          id: `lrc_${item.id || results.length}`,
          title: item.trackName,
          artist: item.artistName,
          album: item.albumName || '',
          duration: Number(item.duration) || 0,
          synced: Boolean(item.syncedLyrics),
          snippet,
          source: 'LRCLIB',
        });
        if (results.length >= 8) break;
      }
    }
  } catch {
    /* continuar con respaldo YouTube */
  }

  // 2. Respaldo / complemento en YouTube cuando se busca una frase literal de letra
  if (results.length < 4) {
    try {
      const ytMatches = await searchYouTubeDirect(`${q} letra`);
      for (const v of ytMatches) {
        const cleanTitle = (v.title || '')
          .replace(/\s*[\[(](?:letra|lyrics?|official\s*(?:lyric|music)?\s*video|video\s*oficial|audio|hd|4k)[^\])]*[\])]/gi, '')
          .trim() || v.title;
        let title = cleanTitle;
        let artist = v.artist || 'YouTube';
        const dashIdx = cleanTitle.indexOf(' - ');
        if (dashIdx > 1 && dashIdx < cleanTitle.length - 3) {
          artist = cleanTitle.slice(0, dashIdx).trim();
          title = cleanTitle.slice(dashIdx + 3).trim();
        }
        const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({
          id: `ytl_${v.id}`,
          youtubeId: v.id,
          title,
          artist,
          album: '',
          duration: Number(v.duration) || 0,
          thumbnail: v.thumbnail || `https://img.youtube.com/vi/${v.id}/hqdefault.jpg`,
          synced: false,
          snippet: `Coincidencia para «${q}»`,
          source: 'YouTube',
        });
        if (results.length >= 10) break;
      }
    } catch {
      /* sin resultados adicionales */
    }
  }

  const payload = { results };
  if (results.length > 0) {
    if (lyricsSearchCache.size >= 100) {
      const oldest = lyricsSearchCache.keys().next().value;
      if (oldest) lyricsSearchCache.delete(oldest);
    }
    lyricsSearchCache.set(cacheKey, { ts: Date.now(), payload });
  }
  return res.json(payload);
});

// ── YouTube Public Playlist Tracks Endpoint ─────────────────────────────────
app.get(['/api/youtube/playlist', '/youtube/playlist'], async (req, res) => {
  const id = (req.query.id || req.query.list || '').toString().trim();
  if (!id) return res.status(400).json({ error: 'id de playlist requerido', tracks: [] });
  try {
    const data = await fetchPublicYouTubePlaylistTracks(id);
    if (!data || data.tracks.length === 0) {
      return res.json({ id, title: 'Playlist de YouTube', artist: 'YouTube', tracks: [] });
    }
    res.setHeader('Cache-Control', 'private, max-age=900');
    return res.json(data);
  } catch (err) {
    console.warn('[YouTube Playlist Load Error]', err.message);
    return res.status(500).json({ error: 'No se pudo cargar la playlist', tracks: [] });
  }
});

// ── YouTube Search Endpoint ────────────────────────────────────────────────
// ── Guards de cuota y mutex de refresh para YouTube OAuth / Data API v3 ──────
let ytDataApiQuotaBlockedUntil = 0;
const youtubeRefreshLocks = new Map();

function parseIso8601DurationToSec(iso) {
  if (typeof iso !== 'string') return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

app.get(['/api/youtube/search', '/youtube/search'], async (req, res) => {
  const startedAt = Date.now();
  try {
    const query = (req.query.q || req.query.query || '').toString().trim();
    const rawType = (req.query.type || req.query.filter || 'songs').toString().trim().toLowerCase();
    if (!query || query.length < 2) {
      return res.status(400).json({ error: 'Término de búsqueda requerido (mínimo 2 caracteres)' });
    }

    const isPlaylistSearch = rawType === 'playlist' || rawType === 'playlists';
    const isVideoSearch = rawType === 'video' || rawType === 'videos';
    const cacheBucket = isPlaylistSearch ? 'playlist' : isVideoSearch ? 'videos' : 'songs';
    const cacheKey = `${cacheBucket}::${query.toLowerCase()}`;
    const cached = readSearchCache(cacheKey);
    if (cached) {
      res.setHeader('Cache-Control', 'private, max-age=1800');
      return res.json({ results: cached, cached: true });
    }

    if (isPlaylistSearch) {
      const playlists = await searchYouTubePlaylistsDirect(query);
      if (playlists.length > 0) {
        writeSearchCache(cacheKey, playlists);
      }
      res.setHeader('Cache-Control', 'private, max-age=1800');
      return res.json({ results: playlists, elapsedMs: Date.now() - startedAt });
    }

    // 1. Prioridad absoluta (estilo Lelonio/Square y Liner): YouTube Music InnerTube WEB_REMIX
    //    - `songs` (FILTER_SONG): canciones oficiales de álbumes/singles con carátulas cuadradas HD.
    //    - `videos` (FILTER_VIDEO): vídeos oficiales y relacionados musicales (filtrando mixes largos y contenido infantil).
    let results = await searchYouTubeMusicInnerTube(query, isVideoSearch ? 18 : 20, isVideoSearch ? 'videos' : 'songs');
    results = filterNonMusicYouTubeResults(results, query);

    // 2. Respaldo con YouTube Data API v3 si InnerTube devolvió vacío y el usuario tiene sesión Google sana
    if ((!results || results.length === 0) && Date.now() >= ytDataApiQuotaBlockedUntil) {
      try {
        const ytAccessToken = await getValidYoutubeAccessToken(req.user?.id || 'default');
        if (ytAccessToken) {
          const apiUrl = new URL('https://www.googleapis.com/youtube/v3/search');
          apiUrl.searchParams.set('part', 'snippet');
          apiUrl.searchParams.set('type', 'video');
          apiUrl.searchParams.set('videoCategoryId', '10'); // Categoría Música
          apiUrl.searchParams.set('videoEmbeddable', 'true');
          apiUrl.searchParams.set('maxResults', '15');
          apiUrl.searchParams.set('q', query);
          const apiRes = await fetchWithTimeout(
            apiUrl.toString(),
            { headers: { Authorization: `Bearer ${ytAccessToken}` } },
            4500
          );
          if (apiRes.status === 403) {
            ytDataApiQuotaBlockedUntil = Date.now() + 15 * 60 * 1000;
          } else if (apiRes.ok) {
            const apiData = await apiRes.json();
            const items = Array.isArray(apiData?.items) ? apiData.items : [];
            const rawIds = items.map((it) => it?.id?.videoId).filter(Boolean);

            const detailsMap = new Map();
            if (rawIds.length > 0) {
              try {
                const detUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
                detUrl.searchParams.set('part', 'contentDetails,status');
                detUrl.searchParams.set('id', rawIds.join(','));
                const detRes = await fetchWithTimeout(
                  detUrl.toString(),
                  { headers: { Authorization: `Bearer ${ytAccessToken}` } },
                  3000
                );
                if (detRes.ok) {
                  const detData = await detRes.json();
                  for (const d of Array.isArray(detData?.items) ? detData.items : []) {
                    if (d?.id) {
                      detailsMap.set(d.id, {
                        duration: parseIso8601DurationToSec(d.contentDetails?.duration),
                        embeddable: d.status?.embeddable !== false,
                      });
                    }
                  }
                }
              } catch {
                /* continuar con snippet si el enriquecimiento falla */
              }
            }

            const seenIds = new Set();
            results = filterNonMusicYouTubeResults(
              items
                .filter((it) => {
                  const vid = it?.id?.videoId;
                  if (!vid || seenIds.has(vid)) return false;
                  const det = detailsMap.get(vid);
                  if (det && det.embeddable === false) return false;
                  seenIds.add(vid);
                  return true;
                })
                .map((it) => {
                  const vid = it.id.videoId;
                  const snip = it.snippet || {};
                  const det = detailsMap.get(vid);
                  return {
                    id: vid,
                    title: (snip.title || 'Canción de YouTube')
                      .replace(/&amp;/g, '&')
                      .replace(/&#39;/g, "'")
                      .replace(/&quot;/g, '"'),
                    artist: snip.channelTitle || 'YouTube',
                    duration: det?.duration || 0,
                    thumbnail:
                      snip.thumbnails?.high?.url ||
                      snip.thumbnails?.medium?.url ||
                      `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                    url: `https://www.youtube.com/watch?v=${vid}`,
                    embeddable: true,
                  };
                }),
              query
            );
          }
        }
      } catch {
        /* si falla cuota o red, continuar con respaldo directo */
      }
    }

    // 3. Scraping directo de YouTube (~400ms) sólo si InnerTube devolvió vacío
    if (!results || results.length === 0) {
      results = filterNonMusicYouTubeResults(await searchYouTubeDirect(query), query);
    }

    // 4. Último recurso: yt-dlp sólo si todo lo anterior falló y queda presupuesto
    const elapsed = Date.now() - startedAt;
    const dlpBudgetMs = YT_SEARCH_BUDGET_MS - elapsed;
    if ((!results || results.length === 0) && dlpBudgetMs > 1500 && fs.existsSync(YTDLP_BIN)) {
      try {
        const { stdout } = await execFileAsync(
          YTDLP_BIN,
          ['--dump-json', '--flat-playlist', '--no-playlist', `ytsearch8:${query}`],
          { timeout: Math.min(8000, dlpBudgetMs), env: ytDlpEnv() }
        );
        const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
        results = [];
        for (const line of lines) {
          try {
            const item = JSON.parse(line);
            if (item && item.id && !item.id.startsWith('UC')) {
              results.push({
                id: item.id,
                title: item.title || 'Canción de YouTube',
                artist: item.uploader || item.channel || item.artist || 'Artista de YouTube',
                duration: Math.round(Number(item.duration) || 0),
                thumbnail:
                  item.thumbnail ||
                  item.thumbnails?.[item.thumbnails.length - 1]?.url ||
                  `https://img.youtube.com/vi/${item.id}/hqdefault.jpg`,
                url: `https://www.youtube.com/watch?v=${item.id}`,
              });
            }
          } catch { }
        }
      } catch (dlpErr) {
        console.warn('[yt-dlp fallback search error]:', dlpErr.message);
      }
    }

    if (!results || results.length === 0) {
      // Retornar al menos sugerencia estructurada para enlace directo si nada respondió
      return res.json({
        results: [],
        message: 'No se encontraron resultados automáticos. Puedes pegar el enlace de YouTube directamente.',
      });
    }

    writeSearchCache(cacheKey, results);
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.json({ results, elapsedMs: Date.now() - startedAt });
  } catch (err) {
    console.warn('[YouTube Search Error]', err.message);
    res.status(500).json({ error: 'Error al buscar en YouTube: ' + err.message, results: [] });
  }
});

/**
 * Helper: extrae pistas del Mix real de YouTube (`list=RD<videoId>`) y videos sugeridos
 * mediante Innertube `/youtubei/v1/next`, con expansión automática a ~45 canciones del Mix.
 */
async function fetchYouTubeMixViaInnertube(videoId, fallbackArtist = 'YouTube') {
  const endpoint = 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false';
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  };
  const clientContext = {
    client: {
      clientName: 'WEB',
      clientVersion: '2.20250101.00.00',
      hl: 'es',
      gl: 'US',
    },
  };

  const callNext = async (targetVideoId, playlistId) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          videoId: targetVideoId,
          ...(playlistId ? { playlistId } : {}),
          context: clientContext,
        }),
      });
      if (!res.ok) return null;
      return await res.json();
    } finally {
      clearTimeout(timeoutId);
    }
  };

  const extractPanelItems = (data) => {
    const contents =
      data?.contents?.twoColumnWatchNextResults?.playlist?.playlist?.contents || [];
    const extracted = [];
    for (const entry of contents) {
      const v = entry?.playlistPanelVideoRenderer;
      if (!v || !v.videoId) continue;
      const itemTitle =
        v.title?.simpleText ||
        (Array.isArray(v.title?.runs) ? v.title.runs.map((r) => r.text).join('') : '') ||
        '';
      if (!itemTitle) continue;
      const itemArtist =
        v.shortBylineText?.runs?.[0]?.text ||
        v.longBylineText?.runs?.[0]?.text ||
        fallbackArtist ||
        'YouTube';
      const dur = parseDurationText(v.lengthText?.simpleText);
      const thumb =
        v.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
        `https://img.youtube.com/vi/${v.videoId}/hqdefault.jpg`;
      extracted.push({
        id: v.videoId,
        title: itemTitle,
        artist: itemArtist,
        duration: dur,
        thumbnail: thumb,
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
      });
    }
    return extracted;
  };

  const extractSecondaryItems = (data) => {
    const secondary =
      data?.contents?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results ||
      [];
    const extracted = [];
    for (const item of secondary) {
      const compact = item?.compactVideoRenderer;
      if (compact && compact.videoId) {
        const itemTitle =
          compact.title?.simpleText ||
          (Array.isArray(compact.title?.runs) ? compact.title.runs.map((r) => r.text).join('') : '') ||
          '';
        if (!itemTitle) continue;
        const itemArtist =
          compact.shortBylineText?.runs?.[0]?.text ||
          compact.ownerText?.runs?.[0]?.text ||
          fallbackArtist ||
          'YouTube';
        const dur = parseDurationText(compact.lengthText?.simpleText);
        const thumb =
          compact.thumbnail?.thumbnails?.slice(-1)[0]?.url ||
          `https://img.youtube.com/vi/${compact.videoId}/hqdefault.jpg`;
        extracted.push({
          id: compact.videoId,
          title: itemTitle,
          artist: itemArtist,
          duration: dur,
          thumbnail: thumb,
          url: `https://www.youtube.com/watch?v=${compact.videoId}`,
        });
        continue;
      }

      // Soporte para el nuevo renderizador moderno lockupViewModel de YouTube
      const lockup = item?.lockupViewModel;
      if (lockup && lockup.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO' && lockup.contentId) {
        const lockupId = String(lockup.contentId);
        const lockupTitle =
          lockup.metadata?.lockupMetadataViewModel?.title?.content || '';
        if (!lockupTitle) continue;
        const metaRows =
          lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
            ?.metadataRows || [];
        const lockupArtist =
          metaRows?.[0]?.metadataParts?.[0]?.text?.content || fallbackArtist || 'YouTube';
        const overlayBadge =
          lockup.contentImage?.thumbnailViewModel?.overlays
            ?.flatMap((o) => o?.thumbnailBottomOverlayViewModel?.badges || [])
            ?.find((b) => b?.thumbnailBadgeViewModel?.text)?.thumbnailBadgeViewModel?.text || '';
        const dur = parseDurationText(overlayBadge);
        const thumb =
          lockup.contentImage?.thumbnailViewModel?.image?.sources?.slice(-1)[0]?.url ||
          `https://img.youtube.com/vi/${lockupId}/hqdefault.jpg`;
        extracted.push({
          id: lockupId,
          title: lockupTitle,
          artist: lockupArtist,
          duration: dur,
          thumbnail: thumb,
          url: `https://www.youtube.com/watch?v=${lockupId}`,
        });
      }
    }
    return extracted;
  };

  const mixId = `RD${videoId}`;
  const firstPage = await callNext(videoId, mixId);
  if (!firstPage) return { items: [], isMix: false };

  const mixItems = extractPanelItems(firstPage);
  const secondaryItems = extractSecondaryItems(firstPage);

  // Expansión automática del Mix RD (2da página usando la última pista del primer bloque)
  if (mixItems.length >= 12) {
    const tail = mixItems[mixItems.length - 1];
    if (tail && tail.id && tail.id !== videoId) {
      try {
        const secondPage = await callNext(tail.id, mixId);
        if (secondPage) {
          mixItems.push(...extractPanelItems(secondPage));
        }
      } catch {
        // Si la segunda página falla, nos quedamos con el primer bloque del Mix
      }
    }
  }

  if (mixItems.length > 0) {
    return { items: [...mixItems, ...secondaryItems], isMix: true };
  }
  return { items: secondaryItems, isMix: false };
}

// ── YouTube Mix & Related Tracks Endpoint ───────────────────────────────────
app.get(['/api/youtube/related', '/youtube/related'], async (req, res) => {
  try {
    const videoId = (req.query.v || req.query.id || '').toString().trim();
    const artist = (req.query.artist || '').toString().trim();
    const title = (req.query.title || '').toString().trim();
    const rawExcludeIds = String(req.query.excludeIds || '')
      .split(',')
      .map((s) => s.trim().replace(/^yt_/, ''))
      .filter(Boolean)
      .slice(0, 40);
    const rawExcludeSigs = String(req.query.excludeSigs || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 40);

    const cacheKey = `mix_v3_${videoId || artist + '_' + title}`.toLowerCase();
    if (ytSearchCache.has(cacheKey)) {
      const cachedPayload = ytSearchCache.get(cacheKey);
      if (rawExcludeIds.length > 0 || rawExcludeSigs.length > 0) {
        const diversified = diversifyYouTubeRadioTracks({
          tracks: cachedPayload.results || [],
          seedVideoId: videoId,
          seedTitle: title,
          seedArtist: artist,
          excludeIds: new Set(rawExcludeIds),
          excludeSigs: new Set(rawExcludeSigs),
          maxPerArtist: 2,
          limit: 35,
        });
        return res.json({ ...cachedPayload, results: diversified });
      }
      return res.json(cachedPayload);
    }

    let results = [];
    let isMix = false;

    // 1. Prioridad absoluta: Mix oficial de YouTube (list=RD<videoId>) vía Innertube /next
    if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      try {
        const mixRes = await fetchYouTubeMixViaInnertube(videoId, artist);
        if (mixRes.items.length > 0) {
          results.push(...mixRes.items);
          isMix = mixRes.isMix;
        }
      } catch (e) {
        console.debug('[YouTube Mix Innertube fallback]:', e.message);
      }
    }

    // 2. Respaldo diversificado por género/artistas similares (evita llenar la cola con un solo artista)
    if (results.length < 18) {
      if (artist && artist !== 'YouTube Stream' && artist !== 'Artista de YouTube') {
        const queries = [
          `${artist} mix radio`,
          `artistas similares a ${artist} mix`,
        ];
        for (const q of queries) {
          try {
            const searchRes = await searchYouTubeDirect(q);
            if (searchRes && searchRes.length > 0) {
              results.push(...searchRes);
            }
          } catch { }
        }
      } else if (title) {
        const cleanT = title.replace(/[([{].*?[)\]}]/g, '').trim();
        try {
          const searchRes = await searchYouTubeDirect(`${cleanT} radio mix`);
          if (searchRes && searchRes.length > 0) results.push(...searchRes);
        } catch { }
      }
    }

    // 3. Deduplicar + limitar repeticiones del mismo artista (máx 2 por artista) + variedad aleatoria
    const normArtistKey = (raw) =>
      String(raw || '')
        .toLowerCase()
        .replace(/\s*-\s*topic$/i, '')
        .replace(/\b(vevo|official|oficial|music)\b/gi, '')
        .replace(/[^a-z0-9áéíóúñ\s]/gi, '')
        .trim();

    const cleanTitle = title.toLowerCase().replace(/[([{].*?[)\]}]/g, '').trim();
    const seedArtistKey = normArtistKey(artist);
    const seenIds = new Set([videoId]);
    const seenTitles = new Set();
    if (cleanTitle.length > 3) seenTitles.add(cleanTitle);

    const artistCounts = new Map();
    const diversified = [];
    const overflow = [];

    for (const r of results) {
      if (!r || !r.id || seenIds.has(r.id)) continue;
      const rTitleClean = (r.title || '').toLowerCase().replace(/[([{].*?[)\]}]/g, '').trim();
      if (!rTitleClean || seenTitles.has(rTitleClean)) continue;
      seenIds.add(r.id);
      seenTitles.add(rTitleClean);

      const aKey = normArtistKey(r.artist);
      const count = aKey ? artistCounts.get(aKey) || 0 : 0;
      const maxForArtist = aKey && aKey === seedArtistKey ? 2 : 2;
      if (!aKey || count < maxForArtist) {
        if (aKey) artistCounts.set(aKey, count + 1);
        diversified.push(r);
      } else {
        overflow.push(r);
      }
    }

    // Mezcla estilo radio: mantiene las primeras 2 recomendaciones del Mix y baraja el resto evitando
    // que dos canciones del mismo artista suenen seguidas
    const head = diversified.slice(0, 2);
    const tail = diversified.slice(2);
    for (let i = tail.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tail[i], tail[j]] = [tail[j], tail[i]];
    }

    const ordered = [...head];
    const pool = [...tail, ...overflow.slice(0, 6)];
    while (pool.length > 0 && ordered.length < 35) {
      const lastArtist = normArtistKey(ordered[ordered.length - 1]?.artist);
      const nextIdx = pool.findIndex((item) => {
        const k = normArtistKey(item.artist);
        return !k || k !== lastArtist;
      });
      const pickIdx = nextIdx >= 0 ? nextIdx : 0;
      ordered.push(pool.splice(pickIdx, 1)[0]);
    }

    const finalResults = ordered;

    const payload = {
      results: finalResults,
      source: isMix ? 'youtube_mix' : 'related',
      mixId: isMix && videoId ? `RD${videoId}` : null,
    };
    ytSearchCache.set(cacheKey, payload);
    if (rawExcludeIds.length > 0 || rawExcludeSigs.length > 0) {
      const diversified = diversifyYouTubeRadioTracks({
        tracks: finalResults,
        seedVideoId: videoId,
        seedTitle: title,
        seedArtist: artist,
        excludeIds: new Set(rawExcludeIds),
        excludeSigs: new Set(rawExcludeSigs),
        maxPerArtist: 2,
        limit: 35,
      });
      return res.json({ ...payload, results: diversified });
    }
    res.json(payload);
  } catch (err) {
    console.warn('[YouTube Related Error]', err.message);
    res.status(500).json({ error: 'Error al obtener canciones del Mix: ' + err.message, results: [] });
  }
});

const YT_KIDS_RX =
  /\b(infantil(?:es)?|para\s+ni(?:n|ñ)os|cocomelon|baby\s+shark|plim\s+plim|gallina\s+pintadita|la\s+granja\s+de\s+zen[oó]n|canciones\s+de\s+cuna|nursery\s+rhymes?|dibujos\s+animados|kids\s+songs?|lullaby\s+for\s+babies)\b/i;
const YT_MIX_JUNK_RX =
  /\b(\d+\s*horas?|\d+\s*hours?|megamix|enganchados|non[\s-]?stop\s+mix|dj\s+mix|session\s+mix|reggaeton\s+mix|exitos\s+mix|éxitos\s+mix|lo\s+mejor\s+de\b|full\s+album|[aá]lbum\s+completo|mix\s+20\d\d|mix\s+de\s+|compilation|recopilaci[oó]n)\b/i;

function filterNonMusicYouTubeResults(items, query = '') {
  if (!Array.isArray(items) || items.length === 0) return [];
  const qNorm = String(query || '').toLowerCase();
  const wantsKids = /\b(infantil|niños|ninos|kids|cuna|cocomelon|plim|zenon|zenón|baby\s+shark)\b/i.test(qNorm);
  const wantsMix = /\b(mix|megamix|enganchados|1\s*hora|1\s*hour|dj\s+set|full\s+album|album\s+completo|compilation)\b/i.test(qNorm);
  const filtered = items.filter((item) => {
    const combined = `${item?.title || ''} ${item?.artist || ''} ${item?.uploader || ''}`;
    const dur = Number(item?.duration || 0);
    if (!wantsKids && YT_KIDS_RX.test(combined)) return false;
    if (!wantsMix) {
      if (dur > 720) return false; // Descartar mixes/compilaciones > 12 min
      if (YT_MIX_JUNK_RX.test(combined)) return false;
      if (/\bmix\b/i.test(item?.title || '') && !/\bremix\b/i.test(item?.title || '') && dur >= 360) return false;
    }
    return true;
  });
  return filtered.length > 0 ? filtered : items;
}

async function searchYouTubeMusicInnerTube(query, limit = 15, mode = 'songs') {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    // Filtros oficiales de YouTube Music InnerTube (patrón Lelonio/Square):
    // - FILTER_SONG: canciones oficiales de álbumes/singles con portadas cuadradas HD
    // - FILTER_VIDEO: vídeos oficiales y relacionados musicales
    const filterParams =
      mode === 'videos'
        ? 'EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D'
        : 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';
    const resp = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36',
        Origin: 'https://music.youtube.com',
      },
      body: JSON.stringify({
        query,
        params: filterParams,
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250401.01.00',
            hl: 'es',
            gl: 'US',
          },
        },
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!resp.ok) return [];
    const data = await resp.json();
    const seen = new Set();
    const items = [];
    const walk = (node) => {
      if (!node || typeof node !== 'object' || items.length >= limit) return;
      const r = node.musicResponsiveListItemRenderer;
      if (r) {
        const vid =
          r.playlistItemData?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId;
        if (vid && vid.length === 11 && !seen.has(vid)) {
          seen.add(vid);
          const cols = r.flexColumns || [];
          const titleRuns = cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const subRuns = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const title = titleRuns.map((x) => x.text).join('').trim();
          const subParts = subRuns.map((x) => x.text).join('').split('•').map((s) => s.trim()).filter(Boolean);
          const artist = subParts[0] || 'YouTube Music';
          const durText = subParts.find((p) => /^\d+:\d{2}/.test(p)) || '';
          const album =
            mode === 'songs'
              ? subParts.find(
                (p, idx) =>
                  idx > 0 &&
                  !/^\d+:\d{2}/.test(p) &&
                  !/visualizaciones|views|reproducciones/i.test(p)
              ) || ''
              : '';
          const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const rawThumb = thumbs[thumbs.length - 1]?.url || '';
          const thumbnail = rawThumb
            ? mode === 'songs'
              ? rawThumb.replace(/=w\d+-h\d+[^&]*/i, '=w544-h544-l90-rj')
              : rawThumb.replace(/=w\d+-h\d+[^&]*/i, '=w640-h360-l90-rj')
            : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          if (title) {
            items.push({
              id: vid,
              title,
              artist,
              album,
              uploader: artist,
              duration: parseDurationTextToSec(durText),
              thumbnail,
              source: mode === 'videos' ? 'innertube-video' : 'innertube-song',
            });
          }
        }
      }
      for (const k of Object.keys(node)) walk(node[k]);
    };
    walk(data);
    return items;
  } catch {
    return [];
  }
}

// ── YouTube Audio Extractor & Real-Time Streamer ───────────────────────────
/**
 * Metadatos del vídeo ultra-rápidos vía InnerTube ANDROID_VR + oEmbed (sin spawnear yt-dlp.exe).
 * Devuelve título, canal, duración exacta y miniatura en ~200 ms sin errores de bot-check.
 */
app.get(['/api/youtube/info', '/youtube/info'], async (req, res) => {
  const videoId = (req.query.v || req.query.id || '').toString().trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID de video requerido y válido (ej: ?v=Bd9R1pFlOhQ)' });
  }

  const cached = readInfoCache(videoId);
  if (cached) return res.json(cached);

  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  // 1. Intento primario ultra-rápido: InnerTube player (aporta duración exacta sin ejecutar yt-dlp.exe)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      },
      body: JSON.stringify({
        videoId,
        context: {
          client: {
            clientName: 'ANDROID_VR',
            clientVersion: '1.60.19',
            androidSdkVersion: 32,
            hl: 'es',
            gl: 'US',
          },
        },
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (playerRes.ok) {
      const pData = await playerRes.json();
      const vd = pData?.videoDetails;
      if (vd && vd.title) {
        const uploader = vd.author || 'Artista de YouTube';
        const info = {
          id: vd.videoId || videoId,
          title: vd.title,
          artist: uploader,
          uploader,
          duration: Math.round(Number(vd.lengthSeconds) || 0),
          thumbnail: fallbackThumbnail,
          source: 'innertube',
        };
        writeInfoCache(videoId, info);
        return res.json(info);
      }
    }
  } catch {
    /* degradar a oEmbed sin ruido */
  }

  // 2. Respaldo oficial: oEmbed (título, canal y miniatura sin duración)
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const oembedRes = await fetch(oembedUrl, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (oembedRes.ok) {
      const oembed = await oembedRes.json();
      const uploader = oembed.author_name || 'Artista de YouTube';
      const info = {
        id: videoId,
        title: oembed.title || 'YouTube Track',
        artist: uploader,
        uploader,
        duration: 0,
        thumbnail: oembed.thumbnail_url || fallbackThumbnail,
        source: 'oembed',
      };
      writeInfoCache(videoId, info);
      return res.json(info);
    }
  } catch (err) {
    console.warn('[YouTube Info] oEmbed tampoco respondió:', err.message);
  }

  // 3. Ni yt-dlp ni oEmbed: el vídeo no es accesible (no es un fallo del servidor)
  return res.status(404).json({
    error: 'El vídeo no está disponible o no permite la lectura de sus metadatos.',
    id: videoId,
  });
});

/**
 * Caché LRU corta para subtítulos sincronizados de YouTube (`timedtext` json3).
 */
const ytCaptionsCache = new Map();
const YT_CAPTIONS_CACHE_TTL_MS = 20 * 60 * 1000;
const YT_CAPTIONS_CACHE_MAX = 100;

function readCaptionsCache(key) {
  const hit = ytCaptionsCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > YT_CAPTIONS_CACHE_TTL_MS) {
    ytCaptionsCache.delete(key);
    return null;
  }
  return hit.data;
}

function writeCaptionsCache(key, data) {
  if (ytCaptionsCache.size >= YT_CAPTIONS_CACHE_MAX) {
    const oldest = ytCaptionsCache.keys().next().value;
    if (oldest) ytCaptionsCache.delete(oldest);
  }
  ytCaptionsCache.set(key, { ts: Date.now(), data });
}

function cleanCaptionText(raw) {
  return String(raw || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\[(music|música|applause|aplausos|laughter|risas|cheering)\]/gi, '')
    .replace(/[♪♫]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestCaptionTrack(tracks, preferredLang = 'es') {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const pref = preferredLang.toLowerCase().slice(0, 2);
  const scored = tracks
    .filter((t) => t && typeof t.baseUrl === 'string' && t.baseUrl.length > 0)
    .map((t) => {
      let score = 0;
      const lang = String(t.languageCode || '').toLowerCase();
      const isAuto = t.kind === 'asr';
      if (!isAuto) score += 50; // subtítulos manuales siempre ganan a ASR
      if (lang === pref || lang.startsWith(`${pref}-`)) score += 30;
      else if (lang.startsWith('en') || lang.startsWith('es')) score += 15;
      return { track: t, score, isAuto };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

/**
 * GET /api/youtube/captions?v=<videoId>&lang=es
 * Extrae subtítulos sincronizados reales del vídeo de YouTube vía Innertube `/youtubei/v1/player`
 * + `timedtext` (`fmt=json3`). Nunca responde 404/500 por falta de subtítulos: devuelve `lines: []`.
 */
app.get(['/api/youtube/captions', '/youtube/captions'], async (req, res) => {
  const videoId = (req.query.v || req.query.id || '').toString().trim();
  const preferredLang = (req.query.lang || 'es').toString().trim().slice(0, 5) || 'es';
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID de video inválido' });
  }

  const cacheKey = `${videoId}:${preferredLang}`;
  const cached = readCaptionsCache(cacheKey);
  if (cached) return res.json(cached);

  const emptyPayload = { videoId, lang: '', isAuto: false, synced: false, lines: [] };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    let playerData = null;
    try {
      const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/19.09.37 (Linux; U; Android 11) gzip',
        },
        body: JSON.stringify({
          videoId,
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.09.37',
              hl: preferredLang,
              gl: 'US',
            },
          },
        }),
        signal: controller.signal,
      });
      if (playerRes.ok) {
        playerData = await playerRes.json();
      }
    } finally {
      clearTimeout(timer);
    }

    const captionTracks =
      playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    const chosen = pickBestCaptionTrack(captionTracks, preferredLang);
    if (!chosen) {
      writeCaptionsCache(cacheKey, emptyPayload);
      return res.json(emptyPayload);
    }

    const captionUrl = chosen.track.baseUrl.includes('fmt=')
      ? chosen.track.baseUrl.replace(/fmt=[^&]+/, 'fmt=json3')
      : `${chosen.track.baseUrl}&fmt=json3`;

    const capCtrl = new AbortController();
    const capTimer = setTimeout(() => capCtrl.abort(), 6000);
    let json3 = null;
    try {
      const capRes = await fetch(captionUrl, { signal: capCtrl.signal });
      if (capRes.ok) {
        json3 = await capRes.json();
      }
    } finally {
      clearTimeout(capTimer);
    }

    const events = Array.isArray(json3?.events) ? json3.events : [];
    const lines = [];
    for (const ev of events) {
      if (!ev || typeof ev.tStartMs !== 'number' || !Array.isArray(ev.segs)) continue;
      const startSec = Math.max(0, ev.tStartMs / 1000);
      const durSec = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs / 1000 : 3.0;
      const rawText = ev.segs.map((s) => (typeof s?.utf8 === 'string' ? s.utf8 : '')).join('');
      const text = cleanCaptionText(rawText);
      if (!text) continue;

      const timedSegs = ev.segs.filter((s) => typeof s?.utf8 === 'string' && s.utf8.trim().length > 0);
      let words;
      if (timedSegs.length >= 2 && timedSegs.some((s) => typeof s.tOffsetMs === 'number')) {
        words = timedSegs
          .map((s, idx) => {
            const wText = cleanCaptionText(s.utf8);
            if (!wText) return null;
            const wStart = startSec + (typeof s.tOffsetMs === 'number' ? s.tOffsetMs / 1000 : 0);
            const nextSeg = timedSegs[idx + 1];
            const wEnd =
              nextSeg && typeof nextSeg.tOffsetMs === 'number'
                ? Math.max(wStart + 0.08, startSec + nextSeg.tOffsetMs / 1000)
                : Math.max(wStart + 0.12, startSec + durSec);
            return { text: wText, startTime: Number(wStart.toFixed(3)), endTime: Number(wEnd.toFixed(3)) };
          })
          .filter(Boolean);
        if (words.length < 2) words = undefined;
      }

      const prev = lines[lines.length - 1];
      if (prev && prev.text === text && Math.abs(prev.time - startSec) < 0.8) continue;

      lines.push({
        time: Number(startSec.toFixed(3)),
        text,
        ...(words ? { words } : {}),
      });
    }

    const payload = {
      videoId,
      lang: chosen.track.languageCode || '',
      isAuto: chosen.isAuto,
      synced: lines.length > 0,
      lines,
    };
    writeCaptionsCache(cacheKey, payload);
    return res.json(payload);
  } catch (err) {
    console.warn('[YouTube Captions] Error obteniendo subtítulos:', err?.message || err);
    return res.json(emptyPayload);
  }
});

function findCachedAudioFile(videoId) {
  try {
    // Si la descarga está activa en este momento, no leer archivos parciales
    if (ytDownloadQueue.has(videoId)) {
      return null;
    }

    const files = fs.readdirSync(AUDIO_CACHE_DIR);
    // Excluir terminaciones temporales o parciales
    const match = files.find(f =>
      f.startsWith(`${videoId}.`) &&
      !f.endsWith('.part') &&
      !f.endsWith('.ytdl') &&
      !f.endsWith('.temp')
    );
    if (match) {
      const fullPath = path.join(AUDIO_CACHE_DIR, match);
      const stat = fs.statSync(fullPath);
      // Debe ser un archivo de audio completo (mínimo 50KB)
      if (stat.size > 50000) {
        return { fullPath, size: stat.size, ext: path.extname(match).toLowerCase() };
      }
    }
  } catch (err) {
    console.warn('[Cache Search Error]', err.message);
  }
  return null;
}

// Caché en memoria de streams directos (Audio + Video HD + Muxed) vía cascada InnerTube
// (ANDROID_VR → IOS → TVHTML5 → WEB_REMIX): ANDROID_VR entrega WebM VP9/Opus nativos para Chromium.
const ytInnerTubeStreamCache = new Map(); // videoId -> { audio, audioMp4, videos, muxed, qualities, ua, ts }
const ytSkipSegmentsCache = new Map(); // sb:videoId -> { ts, segments }
const YT_INNERTUBE_CLIENTS = [
  {
    name: 'ANDROID_VR',
    clientId: '28',
    version: '1.65.10',
    ua: 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.65.10',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      osName: 'Android',
      osVersion: '12L',
      hl: 'es',
      gl: 'US',
    },
  },
  {
    name: 'IOS',
    clientId: '5',
    version: '20.10.4',
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
    client: {
      clientName: 'IOS',
      clientVersion: '20.10.4',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '18.3.2.22D82',
      hl: 'es',
      gl: 'US',
    },
  },
  {
    name: 'TVHTML5',
    clientId: '7',
    version: '7.20250101.00.00',
    ua: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version',
    client: {
      clientName: 'TVHTML5',
      clientVersion: '7.20250101.00.00',
      hl: 'es',
      gl: 'US',
    },
  },
  {
    name: 'WEB_REMIX',
    clientId: '67',
    version: '1.20250101.01.00',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    client: {
      clientName: 'WEB_REMIX',
      clientVersion: '1.20250101.01.00',
      hl: 'es',
      gl: 'US',
    },
  },
];

function scoreVideoCodec(mimeType = '') {
  const m = String(mimeType).toLowerCase();
  // VP9/WebM funciona al 100 % en TODOS los builds de Electron/Chromium (sin licencia propietaria H.264)
  // y pesa ~45 % menos bitrate que H.264 a la misma resolución → carga 2× más rápido y sin tirones.
  if (m.includes('vp09') || m.includes('vp9')) return 4;
  if (m.includes('avc1')) return 3;
  if (m.includes('av01')) return 1;
  return 2;
}

/**
 * Técnica ChunkedDataSource (estilo Lelonio/Square):
 * googlevideo.com rechaza Range abiertos (`bytes=0-`) en streams IOS/ANDROID con 403,
 * pero entrega `206 Partial Content` a velocidad máxima cuando cada petición está acotada
 * a bloques de 1–2 MB. Chromium solicita automáticamente el siguiente bloque al reproducir.
 */
function buildChunkedRangeHeader(rawRange, contentLength = 0, chunkBytes = 1572864) {
  return buildUpstreamRangeHeader(rawRange, contentLength, chunkBytes);
}

function pickVideoStreamForQuality(entry, qualityMode = 'high', preferCodec = 'webm') {
  return selectPreferredVideoFormat(entry?.videos, entry?.muxed, qualityMode, preferCodec);
}

async function resolveInnerTubeMediaStreams(videoId, forceRefresh = false, accessToken = null, excludeClients = null) {
  const excluded = excludeClients instanceof Set ? excludeClients : new Set();
  const cached = ytInnerTubeStreamCache.get(videoId);
  if (
    !forceRefresh &&
    excluded.size === 0 &&
    cached &&
    Date.now() - cached.ts < 35 * 60 * 1000
  ) {
    return cached;
  }

  let sawLoginRequired = false;

  for (const profile of YT_INNERTUBE_CLIENTS) {
    if (excluded.has(profile.name)) continue;
    try {
      const headers = {
        'Content-Type': 'application/json',
        'User-Agent': profile.ua,
        'X-YouTube-Client-Name': profile.clientId,
        'X-YouTube-Client-Version': profile.version,
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const r = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            videoId,
            context: {
              client: profile.client,
              ...(profile.thirdParty ? { thirdParty: profile.thirdParty } : {}),
            },
            contentCheckOk: true,
            racyCheckOk: true,
          }),
        },
        6500
      );
      if (!r.ok) continue;
      const data = await r.json();
      if (data?.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') {
        if (data.playabilityStatus.status === 'LOGIN_REQUIRED') sawLoginRequired = true;
        continue;
      }

      const adaptive = Array.isArray(data?.streamingData?.adaptiveFormats)
        ? data.streamingData.adaptiveFormats
        : [];
      const progressive = Array.isArray(data?.streamingData?.formats)
        ? data.streamingData.formats
        : [];

      const rawAudioFormats = adaptive.filter(
        (f) => f && typeof f.url === 'string' && typeof f.mimeType === 'string' && f.mimeType.startsWith('audio/')
      );
      const compatibleAudio = rawAudioFormats.filter((f) => supportedAudioMime(f.mimeType));
      const audioFormats = compatibleAudio.length > 0 ? compatibleAudio : rawAudioFormats;
      const chosenAudio = selectPreferredAudioFormat(audioFormats, 'webm');
      const chosenAudioMp4 = selectPreferredAudioFormat(audioFormats, 'mp4');

      const videoFormats = adaptive
        .filter(
          (f) =>
            f &&
            typeof f.url === 'string' &&
            typeof f.mimeType === 'string' &&
            f.mimeType.startsWith('video/') &&
            Number(f.height || 0) > 0
        )
        .map((f) => ({
          url: f.url,
          mimeType: f.mimeType.split(';')[0].trim() || 'video/webm',
          fullMimeType: f.mimeType,
          height: Number(f.height || 0),
          bitrate: Number(f.bitrate || 0),
          contentLength: Number(f.contentLength || 0) || 0,
          codecScore: scoreVideoCodec(f.mimeType),
          ua: profile.ua,
        }));

      const muxedFormats = progressive
        .filter((f) => f && typeof f.url === 'string' && typeof f.mimeType === 'string' && f.mimeType.startsWith('video/'))
        .map((f) => ({
          url: f.url,
          mimeType: f.mimeType.split(';')[0].trim() || 'video/mp4',
          fullMimeType: f.mimeType,
          height: Number(f.height || 360),
          bitrate: Number(f.bitrate || 0),
          contentLength: Number(f.contentLength || 0) || 0,
          codecScore: scoreVideoCodec(f.mimeType),
          ua: profile.ua,
        }))
        .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);

      if (!chosenAudio && videoFormats.length === 0 && muxedFormats.length === 0) continue;

      const qualities = Array.from(
        new Set([...videoFormats, ...muxedFormats].map((v) => v.height).filter((h) => h >= 240))
      )
        .sort((a, b) => b - a)
        .map((h) => `${h}p`);

      const entry = {
        clientName: profile.name,
        audio: chosenAudio
          ? {
            url: chosenAudio.url,
            mimeType: chosenAudio.mimeType.split(';')[0].trim() || 'audio/webm',
            contentLength: Number(chosenAudio.contentLength || 0) || 0,
            ua: profile.ua,
            clientName: profile.name,
          }
          : null,
        audioMp4: chosenAudioMp4
          ? {
            url: chosenAudioMp4.url,
            mimeType: chosenAudioMp4.mimeType.split(';')[0].trim() || 'audio/mp4',
            contentLength: Number(chosenAudioMp4.contentLength || 0) || 0,
            ua: profile.ua,
            clientName: profile.name,
          }
          : null,
        videos: videoFormats,
        muxed: muxedFormats[0] || null,
        qualities,
        ua: profile.ua,
        ts: Date.now(),
      };

      if (ytInnerTubeStreamCache.size >= 100) {
        const oldest = ytInnerTubeStreamCache.keys().next().value;
        if (oldest) ytInnerTubeStreamCache.delete(oldest);
      }
      ytInnerTubeStreamCache.set(videoId, entry);
      return entry;
    } catch {
      /* probar siguiente cliente InnerTube */
    }
  }
  // Rescate autenticado (estilo SignedInStreams de Square) cuando el vídeo exige sesión de Google
  if (sawLoginRequired && !accessToken && typeof getValidYoutubeAccessToken === 'function') {
    try {
      const ytToken = await getValidYoutubeAccessToken('default');
      if (ytToken) {
        return resolveInnerTubeMediaStreams(videoId, true, ytToken);
      }
    } catch {
      /* sin sesión de Google conectada */
    }
  }
  return null;
}

async function resolveInnerTubeAudioStream(videoId, forceRefresh = false, excludeClients = null, preferCodec = 'webm') {
  const media = await resolveInnerTubeMediaStreams(videoId, forceRefresh, null, excludeClients);
  const chosen = preferCodec === 'mp4' ? media?.audioMp4 || media?.audio : media?.audio || media?.audioMp4;
  if (!chosen?.url) return null;
  return {
    ...chosen,
    clientName: media.clientName || chosen.clientName || '',
    ts: media.ts,
  };
}

// ── Resolvedor de espejos incrustables para vídeos bloqueados (Error 101/150/153: UMPG/VEVO/Sony) ──
const ytEmbeddableMirrorCache = new Map(); // videoId -> { embeddable, videoId, originalVideoId, mirrored, title, duration, ts }
const YT_MIRROR_NOISE_WORDS = new Set([
  'official', 'oficial', 'video', 'audio', 'music', 'musica', 'lyric', 'lyrics', 'letra',
  'hd', '4k', 'hq', 'feat', 'ft', 'featuring', 'prod', 'by', 'x', 'the', 'el', 'la', 'los', 'las',
  'de', 'del', 'y', 'and', 'con', 'en', 'a', 'un', 'una', 'visualizer', 'version',
]);
const YT_MIRROR_BANNED_MODIFIERS = [
  'lofi', 'lo-fi', 'slowed', 'reverb', 'nightcore', '8d', 'karaoke', 'instrumental',
  'cover', 'parodia', 'parody', 'tutorial', 'piano', 'guitar', 'guitarra', 'music box',
  'midi', 'partitura', 'reaction', 'reaccion', 'acapella', 'a capella', 'sped up',
  'speed up', 'chipmunk', 'bass boosted', 'live', 'en vivo', 'concierto', 'concert',
  'tiktok', 'shorts', 'dj ', 'deejay', 'mashup', 'megamix', 'ringtone', '1 hour', '1 hora',
];

function normalizeMirrorText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeMirrorText(str) {
  return normalizeMirrorText(str)
    .split(' ')
    .filter((w) => w.length >= 2 && !YT_MIRROR_NOISE_WORDS.has(w));
}

function cleanMirrorTrackTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/\|.*$/, '')
    .replace(/\((?:official|oficial|audio|video|lyric|lyrics|letra|visualizer|hd|4k)[^)]*\)/gi, '')
    .replace(/\[(?:official|oficial|audio|video|lyric|lyrics|letra|visualizer|hd|4k)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function checkYouTubeEmbeddable(videoId) {
  try {
    const r = await fetchWithTimeout(
      `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Referer: 'http://localhost:5173/',
        },
      },
      4500
    );
    if (!r.ok) return { ok: false, status: `HTTP_${r.status}`, title: '', duration: 0 };
    const html = await r.text();
    const m = html.match(/"embedded_player_response":"((?:[^"\\]|\\.)*)"/);
    if (!m) return { ok: false, status: 'NO_RESPONSE', title: '', duration: 0 };
    const parsed = JSON.parse(JSON.parse(`"${m[1]}"`));
    const status = parsed?.previewPlayabilityStatus?.status || 'UNKNOWN';
    const title = parsed?.embedPreview?.thumbnailPreviewRenderer?.title?.runs?.[0]?.text || '';
    const duration = Number(parsed?.embedPreview?.thumbnailPreviewRenderer?.videoDurationSeconds || 0) || 0;
    return { ok: status === 'OK', status, title, duration };
  } catch {
    return { ok: false, status: 'ERR', title: '', duration: 0 };
  }
}

async function searchYouTubeMirrorCandidates(query) {
  try {
    const r = await fetchWithTimeout(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        },
      },
      5500
    );
    if (!r.ok) return [];
    const html = await r.text();
    const results = [];
    const seen = new Set();
    const rx =
      /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,1800}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"\}/g;
    let m;
    while ((m = rx.exec(html)) !== null && results.length < 18) {
      const id = m[1];
      if (seen.has(id)) continue;
      seen.add(id);
      let title = m[2];
      try {
        title = JSON.parse(`"${m[2]}"`);
      } catch {
        /* mantener título crudo */
      }
      results.push({ id, title });
    }
    return results;
  } catch {
    return [];
  }
}

async function fetchInnerTubeVideoDetails(videoId) {
  try {
    const profile = YT_INNERTUBE_CLIENTS[0];
    const r = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': profile.ua,
          'X-YouTube-Client-Name': profile.clientId,
          'X-YouTube-Client-Version': profile.version,
        },
        body: JSON.stringify({
          videoId,
          context: { client: profile.client },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      },
      4500
    );
    if (!r.ok) return null;
    const data = await r.json();
    const d = data?.videoDetails;
    if (!d) return null;
    return {
      title: String(d.title || ''),
      artist: String(d.author || ''),
      duration: Number(d.lengthSeconds || 0) || 0,
    };
  } catch {
    return null;
  }
}

const ytResolvedCoverCache = new Map(); // videoId -> { url, ts }
const YT_COVER_CANDIDATE_NAMES = ['maxresdefault.jpg', 'hq720.jpg', 'sddefault.jpg', 'hqdefault.jpg'];

app.get(['/api/youtube/cover-resolve', '/youtube/cover-resolve'], async (req, res) => {
  const videoId = String(req.query.v || req.query.id || '').replace(/^yt_/, '').trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: 'videoId inválido' });
  }
  const hit = ytResolvedCoverCache.get(videoId);
  if (hit && Date.now() - hit.ts < 6 * 60 * 60 * 1000) {
    return res.json({ videoId, url: hit.url, cached: true });
  }
  for (const name of YT_COVER_CANDIDATE_NAMES) {
    const candidate = `https://i.ytimg.com/vi/${videoId}/${name}`;
    try {
      const r = await fetchWithTimeout(candidate, { method: 'HEAD' }, 1800);
      if (r.ok) {
        const len = Number(r.headers.get('content-length') || 0);
        // YouTube devuelve placeholder gris 120×90 (~1097 bytes) cuando maxresdefault no existe
        if (name === 'maxresdefault.jpg' && len > 0 && len < 2200) {
          continue;
        }
        if (ytResolvedCoverCache.size >= 400) {
          const oldest = ytResolvedCoverCache.keys().next().value;
          if (oldest) ytResolvedCoverCache.delete(oldest);
        }
        ytResolvedCoverCache.set(videoId, { url: candidate, ts: Date.now() });
        return res.json({ videoId, url: candidate, cached: false });
      }
    } catch {
      /* probar siguiente resolución */
    }
  }
  const fallback = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  ytResolvedCoverCache.set(videoId, { url: fallback, ts: Date.now() });
  return res.json({ videoId, url: fallback, cached: false });
});

app.get(['/api/youtube/embeddable-mirror', '/youtube/embeddable-mirror'], async (req, res) => {
  const videoId = (req.query.v || req.query.id || '').toString().trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID de video requerido y válido' });
  }

  const excludeSet = new Set(
    (req.query.exclude || '')
      .toString()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  excludeSet.add(videoId);

  const cached = ytEmbeddableMirrorCache.get(videoId);
  if (
    cached &&
    Date.now() - cached.ts < 30 * 60 * 1000 &&
    cached.videoId &&
    !excludeSet.has(cached.videoId)
  ) {
    return res.json(cached);
  }

  // 1. Verificar primero si el propio vídeo es incrustable (por si fue fallo transitorio)
  const selfCheck = await checkYouTubeEmbeddable(videoId);
  if (selfCheck.ok && !(req.query.exclude || '').toString().includes(videoId)) {
    return res.json({
      embeddable: true,
      videoId,
      originalVideoId: videoId,
      mirrored: false,
      title: selfCheck.title,
      duration: selfCheck.duration,
    });
  }

  // 2. Obtener título, artista y duración reales para buscar el espejo exacto de la misma canción
  let rawTitle = (req.query.title || '').toString().trim();
  let rawArtist = (req.query.artist || '').toString().trim();
  let origDuration = Number(req.query.duration || 0) || 0;
  if (!rawTitle || !origDuration) {
    const details = await fetchInnerTubeVideoDetails(videoId);
    if (details) {
      if (!rawTitle) rawTitle = details.title;
      if (!rawArtist) rawArtist = details.artist;
      if (!origDuration) origDuration = details.duration;
    }
  }
  if (!rawTitle) {
    return res.json({ embeddable: false, videoId: '', originalVideoId: videoId, mirrored: false });
  }

  const cleanedTitle = cleanMirrorTrackTitle(rawTitle);
  const origCombined = `${cleanedTitle} ${rawArtist}`.trim();
  const origNorm = normalizeMirrorText(origCombined);
  const titleTokens = tokenizeMirrorText(cleanedTitle);
  const artistTokens = tokenizeMirrorText(rawArtist).filter((t) => !titleTokens.includes(t));
  const origHasRemix = /\bremix\b/.test(origNorm);

  // Evitar repetir el artista si ya está dentro del título (p. ej. "BAD BUNNY x JHAY CORTEZ - ...")
  const queryBase =
    artistTokens.length > 0 && !normalizeMirrorText(cleanedTitle).includes(normalizeMirrorText(rawArtist))
      ? `${cleanedTitle} ${rawArtist}`
      : cleanedTitle;

  const queries = [
    queryBase,
    `${queryBase} lyrics`,
    `${queryBase} letra`,
  ];

  const pool = new Map();
  const searchBatches = await Promise.all(queries.map((q) => searchYouTubeMirrorCandidates(q)));
  for (const list of searchBatches) {
    for (const item of list) {
      if (excludeSet.has(item.id) || pool.has(item.id)) continue;
      pool.set(item.id, item);
    }
  }

  const scored = [];
  for (const cand of pool.values()) {
    const cNorm = normalizeMirrorText(cand.title);
    let banned = false;
    for (const bad of YT_MIRROR_BANNED_MODIFIERS) {
      if (cNorm.includes(bad) && !origNorm.includes(bad)) {
        banned = true;
        break;
      }
    }
    if (banned) continue;

    // Si el tema original es un Remix, descartar la versión solista sin remix ni colaboradores
    const cTokens = new Set(tokenizeMirrorText(cand.title));
    const titleMatches = titleTokens.filter((t) => cTokens.has(t)).length;
    const overlap = titleTokens.length > 0 ? titleMatches / titleTokens.length : 0;
    if (overlap < 0.5) continue;
    if (origHasRemix && !/\bremix\b/.test(cNorm) && overlap < 0.72) continue;

    let score = overlap * 100;
    if (origHasRemix && /\bremix\b/.test(cNorm)) score += 28;
    if (artistTokens.some((t) => cTokens.has(t))) score += 12;
    if (/\blyrics\b|\bletra\b|\baudio\b|\btranslation\b|\bsub\b/.test(cNorm)) score += 10;
    scored.push({ ...cand, score });
  }

  scored.sort((a, b) => b.score - a.score);
  const topCandidates = scored.slice(0, 16);

  const verified = await Promise.all(
    topCandidates.map(async (c) => {
      const emb = await checkYouTubeEmbeddable(c.id);
      if (!emb.ok) return null;
      let finalScore = c.score;
      if (origDuration > 30 && emb.duration > 30) {
        const diff = Math.abs(emb.duration - origDuration);
        if (diff > 65) return null;
        finalScore += Math.max(0, 30 - diff * 0.5);
      } else if (emb.duration > 0 && emb.duration < 60 && origDuration > 90) {
        return null;
      }
      return {
        id: c.id,
        title: emb.title || c.title,
        duration: emb.duration || origDuration,
        finalScore,
      };
    })
  );

  const best = verified.filter(Boolean).sort((a, b) => b.finalScore - a.finalScore)[0] || null;
  if (!best) {
    return res.json({ embeddable: false, videoId: '', originalVideoId: videoId, mirrored: false });
  }

  const payload = {
    embeddable: true,
    videoId: best.id,
    originalVideoId: videoId,
    mirrored: true,
    title: best.title,
    duration: best.duration,
    ts: Date.now(),
  };
  if (ytEmbeddableMirrorCache.size >= 200) {
    const oldest = ytEmbeddableMirrorCache.keys().next().value;
    if (oldest) ytEmbeddableMirrorCache.delete(oldest);
  }
  ytEmbeddableMirrorCache.set(videoId, payload);
  return res.json(payload);
});

/** Metadatos de calidades reales disponibles vía InnerTube (sin spawnear yt-dlp). */
app.get(['/api/youtube/skip-segments', '/youtube/skip-segments'], async (req, res) => {
  const videoId = String(req.query.v || req.query.videoID || '').trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.json({ segments: [] });
  }
  const cacheKey = `sb:${videoId}`;
  const hit = ytSkipSegmentsCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < 30 * 60 * 1000) {
    return res.json({ segments: hit.segments });
  }
  try {
    const categories = encodeURIComponent(
      JSON.stringify(['music_offtopic', 'sponsor', 'intro', 'outro', 'selfpromo'])
    );
    const resp = await fetchWithTimeout(
      `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`,
      {},
      3500
    );
    if (!resp.ok) {
      if (ytSkipSegmentsCache.size >= 200) {
        const oldest = ytSkipSegmentsCache.keys().next().value;
        if (oldest) ytSkipSegmentsCache.delete(oldest);
      }
      ytSkipSegmentsCache.set(cacheKey, { ts: Date.now(), segments: [] });
      return res.json({ segments: [] });
    }
    const data = await resp.json();
    const segments = (Array.isArray(data) ? data : [])
      .filter((s) => Array.isArray(s?.segment) && s.segment.length === 2)
      .map((s) => ({
        start: Number(s.segment[0]) || 0,
        end: Number(s.segment[1]) || 0,
        category: String(s.category || 'music_offtopic'),
      }))
      .filter((s) => s.end - s.start >= 2);
    if (ytSkipSegmentsCache.size >= 200) {
      const oldest = ytSkipSegmentsCache.keys().next().value;
      if (oldest) ytSkipSegmentsCache.delete(oldest);
    }
    ytSkipSegmentsCache.set(cacheKey, { ts: Date.now(), segments });
    return res.json({ segments });
  } catch {
    return res.json({ segments: [] });
  }
});

app.get(['/api/youtube/streams-meta', '/youtube/streams-meta'], async (req, res) => {
  const videoId = (req.query.v || req.query.id || '').toString().trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID de video inválido' });
  }
  const media = await resolveInnerTubeMediaStreams(videoId, false);
  if (!media) {
    return res.json({ videoId, qualities: [], hasVideo: false, hasMuxed: false, hasAudio: false });
  }
  return res.json({
    videoId,
    qualities: media.qualities,
    hasVideo: media.videos.length > 0 || Boolean(media.muxed),
    hasMuxed: Boolean(media.muxed),
    hasAudio: Boolean(media.audio),
  });
});

/**
 * Proxy de stream de vídeo directo InnerTube (1080p / 720p / 360p) estilo Square.
 * Evita por completo los errores 101/150 del IFrame incrustado y soporta Range / 206 para seek instantáneo.
 */
app.get(['/api/youtube/video-stream', '/youtube/video-stream'], async (req, res) => {
  const videoId = (req.query.v || req.query.id || '').toString().trim();
  if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'ID de video requerido y válido' });
  }
  const qualityRaw = (req.query.q || 'high').toString().trim().toLowerCase();
  const qualityMode = qualityRaw === 'saver' || qualityRaw === 'medium' ? qualityRaw : 'high';
  const mode = (req.query.mode || 'video').toString().trim().toLowerCase();
  const codecPref = (req.query.codec || 'webm').toString().trim().toLowerCase() === 'mp4' ? 'mp4' : 'webm';
  const forceRefresh = req.query.refresh === '1';
  if (forceRefresh) ytInnerTubeStreamCache.delete(videoId);

  const upstreamCtrl = new AbortController();
  let nodeStream = null;
  let pipingStarted = false;
  let cleaned = false;
  const onReqAborted = () => cleanupAbort();
  const onResClose = () => {
    if (!res.writableEnded) cleanupAbort();
    else detach();
  };
  const detach = () => {
    req.off('aborted', onReqAborted);
    res.off('close', onResClose);
    res.off('finish', detach);
    res.off('error', cleanupAbort);
  };
  const cleanupAbort = () => {
    if (cleaned) return;
    cleaned = true;
    detach();
    if (!upstreamCtrl.signal.aborted) upstreamCtrl.abort();
    if (nodeStream && !nodeStream.destroyed) {
      try {
        nodeStream.destroy();
      } catch {
        /* ignorar */
      }
    }
  };
  req.once('aborted', onReqAborted);
  res.once('close', onResClose);

  try {
    const isInitialSlice = !req.headers.range || /^bytes=0-/i.test(String(req.headers.range));
    const chunkSize = isInitialSlice ? 1048576 : 2621440;

    const result = await fetchYouTubeStreamWithRotation({
      videoId,
      expectedKind: 'video',
      clientRange: req.headers.range,
      forceRefresh,
      chunkBytes: chunkSize,
      signal: upstreamCtrl.signal,
      invalidateCache: (id) => ytInnerTubeStreamCache.delete(id),
      resolveStream: async (id, needRefresh, excluded) => {
        const media = await resolveInnerTubeMediaStreams(id, needRefresh, null, excluded);
        if (!media) return null;
        const chosen =
          mode === 'muxed'
            ? media.muxed || pickVideoStreamForQuality(media, qualityMode, codecPref)
            : pickVideoStreamForQuality(media, qualityMode, codecPref);
        if (!chosen?.url) return null;
        return {
          ...chosen,
          ua: chosen.ua || media.ua,
          clientName: media.clientName || '',
        };
      },
    });

    if (result.aborted) return;
    if (!result.ok || !result.body) {
      if (!res.headersSent) {
        return res.status(503).json({ error: 'Video stream directo no disponible' });
      }
      return;
    }

    const outHeaders = {
      ...result.headers,
      'X-Aura-Video-Height': String(result.resolved?.height || 0),
    };
    res.writeHead(result.status, outHeaders);
    const { Readable } = await import('node:stream');
    nodeStream = Readable.fromWeb(result.body);
    pipingStarted = true;
    res.once('finish', detach);
    res.once('error', cleanupAbort);
    nodeStream.once('end', detach);
    nodeStream.on('error', (streamErr) => {
      if (streamErr?.name !== 'AbortError' && streamErr?.code !== 'ECONNRESET') {
        console.debug('[YouTube Video Stream] Error de stream:', streamErr?.message || streamErr);
      }
      cleanupAbort();
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (err?.name === 'AbortError' || err?.code === 'ECONNRESET') return;
    if (!res.headersSent) {
      res.status(503).json({ error: 'Error al transmitir video directo' });
    }
  } finally {
    if (!pipingStarted) detach();
  }
});

app.get(['/api/youtube/stream', '/youtube/stream'], async (req, res) => {
  try {
    if (req.query.check === '1') {
      return res.json({
        hasBackend: true,
        engine: fs.existsSync(YTDLP_BIN) ? 'innertube+ytdlp' : 'innertube-opus',
      });
    }

    const videoId = (req.query.v || req.query.id || '').toString().trim();
    if (!videoId || !/^[a-zA-Z0-9_-]{8,20}$/.test(videoId)) {
      return res.status(400).json({ error: 'ID de video requerido y válido' });
    }

    const forceRefresh = req.query.refresh === '1';
    const codecPref = (req.query.codec || 'webm').toString().trim().toLowerCase() === 'mp4' ? 'mp4' : 'webm';
    if (forceRefresh) {
      ytInnerTubeStreamCache.delete(videoId);
    }

    // 1. Caché local en disco si ya existe (salvo cuando el cliente exige ?refresh=1)
    let cached = forceRefresh ? null : findCachedAudioFile(videoId);

    // 2. Proxy directo InnerTube con soporte estricto HTTP Range/206 y rotación ante 403/404/410/HTML
    if (!cached) {
      const upstreamCtrl = new AbortController();
      let nodeStream = null;
      let pipingStarted = false;
      let cleaned = false;
      const onReqAborted = () => cleanupAbort();
      const onResClose = () => {
        if (!res.writableEnded) cleanupAbort();
        else detach();
      };
      const detach = () => {
        req.off('aborted', onReqAborted);
        res.off('close', onResClose);
        res.off('finish', detach);
        res.off('error', cleanupAbort);
      };
      const cleanupAbort = () => {
        if (cleaned) return;
        cleaned = true;
        detach();
        if (!upstreamCtrl.signal.aborted) upstreamCtrl.abort();
        if (nodeStream && !nodeStream.destroyed) {
          try {
            nodeStream.destroy();
          } catch {
            /* ignorar */
          }
        }
      };
      req.once('aborted', onReqAborted);
      res.once('close', onResClose);

      try {
        const result = await fetchYouTubeStreamWithRotation({
          videoId,
          expectedKind: 'audio',
          clientRange: req.headers.range,
          forceRefresh,
          // googlevideo.com rechaza Range > 1 MB con HTTP 403 en streams IOS/ANDROID
          chunkBytes: 1048576,
          signal: upstreamCtrl.signal,
          invalidateCache: (id) => ytInnerTubeStreamCache.delete(id),
          resolveStream: (id, needRefresh, excluded) =>
            resolveInnerTubeAudioStream(id, needRefresh, excluded, codecPref),
        });

        if (result.aborted) return;
        if (result.ok && result.body) {
          res.writeHead(result.status, result.headers);
          const { Readable } = await import('node:stream');
          nodeStream = Readable.fromWeb(result.body);
          pipingStarted = true;
          res.once('finish', detach);
          res.once('error', cleanupAbort);
          nodeStream.once('end', detach);
          nodeStream.on('error', (streamErr) => {
            if (streamErr?.name !== 'AbortError' && streamErr?.code !== 'ECONNRESET') {
              console.debug('[YouTube Audio Stream] Error de stream:', streamErr?.message || streamErr);
            }
            cleanupAbort();
            if (!res.writableEnded) res.end();
          });
          nodeStream.pipe(res);
          return;
        }
      } catch (proxyErr) {
        if (proxyErr?.name === 'AbortError' || proxyErr?.code === 'ECONNRESET') return;
        console.warn('[YouTube InnerTube Proxy] Fallback a yt-dlp:', proxyErr?.message || proxyErr);
      } finally {
        if (!pipingStarted) detach();
      }
    }

    if (!cached && !fs.existsSync(YTDLP_BIN)) {
      await ensureYtDlpBinary();
    }
    if (!cached && !fs.existsSync(YTDLP_BIN)) {
      return res.status(503).json({ error: 'Stream directo no disponible para este video' });
    }

    if (!cached) {
      // Si ya se está descargando este video, esperar la descarga existente
      let downloadPromise = ytDownloadQueue.get(videoId);
      if (!downloadPromise) {
        console.log(`[YouTube Engine] Descargando stream nativo de audio para: ${videoId}...`);
        const url = `https://www.youtube.com/watch?v=${videoId}`;
        const ytTmpDir = path.join(CACHE_ROOT, 'tmp');
        try {
          if (!fs.existsSync(ytTmpDir)) fs.mkdirSync(ytTmpDir, { recursive: true });
        } catch {
          /* ignorar */
        }
        downloadPromise = execFileAsync(YTDLP_BIN, [
          ...ytDlpCommonArgs(),
          '-f', '251/250/249/bestaudio[ext=webm]/bestaudio[acodec^=opus]/140/ba',
          '--no-playlist',
          '--output', path.join(AUDIO_CACHE_DIR, `${videoId}.%(ext)s`),
          url
        ], {
          timeout: 60000,
          env: ytDlpEnv({ TEMP: ytTmpDir, TMP: ytTmpDir, TMPDIR: ytTmpDir }),
        })
          .then(() => {
            ytDownloadQueue.delete(videoId);
            return findCachedAudioFile(videoId);
          })
          .catch((err) => {
            ytDownloadQueue.delete(videoId);
            throw err;
          });
        ytDownloadQueue.set(videoId, downloadPromise);
      }

      try {
        cached = await downloadPromise;
      } catch (dlErr) {
        const msg = String(dlErr?.stderr || dlErr?.message || '');
        if (/403|Forbidden|JavaScript runtime|Sign in/i.test(msg)) void maybeUpdateYtDlp('HTTP 403');
        return res.status(503).json({ error: 'Stream directo no disponible para este video' });
      }
    }

    if (!cached) {
      return res.status(500).json({ error: 'No se pudo obtener el archivo de audio para este video' });
    }

    const { fullPath, size: fileSize, ext } = cached;
    let contentType = 'audio/webm; codecs=opus';
    if (ext === '.m4a' || ext === '.mp4') contentType = 'audio/mp4';
    else if (ext === '.mp3') contentType = 'audio/mpeg';

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Accept');
    res.setHeader('Content-Type', contentType);

    const range = req.headers.range;
    if (range) {
      const parsedRange = parseByteRange(range, fileSize);
      if (parsedRange?.invalid) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      const start = parsedRange ? parsedRange.start : 0;
      const end = parsedRange ? parsedRange.end : fileSize - 1;

      if (start >= fileSize || end >= fileSize || start > end) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }

      const chunksize = (end - start) + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': chunksize,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Content-Type': contentType,
      });

      const stream = fs.createReadStream(fullPath, { start, end });
      req.on('close', () => stream.destroy());
      stream.pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': contentType,
      });

      const stream = fs.createReadStream(fullPath);
      req.on('close', () => stream.destroy());
      stream.pipe(res);
    }
  } catch (err) {
    console.warn('[YouTube Stream Setup Error]', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Error al inicializar el stream: ' + err.message });
    }
  }
});

// Register
app.post(['/auth/register', '/api/auth/register'], async (req, res) => {
  try {
    const { username, email, password, genres } = req.body || {};

    if (!username || typeof username !== 'string' || username.trim().length < 3) {
      return res.status(400).json({ error: 'El nombre de usuario debe tener al menos 3 caracteres.' });
    }

    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
      return res.status(400).json({ error: 'Formato de correo electrónico inválido.' });
    }

    if (!password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener un mínimo de 8 caracteres.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (usersDb.has(cleanEmail)) {
      return res.status(400).json({ error: 'Ya existe una cuenta con ese correo electrónico.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const userId = `usr_${crypto.randomBytes(5).toString('hex')}`;
    const newUser = {
      id: userId,
      username: username.trim(),
      email: cleanEmail,
      passwordHash,
      role: 'user',
      genres: Array.isArray(genres) ? genres : [],
      isActive: true,
      createdAt: new Date().toISOString(),
      lastLogin: new Date().toISOString(),
    };

    usersDb.set(cleanEmail, newUser);
    saveUsersToDisk();

    const token = jwt.sign(
      { userId, username: newUser.username, email: cleanEmail, role: 'user' },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({ token, userId, username: newUser.username, email: cleanEmail });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login
app.post(['/auth/login', '/api/auth/login'], loginRateLimit, async (req, res) => {
  try {
    const { email, username, password } = req.body || {};
    const identifier = (email || username || '').trim();

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Identificador y contraseña requeridos.' });
    }

    let user = usersDb.get(identifier.toLowerCase());
    if (!user) {
      // Look up by username
      for (const u of usersDb.values()) {
        if (u.username.toLowerCase() === identifier.toLowerCase() || u.email.toLowerCase() === identifier.toLowerCase()) {
          user = u;
          break;
        }
      }
    }

    if (!user) {
      return res.status(400).json({ error: 'Credenciales inválidas.' });
    }

    if (user.isActive === false) {
      return res.status(403).json({ error: 'Esta cuenta ha sido desactivada o bloqueada por un administrador.' });
    }

    // STRICT BCRYPT COMPARE ONLY (Zero plaintext fallback)
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Credenciales inválidas.' });
    }

    // Reset failed login attempts on successful auth
    const ip = req.ip || req.connection?.remoteAddress || 'unknown';
    loginAttempts.delete(ip);

    // Update lastLogin
    user.lastLogin = new Date().toISOString();
    saveUsersToDisk();

    const token = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token,
      userId: user.id,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Verify Token
app.get(['/auth/verify', '/api/auth/verify'], authMiddleware, (req, res) => {
  const userId = req.user.userId || req.user.id;
  let fullUser = null;
  for (const u of usersDb.values()) {
    if (u.id === userId || u.email === req.user.email) {
      fullUser = u;
      break;
    }
  }

  res.json({
    valid: true,
    user: fullUser
      ? {
        id: fullUser.id,
        username: fullUser.username,
        email: fullUser.email,
        role: fullUser.role,
        genres: fullUser.genres || [],
        createdAt: fullUser.createdAt,
      }
      : req.user,
  });
});

// Get User Profile (Protected)
app.get(['/auth/profile', '/api/auth/profile'], authMiddleware, (req, res) => {
  const userId = req.user.userId || req.user.id;
  for (const u of usersDb.values()) {
    if (u.id === userId || u.email === req.user.email) {
      return res.json({
        id: u.id,
        username: u.username,
        email: u.email,
        role: u.role,
        genres: u.genres || [],
        createdAt: u.createdAt,
        lastLogin: u.lastLogin,
      });
    }
  }
  res.status(404).json({ error: 'Usuario no encontrado' });
});

// Update User Profile (Protected)
app.put(['/auth/profile', '/api/auth/profile'], authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const { username, genres, password } = req.body || {};

  let targetUser = null;
  for (const u of usersDb.values()) {
    if (u.id === userId || u.email === req.user.email) {
      targetUser = u;
      break;
    }
  }

  if (!targetUser) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  if (username && typeof username === 'string' && username.trim().length >= 3) {
    targetUser.username = username.trim();
  }

  if (Array.isArray(genres)) {
    targetUser.genres = genres;
  }

  if (password && typeof password === 'string' && password.length >= 8) {
    targetUser.passwordHash = await bcrypt.hash(password, 12);
  }

  saveUsersToDisk();

  res.json({
    success: true,
    message: 'Perfil actualizado correctamente',
    user: {
      id: targetUser.id,
      username: targetUser.username,
      email: targetUser.email,
      role: targetUser.role,
      genres: targetUser.genres || [],
    },
  });
});

// ── Persistencia durable de playlists locales en DATA_DIR (sobrevive actualizaciones y limpieza de caché) ──
const USER_PLAYLISTS_FILE = path.join(DATA_DIR, 'user-playlists.json');

function sanitizeServerPlaylistTrack(t) {
  if (!t || typeof t !== 'object' || !t.id) return null;
  const cleanUrl = typeof t.url === 'string' && !t.url.startsWith('blob:') ? t.url : undefined;
  return {
    id: String(t.id),
    title: String(t.title || 'Pista desconocida').slice(0, 240),
    artist: String(t.artist || 'Aura3D').slice(0, 200),
    album: t.album ? String(t.album).slice(0, 200) : undefined,
    duration: Number.isFinite(Number(t.duration)) ? Number(t.duration) : 0,
    sourceType: typeof t.sourceType === 'string' ? t.sourceType : 'local',
    url: cleanUrl,
    youtubeId: t.youtubeId ? String(t.youtubeId) : undefined,
    spotifyUri: t.spotifyUri ? String(t.spotifyUri) : undefined,
    coverUrl: t.coverUrl ? String(t.coverUrl) : undefined,
    addedAt: Number.isFinite(Number(t.addedAt)) ? Number(t.addedAt) : Date.now(),
    isFavorite: Boolean(t.isFavorite),
  };
}

function sanitizeServerPlaylists(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((pl) => pl && typeof pl === 'object' && pl.id)
    .slice(0, 200)
    .map((pl) => ({
      id: String(pl.id).slice(0, 120),
      name: String(pl.name || 'Playlist').trim().slice(0, 120) || 'Playlist',
      createdAt: Number.isFinite(Number(pl.createdAt)) ? Number(pl.createdAt) : Date.now(),
      tracks: Array.isArray(pl.tracks)
        ? pl.tracks.slice(0, 2000).map(sanitizeServerPlaylistTrack).filter(Boolean)
        : [],
    }));
}

app.get('/api/user/playlists', (_req, res) => {
  try {
    if (!fs.existsSync(USER_PLAYLISTS_FILE)) {
      return res.json({ playlists: [] });
    }
    const raw = fs.readFileSync(USER_PLAYLISTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return res.json({ playlists: sanitizeServerPlaylists(parsed) });
  } catch (err) {
    return res.json({ playlists: [], warning: String(err?.message || '') });
  }
});

app.put('/api/user/playlists', (req, res) => {
  try {
    const incoming = req.body?.playlists;
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Se esperaba un arreglo de playlists.' });
    }
    const sanitized = sanitizeServerPlaylists(incoming);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${USER_PLAYLISTS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(sanitized, null, 2), 'utf8');
    fs.renameSync(tmpFile, USER_PLAYLISTS_FILE);
    return res.json({ ok: true, count: sanitized.length });
  } catch (err) {
    return res.status(500).json({ error: String(err?.message || 'No se pudo guardar playlists') });
  }
});

// Delete Own Account (Protected)
app.delete(['/auth/profile', '/api/auth/profile'], authMiddleware, (req, res) => {
  const userId = req.user.userId || req.user.id;
  let targetKey = null;
  let targetUser = null;

  for (const [key, u] of usersDb.entries()) {
    if (u.id === userId || u.email === req.user.email) {
      targetKey = key;
      targetUser = u;
      break;
    }
  }

  if (!targetUser || !targetKey) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  if (targetUser.role === 'superadmin') {
    return res.status(403).json({ error: 'No se puede eliminar la cuenta principal de superadministrador' });
  }

  usersDb.delete(targetKey);
  saveUsersToDisk();

  res.json({ success: true, message: 'Cuenta eliminada exitosamente' });
});

// Guest / Client Anonymous Session Token for Instant Spotify Usage
app.post(['/auth/session', '/api/auth/session'], (req, res) => {
  const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const token = jwt.sign(
    { userId, username: 'AuraUser', role: 'user' },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
  res.json({ token, userId });
});

// ═════════════════════════════════════════════════════════════════════════════
// ── 8. SPOTIFY OAUTH 2.0 (PKCE) & TRANSPORT CONTROLS (ZERO-TOKEN FRONTEND) ───
// ═════════════════════════════════════════════════════════════════════════════

const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID || '';
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET || '';
const SPOTIFY_REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI || 'http://127.0.0.1:4000/api/spotify/callback';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const SPOTIFY_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-read-recently-played',
  'user-top-read',
  'user-follow-read',
  'user-library-read',
  'user-library-modify',
  'user-read-private',
].join(' ');

// In-Memory Spotify Auth Sessions: state -> { userId, codeVerifier, createdAt }
const spotifyAuthSessions = new Map();

// Spotify Tokens persistidos en disco local (server/data/ ignorado en git) para sobrevivir reinicios
// NEVER exposed to client/frontend
const userSpotifyTokens = new Map();

function saveSpotifyTokensToDisk() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const obj = Object.fromEntries(userSpotifyTokens.entries());
    fs.writeFileSync(SPOTIFY_TOKENS_FILE, JSON.stringify(obj, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Spotify Storage] Error al guardar tokens:', err.message);
  }
}

function loadSpotifyTokensFromDisk() {
  try {
    if (!fs.existsSync(SPOTIFY_TOKENS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(SPOTIFY_TOKENS_FILE, 'utf-8'));
    if (raw && typeof raw === 'object') {
      for (const [uid, tok] of Object.entries(raw)) {
        if (tok && typeof tok === 'object' && tok.refreshToken) {
          userSpotifyTokens.set(uid, tok);
        }
      }
      if (userSpotifyTokens.size > 0) {
        console.log(`[Spotify Storage] ${userSpotifyTokens.size} sesión(es) de Spotify restauradas desde disco.`);
      }
    }
  } catch (err) {
    console.warn('[Spotify Storage] Error al cargar tokens:', err.message);
  }
}

loadSpotifyTokensFromDisk();

// Periodically clean up stale PKCE auth sessions (> 10 mins old)
setInterval(() => {
  const now = Date.now();
  for (const [state, sess] of spotifyAuthSessions.entries()) {
    if (now - sess.createdAt > 10 * 60 * 1000) {
      spotifyAuthSessions.delete(state);
    }
  }
}, 5 * 60 * 1000);

// PKCE Cryptographic Helpers using native node:crypto
function generateCodeVerifier() {
  return crypto.randomBytes(32).toString('base64url');
}

function generateCodeChallenge(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

function resolveSpotifyUserKey(userId) {
  if (userSpotifyTokens.has(userId)) return userId;
  // En app de escritorio monousuario, reutiliza la sesión Spotify ya guardada si rotó el JWT invitado
  if (IS_DESKTOP_APP && userSpotifyTokens.size > 0) {
    const keys = Array.from(userSpotifyTokens.keys());
    return keys[keys.length - 1];
  }
  return null;
}

/**
 * Mutex por usuario para serializar el refresh de tokens de Spotify.
 * Spotify rota el `refresh_token`; si dos peticiones refrescan en paralelo, la segunda
 * recibe `400 invalid_grant` y cierra la sesión. Con esta promesa compartida solo existe
 * un refresh activo a la vez por usuario.
 */
const spotifyRefreshLocks = new Map();

/**
 * Retrieve a valid Spotify Access Token for the user.
 * Automatically refreshes using refresh_token when expired (serialized via per-user Mutex).
 */
async function getValidSpotifyToken(userId) {
  const resolvedKey = resolveSpotifyUserKey(userId);
  const tokenData = resolvedKey ? userSpotifyTokens.get(resolvedKey) : null;
  if (!tokenData || !tokenData.refreshToken) {
    return null;
  }

  // Return existing token if valid for more than 45 seconds
  if (tokenData.accessToken && tokenData.expiresAt > Date.now() + 45000) {
    return tokenData.accessToken;
  }

  // Si ya hay un refresh en curso para este usuario, esperar la misma promesa (Mutex)
  const existingLock = spotifyRefreshLocks.get(resolvedKey);
  if (existingLock) {
    return existingLock;
  }

  const refreshPromise = (async () => {
    try {
      const latestData = userSpotifyTokens.get(resolvedKey);
      if (!latestData || !latestData.refreshToken) return null;
      if (latestData.accessToken && latestData.expiresAt > Date.now() + 45000) {
        return latestData.accessToken;
      }

      let response;
      const customPkceClientId = latestData.clientId && typeof latestData.clientId === 'string' ? latestData.clientId : null;
      if (!customPkceClientId && !SPOTIFY_CLIENT_ID && OAUTH_WORKER_URL) {
        response = await fetch(`${OAUTH_WORKER_URL}/spotify/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: latestData.refreshToken }),
        });
      } else {
        const effectiveClientId = customPkceClientId || SPOTIFY_CLIENT_ID;
        const bodyParams = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: latestData.refreshToken,
          client_id: effectiveClientId,
        });

        const headers = {
          'Content-Type': 'application/x-www-form-urlencoded',
        };

        // Flujo PKCE con Client ID propio (estilo Square WebApiAccount.kt): sin client_secret
        if (!customPkceClientId && SPOTIFY_CLIENT_SECRET) {
          headers['Authorization'] =
            'Basic ' + Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString('base64');
        }

        response = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers,
          body: bodyParams.toString(),
        });
      }

      if (!response.ok) {
        const errBody = await response.text();
        console.error('[Spotify Refresh Error]', response.status, errBody);
        if (response.status === 400 || response.status === 401) {
          userSpotifyTokens.delete(resolvedKey);
          saveSpotifyTokensToDisk();
        }
        return null;
      }

      const data = await response.json();
      latestData.accessToken = data.access_token;
      if (data.refresh_token) {
        latestData.refreshToken = data.refresh_token;
      }
      latestData.expiresAt = Date.now() + (Number(data.expires_in || 3600) - 60) * 1000;
      userSpotifyTokens.set(resolvedKey, latestData);
      saveSpotifyTokensToDisk();
      return latestData.accessToken;
    } catch (err) {
      console.error('[Spotify Refresh Exception]', err);
      return null;
    } finally {
      spotifyRefreshLocks.delete(resolvedKey);
    }
  })();

  spotifyRefreshLocks.set(resolvedKey, refreshPromise);
  return refreshPromise;
}

/**
 * Execute an authenticated Spotify API request with automatic 401 retry on token expiry,
 * 9s network timeout protection, and single 429 Retry-After backoff (capped at 3s).
 */
async function spotifyApiRequest(userId, endpoint, method = 'GET', body = null) {
  let token = await getValidSpotifyToken(userId);
  if (!token) {
    return { status: 401, data: { error: 'spotify_not_connected' } };
  }

  const exec = async (t) => {
    const opts = {
      method,
      headers: {
        Authorization: `Bearer ${t}`,
      },
    };
    if (body && (method === 'POST' || method === 'PUT')) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetchWithTimeout(`https://api.spotify.com/v1${endpoint}`, opts, 9000);
  };

  let res;
  try {
    res = await exec(token);

    // If 401, token might have been invalidated; force refresh and retry once
    if (res.status === 401) {
      const resolvedKey = resolveSpotifyUserKey(userId);
      const tokenData = resolvedKey ? userSpotifyTokens.get(resolvedKey) : null;
      if (tokenData) tokenData.expiresAt = 0;
      token = await getValidSpotifyToken(userId);
      if (token) {
        res = await exec(token);
      }
    }

    // If 429 Too Many Requests, honor Retry-After (clamped 300..3000 ms) and retry once
    if (res.status === 429) {
      const retryAfterRaw = Number.parseFloat(res.headers.get('retry-after') || '1');
      const retryMs = Number.isFinite(retryAfterRaw)
        ? Math.min(3000, Math.max(300, Math.round(retryAfterRaw * 1000)))
        : 1000;
      await new Promise((r) => setTimeout(r, retryMs));
      res = await exec(token);
    }
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    console.warn(`[Spotify API] ${method} ${endpoint} falló (${isAbort ? 'timeout' : err?.message || 'network'})`);
    return {
      status: 503,
      data: { error: isAbort ? 'spotify_timeout' : 'spotify_network_error' },
    };
  }

  if (res.status === 204) {
    return { status: 204, data: null };
  }

  let text = '';
  try {
    text = await res.text();
  } catch {
    return { status: 503, data: { error: 'spotify_network_error' } };
  }
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { text };
  }
  return { status: res.status, data: parsed };
}

// ── Endpoints de Spotify ───────────────────────────────────────────────────

/**
 * POST /api/spotify/auth
 * Genera code_verifier y code_challenge (PKCE), guarda la sesión asociada al usuario y devuelve la auth URL
 */
app.post('/api/spotify/auth', authMiddleware, async (req, res) => {
  const rawCustomClientId = typeof req.body?.customClientId === 'string' ? req.body.customClientId.trim() : '';
  const isCustomPkce = /^[a-zA-Z0-9]{20,64}$/.test(rawCustomClientId);
  const useWorker = !isCustomPkce && (Boolean(req.body?.desktop) || !SPOTIFY_CLIENT_ID);
  let clientId = isCustomPkce ? rawCustomClientId : SPOTIFY_CLIENT_ID;
  let redirectUri = SPOTIFY_REDIRECT_URI;

  if (isCustomPkce) {
    // Estilo Square (WebApiAccount.kt + SpotifyOAuth.kt): loopback 127.0.0.1 en escritorio o callback del host actual en web
    const hostHeader = req.get('host') || `127.0.0.1:${PORT}`;
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const normalizedHost = hostHeader.replace(/^localhost(?=:|$)/i, '127.0.0.1');
    redirectUri = `${proto}://${normalizedHost}/api/spotify/callback`;
  } else if (useWorker) {
    const cfg = await getWorkerPublicConfig();
    if (cfg.spotifyClientId) {
      clientId = cfg.spotifyClientId;
      redirectUri = `${OAUTH_WORKER_URL}/callback/spotify`;
    }
  }

  if (!clientId) {
    return res.status(503).json({
      error:
        'SPOTIFY_CLIENT_ID no configurado en el servidor. Puedes pegar tu propio Client ID (PKCE) en Conectar cuenta.',
    });
  }

  const userId = req.user.userId || req.user.id;
  const verifier = generateCodeVerifier();
  const challenge = generateCodeChallenge(verifier);
  const state = crypto.randomBytes(16).toString('hex');

  const originHeader = req.headers.origin || req.headers.referer;
  let clientFrontendUrl = FRONTEND_URL;
  if (originHeader) {
    try {
      clientFrontendUrl = new URL(originHeader).origin;
    } catch {
      // fallback
    }
  }

  spotifyAuthSessions.set(state, {
    userId,
    codeVerifier: verifier,
    frontendUrl: clientFrontendUrl,
    redirectUri,
    clientId,
    isCustomPkce,
    createdAt: Date.now(),
  });

  const authUrl =
    'https://accounts.spotify.com/authorize?' +
    new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope: SPOTIFY_SCOPES,
      redirect_uri: redirectUri,
      state: state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      show_dialog: 'true',
    }).toString();

  res.json({ authUrl, state, redirectUri });
});

/**
 * GET /api/spotify/sdk-token
 * Entrega un access_token vigente al Spotify Web Playback SDK del cliente autenticado
 * para que Auralis actúe como dispositivo Spotify Connect propio sin abrir la app de Spotify.
 */
app.get('/api/spotify/sdk-token', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const token = await getValidSpotifyToken(userId);
  if (!token) {
    return res.status(401).json({ error: 'Spotify no conectado' });
  }
  return res.json({ accessToken: token });
});

/**
 * GET /api/spotify/callback
 * Intercambia el código de autorización por access_token y refresh_token con el code_verifier
 */
app.get('/api/spotify/callback', async (req, res) => {
  const { code, state, error } = req.query;

  const session = state ? spotifyAuthSessions.get(String(state)) : null;
  const targetFrontendUrl = session?.frontendUrl || FRONTEND_URL;

  if (error) {
    console.error('[Spotify Auth Callback Error]', error);
    return res.redirect(`${targetFrontendUrl}/?spotify_error=${encodeURIComponent(String(error))}`);
  }

  if (!code || !state) {
    return res.redirect(`${targetFrontendUrl}/?spotify_error=missing_code_or_state`);
  }

  if (!session) {
    return res.redirect(`${targetFrontendUrl}/?spotify_error=invalid_or_expired_state`);
  }

  spotifyAuthSessions.delete(String(state));

  try {
    const resolvedClientId = session.clientId || SPOTIFY_CLIENT_ID;
    const resolvedRedirectUri = session.redirectUri || SPOTIFY_REDIRECT_URI;
    const bodyParams = new URLSearchParams({
      grant_type: 'authorization_code',
      code: String(code),
      redirect_uri: resolvedRedirectUri,
      client_id: resolvedClientId,
      code_verifier: session.codeVerifier,
    });

    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
    };

    if (!session.isCustomPkce && SPOTIFY_CLIENT_SECRET) {
      headers['Authorization'] =
        'Basic ' + Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString('base64');
    }

    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers,
      body: bodyParams.toString(),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      console.error('[Spotify Token Exchange Error]', tokenRes.status, errBody);
      return res.redirect(`${targetFrontendUrl}/?spotify_error=token_exchange_failed`);
    }

    const tokenData = await tokenRes.json();

    // Guardar tokens de forma segura en backend (memoria + disco local)
    userSpotifyTokens.set(session.userId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + (tokenData.expires_in - 60) * 1000,
      ...(session.isCustomPkce ? { clientId: resolvedClientId } : {}),
    });
    saveSpotifyTokensToDisk();

    console.log(`[Spotify] Usuario autenticado correctamente: ${session.userId}${session.isCustomPkce ? ' (PKCE Client ID propio)' : ''}`);
    res.redirect(`${targetFrontendUrl}/?spotify=connected`);
  } catch (err) {
    console.error('[Spotify Callback Exception]', err);
    res.redirect(`${targetFrontendUrl}/?spotify_error=server_exception`);
  }
});

/**
 * GET /api/spotify/status
 * Verifica si el usuario actual tiene conexión activa con Spotify
 */
app.get('/api/spotify/status', (req, res) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) {
    return res.json({ isConnected: false });
  }
  try {
    const user = jwt.verify(token, JWT_SECRET);
    const userId = user.userId || user.id;
    const isConnected = Boolean(resolveSpotifyUserKey(userId));
    return res.json({ isConnected });
  } catch {
    return res.json({ isConnected: false });
  }
});

// In-memory caches for Spotify endpoints (avoids rate limits)
const spotifyCurrentTrackCache = new Map();
const spotifyAudioFeaturesCache = new Map(); // trackId -> { tempo, energy, danceability, loudness }
const spotifyQueueCache = new Map();
const spotifyPlaylistsCache = new Map();
const spotifyPlaylistTracksCache = new Map();
const spotifyLikedTracksCache = new Map();

async function fetchAllSpotifyLikedTracks(userId, { maxTracks = 2000 } = {}) {
  const first = await spotifyApiRequest(userId, '/me/tracks?limit=50&offset=0').catch(() => ({
    status: 500,
    data: null,
  }));
  if (first.status === 401) {
    return { status: 401, tracks: [], total: 0, hasMore: false };
  }
  if (first.status === 403) {
    return { status: 403, tracks: [], total: 0, hasMore: false, requiresReauth: true };
  }
  if (first.status !== 200 || !first.data) {
    return { status: first.status || 500, tracks: [], total: 0, hasMore: false };
  }

  let rawEntries = Array.isArray(first.data.items) ? [...first.data.items] : [];
  const reportedTotal = Number(first.data.total || rawEntries.length || 0);
  const targetTotal = Math.min(reportedTotal || maxTracks, maxTracks);

  if ((reportedTotal > 50 || first.data.next) && rawEntries.length >= 50) {
    const offsets = [];
    for (let off = 50; off < targetTotal; off += 50) {
      offsets.push(off);
    }
    const BATCH_SIZE = 4;
    for (let i = 0; i < offsets.length; i += BATCH_SIZE) {
      const batch = offsets.slice(i, i + BATCH_SIZE);
      const responses = await Promise.all(
        batch.map((off) =>
          spotifyApiRequest(userId, `/me/tracks?limit=50&offset=${off}`).catch(() => null)
        )
      );
      let stop = false;
      for (const r of responses) {
        if (r?.status === 200 && Array.isArray(r.data?.items) && r.data.items.length > 0) {
          rawEntries = rawEntries.concat(r.data.items);
          if (r.data.items.length < 50) stop = true;
        } else {
          stop = true;
        }
      }
      if (stop) break;
    }
  }

  const seen = new Set();
  const tracks = [];
  for (const entry of rawEntries) {
    const candidate = entry?.track || entry?.item || entry;
    const norm = normalizeSpotifyTrack(candidate);
    if (!norm || !norm.spotifyUri || seen.has(norm.spotifyUri)) continue;
    seen.add(norm.spotifyUri);
    const addedAtMs = typeof entry?.added_at === 'string' ? Date.parse(entry.added_at) || 0 : 0;
    tracks.push(addedAtMs ? { ...norm, addedAt: addedAtMs } : norm);
  }

  const total = Math.max(reportedTotal, tracks.length);
  return {
    status: 200,
    tracks,
    total,
    hasMore: reportedTotal > tracks.length,
  };
}
const spotifyRecentTrackCache = new Map(); // userId -> { timestamp, items } (TTL 60s)
const spotifyTopArtistsCache = new Map(); // userId -> { timestamp, items } (TTL 5m)

function setBoundedCacheEntry(map, key, value, maxSize = 50) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function pickHighestResImageServer(images) {
  if (!Array.isArray(images) || images.length === 0) return '';
  const valid = images.filter((img) => img && typeof img.url === 'string' && img.url.trim());
  if (valid.length === 0) return '';
  const hasDims = valid.some((img) => Number(img.width || 0) > 0 || Number(img.height || 0) > 0);
  if (!hasDims) return valid[0].url.trim();
  const best = [...valid].sort(
    (a, b) =>
      Math.max(Number(b.width || 0), Number(b.height || 0)) -
      Math.max(Number(a.width || 0), Number(a.height || 0))
  )[0];
  return best.url.trim();
}

function normalizeSpotifyTrack(item) {
  if (!item || !item.uri) return null;
  const artistsStr = Array.isArray(item.artists)
    ? item.artists.map((a) => a.name).join(', ')
    : 'Spotify Artist';
  const albumImages = Array.isArray(item.album?.images) ? item.album.images : [];
  const itemImages = Array.isArray(item.images) ? item.images : [];
  const coverUrl =
    pickHighestResImageServer(albumImages) ||
    pickHighestResImageServer(itemImages) ||
    (typeof item.coverUrl === 'string' ? item.coverUrl.trim() : '') ||
    '';
  return {
    id: item.uri,
    spotifyUri: item.uri,
    title: item.name || 'Sin título',
    artist: artistsStr,
    album: item.album?.name || '',
    duration: Math.round((item.duration_ms || 0) / 1000),
    coverUrl,
    sourceType: 'spotify',
    ...(typeof item.popularity === 'number' ? { popularity: item.popularity } : {}),
  };
}

/**
 * GET /api/spotify/current
 * Obtiene la pista actual en reproducción en Spotify con caché corta (soporta ?force=1)
 */
app.get('/api/spotify/current', authMiddleware, async (req, res) => {
  try {
  const userId = req.user.userId || req.user.id;
  const now = Date.now();
  const force = req.query.force === '1' || req.query.force === 'true';
  const cached = spotifyCurrentTrackCache.get(userId);

  // Devolver respuesta en caché solo si es muy reciente (< 200 ms) avanzando progressMs con exactitud
  if (!force && cached && now - cached.timestamp < 200) {
    if (cached.status === 204) return res.status(204).end();
    if (cached.data && !cached.data.isAd && cached.data.isPlaying) {
      const elapsed = Math.max(0, now - cached.timestamp);
      const maxMs = cached.data.duration_ms || Number.MAX_SAFE_INTEGER;
      const adjustedProgressMs = Math.min(maxMs, (cached.data.progressMs || 0) + elapsed);
      return res.status(cached.status || 200).json({
        ...cached.data,
        progressMs: adjustedProgressMs,
        progress_ms: adjustedProgressMs,
      });
    }
    return res.status(cached.status || 200).json(cached.data);
  }

  const apiReqStart = Date.now();
  // Consultar `/me/player` para obtener también el dispositivo activo (handoff teléfono ↔ Aura Studio)
  let result = await spotifyApiRequest(userId, '/me/player');
  if (result.status === 204 || !result.data || !result.data.item) {
    const fallbackRes = await spotifyApiRequest(userId, '/me/player/currently-playing');
    if (fallbackRes.status === 200 && fallbackRes.data?.item) {
      result = fallbackRes;
    }
  }

  if (result.status === 401) {
    return res.status(401).json({ connected: false, error: 'Spotify no conectado o sesión expirada' });
  }

  if (result.status === 404) {
    return res.status(200).json({ connected: true, isPlaying: false, error: null });
  }

  // Si Spotify responde 403 (scope faltante o restricción temporal), degradar sin error rojo en consola
  if (result.status === 403) {
    if (cached && cached.data) {
      return res.json(cached.data);
    }
    return res.status(204).end();
  }

  // Si Spotify responde con 429 (Too Many Requests) o 503, degradar suavemente con la última pista conocida
  if (result.status === 429 || result.status === 503) {
    if (cached && cached.data) {
      return res.json(cached.data);
    }
    return res.status(204).end();
  }

  if (result.status === 204 || !result.data) {
    spotifyCurrentTrackCache.set(userId, { status: 204, data: null, timestamp: now });
    return res.status(204).end();
  }

  // Detección explícita de anuncios de Spotify para que Aura3D Ad-Guard proteja visualizadores y letras
  const currentlyPlayingType = String(result.data.currently_playing_type || '').toLowerCase();
  const rawUri = String(result.data.item?.uri || '').toLowerCase();
  if (currentlyPlayingType === 'ad' || rawUri.startsWith('spotify:ad:') || !result.data.item) {
    if (currentlyPlayingType === 'ad' || rawUri.startsWith('spotify:ad:')) {
      const adPayload = {
        isAd: true,
        currentlyPlayingType: 'ad',
        isPlaying: !!result.data.is_playing,
        is_playing: !!result.data.is_playing,
      };
      spotifyCurrentTrackCache.set(userId, { status: 200, data: adPayload, timestamp: now });
      return res.json(adPayload);
    }
    spotifyCurrentTrackCache.set(userId, { status: 204, data: null, timestamp: now });
    return res.status(204).end();
  }

  const { is_playing, progress_ms, item, context, device, shuffle_state, repeat_state, actions } = result.data;
  const rawDisallows = actions?.disallows || {};
  const normalizedRepeatState =
    repeat_state === 'track' ? 'one' : repeat_state === 'context' ? 'all' : 'off';
  const capturedAt = Date.now();
  // Compensar la mitad del RTT entre el servidor y la API de Spotify para evitar desfase acumulado
  const spotifyHalfRttMs = is_playing ? Math.min(350, Math.max(0, Math.round((capturedAt - apiReqStart) * 0.5))) : 0;
  const maxDurationMs = item.duration_ms || Number.MAX_SAFE_INTEGER;
  const syncedProgressMs = Math.min(maxDurationMs, Math.max(0, (progress_ms || 0) + spotifyHalfRttMs));
  const artistsStr = item.artists ? item.artists.map((a) => a.name).join(', ') : 'Spotify Artist';
  const cover = pickHighestResImageServer(item.album?.images);

  // Leer características en caché sin bloquear el timestamp de reproducción con una segunda llamada HTTP
  const audioFeatures = item.id ? spotifyAudioFeaturesCache.get(item.id) : null;

  const trackInfo = {
    isPlaying: !!is_playing,
    is_playing: !!is_playing,
    shuffleState: Boolean(shuffle_state),
    repeatState: normalizedRepeatState,
    progressMs: syncedProgressMs,
    progress_ms: syncedProgressMs,
    title: item.name || 'Sin título',
    artist: artistsStr,
    artists: artistsStr,
    album: {
      name: item.album?.name || '',
      images: item.album?.images || [],
    },
    duration: Math.round((item.duration_ms || 0) / 1000),
    duration_ms: item.duration_ms || 0,
    coverUrl: cover,
    spotifyUri: item.uri || '',
    spotify_uri: item.uri || '',
    context: context && context.uri ? { type: context.type || '', uri: context.uri } : null,
    device: device
      ? {
        id: device.id || null,
        name: device.name || '',
        type: device.type || '',
        isActive: Boolean(device.is_active),
      }
      : null,
    disallows: {
      skippingNext: Boolean(rawDisallows.skipping_next),
      skippingPrev: Boolean(rawDisallows.skipping_prev),
      pausing: Boolean(rawDisallows.pausing),
      resuming: Boolean(rawDisallows.resuming),
      seeking: Boolean(rawDisallows.seeking),
    },
    tempo: audioFeatures?.tempo || 124,
    bpm: audioFeatures?.tempo || 124,
    energy: audioFeatures?.energy !== undefined ? audioFeatures.energy : 0.8,
    danceability: audioFeatures?.danceability !== undefined ? audioFeatures.danceability : 0.7,
  };

  spotifyCurrentTrackCache.set(userId, { status: 200, data: trackInfo, timestamp: capturedAt });
  res.json(trackInfo);
  } catch (err) {
    console.error('[Spotify Current] Error controlado:', err?.stack || err);
    return res.status(200).json({
      connected: false,
      error: err?.message || 'Error consultando reproducción de Spotify',
    });
  }
});

/**
 * Helper: obtiene pistas del contexto real que se está reproduciendo en Spotify
 * (playlist o álbum) cuando /me/player/queue llega vacío o incompleto.
 */
async function fetchSpotifyContextTracks(userId, contextUri, currentTrackUri) {
  if (!contextUri || typeof contextUri !== 'string') return [];
  const playlistMatch = contextUri.match(/^spotify:playlist:([a-zA-Z0-9_-]+)$/);
  const albumMatch = contextUri.match(/^spotify:album:([a-zA-Z0-9_-]+)$/);

  let rawTracks = [];
  if (playlistMatch) {
    // Spotify Web API 2026: probar /items primero y degradar a /tracks (soportando entry.item y entry.track)
    let res = await spotifyApiRequest(userId, `/playlists/${playlistMatch[1]}/items?limit=50`);
    if (res.status !== 200 || !Array.isArray(res.data?.items) || res.data.items.length === 0) {
      res = await spotifyApiRequest(userId, `/playlists/${playlistMatch[1]}/tracks?limit=50`);
    }
    if (res.status === 200 && Array.isArray(res.data?.items)) {
      rawTracks = res.data.items.map((entry) => entry?.item || entry?.track).filter(Boolean);
    }
  } else if (albumMatch) {
    const res = await spotifyApiRequest(userId, `/albums/${albumMatch[1]}`);
    if (res.status === 200 && res.data && Array.isArray(res.data.tracks?.items)) {
      const albumCover = res.data.images?.[0]?.url || '';
      const albumName = res.data.name || '';
      rawTracks = res.data.tracks.items.map((t) => ({
        ...t,
        album: { name: albumName, images: albumCover ? [{ url: albumCover }] : [] },
      }));
    }
  }

  const normalized = [];
  const seen = new Set();
  for (const raw of rawTracks) {
    const t = normalizeSpotifyTrack(raw);
    if (t && !seen.has(t.spotifyUri)) {
      seen.add(t.spotifyUri);
      normalized.push(t);
    }
  }
  if (!normalized.length) return [];

  // Si la pista actual está en este contexto, devolver una ventana centrada en ella (hasta 3 previas + siguientes)
  if (currentTrackUri) {
    const idx = normalized.findIndex((t) => t.spotifyUri === currentTrackUri);
    if (idx >= 0) {
      const start = Math.max(0, idx - 3);
      return normalized.slice(start, start + 30);
    }
  }
  return normalized.slice(0, 30);
}

/**
 * GET /api/spotify/queue
 * Devuelve la cola activa REAL de Spotify (y si llega vacía, resuelve el contexto playlist/álbum en curso)
 */
app.get('/api/spotify/queue', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const now = Date.now();
  const force = req.query.force === '1' || req.query.force === 'true';
  const cached = spotifyQueueCache.get(userId);
  if (!force && cached && now - cached.timestamp < 2500) {
    return res.json(cached.data);
  }

  const [queueRes, currentRes] = await Promise.all([
    spotifyApiRequest(userId, '/me/player/queue'),
    spotifyApiRequest(userId, '/me/player/currently-playing'),
  ]);

  if (queueRes.status === 401 || currentRes.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  const requiresReauth = queueRes.status === 403;
  const activeContextUri = currentRes.status === 200 ? currentRes.data?.context?.uri || null : null;
  const isDjContext =
    typeof activeContextUri === 'string' &&
    activeContextUri.toLowerCase().includes('37i9dqzf1eykqdzj48dyyq');
  const currentItemRaw =
    (currentRes.status === 200 && currentRes.data?.item) ||
    (queueRes.status === 200 && queueRes.data?.currently_playing) ||
    null;
  const currentNorm = normalizeSpotifyTrack(currentItemRaw);

  // DJ Fabi / AI DJ gestiona la cola en Spotify: devolver únicamente la pista que suena ahora
  // sin arrastrar colas viejas ni expandir el contexto.
  if (isDjContext) {
    const djPayload = {
      tracks: currentNorm ? [currentNorm] : [],
      source: 'dj',
      isDj: true,
      contextUri: activeContextUri,
      currentlyPlayingUri: currentNorm?.spotifyUri || null,
      requiresReauth,
    };
    spotifyQueueCache.set(userId, { data: djPayload, timestamp: now });
    return res.json(djPayload);
  }

  const seen = new Set();
  const tracks = [];
  let source = 'queue';

  const pushItem = (raw) => {
    const t = raw && raw.spotifyUri && raw.title ? raw : normalizeSpotifyTrack(raw);
    if (!t || seen.has(t.spotifyUri)) return;
    seen.add(t.spotifyUri);
    tracks.push(t);
  };

  // 1. Pista actualmente sonando primero (si existe)
  if (currentNorm) pushItem(currentNorm);

  // 2. Cola real de reproducción de Spotify (/me/player/queue)
  let upcomingFromQueue = 0;
  if (queueRes.status === 200 && queueRes.data && Array.isArray(queueRes.data.queue)) {
    for (const qItem of queueRes.data.queue.slice(0, 30)) {
      const before = tracks.length;
      pushItem(qItem);
      if (tracks.length > before) upcomingFromQueue++;
    }
  }

  // 3. Si la cola real viene vacía o muy corta (< 3 pistas), cargar la playlist o álbum que el usuario está escuchando ahora mismo
  if (upcomingFromQueue < 2 && activeContextUri) {
    const contextTracks = await fetchSpotifyContextTracks(userId, activeContextUri, currentNorm?.spotifyUri);
    if (contextTracks.length > tracks.length) {
      source = 'context';
      seen.clear();
      tracks.length = 0;
      contextTracks.forEach(pushItem);
      if (currentNorm && !seen.has(currentNorm.spotifyUri)) {
        tracks.unshift(currentNorm);
      }
    }
  }

  // 4. Nunca fabricar una cola falsa desde recently-played: devolver exactamente la cola real de Spotify
  // para que "Cola" en Auralis Studio coincida 1:1 con "Fila de reproducción" en Spotify Web.

  const payload = {
    tracks,
    source,
    contextUri: activeContextUri,
    currentlyPlayingUri: currentNorm?.spotifyUri || null,
    requiresReauth,
  };
  spotifyQueueCache.set(userId, { data: payload, timestamp: now });
  res.json(payload);
});

/**
 * GET /api/spotify/tracks?ids=id1,id2,...
 * Hidrata metadatos y portadas (album.images) por lote para pistas de la cola que llegaron sin portada.
 */
app.get('/api/spotify/tracks', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawIds = String(req.query.ids || '')
    .split(',')
    .map((s) => s.trim().replace(/^spotify:track:/, ''))
    .filter((s) => /^[a-zA-Z0-9]{10,32}$/.test(s));
  const uniqueIds = [...new Set(rawIds)].slice(0, 50);
  if (uniqueIds.length === 0) {
    return res.json({ tracks: [] });
  }
  const result = await spotifyApiRequest(
    userId,
    `/tracks?ids=${encodeURIComponent(uniqueIds.join(','))}`
  );
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }
  const rawTracks = Array.isArray(result.data?.tracks) ? result.data.tracks : [];
  const tracks = rawTracks.map((t) => normalizeSpotifyTrack(t)).filter(Boolean);
  res.json({ tracks });
});

/**
 * GET /api/spotify/playlists
 * Lista las playlists del usuario conectado en Spotify
 */
app.get('/api/spotify/playlists', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const now = Date.now();
  const force = req.query.force === '1' || req.query.force === 'true';
  const cached = spotifyPlaylistsCache.get(userId);
  if (!force && cached && now - cached.timestamp < 20000) {
    return res.json(cached.data);
  }

  const result = await spotifyApiRequest(userId, '/me/playlists?limit=50&offset=0');
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  // Si Spotify responde 403 (scope faltante o restricción temporal), degradar sin error rojo en consola
  if (result.status === 403) {
    if (cached && cached.data) {
      return res.json(cached.data);
    }
    return res.status(204).end();
  }

  const MIX_TRANSITION_RE = /\b(mix|mezcla|transition|transici[oó]n|dj|blend|continuo|continuous|set|sesi[oó]n|nonstop|non-stop|crossfade)\b/i;

  let rawItems = Array.isArray(result.data?.items) ? [...result.data.items] : [];
  if (result.status === 200 && result.data?.next && rawItems.length >= 50) {
    const page2 = await spotifyApiRequest(userId, '/me/playlists?limit=50&offset=50').catch(() => null);
    if (page2?.status === 200 && Array.isArray(page2.data?.items)) {
      rawItems = [...rawItems, ...page2.data.items];
    }
  }

  // Preservar estrictamente el orden exacto de Spotify (/me/playlists)
  const playlists = rawItems
    .filter((p) => p && p.id)
    .map((p) => {
      const name = p.name || 'Playlist';
      const description = typeof p.description === 'string' ? p.description : '';
      return {
        id: p.id,
        name,
        description,
        uri: p.uri || `spotify:playlist:${p.id}`,
        snapshotId: typeof p.snapshot_id === 'string' ? p.snapshot_id : null,
        coverUrl: p.images?.[0]?.url || '',
        // Spotify Web API 2026 renombró `tracks` a `items`; leer ambos campos para no mostrar 0 canciones
        total: Number(p.items?.total ?? p.tracks?.total ?? 0),
        hasMixTransitions: MIX_TRANSITION_RE.test(name) || MIX_TRANSITION_RE.test(description),
      };
    });

  const payload = { playlists };
  spotifyPlaylistsCache.set(userId, { data: payload, timestamp: now });
  res.json(payload);
});

/**
 * POST /api/spotify/playlists — Crear una nueva playlist en Spotify
 */
app.post('/api/spotify/playlists', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const description = String(req.body?.description || 'Creada desde Aura3D').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'Nombre requerido' });

  const created = await spotifyApiRequest(userId, '/me/playlists', 'POST', {
    name,
    description,
    public: false,
  });
  if (created.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sin permisos de playlist' });
  }
  if (created.status < 200 || created.status >= 300) {
    return res.status(created.status || 500).json({ error: created.data?.error?.message || 'No se pudo crear la playlist' });
  }
  spotifyPlaylistsCache.delete(userId);
  return res.status(201).json({
    playlist: {
      id: created.data?.id,
      name: created.data?.name || name,
      description: created.data?.description || description,
      uri: created.data?.uri || `spotify:playlist:${created.data?.id}`,
      coverUrl: created.data?.images?.[0]?.url || '',
      total: 0,
      hasMixTransitions: false,
    },
  });
});

/**
 * PUT /api/spotify/playlists/:playlistId — Renombrar playlist en Spotify
 */
app.put('/api/spotify/playlists/:playlistId', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const playlistId = String(req.params.playlistId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const name = String(req.body?.name || '').trim().slice(0, 100);
  if (!playlistId || !name) return res.status(400).json({ error: 'Datos inválidos' });

  const updated = await spotifyApiRequest(userId, `/playlists/${playlistId}`, 'PUT', { name });
  if (updated.status < 200 || updated.status >= 300) {
    return res.status(updated.status || 500).json({ error: 'No se pudo renombrar la playlist' });
  }
  spotifyPlaylistsCache.delete(userId);
  return res.json({ ok: true, id: playlistId, name });
});

/**
 * DELETE /api/spotify/playlists/:playlistId — Eliminar / dejar de seguir playlist en Spotify
 */
app.delete('/api/spotify/playlists/:playlistId', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const playlistId = String(req.params.playlistId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!playlistId) return res.status(400).json({ error: 'playlistId inválido' });

  const removed = await spotifyApiRequest(userId, `/playlists/${playlistId}/followers`, 'DELETE');
  if (removed.status < 200 || removed.status >= 300) {
    return res.status(removed.status || 500).json({ error: 'No se pudo eliminar la playlist' });
  }
  spotifyPlaylistsCache.delete(userId);
  return res.json({ ok: true, id: playlistId });
});

/**
 * GET /api/music/credits — Créditos y fecha exacta de lanzamiento vía MusicBrainz (estilo Square)
 */
const musicCreditsCache = new Map();
app.get(['/api/music/credits', '/music/credits'], async (req, res) => {
  const artist = String(req.query.artist || '').trim();
  const title = String(req.query.title || '').trim();
  if (!title) return res.status(400).json({ error: 'title requerido' });

  const key = `${artist.toLowerCase()}::${title.toLowerCase()}`;
  const cached = musicCreditsCache.get(key);
  if (cached && Date.now() - cached.ts < 60 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, ' ').trim();
    const cleanArtist = artist.split(',')[0]?.trim() || '';
    const q = cleanArtist
      ? `recording:"${cleanTitle}" AND artist:"${cleanArtist}"`
      : `recording:"${cleanTitle}"`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const [mbData, appleItem] = await Promise.all([
        fetch(
          `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=3`,
          {
            headers: { 'User-Agent': 'Aura3D/2.0 (https://aura3d-sand.vercel.app)' },
            signal: ctrl.signal,
          }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`.trim())}&entity=song&limit=1`,
          { signal: ctrl.signal }
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (Array.isArray(d?.results) ? d.results[0] : null))
          .catch(() => null),
      ]);

      const rec = Array.isArray(mbData?.recordings) ? mbData.recordings[0] : null;
      if (!rec && !appleItem) {
        return res.json({ found: false, title, artist });
      }

      const firstRelease = Array.isArray(rec?.releases) ? rec.releases[0] : null;
      const performers = Array.isArray(rec?.['artist-credit'])
        ? rec['artist-credit'].map((c) => c?.name || c?.artist?.name).filter(Boolean)
        : [appleItem?.artistName || artist].filter(Boolean);
      const mbGenres = Array.isArray(rec?.tags)
        ? rec.tags
          .sort((a, b) => (b.count || 0) - (a.count || 0))
          .slice(0, 4)
          .map((t) => t.name)
        : [];
      const genres =
        mbGenres.length > 0
          ? mbGenres
          : appleItem?.primaryGenreName
            ? [appleItem.primaryGenreName]
            : [];
      const appleReleaseDate =
        typeof appleItem?.releaseDate === 'string' ? appleItem.releaseDate.slice(0, 10) : '';
      const payload = {
        found: true,
        title: rec?.title || appleItem?.trackName || title,
        artist: performers.join(', ') || artist,
        performers,
        album: firstRelease?.title || appleItem?.collectionName || '',
        releaseDate: rec?.['first-release-date'] || firstRelease?.date || appleReleaseDate || '',
        country: firstRelease?.country || appleItem?.country || '',
        label: appleItem?.copyright || '',
        genres,
        isrc: Array.isArray(rec?.isrcs) ? rec.isrcs[0] || '' : '',
      };
      if (musicCreditsCache.size >= 200) {
        const oldest = musicCreditsCache.keys().next().value;
        if (oldest) musicCreditsCache.delete(oldest);
      }
      musicCreditsCache.set(key, { ts: Date.now(), payload });
      return res.json(payload);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return res.json({ found: false, title, artist });
  }
});

/**
 * GET /api/spotify/profile
 * Perfil del usuario conectado (detecta cuenta Premium para habilitar Spotify AI DJ)
 */
app.get('/api/spotify/profile', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await spotifyApiRequest(userId, '/me');
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  // Si Spotify responde 403 (scope faltante o restricción temporal), degradar sin error rojo en consola
  if (result.status === 403) {
    return res.status(204).end();
  }
  const data = result.data || {};
  const images = Array.isArray(data.images) ? data.images : [];
  const imageUrl = images[0]?.url || images[images.length - 1]?.url || '';
  res.json({
    id: data.id || '',
    displayName: data.display_name || 'Spotify',
    imageUrl,
    product: data.product || 'free',
    isPremium: data.product === 'premium',
    country: data.country || '',
  });
});

/**
 * GET /api/spotify/albums
 * Álbumes guardados en la biblioteca de Spotify del usuario
 */
app.get('/api/spotify/albums', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await spotifyApiRequest(userId, '/me/albums?limit=30');
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  // Si Spotify responde 403 (scope faltante o restricción temporal), degradar sin error rojo en consola
  if (result.status === 403) {
    if (cached && cached.data) {
      return res.json(cached.data);
    }
    return res.status(204).end();
  }
  const albums = Array.isArray(result.data?.items)
    ? result.data.items
      .map((entry) => entry?.album)
      .filter((a) => a && a.id)
      .map((a) => ({
        id: a.id,
        name: a.name || 'Álbum',
        artist: Array.isArray(a.artists) ? a.artists.map((ar) => ar.name).join(', ') : 'Artista',
        uri: a.uri || `spotify:album:${a.id}`,
        coverUrl: a.images?.[0]?.url || '',
        total: Number(a.total_tracks ?? a.tracks?.total ?? a.items?.total ?? 0),
        releaseDate: a.release_date || '',
      }))
    : [];
  res.json({ albums, requiresReauth: result.status === 403 });
});

/**
 * GET /api/spotify/albums/:albumId/tracks
 * Pistas de un álbum específico de Spotify
 */
app.get('/api/spotify/albums/:albumId/tracks', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const albumId = String(req.params.albumId || '')
    .replace(/^spotify:album:/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!albumId) return res.status(400).json({ error: 'albumId inválido' });

  const albumRes = await spotifyApiRequest(userId, `/albums/${albumId}`);
  if (albumRes.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }
  const album = albumRes.data || {};
  const coverUrl = album.images?.[0]?.url || '';
  const albumName = album.name || '';
  const albumArtists = Array.isArray(album.artists)
    ? album.artists.map((ar) => ar.name).join(', ')
    : 'Spotify';
  const year = typeof album.release_date === 'string' ? album.release_date.slice(0, 4) : '';
  let rawTracks = Array.isArray(album.tracks?.items) ? [...album.tracks.items] : [];
  if (rawTracks.length === 0) {
    const fallbackTracksRes = await spotifyApiRequest(userId, `/albums/${albumId}/tracks?limit=50&offset=0`);
    if (fallbackTracksRes.status === 200 && Array.isArray(fallbackTracksRes.data?.items)) {
      rawTracks = [...fallbackTracksRes.data.items];
    }
  } else if (album.tracks?.next && rawTracks.length >= 50) {
    let nextOffset = 50;
    let hasMore = true;
    while (hasMore && nextOffset < 150) {
      const pNext = await spotifyApiRequest(
        userId,
        `/albums/${albumId}/tracks?limit=50&offset=${nextOffset}`
      ).catch(() => null);
      if (pNext?.status === 200 && Array.isArray(pNext.data?.items) && pNext.data.items.length > 0) {
        rawTracks = [...rawTracks, ...pNext.data.items];
        hasMore = Boolean(pNext.data.next) && pNext.data.items.length >= 50;
        nextOffset += 50;
      } else {
        hasMore = false;
      }
    }
  }
  const tracks = rawTracks
    .filter((t) => t && (t.uri || t.id))
    .map((t) => {
      const uri = t.uri || `spotify:track:${t.id}`;
      return {
        id: uri,
        spotifyUri: uri,
        title: t.name || 'Sin título',
        artist: Array.isArray(t.artists) ? t.artists.map((ar) => ar.name).join(', ') : albumArtists,
        album: albumName,
        duration: Math.round((t.duration_ms || 0) / 1000),
        coverUrl,
        sourceType: 'spotify',
      };
    });
  res.json({
    tracks,
    albumUri: album.uri || `spotify:album:${albumId}`,
    album: {
      id: albumId,
      name: albumName,
      artist: albumArtists,
      year,
      coverUrl,
      total: tracks.length,
    },
  });
});

/**
 * GET /api/spotify/artist?name=<artist>&id=<spotifyArtistId>
 * Perfil completo de artista de Spotify estilo Mochy:
 * Populares, Álbumes, Sencillos y EP, Aparece en, Artistas similares, Biografía y Vídeos.
 */
const spotifyArtistCache = new Map();
app.get('/api/spotify/artist', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawId = String(req.query.id || '').replace(/[^a-zA-Z0-9]/g, '');
  const rawName = String(req.query.name || '').trim();
  if (!rawId && !rawName) {
    return res.status(400).json({ error: 'name o id requerido' });
  }

  const cacheKey = `${userId}:${(rawId || rawName).toLowerCase()}`;
  const cached = spotifyArtistCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return res.json(cached.data);
  }

  try {
    let artistId = rawId;
    let artistObj = null;
    if (!artistId && rawName) {
      const searchRes = await spotifyApiRequest(
        userId,
        `/search?q=${encodeURIComponent(rawName)}&type=artist&limit=5`
      );
      if (searchRes.status === 401) {
        return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
      }
      const items = Array.isArray(searchRes.data?.artists?.items) ? searchRes.data.artists.items : [];
      const qLow = rawName.toLowerCase();
      artistObj = items.find((a) => String(a?.name || '').toLowerCase() === qLow) || items[0] || null;
      artistId = artistObj?.id || '';
    }

    if (!artistId) {
      return res.status(404).json({ error: 'Artista no encontrado en Spotify' });
    }

    const [profileRes, topRes, albumsRes, singlesRes, appearsRes, relatedRes] = await Promise.all([
      artistObj ? Promise.resolve({ status: 200, data: artistObj }) : spotifyApiRequest(userId, `/artists/${artistId}`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/artists/${artistId}/top-tracks?market=US`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/artists/${artistId}/albums?include_groups=album&limit=20`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/artists/${artistId}/albums?include_groups=single&limit=20`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/artists/${artistId}/albums?include_groups=appears_on,compilation&limit=15`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/artists/${artistId}/related-artists`).catch(() => ({ status: 500, data: null })),
    ]);

    const profile = profileRes.status === 200 && profileRes.data ? profileRes.data : artistObj || {};
    const artistName = profile.name || rawName || 'Artista';
    const avatarUrl = profile.images?.[0]?.url || '';
    const followers = Number(profile.followers?.total || 0);
    const genres = Array.isArray(profile.genres) ? profile.genres.slice(0, 4) : [];

    const topTracks = (Array.isArray(topRes.data?.tracks) ? topRes.data.tracks : [])
      .map((t) => normalizeSpotifyTrack(t))
      .filter(Boolean);

    const mapAlbumList = (rawList, kind) => {
      const seen = new Set();
      const out = [];
      for (const a of Array.isArray(rawList) ? rawList : []) {
        if (!a?.id || !a?.name) continue;
        const key = a.name.toLowerCase().trim();
        if (seen.has(key)) continue;
        seen.add(key);
        const year = typeof a.release_date === 'string' ? a.release_date.slice(0, 4) : '';
        out.push({
          kind,
          id: a.id,
          spotifyUri: a.uri || `spotify:album:${a.id}`,
          title: a.name,
          artist: Array.isArray(a.artists) ? a.artists.map((x) => x.name).join(', ') : artistName,
          year: year || null,
          totalTracks: Number(a.total_tracks || 0),
          subtitle: [
            kind === 'single' ? (Number(a.total_tracks || 0) >= 4 ? 'EP' : 'Sencillo') : 'Álbum',
            year,
          ]
            .filter(Boolean)
            .join(' · '),
          thumbnail: a.images?.[0]?.url || '',
        });
      }
      return out;
    };

    const albums = mapAlbumList(albumsRes.data?.items, 'album');
    const singles = mapAlbumList(singlesRes.data?.items, 'single');
    const appearsOn = mapAlbumList(appearsRes.data?.items, 'album');

    let similarArtists = (Array.isArray(relatedRes.data?.artists) ? relatedRes.data.artists : [])
      .slice(0, 14)
      .map((a) => ({
        kind: 'artist',
        id: a.id,
        spotifyUri: a.uri || `spotify:artist:${a.id}`,
        title: a.name,
        subtitle: a.followers?.total
          ? `${Number(a.followers.total).toLocaleString('es-ES')} seguidores`
          : 'Artista',
        thumbnail: a.images?.[0]?.url || '',
      }));

    // Spotify Web API 2026: si /related-artists devolvió 404/vacío, buscar artistas del mismo género
    if (similarArtists.length === 0) {
      const simQuery = genres[0] || artistName;
      const simRes = await spotifyApiRequest(
        userId,
        `/search?q=${encodeURIComponent(simQuery)}&type=artist&limit=10`
      ).catch(() => null);
      similarArtists = (Array.isArray(simRes?.data?.artists?.items) ? simRes.data.artists.items : [])
        .filter((a) => a?.id && a.id !== artistId)
        .slice(0, 12)
        .map((a) => ({
          kind: 'artist',
          id: a.id,
          spotifyUri: a.uri || `spotify:artist:${a.id}`,
          title: a.name,
          subtitle: a.followers?.total
            ? `${Number(a.followers.total).toLocaleString('es-ES')} seguidores`
            : 'Artista',
          thumbnail: a.images?.[0]?.url || '',
        }));
    }

    const latestRelease =
      [...albums, ...singles].sort((a, b) => Number(b.year || 0) - Number(a.year || 0))[0] || null;

    const payload = {
      source: 'spotify',
      id: artistId,
      spotifyUri: profile.uri || `spotify:artist:${artistId}`,
      name: artistName,
      avatarUrl,
      bannerUrl: avatarUrl,
      subscribers: followers > 0 ? `${followers.toLocaleString('es-ES')} seguidores` : '',
      monthlyListeners: genres.length > 0 ? genres.slice(0, 2).join(' · ') : '',
      description: '',
      latestRelease,
      topTracks,
      albums,
      singles,
      appearsOn,
      videos: [],
      playlists: [],
      similarArtists,
    };

    if (spotifyArtistCache.size >= 80) {
      const firstKey = spotifyArtistCache.keys().next().value;
      if (firstKey) spotifyArtistCache.delete(firstKey);
    }
    spotifyArtistCache.set(cacheKey, { data: payload, ts: Date.now() });
    return res.json(payload);
  } catch (err) {
    return res.status(502).json({ error: 'Error cargando artista de Spotify', detail: String(err?.message || '') });
  }
});

/**
 * GET /api/spotify/search?q=<query>&type=track,playlist,artist&limit=10
 * Busca canciones, playlists y artistas directamente en el catálogo real de Spotify.
 * Nota Spotify Web API 2026 (Dev Mode): el parámetro `limit` máximo permitido en /search es 10.
 */
app.get('/api/spotify/search', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const q = String(req.query.q || '').trim();
  const rawType = String(req.query.type || 'track').toLowerCase();
  const allowedTypes = ['track', 'playlist', 'artist', 'album'];
  const requestedTypes = rawType
    .split(',')
    .map((t) => t.trim())
    .filter((t) => allowedTypes.includes(t));
  const typeParam = requestedTypes.length > 0 ? requestedTypes.join(',') : 'track';
  const limit = Math.min(25, Math.max(1, Number(req.query.limit) || 20));
  if (!q || q.length < 2) {
    return res.json({ tracks: [], albums: [], playlists: [], artists: [] });
  }

  const encoded = encodeURIComponent(q);
  let result = await spotifyApiRequest(userId, `/search?q=${encoded}&type=${typeParam}&limit=${limit}`);
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada', tracks: [], albums: [], playlists: [], artists: [] });
  }

  // Fallback automático si Spotify rechaza el límite en modo desarrollo
  if (result.status === 400 && limit > 10) {
    result = await spotifyApiRequest(userId, `/search?q=${encoded}&type=${typeParam}&limit=10`);
  }
  if (result.status === 400) {
    console.warn('[Spotify Search] 400 con limit=' + limit + ', reintentando con limit=5:', result.data);
    result = await spotifyApiRequest(userId, `/search?q=${encoded}&type=${typeParam}&limit=5`);
  }

  if (result.status !== 200) {
    const apiErr = result.data?.error?.message || result.data?.error || `HTTP ${result.status}`;
    console.warn('[Spotify Search] Error:', result.status, apiErr);
    return res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({
      tracks: [],
      playlists: [],
      artists: [],
      error: String(apiErr),
      requiresReauth: result.status === 403,
    });
  }

  const rawTracks = Array.isArray(result.data?.tracks?.items)
    ? result.data.tracks.items
    : Array.isArray(result.data?.items)
      ? result.data.items
      : [];
  const seenTracks = new Set();
  const tracks = [];
  for (const raw of rawTracks) {
    const t = normalizeSpotifyTrack(raw);
    if (t && !seenTracks.has(t.spotifyUri)) {
      seenTracks.add(t.spotifyUri);
      tracks.push(t);
    }
  }

  const MIX_TRANSITION_RE = /\b(mix|mezcla|transition|transici[oó]n|dj|blend|continuo|continuous|set|sesi[oó]n|nonstop|non-stop|crossfade)\b/i;
  const rawPlaylists = Array.isArray(result.data?.playlists?.items) ? result.data.playlists.items : [];
  const playlists = rawPlaylists
    .filter((p) => p && p.id)
    .map((p) => {
      const name = p.name || 'Playlist';
      const description = typeof p.description === 'string' ? p.description : '';
      return {
        id: p.id,
        name,
        description,
        uri: p.uri || `spotify:playlist:${p.id}`,
        snapshotId: typeof p.snapshot_id === 'string' ? p.snapshot_id : null,
        coverUrl: p.images?.[0]?.url || '',
        total: Number(p.items?.total ?? p.tracks?.total ?? 0),
        hasMixTransitions: MIX_TRANSITION_RE.test(name) || MIX_TRANSITION_RE.test(description),
      };
    });

  const rawArtists = Array.isArray(result.data?.artists?.items) ? result.data.artists.items : [];
  const artists = rawArtists
    .filter((a) => a && a.id)
    .map((a) => ({
      id: a.id,
      name: a.name || 'Artista',
      uri: a.uri || `spotify:artist:${a.id}`,
      imageUrl: a.images?.[0]?.url || '',
      genres: Array.isArray(a.genres) ? a.genres.slice(0, 2) : [],
      followers: Number(a.followers?.total || 0),
    }));

  const rawAlbums = Array.isArray(result.data?.albums?.items) ? result.data.albums.items : [];
  const albums = rawAlbums
    .filter((al) => al && al.id)
    .map((al) => ({
      id: al.id,
      name: al.name || 'Álbum',
      artist: Array.isArray(al.artists) ? al.artists.map((a) => a.name).filter(Boolean).join(', ') : 'Spotify',
      uri: al.uri || `spotify:album:${al.id}`,
      coverUrl: al.images?.[0]?.url || '',
      releaseDate: al.release_date || '',
      total: Number(al.total_tracks || 0),
    }));

  res.json({ tracks, albums, playlists, artists });
});

/**
 * GET /api/spotify/home-feed
 * Feed completo de Inicio estilo Square para Spotify en 1 sola llamada cacheada (5 min):
 * - Artistas más escuchados
 * - Novedades (álbumes recientes)
 * - Especialmente para ti
 * - Álbumes con canciones que te gustan
 * - Más como <Artista más escuchado>
 * - Podcasts
 */
const spotifyHomeFeedCache = new Map();
const spotifyPlaylistMetaCache = new Map();
const SPOTIFY_HOME_FEED_TTL_MS = 5 * 60 * 1000;

async function fetchSpotifyPlaylistOEmbed(playlistId) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/playlist/${playlistId}`)}`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      }
    );
    clearTimeout(timer);
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data?.title) return null;
    return {
      name: String(data.title),
      coverUrl: String(data.thumbnail_url || ''),
    };
  } catch {
    return null;
  }
}

async function fetchSpotifyEmbedPlaylist(playlistId) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(`https://open.spotify.com/embed/playlist/${playlistId}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const html = await resp.text();
    const markerIdx = html.indexOf('__NEXT_DATA__');
    if (markerIdx === -1) return null;
    const startIdx = html.indexOf('>', markerIdx);
    const endIdx = html.indexOf('</script>', startIdx + 1);
    if (startIdx === -1 || endIdx === -1) return null;
    const parsed = JSON.parse(html.slice(startIdx + 1, endIdx));
    const entity = parsed?.props?.pageProps?.state?.data?.entity;
    if (!entity) return null;
    const coverUrl =
      entity.coverArt?.sources?.[0]?.url ||
      entity.visualIdentity?.image?.[0]?.url ||
      '';
    const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
    const tracks = [];
    for (const item of rawList) {
      const uri = typeof item?.uri === 'string' ? item.uri : '';
      if (!uri.startsWith('spotify:track:')) continue;
      const trackId = uri.slice('spotify:track:'.length);
      tracks.push({
        id: uri,
        spotifyId: trackId,
        spotifyUri: uri,
        title: String(item.title || 'Sin título'),
        artist: String(item.subtitle || 'Artista desconocido').replace(/\u00a0/g, ' '),
        album: String(entity.name || ''),
        duration: Math.max(0, Math.round(Number(item.duration || 0) / 1000)),
        coverUrl,
        sourceType: 'spotify',
      });
    }
    return {
      name: String(entity.name || ''),
      description: String(entity.subtitle || ''),
      coverUrl,
      tracks,
    };
  } catch {
    return null;
  }
}

async function resolveContextPlaylistsFromPlayback(
  userId,
  activeContextUri,
  recentItems,
  fallbackContextMeta = null
) {
  const orderedIds = [];
  const seen = new Set();
  const extractPlaylistId = (uri) => {
    if (typeof uri !== 'string') return '';
    const m = uri.match(/^spotify:(?:user:[^:]+:)?playlist:([a-zA-Z0-9_-]+)$/);
    return m ? m[1] : '';
  };

  const pushFromUri = (uri) => {
    const id = extractPlaylistId(uri);
    if (id && !seen.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  };

  pushFromUri(activeContextUri);
  for (const entry of recentItems || []) {
    pushFromUri(entry?.context?.uri);
    if (orderedIds.length >= 8) break;
  }

  if (orderedIds.length === 0) return [];

  const activePlId = extractPlaylistId(activeContextUri);

  const now = Date.now();
  const results = await Promise.all(
    orderedIds.map(async (plId) => {
      const cached = spotifyPlaylistMetaCache.get(plId);
      if (cached && now - cached.ts < 10 * 60 * 1000) {
        return cached.meta;
      }
      const r = await spotifyApiRequest(
        userId,
        `/playlists/${plId}?fields=id,name,description,images,owner(display_name),tracks(total),uri`
      ).catch(() => null);
      if (r?.status === 200 && r.data?.id && r.data?.name) {
        const meta = {
          id: r.data.id,
          name: r.data.name,
          description: r.data.description || '',
          coverUrl: r.data.images?.[0]?.url || '',
          total: Number(r.data.tracks?.total || 0),
          owner: r.data.owner?.display_name || 'Spotify',
          spotifyUri: r.data.uri || `spotify:playlist:${r.data.id}`,
        };
        spotifyPlaylistMetaCache.set(plId, { meta, ts: Date.now() });
        return meta;
      }

      // Fallback público oEmbed para playlists algorítmicas/editoriales de Spotify (37i9dQZF1...)
      const oembed = await fetchSpotifyPlaylistOEmbed(plId);
      if (oembed && oembed.name) {
        const meta = {
          id: plId,
          name: oembed.name,
          description: 'Playlist de Spotify',
          coverUrl: oembed.coverUrl || (plId === activePlId ? fallbackContextMeta?.coverUrl || '' : ''),
          total: 0,
          owner: 'Spotify',
          spotifyUri: `spotify:playlist:${plId}`,
        };
        spotifyPlaylistMetaCache.set(plId, { meta, ts: Date.now() });
        return meta;
      }

      // Último recurso para playlist activa privada/personalizada: usar nombre del SDK y portada actual
      if (plId === activePlId && (fallbackContextMeta?.name || fallbackContextMeta?.coverUrl)) {
        return {
          id: plId,
          name: fallbackContextMeta?.name || 'Playlist activa de Spotify',
          description: 'Escuchando ahora en Spotify',
          coverUrl: fallbackContextMeta?.coverUrl || '',
          total: 0,
          owner: 'Spotify',
          spotifyUri: `spotify:playlist:${plId}`,
        };
      }
      return null;
    })
  );

  return results.filter(Boolean);
}

app.get('/api/spotify/home-feed', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const force = req.query.force === '1' || req.query.force === 'true';
  const queryContextUri = typeof req.query.contextUri === 'string' ? req.query.contextUri.trim() : '';
  const queryContextName = typeof req.query.contextName === 'string' ? req.query.contextName.trim() : '';

  // Respuesta instantánea (0 ms) desde caché si sigue vigente, evitando esperar `/me/player`
  const cached = spotifyHomeFeedCache.get(userId);
  if (
    !force &&
    cached &&
    Date.now() - cached.timestamp < SPOTIFY_HOME_FEED_TTL_MS &&
    (!queryContextUri || cached.contextUri === queryContextUri)
  ) {
    return res.json(cached.data);
  }

  const withHomeTimeout = (promise, ms, fallback) =>
    Promise.race([
      promise.catch(() => fallback),
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);

  try {
    // Ola 1 única paralela: player + top artists + seguidos + recientes + guardadas + novedades + podcasts
    const [currentResRaw, topArtistsMedRes, followingRes, recentRes, savedTracksRes, newRelRes, showsRes] =
      await Promise.all([
        withHomeTimeout(spotifyApiRequest(userId, '/me/player'), 2200, { status: 500, data: null }),
        withHomeTimeout(spotifyApiRequest(userId, '/me/top/artists?time_range=medium_term&limit=20'), 2800, {
          status: 500,
          data: null,
        }),
        withHomeTimeout(spotifyApiRequest(userId, '/me/following?type=artist&limit=50'), 2800, {
          status: 500,
          data: null,
        }),
        withHomeTimeout(spotifyApiRequest(userId, '/me/player/recently-played?limit=30'), 2800, {
          status: 500,
          data: null,
        }),
        withHomeTimeout(spotifyApiRequest(userId, '/me/tracks?limit=20'), 2800, { status: 500, data: null }),
        withHomeTimeout(spotifyApiRequest(userId, '/browse/new-releases?limit=10'), 2500, {
          status: 500,
          data: null,
        }),
        withHomeTimeout(spotifyApiRequest(userId, '/me/shows?limit=10'), 2500, { status: 500, data: null }),
      ]);

    const currentRes = currentResRaw;
    const liveContextUri =
      (currentRes?.status === 200 ? currentRes.data?.context?.uri || null : null) ||
      (queryContextUri || null);
    const liveTrackCover =
      currentRes?.status === 200 ? currentRes.data?.item?.album?.images?.[0]?.url || '' : '';

    if (recentRes.status === 401 && savedTracksRes.status === 401) {
      return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
    }

    const recentItems =
      recentRes.status === 200 && Array.isArray(recentRes.data?.items) ? recentRes.data.items : [];
    const savedTrackItems =
      savedTracksRes.status === 200 && Array.isArray(savedTracksRes.data?.items)
        ? savedTracksRes.data.items
        : [];

    // 1) Artistas más escuchados (orden oficial de Spotify)
    const primaryTopArtistsRaw =
      topArtistsMedRes.status === 200 && Array.isArray(topArtistsMedRes.data?.items)
        ? topArtistsMedRes.data.items
        : [];

    let topArtists = [];
    if (primaryTopArtistsRaw.length > 0) {
      topArtists = primaryTopArtistsRaw.slice(0, 20).map((a) => ({
        id: a.id || a.name,
        name: a.name || 'Artista',
        coverUrl: a.images?.[0]?.url || '',
        genres: Array.isArray(a.genres) ? a.genres.slice(0, 2) : [],
        spotifyUri: a.uri || '',
      }));
    } else {
      const counts = new Map();
      for (const entry of [...recentItems, ...savedTrackItems]) {
        const tr = entry?.track;
        const firstArtist = tr?.artists?.[0];
        if (!firstArtist?.name) continue;
        const key = firstArtist.name.toLowerCase();
        const prev = counts.get(key) || {
          id: firstArtist.id || key,
          name: firstArtist.name,
          coverUrl: tr?.album?.images?.[0]?.url || '',
          genres: [],
          spotifyUri: firstArtist.uri || '',
          count: 0,
        };
        prev.count += 1;
        counts.set(key, prev);
      }
      topArtists = [...counts.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 20);
    }

    // Artistas seguidos en tu biblioteca de Spotify (orden exacto de Spotify)
    const followedArtists =
      followingRes.status === 200 && Array.isArray(followingRes.data?.artists?.items)
        ? followingRes.data.artists.items.map((a) => ({
          id: a.id || a.name,
          name: a.name || 'Artista',
          coverUrl: a.images?.[0]?.url || '',
          genres: Array.isArray(a.genres) ? a.genres.slice(0, 2) : [],
          spotifyUri: a.uri || '',
        }))
        : [];

    const topArtistName = topArtists[0]?.name || '';

    // 2) Álbumes con canciones que te gustan (desde /me/tracks)
    const likedAlbumsMap = new Map();
    for (const entry of savedTrackItems) {
      const alb = entry?.track?.album;
      if (!alb?.id || likedAlbumsMap.has(alb.id)) continue;
      likedAlbumsMap.set(alb.id, {
        id: alb.id,
        name: alb.name || 'Álbum',
        artist: Array.isArray(alb.artists) ? alb.artists.map((a) => a.name).join(', ') : '',
        coverUrl: alb.images?.[0]?.url || '',
        total: Number(alb.total_tracks || 0),
        spotifyUri: alb.uri || `spotify:album:${alb.id}`,
      });
      if (likedAlbumsMap.size >= 10) break;
    }
    const likedAlbums = [...likedAlbumsMap.values()];

    // 3) Novedades (new-releases o búsqueda de álbumes recientes)
    let newReleases = [];
    if (newRelRes.status === 200 && Array.isArray(newRelRes.data?.albums?.items)) {
      newReleases = newRelRes.data.albums.items.slice(0, 10).map((alb) => ({
        id: alb.id,
        name: alb.name || 'Lanzamiento',
        artist: Array.isArray(alb.artists) ? alb.artists.map((a) => a.name).join(', ') : '',
        coverUrl: alb.images?.[0]?.url || '',
        total: Number(alb.total_tracks || 0),
        spotifyUri: alb.uri || `spotify:album:${alb.id}`,
      }));
    }

    // 4) Podcasts guardados + descubrimiento de podcasts si está vacío
    let podcasts = [];
    if (showsRes.status === 200 && Array.isArray(showsRes.data?.items)) {
      podcasts = showsRes.data.items
        .map((entry) => entry?.show || entry)
        .filter((s) => s?.id && s?.name)
        .slice(0, 10)
        .map((s) => ({
          id: s.id,
          name: s.name,
          publisher: s.publisher || 'Podcast Spotify',
          description: s.description || '',
          coverUrl: s.images?.[0]?.url || '',
          totalEpisodes: Number(s.total_episodes || 0),
          spotifyUri: s.uri || `spotify:show:${s.id}`,
        }));
    }

    // 5) Ola 2 única paralela (con tope suave de 2.2 s): descubrimiento por género y artista afín
    //    (evitando repetir canciones escuchadas recientemente en la cuenta).
    const recentUris = new Set();
    const recentSigs = new Set();
    for (const entry of recentItems) {
      const tr = normalizeSpotifyTrack(entry?.track);
      if (tr?.spotifyUri) recentUris.add(tr.spotifyUri);
      if (tr?.title) {
        const sig = normalizeSongSig(tr.artist, tr.title);
        if (sig) recentSigs.add(sig);
      }
    }

    // Determinar géneros activos desde la pista actual (si coincide con topArtists) o los 3 artistas top
    const activeTrackArtistNames = (
      currentRes?.status === 200 && Array.isArray(currentRes.data?.item?.artists)
        ? currentRes.data.item.artists.map((a) => String(a?.name || '').toLowerCase())
        : []
    );
    const activeArtistMatch = topArtists.find((a) =>
      activeTrackArtistNames.includes(String(a.name || '').toLowerCase())
    );
    const genreCandidates = [];
    for (const srcArtist of [activeArtistMatch, ...topArtists.slice(0, 3)]) {
      if (!srcArtist || !Array.isArray(srcArtist.genres)) continue;
      for (const g of srcArtist.genres) {
        const cleanG = String(g || '').trim();
        if (cleanG && !genreCandidates.includes(cleanG)) genreCandidates.push(cleanG);
      }
    }
    const primaryGenre = genreCandidates[0] || '';
    const secondaryGenre = genreCandidates[1] || '';
    const peerArtist =
      topArtists.find(
        (a, idx) =>
          idx > 0 &&
          a.name !== topArtistName &&
          primaryGenre &&
          Array.isArray(a.genres) &&
          a.genres.some((g) => String(g || '').toLowerCase().includes(primaryGenre.toLowerCase()))
      ) ||
      topArtists.find((a) => a.name !== topArtistName) ||
      null;
    const tasteArtistKeys = new Set(topArtists.map((a) => normalizeArtistKey(a.name)).filter(Boolean));

    const wantMoreLike = Boolean(primaryGenre || topArtistName || peerArtist?.name);
    const wantNewFallback = newReleases.length === 0;
    const wantPodcastFallback = podcasts.length < 4;

    const genreQuery = primaryGenre
      ? `genre:"${primaryGenre}"`
      : topArtistName;
    const peerQuery = peerArtist?.name
      ? `artist:"${peerArtist.name}"`
      : secondaryGenre
        ? `genre:"${secondaryGenre}"`
        : '';

    const [moreLikeRes, peerLikeRes, newFallbackRes, podFallbackRes, recentContextPlaylists] = await Promise.all([
      wantMoreLike && genreQuery
        ? withHomeTimeout(
          spotifyApiRequest(
            userId,
            `/search?q=${encodeURIComponent(genreQuery)}&type=track&limit=10&offset=${Math.random() < 0.5 ? 0 : 10}`
          ),
          2200,
          null
        )
        : Promise.resolve(null),
      peerQuery
        ? withHomeTimeout(
          spotifyApiRequest(userId, `/search?q=${encodeURIComponent(peerQuery)}&type=track&limit=10`),
          2200,
          null
        )
        : Promise.resolve(null),
      wantNewFallback
        ? withHomeTimeout(
          spotifyApiRequest(userId, `/search?q=${encodeURIComponent('tag:new')}&type=album&limit=10`),
          2200,
          null
        )
        : Promise.resolve(null),
      wantPodcastFallback
        ? withHomeTimeout(
          spotifyApiRequest(userId, `/search?q=${encodeURIComponent('musica cultura')}&type=show&limit=10`),
          2200,
          null
        )
        : Promise.resolve(null),
      withHomeTimeout(
        resolveContextPlaylistsFromPlayback(userId, liveContextUri, recentItems, {
          name: queryContextName,
          coverUrl: liveTrackCover,
        }),
        2200,
        []
      ),
    ]);

    const discoveryCandidates = [];
    if (moreLikeRes?.status === 200 && Array.isArray(moreLikeRes.data?.tracks?.items)) {
      for (const item of moreLikeRes.data.tracks.items) {
        const t = normalizeSpotifyTrack(item);
        if (t?.spotifyUri) {
          discoveryCandidates.push({
            track: t,
            sourceTag: primaryGenre ? 'genre' : 'seed_artist',
          });
        }
      }
    }
    if (peerLikeRes?.status === 200 && Array.isArray(peerLikeRes.data?.tracks?.items)) {
      for (const item of peerLikeRes.data.tracks.items) {
        const t = normalizeSpotifyTrack(item);
        if (t?.spotifyUri) {
          discoveryCandidates.push({
            track: t,
            sourceTag: peerArtist?.name ? 'taste_peer' : 'genre',
          });
        }
      }
    }

    // Si la búsqueda `genre:"..."` devolvió 0 resultados, probar consulta abierta del género o artista
    if (discoveryCandidates.length === 0 && (primaryGenre || topArtistName)) {
      const qFallback = primaryGenre ? `${primaryGenre} hits` : topArtistName;
      const fbRes = await withHomeTimeout(
        spotifyApiRequest(userId, `/search?q=${encodeURIComponent(qFallback)}&type=track&limit=10`),
        1800,
        null
      );
      if (fbRes?.status === 200 && Array.isArray(fbRes.data?.tracks?.items)) {
        for (const item of fbRes.data.tracks.items) {
          const t = normalizeSpotifyTrack(item);
          if (t?.spotifyUri) discoveryCandidates.push({ track: t, sourceTag: 'genre' });
        }
      }
    }

    const moreLikeTopArtist = buildGenreDiscoveryTracks({
      candidates: discoveryCandidates,
      seedArtist: topArtistName,
      recentUris,
      recentSigs,
      tasteArtistKeys,
      maxPerArtist: 2,
      maxSeedArtist: 2,
      limit: 12,
    });

    if (wantNewFallback && newFallbackRes?.status === 200 && Array.isArray(newFallbackRes.data?.albums?.items)) {
      newReleases = newFallbackRes.data.albums.items.slice(0, 10).map((alb) => ({
        id: alb.id,
        name: alb.name || 'Novedad',
        artist: Array.isArray(alb.artists) ? alb.artists.map((a) => a.name).join(', ') : '',
        coverUrl: alb.images?.[0]?.url || '',
        total: Number(alb.total_tracks || 0),
        spotifyUri: alb.uri || `spotify:album:${alb.id}`,
      }));
    }

    if (wantPodcastFallback && podFallbackRes?.status === 200 && Array.isArray(podFallbackRes.data?.shows?.items)) {
      const seenShow = new Set(podcasts.map((p) => p.id));
      for (const s of podFallbackRes.data.shows.items) {
        if (!s?.id || !s?.name || seenShow.has(s.id)) continue;
        seenShow.add(s.id);
        podcasts.push({
          id: s.id,
          name: s.name,
          publisher: s.publisher || 'Podcast Spotify',
          description: s.description || '',
          coverUrl: s.images?.[0]?.url || '',
          totalEpisodes: Number(s.total_episodes || 0),
          spotifyUri: s.uri || `spotify:show:${s.id}`,
        });
        if (podcasts.length >= 10) break;
      }
    }

    // 6) Especialmente para ti: descubrimiento fresco según tu género y gusto musical
    //    (evitando devolver lo que ya escuchaste hace poco), con hasta 2-3 guardadas no recientes.
    const madeForYou = [];
    const seenForYou = new Set();
    const pushForYou = (tr) => {
      if (!tr?.spotifyUri || seenForYou.has(tr.spotifyUri)) return;
      seenForYou.add(tr.spotifyUri);
      madeForYou.push(tr);
    };

    for (const tr of moreLikeTopArtist.slice(0, 10)) {
      pushForYou(tr);
      if (madeForYou.length >= 10) break;
    }

    const nonRecentSaved = savedTrackItems
      .map((e) => normalizeSpotifyTrack(e?.track))
      .filter((tr) => {
        if (!tr?.spotifyUri || seenForYou.has(tr.spotifyUri)) return false;
        const sig = normalizeSongSig(tr.artist, tr.title);
        return !recentUris.has(tr.spotifyUri) && (!sig || !recentSigs.has(sig));
      });
    for (const tr of nonRecentSaved.slice(0, 3)) {
      pushForYou(tr);
      if (madeForYou.length >= 12) break;
    }

    if (madeForYou.length === 0) {
      for (const e of savedTrackItems.slice(0, 12)) {
        pushForYou(normalizeSpotifyTrack(e?.track));
      }
    }

    // Construir objeto `liveContext` para que Inicio muestre SIEMPRE lo que estás escuchando
    // (playlist, álbum o "Tus me gusta"), incluso si la playlist es algorítmica o del formato spotify:user:...:playlist:ID
    let liveContext = null;
    if (liveContextUri) {
      const plM = liveContextUri.match(/^spotify:(?:user:[^:]+:)?playlist:([a-zA-Z0-9_-]+)$/);
      const albM = liveContextUri.match(/^spotify:(?:user:[^:]+:)?album:([a-zA-Z0-9_-]+)$/);
      const isCol = /:collection$/i.test(liveContextUri);
      if (plM) {
        const matched = recentContextPlaylists.find((p) => p.id === plM[1]);
        liveContext = {
          type: 'playlist',
          id: plM[1],
          uri: `spotify:playlist:${plM[1]}`,
          name: matched?.name || queryContextName || 'Playlist de Spotify',
          coverUrl: matched?.coverUrl || liveTrackCover || '',
          total: matched?.total || 0,
        };
      } else if (albM) {
        const curAlb = currentRes?.status === 200 ? currentRes.data?.item?.album : null;
        liveContext = {
          type: 'album',
          id: albM[1],
          uri: `spotify:album:${albM[1]}`,
          name: curAlb?.name || queryContextName || 'Álbum de Spotify',
          coverUrl: curAlb?.images?.[0]?.url || liveTrackCover || '',
          artist: curAlb?.artists?.map((a) => a.name).join(', ') || '',
        };
      } else if (isCol) {
        liveContext = {
          type: 'collection',
          id: 'liked-songs',
          uri: liveContextUri,
          name: 'Tus me gusta',
          coverUrl: liveTrackCover || '',
        };
      }
    }

    const payload = {
      liveContextUri,
      liveContext,
      recentContextPlaylists,
      topArtistName,
      topArtists,
      followedArtists,
      newReleases,
      madeForYou,
      likedAlbums,
      moreLikeTopArtist,
      podcasts,
    };

    spotifyHomeFeedCache.set(userId, {
      data: payload,
      contextUri: liveContextUri,
      timestamp: Date.now(),
    });
    return res.json(payload);
  } catch (err) {
    return res.status(500).json({ error: 'Error cargando Inicio de Spotify.', detail: String(err?.message || '') });
  }
});

/**
 * GET /api/spotify/wrapped?range=short_term|medium_term|long_term
 * Genera el resumen estilo Spotify Wrapped / Square (Top Artistas, Top Canciones, Géneros, Aura Musical y Horario Pico).
 * Si la sesión aún no tiene `user-top-read`, calcula el resumen automáticamente desde `recently-played` sin errores.
 */
app.get('/api/spotify/wrapped', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawRange = String(req.query.range || 'medium_term');
  const range =
    rawRange === 'short_term' || rawRange === 'long_term' ? rawRange : 'medium_term';

  try {
    const year = new Date().getFullYear();
    const [profileRes, topArtistsRes, topTracksRes, recentRes, userPlRes, wrappedGlobalRes, wrappedLatamRes] = await Promise.all([
      spotifyApiRequest(userId, '/me').catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/me/top/artists?time_range=${range}&limit=10`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/me/top/tracks?time_range=${range}&limit=10`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, '/me/player/recently-played?limit=50').catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, '/me/playlists?limit=50').catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/search?q=${encodeURIComponent(`Top Tracks of ${year}`)}&type=playlist&limit=10`).catch(() => ({ status: 500, data: null })),
      spotifyApiRequest(userId, `/search?q=${encodeURIComponent(`Top Canciones ${year}`)}&type=playlist&limit=10`).catch(() => ({ status: 500, data: null })),
    ]);

    if (profileRes.status === 401 || recentRes.status === 401) {
      return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
    }

    const needsTopScope = topArtistsRes.status === 403 || topTracksRes.status === 403;
    const recentItems =
      recentRes.status === 200 && Array.isArray(recentRes.data?.items) ? recentRes.data.items : [];

    // 1) Top Artistas (oficial o agregado desde recientes si falta scope)
    let topArtists = [];
    if (topArtistsRes.status === 200 && Array.isArray(topArtistsRes.data?.items) && topArtistsRes.data.items.length > 0) {
      topArtists = topArtistsRes.data.items.slice(0, 10).map((a) => ({
        id: a.id || a.name,
        name: a.name || 'Artista',
        coverUrl: a.images?.[0]?.url || '',
        genres: Array.isArray(a.genres) ? a.genres.slice(0, 3) : [],
        popularity: Number(a.popularity || 0),
        spotifyUri: a.uri || '',
      }));
    } else {
      const artistCounts = new Map();
      for (const entry of recentItems) {
        const tr = entry?.track;
        const cover = tr?.album?.images?.[0]?.url || '';
        const firstArtist = tr?.artists?.[0];
        if (!firstArtist?.name) continue;
        const key = firstArtist.name.toLowerCase();
        const prev = artistCounts.get(key) || {
          id: firstArtist.id || key,
          name: firstArtist.name,
          coverUrl: cover,
          genres: [],
          popularity: Number(tr?.popularity || 70),
          spotifyUri: firstArtist.uri || '',
          count: 0,
        };
        prev.count += 1;
        if (!prev.coverUrl && cover) prev.coverUrl = cover;
        artistCounts.set(key, prev);
      }
      topArtists = [...artistCounts.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
    }

    // 2) Top Canciones (oficial o agregado desde recientes si falta scope)
    let topTracks = [];
    if (topTracksRes.status === 200 && Array.isArray(topTracksRes.data?.items) && topTracksRes.data.items.length > 0) {
      topTracks = topTracksRes.data.items
        .map((t) => normalizeSpotifyTrack(t))
        .filter(Boolean)
        .slice(0, 10);
    } else {
      const trackCounts = new Map();
      for (const entry of recentItems) {
        const norm = normalizeSpotifyTrack(entry?.track);
        if (!norm?.spotifyUri) continue;
        const prev = trackCounts.get(norm.spotifyUri) || { track: norm, count: 0 };
        prev.count += 1;
        trackCounts.set(norm.spotifyUri, prev);
      }
      topTracks = [...trackCounts.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 10)
        .map((x) => x.track);
    }

    // 3) Géneros principales y distribución
    const genreCounts = new Map();
    for (const a of topArtists) {
      for (const g of a.genres || []) {
        const label = String(g || '').trim();
        if (!label) continue;
        genreCounts.set(label, (genreCounts.get(label) || 0) + 1);
      }
    }
    const totalGenreHits = [...genreCounts.values()].reduce((s, n) => s + n, 0) || 1;
    const topGenres = [...genreCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({
        name: name.replace(/\b\w/g, (c) => c.toUpperCase()),
        percent: Math.max(12, Math.round((count / totalGenreHits) * 100)),
      }));

    // 4) Horario pico y minutos estimados de escucha
    const hourBuckets = { madrugada: 0, manana: 0, tarde: 0, noche: 0 };
    let recentDurationSec = 0;
    const uniqueArtists = new Set(topArtists.map((a) => a.name.toLowerCase()));
    for (const entry of recentItems) {
      const dur = Math.round((Number(entry?.track?.duration_ms) || 180000) / 1000);
      recentDurationSec += dur;
      if (entry?.track?.artists?.[0]?.name) {
        uniqueArtists.add(entry.track.artists[0].name.toLowerCase());
      }
      if (entry?.played_at) {
        const h = new Date(entry.played_at).getHours();
        if (h < 6) hourBuckets.madrugada++;
        else if (h < 12) hourBuckets.manana++;
        else if (h < 19) hourBuckets.tarde++;
        else hourBuckets.noche++;
      }
    }
    const peakKey = Object.entries(hourBuckets).sort((a, b) => b[1] - a[1])[0]?.[0] || 'noche';
    const peakHourLabel =
      peakKey === 'madrugada'
        ? 'Madrugada (00:00 – 06:00)'
        : peakKey === 'manana'
          ? 'Mañana (06:00 – 12:00)'
          : peakKey === 'tarde'
            ? 'Tarde (12:00 – 19:00)'
            : 'Noche (19:00 – 00:00)';

    const rangeMultiplier = range === 'short_term' ? 4.5 : range === 'long_term' ? 38 : 16;
    const estimatedMinutes = Math.max(
      Math.round(recentDurationSec / 60),
      Math.round((recentDurationSec / 60) * rangeMultiplier) || topTracks.length * 42
    );

    // 5) Arquetipo / Aura Musical estilo Wrapped
    const primaryGenreLower = (topGenres[0]?.name || '').toLowerCase();
    let auraTitle = 'Explorador Sónico';
    let auraSubtitle = 'Mezclas ritmos intensos con descubrimientos constantes.';
    let auraColors = ['#1db954', '#00f2fe', '#7c3aed'];
    if (/reggaeton|urbano|latin|trap/.test(primaryGenreLower)) {
      auraTitle = 'Frecuencia Urbana';
      auraSubtitle = 'Tu pulso vibra con bajos profundos, perreo y energía nocturna.';
      auraColors = ['#ff2e63', '#ff8c00', '#7c3aed'];
    } else if (/pop|dance|electronic|house/.test(primaryGenreLower)) {
      auraTitle = 'Pulso Neón';
      auraSubtitle = 'Te mueves entre melodías luminosas, sintetizadores y ritmo constante.';
      auraColors = ['#00f2fe', '#a855f7', '#ec4899'];
    } else if (/rock|metal|indie|alt/.test(primaryGenreLower)) {
      auraTitle = 'Alma Eléctrica';
      auraSubtitle = 'Guitarras crudas, atmósferas intensas y clásicos que nunca envejecen.';
      auraColors = ['#f43f5e', '#f59e0b', '#3b82f6'];
    } else if (/hip hop|rap|r&b/.test(primaryGenreLower)) {
      auraTitle = 'Flujo Nocturno';
      auraSubtitle = 'Líricas afiladas, beats hipnóticos y sesiones largas sin pausa.';
      auraColors = ['#10b981', '#06b6d4', '#6366f1'];
    }

    // 6) Playlists personales de Wrapped del usuario (incluyendo las que está escuchando en tiempo real)
    const livePlayingRes = await spotifyApiRequest(userId, '/me/player/currently-playing').catch(() => null);
    const liveWrapContextUri = livePlayingRes?.status === 200 ? livePlayingRes.data?.context?.uri || null : null;
    const liveContextPlaylists = await resolveContextPlaylistsFromPlayback(
      userId,
      liveWrapContextUri,
      recentItems
    );

    const userPlaylistsRaw =
      userPlRes?.status === 200 && Array.isArray(userPlRes.data?.items) ? userPlRes.data.items : [];
    const personalWrappedRe = /tu top de canciones|tus canciones más escuchadas|tus canciones mas escuchadas|your top songs|wrapped|on repeat|tu resumen|top songs/i;
    const personalWrappedPlaylists = [];
    const seenPlId = new Set();

    // Priorizar playlists de Wrapped que el usuario está escuchando ahora o escuchó recientemente en Spotify
    for (const pl of liveContextPlaylists) {
      if (!pl?.id || seenPlId.has(pl.id)) continue;
      if (!personalWrappedRe.test(pl.name || '')) continue;
      seenPlId.add(pl.id);
      personalWrappedPlaylists.push(pl);
    }

    for (const pl of userPlaylistsRaw) {
      if (!pl?.id || !pl?.name || seenPlId.has(pl.id)) continue;
      if (!personalWrappedRe.test(pl.name)) continue;
      seenPlId.add(pl.id);
      personalWrappedPlaylists.push({
        id: pl.id,
        name: pl.name,
        description: pl.description || 'Las canciones que más has escuchado',
        coverUrl: pl.images?.[0]?.url || '',
        total: Number(pl.tracks?.total || 0),
        owner: pl.owner?.display_name || 'Spotify',
        spotifyUri: pl.uri || `spotify:playlist:${pl.id}`,
      });
    }

    // 7) Playlists editoriales oficiales de Wrapped <year> (Top Tracks of <year> Global, Top Canciones <país>, etc.)
    const editorialRaw = [
      ...(wrappedLatamRes?.status === 200 && Array.isArray(wrappedLatamRes.data?.playlists?.items)
        ? wrappedLatamRes.data.playlists.items
        : []),
      ...(wrappedGlobalRes?.status === 200 && Array.isArray(wrappedGlobalRes.data?.playlists?.items)
        ? wrappedGlobalRes.data.playlists.items
        : []),
    ].filter((pl) => pl && pl.id && pl.name);

    // Priorizar playlists oficiales de Spotify (`owner.id === 'spotify'`) primero
    editorialRaw.sort((a, b) => {
      const aOfficial = String(a?.owner?.id || '').toLowerCase() === 'spotify' ? 0 : 1;
      const bOfficial = String(b?.owner?.id || '').toLowerCase() === 'spotify' ? 0 : 1;
      return aOfficial - bOfficial;
    });

    const wrappedPlaylists = [];
    for (const pl of editorialRaw) {
      if (seenPlId.has(pl.id)) continue;
      seenPlId.add(pl.id);
      wrappedPlaylists.push({
        id: pl.id,
        name: pl.name,
        description: pl.description || `Wrapped ${year}`,
        coverUrl: pl.images?.[0]?.url || '',
        total: Number(pl.tracks?.total || 0),
        owner: pl.owner?.display_name || 'Spotify',
        spotifyUri: pl.uri || `spotify:playlist:${pl.id}`,
      });
      if (wrappedPlaylists.length >= 12) break;
    }

    return res.json({
      range,
      year,
      needsTopScope,
      user: {
        displayName: profileRes.data?.display_name || 'Tu Cuenta Spotify',
        avatarUrl: profileRes.data?.images?.[0]?.url || '',
      },
      stats: {
        estimatedMinutes,
        uniqueArtists: Math.max(uniqueArtists.size, topArtists.length),
        tracksAnalyzed: Math.max(recentItems.length, topTracks.length),
        peakHourLabel,
      },
      aura: {
        title: auraTitle,
        subtitle: auraSubtitle,
        colors: auraColors,
      },
      topArtists,
      topTracks,
      topGenres,
      personalWrappedPlaylists,
      wrappedPlaylists,
    });
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo generar tu Spotify Wrapped.', detail: String(err?.message || '') });
  }
});

/**
 * GET /api/spotify/recent
 * Canciones escuchadas recientemente en Spotify
 */
app.get('/api/spotify/recent', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await spotifyApiRequest(userId, '/me/player/recently-played?limit=25');
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  // Si Spotify responde 403 (scope faltante o restricción temporal), degradar sin error rojo en consola
  if (result.status === 403) {
    return res.json({ tracks: [] });
  }
  const seen = new Set();
  const tracks = [];
  if (Array.isArray(result.data?.items)) {
    for (const entry of result.data.items) {
      const t = entry?.track;
      if (!t || !t.uri || seen.has(t.uri)) continue;
      seen.add(t.uri);
      tracks.push({
        id: t.uri,
        spotifyUri: t.uri,
        title: t.name || 'Sin título',
        artist: Array.isArray(t.artists) ? t.artists.map((ar) => ar.name).join(', ') : 'Spotify',
        album: t.album?.name || '',
        duration: Math.round((t.duration_ms || 0) / 1000),
        coverUrl: t.album?.images?.[0]?.url || '',
        sourceType: 'spotify',
      });
    }
  }
  res.json({ tracks });
});

/**
 * POST /api/spotify/shuffle
 * Activa o desactiva reproducción aleatoria real en Spotify Connect
 */
app.post('/api/spotify/shuffle', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const state = Boolean(req.body?.state);
  const result = await spotifyApiRequest(userId, `/me/player/shuffle?state=${state}`, 'PUT');
  if (result.status >= 200 && result.status < 300) {
    spotifyQueueCache.delete(userId);
    return res.json({ success: true, state });
  }
  if (result.status === 403 || result.status === 404) {
    return res.json({ success: false, restricted: true, state });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al cambiar aleatorio' });
});

/**
 * POST /api/spotify/repeat
 * Cambia el modo de repetición real en Spotify Connect ('off' | 'context' | 'track')
 */
app.post('/api/spotify/repeat', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawState = String(req.body?.state || 'off');
  const state = rawState === 'track' || rawState === 'context' ? rawState : 'off';
  const result = await spotifyApiRequest(userId, `/me/player/repeat?state=${state}`, 'PUT');
  if (result.status >= 200 && result.status < 300) {
    return res.json({ success: true, state });
  }
  if (result.status === 403 || result.status === 404) {
    return res.json({ success: false, restricted: true, state });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al cambiar repetición' });
});

/**
 * GET /api/spotify/saved?id=<trackId>
 * Comprueba si una canción está guardada en "Tus me gusta" de Spotify
 */
app.get('/api/spotify/saved', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const trackId = String(req.query.id || '').replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '');
  if (!trackId) return res.json({ saved: false });
  const result = await spotifyApiRequest(userId, `/me/tracks/contains?ids=${trackId}`);
  if (result.status === 200 && Array.isArray(result.data)) {
    return res.json({ saved: Boolean(result.data[0]) });
  }
  return res.json({ saved: false, requiresReauth: result.status === 403 });
});

/**
 * GET /api/spotify/liked
 * Devuelve TODAS las canciones de "Tus me gusta" de Spotify (/me/tracks paginado en lotes paralelos hasta 2000 pistas).
 */
app.get('/api/spotify/liked', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const force = req.query.force === '1' || req.query.force === 'true';
  const now = Date.now();
  const cached = spotifyLikedTracksCache.get(userId);
  if (!force && cached && now - cached.timestamp < 30000) {
    return res.json(cached.data);
  }

  const result = await fetchAllSpotifyLikedTracks(userId, { maxTracks: 2000 });
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }
  if (result.status === 403) {
    return res.json({ tracks: [], total: 0, hasMore: false, requiresReauth: true });
  }
  if (result.status !== 200) {
    return res.status(result.status || 500).json({ error: 'No se pudieron cargar tus Me gusta de Spotify' });
  }

  const payload = {
    tracks: result.tracks,
    total: result.total,
    hasMore: result.hasMore,
  };
  spotifyLikedTracksCache.set(userId, { data: payload, timestamp: now });
  return res.json(payload);
});

/**
 * POST /api/spotify/saved
 * Añade o quita una canción en "Tus me gusta" de Spotify (Corazón real)
 */
app.post('/api/spotify/saved', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const trackId = String(req.body?.trackId || '').replace(/^spotify:track:/, '').replace(/[^a-zA-Z0-9]/g, '');
  const saved = Boolean(req.body?.saved);
  if (!trackId) return res.status(400).json({ error: 'trackId inválido' });
  const result = await spotifyApiRequest(userId, `/me/tracks?ids=${trackId}`, saved ? 'PUT' : 'DELETE');
  if (result.status >= 200 && result.status < 300) {
    spotifyLikedTracksCache.delete(userId);
    return res.json({ success: true, saved });
  }
  return res.json({ success: false, saved: !saved, requiresReauth: result.status === 403 });
});

/**
 * GET /api/spotify/playlists/:playlistId/tracks
 * Obtiene las canciones de una playlist específica de Spotify
 */
app.get('/api/spotify/playlists/:playlistId/tracks', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const playlistId = String(req.params.playlistId || '')
    .replace(/^spotify:playlist:/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '');
  if (!playlistId) {
    return res.status(400).json({ error: 'playlistId inválido' });
  }

  if (playlistId === 'liked-songs' || playlistId === 'liked') {
    const force = req.query.force === '1' || req.query.force === 'true';
    const now = Date.now();
    const cached = spotifyLikedTracksCache.get(userId);
    if (!force && cached && now - cached.timestamp < 30000) {
      return res.json(cached.data);
    }
    const liked = await fetchAllSpotifyLikedTracks(userId, { maxTracks: 2000 });
    if (liked.status === 401) {
      return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
    }
    const payload = {
      tracks: liked.tracks,
      total: liked.total,
      hasMore: liked.hasMore,
    };
    if (liked.status === 200) {
      spotifyLikedTracksCache.set(userId, { data: payload, timestamp: now });
    }
    return res.json(payload);
  }

  const cacheKey = `${userId}:${playlistId}`;
  const now = Date.now();
  const force = req.query.force === '1' || req.query.force === 'true';
  const cached = spotifyPlaylistTracksCache.get(cacheKey);
  if (!force && cached && now - cached.timestamp < 15000) {
    return res.json(cached.data);
  }

  // Capa 1: Spotify Web API (/items → /tracks → /playlists/:id) — paginado hasta 2000 pistas en lotes paralelos de 4
  let result = await spotifyApiRequest(userId, `/playlists/${playlistId}/items?limit=100&offset=0`).catch(() => ({
    status: 500,
    data: null,
  }));
  if (result.status === 401) {
    return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
  }

  let rawEntries =
    result.status === 200 && Array.isArray(result.data?.items) ? [...result.data.items] : [];
  if (result.status === 200 && (result.data?.next || Number(result.data?.total || 0) > 100) && rawEntries.length >= 100) {
    const reportedTotal = Number(result.data?.total || 0);
    const maxOffset = Math.min(reportedTotal || 2000, 2000);
    const offsets = [];
    for (let off = 100; off < maxOffset; off += 100) offsets.push(off);
    const BATCH_SIZE = 4;
    for (let i = 0; i < offsets.length; i += BATCH_SIZE) {
      const batch = offsets.slice(i, i + BATCH_SIZE);
      const responses = await Promise.all(
        batch.map((off) =>
          spotifyApiRequest(userId, `/playlists/${playlistId}/items?limit=100&offset=${off}`).catch(() => null)
        )
      );
      let stop = false;
      for (const pNext of responses) {
        if (pNext?.status === 200 && Array.isArray(pNext.data?.items) && pNext.data.items.length > 0) {
          rawEntries = rawEntries.concat(pNext.data.items);
          if (pNext.data.items.length < 100) stop = true;
        } else {
          stop = true;
        }
      }
      if (stop) break;
    }
  }

  if (rawEntries.length === 0) {
    const legacyRes = await spotifyApiRequest(userId, `/playlists/${playlistId}/tracks?limit=100&offset=0`).catch(() => ({
      status: 500,
      data: null,
    }));
    if (legacyRes.status === 401) {
      return res.status(401).json({ error: 'Spotify no conectado o sesión expirada' });
    }
    if (legacyRes.status === 200 && Array.isArray(legacyRes.data?.items)) {
      rawEntries = [...legacyRes.data.items];
      result = legacyRes;
      if ((legacyRes.data?.next || Number(legacyRes.data?.total || 0) > 100) && rawEntries.length >= 100) {
        const reportedTotal = Number(legacyRes.data?.total || 0);
        const maxOffset = Math.min(reportedTotal || 2000, 2000);
        const offsets = [];
        for (let off = 100; off < maxOffset; off += 100) offsets.push(off);
        const BATCH_SIZE = 4;
        for (let i = 0; i < offsets.length; i += BATCH_SIZE) {
          const batch = offsets.slice(i, i + BATCH_SIZE);
          const responses = await Promise.all(
            batch.map((off) =>
              spotifyApiRequest(userId, `/playlists/${playlistId}/tracks?limit=100&offset=${off}`).catch(() => null)
            )
          );
          let stop = false;
          for (const pNext of responses) {
            if (pNext?.status === 200 && Array.isArray(pNext.data?.items) && pNext.data.items.length > 0) {
              rawEntries = rawEntries.concat(pNext.data.items);
              if (pNext.data.items.length < 100) stop = true;
            } else {
              stop = true;
            }
          }
          if (stop) break;
        }
      }
    }
  }

  if (rawEntries.length === 0) {
    const fullRes = await spotifyApiRequest(userId, `/playlists/${playlistId}`).catch(() => ({
      status: 500,
      data: null,
    }));
    if (fullRes.status === 200 && fullRes.data) {
      const fromItems = Array.isArray(fullRes.data.items?.items) ? fullRes.data.items.items : [];
      const fromTracks = Array.isArray(fullRes.data.tracks?.items) ? fullRes.data.tracks.items : [];
      rawEntries = fromItems.length > 0 ? fromItems : fromTracks;
      result = fullRes;
    }
  }

  const seen = new Set();
  const tracks = [];
  const pushTrack = (t, addedAtMs = 0) => {
    if (t && t.spotifyUri && !seen.has(t.spotifyUri)) {
      seen.add(t.spotifyUri);
      tracks.push(addedAtMs ? { ...t, addedAt: addedAtMs } : t);
    }
  };

  for (const entry of rawEntries) {
    const candidate = entry?.item || entry?.track || entry;
    const addedAtMs = typeof entry?.added_at === 'string' ? Date.parse(entry.added_at) || 0 : 0;
    pushTrack(normalizeSpotifyTrack(candidate), addedAtMs);
  }

  // Capa 2: Spotify Embed JSON (funciona para playlists editoriales/algorítmicas 37i9dQZF1... bloqueadas en Web API 2026)
  let embedMeta = null;
  if (tracks.length === 0) {
    embedMeta = await fetchSpotifyEmbedPlaylist(playlistId);
    if (embedMeta && embedMeta.tracks.length > 0) {
      // Enriquecer portadas reales en lote vía /tracks?ids=... (máx 50)
      const ids = embedMeta.tracks
        .map((t) => t.spotifyId)
        .filter(Boolean)
        .slice(0, 50);
      const enrichedMap = new Map();
      if (ids.length > 0) {
        const batchRes = await spotifyApiRequest(userId, `/tracks?ids=${ids.join(',')}`).catch(() => null);
        if (batchRes?.status === 200 && Array.isArray(batchRes.data?.tracks)) {
          for (const rawT of batchRes.data.tracks) {
            const nt = normalizeSpotifyTrack(rawT);
            if (nt?.spotifyUri) enrichedMap.set(nt.spotifyUri, nt);
          }
        }
      }
      for (const et of embedMeta.tracks) {
        pushTrack(enrichedMap.get(et.spotifyUri) || et);
      }
    }
  }

  // Capa 3: Si es una playlist personalizada activa/reciente (ej. "Tu top de canciones de 2026"),
  // extraer sus canciones reales desde la reproducción actual, la cola y el historial de ese contexto
  const targetContextUri = `spotify:playlist:${playlistId}`;
  if (tracks.length === 0) {
    const [playerRes, queueRes, recentRes] = await Promise.all([
      spotifyApiRequest(userId, '/me/player').catch(() => null),
      spotifyApiRequest(userId, '/me/player/queue').catch(() => null),
      spotifyApiRequest(userId, '/me/player/recently-played?limit=50').catch(() => null),
    ]);
    const isActiveContext = playerRes?.status === 200 && playerRes.data?.context?.uri === targetContextUri;
    if (isActiveContext) {
      if (playerRes.data?.item) pushTrack(normalizeSpotifyTrack(playerRes.data.item));
      if (queueRes?.status === 200) {
        if (queueRes.data?.currently_playing) {
          pushTrack(normalizeSpotifyTrack(queueRes.data.currently_playing));
        }
        for (const qItem of Array.isArray(queueRes.data?.queue) ? queueRes.data.queue : []) {
          pushTrack(normalizeSpotifyTrack(qItem));
        }
      }
    }
    if (recentRes?.status === 200 && Array.isArray(recentRes.data?.items)) {
      for (const entry of recentRes.data.items) {
        if (entry?.context?.uri === targetContextUri) {
          pushTrack(normalizeSpotifyTrack(entry?.track));
        }
      }
    }
  }

  // Capa 4: Para playlists personalizadas de Wrapped ("Your Top Songs 2026" / 37i9dQZF1F... / "On Repeat")
  // completar con los top tracks reales de la cuenta del usuario si Spotify bloqueó la lectura directa
  if (tracks.length < 5) {
    const hintName = String(embedMeta?.name || req.query.name || '').trim();
    const oembedMeta = !hintName ? await fetchSpotifyPlaylistOEmbed(playlistId) : null;
    const resolvedTitle = hintName || oembedMeta?.name || '';
    const isPersonalTopPlaylist =
      /^37i9dQZF1F/i.test(playlistId) ||
      /top songs|top de canciones|más escuchadas|mas escuchadas|wrapped|on repeat|en repetición/i.test(resolvedTitle);
    if (isPersonalTopPlaylist) {
      const range = /on repeat|repetición/i.test(resolvedTitle) ? 'short_term' : 'long_term';
      const topRes = await spotifyApiRequest(userId, `/me/top/tracks?time_range=${range}&limit=50`).catch(() => null);
      if (topRes?.status === 200 && Array.isArray(topRes.data?.items)) {
        for (const item of topRes.data.items) {
          pushTrack(normalizeSpotifyTrack(item));
        }
      }
    }
  }

  // Capa 5: Rescate para Mixes algorítmicos o playlists editoriales bloqueadas por la API Dev de Spotify
  // (`/v1/search` limitado a limit=10 en Spotify 2026) o top tracks del usuario
  if (tracks.length === 0) {
    const cleanName = String(embedMeta?.name || req.query.name || '').trim();
    if (cleanName && !/^daily mix|^discover weekly|^release radar/i.test(cleanName)) {
      const sRes = await spotifyApiRequest(
        userId,
        `/search?q=${encodeURIComponent(cleanName)}&type=track&limit=10`
      ).catch(() => null);
      if (sRes?.status === 200 && Array.isArray(sRes.data?.tracks?.items)) {
        for (const item of sRes.data.tracks.items) {
          pushTrack(normalizeSpotifyTrack(item));
        }
      }
    }
    if (tracks.length === 0) {
      const topFallback = await spotifyApiRequest(
        userId,
        '/me/top/tracks?time_range=short_term&limit=30'
      ).catch(() => null);
      if (topFallback?.status === 200 && Array.isArray(topFallback.data?.items)) {
        for (const item of topFallback.data.items) {
          pushTrack(normalizeSpotifyTrack(item));
        }
      }
    }
  }

  const payload = { playlistId, tracks, requiresReauth: tracks.length === 0 && result.status === 403 };
  if (tracks.length > 0) {
    spotifyPlaylistTracksCache.set(cacheKey, { data: payload, timestamp: now });
  }
  res.json(payload);
});

/**
 * GET /api/spotify/devices
 * Lista los dispositivos Spotify Connect disponibles (Aura Studio, teléfono, PC, altavoces).
 */
app.get('/api/spotify/devices', authMiddleware, async (req, res) => {
  try {
    const userId = req.user.userId || req.user.id;
    const result = await spotifyApiRequest(userId, '/me/player/devices');
    if (result.status >= 200 && result.status < 300) {
      const raw = Array.isArray(result.data?.devices) ? result.data.devices : [];
      const devices = raw
        .filter((d) => d && d.id)
        .map((d) => ({
          id: d.id,
          name: d.name || 'Dispositivo Spotify',
          type: d.type || 'Computer',
          isActive: Boolean(d.is_active),
          isRestricted: Boolean(d.is_restricted),
          volumePercent: typeof d.volume_percent === 'number' ? d.volume_percent : null,
        }));
      return res.json({ devices });
    }
    if (result.status === 401) {
      return res.status(401).json({ connected: false, devices: [], error: 'Spotify no conectado' });
    }
    if (result.status === 403 || result.status === 404) {
      return res.json({ devices: [], restricted: true });
    }
    return res.status(result.status || 500).json(result.data || { error: 'No se pudieron obtener dispositivos' });
  } catch (err) {
    console.error('[Spotify Devices] Error controlado:', err?.stack || err);
    return res.status(200).json({ connected: false, devices: [], error: err?.message || 'Error consultando dispositivos' });
  }
});

/**
 * POST /api/spotify/volume
 * Sincroniza el volumen (0–100) con el dispositivo activo de Spotify Connect.
 */
app.post('/api/spotify/volume', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawPct = Number(req.body?.volume_percent);
  if (!Number.isFinite(rawPct)) {
    return res.status(400).json({ error: 'volume_percent requerido' });
  }
  const pct = Math.max(0, Math.min(100, Math.round(rawPct)));
  const deviceId = typeof req.body?.device_id === 'string' && req.body.device_id.trim()
    ? `&device_id=${encodeURIComponent(req.body.device_id.trim())}`
    : '';
  const result = await spotifyApiRequest(userId, `/me/player/volume?volume_percent=${pct}${deviceId}`, 'PUT');
  if (result.status >= 200 && result.status < 300) {
    return res.json({ success: true, volumePercent: pct });
  }
  if (result.status === 403 || result.status === 404) {
    return res.json({ success: false, restricted: true });
  }
  return res.status(result.status || 500).json(result.data || { error: 'Error ajustando volumen en Spotify' });
});

/**
 * POST /api/spotify/transfer
 * Transfiere la reproducción activa al dispositivo Web Playback SDK de Auralis Studio
 * mediante PUT /v1/me/player ({ device_ids: [deviceId], play: true }).
 */
app.post('/api/spotify/transfer', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const rawDeviceId = req.body?.device_id || (Array.isArray(req.body?.device_ids) ? req.body.device_ids[0] : '');
  const deviceId = typeof rawDeviceId === 'string' ? rawDeviceId.trim() : '';
  const play = req.body?.play !== false;
  if (!deviceId) {
    return res.status(400).json({ error: 'device_id requerido' });
  }
  let result = await spotifyApiRequest(userId, '/me/player', 'PUT', {
    device_ids: [deviceId],
    play,
  });
  // Spotify Connect suele tardar 500-1200 ms en propagar un device_id recién registrado por el SDK
  if (result.status === 404) {
    for (const delayMs of [650, 1100]) {
      await new Promise((r) => setTimeout(r, delayMs));
      result = await spotifyApiRequest(userId, '/me/player', 'PUT', {
        device_ids: [deviceId],
        play,
      });
      if (result.status >= 200 && result.status < 300) break;
      if (result.status !== 404) break;
    }
  }
  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    return res.json({ success: true, deviceId });
  }
  if (result.status === 403) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'PREMIUM_REQUIRED';
    return res.json({
      success: false,
      restricted: true,
      premiumRequired: /premium/i.test(String(reason)),
      reason,
    });
  }
  if (result.status === 404) {
    return res.json({
      success: false,
      pendingDevice: true,
      reason: 'DEVICE_NOT_READY',
    });
  }
  return res.status(result.status || 500).json(result.data || { error: 'No se pudo transferir reproducción' });
});

/**
 * POST /api/spotify/play
 * Reanuda la reproducción o reproduce una pista/playlist específica en el dispositivo activo de Spotify
 */
app.post('/api/spotify/play', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const { uris, context_uri, offset, fallback_uris, device_id, exclude_device_id } = req.body || {};
  const excludedDeviceId =
    typeof exclude_device_id === 'string' && exclude_device_id.trim() ? exclude_device_id.trim() : null;
  const preferredDeviceId =
    typeof device_id === 'string' && device_id.trim() && device_id.trim() !== excludedDeviceId
      ? device_id.trim()
      : null;
  const payload = {};
  if (Array.isArray(uris) && uris.length > 0) {
    const cleanUris = uris.filter((u) => typeof u === 'string' && /^spotify:(track|episode):/.test(u));
    if (cleanUris.length > 0) payload.uris = cleanUris.slice(0, 50);
  }
  if (typeof context_uri === 'string' && context_uri) payload.context_uri = context_uri;
  if (offset && typeof offset === 'object') {
    const offsetUri = typeof offset.uri === 'string' ? offset.uri : '';
    const canOffset =
      !offsetUri ||
      (/^spotify:(track|episode):/.test(offsetUri) &&
        typeof payload.context_uri === 'string' &&
        /^spotify:(?:user:[^:]+:)?(playlist|album):/.test(payload.context_uri));
    if (canOffset) payload.offset = offset;
  }

  // Lista de respaldo (empezando por la pista elegida + continuación de la lista) para nunca borrar la cola
  const fallbackList =
    Array.isArray(fallback_uris) && fallback_uris.length > 0
      ? fallback_uris.filter((u) => typeof u === 'string' && u.startsWith('spotify:track:')).slice(0, 50)
      : payload.offset?.uri
        ? [payload.offset.uri]
        : null;

  const tryPlay = async (body, deviceId) => {
    const endpoint = deviceId
      ? `/me/player/play?device_id=${encodeURIComponent(deviceId)}`
      : '/me/player/play';
    const hasBody = body && Object.keys(body).length > 0;
    return spotifyApiRequest(userId, endpoint, 'PUT', hasBody ? body : null);
  };

  let resolvedDeviceId = preferredDeviceId;
  let resolvedDeviceName = null;
  // Si se excluyó explícitamente un SDK que acaba de fallar por DRM/playback_error, elegir otro dispositivo disponible primero
  let result = excludedDeviceId && !preferredDeviceId
    ? { status: 404, data: null }
    : await tryPlay(payload, preferredDeviceId);

  // Si falló con context_uri + offset.uri (p.ej. track fuera del contexto actual -> 400/403),
  // reintentar preservando la lista completa a partir de la canción elegida (nunca 1 sola pista si hay lista).
  if ((result.status === 400 || result.status === 403) && payload.context_uri && fallbackList && fallbackList.length > 0) {
    result = await tryPlay({ uris: fallbackList }, preferredDeviceId);
  }

  // Si Spotify responde 404 (sin dispositivo activo o device_id no transferido aún) o 403 sobre un device_id específico que no sea PREMIUM_REQUIRED:
  // 1) Si tenemos `preferredDeviceId` (ej. SDK "Aura Studio" recién conectado), despertarlo primero con PUT /me/player
  //    incluso antes de consultar /me/player/devices (donde un SDK recién conectado puede tardar ~1 s en aparecer).
  const isPremiumError = /premium/i.test(String(result.data?.error?.reason || result.data?.error?.message || ''));
  if (result.status === 404 && preferredDeviceId && !excludedDeviceId) {
    const wakeRes = await spotifyApiRequest(userId, '/me/player', 'PUT', {
      device_ids: [preferredDeviceId],
      play: false,
    }).catch(() => ({ status: 500, data: null }));
    if (wakeRes.status >= 200 && wakeRes.status < 300) {
      await new Promise((r) => setTimeout(r, 380));
      resolvedDeviceId = preferredDeviceId;
      resolvedDeviceName = 'Aura Studio';
      result = await tryPlay(payload, preferredDeviceId);
      if ((result.status === 400 || result.status === 403) && payload.context_uri && fallbackList && fallbackList.length > 0) {
        result = await tryPlay({ uris: fallbackList }, preferredDeviceId);
      }
    }
  }

  // 2) Si aún sigue en 404 (o 403 no-Premium), buscar un dispositivo Spotify Connect disponible
  //    (priorizando Aura Studio salvo que haya sido excluido por error DRM repetido).
  if (result.status === 404 || (result.status === 403 && preferredDeviceId && !isPremiumError)) {
    const devicesRes = await spotifyApiRequest(userId, '/me/player/devices');
    const devices = Array.isArray(devicesRes.data?.devices) ? devicesRes.data.devices : [];
    const usableDevices = devices.filter(
      (d) => d && !d.is_restricted && d.id && (!excludedDeviceId || d.id !== excludedDeviceId)
    );
    const otherDevices = preferredDeviceId
      ? usableDevices.filter((d) => d.id !== preferredDeviceId)
      : usableDevices;
    const preferredFound = preferredDeviceId
      ? usableDevices.find((d) => d.id === preferredDeviceId) || null
      : null;

    const auraDevice = excludedDeviceId
      ? null
      : preferredFound ||
      usableDevices.find((d) => d.name === 'Auralis Studio') ||
      usableDevices.find((d) => d.name === 'Aura Studio') ||
      null;

    // Priorizar el dispositivo local "Aura Studio" cuando esté sano; si fue excluido por fallo DRM,
    // usar el dispositivo Spotify Connect activo o disponible (PC, móvil, web).
    const targetDevice =
      auraDevice ||
      (excludedDeviceId ? otherDevices.find((d) => d.is_active) || otherDevices[0] : null) ||
      null;

    if (targetDevice?.id) {
      resolvedDeviceId = targetDevice.id;
      resolvedDeviceName = targetDevice.name || null;
      if (!targetDevice.is_active || result.status === 404 || result.status === 403) {
        await spotifyApiRequest(userId, '/me/player', 'PUT', {
          device_ids: [targetDevice.id],
          play: false,
        }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 320));
      }
      result = await tryPlay(payload, targetDevice.id);
      if ((result.status === 400 || result.status === 403) && payload.context_uri && fallbackList && fallbackList.length > 0) {
        result = await tryPlay({ uris: fallbackList }, targetDevice.id);
      }
    }
  }

  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    spotifyQueueCache.delete(userId);
    return res.json({
      success: true,
      deviceId: resolvedDeviceId || null,
      deviceName: resolvedDeviceName || null,
    });
  }
  // 403 (PREMIUM_REQUIRED / Restriction violated / falta scope streaming):
  // responder 200 con bandera `restricted` para que el cliente haga fallback sin errores rojos 403 en consola.
  if (result.status === 403) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'PREMIUM_REQUIRED';
    return res.json({
      success: false,
      restricted: true,
      premiumRequired: /premium/i.test(String(reason)),
      reason,
    });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al reanudar reproducción' });
});

/**
 * POST /api/spotify/pause
 * Pausa la reproducción en Spotify
 */
app.post('/api/spotify/pause', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await spotifyApiRequest(userId, '/me/player/pause', 'PUT');
  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    return res.json({ success: true });
  }
  // Spotify devuelve 403 cuando ya estaba pausado ("Restriction violated") o cuenta Free (PREMIUM_REQUIRED):
  // responder 200 idempotente para no generar errores falsos en consola al cambiar de fuente.
  if (result.status === 403 || result.status === 404) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'restricted';
    return res.json({ success: false, restricted: true, reason });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al pausar reproducción' });
});

async function executeSpotifySkipCommand(userId, direction, rawDeviceId) {
  const endpointBase = direction === 'previous' ? '/me/player/previous' : '/me/player/next';
  const preferredDeviceId =
    typeof rawDeviceId === 'string' && rawDeviceId.trim() ? rawDeviceId.trim() : null;
  const buildUrl = (devId) =>
    devId ? `${endpointBase}?device_id=${encodeURIComponent(devId)}` : endpointBase;

  let result = await spotifyApiRequest(userId, buildUrl(preferredDeviceId), 'POST');

  // Si devuelve 404 (sin dispositivo activo), resolver dispositivo Connect y reintentar una vez
  if (result.status === 404) {
    const devicesRes = await spotifyApiRequest(userId, '/me/player/devices');
    const devices = Array.isArray(devicesRes.data?.devices) ? devicesRes.data.devices : [];
    const usable = devices.filter((d) => d && !d.is_restricted && d.id);
    const target =
      (preferredDeviceId ? usable.find((d) => d.id === preferredDeviceId) : null) ||
      usable.find((d) => d.name === 'Auralis Studio') ||
      usable.find((d) => d.name === 'Aura Studio') ||
      (preferredDeviceId ? null : usable.find((d) => d.is_active)) ||
      null;
    if (target?.id) {
      if (!target.is_active) {
        await spotifyApiRequest(userId, '/me/player', 'PUT', {
          device_ids: [target.id],
          play: false,
        }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 180));
      }
      result = await spotifyApiRequest(userId, buildUrl(target.id), 'POST');
    }
  }

  return result;
}

/**
 * POST /api/spotify/next
 * Salta a la siguiente pista en Spotify (con resolución de dispositivo y reporte real de restricciones)
 */
app.post('/api/spotify/next', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await executeSpotifySkipCommand(userId, 'next', req.body?.device_id);
  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    spotifyQueueCache.delete(userId);
    return res.json({ success: true });
  }
  if (result.status === 403 || result.status === 404) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'restricted';
    return res.json({ success: false, restricted: true, status: result.status, reason });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al pasar a la siguiente pista' });
});

/**
 * POST /api/spotify/previous
 * Vuelve a la pista anterior en Spotify (con resolución de dispositivo y reporte real de restricciones)
 */
app.post('/api/spotify/previous', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const result = await executeSpotifySkipCommand(userId, 'previous', req.body?.device_id);
  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    spotifyQueueCache.delete(userId);
    return res.json({ success: true });
  }
  if (result.status === 403 || result.status === 404) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'restricted';
    return res.json({ success: false, restricted: true, status: result.status, reason });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al volver a la pista anterior' });
});

/**
 * GET /api/spotify/next-candidates
 * Algoritmo de descubrimiento por género y gustos musicales de la cuenta:
 *  - Excluye la canción actual, la sesión activa (`excludeUris`) y el historial recién escuchado.
 *  - Descubre pistas frescas del mismo género (`genre:"..."`) y artistas afines a tu gusto.
 *  - Respeta estrictamente `limit=10` por llamada `/search` (Spotify Web API 2026 Dev Mode).
 */
app.get('/api/spotify/next-candidates', authMiddleware, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const userId = req.user.userId || req.user.id;
  const excludeUri = String(req.query.excludeUri || '').trim();
  const extraExcludeUris = String(req.query.excludeUris || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('spotify:track:'))
    .slice(0, 40);
  let artist = String(req.query.artist || '').trim();
  const title = String(req.query.title || '').trim();

  const withTimeout = (promise, ms, fallback) =>
    Promise.race([
      promise.catch(() => fallback),
      new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);

  try {
    const now = Date.now();
    const excludeUrisSet = new Set(extraExcludeUris);
    if (excludeUri) excludeUrisSet.add(excludeUri);

    const trackIdMatch = excludeUri.match(/^spotify:track:([a-zA-Z0-9]+)$/);

    // ── Etapa 1: pista semilla + historial reciente (60s caché) + top artists (5m caché) ──
    const cachedRecent = spotifyRecentTrackCache.get(userId);
    const cachedTopArtists = spotifyTopArtistsCache.get(userId);

    const [trackRes, recentRawRes, topArtistsRawRes] = await Promise.all([
      trackIdMatch
        ? withTimeout(spotifyApiRequest(userId, `/tracks/${trackIdMatch[1]}`), 2200, null)
        : Promise.resolve(null),
      cachedRecent && now - cachedRecent.timestamp < 60_000
        ? Promise.resolve({ status: 200, data: { items: cachedRecent.items } })
        : withTimeout(spotifyApiRequest(userId, '/me/player/recently-played?limit=50'), 2500, null),
      cachedTopArtists && now - cachedTopArtists.timestamp < 5 * 60_000
        ? Promise.resolve({ status: 200, data: { items: cachedTopArtists.items } })
        : withTimeout(spotifyApiRequest(userId, '/me/top/artists?time_range=medium_term&limit=20'), 2500, null),
    ]);

    let primaryArtistId = '';
    if (trackRes?.status === 200 && Array.isArray(trackRes.data?.artists)) {
      primaryArtistId = String(trackRes.data.artists[0]?.id || '').trim();
      if (!artist) {
        artist = trackRes.data.artists.map((a) => a?.name).filter(Boolean).join(', ');
      }
    }

    const recentItems =
      recentRawRes?.status === 200 && Array.isArray(recentRawRes.data?.items)
        ? recentRawRes.data.items
        : [];
    if (!cachedRecent || now - cachedRecent.timestamp >= 60_000) {
      if (recentItems.length > 0) {
        setBoundedCacheEntry(spotifyRecentTrackCache, userId, { timestamp: now, items: recentItems });
      }
    }

    const userTopArtists =
      topArtistsRawRes?.status === 200 && Array.isArray(topArtistsRawRes.data?.items)
        ? topArtistsRawRes.data.items
        : [];
    if (!cachedTopArtists || now - cachedTopArtists.timestamp >= 5 * 60_000) {
      if (userTopArtists.length > 0) {
        setBoundedCacheEntry(spotifyTopArtistsCache, userId, { timestamp: now, items: userTopArtists });
      }
    }

    const recentUris = new Set();
    const recentSigs = new Set();
    for (const entry of recentItems) {
      const tr = normalizeSpotifyTrack(entry?.track);
      if (tr?.spotifyUri) recentUris.add(tr.spotifyUri);
      if (tr?.title) {
        const sig = normalizeSongSig(tr.artist, tr.title);
        if (sig) recentSigs.add(sig);
      }
    }

    const artistParts = artist
      .split(/[,&·]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const primaryArtistName = artistParts[0] || '';
    const secondaryArtistName = artistParts[1] || '';
    const primaryArtistKey = normalizeArtistKey(primaryArtistName);
    const tasteArtistKeys = new Set(
      userTopArtists.map((a) => normalizeArtistKey(a?.name)).filter(Boolean)
    );

    // Resolver objeto del artista semilla + artistas relacionados (graceful si 403/404 en Dev Mode 2026)
    const [seedArtistRes, relatedRes] = await Promise.all([
      primaryArtistId
        ? withTimeout(spotifyApiRequest(userId, `/artists/${primaryArtistId}`), 2000, null)
        : primaryArtistName
          ? withTimeout(
            spotifyApiRequest(
              userId,
              `/search?q=${encodeURIComponent(primaryArtistName)}&type=artist&limit=5`
            ),
            2000,
            null
          )
          : Promise.resolve(null),
      primaryArtistId
        ? withTimeout(
          spotifyApiRequest(userId, `/artists/${primaryArtistId}/related-artists`),
          1800,
          null
        )
        : Promise.resolve(null),
    ]);

    let seedArtistObj = null;
    if (seedArtistRes?.status === 200) {
      if (Array.isArray(seedArtistRes.data?.artists?.items)) {
        seedArtistObj =
          seedArtistRes.data.artists.items.find(
            (a) => normalizeArtistKey(a?.name) === primaryArtistKey
          ) || seedArtistRes.data.artists.items[0] || null;
      } else if (seedArtistRes.data?.id) {
        seedArtistObj = seedArtistRes.data;
      }
    }

    const seedGenres = [];
    const pushGenre = (g) => {
      const clean = String(g || '').trim();
      if (clean && !seedGenres.some((x) => x.toLowerCase() === clean.toLowerCase())) {
        seedGenres.push(clean);
      }
    };
    if (Array.isArray(seedArtistObj?.genres)) {
      seedArtistObj.genres.forEach(pushGenre);
    }
    if (seedGenres.length === 0 && primaryArtistKey) {
      const matchInTop = userTopArtists.find(
        (a) => normalizeArtistKey(a?.name) === primaryArtistKey
      );
      if (Array.isArray(matchInTop?.genres)) {
        matchInTop.genres.forEach(pushGenre);
      }
    }
    if (seedGenres.length === 0) {
      for (const topA of userTopArtists.slice(0, 3)) {
        if (Array.isArray(topA?.genres)) {
          topA.genres.forEach(pushGenre);
        }
        if (seedGenres.length >= 2) break;
      }
    }

    // Artistas afines: primero coincidencia de gusto del usuario + género, luego related-artists
    const tasteMatchingArtists = userTopArtists.filter((a) => {
      const aKey = normalizeArtistKey(a?.name);
      if (!aKey || aKey === primaryArtistKey) return false;
      if (seedGenres.length === 0) return true;
      const gList = Array.isArray(a?.genres) ? a.genres.map((g) => String(g || '').toLowerCase()) : [];
      return seedGenres.some((sg) => {
        const low = sg.toLowerCase();
        return gList.some((ag) => ag === low || ag.includes(low) || low.includes(ag));
      });
    });

    const relatedArtists =
      relatedRes?.status === 200 && Array.isArray(relatedRes.data?.artists)
        ? relatedRes.data.artists.filter((a) => normalizeArtistKey(a?.name) !== primaryArtistKey)
        : [];

    const peerArtists = [];
    const seenPeers = new Set(primaryArtistKey ? [primaryArtistKey] : []);
    const pushPeer = (a, tag) => {
      const name = String(a?.name || '').trim();
      const key = normalizeArtistKey(name);
      if (!name || !key || seenPeers.has(key)) return;
      seenPeers.add(key);
      peerArtists.push({ name, tag });
    };
    tasteMatchingArtists.slice(0, 3).forEach((a) => pushPeer(a, 'taste_peer'));
    relatedArtists.slice(0, 3).forEach((a) => pushPeer(a, 'related_artist'));

    // Si hay pocos artistas pares y conocemos el género, buscar artistas populares del género
    if (peerArtists.length < 3 && seedGenres[0]) {
      const genreArtRes = await withTimeout(
        spotifyApiRequest(
          userId,
          `/search?q=${encodeURIComponent(seedGenres[0])}&type=artist&limit=10`
        ),
        1800,
        null
      );
      if (genreArtRes?.status === 200 && Array.isArray(genreArtRes.data?.artists?.items)) {
        const sorted = [...genreArtRes.data.artists.items].sort(
          (a, b) => Number(b?.popularity || 0) - Number(a?.popularity || 0)
        );
        for (const a of sorted) {
          pushPeer(a, 'related_artist');
          if (peerArtists.length >= 4) break;
        }
      }
    }

    // ── Etapa 2: consultas paralelas de descubrimiento (siempre limit=10) ──
    const searchTasks = [];
    const addSearchTask = (query, sourceTag, offset = 0) => {
      if (!query || !query.trim()) return;
      const offParam = offset > 0 ? `&offset=${offset}` : '';
      searchTasks.push({
        sourceTag,
        promise: withTimeout(
          spotifyApiRequest(
            userId,
            `/search?q=${encodeURIComponent(query)}&type=track&limit=10${offParam}`
          ),
          2200,
          null
        ),
      });
    };

    if (seedGenres[0]) {
      addSearchTask(`genre:"${seedGenres[0]}"`, 'genre', Math.random() < 0.5 ? 0 : 10);
    }
    if (seedGenres[1]) {
      addSearchTask(`genre:"${seedGenres[1]}"`, 'genre', Math.random() < 0.5 ? 0 : 10);
    }
    for (const peer of peerArtists.slice(0, seedGenres.length >= 2 ? 2 : 3)) {
      addSearchTask(`artist:"${peer.name}"`, peer.tag, 0);
    }
    if (secondaryArtistName) {
      addSearchTask(`artist:"${secondaryArtistName}"`, 'collaborator', 0);
    } else if (primaryArtistName) {
      addSearchTask(`artist:"${primaryArtistName}"`, 'seed_artist', 0);
    } else if (title) {
      addSearchTask(title, 'genre', 0);
    }

    const searchResults = await Promise.all(searchTasks.map((t) => t.promise));
    const candidates = [];
    let genreHitCount = 0;

    for (let i = 0; i < searchResults.length; i++) {
      const r = searchResults[i];
      const tag = searchTasks[i].sourceTag;
      if (r?.status === 200 && Array.isArray(r.data?.tracks?.items)) {
        for (const item of r.data.tracks.items) {
          const t = normalizeSpotifyTrack(item);
          if (t?.spotifyUri) {
            candidates.push({ track: t, sourceTag: tag });
            if (tag === 'genre') genreHitCount += 1;
          }
        }
      }
    }

    // Respaldo si `genre:"..."` devolvió 0 pistas (géneros muy específicos o localizados)
    if (genreHitCount === 0 && seedGenres[0]) {
      const fbRes = await withTimeout(
        spotifyApiRequest(
          userId,
          `/search?q=${encodeURIComponent(`${seedGenres[0]} hits`)}&type=track&limit=10`
        ),
        1800,
        null
      );
      if (fbRes?.status === 200 && Array.isArray(fbRes.data?.tracks?.items)) {
        for (const item of fbRes.data.tracks.items) {
          const t = normalizeSpotifyTrack(item);
          if (t?.spotifyUri) candidates.push({ track: t, sourceTag: 'genre' });
        }
      }
    }

    // ── Etapa 3: Ranking + exclusión de recientes + diversidad de artistas ──
    const ranked = buildGenreDiscoveryTracks({
      candidates,
      seedUri: excludeUri,
      seedTitle: title,
      seedArtist: primaryArtistName || artist,
      recentUris,
      recentSigs,
      excludeUris: excludeUrisSet,
      tasteArtistKeys,
      maxPerArtist: 2,
      maxSeedArtist: 2,
      limit: 20,
    });

    return res.json({
      tracks: ranked,
      genres: seedGenres.slice(0, 3),
      source: 'genre-taste-algorithm',
    });
  } catch (err) {
    return res.status(500).json({ tracks: [], error: String(err?.message || 'Error obteniendo candidatos') });
  }
});

/**
 * POST /api/spotify/seek
 * Busca una posición en milisegundos en Spotify
 */
app.post('/api/spotify/seek', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const { position_ms } = req.body || {};
  const pos = Math.max(0, Math.round(position_ms || 0));
  const rawDeviceId =
    typeof req.body?.device_id === 'string' && req.body.device_id.trim()
      ? req.body.device_id.trim()
      : '';
  const deviceParam = rawDeviceId ? `&device_id=${encodeURIComponent(rawDeviceId)}` : '';
  let result = await spotifyApiRequest(userId, `/me/player/seek?position_ms=${pos}${deviceParam}`, 'PUT');
  // Si el device_id enviado quedó obsoleto (404), reintentar sin device_id hacia el dispositivo activo real
  if (result.status === 404 && rawDeviceId) {
    result = await spotifyApiRequest(userId, `/me/player/seek?position_ms=${pos}`, 'PUT');
  }
  if (result.status === 404) {
    const devRes = await spotifyApiRequest(userId, '/me/player/devices');
    const devices = Array.isArray(devRes.data?.devices) ? devRes.data.devices : [];
    const activeDev = devices.find((d) => d && d.is_active && d.id) || devices.find((d) => d && d.id);
    if (activeDev?.id) {
      result = await spotifyApiRequest(
        userId,
        `/me/player/seek?position_ms=${pos}&device_id=${encodeURIComponent(activeDev.id)}`,
        'PUT'
      );
    }
  }
  if (result.status >= 200 && result.status < 300) {
    spotifyCurrentTrackCache.delete(userId);
    return res.json({ success: true, position_ms: pos });
  }
  if (result.status === 403 || result.status === 404) {
    const reason = result.data?.error?.reason || result.data?.error?.message || 'restricted';
    return res.json({ success: false, restricted: true, reason, position_ms: pos });
  }
  res.status(result.status || 500).json(result.data || { error: 'Error al ajustar posición' });
});

/**
 * POST /api/spotify/disconnect
 * Cierra la sesión de Spotify en el servidor eliminando los tokens del usuario
 */
app.post('/api/spotify/disconnect', authMiddleware, (req, res) => {
  const userId = req.user.userId || req.user.id;
  const resolvedKey = resolveSpotifyUserKey(userId);
  userSpotifyTokens.delete(userId);
  if (resolvedKey && resolvedKey !== userId) {
    userSpotifyTokens.delete(resolvedKey);
  }
  saveSpotifyTokensToDisk();
  spotifyCurrentTrackCache.delete(userId);
  spotifyQueueCache.delete(userId);
  spotifyPlaylistsCache.delete(userId);
  res.json({ success: true });
});

// Admin Stats Endpoint (Protected)
app.get(['/admin/stats', '/api/admin/metrics', '/api/admin/stats'], adminMiddleware, (req, res) => {
  res.json(computeDashboardMetrics());
});

// Admin Users List Endpoint (Protected)
app.get('/api/admin/users', adminMiddleware, (req, res) => {
  const users = Array.from(usersDb.values()).map((u) => ({
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    genres: u.genres || [],
    isActive: u.isActive !== undefined ? u.isActive : true,
    lastLogin: u.lastLogin || new Date().toISOString(),
    createdAt: u.createdAt || new Date().toISOString(),
  }));
  res.json(users);
});

// Toggle User Active Status (Protected)
app.post('/api/admin/users/:id/toggle-status', adminMiddleware, (req, res) => {
  const { id } = req.params;
  let targetUser = null;

  for (const u of usersDb.values()) {
    if (u.id === id) {
      targetUser = u;
      break;
    }
  }

  if (!targetUser) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  if (targetUser.role === 'superadmin' && req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'No tienes permisos para modificar al superadministrador.' });
  }

  targetUser.isActive = !targetUser.isActive;
  saveUsersToDisk();

  res.json({
    success: true,
    message: `Usuario ${targetUser.isActive ? 'activado' : 'bloqueado'} con éxito.`,
    user: {
      id: targetUser.id,
      username: targetUser.username,
      email: targetUser.email,
      isActive: targetUser.isActive,
    },
  });
});

// Delete User (Protected)
app.delete('/api/admin/users/:id', adminMiddleware, (req, res) => {
  const { id } = req.params;
  let targetKey = null;
  let targetUser = null;

  for (const [key, u] of usersDb.entries()) {
    if (u.id === id) {
      targetKey = key;
      targetUser = u;
      break;
    }
  }

  if (!targetUser || !targetKey) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  if (targetUser.id === req.user.userId) {
    return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta administrativa.' });
  }

  if (targetUser.role === 'superadmin') {
    return res.status(403).json({ error: 'No se puede eliminar una cuenta de superadministrador.' });
  }

  usersDb.delete(targetKey);
  saveUsersToDisk();

  res.json({ success: true, message: `Usuario ${targetUser.username} eliminado correctamente.` });
});

// Admin Sessions History Endpoint (Protected)
app.get('/api/admin/sessions', adminMiddleware, (req, res) => {
  res.json(sessionHistory.slice(0, 100));
});

// Admin System Performance Endpoint (Protected, Real Client & Server Telemetry)
app.get('/api/admin/performance', adminMiddleware, (req, res) => {
  const memoryUsage = process.memoryUsage();
  const isRecent = Date.now() - latestClientMetrics.lastReportTime < 8000;
  const activeCount = io.sockets.sockets.size;

  res.json({
    clientFPS: isRecent ? latestClientMetrics.fps : activeCount > 0 ? latestClientMetrics.fps : 60,
    clientLatencyMs: latestClientMetrics.latencyMs,
    serverMemoryMB: Math.round(memoryUsage.rss / 1024 / 1024),
    serverUptimeSeconds: Math.round(process.uptime()),
    activeSocketsCount: activeCount,
    audioProcessingTimeMs: latestClientMetrics.audioProcessingTimeMs,
    gpuLoadEstimate: `${latestClientMetrics.gpuName} [${latestClientMetrics.performanceMode.toUpperCase()}]`,
  });
});

// CSV Export Endpoint (Protected)
app.get('/api/admin/export/csv', adminMiddleware, (req, res) => {
  const type = req.query.type === 'users' ? 'users' : 'sessions';
  if (type === 'users') {
    const users = Array.from(usersDb.values());
    const header = 'id,username,email,role,isActive,createdAt\n';
    const rows = users
      .map((u) => `"${u.id}","${u.username}","${u.email}","${u.role}",${u.isActive !== false},"${u.createdAt}"`)
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="auralis_users.csv"');
    return res.send(header + rows);
  } else {
    const header = 'userId,song,genre,score,duration,timestamp\n';
    const rows = sessionHistory
      .map((s) => `"${s.userId}","${s.song}","${s.genre}","${s.score}","${s.duration}","${s.timestamp}"`)
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="auralis_sessions.csv"');
    return res.send(header + rows);
  }
});

// ── 8. Socket.io Real-Time Channel ─────────────────────────────────────────
const jamRooms = new Map();

function generateJamCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

io.on('connection', (socket) => {
  // 0. Jam Rooms (Salas de Escucha Compartida en tiempo real)
  const leaveCurrentJamRoom = () => {
    const code = socket.data?.jamCode;
    if (!code) return;
    socket.leave(`jam:${code}`);
    socket.data.jamCode = null;
    const room = jamRooms.get(code);
    if (!room) return;
    room.members.delete(socket.id);
    if (room.members.size === 0) {
      jamRooms.delete(code);
      return;
    }
    if (room.hostId === socket.id) {
      room.hostId = Array.from(room.members)[0];
    }
    io.to(`jam:${code}`).emit('jam:members', {
      code,
      membersCount: room.members.size,
      hostId: room.hostId,
    });
  };

  socket.on('jam:create', (initialState, callback) => {
    leaveCurrentJamRoom();
    let code = generateJamCode();
    while (jamRooms.has(code)) code = generateJamCode();
    const room = {
      code,
      hostId: socket.id,
      members: new Set([socket.id]),
      state: initialState ? { ...initialState, updatedAt: Date.now() } : null,
    };
    jamRooms.set(code, room);
    socket.join(`jam:${code}`);
    socket.data.jamCode = code;
    if (typeof callback === 'function') {
      callback({ ok: true, code, isHost: true, membersCount: 1, state: room.state });
    }
  });

  socket.on('jam:join', (rawCode, callback) => {
    const code = (rawCode || '').toString().trim().toUpperCase().slice(0, 8);
    const room = jamRooms.get(code);
    if (!room) {
      if (typeof callback === 'function') callback({ ok: false, error: 'Sala no encontrada' });
      return;
    }
    leaveCurrentJamRoom();
    room.members.add(socket.id);
    socket.join(`jam:${code}`);
    socket.data.jamCode = code;
    io.to(`jam:${code}`).emit('jam:members', {
      code,
      membersCount: room.members.size,
      hostId: room.hostId,
    });
    if (typeof callback === 'function') {
      callback({
        ok: true,
        code,
        isHost: room.hostId === socket.id,
        membersCount: room.members.size,
        state: room.state,
      });
    }
  });

  socket.on('jam:sync', (payload) => {
    const code = socket.data?.jamCode;
    if (!code) return;
    const room = jamRooms.get(code);
    if (!room) return;
    room.state = {
      ...payload,
      updatedAt: Date.now(),
    };
    socket.to(`jam:${code}`).emit('jam:state', room.state);
  });

  socket.on('jam:leave', () => {
    leaveCurrentJamRoom();
  });

  socket.on('disconnect', () => {
    leaveCurrentJamRoom();
  });

  // 1. Session Data stream from Auralis App
  socket.on('session-data', (data) => {
    const { userId, song, genre, score, duration } = data || {};
    const sessionEntry = {
      userId: userId || `usr_${socket.id.substring(0, 5)}`,
      song: song || 'Audio en Vivo',
      genre: genre || 'Electrónica / EDM',
      score: score || 0,
      duration: duration || 2,
      timestamp: new Date().toISOString(),
    };

    sessionHistory.unshift(sessionEntry);
    if (sessionHistory.length > 200) sessionHistory.pop();

    if (song) {
      songPlayCounts.set(song, (songPlayCounts.get(song) || 0) + 1);
    }
    if (genre) {
      genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
    }

    // Broadcast to Admin Dashboards
    const metrics = computeDashboardMetrics();
    io.emit('admin-update', sessionEntry);
    io.emit('admin:metrics_update', metrics);
  });

  // 2. Client Real Performance Reporting
  socket.on('perf:client', (data) => {
    if (data && typeof data.fps === 'number') {
      latestClientMetrics = {
        fps: Math.max(0, Math.min(240, Math.round(data.fps))),
        latencyMs: typeof data.latencyMs === 'number' ? Math.max(0, Math.round(data.latencyMs)) : latestClientMetrics.latencyMs,
        audioProcessingTimeMs:
          typeof data.audioProcessingTimeMs === 'number'
            ? Number(data.audioProcessingTimeMs.toFixed(3))
            : latestClientMetrics.audioProcessingTimeMs,
        gpuName: data.gpuName || latestClientMetrics.gpuName,
        performanceMode: data.performanceMode || latestClientMetrics.performanceMode,
        lastReportTime: Date.now(),
      };
    }
  });

  // 3. Ping / Pong Latency Measurement
  socket.on('ping:client', (clientTimestamp, callback) => {
    if (typeof callback === 'function') {
      callback(clientTimestamp);
    }
  });

  // 4. User Active notification
  socket.on('user-active', (userId) => {
    const uid = userId || socket.id;
    activeUsers.set(uid, socket.id);
    io.emit('active-users-count', activeUsers.size);
    io.emit('admin:metrics_update', computeDashboardMetrics());
  });

  // 5. Client Join
  socket.on('client:join', (data) => {
    const session = {
      socketId: socket.id,
      userId: data?.userId || `usr_${socket.id.substring(0, 5)}`,
      username: data?.username || `Bailarín_${socket.id.substring(0, 4)}`,
      currentTrack: data?.currentTrack || 'Explorando Visualizador',
      artist: data?.artist || 'Auralis Live',
      genre: data?.genre || 'Electrónica / EDM',
      score: data?.score || 0,
      hasCamera: !!data?.hasCamera,
      connectedAt: new Date().toISOString(),
      lastActive: Date.now(),
    };

    activeSessions.set(socket.id, session);
    activeUsers.set(session.userId, socket.id);

    if (data?.currentTrack) {
      const key = `${data.currentTrack} - ${data.artist || 'Auralis'}`;
      songPlayCounts.set(key, (songPlayCounts.get(key) || 0) + 1);
    }
    if (data?.genre) {
      genreCounts.set(data.genre, (genreCounts.get(data.genre) || 0) + 1);
    }

    io.emit('active-users-count', activeUsers.size);
    io.emit('admin:metrics_update', computeDashboardMetrics());
  });

  // 6. Client Live Stats Update
  socket.on('client:update_stats', (data) => {
    const session = activeSessions.get(socket.id);
    if (session) {
      session.currentTrack = data.currentTrack || session.currentTrack;
      session.artist = data.artist || session.artist;
      session.genre = data.genre || session.genre;
      session.score = data.score !== undefined ? data.score : session.score;
      session.hasCamera = data.hasCamera !== undefined ? data.hasCamera : session.hasCamera;
      session.lastActive = Date.now();

      activeSessions.set(socket.id, session);

      if (data.genre && data.genre !== session.genre) {
        genreCounts.set(data.genre, (genreCounts.get(data.genre) || 0) + 1);
      }

      io.emit('admin:metrics_update', computeDashboardMetrics());
    }
  });

  // 7. Admin Subscribe
  socket.on('admin:subscribe', () => {
    socket.emit('admin:metrics_update', computeDashboardMetrics());
  });

  // 8. Client Disconnect
  socket.on('disconnect', () => {
    activeSessions.delete(socket.id);
    for (const [userId, socketId] of activeUsers.entries()) {
      if (socketId === socket.id) {
        activeUsers.delete(userId);
        break;
      }
    }
    io.emit('active-users-count', activeUsers.size);
    io.emit('admin:metrics_update', computeDashboardMetrics());
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// YOUTUBE / GOOGLE OAUTH 2.0 GRATUITO (Playlists personales de YouTube & YT Music)
// ═════════════════════════════════════════════════════════════════════════════

const OAUTH_WORKER_URL = (
  process.env.OAUTH_WORKER_URL || 'https://auralis-auth-worker.auralis-wilder.workers.dev'
).replace(/\/+$/, '');
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_REDIRECT_URI =
  process.env.GOOGLE_REDIRECT_URI || 'http://127.0.0.1:4000/api/youtube/callback';
const YOUTUBE_TOKENS_FILE = path.join(process.env.AURA_DATA_DIR || __dirname, 'youtube_tokens.json');
const YOUTUBE_TOKENS_ENC_FILE = path.join(process.env.AURA_DATA_DIR || __dirname, 'youtube_tokens.enc');
const youtubeAuthSessions = new Map(); // state -> { userId, frontendUrl, createdAt }
let youtubeTokenStore = {};
let cachedWorkerPublicConfig = null;

function getSafeStorageBridge() {
  const bridge = globalThis.__auraSafeStorage;
  if (
    bridge &&
    typeof bridge.isEncryptionAvailable === 'function' &&
    bridge.isEncryptionAvailable() &&
    typeof bridge.encryptString === 'function' &&
    typeof bridge.decryptString === 'function'
  ) {
    return bridge;
  }
  return null;
}

async function getWorkerPublicConfig() {
  if (cachedWorkerPublicConfig && Date.now() - cachedWorkerPublicConfig.ts < 10 * 60 * 1000) {
    return cachedWorkerPublicConfig.data;
  }
  try {
    const r = await fetch(`${OAUTH_WORKER_URL}/config`);
    if (!r.ok) return { spotifyClientId: '', googleClientId: '' };
    const data = await r.json();
    cachedWorkerPublicConfig = { ts: Date.now(), data };
    return data;
  } catch {
    return { spotifyClientId: '', googleClientId: '' };
  }
}

function loadYoutubeTokensFromDisk() {
  const safe = getSafeStorageBridge();
  try {
    if (safe && fs.existsSync(YOUTUBE_TOKENS_ENC_FILE)) {
      const encBuf = fs.readFileSync(YOUTUBE_TOKENS_ENC_FILE);
      const decrypted = safe.decryptString(encBuf);
      return JSON.parse(decrypted) || {};
    }
    if (fs.existsSync(YOUTUBE_TOKENS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(YOUTUBE_TOKENS_FILE, 'utf8')) || {};
      if (safe) {
        try {
          const enc = safe.encryptString(JSON.stringify(parsed));
          fs.writeFileSync(YOUTUBE_TOKENS_ENC_FILE, enc);
          fs.unlinkSync(YOUTUBE_TOKENS_FILE);
        } catch {
          /* mantener copia hasta el próximo guardado */
        }
      }
      return parsed;
    }
  } catch {
    /* degradar limpiamente a store vacío */
  }
  return {};
}

youtubeTokenStore = loadYoutubeTokensFromDisk();

function persistYoutubeTokens() {
  const payload = JSON.stringify(youtubeTokenStore, null, 2);
  const safe = getSafeStorageBridge();
  try {
    if (safe) {
      const enc = safe.encryptString(payload);
      fs.writeFileSync(YOUTUBE_TOKENS_ENC_FILE, enc);
      if (fs.existsSync(YOUTUBE_TOKENS_FILE)) {
        try { fs.unlinkSync(YOUTUBE_TOKENS_FILE); } catch { /* ignorar */ }
      }
      return;
    }
    fs.writeFileSync(YOUTUBE_TOKENS_FILE, payload, { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[YouTube OAuth] No se pudo guardar tokens de YouTube:', err.message);
  }
}

function resolveYoutubeUserKey(userId) {
  if (youtubeTokenStore[userId]?.accessToken) return userId;
  // En modo escritorio/local, si el JWT efímero rotó tras reiniciar el servidor,
  // reutiliza la cuenta de YouTube ya conectada en youtube_tokens.json.
  const keys = Object.keys(youtubeTokenStore);
  for (let i = keys.length - 1; i >= 0; i--) {
    if (youtubeTokenStore[keys[i]]?.accessToken) return keys[i];
  }
  return null;
}

async function getValidYoutubeAccessToken(userId, forceRefresh = false) {
  const key = resolveYoutubeUserKey(userId);
  const rec = key ? youtubeTokenStore[key] : null;
  if (!rec || !rec.accessToken) return null;
  if (!forceRefresh && Date.now() < (rec.expiresAt || 0) - 60_000) {
    return rec.accessToken;
  }
  if (!rec.refreshToken) {
    return forceRefresh ? null : rec.accessToken;
  }

  // Mutex por usuario: serializa refreshes concurrentes de Google OAuth para evitar carreras e invalidación
  const existingLock = youtubeRefreshLocks.get(key);
  if (existingLock) return existingLock;

  const refreshPromise = (async () => {
    try {
      const latestRec = youtubeTokenStore[key];
      if (!latestRec?.refreshToken) return null;
      if (!forceRefresh && Date.now() < (latestRec.expiresAt || 0) - 60_000) {
        return latestRec.accessToken;
      }

      let r;
      if (latestRec.authMode === 'tv-device' && latestRec.clientId && latestRec.clientSecret) {
        r = await fetchWithTimeout(
          'https://www.youtube.com/o/oauth2/token',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              client_id: latestRec.clientId,
              client_secret: latestRec.clientSecret,
              refresh_token: latestRec.refreshToken,
              grant_type: 'refresh_token',
            }),
          },
          8000
        );
      } else if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
        r = await fetchWithTimeout(
          `${OAUTH_WORKER_URL}/youtube/refresh`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: latestRec.refreshToken }),
          },
          8000
        );
      } else {
        const body = new URLSearchParams({
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          refresh_token: latestRec.refreshToken,
          grant_type: 'refresh_token',
        });
        r = await fetchWithTimeout(
          'https://oauth2.googleapis.com/token',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          },
          8000
        );
      }

      if (!r.ok) {
        const errText = await r.text().catch(() => '');
        // Si Google revocó el refresh_token (`invalid_grant`), limpiar sesión muerta para pedir reconexión limpia
        if (r.status === 400 && /invalid_grant/i.test(errText)) {
          delete youtubeTokenStore[key];
          persistYoutubeTokens();
        }
        return null;
      }

      const data = await r.json();
      if (!data?.access_token) return null;
      latestRec.accessToken = data.access_token;
      if (data.refresh_token) {
        latestRec.refreshToken = data.refresh_token;
      }
      latestRec.expiresAt = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000;
      youtubeTokenStore[key] = latestRec;
      persistYoutubeTokens();
      return latestRec.accessToken;
    } catch {
      return null;
    } finally {
      youtubeRefreshLocks.delete(key);
    }
  })();

  youtubeRefreshLocks.set(key, refreshPromise);
  return refreshPromise;
}

function buildSapisidHashHeader(cookieHeader, origin = 'https://music.youtube.com') {
  const m =
    String(cookieHeader || '').match(/(?:^|;\s*)(?:__Secure-3PAPISID|SAPISID|__Secure-1PAPISID)=([^;\s]+)/i);
  if (!m || !m[1]) return null;
  const sapisid = m[1];
  const ts = Math.floor(Date.now() / 1000);
  const hash = crypto.createHash('sha1').update(`${ts} ${sapisid} ${origin}`).digest('hex');
  return `SAPISIDHASH ${ts}_${hash}`;
}

function normalizeYtAvatarUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let url = raw.trim();
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (!/^https?:\/\//i.test(url)) return '';
  // Mejorar resolución de miniaturas diminutas de Google/YouTube (=s32 / =s48 / =s88 -> =s256)
  url = url.replace(/=s\d+-c-k-c0x[0-9a-f]+-no-rj/i, '=s256-c-k-c0x00ffffff-no-rj');
  url = url.replace(/=s\d+-c$/i, '=s256-c');
  return url;
}

function extractAccountHeaderFromMenu(root) {
  const stack = [root];
  const seen = new Set();
  const readText = (obj) => {
    if (!obj) return '';
    if (typeof obj === 'string') return obj.trim();
    if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
    if (Array.isArray(obj.runs)) {
      return obj.runs.map((r) => (r && typeof r.text === 'string' ? r.text : '')).join('').trim();
    }
    return '';
  };

  let bestName = '';
  let bestPicture = '';
  let fallbackAccountItem = null;

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);

    // 1. activeAccountHeaderRenderer (WEB / WEB_REMIX / ANDROID_MUSIC account_menu)
    if (node.activeAccountHeaderRenderer && typeof node.activeAccountHeaderRenderer === 'object') {
      const hdr = node.activeAccountHeaderRenderer;
      const name = readText(hdr.accountName) || readText(hdr.channelHandle);
      const thumbs = Array.isArray(hdr.accountPhoto?.thumbnails) ? hdr.accountPhoto.thumbnails : [];
      const rawPic = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
      const picture = normalizeYtAvatarUrl(rawPic);
      if (name && !bestName) bestName = name;
      if (picture && !bestPicture) bestPicture = picture;
      if (bestName && bestPicture) return { name: bestName, picture: bestPicture };
    }

    // 2. accountItem (TVHTML5 / WEB account/accounts_list — clave para TV Device OAuth)
    if (node.accountItem && typeof node.accountItem === 'object') {
      const item = node.accountItem;
      const name = readText(item.accountName) || readText(item.channelHandle);
      const thumbs = Array.isArray(item.accountPhoto?.thumbnails) ? item.accountPhoto.thumbnails : [];
      const rawPic = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
      const picture = normalizeYtAvatarUrl(rawPic);
      if (item.isSelected && (name || picture)) {
        if (name) bestName = name;
        if (picture) bestPicture = picture;
        if (bestName && bestPicture) return { name: bestName, picture: bestPicture };
      } else if (!fallbackAccountItem && (name || picture)) {
        fallbackAccountItem = { name, picture };
      }
    }

    // 3. googleAccountHeaderRenderer (respaldo de nombre)
    if (node.googleAccountHeaderRenderer && typeof node.googleAccountHeaderRenderer === 'object') {
      const gh = node.googleAccountHeaderRenderer;
      const name = readText(gh.name);
      if (name && !bestName) bestName = name;
    }

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) stack.push(node[i]);
    } else {
      for (const k of Object.keys(node)) stack.push(node[k]);
    }
  }

  if (!bestName && fallbackAccountItem?.name) bestName = fallbackAccountItem.name;
  if (!bestPicture && fallbackAccountItem?.picture) bestPicture = fallbackAccountItem.picture;
  return { name: bestName, picture: bestPicture };
}

async function fetchYouTubeAccountInfoWithCookie(cookie, visitorData = '', dataSyncId = '') {
  const endpoints = [
    {
      origin: 'https://music.youtube.com',
      url: 'https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20250401.01.00',
        hl: 'es',
        gl: 'US',
      },
    },
    {
      origin: 'https://www.youtube.com',
      url: 'https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      client: {
        clientName: 'WEB',
        clientVersion: '2.20250401.01.00',
        hl: 'es',
        gl: 'US',
      },
    },
  ];

  let bestName = '';
  let bestPicture = '';

  for (const ep of endpoints) {
    const authHeader = buildSapisidHashHeader(cookie, ep.origin);
    if (!authHeader) continue;
    const headers = {
      'Content-Type': 'application/json',
      Cookie: cookie,
      Authorization: authHeader,
      Origin: ep.origin,
      Referer: `${ep.origin}/`,
      'X-Origin': ep.origin,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
      ...(dataSyncId ? { 'X-Goog-PageId': String(dataSyncId).split('||')[0] } : {}),
    };
    try {
      const r = await fetchWithTimeout(
        ep.url,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            context: {
              client: {
                ...ep.client,
                ...(visitorData ? { visitorData } : {}),
              },
            },
          }),
        },
        6000
      );
      if (!r.ok) continue;
      const data = await r.json().catch(() => null);
      const extracted = extractAccountHeaderFromMenu(data);
      if (extracted.name && !bestName) bestName = extracted.name;
      if (extracted.picture && !bestPicture) bestPicture = extracted.picture;
      if (bestName && bestPicture) break;
    } catch {
      /* intentar siguiente endpoint */
    }
  }

  if (!bestName && !bestPicture) return null;
  return { name: bestName || 'Cuenta YouTube Music', picture: bestPicture };
}

function isPlaceholderYtUser(user) {
  if (!user || !user.name) return true;
  const n = String(user.name).trim().toLowerCase();
  if (!n || n === 'cuenta youtube' || n === 'cuenta youtube music' || n === 'conectado') return true;
  return !normalizeYtAvatarUrl(user.picture);
}

async function fetchYouTubeAccountInfoWithBearer(accessToken) {
  if (!accessToken) return null;
  let bestName = '';
  let bestPicture = '';

  // 1. InnerTube TVHTML5 accounts_list/account_menu + ANDROID_MUSIC + WEB_REMIX + WEB
  const menuTargets = [
    {
      url: 'https://www.youtube.com/youtubei/v1/account/accounts_list?prettyPrint=false',
      origin: 'https://www.youtube.com',
      client: { clientName: 'TVHTML5', clientVersion: '7.20250101.00.00', hl: 'es', gl: 'US' },
    },
    {
      url: 'https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      origin: 'https://www.youtube.com',
      client: { clientName: 'TVHTML5', clientVersion: '7.20250101.00.00', hl: 'es', gl: 'US' },
    },
    {
      url: 'https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      origin: 'https://music.youtube.com',
      client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.29.52', androidSdkVersion: 33, hl: 'es', gl: 'US' },
    },
    {
      url: 'https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      origin: 'https://music.youtube.com',
      client: { clientName: 'WEB_REMIX', clientVersion: '1.20250401.01.00', hl: 'es', gl: 'US' },
    },
    {
      url: 'https://www.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false',
      origin: 'https://www.youtube.com',
      client: { clientName: 'WEB', clientVersion: '2.20250401.01.00', hl: 'es', gl: 'US' },
    },
  ];
  for (const target of menuTargets) {
    try {
      const r = await fetchWithTimeout(
        target.url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            Origin: target.origin,
            Referer: `${target.origin}/`,
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          },
          body: JSON.stringify({ context: { client: target.client } }),
        },
        5000
      );
      if (r.ok) {
        const data = await r.json().catch(() => null);
        const extracted = extractAccountHeaderFromMenu(data);
        if (extracted.name && !bestName) bestName = extracted.name;
        if (extracted.picture && !bestPicture) bestPicture = extracted.picture;
        if (bestName && bestPicture) return { name: bestName, picture: bestPicture };
      }
    } catch {
      /* intentar siguiente proveedor de perfil */
    }
  }

  // 2. Google OAuth2 UserInfo
  try {
    const uRes = await fetchWithTimeout(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      { headers: { Authorization: `Bearer ${accessToken}` } },
      4500
    );
    if (uRes.ok) {
      const uData = await uRes.json().catch(() => null);
      if (uData?.name && !bestName) bestName = String(uData.name);
      const normPic = normalizeYtAvatarUrl(uData?.picture || '');
      if (normPic && !bestPicture) bestPicture = normPic;
      if (bestName && bestPicture) return { name: bestName, picture: bestPicture };
    }
  } catch {
    /* intentar Data API v3 */
  }

  // 3. YouTube Data API v3 channels?mine=true
  try {
    const chRes = await fetchWithTimeout(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      { headers: { Authorization: `Bearer ${accessToken}` } },
      5000
    );
    if (chRes.ok) {
      const chData = await chRes.json().catch(() => null);
      const sn = chData?.items?.[0]?.snippet;
      if (sn?.title && !bestName) bestName = String(sn.title);
      const rawThumb =
        sn?.thumbnails?.high?.url || sn?.thumbnails?.medium?.url || sn?.thumbnails?.default?.url || '';
      const normPic = normalizeYtAvatarUrl(rawThumb);
      if (normPic && !bestPicture) bestPicture = normPic;
    }
  } catch {
    /* usar mejor perfil recolectado */
  }

  if (bestName || bestPicture) {
    return { name: bestName || 'Cuenta YouTube', picture: bestPicture };
  }
  return null;
}

async function fetchYouTubeMusicPlaylistsWithCookie(cookie, visitorData = '', dataSyncId = '') {
  const origin = 'https://music.youtube.com';
  const authHeader = buildSapisidHashHeader(cookie, origin);
  if (!authHeader) return [];
  const headers = {
    'Content-Type': 'application/json',
    Cookie: cookie,
    Authorization: authHeader,
    Origin: origin,
    Referer: `${origin}/`,
    'X-Origin': origin,
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
    ...(dataSyncId ? { 'X-Goog-PageId': String(dataSyncId).split('||')[0] } : {}),
  };
  const r = await fetchWithTimeout(
    'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        browseId: 'FEmusic_liked_playlists',
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250401.01.00',
            hl: 'es',
            gl: 'US',
            ...(visitorData ? { visitorData } : {}),
          },
        },
      }),
    },
    7000
  );
  if (!r.ok) return [];
  const data = await r.json().catch(() => null);
  const results = [];
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const twoRow = node.musicTwoRowItemRenderer;
    if (twoRow) {
      const browseId = twoRow.navigationEndpoint?.browseEndpoint?.browseId || '';
      const rawId = browseId.replace(/^VL/i, '');
      const title = (twoRow.title?.runs || []).map((x) => x.text).join('').trim();
      const subtitle = (twoRow.subtitle?.runs || []).map((x) => x.text).join('').trim();
      const thumbs = twoRow.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
      const coverUrl = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url || '';
      if (rawId && title && !seen.has(rawId) && rawId !== 'SE') {
        seen.add(rawId);
        results.push({
          id: rawId,
          title,
          description: subtitle,
          coverUrl,
          total: 0,
          owner: 'YouTube Music',
        });
      }
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') walk(val);
    }
  };
  walk(data);
  return results;
}

app.post('/api/youtube/session/cookie', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const cookie = typeof req.body?.cookie === 'string' ? req.body.cookie.trim() : '';
  const visitorData = typeof req.body?.visitorData === 'string' ? req.body.visitorData.trim() : '';
  const dataSyncId = typeof req.body?.dataSyncId === 'string' ? req.body.dataSyncId.trim() : '';
  if (!cookie || !buildSapisidHashHeader(cookie)) {
    return res.status(400).json({ error: 'Sesión de Google incompleta (falta SAPISID).' });
  }
  const verifiedUser =
    (await fetchYouTubeAccountInfoWithCookie(cookie, visitorData, dataSyncId).catch(() => null)) ||
    (req.body?.user && typeof req.body.user === 'object'
      ? { name: String(req.body.user.name || 'Cuenta YouTube Music'), picture: String(req.body.user.picture || '') }
      : { name: 'Cuenta YouTube Music', picture: '' });

  youtubeTokenStore[userId] = {
    cookie,
    visitorData,
    dataSyncId,
    authMode: 'innertube-cookie',
    user: verifiedUser,
    updatedAt: Date.now(),
  };
  persistYoutubeTokens();
  console.log(`[YouTube InnerTube] Sesión estilo Square guardada para ${userId} (${verifiedUser.name})`);
  res.json({ ok: true, connected: true, authMode: 'innertube-cookie', user: verifiedUser });
});

// ── YouTube TV OAuth2 Device Code Flow (inspirado en tryliner/desktop tvDeviceFlow.ts) ──
// Permite iniciar sesión en YouTube en Windows, Linux y Web mediante google.com/device
// sin requerir verificación de dominio en Google Cloud Console.
const YT_TV_PAGE_URL = 'https://www.youtube.com/tv';
const YT_TV_USER_AGENT =
  'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)';
const YT_TV_DEVICE_CODE_URL = 'https://www.youtube.com/o/oauth2/device/code';
const YT_TV_TOKEN_URL = 'https://www.youtube.com/o/oauth2/token';
const YT_TV_SCOPE = 'http://gdata.youtube.com https://www.googleapis.com/auth/youtube-paid-content';
const YT_TV_DEVICE_GRANT = 'http://oauth.net/grant_type/device/1.0';

let cachedYtTvClient = null;
const youtubeDeviceSessions = new Map();

async function getYouTubeTvOauthClient() {
  if (cachedYtTvClient && Date.now() - cachedYtTvClient.fetchedAt < 6 * 60 * 60 * 1000) {
    return cachedYtTvClient;
  }
  const pageRes = await fetchWithTimeout(
    YT_TV_PAGE_URL,
    { headers: { 'User-Agent': YT_TV_USER_AGENT } },
    12000
  );
  if (!pageRes.ok) throw new Error(`YouTube TV page HTTP ${pageRes.status}`);
  const tvHtml = await pageRes.text();
  const baseMatch = tvHtml.match(/\/s\/_\/kabuki\/_\/js\/[^'"\\]+?m=base/);
  if (!baseMatch) throw new Error('No se encontró el script base de YouTube TV');
  const baseUrl = new URL(baseMatch[0], YT_TV_PAGE_URL).toString();

  const jsRes = await fetchWithTimeout(
    baseUrl,
    { headers: { 'User-Agent': YT_TV_USER_AGENT } },
    15000
  );
  if (!jsRes.ok) throw new Error(`YouTube TV base script HTTP ${jsRes.status}`);
  const baseJs = await jsRes.text();
  const credMatch = baseJs.match(/clientId:"([^"]+)",[^"]*?:"([^"]+)"/);
  if (!credMatch || !credMatch[1] || !credMatch[2]) {
    throw new Error('No se encontraron las credenciales OAuth de YouTube TV');
  }
  cachedYtTvClient = {
    clientId: credMatch[1],
    clientSecret: credMatch[2],
    fetchedAt: Date.now(),
  };
  return cachedYtTvClient;
}

async function handleYouTubeTvAuthStart(req, res) {
  const userId = req.user.userId || req.user.id;
  try {
    const client = await getYouTubeTvOauthClient();
    const deviceRes = await fetchWithTimeout(
      YT_TV_DEVICE_CODE_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': YT_TV_USER_AGENT },
        body: JSON.stringify({
          client_id: client.clientId,
          scope: YT_TV_SCOPE,
          device_id: crypto.randomUUID(),
          device_model: 'ytlr::',
        }),
      },
      10000
    );
    const data = await deviceRes.json().catch(() => ({}));
    if (!deviceRes.ok || !data.device_code || !data.user_code || !data.verification_url) {
      return res.status(502).json({
        error: data.error_description || data.error || 'No se pudo generar el código de acceso de YouTube.',
      });
    }
    const sessionId = crypto.randomBytes(16).toString('hex');
    const expiresIn = Number(data.expires_in || 1800);
    const expiresAt = Date.now() + expiresIn * 1000;
    const intervalSec = Math.max(3, Number(data.interval || 5));
    const intervalMs = intervalSec * 1000;
    const verificationUrl = data.verification_url || 'https://www.google.com/device';
    const activationUrl = `${verificationUrl}?user_code=${encodeURIComponent(data.user_code)}`;
    youtubeDeviceSessions.set(sessionId, {
      userId,
      deviceCode: data.device_code,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      expiresAt,
      intervalSec,
      intervalMs,
      lastPollAt: 0,
    });
    res.json({
      device_code: data.device_code,
      user_code: data.user_code,
      verification_url: verificationUrl,
      interval: intervalSec,
      expires_in: expiresIn,
      sessionId,
      userCode: data.user_code,
      verificationUrl,
      activationUrl,
      expiresAt,
      intervalMs,
    });
  } catch (err) {
    console.warn('[YouTube TV Device Start]', err?.message || err);
    res.status(502).json({
      error: 'No se pudo iniciar el acceso por código con YouTube. Verifica tu conexión a internet.',
    });
  }
}

async function handleYouTubeTvAuthPoll(req, res) {
  const userId = req.user.userId || req.user.id;
  const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const deviceCodeInput = typeof req.body?.device_code === 'string' ? req.body.device_code.trim() : '';
  let resolvedSessionKey = sessionId;
  let sess = sessionId ? youtubeDeviceSessions.get(sessionId) : null;
  if (!sess && deviceCodeInput) {
    for (const [key, value] of youtubeDeviceSessions.entries()) {
      if (value.deviceCode === deviceCodeInput && value.userId === userId) {
        resolvedSessionKey = key;
        sess = value;
        break;
      }
    }
  }
  if (!sess || sess.userId !== userId) {
    return res.status(404).json({ status: 'expired', error: 'Sesión de código expirada.' });
  }
  if (Date.now() >= sess.expiresAt) {
    youtubeDeviceSessions.delete(resolvedSessionKey);
    return res.json({ status: 'expired', error: 'El código caducó. Genera uno nuevo.' });
  }

  // Respetar el intervalo mínimo indicado por Google antes de volver a consultar
  const now = Date.now();
  if (sess.lastPollAt > 0 && now - sess.lastPollAt < sess.intervalMs - 300) {
    return res.json({
      status: 'pending',
      interval: sess.intervalSec,
      intervalMs: sess.intervalMs,
    });
  }
  sess.lastPollAt = now;

  try {
    const tokenRes = await fetchWithTimeout(
      YT_TV_TOKEN_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': YT_TV_USER_AGENT },
        body: JSON.stringify({
          client_id: sess.clientId,
          client_secret: sess.clientSecret,
          code: sess.deviceCode,
          grant_type: YT_TV_DEVICE_GRANT,
        }),
      },
      10000
    );
    const body = await tokenRes.json().catch(() => ({}));
    if (body.error === 'authorization_pending') {
      return res.json({ status: 'pending', interval: sess.intervalSec, intervalMs: sess.intervalMs });
    }
    if (body.error === 'slow_down') {
      sess.intervalSec = Math.min(20, (sess.intervalSec || 5) + 5);
      sess.intervalMs = sess.intervalSec * 1000;
      return res.json({ status: 'pending', interval: sess.intervalSec, intervalMs: sess.intervalMs });
    }
    if (!tokenRes.ok || !body.access_token) {
      youtubeDeviceSessions.delete(resolvedSessionKey);
      return res.json({ status: 'failed', error: body.error || 'Acceso rechazado por Google.' });
    }

    youtubeDeviceSessions.delete(resolvedSessionKey);
    const resolvedProfile = await fetchYouTubeAccountInfoWithBearer(body.access_token).catch(() => null);
    const user = resolvedProfile || { name: 'Cuenta YouTube', picture: '' };
    const expiresIn = Number(body.expires_in || 3600);
    const expiresAt = Date.now() + expiresIn * 1000;

    youtubeTokenStore[userId] = {
      accessToken: body.access_token,
      refreshToken: body.refresh_token || '',
      expiresAt,
      clientId: sess.clientId,
      clientSecret: sess.clientSecret,
      authMode: 'tv-device',
      user,
      updatedAt: Date.now(),
    };
    persistYoutubeTokens();
    console.log(`[YouTube TV Device] Sesión iniciada correctamente para ${userId} (${user.name})`);
    return res.json({
      status: 'granted',
      connected: true,
      authMode: 'tv-device',
      access_token: body.access_token,
      refresh_token: body.refresh_token || '',
      expires_in: expiresIn,
      expiresAt,
      user,
    });
  } catch (err) {
    console.warn('[YouTube TV Device Poll]', err?.message || err);
    return res.json({ status: 'pending', interval: sess.intervalSec, intervalMs: sess.intervalMs });
  }
}

async function handleYouTubeTvAuthRefresh(req, res) {
  const userId = req.user.userId || req.user.id;
  const key = resolveYoutubeUserKey(userId);
  const rec = key ? youtubeTokenStore[key] : null;
  const providedRefresh =
    typeof req.body?.refresh_token === 'string' ? req.body.refresh_token.trim() : '';

  try {
    if (rec && rec.refreshToken) {
      const token = await getValidYoutubeAccessToken(userId, true);
      if (!token) {
        return res.status(401).json({ ok: false, error: 'No se pudo renovar la sesión de YouTube.' });
      }
      const updated = youtubeTokenStore[key] || rec;
      const expiresIn = Math.max(60, Math.round(((updated.expiresAt || Date.now() + 3600_000) - Date.now()) / 1000));
      return res.json({
        ok: true,
        access_token: token,
        expires_in: expiresIn,
        expiresAt: updated.expiresAt || Date.now() + expiresIn * 1000,
        user: updated.user || null,
      });
    }

    if (providedRefresh) {
      const client = await getYouTubeTvOauthClient();
      const r = await fetchWithTimeout(
        YT_TV_TOKEN_URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': YT_TV_USER_AGENT },
          body: JSON.stringify({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            refresh_token: providedRefresh,
            grant_type: 'refresh_token',
          }),
        },
        10000
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data?.access_token) {
        return res.status(401).json({ ok: false, error: data.error || 'Refresh token inválido o revocado.' });
      }
      const expiresIn = Number(data.expires_in || 3600);
      const expiresAt = Date.now() + expiresIn * 1000;
      const resolvedProfile = await fetchYouTubeAccountInfoWithBearer(data.access_token).catch(() => null);
      youtubeTokenStore[userId] = {
        accessToken: data.access_token,
        refreshToken: providedRefresh,
        expiresAt,
        clientId: client.clientId,
        clientSecret: client.clientSecret,
        authMode: 'tv-device',
        user: resolvedProfile || { name: 'Cuenta YouTube', picture: '' },
        updatedAt: Date.now(),
      };
      persistYoutubeTokens();
      return res.json({
        ok: true,
        access_token: data.access_token,
        expires_in: expiresIn,
        expiresAt,
        user: youtubeTokenStore[userId].user,
      });
    }

    return res.status(401).json({ ok: false, error: 'No hay refresh_token de YouTube disponible.' });
  } catch (err) {
    console.warn('[YouTube TV Auth Refresh]', err?.message || err);
    return res.status(502).json({ ok: false, error: 'Error renovando token de YouTube.' });
  }
}

app.post('/api/youtube/tv-auth/start', authMiddleware, handleYouTubeTvAuthStart);
app.post('/api/youtube/tv-auth/poll', authMiddleware, handleYouTubeTvAuthPoll);
app.post('/api/youtube/tv-auth/refresh', authMiddleware, handleYouTubeTvAuthRefresh);
app.post('/api/youtube/device/start', authMiddleware, handleYouTubeTvAuthStart);
app.post('/api/youtube/device/poll', authMiddleware, handleYouTubeTvAuthPoll);

const ytProfileRefreshAttemptAt = new Map();
const ytAvatarCache = new Map();
const YT_AVATAR_ALLOWED_HOSTS = new Set([
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
  'lh3.googleusercontent.com',
  'lh4.googleusercontent.com',
  'lh5.googleusercontent.com',
  'lh6.googleusercontent.com',
]);

// Proxy ligero y acotado solo para avatares oficiales de Google/YouTube (evita 403/429/hotlink en Web y Electron)
app.get('/api/youtube/avatar', async (req, res) => {
  try {
    const raw = normalizeYtAvatarUrl(String(req.query.u || ''));
    if (!raw) return res.status(400).end();
    const parsed = new URL(raw);
    if (!YT_AVATAR_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return res.status(403).end();
    }

    const hit = ytAvatarCache.get(raw);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) {
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.send(hit.buffer);
    }

    const imgRes = await fetchWithTimeout(
      raw,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      },
      6000
    );
    if (!imgRes.ok) return res.status(502).end();
    const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return res.status(415).end();
    const arr = await imgRes.arrayBuffer();
    const buffer = Buffer.from(arr);

    if (ytAvatarCache.size >= 16) {
      const oldest = ytAvatarCache.keys().next().value;
      if (oldest) ytAvatarCache.delete(oldest);
    }
    ytAvatarCache.set(raw, { buffer, contentType, at: Date.now() });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(buffer);
  } catch {
    return res.status(502).end();
  }
});

app.get('/api/youtube/auth/status', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const key = resolveYoutubeUserKey(userId);
  const rec = key ? youtubeTokenStore[key] : null;
  const connected = Boolean(rec && (rec.accessToken || rec.cookie));
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';

  if (connected && rec?.user?.picture) {
    const normalizedExisting = normalizeYtAvatarUrl(rec.user.picture);
    if (normalizedExisting && normalizedExisting !== rec.user.picture) {
      rec.user.picture = normalizedExisting;
      persistYoutubeTokens();
    }
  }

  // Auto-enriquecer sesiones ya guardadas que todavía tenían «Cuenta YouTube» o sin foto de perfil
  if (connected && rec && key && (forceRefresh || isPlaceholderYtUser(rec.user))) {
    const lastTry = ytProfileRefreshAttemptAt.get(key) || 0;
    if (forceRefresh || Date.now() - lastTry > 5 * 60 * 1000) {
      ytProfileRefreshAttemptAt.set(key, Date.now());
      try {
        let enriched = null;
        if (rec.cookie) {
          enriched = await fetchYouTubeAccountInfoWithCookie(rec.cookie, rec.visitorData, rec.dataSyncId);
        } else {
          const validToken = await getValidYoutubeAccessToken(key).catch(() => rec.accessToken);
          if (validToken) {
            enriched = await fetchYouTubeAccountInfoWithBearer(validToken);
          }
        }
        if (enriched && (enriched.picture || !isPlaceholderYtUser(enriched))) {
          rec.user = {
            name: enriched.name || rec.user?.name || 'Cuenta YouTube',
            picture: normalizeYtAvatarUrl(enriched.picture || rec.user?.picture || ''),
          };
          rec.updatedAt = Date.now();
          persistYoutubeTokens();
        }
      } catch {
        /* mantener perfil actual */
      }
    }
  }

  res.json({
    configured: Boolean((GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) || OAUTH_WORKER_URL),
    connected,
    authMode:
      rec?.authMode ||
      (rec?.cookie ? 'innertube-cookie' : rec?.accessToken ? 'oauth' : null),
    user: rec?.user || null,
  });
});

app.post('/api/youtube/auth', authMiddleware, async (req, res) => {
  const useWorker = Boolean(req.body?.desktop) || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET;
  let clientId = GOOGLE_CLIENT_ID;
  let redirectUri = GOOGLE_REDIRECT_URI;

  if (useWorker) {
    const cfg = await getWorkerPublicConfig();
    if (cfg.googleClientId) {
      clientId = cfg.googleClientId;
      redirectUri = `${OAUTH_WORKER_URL}/callback/youtube`;
    }
  }

  if (!clientId) {
    return res.status(503).json({
      needsSetup: true,
      error:
        'Falta configurar GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET gratis en Cloudflare Worker o .env.',
    });
  }

  const userId = req.user.userId || req.user.id;
  const state = crypto.randomBytes(16).toString('hex');
  const originHeader = req.headers.origin || req.headers.referer;
  let clientFrontendUrl = FRONTEND_URL;
  if (originHeader) {
    try {
      const parsed = new URL(originHeader);
      clientFrontendUrl = `${parsed.protocol}//${parsed.host}`;
    } catch {
      /* usar FRONTEND_URL */
    }
  }

  youtubeAuthSessions.set(state, { userId, frontendUrl: clientFrontendUrl, redirectUri, createdAt: Date.now() });
  // Limpiar estados expirados (> 15 min)
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of youtubeAuthSessions.entries()) {
    if (v.createdAt < cutoff) youtubeAuthSessions.delete(k);
  }

  const authUrl =
    'https://accounts.google.com/o/oauth2/v2/auth?' +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.readonly openid profile',
      access_type: 'offline',
      include_granted_scopes: 'true',
      prompt: 'consent select_account',
      state,
    }).toString();

  res.json({ authUrl, state });
});

// Intercambio de código OAuth recibido vía deep link `aura3d://auth` (Cloudflare Worker gratuito)
app.post('/api/auth/oauth-complete', authMiddleware, async (req, res) => {
  const provider = String(req.body?.provider || '').trim();
  const code = String(req.body?.code || '').trim();
  const state = String(req.body?.state || '').trim();
  const userId = req.user.userId || req.user.id;
  if (!code || (provider !== 'youtube' && provider !== 'spotify')) {
    return res.status(400).json({ error: 'Parámetros OAuth incompletos.' });
  }

  try {
    if (provider === 'youtube') {
      const session = state ? youtubeAuthSessions.get(state) : null;
      if (state) youtubeAuthSessions.delete(state);
      const r = await fetch(`${OAUTH_WORKER_URL}/youtube/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          redirect_uri: session?.redirectUri || `${OAUTH_WORKER_URL}/callback/youtube`,
        }),
      });
      const tokenData = await r.json();
      if (!r.ok || !tokenData.access_token) {
        return res.status(400).json({ error: tokenData.error_description || tokenData.error || 'Error OAuth YouTube' });
      }
      let userInfo = null;
      try {
        const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        if (profileRes.ok) {
          const p = await profileRes.json();
          userInfo = { name: p.name || p.email || 'YouTube', picture: p.picture || '' };
        }
      } catch {
        /* perfil opcional */
      }
      const targetUserId = session?.userId || userId;
      youtubeTokenStore[targetUserId] = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || youtubeTokenStore[targetUserId]?.refreshToken || '',
        expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
        user: userInfo,
      };
      persistYoutubeTokens();
      return res.json({ ok: true, provider: 'youtube', user: userInfo });
    }

    // Spotify exchange vía Worker
    const session = state ? spotifyAuthSessions.get(state) : null;
    if (state) spotifyAuthSessions.delete(state);
    const r = await fetch(`${OAUTH_WORKER_URL}/spotify/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code,
        code_verifier: session?.codeVerifier || '',
        redirect_uri: session?.redirectUri || `${OAUTH_WORKER_URL}/callback/spotify`,
      }),
    });
    const tokenData = await r.json();
    if (!r.ok || !tokenData.access_token) {
      return res.status(400).json({ error: tokenData.error_description || tokenData.error || 'Error OAuth Spotify' });
    }
    const targetUserId = session?.userId || userId;
    userSpotifyTokens.set(targetUserId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || '',
      expiresAt: Date.now() + (Number(tokenData.expires_in || 3600) - 60) * 1000,
    });
    saveSpotifyTokensToDisk();
    return res.json({ ok: true, provider: 'spotify' });
  } catch (err) {
    return res.status(500).json({ error: String(err?.message || 'Error completando OAuth') });
  }
});

app.get('/api/youtube/callback', async (req, res) => {
  const { code, state, error } = req.query;
  const session = state ? youtubeAuthSessions.get(String(state)) : null;
  const targetFrontendUrl = session?.frontendUrl || FRONTEND_URL;

  if (error || !code || !session) {
    return res.redirect(
      `${targetFrontendUrl}/?youtube_error=${encodeURIComponent(String(error || 'invalid_state'))}`
    );
  }
  youtubeAuthSessions.delete(String(state));

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenRes.ok) {
      return res.redirect(`${targetFrontendUrl}/?youtube_error=token_exchange_failed`);
    }
    const tokenData = await tokenRes.json();

    let userInfo = null;
    try {
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (profileRes.ok) {
        const p = await profileRes.json();
        userInfo = { name: p.name || p.email || 'YouTube', picture: p.picture || '' };
      }
    } catch {
      /* perfil opcional */
    }

    youtubeTokenStore[session.userId] = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || youtubeTokenStore[session.userId]?.refreshToken || '',
      expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
      user: userInfo,
    };
    persistYoutubeTokens();
    return res.redirect(`${targetFrontendUrl}/?youtube=connected`);
  } catch {
    return res.redirect(`${targetFrontendUrl}/?youtube_error=callback_exception`);
  }
});

app.post('/api/youtube/logout', authMiddleware, (req, res) => {
  const userId = req.user.userId || req.user.id;
  const key = resolveYoutubeUserKey(userId);
  if (key) delete youtubeTokenStore[key];
  delete youtubeTokenStore[userId];
  persistYoutubeTokens();
  res.json({ success: true });
});

app.get('/api/youtube/artists', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const accessToken = await getValidYoutubeAccessToken(userId);
  if (!accessToken) {
    return res.status(401).json({ error: 'Cuenta de YouTube no conectada.' });
  }
  try {
    const r = await fetch(
      'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=50&order=relevance',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!r.ok) {
      // Degradación limpia (ej. token TV/InnerTube sin scope Data API v3): evita errores 403 en consola
      return res.json({ items: [], unavailable: true, upstreamStatus: r.status });
    }
    const data = await r.json();
    const items = (data.items || [])
      .map((sub) => {
        const channelId = sub.snippet?.resourceId?.channelId || sub.id;
        const name = (sub.snippet?.title || '').replace(/\s*-\s*Topic$/i, '').trim();
        if (!name) return null;
        const imageUrl =
          sub.snippet?.thumbnails?.high?.url ||
          sub.snippet?.thumbnails?.medium?.url ||
          sub.snippet?.thumbnails?.default?.url ||
          '';
        return { id: channelId, name, imageUrl };
      })
      .filter(Boolean);
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: 'Error consultando artistas de YouTube.', detail: String(err?.message || '') });
  }
});

// ── InnerTube TVHTML5 & WEB_REMIX Playlists Engine (replica 1:1 de Liner accountPlaylists.ts + accountPlaylistDetails.ts) ──
const YT_TV_CLIENT_VERSION = '7.20260707.07.00';

function getInnertubeText(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj.trim();
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r) => (r && typeof r.text === 'string' ? r.text : '')).join('').trim();
  }
  return '';
}

function upgradeCoverUrlServer(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (/^https:\/\/(?:lh3|yt3)\.googleusercontent\.com\//i.test(url)) {
    return url.replace(/=(?:w\d+-h\d+|s\d+)[^?#]*/i, '=w1200-h1200-l90-rj');
  }
  const ytMatch = url.match(/^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi\/([a-zA-Z0-9_-]{11})\//i);
  if (ytMatch) {
    return `https://i.ytimg.com/vi/${ytMatch[1]}/maxresdefault.jpg`;
  }
  return url;
}

function pickBestThumbnailUrl(thumbObj) {
  const arr = thumbObj?.thumbnails || (Array.isArray(thumbObj) ? thumbObj : []);
  if (!Array.isArray(arr) || arr.length === 0) return '';
  const best = arr[arr.length - 1] || arr[0];
  return upgradeCoverUrlServer(best?.url || '');
}

function collectNodesByKey(root, targetKey, out = [], depth = 0) {
  if (!root || typeof root !== 'object' || depth > 28) return out;
  if (Array.isArray(root)) {
    for (const item of root) collectNodesByKey(item, targetKey, out, depth + 1);
    return out;
  }
  if (Object.prototype.hasOwnProperty.call(root, targetKey) && root[targetKey] && typeof root[targetKey] === 'object') {
    out.push(root[targetKey]);
  }
  for (const val of Object.values(root)) {
    if (val && typeof val === 'object') collectNodesByKey(val, targetKey, out, depth + 1);
  }
  return out;
}

function extractInnertubeContinuationToken(page) {
  const nextList = collectNodesByKey(page, 'nextContinuationData');
  for (const item of nextList) {
    if (typeof item?.continuation === 'string' && item.continuation) return item.continuation;
  }
  const cmdList = collectNodesByKey(page, 'continuationCommand');
  for (const item of cmdList) {
    if (typeof item?.token === 'string' && item.token) return item.token;
  }
  return null;
}

function parseTvTilesFromInnertube(body, targetKind) {
  const CONTENT_KINDS = {
    TILE_CONTENT_TYPE_PLAYLIST: 'playlist',
    TILE_CONTENT_TYPE_VIDEO: 'video',
  };
  const renderers = collectNodesByKey(body, 'tileRenderer');
  const out = [];
  for (const tile of renderers) {
    const kind = CONTENT_KINDS[String(tile?.contentType || '')];
    if (kind !== targetKind) continue;
    const browseId = String(tile?.onSelectCommand?.browseEndpoint?.browseId || '').replace(/^VL/i, '');
    const id = (kind === 'playlist' ? browseId : '') || String(tile?.contentId || '').trim();
    const metadata = tile?.metadata?.tileMetadataRenderer;
    const header = tile?.header?.tileHeaderRenderer;
    const trackHeader = tile?.header?.trackTileHeaderRenderer;
    const title = getInnertubeText(metadata?.title) || getInnertubeText(trackHeader?.title);
    if (!id || !title) continue;

    const lines = [];
    if (Array.isArray(metadata?.lines)) {
      for (const line of metadata.lines) {
        const items = line?.lineRenderer?.items || [];
        for (const it of items) {
          const txt = getInnertubeText(it?.lineItemRenderer?.text);
          if (txt) lines.push(txt);
        }
      }
    }
    if (lines.length === 0) {
      const sub = getInnertubeText(tile?.onLongPressCommand?.showMenuCommand?.subtitle);
      if (sub) lines.push(sub);
    }

    const overlays = collectNodesByKey(header?.thumbnailOverlays, 'thumbnailOverlayTimeStatusRenderer');
    const overlayText = getInnertubeText(overlays[0]?.text) || getInnertubeText(trackHeader?.duration);
    const coverUrl = pickBestThumbnailUrl((header || trackHeader)?.thumbnail);
    out.push({
      id,
      title,
      subtitle: lines[0] || '',
      lines,
      coverUrl,
      durationSec: parseDurationTextToSec(overlayText),
    });
  }
  return out;
}

async function postYouTubeTvBrowse(payload, accessToken) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': YT_TV_USER_AGENT,
    Origin: 'https://www.youtube.com',
    'X-YouTube-Client-Name': '7',
    'X-YouTube-Client-Version': YT_TV_CLIENT_VERSION,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const r = await fetchWithTimeout(
    'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'TVHTML5',
            clientVersion: YT_TV_CLIENT_VERSION,
            hl: 'es',
            gl: 'US',
            userAgent: YT_TV_USER_AGENT,
          },
        },
        ...payload,
      }),
    },
    12000
  );
  if (!r.ok) {
    throw new Error(`TVHTML5 browse HTTP ${r.status}`);
  }
  return r.json();
}

async function fetchYouTubePlaylistsViaTvInnertube(accessToken) {
  const seen = new Map();
  const browseIds = ['FEplaylist_aggregation', 'FEmusic_liked_playlists', 'FElibrary'];

  for (const browseId of browseIds) {
    let page = await postYouTubeTvBrowse({ browseId }, accessToken).catch(() => null);
    if (!page) continue;
    for (let p = 1; p <= 6; p += 1) {
      const before = seen.size;
      for (const tile of parseTvTilesFromInnertube(page, 'playlist')) {
        if (!tile?.id || seen.has(tile.id) || tile.id === 'SE' || tile.id === 'WL') continue;
        const countMatch = String(tile.subtitle || '').match(/(\d+)\s*(?:cancion|canci[oó]n|song|video|v[ií]deo|pista|track)/i);
        seen.set(tile.id, {
          id: tile.id,
          title: tile.title || (tile.id === 'LL' ? 'Música que te gusta' : 'Playlist'),
          description: tile.subtitle || '',
          coverUrl: tile.coverUrl || '',
          total: countMatch ? Number(countMatch[1]) : 0,
          owner: 'YouTube Music',
        });
      }
      const token = extractInnertubeContinuationToken(page);
      if (!token || (p > 1 && seen.size === before)) break;
      page = await postYouTubeTvBrowse({ continuation: token }, accessToken).catch(() => null);
      if (!page) break;
    }
    // Si FEplaylist_aggregation ya trajo las playlists del usuario, no hace falta recorrer FElibrary
    if (browseId === 'FEplaylist_aggregation' && seen.size >= 2) break;
  }

  return [...seen.values()];
}

function ensureLikedMusicPlaylistEntry(items) {
  const list = Array.isArray(items) ? [...items] : [];
  const hasLiked = list.some((pl) => /^(?:LM|LL)$/i.test(String(pl?.id || '')));
  if (!hasLiked) {
    list.unshift({
      id: 'LM',
      title: 'Música que te gusta',
      description: 'Tus canciones marcadas con Me gusta en YouTube Music',
      coverUrl: list[0]?.coverUrl || '',
      total: 0,
      owner: 'YouTube Music',
    });
  }
  return list;
}

function parseWebRemixPlaylistPage(page, fallbackId) {
  const tracks = [];
  const seen = new Set();

  // Header metadata (musicResponsiveHeaderRenderer / musicDetailHeaderRenderer / playlistHeaderRenderer)
  const respHeader = collectNodesByKey(page, 'musicResponsiveHeaderRenderer')[0];
  const detailHeader = collectNodesByKey(page, 'musicDetailHeaderRenderer')[0];
  const ytHeader = collectNodesByKey(page, 'playlistHeaderRenderer')[0];
  const header = respHeader || detailHeader || ytHeader;
  const playlistTitle = getInnertubeText(header?.title) || `Playlist ${fallbackId}`;
  const playlistAuthor =
    getInnertubeText(respHeader?.straplineTextOne) ||
    getInnertubeText(detailHeader?.subtitle) ||
    getInnertubeText(ytHeader?.ownerText) ||
    'YouTube Music';
  const playlistCover =
    pickBestThumbnailUrl(respHeader?.thumbnail?.musicThumbnailRenderer?.thumbnail) ||
    pickBestThumbnailUrl(detailHeader?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail) ||
    pickBestThumbnailUrl(ytHeader?.playlistHeaderBanner?.heroPlaylistThumbnailRenderer?.thumbnail) ||
    '';

  // 1) YouTube Music rows (`musicResponsiveListItemRenderer`: playlists y álbumes MPREb_)
  const listItems = collectNodesByKey(page, 'musicResponsiveListItemRenderer');
  for (const item of listItems) {
    const cols = Array.isArray(item?.flexColumns) ? item.flexColumns : [];
    const col0Runs = cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
    const col0VideoId =
      col0Runs.find((r) => r?.navigationEndpoint?.watchEndpoint?.videoId)?.navigationEndpoint
        ?.watchEndpoint?.videoId || '';
    const videoId =
      item?.playlistItemData?.videoId ||
      col0VideoId ||
      item?.navigationEndpoint?.watchEndpoint?.videoId ||
      item?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
      '';
    if (!videoId || seen.has(videoId)) continue;
    const title = getInnertubeText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text);
    if (!title) continue;
    const artistRaw = getInnertubeText(cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text);
    const cleanedArtist = artistRaw
      .split('•')[0]
      .replace(/\s*-\s*Topic$/i, '')
      .trim();
    const looksLikePlayCount =
      !cleanedArtist || /\b(?:reproducciones|plays|views|vistas)\b/i.test(cleanedArtist);
    const artist = looksLikePlayCount ? playlistAuthor || 'YouTube' : cleanedArtist;
    const fixedCols = Array.isArray(item?.fixedColumns) ? item.fixedColumns : [];
    const durText = getInnertubeText(fixedCols[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
    const coverUrl =
      pickBestThumbnailUrl(item?.thumbnail?.musicThumbnailRenderer?.thumbnail) ||
      playlistCover ||
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    seen.add(videoId);
    tracks.push({
      id: `yt_${videoId}`,
      youtubeId: videoId,
      sourceType: 'youtube',
      title,
      artist,
      coverUrl,
      duration: parseDurationTextToSec(durText),
    });
  }

  // 2) Standard YouTube rows (`playlistVideoRenderer`)
  if (tracks.length === 0) {
    const pvRenderers = collectNodesByKey(page, 'playlistVideoRenderer');
    for (const item of pvRenderers) {
      const videoId = String(item?.videoId || '').trim();
      const title = getInnertubeText(item?.title);
      if (!videoId || !title || seen.has(videoId)) continue;
      if (title === '[Deleted video]' || title === '[Private video]') continue;
      const artist = (getInnertubeText(item?.shortBylineText) || 'YouTube')
        .replace(/\s*-\s*Topic$/i, '')
        .trim();
      const durSec = Number(item?.lengthSeconds) || parseDurationTextToSec(getInnertubeText(item?.lengthText));
      const coverUrl = pickBestThumbnailUrl(item?.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      seen.add(videoId);
      tracks.push({
        id: `yt_${videoId}`,
        youtubeId: videoId,
        sourceType: 'youtube',
        title,
        artist,
        coverUrl,
        duration: durSec,
      });
    }
  }

  return {
    playlist: {
      id: fallbackId,
      title: playlistTitle,
      author: playlistAuthor,
      coverUrl: playlistCover || tracks[0]?.coverUrl || '',
      total: tracks.length,
    },
    tracks,
  };
}

async function fetchYouTubePlaylistItemsViaInnertube(playlistId, authCtx = {}) {
  const cleanId = String(playlistId || '').trim().replace(/^VL/i, '');
  const browseId = `VL${cleanId}`;
  const { accessToken, cookie, visitorData, dataSyncId } = authCtx;

  // 1) TVHTML5 InnerTube con Bearer token (sesión TV Device estilo Liner — funciona incluso para LM / playlists privadas)
  if (accessToken) {
    try {
      const firstPage = await postYouTubeTvBrowse({ browseId }, accessToken);
      const entity = collectNodesByKey(firstPage, 'entityMetadataRenderer')[0];
      const playlistTitle = getInnertubeText(entity?.title) || (cleanId === 'LM' || cleanId === 'LL' ? 'Música que te gusta' : `Playlist ${cleanId}`);
      const playlistAuthor = getInnertubeText(entity?.byline) || 'YouTube Music';

      const tracksMap = new Map();
      const seenTokens = new Set();
      let page = firstPage;
      for (let p = 1; p <= 40; p += 1) {
        const before = tracksMap.size;
        for (const tile of parseTvTilesFromInnertube(page, 'video')) {
          if (!tracksMap.has(tile.id)) {
            tracksMap.set(tile.id, {
              id: `yt_${tile.id}`,
              youtubeId: tile.id,
              sourceType: 'youtube',
              title: tile.title,
              artist: (tile.subtitle || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim(),
              coverUrl: tile.coverUrl || `https://i.ytimg.com/vi/${tile.id}/hqdefault.jpg`,
              duration: tile.durationSec || 0,
            });
          }
        }
        const token = extractInnertubeContinuationToken(page);
        if (!token || seenTokens.has(token) || (p > 1 && tracksMap.size === before) || tracksMap.size >= 2000) break;
        seenTokens.add(token);
        page = await postYouTubeTvBrowse({ continuation: token }, accessToken);
      }

      if (tracksMap.size > 0) {
        const tracks = [...tracksMap.values()];
        return {
          playlist: {
            id: cleanId,
            title: playlistTitle,
            author: playlistAuthor,
            coverUrl: tracks[0]?.coverUrl || '',
            total: tracks.length,
          },
          tracks,
        };
      }
    } catch (err) {
      console.warn(`[YouTube Playlists TVHTML5] ${cleanId}:`, err?.message || err);
    }
  }

  // 2) WEB_REMIX InnerTube (funciona con Cookie SAPISIDHASH y también SIN autenticación para playlists públicas!)
  try {
    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
      'X-Origin': 'https://music.youtube.com',
    };
    if (cookie) {
      const sapisidAuth = buildSapisidHashHeader(cookie, 'https://music.youtube.com');
      if (sapisidAuth) {
        headers.Cookie = cookie;
        headers.Authorization = sapisidAuth;
        headers['X-Goog-AuthUser'] = '0';
        if (visitorData) headers['X-Goog-Visitor-Id'] = visitorData;
        if (dataSyncId) headers['X-Goog-PageId'] = dataSyncId.split('||')[0];
      }
    }
    const remixContext = {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: '1.20260101.01.00',
        hl: 'es',
        gl: 'US',
      },
    };
    const r = await fetchWithTimeout(
      'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          browseId,
          context: remixContext,
        }),
      },
      12000
    );
    if (r.ok) {
      const firstData = await r.json();
      const firstParsed = parseWebRemixPlaylistPage(firstData, cleanId);
      const tracksMap = new Map();
      for (const tr of firstParsed.tracks) {
        const key = tr.youtubeId || tr.id;
        if (key && !tracksMap.has(key)) tracksMap.set(key, tr);
      }
      const seenTokens = new Set();
      let pageData = firstData;
      for (let p = 1; p < 30 && tracksMap.size < 2000; p += 1) {
        const token = extractInnertubeContinuationToken(pageData);
        if (!token || seenTokens.has(token)) break;
        seenTokens.add(token);
        const nextRes = await fetchWithTimeout(
          'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              continuation: token,
              context: remixContext,
            }),
          },
          12000
        ).catch(() => null);
        if (!nextRes?.ok) break;
        const nextData = await nextRes.json().catch(() => null);
        if (!nextData) break;
        const before = tracksMap.size;
        const nextParsed = parseWebRemixPlaylistPage(nextData, cleanId);
        for (const tr of nextParsed.tracks) {
          const key = tr.youtubeId || tr.id;
          if (key && !tracksMap.has(key)) tracksMap.set(key, tr);
        }
        if (tracksMap.size === before) break;
        pageData = nextData;
      }
      if (tracksMap.size > 0) {
        const allTracks = [...tracksMap.values()];
        return {
          playlist: {
            ...firstParsed.playlist,
            total: allTracks.length,
          },
          tracks: allTracks,
        };
      }
    }
  } catch (err) {
    console.warn(`[YouTube Playlists WEB_REMIX] ${cleanId}:`, err?.message || err);
  }

  // 3) Fallback público WEB estándar de YouTube (para playlists públicas `PL...` que no salen en WEB_REMIX)
  try {
    const webContext = {
      client: {
        clientName: 'WEB',
        clientVersion: '2.20260101.01.00',
        hl: 'es',
        gl: 'US',
      },
    };
    const r = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Origin: 'https://www.youtube.com',
        },
        body: JSON.stringify({
          browseId,
          context: webContext,
        }),
      },
      12000
    );
    if (r.ok) {
      const firstData = await r.json();
      const firstParsed = parseWebRemixPlaylistPage(firstData, cleanId);
      const tracksMap = new Map();
      for (const tr of firstParsed.tracks) {
        const key = tr.youtubeId || tr.id;
        if (key && !tracksMap.has(key)) tracksMap.set(key, tr);
      }
      const seenTokens = new Set();
      let pageData = firstData;
      for (let p = 1; p < 20 && tracksMap.size < 2000; p += 1) {
        const token = extractInnertubeContinuationToken(pageData);
        if (!token || seenTokens.has(token)) break;
        seenTokens.add(token);
        const nextRes = await fetchWithTimeout(
          'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              Origin: 'https://www.youtube.com',
            },
            body: JSON.stringify({
              continuation: token,
              context: webContext,
            }),
          },
          12000
        ).catch(() => null);
        if (!nextRes?.ok) break;
        const nextData = await nextRes.json().catch(() => null);
        if (!nextData) break;
        const before = tracksMap.size;
        const nextParsed = parseWebRemixPlaylistPage(nextData, cleanId);
        for (const tr of nextParsed.tracks) {
          const key = tr.youtubeId || tr.id;
          if (key && !tracksMap.has(key)) tracksMap.set(key, tr);
        }
        if (tracksMap.size === before) break;
        pageData = nextData;
      }
      if (tracksMap.size > 0) {
        const allTracks = [...tracksMap.values()];
        return {
          playlist: {
            ...firstParsed.playlist,
            total: allTracks.length,
          },
          tracks: allTracks,
        };
      }
    }
  } catch (err) {
    console.warn(`[YouTube Playlists WEB] ${cleanId}:`, err?.message || err);
  }

  return null;
}

function extractYouTubePlaylistIdFromInput(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';
  if (/^(?:VL)?(?:PL|OLAK5uy_|RDCLAK5uy_|UU|FL|LL|LM)[A-Za-z0-9_-]{2,}$/.test(raw)) {
    return raw.replace(/^VL/i, '');
  }
  try {
    const u = new URL(raw);
    const listParam = u.searchParams.get('list');
    if (listParam) return listParam.trim().replace(/^VL/i, '');
    const match = u.pathname.match(/\/browse\/(VL[A-Za-z0-9_-]+)/);
    if (match) return match[1].replace(/^VL/i, '');
  } catch {
    const m = raw.match(/[?&]list=([A-Za-z0-9_-]+)/);
    if (m) return m[1].replace(/^VL/i, '');
  }
  return '';
}

function getOptionalUserIdFromRequest(req) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return null;
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded?.userId || decoded?.id || null;
  } catch {
    return null;
  }
}

const ytPlaylistSearchCache = new Map();

app.get('/api/youtube/playlists/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ items: [] });
  const key = q.toLowerCase();
  const cached = ytPlaylistSearchCache.get(key);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return res.json(cached.payload);
  }
  try {
    const items = await fetchArtistPlaylistsFromYtMusic(q);
    const payload = { items };
    if (items.length > 0) {
      if (ytPlaylistSearchCache.size >= 80) {
        const oldest = ytPlaylistSearchCache.keys().next().value;
        if (oldest) ytPlaylistSearchCache.delete(oldest);
      }
      ytPlaylistSearchCache.set(key, { ts: Date.now(), payload });
    }
    return res.json(payload);
  } catch {
    return res.json({ items: [] });
  }
});

app.get('/api/youtube/history', async (req, res) => {
  const userId = getOptionalUserIdFromRequest(req);
  const key = userId ? resolveYoutubeUserKey(userId) : null;
  const rec = key ? youtubeTokenStore[key] : null;
  if (!rec) {
    return res.json({ connected: false, items: [] });
  }

  try {
    let items = [];
    if (rec.accessToken) {
      const accessToken = await getValidYoutubeAccessToken(userId).catch(() => rec.accessToken);
      if (accessToken) {
        const browseIds = ['FEmusic_history', 'FEhistory'];
        for (const browseId of browseIds) {
          try {
            const page = await postYouTubeTvBrowse({ browseId }, accessToken);
            const tiles = parseTvTilesFromInnertube(page, 'video');
            if (tiles.length > 0) {
              const seen = new Set();
              items = tiles
                .filter((t) => {
                  if (!t.id || seen.has(t.id)) return false;
                  seen.add(t.id);
                  return true;
                })
                .slice(0, 50)
                .map((t) => ({
                  id: `yt_${t.id}`,
                  youtubeId: t.id,
                  sourceType: 'youtube',
                  title: t.title,
                  artist: (t.subtitle || 'YouTube').replace(/\s*-\s*Topic$/i, '').trim(),
                  coverUrl: upgradeCoverUrlServer(t.coverUrl || `https://i.ytimg.com/vi/${t.id}/maxresdefault.jpg`),
                  duration: t.durationSec || 0,
                }));
              break;
            }
          } catch {
            /* intentar siguiente browseId */
          }
        }
      }
    } else if (rec.cookie) {
      const origin = 'https://music.youtube.com';
      const authHeader = buildSapisidHashHeader(rec.cookie, origin);
      if (authHeader) {
        const r = await fetchWithTimeout(
          'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: rec.cookie,
              Authorization: authHeader,
              Origin: origin,
              Referer: `${origin}/`,
              'X-Origin': origin,
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
              ...(rec.visitorData ? { 'X-Goog-Visitor-Id': rec.visitorData } : {}),
            },
            body: JSON.stringify({
              browseId: 'FEmusic_history',
              context: {
                client: {
                  clientName: 'WEB_REMIX',
                  clientVersion: '1.20250401.01.00',
                  hl: 'es',
                  gl: 'US',
                },
              },
            }),
          },
          8000
        );
        if (r.ok) {
          const data = await r.json().catch(() => null);
          const parsed = parseWebRemixPlaylistPage(data, 'FEmusic_history');
          items = (parsed?.tracks || []).slice(0, 50).map((t) => ({
            ...t,
            coverUrl: upgradeCoverUrlServer(t.coverUrl),
          }));
        }
      }
    }
    return res.json({ connected: true, items });
  } catch (err) {
    console.warn('[YouTube History]', err?.message || err);
    return res.json({ connected: true, items: [] });
  }
});

app.get('/api/youtube/playlists', authMiddleware, async (req, res) => {
  const userId = req.user.userId || req.user.id;
  const key = resolveYoutubeUserKey(userId);
  const rec = key ? youtubeTokenStore[key] : null;

  // 1) Modo Cookie SAPISIDHASH (Electron / Square) — devuelve siempre `{ items }`
  if (rec && rec.cookie && !rec.accessToken) {
    try {
      const ytMusicLists = await fetchYouTubeMusicPlaylistsWithCookie(
        rec.cookie,
        rec.visitorData || '',
        rec.dataSyncId || ''
      );
      return res.json({ items: ensureLikedMusicPlaylistEntry(ytMusicLists) });
    } catch (err) {
      return res.status(502).json({ error: 'Error consultando playlists de YouTube Music.', detail: String(err?.message || '') });
    }
  }

  const accessToken = await getValidYoutubeAccessToken(userId);
  if (!accessToken) {
    return res.status(401).json({ error: 'Cuenta de YouTube no conectada.' });
  }

  // 2) Modo InnerTube TVHTML5 (`FEmusic_liked_playlists` estilo Liner) — funciona con TV Device y sin cuotas
  try {
    const tvLists = await fetchYouTubePlaylistsViaTvInnertube(accessToken);
    if (tvLists.length > 0) {
      return res.json({ items: ensureLikedMusicPlaylistEntry(tvLists) });
    }
  } catch (err) {
    console.warn('[YouTube Playlists TVHTML5] fallback a Data API v3:', err?.message || err);
  }

  // 3) Respaldo: YouTube Data API v3 (para tokens OAuth estándar de Google Cloud)
  try {
    const r = await fetchWithTimeout(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50',
      { headers: { Authorization: `Bearer ${accessToken}` } },
      10000
    );
    if (!r.ok) {
      // Si es TV Device sin playlists aún, al menos devolver «Música que te gusta» (LM)
      if (rec?.authMode === 'tv-device') {
        return res.json({ items: ensureLikedMusicPlaylistEntry([]) });
      }
      const errText = await r.text().catch(() => '');
      return res.status(r.status).json({ error: 'No se pudieron cargar tus playlists de YouTube.', detail: errText.slice(0, 200) });
    }
    const data = await r.json();
    const items = (data.items || []).map((pl) => ({
      id: pl.id,
      title: pl.snippet?.title || 'Playlist de YouTube',
      description: pl.snippet?.description || '',
      coverUrl:
        pl.snippet?.thumbnails?.high?.url ||
        pl.snippet?.thumbnails?.medium?.url ||
        pl.snippet?.thumbnails?.default?.url ||
        '',
      total: Number(pl.contentDetails?.itemCount || 0),
      owner: pl.snippet?.channelTitle || 'YouTube',
    }));
    res.json({ items: ensureLikedMusicPlaylistEntry(items) });
  } catch (err) {
    res.status(500).json({ error: 'Error consultando playlists de YouTube.', detail: String(err?.message || '') });
  }
});

app.get('/api/youtube/playlist/import', async (req, res) => {
  const rawUrl = String(req.query.url || req.query.id || '').trim();
  const playlistId = extractYouTubePlaylistIdFromInput(rawUrl);
  if (!playlistId) {
    return res.status(400).json({ error: 'URL o ID de playlist de YouTube inválido.' });
  }
  const userId = getOptionalUserIdFromRequest(req);
  const key = userId ? resolveYoutubeUserKey(userId) : null;
  const rec = key ? youtubeTokenStore[key] : null;
  const accessToken = userId ? await getValidYoutubeAccessToken(userId).catch(() => null) : null;

  try {
    const result = await fetchYouTubePlaylistItemsViaInnertube(playlistId, {
      accessToken,
      cookie: rec?.cookie || '',
      visitorData: rec?.visitorData || '',
      dataSyncId: rec?.dataSyncId || '',
    });
    if (!result || result.tracks.length === 0) {
      return res.status(404).json({ error: 'No se encontraron canciones en esa playlist (verifica que sea pública).' });
    }
    return res.json({
      playlist: {
        id: result.playlist.id,
        title: result.playlist.title,
        description: result.playlist.author,
        coverUrl: result.playlist.coverUrl,
        total: result.tracks.length,
        owner: result.playlist.author || 'YouTube Music',
      },
      tracks: result.tracks,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Error importando playlist de YouTube.', detail: String(err?.message || '') });
  }
});

// ── APPLE MUSIC: Importador gratuito y seguro de playlists y álbumes públicos (iTunes API + JSON-LD/SSR) ──
function parseIso8601DurationSec(raw) {
  if (!raw || typeof raw !== 'string') return 0;
  const m = raw.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?/i);
  if (!m) return 0;
  return Math.round((Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0));
}

function formatAppleArtworkUrl(template, size = 600) {
  if (!template || typeof template !== 'string') return '';
  return template
    .replace(/\{w\}/gi, String(size))
    .replace(/\{h\}/gi, String(size))
    .replace(/\{f\}/gi, 'jpg')
    .replace(/\/\d+x\d+bb\.[a-z]+$/i, `/${size}x${size}bb.jpg`);
}

function extractTracksFromSerializedAppleData(root, fallbackCover) {
  const tracks = [];
  const seen = new Set();
  const stack = [root];
  let visited = 0;

  while (stack.length > 0 && visited < 15000 && tracks.length < 200) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        if (node[i] && typeof node[i] === 'object') stack.push(node[i]);
      }
      continue;
    }

    const title = typeof node.title === 'string' ? node.title.trim() : '';
    const artistFromLinks = Array.isArray(node.subtitleLinks)
      ? node.subtitleLinks.map((l) => (typeof l?.title === 'string' ? l.title.trim() : '')).filter(Boolean).join(', ')
      : '';
    const artist = artistFromLinks || (typeof node.artistName === 'string' ? node.artistName.trim() : '');
    const durMs = Number(node.duration || node.durationInMillis || 0);
    const isSongLike = Boolean(
      title &&
      artist &&
      (durMs >= 15000 || node.contentDescriptor?.kind === 'song' || node.itemKind === 'trackLockup')
    );

    if (isSongLike) {
      const sig = `${artist.toLowerCase()}::${title.toLowerCase()}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        const rawArt =
          node.artwork?.dictionary?.url ||
          node.artwork?.url ||
          fallbackCover ||
          '';
        tracks.push({
          id: `am_${Buffer.from(sig).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}_${tracks.length}`,
          title,
          artist,
          album: typeof node.tertiaryLinks?.[0]?.title === 'string' ? node.tertiaryLinks[0].title : '',
          duration: durMs > 1000 ? Math.round(durMs / 1000) : Math.round(durMs),
          coverUrl: formatAppleArtworkUrl(rawArt, 480) || fallbackCover || '',
          sourceType: 'youtube',
        });
      }
      continue;
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') stack.push(val);
    }
  }
  return tracks;
}

async function handleAppleMusicImport(req, res) {
  const rawUrl = String(req.body?.url || req.query?.url || '').trim();
  if (!rawUrl) {
    return res.status(400).json({ error: 'Pega un enlace público de playlist o álbum de Apple Music.' });
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return res.status(400).json({ error: 'Enlace de Apple Music inválido.' });
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'music.apple.com') {
    return res.status(400).json({ error: 'Solo se permiten enlaces oficiales de https://music.apple.com/.' });
  }

  const parts = parsed.pathname.split('/').filter(Boolean);
  const country = /^[a-z]{2}$/i.test(parts[0] || '') ? parts[0].toLowerCase() : 'us';
  const kindIdx = parts.findIndex((p) => p === 'playlist' || p === 'album');
  const kind = kindIdx >= 0 ? parts[kindIdx] : null;
  if (!kind) {
    return res.status(400).json({ error: 'Usa un enlace de playlist o álbum de Apple Music (music.apple.com/.../playlist/... o /album/...).' });
  }

  const browserHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
  };

  try {
    // 1) Álbum de Apple Music -> iTunes Lookup API oficial (100% gratis, sin API key)
    if (kind === 'album') {
      const numericId = [...parts].reverse().find((p) => /^\d{5,}$/.test(p));
      if (!numericId) {
        return res.status(400).json({ error: 'No se encontró el ID del álbum de Apple Music.' });
      }
      const lookupRes = await fetch(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(numericId)}&entity=song&country=${encodeURIComponent(country)}&limit=200`,
        { headers: browserHeaders }
      );
      if (!lookupRes.ok) {
        return res.status(502).json({ error: 'No se pudo consultar el catálogo de Apple Music / iTunes.' });
      }
      const data = await lookupRes.json();
      const results = Array.isArray(data?.results) ? data.results : [];
      const collection = results.find((r) => r.wrapperType === 'collection') || results[0];
      const coverUrl = formatAppleArtworkUrl(collection?.artworkUrl100 || '', 600);
      const tracks = results
        .filter((r) => r.wrapperType === 'track' && r.trackName)
        .map((r, i) => ({
          id: `am_alb_${r.trackId || i}`,
          title: String(r.trackName || ''),
          artist: String(r.artistName || collection?.artistName || 'Apple Music'),
          album: String(r.collectionName || collection?.collectionName || ''),
          duration: Math.round((Number(r.trackTimeMillis) || 0) / 1000),
          coverUrl: formatAppleArtworkUrl(r.artworkUrl100 || '', 480) || coverUrl,
          sourceType: 'youtube',
        }));

      if (tracks.length === 0) {
        return res.status(404).json({ error: 'No se encontraron canciones en este álbum de Apple Music.' });
      }

      return res.json({
        playlist: {
          id: `am_album_${numericId}`,
          kind: 'album',
          title: String(collection?.collectionName || 'Álbum de Apple Music'),
          owner: String(collection?.artistName || 'Apple Music'),
          coverUrl,
          total: tracks.length,
        },
        tracks,
      });
    }

    // 2) Playlist pública de Apple Music -> extraer JSON-LD y datos SSR oficiales de music.apple.com
    const pageRes = await fetch(parsed.toString(), { headers: browserHeaders, redirect: 'follow' });
    if (!pageRes.ok) {
      return res.status(404).json({ error: 'No se pudo abrir esa playlist de Apple Music (verifica que sea pública).' });
    }
    const html = await pageRes.text();

    const ogTitle = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] || '')
      .replace(/\s+on\s+Apple\s+Music$/i, '')
      .replace(/\s+en\s+Apple\s+Music$/i, '')
      .trim();
    const ogImage = formatAppleArtworkUrl(
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] || '',
      600
    );

    let playlistTitle = ogTitle || 'Playlist de Apple Music';
    let playlistOwner = 'Apple Music';
    let playlistCover = ogImage;
    let tracks = [];

    // Estrategia A: JSON-LD oficial (`schema.org/MusicPlaylist`)
    const ldMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    for (const m of ldMatches) {
      try {
        const json = JSON.parse(m[1]);
        const candidates = Array.isArray(json) ? json : [json];
        for (const item of candidates) {
          if (item?.['@type'] === 'MusicPlaylist' || Array.isArray(item?.track)) {
            if (typeof item.name === 'string' && item.name.trim()) playlistTitle = item.name.trim();
            if (typeof item.author?.name === 'string' && item.author.name.trim()) playlistOwner = item.author.name.trim();
            if (typeof item.image === 'string' && item.image.trim()) playlistCover = formatAppleArtworkUrl(item.image, 600);
            if (Array.isArray(item.track) && item.track.length > 0) {
              tracks = item.track
                .map((tr, idx) => {
                  const title = String(tr?.name || '').trim();
                  const artist = Array.isArray(tr?.byArtist)
                    ? tr.byArtist.map((a) => a?.name).filter(Boolean).join(', ')
                    : String(tr?.byArtist?.name || tr?.author?.name || '').trim();
                  if (!title) return null;
                  return {
                    id: `am_pl_${idx}_${title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`,
                    title,
                    artist: artist || playlistOwner,
                    album: String(tr?.inAlbum?.name || ''),
                    duration: parseIso8601DurationSec(tr?.duration),
                    coverUrl: formatAppleArtworkUrl(tr?.image || '', 480) || playlistCover,
                    sourceType: 'youtube',
                  };
                })
                .filter(Boolean)
                .slice(0, 200);
            }
          }
        }
      } catch {
        /* ignorar bloque JSON-LD malformado */
      }
      if (tracks.length > 0) break;
    }

    // Estrategia B: `<script id="serialized-server-data">` (incluye portadas y artistas completos)
    if (tracks.length === 0) {
      const ssrMatch = html.match(/<script[^>]+id=["']serialized-server-data["'][^>]*>([\s\S]*?)<\/script>/i);
      if (ssrMatch?.[1]) {
        try {
          const ssrJson = JSON.parse(ssrMatch[1]);
          tracks = extractTracksFromSerializedAppleData(ssrJson, playlistCover);
        } catch {
          /* ignorar */
        }
      }
    }

    if (tracks.length === 0) {
      return res.status(404).json({
        error: 'No se encontraron canciones en esa playlist de Apple Music. Asegúrate de que la playlist sea pública y tenga enlace compartido.',
      });
    }

    return res.json({
      playlist: {
        id: `am_pl_${Date.now()}`,
        kind: 'playlist',
        title: playlistTitle,
        owner: playlistOwner,
        coverUrl: playlistCover || tracks[0]?.coverUrl || '',
        total: tracks.length,
      },
      tracks,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Error importando desde Apple Music.', detail: String(err?.message || '') });
  }
}

app.get('/api/apple-music/import', handleAppleMusicImport);
app.post('/api/apple-music/import', handleAppleMusicImport);

app.get('/api/youtube/playlists/:id/items', async (req, res) => {
  const playlistId = String(req.params.id || '').trim().replace(/^VL/i, '');
  if (!playlistId) return res.status(400).json({ error: 'playlistId requerido' });

  const userId = getOptionalUserIdFromRequest(req);
  const key = userId ? resolveYoutubeUserKey(userId) : null;
  const rec = key ? youtubeTokenStore[key] : null;
  const accessToken = userId ? await getValidYoutubeAccessToken(userId).catch(() => null) : null;

  const isPersonalSystem = /^(?:LM|LL|WL|SE|SS)$/i.test(playlistId);
  if (isPersonalSystem && !accessToken && !rec?.cookie) {
    return res.status(401).json({ error: 'Inicia sesión con YouTube para abrir tus Me gusta.' });
  }

  // 1) InnerTube (TVHTML5 autenticado / WEB_REMIX con cookie o público / WEB público)
  try {
    const innertubeResult = await fetchYouTubePlaylistItemsViaInnertube(playlistId, {
      accessToken,
      cookie: rec?.cookie || '',
      visitorData: rec?.visitorData || '',
      dataSyncId: rec?.dataSyncId || '',
    });
    if (innertubeResult && innertubeResult.tracks.length > 0) {
      return res.json({
        playlist: innertubeResult.playlist,
        tracks: innertubeResult.tracks,
      });
    }
  } catch (err) {
    console.warn(`[YouTube Playlist Items] InnerTube falló para ${playlistId}:`, err?.message || err);
  }

  // 2) Respaldo: YouTube Data API v3 si hay accessToken (paginado completo vía nextPageToken hasta 2000 pistas)
  if (accessToken) {
    try {
      const apiPlaylistId = playlistId === 'LM' ? 'LL' : playlistId;
      const seen = new Set();
      const tracks = [];
      let pageToken = '';
      for (let p = 0; p < 40 && tracks.length < 2000; p += 1) {
        const qs = new URLSearchParams({
          part: 'snippet,contentDetails',
          playlistId: apiPlaylistId,
          maxResults: '50',
        });
        if (pageToken) qs.set('pageToken', pageToken);
        const url = `https://www.googleapis.com/youtube/v3/playlistItems?${qs.toString()}`;
        const r = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${accessToken}` } }, 10000);
        if (!r.ok) break;
        const data = await r.json();
        for (const item of data.items || []) {
          const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
          const title = item.snippet?.title || '';
          if (!videoId || seen.has(videoId) || title === 'Deleted video' || title === 'Private video') continue;
          seen.add(videoId);
          const artist = (item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle || 'YouTube')
            .replace(/\s*-\s*Topic$/i, '')
            .trim();
          const coverUrl =
            item.snippet?.thumbnails?.high?.url ||
            item.snippet?.thumbnails?.medium?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
          tracks.push({
            id: `yt_${videoId}`,
            youtubeId: videoId,
            sourceType: 'youtube',
            title,
            artist,
            coverUrl,
            duration: 0,
          });
        }
        if (!data.nextPageToken) break;
        pageToken = String(data.nextPageToken);
      }
      if (tracks.length > 0) {
        return res.json({ tracks, total: tracks.length });
      }
    } catch (err) {
      console.warn(`[YouTube Playlist Items Data API] ${playlistId}:`, err?.message || err);
    }
  }

  return res.json({ tracks: [] });
});

const ytRadioCache = new Map();

function parseDurationTextToSec(txt) {
  const parts = String(txt || '')
    .trim()
    .split(':')
    .map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * GET /api/youtube/radio?v=<videoId>&title=...&artist=...
 * Obtiene el Mix / Radio oficial de YouTube Music (InnerTube WEB_REMIX `RDAMVM<videoId>`),
 * devolviendo recomendaciones reales basadas en la canción actual (100 % gratuito).
 */
app.get('/api/youtube/radio', async (req, res) => {
  let videoId = String(req.query.v || req.query.videoId || '').trim().replace(/^yt_/, '');
  const title = String(req.query.title || '').trim();
  const artist = String(req.query.artist || '').trim();
  const limit = Math.min(25, Math.max(5, Number(req.query.limit) || 15));
  const rawExcludeIds = String(req.query.excludeIds || '')
    .split(',')
    .map((s) => s.trim().replace(/^yt_/, ''))
    .filter(Boolean)
    .slice(0, 40);
  const rawExcludeSigs = String(req.query.excludeSigs || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 40);
  const rawTasteArtists = String(req.query.tasteArtists || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);

  const cacheKey = `${videoId || `${artist}::${title}`.toLowerCase()}::base`;
  const cached = ytRadioCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    const filtered = diversifyYouTubeRadioTracks({
      tracks: cached.payload.tracks || [],
      seedVideoId: cached.payload.seedVideoId || videoId,
      seedTitle: title,
      seedArtist: artist,
      excludeIds: new Set(rawExcludeIds),
      excludeSigs: new Set(rawExcludeSigs),
      tasteArtistKeys: new Set(rawTasteArtists),
      maxPerArtist: 2,
      limit,
    });
    return res.json({ ...cached.payload, tracks: filtered });
  }

  try {
    // Si la pista semilla no tiene videoId (Spotify/Local), buscar su videoId en YouTube primero
    if (!videoId && (title || artist)) {
      const q = `${artist} ${title} audio`.trim();
      const searchRes = await fetch(
        `https://music.youtube.com/youtubei/v1/search?prettyPrint=false`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0',
            Origin: 'https://music.youtube.com',
          },
          body: JSON.stringify({
            query: q,
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250401.01.00',
                hl: 'es',
                gl: 'US',
              },
            },
          }),
        }
      );
      if (searchRes.ok) {
        const sd = await searchRes.json();
        const findFirstVid = (node) => {
          if (!node || typeof node !== 'object') return '';
          if (typeof node.videoId === 'string' && node.videoId.length === 11) return node.videoId;
          for (const k of Object.keys(node)) {
            const found = findFirstVid(node[k]);
            if (found) return found;
          }
          return '';
        };
        videoId = findFirstVid(sd);
      }
    }

    if (!videoId) {
      return res.json({ tracks: [], source: 'none' });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const nextRes = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        Origin: 'https://music.youtube.com',
      },
      body: JSON.stringify({
        videoId,
        playlistId: `RDAMVM${videoId}`,
        isAudioOnly: true,
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250401.01.00',
            hl: 'es',
            gl: 'US',
          },
        },
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (!nextRes.ok) {
      return res.json({ tracks: [], source: 'error' });
    }

    const data = await nextRes.json();
    const seen = new Set([videoId]);
    const tracks = [];
    const maxTracks = Math.min(35, Math.max(limit, 25));

    const extractFromNextPayload = (payloadObj) => {
      let continuationToken = '';
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (
          !continuationToken &&
          (node.nextRadioContinuationData?.continuation || node.nextContinuationData?.continuation)
        ) {
          continuationToken =
            node.nextRadioContinuationData?.continuation || node.nextContinuationData?.continuation;
        }
        if (node.playlistPanelVideoRenderer && tracks.length < maxTracks) {
          const v = node.playlistPanelVideoRenderer;
          const vid = v.videoId;
          const t = (v.title?.runs || []).map((r) => r.text).join('').trim();
          const byline = (v.longBylineText?.runs || v.shortBylineText?.runs || [])
            .map((r) => r.text)
            .join('');
          const ar = byline.split('•')[0]?.trim() || artist || 'YouTube Music';
          const durText = (v.lengthText?.runs || []).map((r) => r.text).join('');
          const thumbs = v.thumbnail?.thumbnails || [];
          const rawCover = thumbs[thumbs.length - 1]?.url || '';
          const cover = rawCover
            ? rawCover.replace(/=w\d+-h\d+/i, '=w544-h544')
            : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          if (vid && t && !seen.has(vid)) {
            seen.add(vid);
            const durSec = parseDurationTextToSec(durText);
            if (!isCleanMusicTrack(t, durSec)) {
              return;
            }
            tracks.push({
              id: `yt_${vid}`,
              youtubeId: vid,
              title: t,
              artist: ar,
              album: 'Mix de YouTube',
              duration: durSec,
              coverUrl: cover,
              sourceType: 'youtube',
            });
          }
        }
        for (const k of Object.keys(node)) {
          walk(node[k]);
        }
      };
      walk(payloadObj);
      return continuationToken;
    };

    const nextCont = extractFromNextPayload(data);

    // Portado de Lelonio/Square YouTubeBackend.radio(): si hay token de continuación y faltan
    // pistas, pedir la segunda página del Mix RDAMVM para obtener una cola rica (25-35 temas).
    if (nextCont && tracks.length < maxTracks) {
      try {
        const ctrl2 = new AbortController();
        const timer2 = setTimeout(() => ctrl2.abort(), 5000);
        const page2Res = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0',
            Origin: 'https://music.youtube.com',
          },
          body: JSON.stringify({
            continuation: nextCont,
            isAudioOnly: true,
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20250401.01.00',
                hl: 'es',
                gl: 'US',
              },
            },
          }),
          signal: ctrl2.signal,
        }).finally(() => clearTimeout(timer2));
        if (page2Res.ok) {
          const data2 = await page2Res.json();
          extractFromNextPayload(data2);
        }
      } catch {
        /* primera página ya disponible */
      }
    }

    const payload = { tracks, seedVideoId: videoId, source: 'ytmusic-mix' };
    if (tracks.length > 0) {
      if (ytRadioCache.size >= 80) {
        const oldest = ytRadioCache.keys().next().value;
        if (oldest) ytRadioCache.delete(oldest);
      }
      ytRadioCache.set(cacheKey, { ts: Date.now(), payload });
    }
    const filtered = diversifyYouTubeRadioTracks({
      tracks,
      seedVideoId: videoId,
      seedTitle: title,
      seedArtist: artist,
      excludeIds: new Set(rawExcludeIds),
      excludeSigs: new Set(rawExcludeSigs),
      tasteArtistKeys: new Set(rawTasteArtists),
      maxPerArtist: 2,
      limit,
    });
    res.json({ ...payload, tracks: filtered });
  } catch (err) {
    res.json({ tracks: [], source: 'error', detail: String(err?.message || '') });
  }
});

const ytArtistSearchCache = new Map();
const ytArtistBrowseCache = new Map();

/**
 * GET /api/youtube/artists/search?q=<query>
 * Búsqueda real de artistas en YouTube Music usando `FILTER_ARTIST` de Lelonio/Square
 * (`EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D`), 100 % gratuito y sin requerir login.
 */
app.get('/api/youtube/artists/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ items: [] });

  const key = q.toLowerCase();
  const cached = ytArtistSearchCache.get(key);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        Origin: 'https://music.youtube.com',
      },
      body: JSON.stringify({
        query: q,
        params: 'EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D',
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250401.01.00',
            hl: 'es',
            gl: 'US',
          },
        },
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (!r.ok) return res.json({ items: [] });
    const data = await r.json();
    const seen = new Set();
    const items = [];

    const walk = (node) => {
      if (!node || typeof node !== 'object' || items.length >= 16) return;
      if (node.musicResponsiveListItemRenderer) {
        const item = node.musicResponsiveListItemRenderer;
        const bid = item.navigationEndpoint?.browseEndpoint?.browseId || '';
        const name = (
          item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
        )
          .map((x) => x.text)
          .join('')
          .trim();
        const subtitle = (
          item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
        )
          .map((x) => x.text)
          .join('')
          .trim();
        const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const rawImg = thumbs[thumbs.length - 1]?.url || '';
        const imageUrl = rawImg.replace(/=w\d+-h\d+/i, '=w544-h544');
        if (bid && name && !seen.has(bid)) {
          seen.add(bid);
          items.push({ id: bid, name, subtitle: subtitle || 'Artista', imageUrl });
        }
      }
      for (const k of Object.keys(node)) {
        walk(node[k]);
        if (items.length >= 16) return;
      }
    };
    walk(data);

    const payload = { items };
    if (items.length > 0) {
      if (ytArtistSearchCache.size >= 80) {
        const oldest = ytArtistSearchCache.keys().next().value;
        if (oldest) ytArtistSearchCache.delete(oldest);
      }
      ytArtistSearchCache.set(key, { ts: Date.now(), payload });
    }
    res.json(payload);
  } catch {
    res.json({ items: [] });
  }
});

/**
 * GET /api/youtube/artist/:browseId
 * Página de artista de YouTube Music (`YouTube.artist(browseId)` de Lelonio/Square):
 * devuelve las mejores canciones del artista listas para reproducir en Auralis.
 */
app.get('/api/youtube/artist/:browseId', async (req, res) => {
  const browseId = String(req.params.browseId || '').trim();
  const fallbackName = String(req.query.name || '').trim();
  if (!browseId) return res.status(400).json({ error: 'browseId requerido' });

  const cached = ytArtistBrowseCache.get(browseId);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        Origin: 'https://music.youtube.com',
      },
      body: JSON.stringify({
        browseId,
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20250401.01.00',
            hl: 'es',
            gl: 'US',
          },
        },
      }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (!r.ok) return res.json({ tracks: [] });
    const data = await r.json();
    const seen = new Set();
    const tracks = [];

    const walk = (node) => {
      if (!node || typeof node !== 'object' || tracks.length >= 25) return;
      if (node.musicResponsiveListItemRenderer) {
        const item = node.musicResponsiveListItemRenderer;
        const vid =
          item.playlistItemData?.videoId ||
          item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
            ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          '';
        const title = (
          item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
        )
          .map((x) => x.text)
          .join('')
          .trim();
        const subText = (
          item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
        )
          .map((x) => x.text)
          .join('');
        const artist = subText.split('•')[0]?.trim() || fallbackName || 'YouTube Music';
        const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const rawCover = thumbs[thumbs.length - 1]?.url || '';
        const coverUrl = rawCover
          ? rawCover.replace(/=w\d+-h\d+/i, '=w544-h544')
          : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        if (vid && title && !seen.has(vid)) {
          seen.add(vid);
          tracks.push({
            id: `yt_${vid}`,
            youtubeId: vid,
            title,
            artist: fallbackName || artist,
            album: fallbackName || 'YouTube Music',
            duration: 0,
            coverUrl,
            sourceType: 'youtube',
          });
        }
      }
      for (const k of Object.keys(node)) {
        walk(node[k]);
        if (tracks.length >= 25) return;
      }
    };
    walk(data);

    const payload = { tracks };
    if (tracks.length > 0) {
      if (ytArtistBrowseCache.size >= 80) {
        const oldest = ytArtistBrowseCache.keys().next().value;
        if (oldest) ytArtistBrowseCache.delete(oldest);
      }
      ytArtistBrowseCache.set(browseId, { ts: Date.now(), payload });
    }
    res.json(payload);
  } catch {
    res.json({ tracks: [] });
  }
});

const ytAlbumSearchCache = new Map();

/**
 * GET /api/youtube/albums/search?q=<query>
 * Busca álbumes reales en YouTube Music usando `FILTER_ALBUM` de Lelonio/Square
 * (`EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D`), o devuelve estrenos reales si `q` está vacío.
 */
app.get('/api/youtube/albums/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const key = q ? `q:${q.toLowerCase()}` : 'featured';
  const cached = ytAlbumSearchCache.get(key);
  if (cached && Date.now() - cached.ts < 15 * 60 * 1000) {
    return res.json(cached.payload);
  }

  try {
    const items = [];
    const seen = new Set();

    if (!q) {
      const nrData = await ytMusicBrowse('FEmusic_new_releases_albums');
      const walkNr = (node, depth = 0) => {
        if (!node || typeof node !== 'object' || depth > 25 || items.length >= 20) return;
        if (node.musicTwoRowItemRenderer) {
          const r = node.musicTwoRowItemRenderer;
          const bid = r.navigationEndpoint?.browseEndpoint?.browseId || '';
          const title = (r.title?.runs || []).map((x) => x.text).join('').trim();
          const sub = (r.subtitle?.runs || []).map((x) => x.text).join('').trim();
          const thumbs = r.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const rawImg = thumbs[thumbs.length - 1]?.url || '';
          const coverUrl = rawImg.replace(/=w\d+-h\d+/i, '=w544-h544');
          if (bid && title && !seen.has(bid)) {
            seen.add(bid);
            items.push({ id: bid, title, artist: sub || 'YouTube Music', coverUrl });
          }
        }
        for (const k of Object.keys(node)) {
          walkNr(node[k], depth + 1);
          if (items.length >= 20) return;
        }
      };
      walkNr(nrData);
    } else {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const r = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0',
          Origin: 'https://music.youtube.com',
        },
        body: JSON.stringify({
          query: q,
          params: 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D',
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250401.01.00',
              hl: 'es',
              gl: 'US',
            },
          },
        }),
        signal: ctrl.signal,
      }).finally(() => clearTimeout(timer));

      if (r.ok) {
        const data = await r.json();
        const walk = (node, depth = 0) => {
          if (!node || typeof node !== 'object' || depth > 25 || items.length >= 16) return;
          if (node.musicResponsiveListItemRenderer) {
            const item = node.musicResponsiveListItemRenderer;
            const bid = item.navigationEndpoint?.browseEndpoint?.browseId || '';
            const title = (
              item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
            )
              .map((x) => x.text)
              .join('')
              .trim();
            const artist = (
              item.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
            )
              .map((x) => x.text)
              .join('')
              .trim();
            const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
            const rawImg = thumbs[thumbs.length - 1]?.url || '';
            const coverUrl = rawImg.replace(/=w\d+-h\d+/i, '=w544-h544');
            if (bid && title && !seen.has(bid)) {
              seen.add(bid);
              items.push({ id: bid, title, artist: artist || 'Álbum', coverUrl });
            }
          }
          for (const k of Object.keys(node)) {
            walk(node[k], depth + 1);
            if (items.length >= 16) return;
          }
        };
        walk(data);
      }
    }

    const payload = { items };
    if (items.length > 0) {
      if (ytAlbumSearchCache.size >= 80) {
        const oldest = ytAlbumSearchCache.keys().next().value;
        if (oldest) ytAlbumSearchCache.delete(oldest);
      }
      ytAlbumSearchCache.set(key, { ts: Date.now(), payload });
    }
    res.json(payload);
  } catch {
    res.json({ items: [] });
  }
});

// Purga periódica de cachés en memoria (cada 10 min) para mantener bajo consumo de RAM en PC
setInterval(() => {
  const now = Date.now();
  const pruneMap = (map, ttlMs) => {
    for (const [k, v] of map.entries()) {
      if (!v || now - (v.ts || 0) > ttlMs) map.delete(k);
    }
  };
  pruneMap(ytRadioCache, 15 * 60 * 1000);
  pruneMap(ytArtistSearchCache, 15 * 60 * 1000);
  pruneMap(ytArtistBrowseCache, 15 * 60 * 1000);
  pruneMap(ytAlbumSearchCache, 15 * 60 * 1000);
  pruneMap(ytDiscoverCache, 30 * 60 * 1000);
  pruneMap(ytInnerTubeStreamCache, 35 * 60 * 1000);
  pruneLyricsCaches();
  pruneCanvasCaches();
}, 10 * 60 * 1000).unref();

// En modo app de escritorio Electron (o al abrir http://localhost:4000), servir el frontend compilado (dist/)
// desde el mismo origen para que /api/*, Socket.IO, YouTube IFrame y Spotify SDK funcionen sin `Cannot GET /`.
const DIST_DIR = process.env.AURA_DIST_DIR
  ? path.resolve(process.env.AURA_DIST_DIR)
  : path.resolve(__dirname, '..', 'dist');
if (DIST_DIR && fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { maxAge: '1h', index: 'index.html' }));
  app.get(/^\/(?!api\/|socket\.io\/|remote(?:\/|$)).*/, (req, res, next) => {
    if (req.method !== 'GET') return next();
    // Si piden un archivo estático existente dentro de dist/ (incluyendo app.asar en Electron), servirlo directo
    const relPath = decodeURIComponent(req.path || '/').replace(/^\/+/, '');
    if (relPath && !relPath.includes('..')) {
      const candidateFile = path.join(DIST_DIR, relPath);
      if (fs.existsSync(candidateFile) && fs.statSync(candidateFile).isFile()) {
        try {
          return res.type(path.extname(candidateFile)).send(fs.readFileSync(candidateFile));
        } catch {
          /* fallback a index.html */
        }
      }
    }
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      try {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(fs.readFileSync(indexHtml, 'utf8'));
      } catch {
        return res.sendFile(indexHtml);
      }
    }
    return next();
  });
}

// Middleware global de errores de Express 5: evita caídas del proceso en cualquier ruta (incluido /api/spotify/*)
app.use((err, req, res, _next) => {
  console.error(
    `[Auralis Backend] Error no capturado en ${req.method} ${req.originalUrl}:`,
    err?.stack || err
  );
  if (res.headersSent) return;
  if (req.originalUrl && req.originalUrl.startsWith('/api/spotify')) {
    return res.status(200).json({
      connected: false,
      error: err?.message || 'Error interno en el servicio de Spotify',
    });
  }
  return res.status(500).json({ error: err?.message || 'Error interno del servidor' });
});

// Exponer referencia al servidor HTTP para cierre limpio desde el proceso principal de Electron
globalThis.__auraDesktopServer = server;

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.warn(`[Auralis Backend] El puerto ${PORT} ya está en uso. Reutiliza la instancia activa o define PORT.`);
    return;
  }
  console.error('[Auralis Backend] HTTP server error:', err?.stack || err);
});

// Start Server (dual-stack en Windows/macOS/Linux para responder tanto a http://localhost:<PORT> como a 127.0.0.1:<PORT>)
if (!server.listening) {
  server.listen(PORT, () => {
    console.log(`[Auralis Backend] Servidor seguro corriendo en http://localhost:${PORT}`);
    console.log(`[Auralis Backend] Socket.io listo para telemetría y métricas en tiempo real.`);
  });
}
