'use strict';

/**
 * electron/main.cjs — Proceso principal de Aura3D Desktop.
 *
 * Características clave:
 * - Single-Instance Lock + deep links (`aura3d://`) y apertura directa de archivos de audio.
 * - Arranque embebido del servidor Express/Socket.IO (`server/index.js`) en un puerto libre
 *   con `AURA_DATA_DIR` y `AURA_CACHE_DIR` en `app.getPath('userData')` (sobrevive actualizaciones).
 * - Actualizaciones automáticas diferenciales OTA (`electron-updater` + GitHub Releases).
 * - System Tray (bandeja del sistema) + minimizar a bandeja sin cortar el audio.
 * - Teclas multimedia globales (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`, `MediaStop`).
 * - Suspensión de GPU/animaciones notificada al renderizador cuando se minimiza u oculta.
 * - Recuperación automática ante crash del proceso renderizador y guardado de geometría de ventana.
 */

const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  globalShortcut,
  nativeImage,
  safeStorage,
  session,
  shell,
} = require('electron');

const { scanMusicFolders } = require('./localFolderScanner.cjs');
const { createDiscordRpcManager } = require('./discordRpc.cjs');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  // En desarrollo sin electron-updater instalado, degrada limpiamente sin fallar
  autoUpdater = null;
}

const IS_DEV = !app.isPackaged;
const PROTOCOL = 'aura3d';

let mainWindow = null;
let tray = null;
let backendReady = false;
let backendPort = 4000;
let isQuitting = false;
let playbackState = { isPlaying: false, title: 'Aura3D Studio', artist: '' };
const discordRpc = createDiscordRpcManager();

function logDesktopError(tag, err) {
  const message = err instanceof Error ? err.stack || err.message : String(err);
  console.error(`[Aura3D Desktop][${tag}]`, message);
  try {
    const logPath = path.join(app.getPath('userData'), 'desktop-error.log');
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] [${tag}] ${message}\n`, 'utf8');
  } catch {
    /* ignorar */
  }
}

process.on('uncaughtException', (err) => logDesktopError('uncaughtException', err));
process.on('unhandledRejection', (err) => logDesktopError('unhandledRejection', err));

// ── Single-Instance Lock ─────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.setAsDefaultProtocolClient(PROTOCOL);

// Optimizaciones Chromium para WebGL 2 + Liquid Glass + tope estricto de RAM (512 MB V8)
// Nota: no usamos `enable-zero-copy` porque rompe el decodificador de video HTML5 en varias GPUs Windows.
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let cleanChromeUserAgent = '';

function configureDesktopSession() {
  const ses = session.defaultSession;
  if (!ses) return;

  // Quitar tokens `Electron/...` y `Aura3D Studio/...` del User-Agent para que YouTube Embed
  // sirva DASH VP9/Opus nativo y no rechace la reproducción con "no admite reproducir videos".
  cleanChromeUserAgent = ses
    .getUserAgent()
    .replace(/\s*Electron\/\S+/gi, '')
    .replace(/\s*Aura3D[\s-]*Studio\/\S+/gi, '')
    .replace(/\s*aura3d-studio\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  ses.setUserAgent(cleanChromeUserAgent);

  // Garantizar User-Agent estándar Chrome + Referer válido en YouTube Embed / Googlevideo (evita Error 153 y 403)
  ses.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://*.youtube.com/*',
        'https://*.youtube-nocookie.com/*',
        'https://*.googlevideo.com/*',
        'https://*.ytimg.com/*',
      ],
    },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      headers['User-Agent'] = cleanChromeUserAgent;

      const url = details.url || '';
      const existingRef = headers.Referer || headers.referer || '';
      if (/googlevideo\.com|youtube\.com\/youtubei\//i.test(url)) {
        headers.Referer = 'https://www.youtube.com/';
        headers.Origin = 'https://www.youtube.com';
      } else if (/youtube(?:-nocookie)?\.com\/embed\//i.test(url)) {
        if (!existingRef || existingRef.startsWith('file://')) {
          headers.Referer = `http://localhost:${backendPort}/`;
        }
      }
      callback({ requestHeaders: headers });
    }
  );

  // Conceder permisos multimedia necesarios para YouTube IFrame, Spotify Web Playback SDK y micrófono
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = new Set([
      'media',
      'mediaKeySystem',
      'fullscreen',
      'clipboard-read',
      'clipboard-sanitized-write',
      'notifications',
    ]);
    callback(allowed.has(permission));
  });
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      width: Math.max(960, Number(parsed.width) || 1320),
      height: Math.max(640, Number(parsed.height) || 840),
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return { width: 1320, height: 840, isMaximized: false };
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getWindowStatePath(),
      JSON.stringify({ ...bounds, isMaximized }, null, 2),
      'utf8'
    );
  } catch {
    /* ignorar */
  }
}

