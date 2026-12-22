'use strict';

/**
 * electron/ipcGuard.cjs — Guardia de origen IPC y confinamiento de navegación
 * (inspirado en `tryliner/desktop/electron/ipc-guard.ts`).
 *
 * Garantiza que únicamente las páginas propias de Auralis Studio (localhost backend,
 * Vite dev server o `dist/` empaquetado) puedan invocar canales IPC privilegiados
 * (`vault`, `local-library`, `updater`, `auth`) y evita redirecciones externas en la ventana principal.
 */

const path = require('node:path');
const { fileURLToPath } = require('node:url');

function normalizePath(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isTrustedAppUrl(rawUrl, opts = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  // 1. Servidor local embebido (http://localhost:<port> o http://127.0.0.1:<port>)
  if (parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    const port = Number(parsed.port || 80);
    if ((host === 'localhost' || host === '127.0.0.1') && opts.backendPort && port === Number(opts.backendPort)) {
      return true;
    }
    if (opts.isDev && opts.devUrl) {
      try {
        if (parsed.origin === new URL(opts.devUrl).origin) return true;
      } catch {
        /* ignorar */
      }
    }
    return false;
  }

  // 2. Archivos estáticos empaquetados dentro de `dist/` o `electron/miniIsland.html`
  if (parsed.protocol === 'file:' && opts.appRootDir) {
    try {
      const targetFile = normalizePath(fileURLToPath(parsed));
      const allowedRoots = [
        normalizePath(path.join(opts.appRootDir, 'dist')),
        normalizePath(path.join(opts.appRootDir, 'electron')),
      ];
      return allowedRoots.some((root) => targetFile.startsWith(root + path.sep) || targetFile === root);
    } catch {
      return false;
    }
  }

  return false;
}

function isTrustedIpcEvent(event, opts = {}) {
  const url = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  return isTrustedAppUrl(url, opts);
}

function confineWindowNavigation(webContents, opts = {}, openExternal) {
  if (!webContents || typeof webContents.on !== 'function') return;
  webContents.on('will-navigate', (event, url) => {
    if (isTrustedAppUrl(url, opts)) return;
    event.preventDefault();
    if (typeof openExternal === 'function' && /^https?:\/\//i.test(url)) {
      void openExternal(url);
    }
  });
  webContents.on('will-redirect', (event, url) => {
    if (isTrustedAppUrl(url, opts)) return;
    event.preventDefault();
  });
}

module.exports = {
  isTrustedAppUrl,
  isTrustedIpcEvent,
  confineWindowNavigation,
};
