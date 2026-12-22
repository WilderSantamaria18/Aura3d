'use strict';

/**
 * electron/thumbar.cjs — Barra de miniaturas nativa de Windows (`setThumbarButtons`)
 * con glifos vectoriales rasterizados mediante supersampling 4× (1× y 2× HiDPI),
 * inspirado en `tryliner/desktop/electron/thumbar.ts`.
 *
 * Ventajas frente a `createFromDataURL('data:image/svg+xml...')`:
 * - Renderizado nítido garantizado en Windows 10/11 (Electron en Windows suele fallar con SVG data-URLs en thumbar).
 * - Memoización por clave de estado (`playing` / `paused` / `none`) para evitar llamadas redundantes por segundo.
 */

const GRID = 16;
const SUPERSAMPLE = 4;

const SHAPES = {
  play: [{ kind: 'tri', a: [4.5, 2.5], b: [4.5, 13.5], c: [13, 8] }],
  pause: [
    { kind: 'rect', x: 3.5, y: 2.5, w: 3, h: 11 },
    { kind: 'rect', x: 9.5, y: 2.5, w: 3, h: 11 },
  ],
  next: [
    { kind: 'tri', a: [2.5, 2.5], b: [2.5, 13.5], c: [10, 8] },
    { kind: 'rect', x: 10.5, y: 2.5, w: 2.5, h: 11 },
  ],
  prev: [
    { kind: 'rect', x: 3, y: 2.5, w: 2.5, h: 11 },
    { kind: 'tri', a: [13.5, 2.5], b: [13.5, 13.5], c: [6, 8] },
  ],
};

function inTriangle(point, a, b, c) {
  const [px, py] = point;
  const [ax, ay] = a;
  const [bx, by] = b;
  const [cx, cy] = c;
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

function covered(glyph, point) {
  const list = SHAPES[glyph];
  if (!list) return false;
  return list.some((shape) =>
    shape.kind === 'rect'
      ? point[0] >= shape.x &&
        point[0] <= shape.x + shape.w &&
        point[1] >= shape.y &&
        point[1] <= shape.y + shape.h
      : inTriangle(point, shape.a, shape.b, shape.c)
  );
}

function drawThumbarGlyph(glyph, sizePx = GRID) {
  const pixels = Buffer.alloc(sizePx * sizePx * 4);
  const unit = GRID / sizePx;
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < sizePx; y++) {
    for (let x = 0; x < sizePx; x++) {
      let hits = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const point = [
            (x + (sx + 0.5) / SUPERSAMPLE) * unit,
            (y + (sy + 0.5) / SUPERSAMPLE) * unit,
          ];
          if (covered(glyph, point)) hits++;
        }
      }
      const alpha = Math.round((hits / samples) * 255);
      const offset = (y * sizePx + x) * 4;
      pixels[offset] = alpha;
      pixels[offset + 1] = alpha;
      pixels[offset + 2] = alpha;
      pixels[offset + 3] = alpha;
    }
  }
  return pixels;
}

function buildGlyphImage(nativeImage, glyph) {
  const image = nativeImage.createFromBitmap(drawThumbarGlyph(glyph, GRID), {
    width: GRID,
    height: GRID,
    scaleFactor: 1,
  });
  if (typeof image.addRepresentation === 'function') {
    image.addRepresentation({
      scaleFactor: 2,
      width: GRID * 2,
      height: GRID * 2,
      buffer: drawThumbarGlyph(glyph, GRID * 2),
    });
  }
  return image;
}

function createThumbarController({ getWindow, sendCommand, nativeImage, platform = process.platform }) {
  let icons = null;
  let hasTrack = false;
  let playing = false;
  let appliedKey = null;

  function ensureIcons() {
    if (!icons) {
      icons = {
        prev: buildGlyphImage(nativeImage, 'prev'),
        next: buildGlyphImage(nativeImage, 'next'),
        play: buildGlyphImage(nativeImage, 'play'),
        pause: buildGlyphImage(nativeImage, 'pause'),
      };
    }
    return icons;
  }

  function apply(force = false) {
    if (platform !== 'win32') return false;
    const win = getWindow();
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false;
    const key = hasTrack ? (playing ? 'playing' : 'paused') : 'none';
    if (!force && key === appliedKey) return false;
    try {
      const ico = ensureIcons();
      const buttons = [
        {
          tooltip: 'Canción anterior',
          icon: ico.prev,
          click: () => sendCommand('previous'),
        },
        {
          tooltip: playing ? 'Pausar' : 'Reproducir',
          icon: playing ? ico.pause : ico.play,
          click: () => sendCommand('play-pause'),
        },
        {
          tooltip: 'Siguiente canción',
          icon: ico.next,
          click: () => sendCommand('next'),
        },
      ];
      win.setThumbarButtons(buttons);
      appliedKey = key;
      return true;
    } catch {
      return false;
    }
  }

  return {
    update(nextHasTrack, nextPlaying) {
      hasTrack = Boolean(nextHasTrack);
      playing = Boolean(nextPlaying);
      return apply(false);
    },
    refresh() {
      return apply(true);
    },
    getAppliedKey() {
      return appliedKey;
    },
  };
}

module.exports = {
  drawThumbarGlyph,
  createThumbarController,
};
