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
const { fork } = require('node:child_process');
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
let backendChild = null;
let backendPort = 4000;
let isQuitting = false;
let playbackState = { isPlaying: false, title: 'Aura3D Studio', artist: '' };
const discordRpc = createDiscordRpcManager();

// ── Single-Instance Lock ─────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.setAsDefaultProtocolClient(PROTOCOL);

// Optimizaciones Chromium para WebGL 2 + Liquid Glass + tope estricto de RAM (512 MB V8)
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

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

async function startEmbeddedBackend() {
  if (IS_DEV && process.env.AURA_EXTERNAL_BACKEND === '1') {
    backendPort = Number(process.env.PORT) || 4000;
    return;
  }

  backendPort = await findAvailablePort(4000);
  const serverEntry = path.join(app.getAppPath(), 'server', 'index.js');
  if (!fs.existsSync(serverEntry)) {
    console.warn('[Aura3D Desktop] server/index.js no encontrado en:', serverEntry);
    return;
  }

  const userData = app.getPath('userData');
  const dataDir = path.join(userData, 'data');
  const cacheDir = path.join(userData, 'cache');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  backendChild = fork(serverEntry, [], {
    cwd: app.getAppPath(),
    env: {
      ...process.env,
      PORT: String(backendPort),
      NODE_ENV: IS_DEV ? 'development' : 'production',
      AURA_DATA_DIR: dataDir,
      AURA_CACHE_DIR: cacheDir,
    },
    silent: false,
  });

  backendChild.on('exit', (code) => {
    backendChild = null;
    if (!isQuitting && code !== 0) {
      console.warn('[Aura3D Desktop] Backend finalizado inesperadamente, reiniciando…');
      setTimeout(() => void startEmbeddedBackend(), 1500);
    }
  });
}

function stopEmbeddedBackend() {
  if (backendChild && !backendChild.killed) {
    try {
      backendChild.kill('SIGTERM');
    } catch {
      /* ignorar */
    }
  }
  backendChild = null;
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

function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => {
    sendToRenderer('aura:updater-event', { type: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    const notes =
      typeof info.releaseNotes === 'string'
        ? info.releaseNotes
        : Array.isArray(info.releaseNotes)
          ? info.releaseNotes.map((n) => n.note || '').join('\n')
          : '';
    sendToRenderer('aura:updater-event', {
      type: 'available',
      version: info.version,
      notes,
      sizeBytes: info.files?.[0]?.size || 0,
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    sendToRenderer('aura:updater-event', {
      type: 'not-available',
      version: info?.version || app.getVersion(),
    });
  });
  autoUpdater.on('download-progress', (prog) => {
    sendToRenderer('aura:updater-event', {
      type: 'progress',
      percent: prog.percent,
      bytesPerSecond: prog.bytesPerSecond,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendToRenderer('aura:updater-event', {
      type: 'downloaded',
      version: info.version,
    });
  });
  autoUpdater.on('error', (err) => {
    sendToRenderer('aura:updater-event', {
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
        `--aura-backend-url=http://127.0.0.1:${backendPort}`,
        `--aura-app-version=${app.getVersion()}`,
      ],
    },
  });

  if (state.isMaximized) {
    mainWindow.maximize();
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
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
    if (!autoUpdater) {
      sendToRenderer('aura:updater-event', {
        type: 'not-available',
        version: app.getVersion(),
      });
      return;
    }
    if (channel === 'beta' || channel === 'stable') {
      autoUpdater.allowPrerelease = channel === 'beta';
    }
    await autoUpdater.checkForUpdates();
  });

  ipcMain.handle('aura:updater-download', async () => {
    if (!autoUpdater) return;
    await autoUpdater.downloadUpdate();
  });

  ipcMain.handle('aura:updater-install', async () => {
    if (!autoUpdater) return;
    isQuitting = true;
    autoUpdater.quitAndInstall(false, true);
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