function findAvailablePort(preferred = 4000) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 4000;
        fallback.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      srv.close(() => resolve(preferred));
    });
  });
}

function ensureDesktopJwtSecret(dataDir) {
  const secretFile = path.join(dataDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

function waitForBackendReady(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      sock.once('connect', () => {
        sock.destroy();
        resolve(true);
      });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() >= deadline) {
          resolve(false);
        } else {
          setTimeout(attempt, 100);
        }
      });
    };
    attempt();
  });
}

async function startEmbeddedBackend() {
  if (IS_DEV && process.env.AURA_EXTERNAL_BACKEND === '1') {
    backendPort = Number(process.env.PORT) || 4000;
    backendReady = true;
    return;
  }

  backendPort = await findAvailablePort(4000);
  const appPath = app.getAppPath();
  const serverEntry = path.join(appPath, 'server', 'index.js');
  if (!fs.existsSync(serverEntry)) {
    console.warn('[Aura3D Desktop] server/index.js no encontrado en:', serverEntry);
    backendReady = false;
    return;
  }

  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const cacheDir = path.join(userData, 'cache');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  // Ejecutar Express/Socket.IO in-process dentro del proceso principal de Electron:
  // evita `child_process.fork` sobre `app.asar` (causa de ENOENT en Windows), ahorra ~80 MB de RAM
  // y arranca el backend local en milisegundos con soporte completo de ASAR.
  process.env.PORT = String(backendPort);
  process.env.NODE_ENV = IS_DEV ? 'development' : 'production';
  process.env.AURA_DESKTOP_APP = '1';
  process.env.AURA_DATA_DIR = dataDir;
  process.env.AURA_CACHE_DIR = cacheDir;
  process.env.AURA_DIST_DIR = path.join(appPath, 'dist');
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = ensureDesktopJwtSecret(dataDir);
  }

  try {
    await import(pathToFileURL(serverEntry).href);
    backendReady = await waitForBackendReady(backendPort, 8000);
    if (!backendReady) {
      logDesktopError('backend-timeout', `El backend local no respondió en 127.0.0.1:${backendPort}`);
    }
  } catch (err) {
    backendReady = false;
    logDesktopError('backend-import', err);
  }
}

function stopEmbeddedBackend() {
  const srv = globalThis.__auraDesktopServer;
  if (srv && typeof srv.close === 'function') {
    try {
      srv.close();
    } catch {
      /* ignorar */
    }
  }
  globalThis.__auraDesktopServer = null;
  backendReady = false;
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send(channel, payload);
  }
}

