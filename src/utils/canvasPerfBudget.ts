export type CanvasPerformanceTier = 'high' | 'medium' | 'eco';

export interface CanvasPerfBudget {
  maxDpr: number;
  minFrameMs: number;
}

/**
 * Presupuesto uniforme de DPR y ritmo de fotogramas para visualizadores 2D/Canvas (Fase 13).
 * - eco (Optimizado): DPR máx 1.0, ~30 FPS (ahorra hasta 4× fill-rate GPU en pantallas HiDPI)
 * - medium (Equilibrado): DPR máx 1.5, ~45 FPS
 * - high (Calidad): DPR máx 2.0, 60 FPS
 */
export function getTierCanvasBudget(tier: CanvasPerformanceTier): CanvasPerfBudget {
  if (tier === 'eco') return { maxDpr: 1.0, minFrameMs: 33 };
  if (tier === 'medium') return { maxDpr: 1.5, minFrameMs: 22 };
  return { maxDpr: 2.0, minFrameMs: 16 };
}
