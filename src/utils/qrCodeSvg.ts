/**
 * Generador QR Code puro en TypeScript (sin dependencias externas).
 * Soporta modo Byte con corrección de errores nivel M (Versiones 1–4, hasta 62 bytes),
 * ideal para URLs de emparejamiento como `https://www.google.com/device` o con `?user_code=...`.
 */

// GF(256) con polinomio primitivo 0x11d (QR Code spec)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

interface QrVersionSpec {
  version: number;
  size: number;
  totalDataBytes: number;
  ecBytesPerBlock: number;
  blocks: number;
  align: number[];
}

// Nivel M (15% error correction) para versiones 1..4 (un único grupo por bloque)
const QR_SPECS_M: QrVersionSpec[] = [
  { version: 1, size: 21, totalDataBytes: 16, ecBytesPerBlock: 10, blocks: 1, align: [] },
  { version: 2, size: 25, totalDataBytes: 28, ecBytesPerBlock: 16, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, totalDataBytes: 44, ecBytesPerBlock: 26, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, totalDataBytes: 64, ecBytesPerBlock: 18, blocks: 2, align: [6, 26] },
];

// Nivel L (7% error correction) fallback para URLs ligeramente más largas (hasta 78 bytes)
const QR_SPEC_V4_L: QrVersionSpec = {
  version: 4,
  size: 33,
  totalDataBytes: 80,
  ecBytesPerBlock: 20,
  blocks: 1,
  align: [6, 26],
};

function selectSpec(byteLen: number): { spec: QrVersionSpec; ecLevelBits: number } {
  const needed = byteLen + 2; // mode(4) + len(8) + terminator(4) -> redondeado en bytes
  for (const spec of QR_SPECS_M) {
    if (needed <= spec.totalDataBytes) return { spec, ecLevelBits: 0 }; // M = 00
  }
  return { spec: QR_SPEC_V4_L, ecLevelBits: 1 }; // L = 01
}

function encodeDataBytes(text: string, spec: QrVersionSpec): Uint8Array {
  const utf8 = new TextEncoder().encode(text);
  const maxBytes = spec.totalDataBytes - 2;
  const payload = utf8.length > maxBytes ? utf8.slice(0, maxBytes) : utf8;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Modo Byte
  pushBits(payload.length, 8);
  for (let i = 0; i < payload.length; i++) pushBits(payload[i], 8);

  const totalBits = spec.totalDataBytes * 8;
  const terminatorLen = Math.min(4, totalBits - bits.length);
  pushBits(0, terminatorLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const bytes = new Uint8Array(spec.totalDataBytes);
  for (let i = 0; i < bits.length / 8; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    bytes[i] = b;
  }

  let padToggle = true;
  for (let i = bits.length / 8; i < spec.totalDataBytes; i++) {
    bytes[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return bytes;
}

function buildCodewords(data: Uint8Array, spec: QrVersionSpec): Uint8Array {
  if (spec.blocks === 1) {
    const ec = rsEncode(data, spec.ecBytesPerBlock);
    const out = new Uint8Array(data.length + ec.length);
    out.set(data, 0);
    out.set(ec, data.length);
    return out;
  }
  const blockLen = Math.floor(data.length / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.slice(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecBytesPerBlock));
  }
  const out = new Uint8Array(data.length + spec.ecBytesPerBlock * spec.blocks);
  let pos = 0;
  for (let i = 0; i < blockLen; i++) {
    for (let b = 0; b < spec.blocks; b++) out[pos++] = dataBlocks[b][i];
  }
  for (let i = 0; i < spec.ecBytesPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out[pos++] = ecBlocks[b][i];
  }
  return out;
}

function createMatrix(size: number): { modules: boolean[][]; isFunc: boolean[][] } {
  return {
    modules: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
    isFunc: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
  };
}

function setFunc(modules: boolean[][], isFunc: boolean[][], r: number, c: number, dark: boolean) {
  if (r < 0 || c < 0 || r >= modules.length || c >= modules.length) return;
  modules[r][c] = dark;
  isFunc[r][c] = true;
}

function drawFinderPattern(modules: boolean[][], isFunc: boolean[][], top: number, left: number) {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || c < 0 || r >= modules.length || c >= modules.length) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunc(modules, isFunc, r, c, inOuter && (onBorder || inCenter));
    }
  }
}