function refreshTrayMenu() {
  if (!tray) return;
  const labelTrack = playbackState.title
    ? `${playbackState.title}${playbackState.artist ? ` — ${playbackState.artist}` : ''}`
    : 'Aura3D Studio';

  const menu = Menu.buildFromTemplate([
    { label: labelTrack.slice(0, 48), enabled: false },
    { type: 'separator' },
    {
      label: playbackState.isPlaying ? 'Pausar' : 'Reproducir',
      click: () => sendToRenderer('aura:media-command', 'play-pause'),
    },
    {
      label: 'Siguiente canción',
      click: () => sendToRenderer('aura:media-command', 'next'),
    },
    {
      label: 'Canción anterior',
      click: () => sendToRenderer('aura:media-command', 'previous'),
    },
    { type: 'separator' },
    {
      label: 'Abrir Aura3D',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: 'Buscar actualizaciones',
      click: () => {
        if (autoUpdater) void autoUpdater.checkForUpdates().catch(() => {});
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Salir de Aura3D',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(labelTrack);
}

function createTray() {
  const iconCandidates = [
    path.join(app.getAppPath(), 'public', 'icon-192.png'),
    path.join(app.getAppPath(), 'dist', 'icon-192.png'),
  ];
  const iconPath = iconCandidates.find((p) => fs.existsSync(p));
  const icon = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon.isEmpty() ? icon : icon.resize({ width: 16, height: 16 }));
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  refreshTrayMenu();
}

let lastUpdaterEvent = null;

function emitUpdaterEvent(payload) {
  lastUpdaterEvent = payload;
  sendToRenderer('aura:updater-event', payload);
}

async function checkGithubReleaseFallback() {
  try {
    const res = await fetch('https://api.github.com/repos/WilderSantamaria18/Aura3d/releases/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Aura3D-Studio' },
    });
    if (!res.ok) {
      emitUpdaterEvent({ type: 'not-available', version: app.getVersion() });
      return;
    }
    const data = await res.json();
    const latest = String(data?.tag_name || '').replace(/^v/i, '').trim();
    const current = app.getVersion();
    const parse = (s) => s.split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
    const a = parse(latest);
    const b = parse(current);
    let newer = false;
    for (let i = 0; i < 3; i++) {
      if ((a[i] || 0) !== (b[i] || 0)) {
        newer = (a[i] || 0) > (b[i] || 0);
        break;
      }
    }
    if (latest && newer) {
      const exeAsset = Array.isArray(data?.assets)
        ? data.assets.find((x) => /\.exe$/i.test(x?.name || ''))
        : null;
      emitUpdaterEvent({
        type: 'available',
        version: latest,
        notes: String(data?.body || '').trim(),
        sizeBytes: Number(exeAsset?.size || 0),
        downloadUrl: exeAsset?.browser_download_url || data?.html_url || `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${latest}`,
      });
    } else {
      emitUpdaterEvent({ type: 'not-available', version: current });
    }
  } catch (err) {
    emitUpdaterEvent({
      type: 'error',
      message: err?.message || 'No se pudo consultar GitHub Releases.',
    });
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    emitUpdaterEvent({ type: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    const notes =
      typeof info.releaseNotes === 'string'
        ? info.releaseNotes
        : Array.isArray(info.releaseNotes)
          ? info.releaseNotes.map((n) => n.note || '').join('\n')
          : '';
    emitUpdaterEvent({
      type: 'available',
      version: info.version,
      notes,
      sizeBytes: info.files?.[0]?.size || 0,
      downloadUrl: `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${info.version}`,
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    emitUpdaterEvent({
      type: 'not-available',
      version: info?.version || app.getVersion(),
    });
  });
  autoUpdater.on('download-progress', (prog) => {
    emitUpdaterEvent({
      type: 'progress',
      percent: prog.percent,
      bytesPerSecond: prog.bytesPerSecond,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    emitUpdaterEvent({
      type: 'downloaded',
      version: info.version,
      downloadUrl: `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${info.version}`,
    });
  });
  autoUpdater.on('error', (err) => {
    emitUpdaterEvent({
      type: 'error',
      message: err?.message || 'Error en el actualizador automático.',
    });
  });

  // Comprobación discreta 8 s después del arranque en builds empaquetados
  if (!IS_DEV) {
    setTimeout(() => {
      void autoUpdater.checkForUpdates().catch(() => {});
    }, 8000);
  }
}

function registerGlobalMediaKeys() {
  const bindings = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'previous'],
    ['MediaStop', 'stop'],
  ];
  for (const [accelerator, cmd] of bindings) {
    try {
      globalShortcut.register(accelerator, () => sendToRenderer('aura:media-command', cmd));
    } catch {
      /* otro programa reservó la tecla */
    }
  }
}

function createMainWindow() {
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#05070e',
    show: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // Mantiene el audio fluido cuando está minimizada en bandeja
      additionalArguments: [
        `--aura-backend-url=http://localhost:${backendPort}`,
        `--aura-app-version=${app.getVersion()}`,
      ],
    },
  });

  if (cleanChromeUserAgent) {
    mainWindow.webContents.setUserAgent(cleanChromeUserAgent);
  }

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Reenviar último estado del actualizador cuando el renderer termine de montar
  mainWindow.webContents.on('did-finish-load', () => {
    if (lastUpdaterEvent) {
      setTimeout(() => {
        if (lastUpdaterEvent) sendToRenderer('aura:updater-event', lastUpdaterEvent);
      }, 600);
    }
  });

  // Notificar visibilidad al renderer para activar suspensión GPU ~0% cuando está oculta
  mainWindow.on('minimize', () => sendToRenderer('aura:window-visibility', false));
  mainWindow.on('hide', () => sendToRenderer('aura:window-visibility', false));
  mainWindow.on('restore', () => sendToRenderer('aura:window-visibility', true));
  mainWindow.on('show', () => sendToRenderer('aura:window-visibility', true));

  // Minimizar a bandeja al cerrar mientras suena música (cierre real desde bandeja o Salir)
  mainWindow.on('close', (e) => {
    saveWindowState(mainWindow);
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
      sendToRenderer('aura:window-visibility', false);
    }
  });

  // Recuperación automática ante crash del renderizador/GPU
  mainWindow.webContents.on('render-process-gone', (_ev, details) => {
    console.warn('[Aura3D Desktop] Renderer gone:', details.reason);
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => mainWindow?.reload(), 800);
    }
  });

  // Enlaces externos abren en el navegador del sistema
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (IS_DEV) {
    const devUrl = process.env.AURA_DEV_URL || 'http://localhost:5173';
    void mainWindow.loadURL(devUrl);
  } else if (backendReady) {
    // Cargar desde `http://localhost:<puerto>` (contexto seguro reconocido por Chromium, YouTube Embed y Spotify SDK)
    void mainWindow.loadURL(`http://localhost:${backendPort}`);
  } else {
    const distIndex = path.join(app.getAppPath(), 'dist', 'index.html');
    void mainWindow.loadFile(distIndex);
  }
}

