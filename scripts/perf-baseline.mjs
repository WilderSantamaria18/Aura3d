#!/usr/bin/env node
/**
 * scripts/perf-baseline.mjs
 * Mide y guarda la línea base de rendimiento de Auralis Studio / Aura3D:
 * - Tamaños de chunks JS y CSS en dist/assets/
 * - Comprobación contra Performance Budgets (Fase 1 del Plan de 20 Fases)
 * - Latencia del backend local (/api/health) si está activo
 *
 * Uso:
 *   node scripts/perf-baseline.mjs           # Muestra reporte en consola
 *   node scripts/perf-baseline.mjs --save    # Guarda snapshot JSON en perf-baselines/
 *   node scripts/perf-baseline.mjs --strict  # Falla (exit 1) si se superan presupuestos críticos
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_ASSETS = path.join(ROOT, 'dist', 'assets');
const PKG_PATH = path.join(ROOT, 'package.json');
const OUT_DIR = path.join(ROOT, 'perf-baselines');

const args = new Set(process.argv.slice(2));
const shouldSave = args.has('--save');
const strictMode = args.has('--strict');

const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
const version = pkg.version || '0.0.0';

/** Presupuestos objetivo al completar el Plan de 20 Fases (en KB sin comprimir) */
const BUDGETS_KB = {
  entryIndexJs: 190,
  playerStoreJs: 70,
  vendorMotionJs: 65,
  entryIndexCss: 140,
  totalJs: 2200,
  totalCss: 320,
};

function toKb(bytes) {
  return Math.round((bytes / 1024) * 10) / 10;
}

function scanDistAssets() {
  if (!fs.existsSync(DIST_ASSETS)) {
    console.error('[perf-baseline] No existe dist/assets/. Ejecuta `npm run build` primero.');
    process.exit(1);
  }
  const files = fs
    .readdirSync(DIST_ASSETS)
    .map((name) => {
      const fullPath = path.join(DIST_ASSETS, name);
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) return null;
      return {
        name,
        bytes: stat.size,
        kb: toKb(stat.size),
        ext: path.extname(name).toLowerCase(),
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.bytes - a.bytes);

  const jsFiles = files.filter((f) => f.ext === '.js');
  const cssFiles = files.filter((f) => f.ext === '.css');

  const findChunk = (regex) => files.find((f) => regex.test(f.name)) || null;

  const entryIndexJs = findChunk(/^index-[A-Za-z0-9_-]+\.js$/);
  const playerStoreJs = findChunk(/^playerStore-[A-Za-z0-9_-]+\.js$/);
  const vendorMotionJs = findChunk(/^vendor-motion-[A-Za-z0-9_-]+\.js$/);
  const vendorReactJs = findChunk(/^vendor-react-[A-Za-z0-9_-]+\.js$/);
  const entryIndexCss = findChunk(/^index-[A-Za-z0-9_-]+\.css$/);
  const linerShellJs = findChunk(/^LinerShell-[A-Za-z0-9_-]+\.js$/);
  const liquidShellJs = findChunk(/^LiquidGlassShell-[A-Za-z0-9_-]+\.js$/);

  const totalJsKb = toKb(jsFiles.reduce((acc, f) => acc + f.bytes, 0));
  const totalCssKb = toKb(cssFiles.reduce((acc, f) => acc + f.bytes, 0));

  return {
    fileCount: files.length,
    jsCount: jsFiles.length,
    cssCount: cssFiles.length,
    totalJsKb,
    totalCssKb,
    keyChunksKb: {
      entryIndexJs: entryIndexJs?.kb ?? 0,
      playerStoreJs: playerStoreJs?.kb ?? 0,
      vendorMotionJs: vendorMotionJs?.kb ?? 0,
      vendorReactJs: vendorReactJs?.kb ?? 0,
      entryIndexCss: entryIndexCss?.kb ?? 0,
      linerShellJs: linerShellJs?.kb ?? 0,
      liquidShellJs: liquidShellJs?.kb ?? 0,
    },
    top15: files.slice(0, 15).map((f) => ({ name: f.name, kb: f.kb })),
  };
}

function scanSourceSizes() {
  const targets = [
    'server/index.js',
    'src/index.css',
    'src/styles/linerTheme.css',
    'src/stores/playerStore.ts',
    'src/services/audioEngine.ts',
    'src/components/Player/GlobalYouTubePlayer.tsx',
    'src/hooks/useSpotifyPlayer.ts',
    'src/components/Lyrics/LyricsPanel.tsx',
    'electron/main.cjs',
  ];
  const result = {};
  for (const rel of targets) {
    const abs = path.join(ROOT, rel);
    result[rel] = fs.existsSync(abs) ? toKb(fs.statSync(abs).size) : 0;
  }
  return result;
}

async function probeBackendHealth() {
  const t0 = performance.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch('http://localhost:4000/api/health', { signal: controller.signal });
    clearTimeout(timer);
    const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
    return { reachable: res.ok, status: res.status, latencyMs };
  } catch {
    return { reachable: false, status: 0, latencyMs: null };
  }
}