function drawAlignmentPattern(modules: boolean[][], isFunc: boolean[][], cr: number, cc: number) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFunc(modules, isFunc, cr + dr, cc + dc, dark);
    }
  }
}

function drawFormatBits(modules: boolean[][], isFunc: boolean[][], ecLevelBits: number, mask: number) {
  const n = modules.length;
  const data = (ecLevelBits << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => Boolean((bits >>> i) & 1);

  for (let i = 0; i <= 5; i++) setFunc(modules, isFunc, i, 8, bit(i));
  setFunc(modules, isFunc, 7, 8, bit(6));
  setFunc(modules, isFunc, 8, 8, bit(7));
  setFunc(modules, isFunc, 8, 7, bit(8));
  for (let i = 9; i <= 14; i++) setFunc(modules, isFunc, 8, 14 - i, bit(i));

  for (let i = 0; i <= 7; i++) setFunc(modules, isFunc, 8, n - 1 - i, bit(i));
  for (let i = 8; i <= 14; i++) setFunc(modules, isFunc, n - 15 + i, 8, bit(i));
  setFunc(modules, isFunc, n - 8, 8, true); // dark module
}

function applyMask(base: boolean[][], isFunc: boolean[][], mask: number): boolean[][] {
  const n = base.length;
  const out = base.map((row) => row.slice());
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (isFunc[r][c]) continue;
      let invert = false;
      switch (mask) {
        case 0: invert = (r + c) % 2 === 0; break;
        case 1: invert = r % 2 === 0; break;
        case 2: invert = c % 3 === 0; break;
        case 3: invert = (r + c) % 3 === 0; break;
        case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
        case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
        case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
      }
      if (invert) out[r][c] = !out[r][c];
    }
  }
  return out;
}

function penaltyScore(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (m[r][c] === m[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (m[r][c] === m[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  return score;
}

export function generateQrMatrix(text: string): boolean[][] {
  const { spec, ecLevelBits } = selectSpec(new TextEncoder().encode(text).length);
  const data = encodeDataBytes(text, spec);
  const codewords = buildCodewords(data, spec);
  const n = spec.size;
  const { modules, isFunc } = createMatrix(n);

  drawFinderPattern(modules, isFunc, 0, 0);
  drawFinderPattern(modules, isFunc, 0, n - 7);
  drawFinderPattern(modules, isFunc, n - 7, 0);

  for (let i = 8; i < n - 8; i++) {
    setFunc(modules, isFunc, 6, i, i % 2 === 0);
    setFunc(modules, isFunc, i, 6, i % 2 === 0);
  }

  if (spec.align.length > 0) {
    const pos = spec.align[spec.align.length - 1];
    drawAlignmentPattern(modules, isFunc, pos, pos);
  }

  // Reservar áreas de formato antes de colocar datos
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(modules, isFunc, 8, i, false);
    if (!isFunc[i][8]) setFunc(modules, isFunc, i, 8, false);
  }
  for (let i = n - 8; i < n; i++) {
    if (!isFunc[8][i]) setFunc(modules, isFunc, 8, i, false);
    if (!isFunc[i][8]) setFunc(modules, isFunc, i, 8, false);
  }

  // Colocar bits en zigzag de derecha a izquierda
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      const r = upward ? n - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = Boolean((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1);
          bitIdx++;
        }
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix = modules;
  for (let mask = 0; mask < 8; mask++) {
    const masked = applyMask(modules, isFunc, mask);
    drawFormatBits(masked, isFunc, ecLevelBits, mask);
    const sc = penaltyScore(masked);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestMatrix = masked;
    }
  }
  drawFormatBits(bestMatrix, isFunc, ecLevelBits, bestMask);
  return bestMatrix;
}

export function renderQrSvgMarkup(text: string, margin = 2): string {
  const matrix = generateQrMatrix(text);
  const n = matrix.length;
  const total = n + margin * 2;
  const parts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        parts.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${parts.join('')}" fill="#09090b"/></svg>`;
}

export function renderQrSvgDataUri(text: string, margin = 2): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(renderQrSvgMarkup(text, margin))}`;
}
