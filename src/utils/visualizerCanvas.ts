/**
 * Shared Visualizer Canvas Selector
 * Single source of truth to locate the active audio visualizer canvas,
 * prioritizing tagged visualizers, Rainbow Void, and active WebGL scenes,
 * explicitly ignoring decorative layers (AtmosphereBackground, AmbientGlow).
 */
export function findVisualizerCanvas(): HTMLCanvasElement | null {
  const all = Array.from(document.querySelectorAll<HTMLCanvasElement>('canvas'));
  const visible = all.filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 120 && r.height > 120 && !c.closest('[aria-hidden="true"]');
  });

  // 1. Explicitly marked visualizer canvases
  const marked = visible.find((c) => c.dataset.visualizer === 'true');
  if (marked) return marked;

  // 2. Rainbow Void Canvas (2D Shaders)
  const rainbow = visible.find((c) => c.id === 'rainbow-void-canvas');
  if (rainbow) return rainbow;

  // 3. Lienzo grande visible que no sea decorativo. Nunca se sondea con getContext('webgl'): sobre un
  //    lienzo sin contexto crearía uno nuevo de GPU (y el navegador solo admite ~16 simultáneos).
  const decorative = (c: HTMLCanvasElement) => c.id.includes('atmosphere') || c.id.includes('ambient');
  const candidates = visible.filter((c) => !decorative(c));

  // 4. El lienzo visible más grande
  return (candidates.length ? candidates : visible).sort((a, b) => {
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return rb.width * rb.height - ra.width * ra.height;
  })[0] ?? null;
}
