/**
 * localAudioLyrics.ts — Extracción de letras embebidas en archivos locales y emparejamiento `.lrc`.
 *
 * Inspirado en `LocalLyrics.kt` de Lelonio/Square:
 *  - Lee únicamente la cabecera (primeros 384 KB) sin cargar el archivo completo en RAM.
 *  - Soporta ID3v2 (`USLT` / `ULT` en MP3: Latin-1, UTF-16LE/BE, UTF-8),
 *    FLAC Vorbis Comments (`LYRICS` / `UNSYNCEDLYRICS`),
 *    OGG Vorbis Comments (`LYRICS` / `UNSYNCEDLYRICS`) y
 *    MP4/M4A (`©lyr`).
 *  - Empareja automáticamente archivos `.lrc` / `.txt` con el mismo nombre base al abrir varios archivos.
 */

const HEADER_SLICE_BYTES = 384 * 1024;

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    bytes[offset] +
    (bytes[offset + 1] << 8) +
    (bytes[offset + 2] << 16) +
    ((bytes[offset + 3] << 24) >>> 0)
  );
}

function readSyncsafe32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeId3Text(slice: Uint8Array, encoding: number): string {
  try {
    if (encoding === 0) {
      return new TextDecoder('iso-8859-1').decode(slice);
    }
    if (encoding === 1) {
      if (slice.length >= 2 && slice[0] === 0xfe && slice[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(slice.subarray(2));
      }
      if (slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(slice.subarray(2));
      }
      return new TextDecoder('utf-16le').decode(slice);
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(slice);
    }
    return new TextDecoder('utf-8').decode(slice);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(slice);
  }
}

function parseUsltFrame(body: Uint8Array): string | null {
  if (body.length < 5) return null;
  const encoding = body[0];
  const wide = encoding === 1 || encoding === 2;
  let pos = 4; // 1 byte encoding + 3 bytes language

  if (wide) {
    while (pos + 1 < body.length && !(body[pos] === 0 && body[pos + 1] === 0)) {
      pos += 2;
    }
    pos += 2;
  } else {
    while (pos < body.length && body[pos] !== 0) {
      pos += 1;
    }
    pos += 1;
  }

  if (pos >= body.length) return null;
  const rawText = decodeId3Text(body.subarray(pos), encoding);
  let endIdx = rawText.length;
  while (endIdx > 0 && rawText.charCodeAt(endIdx - 1) === 0) {
    endIdx -= 1;
  }
  const text = rawText.slice(0, endIdx).trim();
  return text.length > 0 ? text : null;
}

function parseId3Lyrics(bytes: Uint8Array): string | null {
  if (bytes.length < 10) return null;
  const version = bytes[3];
  const flags = bytes[5];
  const tagSize = readSyncsafe32(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  if ((flags & 0x40) !== 0 && version >= 3 && pos + 4 <= tagEnd) {
    const extSize = version === 4 ? readSyncsafe32(bytes, pos) : readUint32BE(bytes, pos) + 4;
    pos += Math.max(4, extSize);
  }

  const idLen = version === 2 ? 3 : 4;
  const headerLen = version === 2 ? 6 : 10;

  while (pos + headerLen <= tagEnd) {
    if (bytes[pos] === 0) break;
    const frameId = decodeAscii(bytes, pos, pos + idLen);
    let frameSize = 0;
    if (version === 2) {
      frameSize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
    } else if (version === 3) {
      frameSize = readUint32BE(bytes, pos + 4);
    } else {
      frameSize = readSyncsafe32(bytes, pos + 4);
    }

    if (frameSize <= 0 || pos + headerLen + frameSize > tagEnd) break;
    const bodyStart = pos + headerLen;
    if (frameId === 'USLT' || frameId === 'ULT') {
      const parsed = parseUsltFrame(bytes.subarray(bodyStart, bodyStart + frameSize));
      if (parsed) return parsed;
    }
    pos = bodyStart + frameSize;
  }
  return null;
}

function parseVorbisCommentBlock(bytes: Uint8Array, start: number, end: number): string | null {
  let pos = start;
  if (pos + 4 > end) return null;
  const vendorLen = readUint32LE(bytes, pos);
  pos += 4 + vendorLen;
  if (pos + 4 > end) return null;

  const commentCount = readUint32LE(bytes, pos);
  pos += 4;
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (let i = 0; i < commentCount && pos + 4 <= end; i++) {
    const len = readUint32LE(bytes, pos);
    pos += 4;
    if (len <= 0 || pos + len > end) break;
    const entry = decoder.decode(bytes.subarray(pos, pos + len));
    pos += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).trim().toUpperCase();
    if (key === 'LYRICS' || key === 'UNSYNCEDLYRICS' || key === 'SYNCEDLYRICS') {
      const val = entry.slice(eq + 1).trim();
      if (val) return val;
    }
  }
  return null;
}

function parseFlacLyrics(bytes: Uint8Array): string | null {
  let pos = 4; // skip 'fLaC'
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3];
    pos += 4;
    if (pos + blockLen > bytes.length) break;
    if (blockType === 4) {
      // VORBIS_COMMENT
      const found = parseVorbisCommentBlock(bytes, pos, pos + blockLen);
      if (found) return found;
    }
    pos += blockLen;
    if (isLast) break;
  }
  return null;
}

