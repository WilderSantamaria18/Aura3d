import { describe, it, expect } from 'vitest';
import { analyzePillarboxRgba } from '../services/videoPillarboxService';

function buildTestFrame(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number]
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y);
      const idx = (y * width + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

describe('videoPillarboxService: analyzePillarboxRgba', () => {
  it('detects a classic 1:1 album cover centered inside a 16:9 black pillarbox frame', () => {
    const w = 96;
    const h = 54;
    // 1:1 square inside 16:9 occupies columns 21..75 (21.875% black left & right)
    const frame = buildTestFrame(w, h, (x, y) => {
      if (x < 21 || x >= 75) return [4, 4, 6];
      // Rich red/gold cover art inside the centered square
      return [180 + ((x * 3) % 50), 40 + ((y * 2) % 80), 28];
    });

    const res = analyzePillarboxRgba(frame, w, h);
    expect(res.isPillarboxed).toBe(true);
    expect(res.leftMarginFrac).toBeGreaterThanOrEqual(0.2);
    expect(res.rightMarginFrac).toBeGreaterThanOrEqual(0.2);
    expect(res.cropScaleX).toBeGreaterThan(1.7);
    expect(res.cropScaleX).toBeLessThanOrEqual(1.88);
  });

  it('does NOT crop normal full-bleed 16:9 music videos', () => {
    const w = 96;
    const h = 54;
    const frame = buildTestFrame(w, h, (x, y) => [
      60 + ((x * 5) % 140),
      80 + ((y * 3) % 120),
      110 + (((x + y) * 2) % 100),
    ]);

    const res = analyzePillarboxRgba(frame, w, h);
    expect(res.isPillarboxed).toBe(false);
    expect(res.cropScaleX).toBe(1);
  });

  it('does NOT false-positive on completely black fade-in frames', () => {
    const w = 96;
    const h = 54;
    const frame = buildTestFrame(w, h, () => [2, 2, 2]);
    const res = analyzePillarboxRgba(frame, w, h);
    expect(res.isPillarboxed).toBe(false);
  });

  it('does NOT crop asymmetric dark lighting on only one side', () => {
    const w = 96;
    const h = 54;
    const frame = buildTestFrame(w, h, (x) => (x < 24 ? [5, 5, 5] : [160, 140, 120]));
    const res = analyzePillarboxRgba(frame, w, h);
    expect(res.isPillarboxed).toBe(false);
  });
});
