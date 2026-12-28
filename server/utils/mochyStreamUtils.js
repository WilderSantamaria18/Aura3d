/**
 * server/utils/mochyStreamUtils.js — Port 1:1 de `Mochy-Desktop`
 * (`core/src/youtube/innertube.rs::supported_audio_mime` y `core/src/youtube/proxy.rs::patch_fmp4_init`)
 * más utilidades multiplataforma Windows/Linux.
 */

/**
 * Resuelve el nombre correcto del binario yt-dlp según sistema operativo
 * (corrige el bug que buscaba `yt-dlp.exe` en Linux).
 */
export function resolveYtDlpBinaryName(platform = process.platform) {
  return platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
}

/**
 * Port 1:1 de `innertube.rs::supported_audio_mime`:
 * Solo admite AAC estándar (`mp4a.40.2` / `audio/mp4` sin lista de códecs) y WebM `opus`,
 * descartando `ac-3`, `ec-3`, HE-AAC (`mp4a.40.5` / `mp4a.40.29`) y `vorbis`.
 */
export function supportedAudioMime(mime) {
  const lower = String(mime || '').toLowerCase();
  const idx = lower.indexOf('codecs=');
  const codecs =
    idx >= 0
      ? lower
          .slice(idx + 7)
          .replace(/^['"\s]+|['"\s;]+$/g, '')
          .split(';')[0]
          .replace(/['"]/g, '')
          .trim()
      : null;

  const lists = (name) =>
    codecs !== null &&
    codecs
      .split(',')
      .map((c) => c.trim())
      .includes(name);

  if (lower.startsWith('audio/mp4')) {
    return codecs === null || codecs === '' || lists('mp4a.40.2');
  }
  return lower.startsWith('audio/webm') && lists('opus');
}

function readBox(buf, pos, limit) {
  if (pos + 8 > limit) return null;
  const rawSize = buf.readUInt32BE(pos);
  const kind = buf.subarray(pos + 4, pos + 8).toString('latin1');
  let headerLen = 8;
  let size = rawSize;
  if (rawSize === 1) {
    if (pos + 16 > limit) return null;
    const ext = buf.readBigUInt64BE(pos + 8);
    if (ext > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    headerLen = 16;
    size = Number(ext);
  } else if (rawSize === 0) {
    return null;
  }
  if (size < headerLen) return null;
  const end = pos + size;
  if (end > limit) return null;
  return { payload: pos + headerLen, end, kind };
}

function findBox(buf, start, limit, targetKind) {
  let pos = start;
  while (pos < limit) {
    const box = readBox(buf, pos, limit);
    if (!box) return null;
    if (box.kind === targetKind) return box;
    pos = box.end;
  }
  return null;
}

function moovHasSamples(buf, moovPayload, moovEnd) {
  let pos = moovPayload;
  while (pos < moovEnd) {
    const box = readBox(buf, pos, moovEnd);
    if (!box) break;
    if (box.kind === 'trak') {
      const mdia = findBox(buf, box.payload, box.end, 'mdia');
      if (mdia) {
        const minf = findBox(buf, mdia.payload, mdia.end, 'minf');
        if (minf) {
          const stbl = findBox(buf, minf.payload, minf.end, 'stbl');
          if (stbl) {
            const stts = findBox(buf, stbl.payload, stbl.end, 'stts');
            if (stts && stts.end - stts.payload >= 8 && buf.readUInt32BE(stts.payload + 4) > 0) {
              return true;
            }
            const stsz = findBox(buf, stbl.payload, stbl.end, 'stsz');
            if (stsz && stsz.end - stsz.payload >= 12 && buf.readUInt32BE(stsz.payload + 8) > 0) {
              return true;
            }
          }
        }
      }
    }
    pos = box.end;
  }
  return false;
}

function zeroFullboxDuration(buf, start, end, v0Off, v1Off) {
  const len = end - start;
  if (len <= 0) return false;
  const version = buf[start];
  if (version === 0 && len >= v0Off + 4) {
    const s = start + v0Off;
    if (buf[s] || buf[s + 1] || buf[s + 2] || buf[s + 3]) {
      buf.fill(0, s, s + 4);
      return true;
    }
  } else if (version === 1 && len >= v1Off + 8) {
    const s = start + v1Off;
    let nonZero = false;
    for (let i = 0; i < 8; i++) {
      if (buf[s + i]) {
        nonZero = true;
        break;
      }
    }
    if (nonZero) {
      buf.fill(0, s, s + 8);
      return true;
    }
  }
  return false;
}

/**
 * Port 1:1 de `proxy.rs::patch_fmp4_init(buf: &mut [u8]) -> Option<usize>`:
 * Pone a cero los campos de duración en cabeceras MP4 fragmentadas (`moov/mvex`)
 * para que HTML5 `<audio>` no sume fragmentos sobre la duración total y genere silencio extra.
 */
export function patchFmp4Init(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  const moov = findBox(buf, 0, buf.length, 'moov');
  if (!moov) return null;
  if (!findBox(buf, moov.payload, moov.end, 'mvex')) return null;
  if (moovHasSamples(buf, moov.payload, moov.end)) return null;

  let changed = false;
  let pos = moov.payload;
  while (pos < moov.end) {
    const box = readBox(buf, pos, moov.end);
    if (!box) break;
    if (box.kind === 'mvhd') {
      if (zeroFullboxDuration(buf, box.payload, box.end, 16, 24)) changed = true;
    } else if (box.kind === 'trak') {
      let tpos = box.payload;
      while (tpos < box.end) {
        const tbox = readBox(buf, tpos, box.end);
        if (!tbox) break;
        if (tbox.kind === 'tkhd') {
          if (zeroFullboxDuration(buf, tbox.payload, tbox.end, 20, 28)) changed = true;
        } else if (tbox.kind === 'mdia') {
          const mdhd = findBox(buf, tbox.payload, tbox.end, 'mdhd');
          if (mdhd && zeroFullboxDuration(buf, mdhd.payload, mdhd.end, 16, 24)) {
            changed = true;
          }
        }
        tpos = tbox.end;
      }
    }
    pos = box.end;
  }
  return changed ? moov.end : null;
}
