import { describe, it, expect } from 'vitest';
import { computeVirtualWindow } from '../hooks/useVirtualList';

describe('Fase 7: computeVirtualWindow', () => {
  it('no virtualiza listas cortas por debajo del umbral', () => {
    const win = computeVirtualWindow({
      itemCount: 25,
      itemHeight: 58,
      scrollTop: 200,
      viewportHeight: 600,
      threshold: 40,
    });
    expect(win.isVirtualized).toBe(false);
    expect(win.startIndex).toBe(0);
    expect(win.endIndex).toBe(25);
    expect(win.topSpacerPx).toBe(0);
    expect(win.bottomSpacerPx).toBe(0);
  });

  it('mantiene una ventana constante (< 40 elementos) para 1,500 canciones', () => {
    const win = computeVirtualWindow({
      itemCount: 1500,
      itemHeight: 58,
      scrollTop: 58 * 500, // mitad de la lista
      viewportHeight: 700,
      overscan: 6,
      threshold: 40,
    });
    expect(win.isVirtualized).toBe(true);
    expect(win.startIndex).toBe(494);
    expect(win.endIndex).toBe(519);
    expect(win.endIndex - win.startIndex).toBeLessThan(35);
    expect(win.topSpacerPx).toBe(494 * 58);
    expect(win.bottomSpacerPx).toBe((1500 - 519) * 58);
  });

  it('ajusta los límites correctamente al final de la lista', () => {
    const win = computeVirtualWindow({
      itemCount: 200,
      itemHeight: 50,
      scrollTop: 200 * 50,
      viewportHeight: 500,
      overscan: 5,
      threshold: 40,
    });
    expect(win.isVirtualized).toBe(true);
    expect(win.endIndex).toBe(200);
    expect(win.bottomSpacerPx).toBe(0);
  });
});
