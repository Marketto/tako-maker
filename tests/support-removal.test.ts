import { describe, expect, it } from 'vitest';
import type { SupportArtifact } from '../src/core/geometry/support-artifact';
import {
  checkSupportArtifactExtraction,
  transformSupportArtifactToModel,
} from '../src/core/kinematics/support-removal';
import type { TriangleMesh } from '../src/core/kinematics/tool-access';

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
  };
}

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
