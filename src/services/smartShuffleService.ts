/**
 * smartShuffleService — Intercalado inteligente no destructivo
 * (inspirado en `Lelonio/Square/data/SmartShuffle.kt`).
 *
 * Calcula puntos de inserción cada 3 canciones sin desplazar jamás las pistas
 * añadidas manualmente por el usuario ("Reproducir siguiente").
 */

import type { Track } from '../types/audio';

/**
 * Devuelve los índices de inserción óptimos en el orden actual de la cola.
 * Las entradas marcadas como `explicitQueueFlags[i] === true` nunca se desplazan.
 */
export function computeSmartInsertionPoints(
  explicitQueueFlags: ReadonlyArray<boolean>,
  currentIndex: number,
  recommendationCount: number
): number[] {
  if (
    currentIndex < 0 ||
    currentIndex >= explicitQueueFlags.length ||
    recommendationCount <= 0
  ) {
    return [];
  }
  let songs = 1;
  const points: number[] = [];
  for (let idx = currentIndex + 1; idx < explicitQueueFlags.length; idx++) {
    if (!explicitQueueFlags[idx]) songs++;
    if (!explicitQueueFlags[idx] && songs % 3 === 0 && points.length < recommendationCount) {
      points.push(idx + 1);
    }
  }
  if (points.length === 0) {
    points.push(explicitQueueFlags.length);
  }
  return points.slice(0, recommendationCount);
}

/**
 * Intercala recomendaciones únicas en la cola respetando la pista actual y las pistas
 * añadidas manualmente por el usuario.
 */
export function interleaveNonDestructive(
  queue: ReadonlyArray<Track>,
  currentIndex: number,
  recommendations: ReadonlyArray<Track>,
  explicitTrackIds: ReadonlySet<string> = new Set()
): Track[] {
  if (queue.length === 0 || recommendations.length === 0) return [...queue];
  const existingIds = new Set(queue.map((t) => t.id));
  const fresh = recommendations.filter((t) => t.id && !existingIds.has(t.id));
  if (fresh.length === 0) return [...queue];

  const flags = queue.map((t) => explicitTrackIds.has(t.id));
  const points = computeSmartInsertionPoints(flags, currentIndex, fresh.length);
  if (points.length === 0) return [...queue];

  const result = [...queue];
  let offset = 0;
  for (let i = 0; i < points.length && i < fresh.length; i++) {
    const insertAt = Math.min(result.length, points[i] + offset);
    result.splice(insertAt, 0, fresh[i]);
    offset++;
  }
  return result;
}
