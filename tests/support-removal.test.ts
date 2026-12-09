import { describe, expect, it } from 'vitest';
import type { SupportArtifact } from '../src/core/geometry/support-artifact';
import {
  checkSupportArtifactExtraction,
  checkImportedSupportArtifactRemovalCandidate,
  checkSupportArtifactRemovalCandidate,
  transformSupportArtifactToModel,
} from '../src/core/kinematics/support-removal';
import type { NeedleNoseTool, TriangleMesh } from '../src/core/kinematics/tool-access';

function boxMesh(min: [number, number, number], max: [number, number, number]): TriangleMesh {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  return {
    positions: new Float32Array([
      x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
      x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
    ]),
    indices: new Uint32Array([
      0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7,
      0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5,
      2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7,
    ]),
  };
}

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function artifact(
  role: SupportArtifact['role'] = 'support',
  transform: number[] = identity,
): SupportArtifact {
  const mesh = boxMesh([0, 0, 0], [1, 1, 1]);
  return {
    id: 'support-1',
    role,
    mesh: {
      positions: mesh.positions as Float32Array,
      indices: mesh.indices as Uint32Array,
    },
    units: 'mm',
    transformToModel: transform,
    source: { format: '3mf', slicer: 'fixture' },
    grip: { position: [0, 0.5, 0.5] },
  };
}

const needleNose: NeedleNoseTool = {
  jawWidthMm: 3,
  jawThicknessMm: 1.5,
  jawOpeningMm: 8,
  neckWidthMm: 5,
  neckThicknessMm: 3,
  jawLengthMm: 18,
  neckLengthMm: 20,
  insertionLengthMm: 20,
};

describe('candidato di rimozione con pinza', () => {
  const baseInput = (support: SupportArtifact) => ({
    support,
    targetToleranceMm: 0.01,
    tool: needleNose,
    obstacles: [boxMesh([100, 100, 100], [101, 101, 101])],
    approach: [1, 0, 0] as [number, number, number],
    extractionDistanceMm: 1,
    sampleStepMm: 1,
    clearanceMm: 0.1,
  });

  it('richiede un diametro locale misurato e un punto di presa sulla mesh', () => {
    const support = artifact();
    const missingDiameter = checkSupportArtifactRemovalCandidate(baseInput(support));
    expect(missingDiameter).toMatchObject({ status: 'not-verified', stage: 'grip' });

    support.grip = { diameterMm: 2, position: [4, 4, 4] };
    const farTarget = checkSupportArtifactRemovalCandidate(baseInput(support));
    expect(farTarget).toMatchObject({ status: 'not-verified', stage: 'grip' });
  });

  it('scala il diametro con trasformazioni uniformi e rifiuta scale non uniformi', () => {
    const uniform = artifact('support', [
      2, 0, 0, 0,
      0, 2, 0, 0,
      0, 0, 2, 0,
      0, 0, 0, 1,
    ]);
    uniform.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const narrowTool = { ...needleNose, jawOpeningMm: 3 };
    expect(checkSupportArtifactRemovalCandidate({
      ...baseInput(uniform),
      tool: narrowTool,
    })).toMatchObject({ status: 'blocked', stage: 'grip' });

    const nonUniform = artifact('support', [
      2, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]);
    nonUniform.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    expect(checkSupportArtifactRemovalCandidate(baseInput(nonUniform))).toMatchObject({
      status: 'not-verified', stage: 'grip',
    });
  });

  it('restituisce candidate soltanto dopo accesso, fit dimensionale e pre-screen di estrazione', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const result = checkSupportArtifactRemovalCandidate(baseInput(support));
    expect(result.status).toBe('candidate');
    if (result.status === 'candidate') {
      expect(result.rollRadians).toBe(0);
      expect(result.accessSamples).toBeGreaterThan(1);
      expect(result.extractionSamples).toBe(2);
      expect(result.note).toContain('non sono verificate');
    }
  });

  it('orienta la rotazione della pinza rispetto all’asse locale del supporto', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5], axis: [0, 1, 0] };
    const aligned = checkSupportArtifactRemovalCandidate(baseInput(support));
    expect(aligned.status).toBe('candidate');
    if (aligned.status === 'candidate') expect(aligned.rollRadians).toBeCloseTo(-Math.PI / 2);

    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5], axis: [1, 0, 0] };
    expect(checkSupportArtifactRemovalCandidate(baseInput(support))).toMatchObject({
      status: 'not-verified', stage: 'grip',
    });
  });

  it('restituisce not-verified se manca la posizione o il budget per localizzare il grip', () => {
    const support = artifact();
    support.grip = { diameterMm: 2 };
    expect(checkSupportArtifactRemovalCandidate(baseInput(support))).toMatchObject({
      status: 'not-verified', stage: 'grip',
    });

    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    expect(checkSupportArtifactRemovalCandidate({
      ...baseInput(support),
      maxTargetTriangles: 1,
    })).toMatchObject({ status: 'not-verified', stage: 'grip' });
  });

  it('trasforma nel frame modello anche il punto di presa locale misurato', () => {
    const support = artifact('support', [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      5, 0, 0, 1,
    ]);
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const result = checkSupportArtifactRemovalCandidate(baseInput(support));
    expect(result.status).toBe('candidate');
  });

  it('separa la direzione di inserimento pinza dalla direzione di estrazione', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const result = checkSupportArtifactRemovalCandidate({
      ...baseInput(support),
      obstacles: [boxMesh([-10, -10, 20], [10, 10, 21])],
      extractionDirection: [0, 0, 1],
      extractionDistanceMm: 25,
      sampleStepMm: 5,
    });
    expect(result).toMatchObject({ status: 'blocked', stage: 'extraction' });
  });

  it('rifiuta una presa dimensionalmente incompatibile senza chiamarla rimovibile', () => {
    const support = artifact();
    support.grip = { diameterMm: 9, position: [0, 0.5, 0.5] };
    expect(checkSupportArtifactRemovalCandidate(baseInput(support))).toMatchObject({
      status: 'blocked',
      stage: 'grip',
    });
  });
});

