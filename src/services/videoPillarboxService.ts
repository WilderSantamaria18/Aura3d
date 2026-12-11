/**
 * videoPillarboxService.ts — Detección automática de bandas negras laterales (pillarbox 1:1)
 * en videos de YouTube (Art Tracks / portadas cuadradas sobre fondo oscuro).
 *
 * Analiza la miniatura oficial de YouTube (`maxresdefault` → `sddefault` → `hqdefault`,
 * servidas con CORS `Access-Control-Allow-Origin: *`) en un canvas minúsculo de 96×54 (< 3 ms)
 * para medir los márgenes laterales oscuros/uniformes y calcular el recorte exacto hacia
 * una portada cuadrada limpia en HD sin afectar videoclips 16:9 normales.
 */

import { useEffect, useState } from 'react';

export interface PillarboxAnalysis {
  isPillarboxed: boolean;
  leftMarginFrac: number;
  rightMarginFrac: number;
  contentWidthFrac: number;
  /** Escala horizontal para el iframe 16:9 dentro de un marco 1:1 (1 = sin recorte). */
  cropScaleX: number;
  /** URL HD confirmada para usar como portada nítida si el video tiene `maxresdefault`. */
  hdThumbnailUrl: string | null;
}

export const DEFAULT_PILLARBOX: PillarboxAnalysis = {
  isPillarboxed: false,
  leftMarginFrac: 0,
  rightMarginFrac: 0,
  contentWidthFrac: 1,
  cropScaleX: 1,
  hdThumbnailUrl: null,
};

const analysisCache = new Map<string, PillarboxAnalysis>();
const inflightMap = new Map<string, Promise<PillarboxAnalysis>>();

/**
 * Analiza un buffer RGBA (ya recortado a 16:9) y determina si tiene bandas oscuras
 * laterales simétricas alrededor de una portada cuadrada central.
 */
export function analyzePillarboxRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): PillarboxAnalysis {
  if (!rgba || width < 24 || height < 12 || rgba.length < width * height * 4) {
    return DEFAULT_PILLARBOX;
  }

  // Analizamos la franja vertical interior (14%..86%) para ignorar logos/marcos en bordes superior/inferior
  const yStart = Math.floor(height * 0.14);
  const yEnd = Math.ceil(height * 0.86);
  const sampleRows = Math.max(1, yEnd - yStart);

  const colMean = new Float32Array(width);
  const colSpread = new Float32Array(width);

  for (let x = 0; x < width; x++) {
    let sum = 0;
    let sumSq = 0;
    let maxLuma = 0;
    for (let y = yStart; y < yEnd; y++) {
      const idx = (y * width + x) * 4;
      const luma = 0.2126 * rgba[idx] + 0.7152 * rgba[idx + 1] + 0.0722 * rgba[idx + 2];
      sum += luma;
      sumSq += luma * luma;
      if (luma > maxLuma) maxLuma = luma;
    }
    const mean = sum / sampleRows;
    const variance = Math.max(0, sumSq / sampleRows - mean * mean);
    colMean[x] = mean;
    // Combinamos desviación estándar y pico para no confundir detalles tenues con negro plano
    colSpread[x] = Math.max(Math.sqrt(variance), maxLuma - mean);
  }

  // Una columna se considera banda lateral si es muy oscura y uniforme, o un margen monocromático plano
  const isDarkBorderCol = (x: number) =>
    (colMean[x] <= 24 && colSpread[x] <= 18) || (colMean[x] <= 34 && colSpread[x] <= 10);

  let leftCols = 0;
  while (leftCols < width * 0.34 && isDarkBorderCol(leftCols)) {
    leftCols += 1;
  }

  let rightCols = 0;
  while (rightCols < width * 0.34 && isDarkBorderCol(width - 1 - rightCols)) {
    rightCols += 1;
  }

  const leftMarginFrac = leftCols / width;
  const rightMarginFrac = rightCols / width;
  const contentWidthFrac = Math.max(0.1, 1 - leftMarginFrac - rightMarginFrac);

  // Confirmamos que ambos costados tienen bandas reales, simétricas y un centro con contenido visible
  const hasBothSides = leftMarginFrac >= 0.14 && rightMarginFrac >= 0.14;
  const isSymmetric = Math.abs(leftMarginFrac - rightMarginFrac) <= 0.09;
  const isSquareBand = contentWidthFrac >= 0.38 && contentWidthFrac <= 0.72;

  if (!hasBothSides || !isSymmetric || !isSquareBand) {
    return DEFAULT_PILLARBOX;
  }

  // Verificar que el centro NO sea una pantalla completamente negra
  const cxStart = Math.floor(width * 0.3);
  const cxEnd = Math.ceil(width * 0.7);
  let centerLumaSum = 0;
  let centerMaxSpread = 0;
  for (let x = cxStart; x < cxEnd; x++) {
    centerLumaSum += colMean[x];
    if (colSpread[x] > centerMaxSpread) centerMaxSpread = colSpread[x];
  }
  const centerAvgLuma = centerLumaSum / Math.max(1, cxEnd - cxStart);
  if (centerAvgLuma < 20 && centerMaxSpread < 16) {
    return DEFAULT_PILLARBOX;
  }

  // +2% de overscan para eliminar cualquier línea residual de 1-2px entre el negro y la carátula
  const rawScale = (1 / contentWidthFrac) * 1.02;
  const cropScaleX = Math.round(Math.max(1.35, Math.min(1.88, rawScale)) * 1000) / 1000;

  return {
    isPillarboxed: true,
    leftMarginFrac: Math.round(leftMarginFrac * 1000) / 1000,
    rightMarginFrac: Math.round(rightMarginFrac * 1000) / 1000,
    contentWidthFrac: Math.round(contentWidthFrac * 1000) / 1000,
    cropScaleX,
    hdThumbnailUrl: null,
  };
}

