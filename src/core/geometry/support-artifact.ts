import type { RawMesh } from './evaluate';

/**
 * Neutral post-slicing geometry contract.
 *
 * Format-specific adapters must convert source coordinates to millimetres and
 * provide an explicit transform into the model coordinate frame. The core
 * never guesses whether an arbitrary mesh is a support.
 */
export type SupportArtifactRole = 'support' | 'interface' | 'obstacle' | 'unknown';
export type SupportArtifactFormat = '3mf' | 'stl' | 'gcode' | 'other';

export interface SupportArtifact {
  id: string;
  role: SupportArtifactRole;
  mesh: RawMesh;
  units: 'mm';
  /** Column-major 4x4 transform from artifact coordinates to model coordinates. */
  transformToModel: readonly number[];
  source: {
    format: SupportArtifactFormat;
    slicer?: string;
    version?: string;
  };
  /** Optional only when measured or explicitly supplied by a trusted adapter. */
  grip?: {
    /** Misura locale al punto di presa pianificato, non diametro globale della mesh. */
    diameterMm?: number;
    /** Punto locale misurato sulla superficie dove vale diameterMm. */
    position?: readonly [number, number, number];
    /** Asse longitudinale locale del supporto al punto grip; orienta la rotazione della pinza. */
    axis?: readonly [number, number, number];
  };
}

export type SupportArtifactValidation =
  | { ok: true; artifact: SupportArtifact }
  | { ok: false; reason: string };

const MATRIX_SIZE = 16;

/** Validate data at the adapter boundary; do not mutate or silently repair it. */
export function validateSupportArtifact(value: SupportArtifact): SupportArtifactValidation {
  if (!value || typeof value !== 'object') return { ok: false, reason: 'invalid-artifact' };
  if (typeof value.id !== 'string' || !value.id.trim()) return { ok: false, reason: 'missing-id' };
  if (!['support', 'interface', 'obstacle', 'unknown'].includes(value.role)) return { ok: false, reason: 'invalid-role' };
  if (value.units !== 'mm') return { ok: false, reason: 'unsupported-units' };
  if (!value.source || !['3mf', 'stl', 'gcode', 'other'].includes(value.source.format)) return { ok: false, reason: 'invalid-source' };

  const { positions, indices } = value.mesh ?? ({} as RawMesh);
  if (!(positions instanceof Float32Array) || positions.length < 9 || positions.length % 3 !== 0)
    return { ok: false, reason: 'invalid-positions' };
  if (!(indices instanceof Uint32Array) || indices.length < 3 || indices.length % 3 !== 0)
    return { ok: false, reason: 'invalid-indices' };
  for (const n of positions) if (!Number.isFinite(n)) return { ok: false, reason: 'non-finite-position' };
  const vertexCount = positions.length / 3;
  for (const index of indices) if (index >= vertexCount) return { ok: false, reason: 'index-out-of-range' };

  if (!Array.isArray(value.transformToModel) || value.transformToModel.length !== MATRIX_SIZE)
    return { ok: false, reason: 'invalid-transform' };
  for (const n of value.transformToModel) if (!Number.isFinite(n)) return { ok: false, reason: 'invalid-transform' };

  if (value.grip?.diameterMm !== undefined &&
      (!Number.isFinite(value.grip.diameterMm) || value.grip.diameterMm <= 0))
    return { ok: false, reason: 'invalid-grip-diameter' };
  if (value.grip?.position &&
      (!Array.isArray(value.grip.position) || value.grip.position.length !== 3 ||
       !value.grip.position.every(Number.isFinite)))
    return { ok: false, reason: 'invalid-grip-position' };
  if (value.grip?.axis &&
      (!Array.isArray(value.grip.axis) || value.grip.axis.length !== 3 ||
       !value.grip.axis.every(Number.isFinite) || Math.hypot(...value.grip.axis) < 1e-9))
    return { ok: false, reason: 'invalid-grip-axis' };
  return { ok: true, artifact: value };
}

/** Only explicitly classified supports are candidates for grip/extraction analysis. */
export function isIdentifiedSupport(value: SupportArtifact): boolean {
  const validation = validateSupportArtifact(value);
  return validation.ok && validation.artifact.role === 'support';
}
