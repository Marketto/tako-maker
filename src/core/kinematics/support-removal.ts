import {
  validateSupportArtifact,
  type SupportArtifact,
} from '../geometry/support-artifact';
import type { Vec3 } from '../types';
import {
  checkMeshSupportExtraction,
  checkNeedleNoseGripFit,
  createMeshCollisionScene,
  type MeshSupportExtractionInput,
  type MeshSupportExtractionResult,
  type NeedleNoseTool,
  type TriangleMesh,
  type ToolAccessResult,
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


export interface SupportArtifactRemovalCandidateInput extends SupportArtifactExtractionInput {
  /** Punto di presa nel frame del modello, distinto dal centro della mesh. */
  target: Vec3;
  tool: NeedleNoseTool;
  minJawOpeningMm?: number;
  accessSampleStepMm?: number;
  accessMaxSamples?: number;
  /** Orientamenti della pinza attorno all'asse di avvicinamento da provare. */
  rollRadians?: number[];
}

export type SupportArtifactRemovalCandidateResult =
  | { status: 'blocked'; stage: 'access' | 'grip' | 'extraction'; reason: string; details?: unknown }
  | { status: 'not-verified'; stage: 'artifact' | 'access' | 'grip' | 'extraction'; reason: string }
  | {
      status: 'candidate';
      rollRadians: number;
      accessSamples: number;
      extractionSamples: number;
      note: string;
    };

/**
 * Combines three conservative pre-screens: plier insertion, dimensional jaw
 * fit, and rigid translation of an already detached support mesh.
 *
 * A "candidate" is not a claim that the support is removable: actual contact,
 * clamping force, friction, breakaway and rotational manoeuvres remain untested.
 */
export function checkSupportArtifactRemovalCandidate(
  input: SupportArtifactRemovalCandidateInput,
): SupportArtifactRemovalCandidateResult {
  if (!input) {
    return { status: 'not-verified', stage: 'artifact', reason: 'Input mancante' };
  }
  const {
    support,
    target,
    tool,
    minJawOpeningMm,
    accessSampleStepMm,
    accessMaxSamples,
    rollRadians,
    ...extractionOptions
  } = input;

  const validation = validateSupportArtifact(support);
  if (!validation.ok) {
    return { status: 'not-verified', stage: 'artifact', reason: 'Support artifact non valido: ' + validation.reason };
  }
  if (support.role !== 'support') {
    return { status: 'not-verified', stage: 'artifact', reason: 'Il ruolo dell’artefatto non è identificato come supporto' };
  }
  const transformed = transformSupportArtifactToModel(support);
  if (!transformed.ok) {
    return { status: 'not-verified', stage: 'artifact', reason: 'Trasformazione non verificabile: ' + transformed.reason };
  }

  const rolls = rollRadians ?? [0, Math.PI / 2];
  if (!Array.isArray(rolls) || !rolls.length || !rolls.every(Number.isFinite)) {
    return { status: 'not-verified', stage: 'access', reason: 'Orientamenti pinza non validi' };
  }
  const scene = createMeshCollisionScene(input.obstacles);
  if (!scene) {
    return { status: 'not-verified', stage: 'access', reason: 'Mesh ostacolo non valide per il BVH' };
  }

  let clearAccess: Extract<ToolAccessResult, { status: 'reach-clear' }> | null = null;
  let clearRoll = 0;
  let lastBlocked: Extract<ToolAccessResult, { status: 'blocked' }> | null = null;
  let accessUnverified = false;
  for (const roll of rolls) {
    const access = scene.checkNeedleNoseAccess({
      target,
      approach: input.approach,
      tool,
      clearanceMm: input.clearanceMm,
      sampleStepMm: accessSampleStepMm ?? 1,
      maxSamples: accessMaxSamples ?? 128,
      rollRadians: roll,
    });
    if (access.status === 'reach-clear') {
      clearAccess = access;
      clearRoll = roll;
      break;
    }
    if (access.status === 'blocked') lastBlocked = access;
    else accessUnverified = true;
  }
  if (!clearAccess) {
    if (lastBlocked && !accessUnverified) {
      return { status: 'blocked', stage: 'access', reason: lastBlocked.reason, details: lastBlocked };
    }
    return {
      status: 'not-verified',
      stage: 'access',
      reason: 'Nessun orientamento della pinza è stato verificato libero entro il budget',
    };
  }

  if (support.grip?.diameterMm === undefined) {
    return {
      status: 'not-verified',
      stage: 'grip',
      reason: 'Diametro locale del supporto al punto di presa non disponibile da una fonte attendibile',
    };
  }
  const grip = checkNeedleNoseGripFit({
    tool,
    supportDiameterMm: support.grip.diameterMm,
    clearanceMm: input.clearanceMm,
    minJawOpeningMm,
  });
  if (grip.status === 'blocked') {
    return { status: 'blocked', stage: 'grip', reason: grip.reason, details: grip };
  }
  if (grip.status === 'invalid') {
    return { status: 'not-verified', stage: 'grip', reason: grip.reason };
  }

  const extraction = checkMeshSupportExtraction({
    ...extractionOptions,
    support: transformed.mesh,
  });
  if (extraction.status === 'blocked') {
    return { status: 'blocked', stage: 'extraction', reason: 'La traslazione mesh incontra un ostacolo', details: extraction };
  }
  if (extraction.status !== 'path-clear') {
    return { status: 'not-verified', stage: 'extraction', reason: extraction.status === 'invalid' ? extraction.reason : extraction.reason };
  }

  return {
    status: 'candidate',
    rollRadians: clearRoll,
    accessSamples: clearAccess.samples,
    extractionSamples: extraction.samples,
    note: 'Pre-screen geometrici superati soltanto: non sono verificate chiusura/contatto dei becchi, forza, attrito, distacco iniziale o rotazione durante l’estrazione.',
  };
}