function parseOggLyrics(bytes: Uint8Array): string | null {
  // Busca la firma `\x03vorbis` o `OpusTags` dentro de las primeras páginas Ogg
  const limit = Math.min(bytes.length - 8, 65536);
  for (let i = 0; i < limit; i++) {
    if (
      bytes[i] === 0x03 &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x6f &&
      bytes[i + 3] === 0x72 &&
      bytes[i + 4] === 0x62 &&
      bytes[i + 5] === 0x69 &&
      bytes[i + 6] === 0x73
    ) {
      return parseVorbisCommentBlock(bytes, i + 7, bytes.length);
    }
    if (decodeAscii(bytes, i, i + 8) === 'OpusTags') {
      return parseVorbisCommentBlock(bytes, i + 8, bytes.length);
    }
  }
  return null;
}

function parseMp4Lyrics(bytes: Uint8Array): string | null {
  // Busca el átomo `©lyr` (0xa9 0x6c 0x79 0x72) seguido de `data`
  const limit = bytes.length - 16;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  for (let i = 4; i < limit; i++) {
    if (
      bytes[i] === 0xa9 &&
      bytes[i + 1] === 0x6c &&
      bytes[i + 2] === 0x79 &&
      bytes[i + 3] === 0x72
    ) {
      const atomSize = readUint32BE(bytes, i - 4);
      const atomEnd = Math.min(bytes.length, i - 4 + atomSize);
      const dataPos = i + 4;
      if (dataPos + 16 <= atomEnd && decodeAscii(bytes, dataPos + 4, dataPos + 8) === 'data') {
        const dataSize = readUint32BE(bytes, dataPos);
        const textStart = dataPos + 16;
        const textEnd = Math.min(atomEnd, dataPos + dataSize);
        if (textEnd > textStart) {
          const text = decoder.decode(bytes.subarray(textStart, textEnd)).trim();
          if (text) return text;
        }
      }
    }
  }
  return null;
}

/** Extrae letras embebidas directamente desde los bytes de cabecera de un archivo de audio. */
export function extractEmbeddedLyricsFromBytes(bytes: Uint8Array): string | null {
  if (!bytes || bytes.length < 12) return null;
  const magic = decodeAscii(bytes, 0, 4);
  if (magic.startsWith('ID3')) return parseId3Lyrics(bytes);
  if (magic === 'fLaC') return parseFlacLyrics(bytes);
  if (magic === 'OggS') return parseOggLyrics(bytes);
  if (decodeAscii(bytes, 4, 8) === 'ftyp') return parseMp4Lyrics(bytes);
  return null;
}

export async function extractEmbeddedLyricsFromFile(file?: File | Blob | null): Promise<string | null> {
  if (!file || typeof file.slice !== 'function') return null;
  try {
    const slice = file.slice(0, HEADER_SLICE_BYTES);
    const buffer = await slice.arrayBuffer();
    return extractEmbeddedLyricsFromBytes(new Uint8Array(buffer));
  } catch {
    return null;
  }
}

export interface PairedLocalAudioFiles {
  audioFiles: Array<{ file: File; sidecarLrcFile?: File }>;
}

const AUDIO_EXT_RE = /\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/i;
const LRC_EXT_RE = /\.(lrc|txt)$/i;

function stemKey(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Empareja archivos de audio locales con archivos `.lrc` del mismo nombre en la selección. */
export function pairSidecarLrcFiles(files: File[]): PairedLocalAudioFiles {
  const lrcByStem = new Map<string, File>();
  const rawAudio: File[] = [];

  for (const file of files) {
    if (LRC_EXT_RE.test(file.name)) {
      lrcByStem.set(stemKey(file.name), file);
    } else if (AUDIO_EXT_RE.test(file.name) || file.type.startsWith('audio/')) {
      rawAudio.push(file);
    }
  }

  return {
    audioFiles: rawAudio.map((file) => ({
      file,
      sidecarLrcFile: lrcByStem.get(stemKey(file.name)),
    })),
  };
}
