'use strict';

/**
 * electron/localFolderScanner.cjs — Escáner recursivo de carpetas locales de música
 * (inspirado en Square LocalLibrary.kt) con emparejamiento automático de archivos `.lrc`.
 */

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus']);
const MAX_FILES = 2500;
const MAX_DEPTH = 6;

function parseFilenameMetadata(fileName) {
  const base = fileName.replace(/\.[^/.]+$/, '').trim();
  const parts = base.split(/\s+-\s+/);
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || 'Archivo local',
      title: parts.slice(1).join(' - ').trim() || base,
    };
  }
  return { artist: 'Archivo local', title: base };
}

function readAdjacentLrc(audioFilePath) {
  try {
    const lrcPath = audioFilePath.replace(/\.[^/.]+$/, '.lrc');
    if (fs.existsSync(lrcPath)) {
      const stat = fs.statSync(lrcPath);
      if (stat.size > 0 && stat.size <= 256 * 1024) {
        return fs.readFileSync(lrcPath, 'utf8');
      }
    }
  } catch {
    /* ignorar */
  }
  return undefined;
}

function walkDirectory(dirPath, depth, out) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (out.length >= MAX_FILES) break;
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkDirectory(fullPath, depth + 1, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXTENSIONS.has(ext)) continue;
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      const { artist, title } = parseFilenameMetadata(entry.name);
      const album = path.basename(dirPath);
      out.push({
        path: fullPath,
        fileUrl: pathToFileURL(fullPath).href,
        title,
        artist,
        album,
        format: ext.slice(1).toUpperCase(),
        sizeBytes: stat.size,
        lrcText: readAdjacentLrc(fullPath),
      });
    }
  }
}

function scanMusicFolders(folders) {
  const results = [];
  const seenPaths = new Set();
  for (const folder of folders) {
    if (typeof folder !== 'string' || !folder.trim()) continue;
    const normalized = path.resolve(folder);
    if (!fs.existsSync(normalized)) continue;
    const collected = [];
    walkDirectory(normalized, 0, collected);
    for (const item of collected) {
      if (seenPaths.has(item.path)) continue;
      seenPaths.add(item.path);
      results.push(item);
    }
  }
  return results;
}

module.exports = { scanMusicFolders };