describe('support artifact to mesh extraction', () => {
  it('applies the column-major transform into model coordinates without mutating source', () => {
    const source = artifact('support', [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      5, 2, 3, 1,
    ]);
    const result = transformSupportArtifactToModel(source);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Array.from(result.mesh.positions).slice(0, 3)).toEqual([5, 2, 3]);
      expect(Array.from(source.mesh.positions).slice(0, 3)).toEqual([0, 0, 0]);
    }
  });

  it('checks extraction against obstacles in the model frame after applying artifact transform', () => {
    const result = checkSupportArtifactExtraction({
      support: artifact('support', [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        5, 0, 0, 1,
      ]),
      obstacles: [boxMesh([3, 0, 0], [4, 1, 1])],
      approach: [1, 0, 0],
      extractionDistanceMm: 2,
      sampleStepMm: 1,
      clearanceMm: 0.1,
    });
    expect(result.status).toBe('blocked');
    if (result.status === 'blocked') expect(result.atMm).toBe(1);
  });

  it('does not claim a clear path when model obstacle geometry is missing', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    expect(checkSupportArtifactRemovalCandidate({
      support,
      targetToleranceMm: 0.01,
      tool: needleNose,
      obstacles: [],
      approach: [1, 0, 0],
      extractionDistanceMm: 1,
      sampleStepMm: 1,
      clearanceMm: 0.1,
    })).toMatchObject({ status: 'not-verified', stage: 'access' });

    expect(checkSupportArtifactExtraction({
      support,
      obstacles: [],
      approach: [1, 0, 0],
      extractionDistanceMm: 2,
    })).toMatchObject({ status: 'not-verified' });

    expect(checkSupportArtifactExtraction({
      support,
      obstacles: undefined as unknown as TriangleMesh[],
      approach: [1, 0, 0],
      extractionDistanceMm: 2,
    })).toMatchObject({ status: 'not-verified' });
  });

  it('does not analyze unknown or non-support artifacts as removable supports', () => {
    const result = checkSupportArtifactExtraction({
      support: artifact('unknown'),
      obstacles: [],
      approach: [1, 0, 0],
      extractionDistanceMm: 1,
    });
    expect(result.status).toBe('not-verified');
  });

  it('rejects singular and non-affine artifact transforms conservatively', () => {
    const singular = [...identity];
    singular[0] = 0;
    expect(transformSupportArtifactToModel(artifact('support', singular)).ok).toBe(false);

    const nonAffine = [...identity];
    nonAffine[3] = 0.1;
    expect(transformSupportArtifactToModel(artifact('support', nonAffine)).ok).toBe(false);
  });
});


describe('integrazione artefatti importati nella scena di rimozione', () => {
  const input = (artifacts: SupportArtifact[]) => ({
    artifacts,
    supportId: 'support-1',
    targetToleranceMm: 0.01,
    tool: needleNose,
    approach: [1, 0, 0] as [number, number, number],
    extractionDistanceMm: 1,
    sampleStepMm: 1,
    clearanceMm: 0.1,
  });

  it('usa soltanto mesh esplicitamente classificate come ostacolo e trasforma entrambi i frame', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const obstacle = artifact('obstacle', [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      100, 100, 100, 1,
    ]);
    obstacle.id = 'model-obstacle';
    const unknown = artifact('unknown');
    unknown.id = 'unclassified';
    const result = checkImportedSupportArtifactRemovalCandidate(input([support, obstacle, unknown]));
    expect(result.status).toBe('candidate');
  });

  it('non promuove mesh unknown/interfaccia a ostacoli e non produce falsi esiti positivi', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const unknown = artifact('unknown');
    unknown.id = 'unknown-mesh';
    expect(checkImportedSupportArtifactRemovalCandidate(input([support, unknown])))
      .toMatchObject({ status: 'not-verified', stage: 'access' });

    unknown.role = 'interface';
    expect(checkImportedSupportArtifactRemovalCandidate(input([support, unknown])))
      .toMatchObject({ status: 'not-verified', stage: 'access' });
  });

  it('rifiuta selezioni assenti, ambigue o con ruolo non supporto', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const obstacle = artifact('obstacle');
    obstacle.id = 'obstacle';
    expect(checkImportedSupportArtifactRemovalCandidate(input([obstacle])))
      .toMatchObject({ status: 'not-verified', stage: 'artifact' });
    expect(checkImportedSupportArtifactRemovalCandidate(input([support, { ...support }])))
      .toMatchObject({ status: 'not-verified', stage: 'artifact' });
    support.role = 'unknown';
    expect(checkImportedSupportArtifactRemovalCandidate(input([support, obstacle])))
      .toMatchObject({ status: 'not-verified', stage: 'artifact' });
  });

  it('rifiuta trasformazioni non valide delle mesh ostacolo', () => {
    const support = artifact();
    support.grip = { diameterMm: 2, position: [0, 0.5, 0.5] };
    const obstacle = artifact('obstacle');
    obstacle.id = 'bad-obstacle';
    obstacle.transformToModel = [...identity];
    (obstacle.transformToModel as number[])[0] = 0;
    expect(checkImportedSupportArtifactRemovalCandidate(input([support, obstacle])))
      .toMatchObject({ status: 'not-verified', stage: 'artifact' });
  });
});
