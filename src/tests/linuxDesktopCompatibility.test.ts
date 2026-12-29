import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createLibrespotManager,
  resolveLibrespotBinaryPath,
} from '../../electron/librespotManager';

const require = createRequire(import.meta.url);
const {
  createSecureVault,
  SAFE_STORAGE_PREFIX,
  FALLBACK_PREFIX,
} = require('../../electron/secureVault.cjs') as {
  SAFE_STORAGE_PREFIX: Buffer;
  FALLBACK_PREFIX: Buffer;
  createSecureVault: (opts: {
    userDataDir: string;
    safeStorage?: {
      isEncryptionAvailable: () => boolean;
      encryptString: (s: string) => Buffer;
      decryptString: (b: Buffer) => string;
    } | null;
    platform?: NodeJS.Platform;
    logger?: { warn?: (...a: unknown[]) => void };
  }) => {
    encrypt: (s: string) => Buffer;
    decrypt: (b: Buffer) => string | null;
    set: (k: string, v: string) => boolean;
    get: (k: string) => string | null;
    delete: (k: string) => boolean;
    asSafeStorageBridge: () => {
      isEncryptionAvailable: () => boolean;
      encryptString: (s: string) => Buffer;
      decryptString: (b: Buffer) => string;
    };
  };
};

describe('Compatibilidad Linux · librespot', () => {
  it('selecciona librespot.exe en Windows y librespot (sin .exe) en Linux', () => {
    expect(
      resolveLibrespotBinaryPath({ appPath: '/app', isPackaged: false, platform: 'win32' })
    ).toBe(path.join('/app', 'electron', 'bin', 'librespot.exe'));
    expect(
      resolveLibrespotBinaryPath({ appPath: '/app', isPackaged: false, platform: 'linux' })
    ).toBe(path.join('/app', 'electron', 'bin', 'librespot'));

    expect(
      resolveLibrespotBinaryPath({
        appPath: '/app',
        resourcesPath: '/opt/aura/resources',
        isPackaged: true,
        platform: 'linux',
      })
    ).toBe(path.join('/opt/aura/resources', 'bin', 'librespot'));
  });

  it('en Linux reporta missing-binary con aviso claro de chmod +x cuando no existe', () => {
    const warn = vi.fn();
    const mgr = createLibrespotManager({
      userDataDir: '/tmp/aura-linux-test',
      appPath: '/tmp/app',
      platform: 'linux',
      existsSync: () => false,
      logger: { log: vi.fn(), warn, error: vi.fn() },
    });

    const st = mgr.start();
    expect(st.status).toBe('missing-binary');
    expect(st.binaryPath).toBe(path.join('/tmp/app', 'electron', 'bin', 'librespot'));
    expect(warn.mock.calls[0]?.[0]).toContain('chmod +x');
    expect(warn.mock.calls[0]?.[0]).not.toContain('librespot.exe');
  });
});

describe('Compatibilidad Linux · safeStorage fallback (secureVault.cjs)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-vault-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignorar */
    }
  });

  it('usa safeStorage (AURA_SS1:) cuando el llavero/DPAPI está disponible', () => {
    const encryptString = vi.fn((s: string) => Buffer.from(`enc:${s}`, 'utf8'));
    const decryptString = vi.fn((b: Buffer) => b.toString('utf8').replace(/^enc:/, ''));

    const vault = createSecureVault({
      userDataDir: tmpDir,
      platform: 'win32',
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString,
        decryptString,
      },
    });

    expect(vault.set('yt_tokens', '{"refresh_token":"abc"}')).toBe(true);
    const raw = fs.readFileSync(path.join(tmpDir, 'vault', 'yt_tokens.bin'));
    expect(raw.subarray(0, SAFE_STORAGE_PREFIX.length).equals(SAFE_STORAGE_PREFIX)).toBe(true);
    expect(encryptString).toHaveBeenCalledTimes(1);
    expect(vault.get('yt_tokens')).toBe('{"refresh_token":"abc"}');
  });

  it('en Linux minimalista sin llavero usa fallback cifrado AES-256-GCM (AURA_FB1:) sin fallar', () => {
    const warn = vi.fn();
    const vault = createSecureVault({
      userDataDir: tmpDir,
      platform: 'linux',
      safeStorage: {
        isEncryptionAvailable: () => false,
        encryptString: vi.fn(),
        decryptString: vi.fn(),
      },
      logger: { warn },
    });

    const secret = '{"access_token":"sp_tok_123","refresh_token":"sp_ref_456"}';
    expect(vault.set('spotify_session', secret)).toBe(true);

    const raw = fs.readFileSync(path.join(tmpDir, 'vault', 'spotify_session.bin'));
    expect(raw.subarray(0, FALLBACK_PREFIX.length).equals(FALLBACK_PREFIX)).toBe(true);
    expect(raw.toString('utf8')).not.toContain('sp_tok_123');
    expect(vault.get('spotify_session')).toBe(secret);
    expect(warn).toHaveBeenCalledTimes(1);

    // Bridge para server/index.js también funciona transparentemente
    const bridge = vault.asSafeStorageBridge();
    expect(bridge.isEncryptionAvailable()).toBe(true);
    const encBuf = bridge.encryptString('yt_secret');
    expect(bridge.decryptString(encBuf)).toBe('yt_secret');
  });

  it('puede descifrar un token guardado en fallback aunque el llavero se active después', () => {
    let keyringReady = false;
    const vault = createSecureVault({
      userDataDir: tmpDir,
      platform: 'linux',
      safeStorage: {
        isEncryptionAvailable: () => keyringReady,
        encryptString: (s: string) => Buffer.from(`kr:${s}`, 'utf8'),
        decryptString: (b: Buffer) => b.toString('utf8').replace(/^kr:/, ''),
      },
      logger: { warn: vi.fn() },
    });

    expect(vault.set('yt_tokens', 'saved-without-keyring')).toBe(true);
    keyringReady = true;
    expect(vault.get('yt_tokens')).toBe('saved-without-keyring');
  });
});
