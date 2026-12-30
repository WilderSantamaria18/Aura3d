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
const http = require('node:http');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createLibrespotManager } = require('./librespotManager.cjs');
const {
  app,
  components,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  globalShortcut,
  nativeImage,
  powerSaveBlocker,
  safeStorage,
  screen,
  session,
  shell,
} = require('electron');

const { scanMusicFolders } = require('./localFolderScanner.cjs');
const { createDiscordRpcManager } = require('./discordRpc.cjs');
const { fetchCoverDataUrl, clearCoverCache } = require('./coverFetch.cjs');
const { createThumbarController } = require('./thumbar.cjs');
const { isTrustedIpcEvent, confineWindowNavigation } = require('./ipcGuard.cjs');
const { resolveWindowIconPath, trimProcessWorkingSet } = require('./memoryTrim.cjs');
const { runVersionChangeCacheCleanup, clearSessionCacheSafely } = require('./cacheCleaner.cjs');
const { createSecureVault } = require('./secureVault.cjs');

let desktopVault = null;
function getDesktopVault() {
  if (!desktopVault) {
    desktopVault = createSecureVault({
      userDataDir: app.getPath('userData'),
      safeStorage,
    });
  }
  return desktopVault;
}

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
let miniIslandWindow = null;
let tray = null;
let backendReady = false;
let backendPort = 4000;
let currentZoomFactor = 1.0;
let isQuitting = false;
let playbackState = {
  isPlaying: false,
  title: 'Auralis Studio',
  artist: '',
  album: '',
  coverUrl: '',
  currentTime: 0,
  duration: 0,
  primaryColor: '#7dd3fc',
  secondaryColor: '#a855f7',
  accentColor: '#38bdf8',
  glowColor: 'rgba(125, 211, 252, 0.32)',
  activeLyric: '',
};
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

if (process.platform === 'win32') {
  // Registra la identidad oficial de Aura3D en Windows Shell / SMTC (control multimedia del SO)
  app.setAppUserModelId('com.auralis.aura3d');
}

app.setAsDefaultProtocolClient(PROTOCOL);

// Optimizaciones Chromium para WebGL 2 + Liquid Glass + perfil mínimo de RAM + Windows SMTC + Linux X11/Wayland
// Nota: no usamos `enable-zero-copy` porque rompe el decodificador de video HTML5 en varias GPUs Windows.
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('process-per-site');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=160 --optimize-for-size');
app.commandLine.appendSwitch('disk-cache-size', '20971520');
app.commandLine.appendSwitch('media-cache-size', '16777216');
app.commandLine.appendSwitch('gpu-rasterization-msaa-sample-count', '0');
app.commandLine.appendSwitch('renderer-process-limit', '2');
app.commandLine.appendSwitch(
  'disable-features',
  'Autofill,Translate,SpareRendererForSitePerProcess,MediaRouter,OptimizationHints,BackForwardCache,Prerender2'
);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-transparent-visuals');
  app.commandLine.appendSwitch('class', 'aura3d-studio');
}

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
        'https://*.spotify.com/*',
        'https://*.scdn.co/*',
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
          headers.Referer = `http://127.0.0.1:${backendPort}/`;
        }
        if (!headers.Origin && !headers.origin) {
          headers.Origin = `http://127.0.0.1:${backendPort}`;
        }
      }
      callback({ requestHeaders: headers });
    }
  );

  // Conceder permisos multimedia y EME/Widevine CDM necesarios para YouTube IFrame,
  // Spotify Web Playback SDK ("Aura Studio" Spotify Connect nativo con Castlabs ECS) y micrófono.
  const allowedPermissions = new Set([
    'media',
    'mediaKeySystem',
    'protected-media-identifier',
    'fullscreen',
    'clipboard-read',
    'clipboard-sanitized-write',
    'notifications',
  ]);
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });
  if (typeof ses.setPermissionCheckHandler === 'function') {
    ses.setPermissionCheckHandler((_webContents, permission) => {
      return allowedPermissions.has(permission);
    });
  }
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    const savedZoom = Number(parsed.zoomFactor);
    return {
      width: Math.max(960, Number(parsed.width) || 1320),
      height: Math.max(640, Number(parsed.height) || 840),
      x: typeof parsed.x === 'number' ? parsed.x : undefined,
      y: typeof parsed.y === 'number' ? parsed.y : undefined,
      isMaximized: Boolean(parsed.isMaximized),
      zoomFactor:
        Number.isFinite(savedZoom) && savedZoom >= 0.65 && savedZoom <= 1.6 ? savedZoom : 1.0,
    };
  } catch {
    return { width: 1320, height: 840, isMaximized: false, zoomFactor: 1.0 };
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const isMaximized = win.isMaximized();
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      getWindowStatePath(),
      JSON.stringify({ ...bounds, isMaximized, zoomFactor: currentZoomFactor }, null, 2),
      'utf8'
    );
  } catch {
    /* ignorar */
  }
}

function applyWindowZoom(actionOrFactor) {
  let next = currentZoomFactor;
  if (actionOrFactor === 'in') next = currentZoomFactor + 0.1;
  else if (actionOrFactor === 'out') next = currentZoomFactor - 0.1;
  else if (actionOrFactor === 'reset') next = 1.0;
  else if (typeof actionOrFactor === 'number' && Number.isFinite(actionOrFactor)) {
    next = actionOrFactor;
  }
  currentZoomFactor = Math.round(Math.max(0.65, Math.min(1.6, next)) * 100) / 100;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(currentZoomFactor);
    saveWindowState(mainWindow);
  }
  return currentZoomFactor;
}

function canBindPort(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    // Probar el mismo bind dual-stack (`::` / `0.0.0.0`) que usa `server/index.js` (`server.listen(PORT)`),
    // evitando falsos positivos en Windows cuando otro proceso (p. ej. node.exe dev) ocupa `:::4000`.
    srv.listen(port, () => {
      srv.close(() => resolve(true));
    });
  });
}