function registerIpcHandlers() {
  ipcMain.on('aura:window-minimize', () => mainWindow?.minimize());
  ipcMain.on('aura:window-toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('aura:window-close', () => mainWindow?.close());
  ipcMain.handle('aura:window-is-maximized', () => Boolean(mainWindow?.isMaximized()));

  ipcMain.handle('aura:updater-check', async (_ev, channel) => {
    if (!autoUpdater || IS_DEV) {
      await checkGithubReleaseFallback();
      return;
    }
    if (channel === 'beta' || channel === 'stable') {
      autoUpdater.allowPrerelease = channel === 'beta';
    }
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      logDesktopError('updater-check', err);
      await checkGithubReleaseFallback();
    }
  });

  ipcMain.handle('aura:updater-download', async () => {
    if (!autoUpdater || IS_DEV) {
      const targetUrl =
        lastUpdaterEvent?.downloadUrl || 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
      await shell.openExternal(targetUrl);
      emitUpdaterEvent({
        type: 'available',
        version: lastUpdaterEvent?.version || '',
        notes: lastUpdaterEvent?.notes || '',
        sizeBytes: lastUpdaterEvent?.sizeBytes || 0,
        downloadUrl: targetUrl,
      });
      return;
    }
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      logDesktopError('updater-download', err);
      emitUpdaterEvent({
        type: 'error',
        message: err?.message || 'No se pudo descargar la actualización automáticamente. Usa el enlace manual.',
      });
    }
  });

  ipcMain.handle('aura:updater-install', async () => {
    if (!autoUpdater) return;
    isQuitting = true;
    try {
      globalShortcut.unregisterAll();
      discordRpc.destroy();
      stopEmbeddedBackend();
      if (tray) {
        tray.destroy();
        tray = null;
      }
    } catch {
      /* ignorar */
    }
    setImmediate(() => {
      autoUpdater.quitAndInstall(false, true);
    });
  });

  ipcMain.handle('aura:updater-set-channel', async (_ev, channel) => {
    if (!autoUpdater) return;
    autoUpdater.allowPrerelease = channel === 'beta';
  });

  ipcMain.on('aura:playback-state', (_ev, nextState) => {
    if (!nextState || typeof nextState !== 'object') return;
    playbackState = {
      isPlaying: Boolean(nextState.isPlaying),
      title: typeof nextState.title === 'string' ? nextState.title : 'Aura3D Studio',
      artist: typeof nextState.artist === 'string' ? nextState.artist : '',
    };
    refreshTrayMenu();
    discordRpc.updatePresence(nextState);
  });

  ipcMain.handle('aura:local-pick-folders', async () => {
    const res = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Seleccionar carpetas de música',
      properties: ['openDirectory', 'multiSelections'],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('aura:local-scan-folders', async (_ev, folders) => {
    if (!Array.isArray(folders)) return [];
    return scanMusicFolders(folders);
  });

  ipcMain.handle('aura:discord-set-enabled', async (_ev, enabled) => {
    discordRpc.setEnabled(Boolean(enabled));
  });

  // Abrir OAuth (Google / Spotify) en el navegador del sistema (Chrome/Edge) — requerido por Google
  ipcMain.handle('aura:auth-open-external', async (_ev, rawUrl) => {
    if (typeof rawUrl !== 'string' || !/^https:\/\//i.test(rawUrl)) return false;
    await shell.openExternal(rawUrl);
    return true;
  });

  // Bóveda cifrada nativa del SO (Windows DPAPI / macOS Keychain) para tokens OAuth
  const getVaultFile = (key) => {
    const safeKey = String(key || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!safeKey) return null;
    const dir = path.join(app.getPath('userData'), 'vault');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `${safeKey}.bin`);
  };

  ipcMain.handle('aura:vault-set', async (_ev, key, value) => {
    const file = getVaultFile(key);
    if (!file || typeof value !== 'string') return false;
    try {
      const data = safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(value)
        : Buffer.from(value, 'utf8');
      fs.writeFileSync(file, data);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('aura:vault-get', async (_ev, key) => {
    const file = getVaultFile(key);
    if (!file || !fs.existsSync(file)) return null;
    try {
      const buf = fs.readFileSync(file);
      return safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(buf)
        : buf.toString('utf8');
    } catch {
      return null;
    }
  });

  ipcMain.handle('aura:vault-delete', async (_ev, key) => {
    const file = getVaultFile(key);
    if (!file) return false;
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  });
}

app.on('second-instance', (_ev, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
  const deepUrl = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  if (deepUrl) sendToRenderer('aura:deep-link', deepUrl);
  const audioFiles = argv.filter((arg) => /\.(?:mp3|flac|wav|m4a|ogg|aac)$/i.test(arg));
  if (audioFiles.length > 0) sendToRenderer('aura:open-files', audioFiles);
});

app.on('open-url', (ev, url) => {
  ev.preventDefault();
  sendToRenderer('aura:deep-link', url);
});

app.whenReady().then(async () => {
  await startEmbeddedBackend();
  configureDesktopSession();
  registerIpcHandlers();
  createMainWindow();
  createTray();
  registerGlobalMediaKeys();
  setupAutoUpdater();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  discordRpc.destroy();
  stopEmbeddedBackend();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !tray) {
    app.quit();
  }
});
