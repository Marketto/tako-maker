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

/** Ostacoli nel frame modello; escludere la mesh del supporto analizzato. */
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
  if (!Array.isArray(options.obstacles) || options.obstacles.length === 0) {
    return {
      status: 'not-verified',
      reason: 'Mesh del modello/ostacoli non disponibili: la traiettoria non può essere verificata',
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


function distanceSquared(a: Vec3, b: Vec3): number {
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  const z = a[2] - b[2];
  return x * x + y * y + z * z;
}

function pointTriangleDistanceSquared(point: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  const sub = (left: Vec3, right: Vec3): Vec3 => [
    left[0] - right[0], left[1] - right[1], left[2] - right[2],
  ];
  const dot = (left: Vec3, right: Vec3) =>
    left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
  const addScaled = (origin: Vec3, axis: Vec3, scale: number): Vec3 => [
    origin[0] + axis[0] * scale,
    origin[1] + axis[1] * scale,
    origin[2] + axis[2] * scale,
  ];
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(point, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return distanceSquared(point, a);

  const bp = sub(point, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return distanceSquared(point, b);

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return distanceSquared(point, addScaled(a, ab, v));
  }

  const cp = sub(point, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return distanceSquared(point, c);

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return distanceSquared(point, addScaled(a, ac, w));
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const edge = sub(c, b);
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return distanceSquared(point, addScaled(b, edge, w));
  }

  const denominator = va + vb + vc;
  if (Math.abs(denominator) < 1e-20) return Number.POSITIVE_INFINITY;
  const inverse = 1 / denominator;
  const v = vb * inverse;
  const w = vc * inverse;
  return distanceSquared(point, addScaled(addScaled(a, ab, v), ac, w));
}

function targetTouchesSupportMesh(
  target: Vec3,
  mesh: TriangleMesh,
  toleranceMm: number,
  maxTriangles: number,
): boolean | null {
  const triangleCount = mesh.indices.length / 3;
  if (triangleCount > maxTriangles) return null;
  const toleranceSquared = toleranceMm * toleranceMm;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const aIndex = mesh.indices[i] * 3;
    const bIndex = mesh.indices[i + 1] * 3;
    const cIndex = mesh.indices[i + 2] * 3;
    const a: Vec3 = [mesh.positions[aIndex], mesh.positions[aIndex + 1], mesh.positions[aIndex + 2]];
    const b: Vec3 = [mesh.positions[bIndex], mesh.positions[bIndex + 1], mesh.positions[bIndex + 2]];
    const c: Vec3 = [mesh.positions[cIndex], mesh.positions[cIndex + 1], mesh.positions[cIndex + 2]];
    if (target[0] < Math.min(a[0], b[0], c[0]) - toleranceMm ||
        target[0] > Math.max(a[0], b[0], c[0]) + toleranceMm ||
        target[1] < Math.min(a[1], b[1], c[1]) - toleranceMm ||
        target[1] > Math.max(a[1], b[1], c[1]) + toleranceMm ||
        target[2] < Math.min(a[2], b[2], c[2]) - toleranceMm ||
        target[2] > Math.max(a[2], b[2], c[2]) + toleranceMm) continue;
    if (pointTriangleDistanceSquared(target, a, b, c) <= toleranceSquared) return true;
  }
  return false;
}

function transformGripAxisToModel(artifact: SupportArtifact): Vec3 | null {
  const local = artifact.grip?.axis;
  if (!local) return null;
  const matrix = artifact.transformToModel;
  const axis: Vec3 = [
    matrix[0] * local[0] + matrix[4] * local[1] + matrix[8] * local[2],
    matrix[1] * local[0] + matrix[5] * local[1] + matrix[9] * local[2],
    matrix[2] * local[0] + matrix[6] * local[1] + matrix[10] * local[2],
  ];
  const length = Math.hypot(...axis);
  if (!Number.isFinite(length) || length < 1e-9) return null;
  return [axis[0] / length, axis[1] / length, axis[2] / length];
}

function preferredGripRoll(approach: readonly [number, number, number], supportAxis: Vec3): number | null {
  const approachLength = Math.hypot(...approach);
  if (!Number.isFinite(approachLength) || approachLength < 1e-9) return null;
  const z: Vec3 = [
    approach[0] / approachLength,
    approach[1] / approachLength,
    approach[2] / approachLength,
  ];
  const projection = supportAxis[0] * z[0] + supportAxis[1] * z[1] + supportAxis[2] * z[2];
  const projectedAxis: Vec3 = [
    supportAxis[0] - z[0] * projection,
    supportAxis[1] - z[1] * projection,
    supportAxis[2] - z[2] * projection,
  ];
  const projectedLength = Math.hypot(...projectedAxis);
  if (!Number.isFinite(projectedLength) || projectedLength < 1e-6) return null;

  const seed: Vec3 = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const normalize = (v: Vec3): Vec3 => {
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
  };
  const x = normalize(cross(seed, z));
  const baseY = normalize(cross(z, x));
  const target: Vec3 = [
    projectedAxis[0] / projectedLength,
    projectedAxis[1] / projectedLength,
    projectedAxis[2] / projectedLength,
  ];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // Il long-axis del supporto viene allineato all'asse di larghezza delle ganasce;
  // la direzione di apertura resta trasversale al supporto.
  return Math.atan2(-dot(target, x), dot(target, baseY));
}

function uniformTransformScale(matrix: readonly number[]): number | null {
  const columns: [Vec3, Vec3, Vec3] = [
    [matrix[0], matrix[1], matrix[2]],
    [matrix[4], matrix[5], matrix[6]],
    [matrix[8], matrix[9], matrix[10]],
  ];
  const lengths = columns.map((column) => Math.hypot(...column));
  const scale = (lengths[0] + lengths[1] + lengths[2]) / 3;
  if (!Number.isFinite(scale) || scale < 1e-9) return null;
  const tolerance = scale * 1e-4;
  if (lengths.some((length) => Math.abs(length - scale) > tolerance)) return null;
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (Math.abs(dot(columns[0], columns[1])) > tolerance * scale ||
      Math.abs(dot(columns[0], columns[2])) > tolerance * scale ||
      Math.abs(dot(columns[1], columns[2])) > tolerance * scale) return null;
  return scale;
}

function transformGripPointToModel(artifact: SupportArtifact): Vec3 | null {
  const local = artifact.grip?.position;
  if (!local) return null;
  const matrix = artifact.transformToModel;
  const x = local[0];
  const y = local[1];
  const z = local[2];
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-12) return null;
  const point: Vec3 = [
    (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / w,
    (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / w,
    (matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]) / w,
  ];
  return point.every(Number.isFinite) ? point : null;
}

export interface SupportArtifactRemovalCandidateInput extends SupportArtifactExtractionInput {
  /** Tolleranza massima per associare la posizione grip locale alla superficie del supporto. */
  targetToleranceMm: number;
  maxTargetTriangles?: number;
  tool: NeedleNoseTool;
  minJawOpeningMm?: number;
  accessSampleStepMm?: number;
  accessMaxSamples?: number;
  /** Direzione opzionale di estrazione del supporto, verso l'esterno; se omessa è opposta all'avvicinamento pinza. */
  extractionDirection?: Vec3;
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
    targetToleranceMm,
    maxTargetTriangles: maxTargetTrianglesInput,
    extractionDirection,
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
  const gripScale = uniformTransformScale(support.transformToModel);
  if (gripScale === null) {
    return { status: 'not-verified', stage: 'grip', reason: 'La scala non uniforme o la deformazione della mesh impedisce di trasformare il diametro grip in modo affidabile' };
  }

  if (!support.grip?.position) {
    return { status: 'not-verified', stage: 'grip', reason: 'Posizione locale del punto di presa non disponibile' };
  }
  const target = transformGripPointToModel(support);
  if (!target || !Number.isFinite(targetToleranceMm) || targetToleranceMm <= 0) {
    return { status: 'not-verified', stage: 'grip', reason: 'Punto di presa trasformato o tolleranza non validi' };
  }
  const maxTargetTriangles = maxTargetTrianglesInput ?? 200000;
  if (!Number.isInteger(maxTargetTriangles) || maxTargetTriangles < 1) {
    return { status: 'not-verified', stage: 'grip', reason: 'Budget per verificare il punto di presa non valido' };
  }
  const targetOnSupport = targetTouchesSupportMesh(
    target, transformed.mesh, targetToleranceMm, maxTargetTriangles,
  );
  if (targetOnSupport === null) {
    return { status: 'not-verified', stage: 'grip', reason: 'Budget insufficiente per localizzare il punto di presa sulla mesh' };
  }
  if (!targetOnSupport) {
    return { status: 'not-verified', stage: 'grip', reason: 'Il punto di presa non coincide con la superficie della mesh del supporto' };
  }

  if (!Array.isArray(input.obstacles) || input.obstacles.length === 0) {
    return {
      status: 'not-verified',
      stage: 'access',
      reason: 'Mesh del modello/ostacoli non disponibili: l’accesso non può essere verificato',
    };
  }

  let rolls = rollRadians ?? [0, Math.PI / 2];
  if (rollRadians === undefined && support.grip?.axis) {
    const supportAxis = transformGripAxisToModel(support);
    const alignedRoll = supportAxis ? preferredGripRoll(input.approach, supportAxis) : null;
    if (alignedRoll === null) {
      return {
        status: 'not-verified',
        stage: 'grip',
        reason: 'L’asse locale del supporto è parallelo all’avvicinamento o non può essere trasformato: orientamento della presa non verificabile',
      };
    }
    rolls = [alignedRoll];
  }
  if (!Array.isArray(rolls) || !rolls.length || rolls.length > 16 || !rolls.every(Number.isFinite)) {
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
      return { status: 'blocked', stage: 'access', reason: 'Tutte le orientazioni provate incontrano ostacoli durante l’inserimento', details: lastBlocked };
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
    supportDiameterMm: support.grip.diameterMm * gripScale,
    clearanceMm: input.clearanceMm,
    minJawOpeningMm,
  });
  if (grip.status === 'blocked') {
    return { status: 'blocked', stage: 'grip', reason: grip.reason, details: grip };
  }
  if (grip.status === 'invalid') {
    return { status: 'not-verified', stage: 'grip', reason: grip.reason };
  }

  let extractionApproach = input.approach;
  if (extractionDirection !== undefined) {
    if (!Array.isArray(extractionDirection) || extractionDirection.length !== 3 || !extractionDirection.every(Number.isFinite)) {
      return { status: 'not-verified', stage: 'extraction', reason: 'Direzione di estrazione non valida o non unitaria' };
    }
    const directionLength = Math.hypot(...extractionDirection);
    if (Math.abs(directionLength - 1) > 1e-3) {
      return { status: 'not-verified', stage: 'extraction', reason: 'Direzione di estrazione non valida o non unitaria' };
    }
    extractionApproach = [
      -extractionDirection[0],
      -extractionDirection[1],
      -extractionDirection[2],
    ];
  }
  const extraction = checkMeshSupportExtraction({
    ...extractionOptions,
    approach: extractionApproach,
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


/**
 * Runs the removal pre-screen directly on manually classified 3MF artifacts.
 * Only artifacts explicitly classified as obstacles enter the collision scene;
 * interfaces and unknown meshes are never silently treated as obstacles.
 * Every mesh is transformed into the shared model frame before testing.
 */
export interface ImportedSupportRemovalCandidateInput
  extends Omit<SupportArtifactRemovalCandidateInput, 'support' | 'obstacles'> {
  artifacts: readonly SupportArtifact[];
  supportId: string;
}

export function checkImportedSupportArtifactRemovalCandidate(
  input: ImportedSupportRemovalCandidateInput,
): SupportArtifactRemovalCandidateResult {
  if (!input || !Array.isArray(input.artifacts) || !input.supportId) {
    return { status: 'not-verified', stage: 'artifact', reason: 'Elenco artefatti o identificativo supporto mancanti' };
  }

  const matching = input.artifacts.filter((artifact) => artifact?.id === input.supportId);
  if (matching.length !== 1) {
    return {
      status: 'not-verified',
      stage: 'artifact',
      reason: matching.length === 0
        ? 'Il supporto selezionato non è presente negli artefatti importati'
        : 'Identificativo supporto duplicato: selezione ambigua',
    };
  }
  const support = matching[0];
  const validation = validateSupportArtifact(support);
  if (!validation.ok || support.role !== 'support') {
    return {
      status: 'not-verified',
      stage: 'artifact',
      reason: !validation.ok
        ? 'Support artifact non valido: ' + validation.reason
        : 'L’artefatto selezionato non è classificato esplicitamente come supporto',
    };
  }

  const obstacles: TriangleMesh[] = [];
  for (const artifact of input.artifacts) {
    if (!artifact || artifact.id === support.id || artifact.role !== 'obstacle') continue;
    const obstacleValidation = validateSupportArtifact(artifact);
    if (!obstacleValidation.ok) {
      return {
        status: 'not-verified',
        stage: 'artifact',
        reason: 'Mesh ostacolo non valida (' + artifact.id + '): ' + obstacleValidation.reason,
      };
    }
    const transformedObstacle = transformSupportArtifactToModel(artifact);
    if (!transformedObstacle.ok) {
      return {
        status: 'not-verified',
        stage: 'artifact',
        reason: 'Trasformazione ostacolo non verificabile (' + artifact.id + '): ' + transformedObstacle.reason,
      };
    }
    obstacles.push(transformedObstacle.mesh);
  }

  if (obstacles.length === 0) {
    return {
      status: 'not-verified',
      stage: 'access',
      reason: 'Nessuna mesh classificata esplicitamente come modello/ostacolo: analisi non verificabile',
    };
  }

  const {
    artifacts: _artifacts,
    supportId: _supportId,
    ...candidateOptions
  } = input;
  return checkSupportArtifactRemovalCandidate({
    ...candidateOptions,
    support,
    obstacles,
  });
}
