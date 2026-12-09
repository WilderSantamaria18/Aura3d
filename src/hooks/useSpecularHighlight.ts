import { useCallback } from 'react';

/**
 * useSpecularHighlight — Destello especular táctil/puntero GPU-composited
 * (inspirado en Square InteractiveHighlight.kt).
 *
 * Escribe `--hl-x`, `--hl-y` y `--hl-a` directo al estilo del nodo sin causar
 * re-renders en React. Combinar con la clase CSS `.ios-specular-track`.
 */
export function useSpecularHighlight() {
  const onPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    el.style.setProperty('--hl-x', `${x.toFixed(1)}px`);
    el.style.setProperty('--hl-y', `${y.toFixed(1)}px`);
    el.style.setProperty('--hl-a', '1');
  }, []);

  const onPointerLeave = useCallback((e: React.PointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty('--hl-a', '0');
  }, []);

  return { onPointerMove, onPointerLeave };
}
