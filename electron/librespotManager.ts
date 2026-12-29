import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

export type LibrespotStatus = 'running' | 'stopped' | 'missing-binary';

export interface LibrespotState {
  status: LibrespotStatus;
  deviceName: string;
  binaryPath: string;
  pid: number | null;
  restartAttempts: number;
  lastError: string | null;
}

export interface LibrespotManagerOptions {
  userDataDir: string;
  appPath: string;
  resourcesPath?: string;
  isPackaged?: boolean;
  platform?: NodeJS.Platform;
  deviceName?: string;
  maxRestarts?: number;
  restartDelaysMs?: number[];
  existsSync?: (p: string) => boolean;
  spawnFn?: typeof spawn;
  onStatusChange?: (state: LibrespotState) => void;
  logger?: Pick<Console, 'log' | 'warn' | 'error'>;
}

export const DEFAULT_LIBRESPOT_DEVICE_NAME = 'Auralis Studio';
export const DEFAULT_RESTART_DELAYS_MS = [2000, 5000, 10000];

export function resolveLibrespotBinaryPath(opts: {
  appPath: string;
  resourcesPath?: string;
  isPackaged?: boolean;
  platform?: NodeJS.Platform;
}): string {
  const platform = opts.platform ?? process.platform;
  const binName = platform === 'win32' ? 'librespot.exe' : 'librespot';
  if (opts.isPackaged && opts.resourcesPath) {
    return path.join(opts.resourcesPath, 'bin', binName);
  }
  return path.join(opts.appPath, 'electron', 'bin', binName);
}

export function buildLibrespotArgs(
  cacheDir: string,
  deviceName = DEFAULT_LIBRESPOT_DEVICE_NAME
): string[] {
  return [
    '--name',
    deviceName,
    '--device-type',
    'computer',
    '--bitrate',
    '320',
    '--enable-volume-normalisation',
    '--cache',
    cacheDir,
  ];
}

export function createLibrespotManager(opts: LibrespotManagerOptions) {
  const deviceName = opts.deviceName || DEFAULT_LIBRESPOT_DEVICE_NAME;
  const maxRestarts = opts.maxRestarts ?? 3;
  const restartDelaysMs = opts.restartDelaysMs ?? DEFAULT_RESTART_DELAYS_MS;
  const existsSync = opts.existsSync ?? fs.existsSync;
  const spawnFn = opts.spawnFn ?? spawn;
  const logger = opts.logger ?? console;
  const cacheDir = path.join(opts.userDataDir, 'librespot-cache');
  const binaryPath = resolveLibrespotBinaryPath({
    appPath: opts.appPath,
    resourcesPath: opts.resourcesPath,
    isPackaged: opts.isPackaged,
    platform: opts.platform,
  });

  let child: ChildProcess | null = null;
  let status: LibrespotStatus = 'stopped';
  let restartAttempts = 0;
  let lastError: string | null = null;
  let stopping = false;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let stabilityTimer: ReturnType<typeof setTimeout> | null = null;
  let forceKillTimer: ReturnType<typeof setTimeout> | null = null;

  const getState = (): LibrespotState => ({
    status,
    deviceName,
    binaryPath,
    pid: child && !child.killed ? (child.pid ?? null) : null,
    restartAttempts,
    lastError,
  });

  const emitStatus = () => {
    try {
      opts.onStatusChange?.(getState());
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
      logger.warn(
        `[Librespot] Máximo de reinicios alcanzado (${maxRestarts}). Servicio detenido.`
      );
      status = 'stopped';
      emitStatus();
      return;
    }
    const delay = restartDelaysMs[restartAttempts] ?? restartDelaysMs[restartDelaysMs.length - 1] ?? 5000;
    restartAttempts += 1;
    logger.warn(
      `[Librespot] Proceso finalizado inesperadamente. Reintento ${restartAttempts}/${maxRestarts} en ${delay} ms.`
    );
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!stopping) start();
    }, delay);
    (restartTimer as { unref?: () => void }).unref?.();
  };

  const start = (): LibrespotState => {
    stopping = false;
    if (child && !child.killed && status === 'running') {
      return getState();
    }
    const platform = opts.platform ?? process.platform;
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
            `[Librespot] No se pudo asignar permiso de ejecución (chmod +x) a ${binaryPath}: ${
              err instanceof Error ? err.message : String(err)
            }`
          );
        }
      }
    }

    try {
      fs.mkdirSync(cacheDir, { recursive: true });
    } catch {
      /* continuar */
    }

    try {
      const args = buildLibrespotArgs(cacheDir, deviceName);
      const proc = spawnFn(binaryPath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child = proc;
      status = 'running';
      lastError = null;
      emitStatus();

      proc.stderr?.on('data', (chunk: Buffer) => {
        const line = chunk.toString('utf8').trim();
        if (line && /error|panic|failed/i.test(line)) {
          lastError = line.slice(0, 240);
          logger.warn(`[Librespot] ${line.slice(0, 240)}`);
        }
      });

      stabilityTimer = setTimeout(() => {
        if (child === proc && status === 'running') {
          restartAttempts = 0;
        }
      }, 30_000);
      (stabilityTimer as { unref?: () => void }).unref?.();

      proc.on('error', (err) => {
        lastError = err?.message || String(err);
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
      lastError = err instanceof Error ? err.message : String(err);
      status = 'stopped';
      logger.error(`[Librespot] No se pudo iniciar: ${lastError}`);
      emitStatus();
      scheduleRestart();
    }

    return getState();
  };

  const stop = (): LibrespotState => {
    stopping = true;
    clearTimers();
    const proc = child;
    child = null;
    if (proc && !proc.killed) {
      try {
        proc.kill('SIGTERM');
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
      (forceKillTimer as { unref?: () => void }).unref?.();
    }
    if (status === 'running') status = 'stopped';
    emitStatus();
    return getState();
  };

  const restart = async (): Promise<LibrespotState> => {
    stop();
    restartAttempts = 0;
    stopping = false;
    await new Promise((r) => setTimeout(r, 150));
    return start();
  };

  return {
    start,
    stop,
    restart,
    getState,
    binaryPath,
  };
}
