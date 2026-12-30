'use strict';

/**
 * electron/librespotManager.cjs — Versión CommonJS de runtime para el proceso principal Electron.
 * Gestiona el ciclo de vida del sidecar `librespot.exe` ("Auralis Studio") sin dependencias externas.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execSync } = require('node:child_process');

const DEFAULT_LIBRESPOT_DEVICE_NAME = 'Auralis Studio';
const DEFAULT_RESTART_DELAYS_MS = [2000, 5000, 10000];

function resolveLibrespotBinaryPath(opts) {
  const platform = opts.platform || process.platform;
  const binName = platform === 'win32' ? 'librespot.exe' : 'librespot';
  if (opts.isPackaged && opts.resourcesPath) {
    return path.join(opts.resourcesPath, 'bin', binName);
  }
  return path.join(opts.appPath, 'electron', 'bin', binName);
}

function buildLibrespotArgs(
  cacheDir,
  deviceName = DEFAULT_LIBRESPOT_DEVICE_NAME,
  needsOAuth = false
) {
  const args = [
    '--name',
    deviceName,
    '--device-type',
    'computer',
    '--bitrate',
    '320',
    '--enable-volume-normalisation',
    '--system-cache',
    cacheDir,
    '--cache',
    cacheDir,
  ];
  if (needsOAuth) {
    args.push('--enable-oauth');
  }
  return args;
}

function createLibrespotManager(opts) {
  const deviceName = opts.deviceName || DEFAULT_LIBRESPOT_DEVICE_NAME;
  const maxRestarts = typeof opts.maxRestarts === 'number' ? opts.maxRestarts : 3;
  const restartDelaysMs = Array.isArray(opts.restartDelaysMs)
    ? opts.restartDelaysMs
    : DEFAULT_RESTART_DELAYS_MS;
  const existsSync = opts.existsSync || fs.existsSync;
  const spawnFn = opts.spawnFn || spawn;
  const logger = opts.logger || console;
  const cacheDir = path.join(opts.userDataDir, 'librespot-cache');
  const binaryPath = resolveLibrespotBinaryPath({
    appPath: opts.appPath,
    resourcesPath: opts.resourcesPath,
    isPackaged: opts.isPackaged,
    platform: opts.platform,
  });

  let child = null;
  let status = 'stopped';
  let restartAttempts = 0;
  let lastError = null;
  let lastAccessToken = null;
  let stopping = false;
  let restartTimer = null;
  let stabilityTimer = null;
  let forceKillTimer = null;

  const getState = () => ({
    status,
    deviceName,
    binaryPath,
    pid: child && !child.killed ? (child.pid ?? null) : null,
    restartAttempts,
    lastError,
  });

  const emitStatus = () => {
    try {
      if (typeof opts.onStatusChange === 'function') opts.onStatusChange(getState());
    } catch {
      /* noop */
    }
  };

  const clearTimers = () => {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (stabilityTimer) {
      clearTimeout(stabilityTimer);
      stabilityTimer = null;
    }
    if (forceKillTimer) {
      clearTimeout(forceKillTimer);
      forceKillTimer = null;
    }
  };

  const scheduleRestart = () => {
    if (stopping) return;
    if (restartAttempts >= maxRestarts) {
      logger.warn(`[Librespot] Máximo de reinicios alcanzado (${maxRestarts}). Servicio detenido.`);
      status = 'stopped';
      emitStatus();
      return;
    }
    const delay =
      restartDelaysMs[restartAttempts] ?? restartDelaysMs[restartDelaysMs.length - 1] ?? 5000;
    restartAttempts += 1;
    logger.warn(
      `[Librespot] Proceso finalizado inesperadamente. Reintento ${restartAttempts}/${maxRestarts} en ${delay} ms.`
    );
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!stopping) start(lastAccessToken);
    }, delay);
    if (restartTimer.unref) restartTimer.unref();
  };

  const start = (accessToken) => {
    stopping = false;
    if (typeof accessToken === 'string' && accessToken.trim()) {
      lastAccessToken = accessToken.trim();
    }
    if (child && !child.killed && status === 'running') {
      return getState();
    }
    const platform = opts.platform || process.platform;
    if (!existsSync(binaryPath)) {
      const binName = platform === 'win32' ? 'librespot.exe' : 'librespot';
      const chmodHint = platform === 'win32' ? '' : ' (con permisos chmod +x)';
      status = 'missing-binary';
      lastError = `Binario no encontrado en ${binaryPath}`;
      logger.warn(
        `[Librespot] Binario no encontrado en ${binaryPath}. Coloca ${binName} en electron/bin/${binName}${chmodHint} para habilitar Spotify Connect nativo.`
      );
      emitStatus();
      return getState();
    }

    if (platform !== 'win32') {
      try {
        fs.accessSync(binaryPath, fs.constants.X_OK);
      } catch {
        try {
          fs.chmodSync(binaryPath, 0o755);
        } catch (err) {
          logger.warn(
            `[Librespot] No se pudo asignar permiso de ejecución (chmod +x) a ${binaryPath}: ${err && err.message ? err.message : String(err)
            }`
          );
        }
      }
    } else if (!opts.spawnFn) {
      // Evitar procesos librespot.exe duplicados en Windows (solo en runtime real, no en tests con mock)
      try {
        execSync('taskkill /IM librespot.exe /F', { stdio: 'ignore' });
      } catch {
        /* no había instancias previas */
      }
    }

    try {
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch {
      /* continuar */
    }

    try {
      const credentialsPath = path.join(cacheDir, 'credentials.json');
      const needsOAuth = !opts.spawnFn && !lastAccessToken && !existsSync(credentialsPath);
      const args = buildLibrespotArgs(cacheDir, deviceName, needsOAuth);
      const env = { ...process.env };
      if (lastAccessToken) {
        env.LIBRESPOT_ACCESS_TOKEN = lastAccessToken;
      }

      const proc = spawnFn(binaryPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
      });
      child = proc;
      status = 'running';
      lastError = null;
      emitStatus();

      let oauthOpened = false;
      const handleOAuthLine = (chunk) => {
        if (oauthOpened || typeof opts.onOAuthUrl !== 'function') return;
        const match = String(chunk || '').match(
          /Browse to:\s*(https:\/\/accounts\.spotify\.com\/authorize\S+)/i
        );
        if (match && match[1]) {
          oauthOpened = true;
          try {
            opts.onOAuthUrl(match[1]);
          } catch {
            /* ignorar */
          }
        }
      };

      if (proc.stdout && typeof proc.stdout.on === 'function') {
        proc.stdout.on('data', handleOAuthLine);
      }

      if (proc.stderr && typeof proc.stderr.on === 'function') {
        proc.stderr.on('data', (chunk) => {
          handleOAuthLine(chunk);
          const line = String(chunk || '').trim();
          if (line && /error|panic|failed/i.test(line)) {
            lastError = line.slice(0, 240);
            logger.warn(`[Librespot] ${lastError}`);
          }
        });
      }

      stabilityTimer = setTimeout(() => {
        if (child === proc && status === 'running') {
          restartAttempts = 0;
        }
      }, 30_000);
      if (stabilityTimer.unref) stabilityTimer.unref();

      proc.on('error', (err) => {
        lastError = err && err.message ? err.message : String(err);
        logger.error(`[Librespot] Error del proceso hijo: ${lastError}`);
        if (child === proc) child = null;
        status = 'stopped';
        emitStatus();
        scheduleRestart();
      });

      proc.on('exit', (code, signal) => {
        if (stabilityTimer) {
          clearTimeout(stabilityTimer);
          stabilityTimer = null;
        }
        if (child === proc) child = null;
        status = 'stopped';
        if (!stopping) {
          lastError = `Salió con código ${code ?? 'null'} (señal ${signal ?? 'none'})`;
          emitStatus();
          scheduleRestart();
        } else {
          emitStatus();
        }
      });

      logger.log(`[Librespot] Iniciado como "${deviceName}" (pid=${proc.pid ?? 'unknown'})`);
    } catch (err) {
      lastError = err && err.message ? err.message : String(err);
      status = 'stopped';
      logger.error(`[Librespot] No se pudo iniciar: ${lastError}`);
      emitStatus();
      scheduleRestart();
    }

    return getState();
  };

  const stop = () => {
    stopping = true;
    clearTimers();
    const proc = child;
    child = null;
    if (proc && !proc.killed) {
      const platform = opts.platform || process.platform;
      try {
        if (platform === 'win32' && proc.pid && !opts.spawnFn) {
          execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: 'ignore' });
        } else {
          proc.kill('SIGTERM');
        }
      } catch {
        try {
          proc.kill();
        } catch {
          /* ignorar */
        }
      }
      forceKillTimer = setTimeout(() => {
        try {
          if (!proc.killed) proc.kill('SIGKILL');
        } catch {
          /* ignorar */
        }
      }, 800);
      if (forceKillTimer.unref) forceKillTimer.unref();
    }
    if (status === 'running') status = 'stopped';
    emitStatus();
    return getState();
  };

  const restart = async (accessToken) => {
    stop();
    restartAttempts = 0;
    stopping = false;
    await new Promise((r) => setTimeout(r, 150));
    return start(accessToken);
  };

  return {
    start,
    stop,
    restart,
    getState,
    binaryPath,
  };
}

module.exports = {
  DEFAULT_LIBRESPOT_DEVICE_NAME,
  DEFAULT_RESTART_DELAYS_MS,
  resolveLibrespotBinaryPath,
  buildLibrespotArgs,
  createLibrespotManager,
};