/* Misure dell'oggetto finito (montato, nella posizione del disegno): ingombro di tutte le parti. */
import type { Vec3 } from '../types';

export interface OverallSize {
  min: Vec3;
  max: Vec3;
  /** Larghezza (x), profondità (y), altezza (z) in mm. */
  size: Vec3;
}

export function overallSize(parts: { bbox: { min: Vec3; max: Vec3 } }[]): OverallSize | null {
  if (!parts.length) return null;
  const min = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.bbox.min[k]))) as Vec3;
  const max = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.bbox.max[k]))) as Vec3;
  return { min, max, size: [0, 1, 2].map((k) => max[k] - min[k]) as Vec3 };
}