async function main() {
  const bundle = scanDistAssets();
  const sourcesKb = scanSourceSizes();
  const backend = await probeBackendHealth();

  const checks = [
    { key: 'entryIndexJs', actual: bundle.keyChunksKb.entryIndexJs, budget: BUDGETS_KB.entryIndexJs },
    { key: 'playerStoreJs', actual: bundle.keyChunksKb.playerStoreJs, budget: BUDGETS_KB.playerStoreJs },
    { key: 'vendorMotionJs', actual: bundle.keyChunksKb.vendorMotionJs, budget: BUDGETS_KB.vendorMotionJs },
    { key: 'entryIndexCss', actual: bundle.keyChunksKb.entryIndexCss, budget: BUDGETS_KB.entryIndexCss },
    { key: 'totalJs', actual: bundle.totalJsKb, budget: BUDGETS_KB.totalJs },
    { key: 'totalCss', actual: bundle.totalCssKb, budget: BUDGETS_KB.totalCss },
  ].map((c) => ({
    ...c,
    deltaKb: Math.round((c.actual - c.budget) * 10) / 10,
    pass: c.actual <= c.budget,
  }));

  const snapshot = {
    version,
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    dependenciesCount: Object.keys(pkg.dependencies || {}).length,
    devDependenciesCount: Object.keys(pkg.devDependencies || {}).length,
    bundle,
    sourcesKb,
    backend,
    budgetsKb: BUDGETS_KB,
    checks,
  };

  console.log(`\n=== Auralis Studio Perf Baseline (v${version}) ===`);
  console.log(`Chunks: ${bundle.jsCount} JS (${bundle.totalJsKb} KB) | ${bundle.cssCount} CSS (${bundle.totalCssKb} KB)`);
  console.log(`Deps: ${snapshot.dependenciesCount} prod / ${snapshot.devDependenciesCount} dev`);
  console.log(
    `Backend :4000: ${backend.reachable ? `OK (${backend.latencyMs} ms)` : 'no activo en este momento'}`
  );
  console.log('\nPresupuestos objetivo (Plan 20 Fases):');
  for (const c of checks) {
    const icon = c.pass ? 'PASS' : 'OVER';
    const sign = c.deltaKb > 0 ? `+${c.deltaKb}` : `${c.deltaKb}`;
    console.log(`  [${icon}] ${c.key.padEnd(16)} ${String(c.actual).padStart(7)} KB / ${c.budget} KB (${sign} KB)`);
  }

  if (shouldSave) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const fileName = `baseline-v${version}.json`;
    const filePath = path.join(OUT_DIR, fileName);
    fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    fs.writeFileSync(path.join(OUT_DIR, 'latest.json'), JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    console.log(`\nSnapshot guardado en: perf-baselines/${fileName}`);
  }

  if (strictMode && checks.some((c) => !c.pass)) {
    process.exit(1);
  }
}

void main();
