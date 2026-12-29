'use strict';

/**
 * electron/secureVault.cjs — Bóveda cifrada multiplataforma para tokens OAuth (YouTube / Spotify).
 *
 * - Windows: DPAPI vía Electron `safeStorage` (`AURA_SS1:`).
 * - macOS: Keychain vía `safeStorage` (`AURA_SS1:`).
 * - Linux con llavero activo (`gnome-keyring` / `kwallet`): vía `safeStorage` (`AURA_SS1:`).
 * - Linux minimalista sin llavero (`safeStorage.isEncryptionAvailable() === false`):
 *   fallback limpio AES-256-GCM (`AURA_FB1:`) con clave aleatoria local (`mode: 0o600`)
 *   para que nunca falle guardar ni restaurar la sesión de YouTube/Spotify.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SAFE_STORAGE_PREFIX = Buffer.from('AURA_SS1:', 'ascii');
const FALLBACK_PREFIX = Buffer.from('AURA_FB1:', 'ascii');
const KEY_FILENAME = '.local-key';

function hasPrefix(buf, prefix) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= prefix.length &&
    buf.subarray(0, prefix.length).equals(prefix)
  );
}

function createSecureVault({
  userDataDir,
  safeStorage = null,
  platform = process.platform,
  logger = console,
}) {
  const vaultDir = path.join(userDataDir, 'vault');
  const keyPath = path.join(vaultDir, KEY_FILENAME);
  let fallbackKeyCache = null;
  let loggedFallbackWarning = false;

  const ensureVaultDir = () => {
    fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 });
  };

  const getVaultFile = (key) => {
    const safeKey = String(key || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!safeKey) return null;
    ensureVaultDir();
    return path.join(vaultDir, `${safeKey}.bin`);
  };

  const isSafeStorageAvailable = () => {
    try {
      return Boolean(
        safeStorage &&
          typeof safeStorage.isEncryptionAvailable === 'function' &&
          safeStorage.isEncryptionAvailable() &&
          typeof safeStorage.encryptString === 'function' &&
          typeof safeStorage.decryptString === 'function'
      );
    } catch {
      return false;
    }
  };

  const logFallbackOnce = (reason) => {
    if (loggedFallbackWarning) return;
    loggedFallbackWarning = true;
    logger?.warn?.(
      `[SecureVault] safeStorage no disponible en ${platform} (${reason}). Usando fallback local AES-256-GCM (mode 0600) para conservar sesiones.`
    );
  };

  const getOrCreateFallbackKey = () => {
    if (fallbackKeyCache) return fallbackKeyCache;
    ensureVaultDir();
    try {
      if (fs.existsSync(keyPath)) {
        const existing = fs.readFileSync(keyPath);
        if (existing.length === 32) {
          fallbackKeyCache = existing;
          return fallbackKeyCache;
        }
      }
    } catch {
      /* regenerar si no se pudo leer */
    }
    const generated = crypto.randomBytes(32);
    const tmpPath = `${keyPath}.tmp`;
    fs.writeFileSync(tmpPath, generated, { mode: 0o600 });
    fs.renameSync(tmpPath, keyPath);
    try {
      fs.chmodSync(keyPath, 0o600);
    } catch {
      /* ignorar en Windows */
    }
    fallbackKeyCache = generated;
    return fallbackKeyCache;
  };

  const encryptWithFallback = (plain) => {
    const key = getOrCreateFallbackKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([FALLBACK_PREFIX, iv, authTag, encrypted]);
  };

  const decryptWithFallback = (payload) => {
    if (payload.length < 12 + 16) return null;
    try {
      const key = getOrCreateFallbackKey();
      const iv = payload.subarray(0, 12);
      const authTag = payload.subarray(12, 28);
      const ciphertext = payload.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      return null;
    }
  };

  const encrypt = (plain) => {
    const value = String(plain);
    if (isSafeStorageAvailable()) {
      try {
        const enc = safeStorage.encryptString(value);
        return Buffer.concat([SAFE_STORAGE_PREFIX, Buffer.from(enc)]);
      } catch (err) {
        logFallbackOnce(err?.message || 'encryptString falló');
      }
    } else {
      logFallbackOnce('sin llavero activo');
    }
    return encryptWithFallback(value);
  };

  const decrypt = (input) => {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (hasPrefix(buf, SAFE_STORAGE_PREFIX)) {
      if (!isSafeStorageAvailable()) return null;
      try {
        return safeStorage.decryptString(buf.subarray(SAFE_STORAGE_PREFIX.length));
      } catch {
        return null;
      }
    }
    if (hasPrefix(buf, FALLBACK_PREFIX)) {
      return decryptWithFallback(buf.subarray(FALLBACK_PREFIX.length));
    }
    // Compatibilidad con archivos heredados sin prefijo
    if (isSafeStorageAvailable()) {
      try {
        return safeStorage.decryptString(buf);
      } catch {
        /* intentar UTF-8 */
      }
    }
    try {
      return buf.toString('utf8');
    } catch {
      return null;
    }
  };

  const set = (key, value) => {
    const file = getVaultFile(key);
    if (!file || typeof value !== 'string') return false;
    try {
      const data = encrypt(value);
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, data, { mode: 0o600 });
      fs.renameSync(tmp, file);
      try {
        fs.chmodSync(file, 0o600);
      } catch {
        /* ignorar en Windows */
      }
      return true;
    } catch {
      return false;
    }
  };

  const get = (key) => {
    const file = getVaultFile(key);
    if (!file || !fs.existsSync(file)) return null;
    try {
      const buf = fs.readFileSync(file);
      return decrypt(buf);
    } catch {
      return null;
    }
  };

  const del = (key) => {
    const file = getVaultFile(key);
    if (!file) return false;
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  };

  const asSafeStorageBridge = () => ({
    isEncryptionAvailable: () => true,
    encryptString: (plain) => encrypt(plain),
    decryptString: (buf) => {
      const out = decrypt(buf);
      if (out === null) {
        throw new Error('No se pudo descifrar el dato del vault');
      }
      return out;
    },
  });

  return {
    encrypt,
    decrypt,
    set,
    get,
    delete: del,
    isSafeStorageAvailable,
    asSafeStorageBridge,
  };
}

module.exports = {
  SAFE_STORAGE_PREFIX,
  FALLBACK_PREFIX,
  createSecureVault,
};
