/**
 * gpuDisposal.ts — Utilidades deterministas para liberar VRAM y buffers GPU al desmontar
 * visualizadores 2D/Canvas o escenas WebGL / Three.js (Fase 14).
 */

export function releaseCanvasMemory(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    /* ignorar */
  }
}

interface DisposableResource {
  dispose?: () => void;
}

interface TraversableNode {
  geometry?: DisposableResource;
  material?: DisposableResource | DisposableResource[];
  traverse?: (cb: (node: TraversableNode) => void) => void;
}

interface ThreeRendererLike {
  dispose?: () => void;
  forceContextLoss?: () => void;
  renderLists?: { dispose?: () => void };
}

export function disposeThreeScene(
  root: TraversableNode | null | undefined,
  renderer?: ThreeRendererLike | null
): void {
  if (root && typeof root.traverse === 'function') {
    root.traverse((obj) => {
      try {
        obj.geometry?.dispose?.();
      } catch {
        /* ignorar */
      }
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) {
          try {
            mat?.dispose?.();
          } catch {
            /* ignorar */
          }
        }
      } else if (obj.material) {
        try {
          obj.material.dispose?.();
        } catch {
          /* ignorar */
        }
      }
    });
  }
  try {
    renderer?.renderLists?.dispose?.();
    renderer?.dispose?.();
    renderer?.forceContextLoss?.();
  } catch {
    /* ignorar */
  }
}
