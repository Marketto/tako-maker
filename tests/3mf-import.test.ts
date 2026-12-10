import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { strToU8, zipSync } from 'fflate';
import { collect3mfArtifacts, collect3mfSupportObjectNames, validate3mfMillimeterUnits } from '../src/core/geometry/import';
import { isIdentifiedSupport, validateSupportArtifact } from '../src/core/geometry/support-artifact';

vi.mock('three/examples/jsm/loaders/3MFLoader.js', async () => {
  const THREE = await import('three');
  return {
    ThreeMFLoader: class {
      parse() {
        const root = new THREE.Group();
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
          'position',
          new THREE.Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 10, 0], 3),
        );
        geometry.setIndex([0, 1, 2]);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
        mesh.name = 'Support mesh';
        root.add(mesh);
        return root;
      }
    },
  };
});

describe('3MF declared units', () => {
  const archive = (rootUnit?: string, childUnit?: string) => {
    const attr = (unit?: string) => unit ? ` unit="${unit}"` : '';
    const zipped = zipSync({
      '3D/3dmodel.model': strToU8(`<?xml version="1.0"?><model${attr(rootUnit)}><resources/><build/></model>`),
      ...(childUnit ? { '3D/Objects/part.model': strToU8(`<?xml version="1.0"?><model${attr(childUnit)}><resources/><build/></model>`) } : {}),
    });
    return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  };

  it('accepts millimeters and the 3MF default when unit is omitted', () => {
    expect(() => validate3mfMillimeterUnits(archive('millimeter'))).not.toThrow();
    expect(() => validate3mfMillimeterUnits(archive())).not.toThrow();
  });

  it('rejects non-millimeter units in the root model', () => {
    expect(() => validate3mfMillimeterUnits(archive('inch'))).toThrow(/unità diverse dai millimetri/);
    expect(() => validate3mfMillimeterUnits(archive('centimeter'))).toThrow();
  });

  it('checks units in component model files as well as the root model', () => {
    expect(() => validate3mfMillimeterUnits(archive('millimeter', 'meter'))).toThrow();
  });
});

describe('3MF explicit support object types', () => {
  const archive = (objects: string[]) => {
    const xml = `<?xml version="1.0"?><model><resources>${objects.join('')}</resources><build/></model>`;
    const zipped = zipSync({ '3D/3dmodel.model': strToU8(xml) });
    return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  };

  it('classifies only named direct-mesh support and solidsupport objects', () => {
    const data = archive([
      '<object id="1" type="support" name="Support Tower"><mesh/></object>',
      '<object id="2" type="solidsupport" name="Solid Support"><mesh/></object>',
      '<object id="3" type="model" name="Body"><mesh/></object>',
      '<object id="4" type="surface" name="Surface"><mesh/></object>',
      '<object id="5" type="support"><mesh/></object>',
      '<object id="6" type="support" name="Composite"><components><component objectid="1"/></components></object>',
    ]);
    expect([...collect3mfSupportObjectNames(data)]).toEqual(['Support Tower', 'Solid Support']);
  });

  it('decodes XML entities and refuses ambiguous duplicate names', () => {
    const data = archive([
      '<object id="1" type="support" name="Support &amp; Base"><mesh/></object>',
      '<object id="2" type="support" name="Shared"><mesh/></object>',
      '<object id="3" type="model" name="Shared"><mesh/></object>',
    ]);
    expect([...collect3mfSupportObjectNames(data)]).toEqual(['Support & Base']);
  });

  it('marks a mesh as support only when its explicit 3MF object name is supplied', () => {
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    mesh.name = 'Support Tower';
    root.add(mesh);
    const [artifact] = collect3mfArtifacts(root, {}, new Set(['Support Tower']));
    expect(artifact.role).toBe('support');
    expect(isIdentifiedSupport(artifact)).toBe(true);
  });
});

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


describe('3MF slicer provenance integration', () => {
  const slicedArchive = (application = 'BambuStudio-2.0.0.3', sliceInfo = '') => {
    const model = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
      '<metadata name="Application">', application, '</metadata>',
      '<resources><object id="1" type="support" name="Support mesh">',
      '<mesh><vertices>',
      '<vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/>',
      '</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>',
      '</object></resources><build><item objectid="1"/></build></model>',
    ].join('');
    const files: Record<string, Uint8Array> = {
      '3D/3dmodel.model': strToU8(model),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" ' +
        'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
        '</Relationships>',
      ),
    };
    if (sliceInfo) files['Metadata/slice_info.config'] = strToU8(sliceInfo);
    const zipped = zipSync(files);
    return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  };

  it('associa slicer, versione e ruolo supporto durante l’importazione 3MF', async () => {
    const { import3mfArtifactsFromBuffer } = await import('../src/core/geometry/import');
    const artifacts = import3mfArtifactsFromBuffer(slicedArchive(
      'BambuStudio-2.0.0.3',
      'X-ACNext-Client-Type = slicer\nX-ACNext-Client-Version = 2.0.0.3',
    ));
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0].role).toBe('support');
    expect(artifacts[0].source).toEqual({
      format: '3mf',
      slicer: 'Anycubic Slicer Next',
      version: '2.0.0.3',
    });
  });

  it('privilegia la provenienza esplicita fornita dall’adapter', async () => {
    const { import3mfArtifactsFromBuffer } = await import('../src/core/geometry/import');
    const artifacts = import3mfArtifactsFromBuffer(slicedArchive('OrcaSlicer-2.3.0'), {
      slicer: 'Adapter custom',
      version: 'custom-build',
    });
    expect(artifacts[0].source).toEqual({
      format: '3mf',
      slicer: 'Adapter custom',
      version: 'custom-build',
    });
  });
});
