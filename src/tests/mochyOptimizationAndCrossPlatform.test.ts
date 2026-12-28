import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  supportedAudioMime,
  patchFmp4Init,
  resolveYtDlpBinaryName,
} from '../../server/utils/mochyStreamUtils.js';

const require = createRequire(import.meta.url);
const { resolveWindowIconPath } = require('../../electron/memoryTrim.cjs');

function mp4Box(kind: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(kind, 4, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

function makeFmp4(withMvex: boolean, sttsEntries: number, dur: number): Buffer {
  const ftyp = mp4Box('ftyp', Buffer.from('dash\0\0\0\0iso6mp41', 'latin1'));
  const mvhdPayload = Buffer.alloc(100);
  mvhdPayload.writeUInt32BE(44100, 12);
  mvhdPayload.writeUInt32BE(dur, 16);
  const mvhd = mp4Box('mvhd', mvhdPayload);

  const tkhdPayload = Buffer.alloc(84);
  tkhdPayload.writeUInt32BE(1, 12);
  tkhdPayload.writeUInt32BE(dur, 20);
  const tkhd = mp4Box('tkhd', tkhdPayload);

  const mdhdPayload = Buffer.alloc(24);
  mdhdPayload.writeUInt32BE(44100, 12);
  mdhdPayload.writeUInt32BE(dur, 16);
  const mdhd = mp4Box('mdhd', mdhdPayload);

  const sttsPayload = Buffer.alloc(8);
  sttsPayload.writeUInt32BE(sttsEntries, 4);
  const stbl = mp4Box('stbl', Buffer.concat([mp4Box('stts', sttsPayload), mp4Box('stsz', Buffer.alloc(12))]));
  const minf = mp4Box('minf', stbl);
  const mdia = mp4Box('mdia', Buffer.concat([mdhd, minf]));
  const trak = mp4Box('trak', Buffer.concat([tkhd, mdia]));

  const children = [mvhd];
  if (withMvex) children.push(mp4Box('mvex', mp4Box('trex', Buffer.alloc(24))));
  children.push(trak);
  const moov = mp4Box('moov', Buffer.concat(children));
  return Buffer.concat([ftyp, moov, mp4Box('sidx', Buffer.alloc(24))]);
}

describe('Mochy Ultra-RAM, YouTube Stream & Cross-Platform (Windows + Linux)', () => {
  it('supportedAudioMime solo admite AAC plano (mp4a.40.2) y WebM Opus', () => {
    expect(supportedAudioMime('audio/mp4; codecs="mp4a.40.2"')).toBe(true);
    expect(supportedAudioMime('audio/mp4')).toBe(true);
    expect(supportedAudioMime('audio/webm; codecs="opus"')).toBe(true);

    expect(supportedAudioMime('audio/mp4; codecs="ac-3"')).toBe(false);
    expect(supportedAudioMime('audio/mp4; codecs="ec-3"')).toBe(false);
    expect(supportedAudioMime('audio/mp4; codecs="mp4a.40.5"')).toBe(false);
    expect(supportedAudioMime('audio/mp4; codecs="mp4a.40.29"')).toBe(false);
    expect(supportedAudioMime('audio/webm; codecs="vorbis"')).toBe(false);
    expect(supportedAudioMime('audio/webm')).toBe(false);
  });

  it('patchFmp4Init pone a cero duraciones de MP4 fragmentado sin cambiar tamaño e ignora MP4 normal', () => {
    const fmp4 = makeFmp4(true, 0, 9_248_633);
    const origLen = fmp4.length;
    const end = patchFmp4Init(fmp4);
    expect(end).not.toBeNull();
    expect(fmp4.length).toBe(origLen);
    // Segunda pasada idempotente
    expect(patchFmp4Init(fmp4)).toBeNull();

    const plain = makeFmp4(false, 0, 9_248_633);
    const plainCopy = Buffer.from(plain);
    expect(patchFmp4Init(plain)).toBeNull();
    expect(plain.equals(plainCopy)).toBe(true);

    const withSamples = makeFmp4(true, 5, 9_248_633);
    expect(patchFmp4Init(withSamples)).toBeNull();
  });

  it('resolveYtDlpBinaryName y resolveWindowIconPath funcionan en Windows y Linux', () => {
    expect(resolveYtDlpBinaryName('win32')).toBe('yt-dlp.exe');
    expect(resolveYtDlpBinaryName('linux')).toBe('yt-dlp');
    expect(resolveYtDlpBinaryName('darwin')).toBe('yt-dlp');

    const icon = resolveWindowIconPath(process.cwd());
    expect(typeof icon).toBe('string');
    expect(path.basename(icon)).toBe('icon-512.png');
  });
});