async function findAvailablePort(preferred = 4000) {
  for (let p = preferred; p < preferred + 10; p += 1) {
    if (await canBindPort(p)) return p;
  }
  return new Promise((resolve) => {
    const fallback = net.createServer();
    fallback.unref();
    fallback.listen(0, () => {
      const addr = fallback.address();
      const port = typeof addr === 'object' && addr ? addr.port : preferred + 10;
      fallback.close(() => resolve(port));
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

function checkBackendHealth(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/health',
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.once('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.once('error', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function waitForBackendReady(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = async () => {
      const healthy = await checkBackendHealth(port, 1200);
      if (healthy) {
        resolve(true);
        return;
      }
      if (Date.now() >= deadline) {
        resolve(false);
        return;
      }
      setTimeout(attempt, 150);
    };
    void attempt();
  });
}

async function startEmbeddedBackend() {
  if (IS_DEV && process.env.AURA_EXTERNAL_BACKEND === '1') {
    backendPort = Number(process.env.PORT) || 4000;
    backendReady = await waitForBackendReady(backendPort, 6000);
    return;
  }

  // Si ya hay un backend Aura saludable escuchando en :4000 (p. ej. `npm run dev` / `npm run server`),
  // reutilizarlo para evitar conflictos EADDRINUSE o puertos desfasados (:4001 vs :4000).
  if (await checkBackendHealth(4000, 1000)) {
    backendPort = 4000;
    backendReady = true;
    console.log('[Aura3D Desktop] Reutilizando backend local activo en http://127.0.0.1:4000');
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

  // Puente DPAPI/Keychain/Keyring con fallback AES-256-GCM en Linux minimalista sin llavero.
  globalThis.__auraSafeStorage = getDesktopVault().asSafeStorageBridge();

  try {
    await import(pathToFileURL(serverEntry).href);
    backendReady = await waitForBackendReady(backendPort, 15000);
    if (!backendReady) {
      logDesktopError('backend-timeout', `El backend local no respondió en http://127.0.0.1:${backendPort}/api/health`);
    }
  } catch (err) {
    backendReady = false;
    logDesktopError('backend-import', err);
  }
}

function stopEmbeddedBackend() {
  const srv = globalThis.__auraDesktopServer;
  if (srv) {
    try {
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
      if (typeof srv.close === 'function') srv.close();
    } catch {
      /* ignorar */
    }
  }
  globalThis.__auraDesktopServer = null;
  backendReady = false;
}

const thumbarController = createThumbarController({
  getWindow: () => mainWindow,
  sendCommand: (cmd) => sendToRenderer('aura:media-command', cmd),
  nativeImage,
});

function updateWindowsTaskbarIntegration(forceThumbar = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  // 1. Título dinámico de ventana (visible en barra de tareas, Alt-Tab y capturas del sistema)
  const hasTrack = Boolean(
    playbackState.title &&
    playbackState.title !== 'Aura3D Studio' &&
    playbackState.title !== 'Auralis Studio'
  );
  const nextTitle = hasTrack
    ? `${playbackState.title}${playbackState.artist ? ` — ${playbackState.artist}` : ''} · Auralis Studio`
    : 'Auralis Studio';
  if (mainWindow.getTitle() !== nextTitle) {
    mainWindow.setTitle(nextTitle);
  }

  // 2. Barra de progreso nativa en el ícono de Windows (o Linux/macOS compatible)
  if (hasTrack && playbackState.duration > 0) {
    const ratio = Math.max(0.01, Math.min(1, playbackState.currentTime / playbackState.duration));
    if (process.platform === 'win32') {
      mainWindow.setProgressBar(ratio, { mode: playbackState.isPlaying ? 'normal' : 'paused' });
    } else {
      mainWindow.setProgressBar(ratio);
    }
  } else {
    mainWindow.setProgressBar(-1);
  }

  // 3. Botones multimedia nativos en la vista previa de la barra de tareas de Windows (supersampling 4x, memoizado)
  if (process.platform === 'win32') {
    if (forceThumbar) {
      thumbarController.update(hasTrack, playbackState.isPlaying);
      thumbarController.refresh();
    } else {
      thumbarController.update(hasTrack, playbackState.isPlaying);
    }
  }
}

let miniIslandConfig = {
  enabled: true,
  preset: 'minimal',
  position: 'bottom-right',
};
let miniIslandPreviewTimer = null;

function getMiniIslandDimensions(_preset) {
  // Diseño único cuadrado minimalista estilo Apple Music (224×224 con margen de sombra y bordes redondos)
  return { width: 224, height: 224 };
}

let miniIslandDestroyTimer = null;
let lastTaskbarUpdateMs = 0;

function cancelMiniIslandDestroy() {
  if (miniIslandDestroyTimer) {
    clearTimeout(miniIslandDestroyTimer);
    miniIslandDestroyTimer = null;
  }
}

function pushMiniIslandState(force = false) {
  if (
    miniIslandWindow &&
    !miniIslandWindow.isDestroyed() &&
    miniIslandWindow.webContents &&
    (force || miniIslandWindow.isVisible())
  ) {
    miniIslandWindow.webContents.send('aura:island-state', {
      ...playbackState,
      preset: miniIslandConfig.preset,
    });
  }
}

function positionMiniIsland(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const { workArea } = screen.getPrimaryDisplay();
    const { width, height } = getMiniIslandDimensions(miniIslandConfig.preset);
    let x = Math.round(workArea.x + (workArea.width - width) / 2);
    let y = Math.round(workArea.y + 6);
    if (miniIslandConfig.position === 'bottom-center') {
      y = Math.round(workArea.y + workArea.height - height - 10);
    } else if (miniIslandConfig.position === 'bottom-right') {
      x = Math.round(workArea.x + workArea.width - width - 14);
      y = Math.round(workArea.y + workArea.height - height - 12);
    }
    win.setBounds({ x, y, width, height });
  } catch {
    /* ignorar */
  }
}

function showMiniIsland(forcePreview = false) {
  cancelMiniIslandDestroy();
  if (isQuitting) return;
  if (!forcePreview && miniIslandConfig.enabled === false) return;
  const dims = getMiniIslandDimensions(miniIslandConfig.preset);
  if (!miniIslandWindow || miniIslandWindow.isDestroyed()) {
    miniIslandWindow = new BrowserWindow({
      width: dims.width,
      height: dims.height,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true, // Requerido en Windows 10/11 para que los clics en botones respondan siempre
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'miniIslandPreload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    miniIslandWindow.setAlwaysOnTop(true, 'screen-saver');
    miniIslandWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    positionMiniIsland(miniIslandWindow);

    miniIslandWindow.webContents.on('did-finish-load', () => {
      pushMiniIslandState(true);
      if (!isQuitting && (forcePreview || (mainWindow && !mainWindow.isDestroyed() && mainWindow.isMinimized()))) {
        miniIslandWindow?.showInactive();
      }
    });

    const islandHtml = path.join(__dirname, 'miniIsland.html');
    void miniIslandWindow.loadFile(islandHtml);
    return;
  }

  positionMiniIsland(miniIslandWindow);
  pushMiniIslandState(true);
  miniIslandWindow.showInactive();
}

function hideMiniIsland() {
  if (miniIslandWindow && !miniIslandWindow.isDestroyed() && miniIslandWindow.isVisible()) {
    miniIslandWindow.hide();
  }
  // Destruir la segunda ventana Chromium tras 6 s oculta (libera ~45-75 MB de RAM rápido)
  cancelMiniIslandDestroy();
  if (miniIslandWindow && !miniIslandWindow.isDestroyed()) {
    miniIslandDestroyTimer = setTimeout(() => {
      miniIslandDestroyTimer = null;
      if (miniIslandWindow && !miniIslandWindow.isDestroyed() && !miniIslandWindow.isVisible()) {
        destroyMiniIsland();
      }
    }, 6000);
    miniIslandDestroyTimer.unref?.();
  }
}

function destroyMiniIsland() {
  if (miniIslandWindow && !miniIslandWindow.isDestroyed()) {
    try {
      miniIslandWindow.destroy();
    } catch {
      /* ignorar */
    }
  }
  miniIslandWindow = null;
}

let powerSaveBlockerId = null;
let librespotManager = null;

function updatePowerSaveBlocker(playing) {
  try {
    if (playing && powerSaveBlockerId === null) {
      powerSaveBlockerId = powerSaveBlocker.start('prevent-app-suspension');
    } else if (!playing && powerSaveBlockerId !== null) {
      if (powerSaveBlocker.isStarted(powerSaveBlockerId)) {
        powerSaveBlocker.stop(powerSaveBlockerId);
      }
      powerSaveBlockerId = null;
    }
  } catch {
    powerSaveBlockerId = null;
  }
}

function cleanupAndQuitResources() {
  isQuitting = true;
  updatePowerSaveBlocker(false);
  try {
    librespotManager?.stop();
  } catch {
    /* ignorar */
  }
  destroyMiniIsland();
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignorar */
  }
  try {
    discordRpc.destroy();
  } catch {
    /* ignorar */
  }
  try {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  } catch {
    /* ignorar */
  }
  stopEmbeddedBackend();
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
        if (autoUpdater) void autoUpdater.checkForUpdates().catch(() => { });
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
  try {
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
  } catch (err) {
    // En entornos Linux sin bandeja/AppIndicator, continuar normalmente sin bloquear el arranque
    logDesktopError('tray-init', err);
    tray = null;
  }
}

let lastUpdaterEvent = null;
let isElectronUpdaterChecking = false;

function emitUpdaterEvent(payload) {
  lastUpdaterEvent = payload;
  sendToRenderer('aura:updater-event', payload);
}

function canUseNativeAutoUpdater() {
  if (!autoUpdater || IS_DEV) return false;
  // En Linux, electron-updater solo soporta auto-actualización en AppImage (no en paquetes .deb instalados en /opt)
  if (process.platform === 'linux' && !process.env.APPIMAGE) return false;
  return true;
}

function selectPlatformAssetsForMain(assets) {
  const list = Array.isArray(assets) ? assets : [];
  if (process.platform === 'linux') {
    const appImage = list.find((x) => /\.AppImage$/i.test(x?.name || '') && !/\.blockmap$/i.test(x?.name || ''));
    const deb = list.find((x) => /\.deb$/i.test(x?.name || ''));
    const isAppImage = Boolean(process.env.APPIMAGE);
    const primary = isAppImage ? appImage || deb : deb || appImage;
    const alternate = primary === appImage ? deb : appImage;
    return {
      primary: primary || null,
      alternate: alternate && alternate !== primary ? alternate : null,
      alternateLabel: alternate && alternate !== primary ? (/\.deb$/i.test(alternate.name || '') ? '.deb' : 'AppImage') : null,
    };
  }
  if (process.platform === 'darwin') {
    const dmg = list.find((x) => /\.dmg$/i.test(x?.name || '') && !/\.blockmap$/i.test(x?.name || ''));
    const macZip = list.find((x) => /mac|darwin/i.test(x?.name || '') && /\.zip$/i.test(x?.name || ''));
    return { primary: dmg || macZip || null, alternate: null, alternateLabel: null };
  }
  // Windows: únicamente .exe (o -win-*.zip), jamás .AppImage ni .deb
  const exe = list.find((x) => /\.exe$/i.test(x?.name || '') && !/\.blockmap$/i.test(x?.name || ''));
  const winZip = list.find((x) => /win/i.test(x?.name || '') && /\.zip$/i.test(x?.name || ''));
  return {
    primary: exe || winZip || null,
    alternate: exe && winZip ? winZip : null,
    alternateLabel: exe && winZip ? '.zip' : null,
  };
}

async function checkGithubReleaseFallback(channel = 'stable') {
  try {
    const isBeta = channel === 'beta';
    const listRes = await fetch(
      'https://api.github.com/repos/WilderSantamaria18/Aura3d/releases?per_page=10',
      {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Aura3D-Studio' },
      }
    );
    if (!listRes.ok) {
      emitUpdaterEvent({ type: 'not-available', version: app.getVersion() });
      return;
    }
    const rawList = await listRes.json();
    const eligible = Array.isArray(rawList)
      ? rawList.filter((r) => !r.draft && (isBeta || !r.prerelease))
      : [];

    // Elegir ÚNICAMENTE el release más reciente que incluya el binario real para este sistema operativo
    let data = null;
    let picked = { primary: null, alternate: null, alternateLabel: null };
    for (const rel of eligible) {
      const candidate = selectPlatformAssetsForMain(rel?.assets);
      if (candidate.primary) {
        data = rel;
        picked = candidate;
        break;
      }
    }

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
    if (data && latest && newer && picked.primary) {
      emitUpdaterEvent({
        type: 'available',
        version: latest,
        notes: String(data?.body || '').trim(),
        sizeBytes: Number(picked.primary?.size || 0),
        assetName: String(picked.primary?.name || ''),
        downloadUrl:
          picked.primary?.browser_download_url ||
          data?.html_url ||
          `https://github.com/WilderSantamaria18/Aura3d/releases/tag/v${latest}`,
        alternateDownloadUrl: picked.alternate?.browser_download_url || null,
        alternateAssetLabel: picked.alternateLabel || null,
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
    // Si falló durante checkForUpdates (p. ej. 404 en latest.yml), el catch hará fallback limpio a GitHub Releases
    if (isElectronUpdaterChecking) {
      logDesktopError('updater-auto-fallback', err);
      return;
    }
    emitUpdaterEvent({
      type: 'error',
      message: err?.message || 'Error en el actualizador automático.',
    });
  });

  // Comprobación automática 5 s después del arranque y cada 30 min (estrictamente por SO)
  const runAutoCheck = () => {
    if (isQuitting) return;
    const ch = autoUpdater.allowPrerelease ? 'beta' : 'stable';
    if (!canUseNativeAutoUpdater()) {
      void checkGithubReleaseFallback(ch);
      return;
    }
    isElectronUpdaterChecking = true;
    void autoUpdater
      .checkForUpdates()
      .catch(() => checkGithubReleaseFallback(ch))
      .finally(() => {
        isElectronUpdaterChecking = false;
      });
  };
  setTimeout(runAutoCheck, 5000);
  setInterval(runAutoCheck, 30 * 60 * 1000).unref?.();
}

function registerGlobalMediaKeys() {
  // En Windows 10/11 dejar las teclas multimedia a Windows SMTC (MediaSession API) para que el SO
  // muestre la tarjeta de "Escuchando ahora" y maneje auriculares/pantalla de bloqueo sin conflicto.
  if (process.platform === 'win32') return;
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
  currentZoomFactor = state.zoomFactor || 1.0;
  const windowIcon = resolveWindowIconPath(app.getAppPath());
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 640,
    icon: windowIcon,
    backgroundColor: '#05070e',
    show: false,
    frame: process.platform === 'darwin',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      plugins: true, // Requerido por Castlabs Widevine CDM (Spotify Web Playback SDK)
      backgroundThrottling: false, // Mantiene el audio fluido cuando está minimizada en bandeja
      webviewTag: true, // Rescate fluido de videos YouTube 101/150 en .exe
      additionalArguments: [
        `--aura-backend-url=http://127.0.0.1:${backendPort}`,
        `--aura-app-version=${app.getVersion()}`,
      ],
    },
  });
  // <-- AGREGAR AQUÍ (2), justo debajo del }); de arriba
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (!params.src || !/^https:\/\/(www\.)?youtube\.com\/watch\?/.test(params.src)) {
      event.preventDefault();
    }
  });

  if (cleanChromeUserAgent) {
    mainWindow.webContents.setUserAgent(cleanChromeUserAgent);
  }

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    updateWindowsTaskbarIntegration(true);
  });

  // Reenviar último estado del actualizador y restaurar zoom guardado al cargar
  mainWindow.webContents.on('did-finish-load', () => {
    try {
      mainWindow?.webContents.setZoomFactor(currentZoomFactor);
      void mainWindow?.webContents.setVisualZoomLevelLimits(1, 3);
    } catch {
      /* ignorar */
    }
    if (lastUpdaterEvent) {
      setTimeout(() => {
        if (lastUpdaterEvent) sendToRenderer('aura:updater-event', lastUpdaterEvent);
      }, 600);
    }
  });

  // Atajos nativos de zoom (Ctrl/Cmd + / - / 0) incluso con barra de menú oculta
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt) return;
    if (!(input.control || input.meta)) return;
    const key = input.key;
    const code = input.code;
    if (key === '+' || key === '=' || code === 'Equal' || code === 'NumpadAdd') {
      event.preventDefault();
      applyWindowZoom('in');
    } else if (key === '-' || key === '_' || code === 'Minus' || code === 'NumpadSubtract') {
      event.preventDefault();
      applyWindowZoom('out');
    } else if (key === '0' || code === 'Digit0' || code === 'Numpad0') {
      event.preventDefault();
      applyWindowZoom('reset');
    }
  });

  let idleMemoryTrimTimer = null;
  const cancelIdleMemoryTrim = () => {
    if (idleMemoryTrimTimer) {
      clearTimeout(idleMemoryTrimTimer);
      idleMemoryTrimTimer = null;
    }
  };
  const scheduleIdleMemoryTrim = () => {
    cancelIdleMemoryTrim();
    idleMemoryTrimTimer = setTimeout(() => {
      idleMemoryTrimTimer = null;
      try {
        clearCoverCache();
        if (typeof session.defaultSession?.clearCodeCaches === 'function') {
          void session.defaultSession.clearCodeCaches({}).catch(() => { });
        }
        // No purgar la caché HTTP del navegador mientras hay música reproduciéndose activamente
        // para que las portadas de la cola (i.scdn.co / ytimg) no se pierdan al restaurar.
        if (!playbackState?.isPlaying) {
          void session.defaultSession?.clearCache?.().catch(() => { });
        }
        sendToRenderer('aura:renderer-clear-cache');
        const pids = app.getAppMetrics().map((m) => m.pid);
        void trimProcessWorkingSet(pids);
      } catch {
        /* ignorar */
      }
    }, 15000);
    idleMemoryTrimTimer.unref?.();
  };

  // Al minimizar: suspender GPU del lienzo principal, programar purga de cachés RAM y mostrar la minibarra
  mainWindow.on('minimize', () => {
    sendToRenderer('aura:window-visibility', false);
    scheduleIdleMemoryTrim();
    showMiniIsland();
  });
  mainWindow.on('hide', () => {
    sendToRenderer('aura:window-visibility', false);
    scheduleIdleMemoryTrim();
  });
  mainWindow.on('maximize', () => {
    saveWindowState(mainWindow);
    sendToRenderer('aura:window-maximized', true);
  });
  mainWindow.on('unmaximize', () => {
    saveWindowState(mainWindow);
    sendToRenderer('aura:window-maximized', false);
  });
  mainWindow.on('restore', () => {
    cancelIdleMemoryTrim();
    hideMiniIsland();
    sendToRenderer('aura:window-visibility', true);
  });
  mainWindow.on('show', () => {
    cancelIdleMemoryTrim();
    hideMiniIsland();
    sendToRenderer('aura:window-visibility', true);
  });

  // Cierre real al pulsar X: libera 100 % la RAM sin dejar procesos ni servidor en segundo plano
  mainWindow.on('close', () => {
    saveWindowState(mainWindow);
    cleanupAndQuitResources();
  });

  // Recuperación automática ante crash del renderizador/GPU
  mainWindow.webContents.on('render-process-gone', (_ev, details) => {
    console.warn('[Aura3D Desktop] Renderer gone:', details.reason);
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => mainWindow?.reload(), 800);
    }
  });

  // Enlaces externos abren en el navegador del sistema y se confina la navegación de la ventana principal
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  confineWindowNavigation(
    mainWindow.webContents,
    {
      backendPort,
      isDev: IS_DEV,
      devUrl: process.env.AURA_DEV_URL || 'http://localhost:5173',
      appRootDir: app.getAppPath(),
    },
    (url) => shell.openExternal(url)
  );

  if (IS_DEV) {
    const devUrl = process.env.AURA_DEV_URL || 'http://localhost:5173';
    void mainWindow.loadURL(devUrl);
  } else if (backendReady) {
    // Cargar desde `http://127.0.0.1:<puerto>` (origen HTTP válido para Chromium, YouTube Embed y Spotify SDK)
    void mainWindow.loadURL(`http://127.0.0.1:${backendPort}`);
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
  ipcMain.handle('aura:window-zoom', (_ev, action) => applyWindowZoom(action));
  ipcMain.handle('aura:window-get-zoom', () => currentZoomFactor);

  ipcMain.handle('aura:updater-check', async (_ev, channel) => {
    const ch = channel === 'beta' ? 'beta' : 'stable';
    emitUpdaterEvent({ type: 'checking' });
    if (!canUseNativeAutoUpdater()) {
      await checkGithubReleaseFallback(ch);
      return;
    }
    autoUpdater.allowPrerelease = ch === 'beta';
    isElectronUpdaterChecking = true;
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      logDesktopError('updater-check', err);
      await checkGithubReleaseFallback(ch);
    } finally {
      isElectronUpdaterChecking = false;
    }
  });

  ipcMain.handle('aura:updater-download', async () => {
    if (!canUseNativeAutoUpdater()) {
      const targetUrl =
        lastUpdaterEvent?.downloadUrl || 'https://github.com/WilderSantamaria18/Aura3d/releases/latest';
      await shell.openExternal(targetUrl);
      emitUpdaterEvent({
        type: 'available',
        version: lastUpdaterEvent?.version || '',
        notes: lastUpdaterEvent?.notes || '',
        sizeBytes: lastUpdaterEvent?.sizeBytes || 0,
        assetName: lastUpdaterEvent?.assetName || '',
        downloadUrl: targetUrl,
        alternateDownloadUrl: lastUpdaterEvent?.alternateDownloadUrl || null,
        alternateAssetLabel: lastUpdaterEvent?.alternateAssetLabel || null,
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

  function resolveUninstallInfo() {
    if (!app.isPackaged) {
      return {
        canUninstall: false,
        isPackaged: false,
        platform: process.platform,
        method: 'manual',
        hint: 'Disponible únicamente cuando la aplicación está instalada.',
      };
    }

    if (process.platform === 'win32') {
      const execDir = path.dirname(process.execPath);
      const searchDirs = [execDir, path.dirname(execDir)];
      try {
        for (const dir of searchDirs) {
          if (!dir || !fs.existsSync(dir)) continue;
          const entries = fs.readdirSync(dir);
          const uninstallerName = entries.find((f) => /^Uninstall.*\.exe$/i.test(f));
          if (uninstallerName) {
            return {
              canUninstall: true,
              isPackaged: true,
              platform: 'win32',
              method: 'nsis',
              uninstallerPath: path.join(dir, uninstallerName),
            };
          }
        }
      } catch {
        /* fallback a configuración de Windows */
      }
      return {
        canUninstall: true,
        isPackaged: true,
        platform: 'win32',
        method: 'windows-settings',
        hint: 'Se abrirá Aplicaciones instaladas de Windows.',
      };
    }

    if (process.platform === 'linux') {
      const appImagePath = process.env.APPIMAGE;
      if (appImagePath && fs.existsSync(appImagePath)) {
        return {
          canUninstall: true,
          isPackaged: true,
          platform: 'linux',
          method: 'appimage',
          uninstallerPath: appImagePath,
        };
      }
      return {
        canUninstall: true,
        isPackaged: true,
        platform: 'linux',
        method: 'deb',
        hint: 'Ejecuta en terminal: sudo apt remove aura3d-studio',
      };
    }

    return {
      canUninstall: true,
      isPackaged: true,
      platform: process.platform,
      method: 'manual',
      hint: 'Arrastra Aura3D Studio desde Aplicaciones a la Papelera.',
    };
  }

  ipcMain.handle('aura:app-uninstall-info', (ev) => {
    assertTrustedSender(ev, 'aura:app-uninstall-info');
    return resolveUninstallInfo();
  });

  ipcMain.handle('aura:app-uninstall', async (ev) => {
    assertTrustedSender(ev, 'aura:app-uninstall');
    const info = resolveUninstallInfo();
    if (!info.canUninstall) {
      return { ok: false, cancelled: false, hint: info.hint || 'No disponible en modo desarrollo.' };
    }

    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const { response } = await dialog.showMessageBox(parent, {
      type: 'warning',
      buttons: ['Cancelar', 'Desinstalar Aura3D Studio'],
      defaultId: 0,
      cancelId: 0,
      title: 'Desinstalar Aura3D Studio',
      message: '¿Deseas desinstalar Aura3D Studio de este equipo?',
      detail:
        info.method === 'nsis'
          ? 'Se iniciará el desinstalador oficial y se cerrará la aplicación.'
          : info.method === 'appimage'
            ? 'El archivo AppImage se enviará a la Papelera y se cerrará la aplicación.'
            : info.hint || 'Se iniciará el proceso de desinstalación.',
    });

    if (response !== 1) {
      return { ok: false, cancelled: true };
    }

    try {
      if (info.method === 'nsis' && info.uninstallerPath) {
        let launched = false;
        try {
          const openErr = await shell.openPath(info.uninstallerPath);
          launched = !openErr;
        } catch {
          launched = false;
        }
        if (!launched) {
          try {
            const child = spawn('cmd.exe', ['/c', 'start', '""', info.uninstallerPath], {
              detached: true,
              stdio: 'ignore',
              windowsHide: true,
            });
            child.unref();
            launched = true;
          } catch {
            launched = false;
          }
        }
        if (!launched) {
          await shell.openExternal('ms-settings:appsfeatures');
          return {
            ok: true,
            method: 'windows-settings',
            hint: 'Se abri? Aplicaciones instaladas de Windows para completar la desinstalaci?n.',
          };
        }
        cleanupAndQuitResources();
        setTimeout(() => {
          try {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
          } catch {
            /* ignorar */
          }
          app.exit(0);
        }, 250);
        return { ok: true, method: 'nsis' };
      }

      if (info.method === 'windows-settings') {
        await shell.openExternal('ms-settings:appsfeatures');
        return { ok: true, method: 'windows-settings', hint: info.hint };
      }

      if (info.method === 'appimage' && info.uninstallerPath) {
        await shell.trashItem(info.uninstallerPath);
        try {
          const desktopEntry = path.join(os.homedir(), '.local', 'share', 'applications', 'aura3d-studio.desktop');
          if (fs.existsSync(desktopEntry)) fs.unlinkSync(desktopEntry);
        } catch {
          /* ignorar */
        }
        cleanupAndQuitResources();
        setTimeout(() => {
          try {
            if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy();
          } catch {
            /* ignorar */
          }
          app.exit(0);
        }, 250);
        return { ok: true, method: 'appimage' };
      }

      return { ok: false, cancelled: false, method: info.method, hint: info.hint };
    } catch (err) {
      logDesktopError('app-uninstall', err);
      return {
        ok: false,
        cancelled: false,
        error: err?.message || 'No se pudo iniciar la desinstalación.',
      };
    }
  });

  ipcMain.on('aura:playback-state', (_ev, nextState) => {
    if (!nextState || typeof nextState !== 'object') return;
    const prevTrackSig = `${playbackState.title}|${playbackState.artist}|${playbackState.isPlaying}`;
    playbackState = {
      isPlaying: Boolean(nextState.isPlaying),
      title: typeof nextState.title === 'string' && nextState.title ? nextState.title : 'Auralis Studio',
      artist: typeof nextState.artist === 'string' ? nextState.artist : '',
      album: typeof nextState.album === 'string' ? nextState.album : '',
      coverUrl: typeof nextState.coverUrl === 'string' ? nextState.coverUrl : '',
      currentTime: Number(nextState.currentTime) || 0,
      duration: Number(nextState.duration) || 0,
      primaryColor:
        typeof nextState.primaryColor === 'string' && nextState.primaryColor
          ? nextState.primaryColor
          : playbackState.primaryColor,
      secondaryColor:
        typeof nextState.secondaryColor === 'string' && nextState.secondaryColor
          ? nextState.secondaryColor
          : playbackState.secondaryColor,
      accentColor:
        typeof nextState.accentColor === 'string' && nextState.accentColor
          ? nextState.accentColor
          : playbackState.accentColor,
      glowColor:
        typeof nextState.glowColor === 'string' && nextState.glowColor
          ? nextState.glowColor
          : playbackState.glowColor,
      activeLyric: typeof nextState.activeLyric === 'string' ? nextState.activeLyric : '',
    };
    const nextTrackSig = `${playbackState.title}|${playbackState.artist}|${playbackState.isPlaying}`;
    if (prevTrackSig !== nextTrackSig) {
      refreshTrayMenu();
      discordRpc.updatePresence(nextState);
      lastTaskbarUpdateMs = Date.now();
      updateWindowsTaskbarIntegration();
    } else if (Date.now() - lastTaskbarUpdateMs >= 1500) {
      lastTaskbarUpdateMs = Date.now();
      updateWindowsTaskbarIntegration();
    }
    updatePowerSaveBlocker(playbackState.isPlaying);
    pushMiniIslandState();
  });

  // Controles desde la minibarra flotante superior
  ipcMain.on('aura:island-command', (_ev, cmd) => {
    if (typeof cmd === 'string' && cmd) {
      sendToRenderer('aura:media-command', cmd);
    }
  });

  ipcMain.on('aura:island-restore', () => {
    hideMiniIsland();
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  ipcMain.on('aura:island-dismiss', () => {
    hideMiniIsland();
  });

  ipcMain.on('aura:mini-island-config', (_ev, nextCfg) => {
    if (!nextCfg || typeof nextCfg !== 'object') return;
    const validPresets = new Set(['island', 'compact', 'editorial', 'minimal', 'caustic']);
    const validPositions = new Set(['top-center', 'bottom-center', 'bottom-right']);
    miniIslandConfig = {
      enabled: nextCfg.enabled !== false,
      preset: validPresets.has(nextCfg.preset) ? nextCfg.preset : miniIslandConfig.preset,
      position: validPositions.has(nextCfg.position) ? nextCfg.position : miniIslandConfig.position,
    };
    if (!miniIslandConfig.enabled) {
      hideMiniIsland();
      return;
    }
    if (miniIslandWindow && !miniIslandWindow.isDestroyed()) {
      positionMiniIsland(miniIslandWindow);
      pushMiniIslandState();
    }
  });

  ipcMain.on('aura:mini-island-preview', (_ev, nextCfg) => {
    if (nextCfg && typeof nextCfg === 'object') {
      const validPresets = new Set(['island', 'compact', 'editorial', 'minimal']);
      const validPositions = new Set(['top-center', 'bottom-center', 'bottom-right']);
      miniIslandConfig = {
        enabled: nextCfg.enabled !== false,
        preset: validPresets.has(nextCfg.preset) ? nextCfg.preset : miniIslandConfig.preset,
        position: validPositions.has(nextCfg.position) ? nextCfg.position : miniIslandConfig.position,
      };
    }
    if (miniIslandPreviewTimer) {
      clearTimeout(miniIslandPreviewTimer);
      miniIslandPreviewTimer = null;
    }
    showMiniIsland(true);
    miniIslandPreviewTimer = setTimeout(() => {
      miniIslandPreviewTimer = null;
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
        hideMiniIsland();
      }
    }, 3800);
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

  // Proxy seguro de portadas sin bloqueos CORS para extracción de paletas en <canvas>
  ipcMain.handle('aura:cover-fetch', async (_ev, rawUrl) => {
    return fetchCoverDataUrl(rawUrl);
  });

  // Abrir OAuth (Google / Spotify) en el navegador del sistema (Chrome/Edge) — requerido por Google
  ipcMain.handle('aura:auth-open-external', async (_ev, rawUrl) => {
    if (typeof rawUrl !== 'string' || !/^https:\/\//i.test(rawUrl)) return false;
    await shell.openExternal(rawUrl);
    return true;
  });

  // Inicio de sesión nativo de YouTube Music estilo Square (YouTubeLoginScreen.kt):
  // abre la página oficial de Google en una ventana aislada y captura cookie + VISITOR_DATA + DATASYNC_ID
  // sin requerir verificación OAuth de Google Cloud ni ver jamás la contraseña del usuario.
  ipcMain.handle('aura:auth-youtube-signin', async () => {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        resolve(payload);
      };

      const loginWin = new BrowserWindow({
        width: 500,
        height: 680,
        parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
        modal: false,
        title: 'Iniciar sesión en YouTube Music — Auralis',
        backgroundColor: '#05060b',
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });

      // User-Agent Chrome estándar para que Google nunca bloquee el formulario de acceso por firma "Electron"
      const chromeUa = loginWin.webContents
        .getUserAgent()
        .replace(/Electron\/[^\s]+\s?/gi, '')
        .replace(/aura3d-studio\/[^\s]+\s?/gi, '');
      loginWin.webContents.setUserAgent(chromeUa);

      const tryCaptureSession = async () => {
        if (settled || loginWin.isDestroyed()) return;
        const currentUrl = loginWin.webContents.getURL() || '';
        if (!/^https:\/\/(music|www)\.youtube\.com/i.test(currentUrl)) return;

        try {
          const cookies = await loginWin.webContents.session.cookies.get({ domain: 'youtube.com' });
          const hasAuthCookie = cookies.some(
            (c) => c.name === 'SAPISID' || c.name === '__Secure-3PAPISID' || c.name === '__Secure-1PAPISID'
          );
          if (!hasAuthCookie) return;

          const cookieHeader = cookies
            .filter((c) => c.name && c.value)
            .map((c) => `${c.name}=${c.value}`)
            .join('; ');

          const meta = await loginWin.webContents
            .executeJavaScript(
              `(() => {
                try {
                  const cfg = window.ytcfg && typeof window.ytcfg.get === 'function' ? window.ytcfg : null;
                  const visitorData = (cfg && cfg.get('VISITOR_DATA')) || (window.yt && window.yt.config_ && window.yt.config_.VISITOR_DATA) || '';
                  const dataSyncId = (cfg && cfg.get('DATASYNC_ID')) || (window.yt && window.yt.config_ && window.yt.config_.DATASYNC_ID) || '';
                  const imgEl = document.querySelector('ytmusic-settings-button img, #avatar-btn img, img.yt-img-shadow');
                  const picture = (imgEl && imgEl.src) || '';
                  const rawName = (imgEl && imgEl.alt && !/avatar|profile|perfil/i.test(imgEl.alt) ? imgEl.alt : '') || '';
                  return { visitorData: String(visitorData || ''), dataSyncId: String(dataSyncId || ''), picture: String(picture || ''), name: String(rawName || '') };
                } catch {
                  return { visitorData: '', dataSyncId: '', picture: '', name: '' };
                }
              })()`,
              true
            )
            .catch(() => ({ visitorData: '', dataSyncId: '', picture: '', name: '' }));

          if (!loginWin.isDestroyed()) loginWin.close();
          finish({
            ok: true,
            cookie: cookieHeader,
            visitorData: meta?.visitorData || '',
            dataSyncId: meta?.dataSyncId || '',
            user: {
              name: meta?.name || 'Cuenta YouTube Music',
              picture: meta?.picture || '',
            },
          });
        } catch (err) {
          logDesktopError('youtube-signin-capture', err);
        }
      };

      loginWin.webContents.on('did-finish-load', () => {
        void tryCaptureSession();
      });
      loginWin.webContents.on('did-navigate', () => {
        void tryCaptureSession();
      });
      loginWin.on('closed', () => {
        finish({ ok: false, cancelled: true });
      });

      const signInUrl =
        'https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=' +
        encodeURIComponent('https://music.youtube.com/');
      void loginWin.loadURL(signInUrl).catch((err) => {
        logDesktopError('youtube-signin-load', err);
        if (!loginWin.isDestroyed()) loginWin.close();
        finish({ ok: false, error: 'No se pudo abrir la pantalla de acceso de Google.' });
      });
    });
  });

  ipcMain.handle('aura:auth-youtube-clear', async () => {
    try {
      const ses = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.session : null;
      if (!ses) return false;
      const cookies = await ses.cookies.get({ domain: 'youtube.com' });
      for (const c of cookies) {
        const protocol = c.secure ? 'https' : 'http';
        const domain = (c.domain || '').replace(/^\./, '');
        if (domain) {
          await ses.cookies.remove(`${protocol}://${domain}${c.path || '/'}`, c.name).catch(() => { });
        }
      }
      return true;
    } catch {
      return false;
    }
  });

  // Bóveda cifrada nativa del SO (Windows DPAPI / macOS Keychain / Linux Keyring + fallback AES-256-GCM)
  const assertTrustedSender = (ev, channel) => {
    const ok = isTrustedIpcEvent(ev, {
      backendPort,
      isDev: IS_DEV,
      devUrl: process.env.AURA_DEV_URL || 'http://localhost:5173',
      appRootDir: app.getAppPath(),
    });
    if (!ok) {
      throw new Error(`Remitente IPC no autorizado para ${channel}`);
    }
  };

  ipcMain.handle('aura:vault-set', async (ev, key, value) => {
    assertTrustedSender(ev, 'aura:vault-set');
    return getDesktopVault().set(key, value);
  });

  ipcMain.handle('aura:vault-get', async (ev, key) => {
    assertTrustedSender(ev, 'aura:vault-get');
    return getDesktopVault().get(key);
  });

  ipcMain.handle('aura:vault-delete', async (ev, key) => {
    assertTrustedSender(ev, 'aura:vault-delete');
    return getDesktopVault().delete(key);
  });

  ipcMain.handle('aura:librespot-status', (ev) => {
    assertTrustedSender(ev, 'aura:librespot-status');
    return librespotManager
      ? librespotManager.getState()
      : {
        status: 'stopped',
        deviceName: 'Auralis Studio',
        binaryPath: '',
        pid: null,
        restartAttempts: 0,
        lastError: null,
      };
  });

  ipcMain.handle('aura:librespot-restart', async (ev) => {
    assertTrustedSender(ev, 'aura:librespot-restart');
    return librespotManager
      ? await librespotManager.restart()
      : {
        status: 'stopped',
        deviceName: 'Auralis Studio',
        binaryPath: '',
        pid: null,
        restartAttempts: 0,
        lastError: null,
      };
  });

  ipcMain.handle('aura:get-widevine-status', async (ev) => {
    assertTrustedSender(ev, 'aura:get-widevine-status');
    try {
      if (components && typeof components.status === 'function') {
        return { available: true, components: components.status() };
      }
      return { available: false, components: null };
    } catch (err) {
      return { available: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('aura:get-memory-stats', async (ev) => {
    assertTrustedSender(ev, 'aura:get-memory-stats');
    try {
      const metrics = app.getAppMetrics();
      let totalWorkingSetKb = 0;
      let rendererKb = 0;
      let gpuKb = 0;
      let browserKb = 0;
      for (const m of metrics) {
        const kb = Number(m?.memory?.workingSetSize || 0);
        totalWorkingSetKb += kb;
        if (m.type === 'Tab' || m.type === 'Renderer') rendererKb += kb;
        else if (m.type === 'GPU') gpuKb += kb;
        else if (m.type === 'Browser') browserKb += kb;
      }
      return {
        totalMb: Math.round(totalWorkingSetKb / 1024),
        rendererMb: Math.round(rendererKb / 1024),
        gpuMb: Math.round(gpuKb / 1024),
        mainMb: Math.round(browserKb / 1024),
        processCount: metrics.length,
      };
    } catch {
      const rssMb = Math.round((process.memoryUsage().rss || 0) / (1024 * 1024));
      return { totalMb: rssMb, rendererMb: 0, gpuMb: 0, mainMb: rssMb, processCount: 1 };
    }
  });

  ipcMain.handle('aura:trim-memory', async (ev) => {
    assertTrustedSender(ev, 'aura:trim-memory');
    try {
      clearCoverCache();
      sendToRenderer('aura:renderer-clear-cache');
      if (typeof session.defaultSession?.clearCodeCaches === 'function') {
        await session.defaultSession.clearCodeCaches({});
      }
      if (!playbackState?.isPlaying) {
        await session.defaultSession?.clearCache?.();
      }
      const pids = app.getAppMetrics().map((m) => m.pid);
      await trimProcessWorkingSet(pids, { force: true });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('aura:clear-app-cache', async (ev) => {
    assertTrustedSender(ev, 'aura:clear-app-cache');
    try {
      clearCoverCache();
      sendToRenderer('aura:renderer-clear-cache');
      const result = await clearSessionCacheSafely(session.defaultSession);
      try {
        const pids = app.getAppMetrics().map((m) => m.pid);
        await trimProcessWorkingSet(pids, { force: true });
      } catch {
        /* ignorar si trim falla */
      }
      return { ok: true, freedBytes: result.freedBytes };
    } catch (err) {
      return { ok: false, freedBytes: 0, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('app:hard-reload', async (ev) => {
    assertTrustedSender(ev, 'app:hard-reload');
    try {
      clearCoverCache();
      if (typeof session.defaultSession?.clearCodeCaches === 'function') {
        await session.defaultSession.clearCodeCaches({});
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.reloadIgnoringCache();
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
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
  // Inicializar Widevine CDM en Castlabs Electron for Content Security antes de abrir la ventana
  // (con timeout de seguridad para que un arranque sin internet jamás bloquee la app).
  if (components && typeof components.whenReady === 'function') {
    try {
      await Promise.race([
        components.whenReady(),
        new Promise((resolve) => setTimeout(resolve, 12000)),
      ]);
      if (typeof components.status === 'function') {
        console.log('[Aura3D Desktop] Widevine CDM components:', JSON.stringify(components.status()));
      }
    } catch (err) {
      logDesktopError('widevine-components', err);
    }
  }
  await startEmbeddedBackend();
  configureDesktopSession();
  try {
    await runVersionChangeCacheCleanup({
      appVersion: app.getVersion(),
      userDataDir: app.getPath('userData'),
      ses: session.defaultSession,
    });
  } catch (err) {
    logDesktopError('cache-cleaner', err);
  }
  registerIpcHandlers();
  librespotManager = createLibrespotManager({
    userDataDir: app.getPath('userData'),
    appPath: app.getAppPath(),
    resourcesPath: process.resourcesPath,
    isPackaged: app.isPackaged,
    onStatusChange: (state) => sendToRenderer('aura:librespot-status-changed', state),
    onOAuthUrl: (url) => {
      shell.openExternal(url).catch(() => { });
    },
  });
  librespotManager.start();
  createMainWindow();
  createTray();
  registerGlobalMediaKeys();
  setupAutoUpdater();
});

app.on('before-quit', () => {
  try {
    librespotManager?.stop();
  } catch {
    /* ignorar */
  }
});

app.on('will-quit', () => {
  try {
    librespotManager?.stop();
  } catch {
    /* ignorar */
  }
  cleanupAndQuitResources();
  // Salvaguarda para cerrar inmediatamente si queda algún socket keep-alive abierto (0 RAM residual)
  const forceExitTimer = setTimeout(() => app.exit(0), 900);
  forceExitTimer.unref?.();
});

app.on('window-all-closed', () => {
  cleanupAndQuitResources();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