function loadImageWithCors(url: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const finish = (val: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      // YouTube devuelve un placeholder gris de 120×90 cuando `maxresdefault` no existe
      if (img.naturalWidth <= 120 || img.naturalHeight <= 90) {
        finish(null);
      } else {
        finish(img);
      }
    };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

export async function detectYouTubePillarbox(videoId: string): Promise<PillarboxAnalysis> {
  const cleanId = (videoId || '').trim();
  if (!cleanId || typeof document === 'undefined') return DEFAULT_PILLARBOX;

  const cached = analysisCache.get(cleanId);
  if (cached) return cached;

  const existing = inflightMap.get(cleanId);
  if (existing) return existing;

  const task = (async (): Promise<PillarboxAnalysis> => {
    const candidates = [
      { url: `https://i.ytimg.com/vi/${cleanId}/maxresdefault.jpg`, isHd: true },
      { url: `https://i.ytimg.com/vi/${cleanId}/sddefault.jpg`, isHd: true },
      { url: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`, isHd: false },
    ];

    let loaded: HTMLImageElement | null = null;
    let hdThumbnailUrl: string | null = null;

    for (const c of candidates) {
      const img = await loadImageWithCors(c.url);
      if (img) {
        loaded = img;
        if (c.isHd) hdThumbnailUrl = c.url;
        break;
      }
    }

    if (!loaded) {
      analysisCache.set(cleanId, DEFAULT_PILLARBOX);
      return DEFAULT_PILLARBOX;
    }

    try {
      const targetW = 96;
      const targetH = 54;
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return DEFAULT_PILLARBOX;

      const nw = loaded.naturalWidth;
      const nh = loaded.naturalHeight;
      const ratio = nw / Math.max(1, nh);

      // `sddefault` (640×480) y `hqdefault` (480×360) son 4:3 con 12.5% de barras arriba y abajo:
      // recortamos esa franja para analizar el fotograma 16:9 real del vídeo.
      let sy = 0;
      let sh = nh;
      if (ratio < 1.5) {
        sy = Math.round(nh * 0.125);
        sh = Math.round(nh * 0.75);
      }

      ctx.drawImage(loaded, 0, sy, nw, sh, 0, 0, targetW, targetH);
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const result: PillarboxAnalysis = {
        ...analyzePillarboxRgba(imageData.data, targetW, targetH),
        hdThumbnailUrl,
      };
      analysisCache.set(cleanId, result);
      return result;
    } catch {
      analysisCache.set(cleanId, DEFAULT_PILLARBOX);
      return DEFAULT_PILLARBOX;
    } finally {
      inflightMap.delete(cleanId);
    }
  })();

  inflightMap.set(cleanId, task);
  return task;
}

/**
 * Hook reactivo que detecta si el vídeo actual de YouTube tiene bandas oscuras laterales
 * (portada 1:1 en contenedor 16:9) para recortarlo limpiamente a cuadrado HD.
 */
export function useYouTubePillarbox(videoId?: string | null): PillarboxAnalysis {
  const cleanId = (videoId || '').trim();
  const cachedNow = cleanId ? analysisCache.get(cleanId) : undefined;
  const [state, setState] = useState<{ id: string; result: PillarboxAnalysis }>(() => ({
    id: cleanId,
    result: cachedNow ?? DEFAULT_PILLARBOX,
  }));

  useEffect(() => {
    if (!cleanId || analysisCache.has(cleanId)) return;
    let cancelled = false;
    void detectYouTubePillarbox(cleanId).then((res) => {
      if (!cancelled) setState({ id: cleanId, result: res });
    });
    return () => {
      cancelled = true;
    };
  }, [cleanId]);

  if (!cleanId) return DEFAULT_PILLARBOX;
  if (cachedNow) return cachedNow;
  if (state.id !== cleanId) return DEFAULT_PILLARBOX;
  return state.result;
}
