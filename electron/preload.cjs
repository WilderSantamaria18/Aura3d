'use strict';

/**
 * electron/preload.cjs — Puente aislado y seguro (`contextIsolation: true`, `sandbox: true`).
 * Expone únicamente las capacidades controladas bajo `window.auraDesktop`.
 */

const { contextBridge, ipcRenderer, webFrame } = require('electron');

ipcRenderer.on('aura:renderer-clear-cache', () => {
  try {
    webFrame.clearCache();
  } catch {
    /* ignorar */
  }
});

function readArg(prefix, fallback) {
  const match = process.argv.find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
}

function subscribe(channel, cb) {
  const listener = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const backendUrl = readArg('--aura-backend-url=', 'http://127.0.0.1:4000');
const appVersion = readArg('--aura-app-version=', '1.0.0');

const librespotApi = {
  getStatus: () => ipcRenderer.invoke('aura:librespot-status'),
  restart: () => ipcRenderer.invoke('aura:librespot-restart'),
  onStatusChange: (cb) => subscribe('aura:librespot-status-changed', cb),
};

const clearAppCacheInvoke = () => {
  try {
    webFrame.clearCache();
  } catch {
    /* ignorar */
  }
  return ipcRenderer.invoke('aura:clear-app-cache');
};

const hardReloadInvoke = () => ipcRenderer.invoke('app:hard-reload');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  platform: process.platform,
  librespot: librespotApi,
  getLibrespotStatus: librespotApi.getStatus,
  restartLibrespot: librespotApi.restart,
  onLibrespotStatusChange: librespotApi.onStatusChange,
  clearAppCache: clearAppCacheInvoke,
  hardReload: hardReloadInvoke,
});

contextBridge.exposeInMainWorld('auraDesktop', {
  isDesktop: true,
  platform: process.platform,
  appVersion,
  backendUrl,
  windowControls: {
    minimize: () => ipcRenderer.send('aura:window-minimize'),
    toggleMaximize: () => ipcRenderer.send('aura:window-toggle-maximize'),
    close: () => ipcRenderer.send('aura:window-close'),
    isMaximized: () => ipcRenderer.invoke('aura:window-is-maximized'),
    onMaximizedChange: (cb) => subscribe('aura:window-maximized', cb),
    setZoom: (action) => ipcRenderer.invoke('aura:window-zoom', action),
    getZoom: () => ipcRenderer.invoke('aura:window-get-zoom'),
    onVisibilityChange: (cb) => subscribe('aura:window-visibility', cb),
  },
  updater: {
    check: (channel) => ipcRenderer.invoke('aura:updater-check', channel),
    download: () => ipcRenderer.invoke('aura:updater-download'),
    quitAndInstall: () => ipcRenderer.invoke('aura:updater-install'),
    setChannel: (channel) => ipcRenderer.invoke('aura:updater-set-channel', channel),
    onEvent: (cb) => subscribe('aura:updater-event', cb),
    getUninstallInfo: () => ipcRenderer.invoke('aura:app-uninstall-info'),
    uninstallApp: () => ipcRenderer.invoke('aura:app-uninstall'),
  },
  media: {
    onCommand: (cb) => subscribe('aura:media-command', cb),
    updatePlaybackState: (state) => ipcRenderer.send('aura:playback-state', state),
  },
  localLibrary: {
    pickFolders: () => ipcRenderer.invoke('aura:local-pick-folders'),
    scanFolders: (folders) => ipcRenderer.invoke('aura:local-scan-folders', folders),
  },
  discord: {
    setEnabled: (enabled) => ipcRenderer.invoke('aura:discord-set-enabled', enabled),
  },
  deepLinks: {
    onOpenUrl: (cb) => subscribe('aura:deep-link', cb),
    onOpenFiles: (cb) => subscribe('aura:open-files', cb),
  },
  auth: {
    openExternal: (url) => ipcRenderer.invoke('aura:auth-open-external', url),
    signInYouTube: () => ipcRenderer.invoke('aura:auth-youtube-signin'),
    clearYouTubeCookies: () => ipcRenderer.invoke('aura:auth-youtube-clear'),
  },
  vault: {
    get: (key) => ipcRenderer.invoke('aura:vault-get', key),
    set: (key, value) => ipcRenderer.invoke('aura:vault-set', key, value),
    delete: (key) => ipcRenderer.invoke('aura:vault-delete', key),
  },
  miniIsland: {
    setConfig: (config) => ipcRenderer.send('aura:mini-island-config', config),
    preview: (config) => ipcRenderer.send('aura:mini-island-preview', config),
  },
  cover: {
    fetchDataUrl: (url) => ipcRenderer.invoke('aura:cover-fetch', url),
  },
  librespot: librespotApi,
  diagnostics: {
    getWidevineStatus: () => ipcRenderer.invoke('aura:get-widevine-status'),
    getMemoryStats: () => ipcRenderer.invoke('aura:get-memory-stats'),
    trimMemory: () => {
      try {
        webFrame.clearCache();
      } catch {
        /* ignorar */
      }
      return ipcRenderer.invoke('aura:trim-memory');
    },
    clearAppCache: clearAppCacheInvoke,
    hardReload: hardReloadInvoke,
  },
});
