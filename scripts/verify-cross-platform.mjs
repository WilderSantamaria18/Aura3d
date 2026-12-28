/**
 * scripts/verify-cross-platform.mjs — Auditoría de compilación Electron Windows + Linux:
 *  1. Verifica que TODOS los imports/requires relativos en src/, server/ y electron/ coincidan
 *     EXACTAMENTE en mayúsculas/minúsculas con el archivo real en disco (crítico para Linux ext4).
 *  2. Verifica que todos los archivos requeridos por electron-builder.yml existan.
 *  3. Valida los helpers multiplataforma (resolveYtDlpBinaryName y resolveWindowIconPath).
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { resolveYtDlpBinaryName } from '../server/utils/mochyStreamUtils.js';

const require = createRequire(import.meta.url);
const { resolveWindowIconPath } = require('../electron/memoryTrim.cjs');

const ROOT = process.cwd();
const SCAN_DIRS = ['src', 'server', 'electron'];
const EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const RESOLVE_EXTS = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.json'];

const dirCache = new Map();
function listDirExact(dir) {
  if (!dirCache.has(dir)) {
    try {
      dirCache.set(dir, new Set(fs.readdirSync(dir)));
    } catch {
      dirCache.set(dir, new Set());
    }
  }
  return dirCache.get(dir);
}

function walkFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'release' || e.name === '.git') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(full, out);
    else if (EXTS.has(path.extname(e.name))) out.push(full);
  }
  return out;
}

function checkExactCasePath(absCandidate) {
  const rel = path.relative(ROOT, absCandidate);
  if (rel.startsWith('..')) return { exists: true, exact: true };
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = ROOT;
  for (const part of parts) {
    const names = listDirExact(cur);
    if (!names.has(part)) {
      const lowerMatch = [...names].find((n) => n.toLowerCase() === part.toLowerCase());
      if (lowerMatch) {
        return { exists: true, exact: false, expected: lowerMatch, got: part };
      }
      return { exists: false, exact: false };
    }
    cur = path.join(cur, part);
  }
  return { exists: true, exact: true };
}

const IMPORT_RE =
  /(?:import\s+(?:[^'"]*\s+from\s+)?|export\s+(?:[^'"]*\s+from\s+)?|require\s*\(\s*|import\s*\(\s*)['"](\.[^'"]+)['"]/g;

const mismatches = [];
for (const dir of SCAN_DIRS) {
  const files = walkFiles(path.join(ROOT, dir));
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    let m;
    IMPORT_RE.lastIndex = 0;
    while ((m = IMPORT_RE.exec(text)) !== null) {
      const spec = m[1].split('?')[0].split('#')[0];
      if (!spec.startsWith('.')) continue;
      const base = path.resolve(path.dirname(file), spec);
      let matched = false;
      for (const ext of RESOLVE_EXTS) {
        const res = checkExactCasePath(base + ext);
        if (res.exists && !res.exact) {
          mismatches.push({
            file: path.relative(ROOT, file),
            spec,
            got: res.got,
            expected: res.expected,
          });
          matched = true;
          break;
        }
        if (res.exists && res.exact) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        // Probar index.* en directorio
        for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']) {
          const res = checkExactCasePath(path.join(base, `index${ext}`));
          if (res.exists && !res.exact) {
            mismatches.push({
              file: path.relative(ROOT, file),
              spec,
              got: res.got,
              expected: res.expected,
            });
            break;
          }
          if (res.exists && res.exact) break;
        }
      }
    }
  }
}

const requiredFiles = [
  'electron/main.cjs',
  'electron/preload.cjs',
  'electron/memoryTrim.cjs',
  'electron/miniIsland.html',
  'electron/miniIslandPreload.cjs',
  'electron-builder.yml',
  'public/icon-512.png',
  'public/icon-192.png',
  'public/brand-logo.png',
];

const missingFiles = requiredFiles.filter((f) => !checkExactCasePath(path.join(ROOT, f)).exact);
const iconPath = resolveWindowIconPath(ROOT);

if (resolveYtDlpBinaryName('linux') !== 'yt-dlp' || resolveYtDlpBinaryName('win32') !== 'yt-dlp.exe') {
  console.error('[verify-cross-platform] ERROR: resolveYtDlpBinaryName falló');
  process.exit(1);
}

if (missingFiles.length > 0) {
  console.error('[verify-cross-platform] Archivos requeridos faltantes:', missingFiles);
  process.exit(1);
}

if (mismatches.length > 0) {
  console.error('[verify-cross-platform] Imports con mayúsculas/minúsculas incompatibles con Linux:');
  for (const mm of mismatches) {
    console.error(`  - ${mm.file}: "${mm.spec}" (${mm.got} !== ${mm.expected})`);
  }
  process.exit(1);
}

console.log(
  `[verify-cross-platform] OK — 0 errores case-sensitive, icono=${iconPath ? path.relative(ROOT, iconPath) : 'none'}, yt-dlp win32/linux OK.`
);
