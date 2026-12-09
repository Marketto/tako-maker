import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { collect3mfArtifacts } from '../src/core/geometry/import';
import { isIdentifiedSupport, validateSupportArtifact } from '../src/core/geometry/support-artifact';

describe('3MF scene import', () => {
  it('preserves independent meshes and world transforms without guessing support roles', () => {
    const root = new Group();
    const first = new Mesh(new BoxGeometry(2, 4, 6), new MeshBasicMaterial());
    first.name = 'part-body';
    first.position.set(10, 20, 30);
    const second = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    second.name = 'support-candidate';
    second.position.set(-5, 7, 9);
    root.add(first, second);

    const artifacts = collect3mfArtifacts(root, { slicer: 'fixture', version: '1.0' });
    expect(artifacts).toHaveLength(2);
    expect(artifacts.map((artifact) => artifact.id)).toEqual(['part-body', 'support-candidate']);
    expect(artifacts.map((artifact) => artifact.role)).toEqual(['unknown', 'unknown']);
    expect(artifacts[0].transformToModel.slice(12, 15)).toEqual([10, 20, 30]);
    expect(artifacts[1].transformToModel.slice(12, 15)).toEqual([-5, 7, 9]);
    expect(artifacts[0].mesh.positions.length).toBeGreaterThan(0);
    expect(artifacts[0].mesh.indices.length).toBeGreaterThan(0);
    expect(artifacts.every((artifact) => validateSupportArtifact(artifact).ok)).toBe(true);
    expect(artifacts.every((artifact) => !isIdentifiedSupport(artifact))).toBe(true);
  });

  it('makes identifiers unique when slicer object names are repeated', () => {
    const root = new Group();
    const a = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    const b = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    a.name = 'repeated';
    b.name = 'repeated';
    root.add(a, b);
    expect(collect3mfArtifacts(root).map((artifact) => artifact.id)).toEqual(['repeated', 'repeated#2']);
  });

  it('keeps parent and child transforms in the world matrix', () => {
    const root = new Group();
    root.position.set(100, 0, 0);
    const parent = new Group();
    parent.position.set(0, 20, 0);
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    mesh.position.set(0, 0, 30);
    parent.add(mesh);
    root.add(parent);

    const [artifact] = collect3mfArtifacts(root);
    expect(artifact.transformToModel.slice(12, 15)).toEqual([100, 20, 30]);
  });
});
