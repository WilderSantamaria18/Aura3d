'use strict';

/**
 * electron/memoryTrim.cjs — Optimización de RAM a nivel de SO (Windows + Linux)
 * e icono multiplataforma de ventana.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const TRIM_COOLDOWN_MS = 25_000;
let lastTrimMs = 0;

/**
 * Resuelve la ruta al icono oficial de la ventana (crítico en Linux X11/Wayland
 * donde Electron no hereda automáticamente el icono del paquete .deb/.AppImage).
 */
function resolveWindowIconPath(appRootDir) {
  if (!appRootDir) return undefined;
  const candidates = [
    path.join(appRootDir, 'public', 'icon-512.png'),
    path.join(appRootDir, 'dist', 'icon-512.png'),
    path.join(appRootDir, 'public', 'icon-192.png'),
    path.join(appRootDir, 'dist', 'icon-192.png'),
  ];
  return candidates.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

/**
 * Compacta el Working Set de los procesos de Electron en Windows (K32EmptyWorkingSet)
 * sin bloquear el hilo principal ni afectar buffers activos de audio.
 * En Linux/macOS degrada de forma segura llamando a global.gc() si está disponible.
 */
function trimProcessWorkingSet(pids = [], options = {}) {
  const force = Boolean(options.force);
  const now = Date.now();
  if (!force && now - lastTrimMs < TRIM_COOLDOWN_MS) {
    return Promise.resolve({ ok: true, skipped: true });
  }
  lastTrimMs = now;

  try {
    if (typeof global.gc === 'function') {
      global.gc();
    }
  } catch {
    /* ignorar */
  }

  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: true, platform: process.platform });
  }

  const safePids = Array.from(
    new Set(
      [process.pid, ...(Array.isArray(pids) ? pids : [])]
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 12);

  if (safePids.length === 0) {
    return Promise.resolve({ ok: true, trimmed: 0 });
  }

  const psScript = [
    'Add-Type -MemberDefinition @\'',
    '[DllImport("kernel32.dll")] public static extern bool K32EmptyWorkingSet(IntPtr hProcess);',
    '[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int access, bool inherit, int pid);',
    '[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);',
    '\'@ -Name WinMem -Namespace Aura -PassThru | Out-Null',
    `$pids = @(${safePids.join(',')})`,
    'foreach ($p in $pids) {',
    '  $h = [Aura.WinMem]::OpenProcess(0x0500, $false, $p)',
    '  if ($h -ne [IntPtr]::Zero) { [Aura.WinMem]::K32EmptyWorkingSet($h) | Out-Null; [Aura.WinMem]::CloseHandle($h) | Out-Null }',
    '}',
  ].join('\n');

  return new Promise((resolve) => {
    try {
      const child = execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
        { timeout: 4000, windowsHide: true },
        () => resolve({ ok: true, trimmed: safePids.length })
      );
      child.unref?.();
    } catch {
      resolve({ ok: false, trimmed: 0 });
    }
  });
}

module.exports = {
  resolveWindowIconPath,
  trimProcessWorkingSet,
};
