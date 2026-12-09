import {
  validateSupportArtifact,
  type SupportArtifact,
} from '../geometry/support-artifact';
import {
  checkMeshSupportExtraction,
  type MeshSupportExtractionInput,
  type MeshSupportExtractionResult,
  type TriangleMesh,
} from './tool-access';

export type SupportArtifactMeshTransformResult =
  | { ok: true; mesh: TriangleMesh }
  | { ok: false; reason: string };

/**
 * Applies the artifact's column-major 4x4 transform and returns a fresh mesh
 * in model coordinates. Only affine, non-singular transforms are accepted.
 */
export function transformSupportArtifactToModel(
  artifact: SupportArtifact,
): SupportArtifactMeshTransformResult {
  const validation = validateSupportArtifact(artifact);
  if (!validation.ok) return { ok: false, reason: validation.reason };

  const matrix = artifact.transformToModel;
  if (Math.abs(matrix[3]) > 1e-9 || Math.abs(matrix[7]) > 1e-9 ||
      Math.abs(matrix[11]) > 1e-9 || Math.abs(matrix[15] - 1) > 1e-9) {
    return { ok: false, reason: 'non-affine-transform' };
  }

  const determinant =
    matrix[0] * (matrix[5] * matrix[10] - matrix[9] * matrix[6]) -
    matrix[4] * (matrix[1] * matrix[10] - matrix[9] * matrix[2]) +
    matrix[8] * (matrix[1] * matrix[6] - matrix[5] * matrix[2]);
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) {
    return { ok: false, reason: 'singular-transform' };
  }

  const source = artifact.mesh.positions;
  const positions = new Float32Array(source.length);
  for (let i = 0; i < source.length; i += 3) {
    const x = source[i];
    const y = source[i + 1];
    const z = source[i + 2];
    positions[i] = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    positions[i + 1] = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    positions[i + 2] = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
    if (!Number.isFinite(positions[i]) || !Number.isFinite(positions[i + 1]) ||
        !Number.isFinite(positions[i + 2])) {
      return { ok: false, reason: 'non-finite-transformed-position' };
    }
  }

  return {
    ok: true,
    mesh: { positions, indices: artifact.mesh.indices },
  };
}

export interface SupportArtifactExtractionInput extends Omit<MeshSupportExtractionInput, 'support'> {
  support: SupportArtifact;
}

/**
 * Connects an explicitly identified 3MF/STL support artifact to the rigid
 * mesh-extraction pre-screen. Obstacles must already be in model coordinates.
 * This does not test plier access, grip force, rotation, or initial breakaway.
 */
export function checkSupportArtifactExtraction(
  input: SupportArtifactExtractionInput,
): MeshSupportExtractionResult {
  if (!input) {
    return { status: 'not-verified', reason: 'Support artifact mancante', testedTriangleQueries: 0 };
  }
  const { support, ...options } = input;
  if (!support) {
    return { status: 'not-verified', reason: 'Support artifact mancante', testedTriangleQueries: 0 };
  }
  const validation = validateSupportArtifact(support);
  if (!validation.ok) {
    return {
      status: 'not-verified',
      reason: 'Support artifact non valido: ' + validation.reason,
      testedTriangleQueries: 0,
    };
  }
  if (support.role !== 'support') {
    return {
      status: 'not-verified',
      reason: 'Il ruolo dell’artefatto non è identificato come supporto rimovibile',
      testedTriangleQueries: 0,
    };
  }

  const transformed = transformSupportArtifactToModel(support);
  if (!transformed.ok) {
    return {
      status: 'not-verified',
      reason: 'Trasformazione del supporto non verificabile: ' + transformed.reason,
      testedTriangleQueries: 0,
    };
  }

  return checkMeshSupportExtraction({
    ...options,
    support: transformed.mesh,
  });
}
