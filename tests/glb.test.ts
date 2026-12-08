import { describe, expect, it } from 'vitest';
import { animatedGlb, quaternionOf } from '../src/core/export/glb';
import { buildChain, jointMatrix } from '../src/core/kinematics/chain';
import { motionProgram } from '../src/core/kinematics/animation';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { checkMotion } from '../src/core/kinematics/motion';
import { emptyDesign, type Design } from '../src/core/types';
import { manifold } from './fixtures';

const SIZE = { SCALAR: 1, VEC3: 3, VEC4: 4 } as Record<string, number>;
const BYTES = { 5126: 4, 5125: 4 } as Record<number, number>;

function parseGlb(b: Uint8Array) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  expect(dv.getUint32(0, true)).toBe(0x46546c67);
  expect(dv.getUint32(4, true)).toBe(2);
  expect(dv.getUint32(8, true)).toBe(b.length);
  const jsonLen = dv.getUint32(12, true);
  expect(dv.getUint32(16, true)).toBe(0x4e4f534a);
  expect(jsonLen % 4).toBe(0);
  const gltf = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jsonLen)));
  const binLen = dv.getUint32(20 + jsonLen, true);
  expect(dv.getUint32(24 + jsonLen, true)).toBe(0x004e4942);
  const bin = b.subarray(28 + jsonLen, 28 + jsonLen + binLen);
  return { gltf, bin };
}

const wheel = (): Design => ({
  ...emptyDesign('Ruota'),
  parts: [
    { id: 'telaio', name: 'Telaio', filamentId: 'f1', shape: { op: 'box', size: [30, 10, 20] } },
    { id: 'ruota', name: 'Ruota', filamentId: 'f2', shape: { op: 'cylinder', r: 12, h: 6, rot: [-90, 0, 0], at: [15, 10.6, 10] } },
  ],
  joints: [{ id: 'asse', type: 'rotary', partA: 'telaio', partB: 'ruota', axis: 'y', origin: [15, 13, 10], radius: 3 }],
});

describe('animazione 3D (.glb)', () => {
  it('quaternione di una rotazione nota', () => {
    const q = quaternionOf(jointMatrix({ id: 'j', type: 'rotary', partA: 'a', partB: 'b', axis: 'z', origin: [0, 0, 0] }, 90));
    expect(q[2]).toBeCloseTo(Math.SQRT1_2);
    expect(q[3]).toBeCloseTo(Math.SQRT1_2);
  });

  it('file glTF 2.0 valido con parti, colori e animazione dei giunti', async () => {
    const d = wheel();
    const w = await manifold();
    const r = evaluateDesign(w, d);
    const m = checkMotion(w, d, r.parts, r.touching);
    const glb = animatedGlb(r.parts.map((p) => ({ id: p.id, name: p.name, mesh: p.mesh, color: p.id === 'ruota' ? '#ff0000' : '#00ff00' })), buildChain(d, r.touching), [{ name: 'Tutto', program: motionProgram(m)! }, { name: 'Asse', program: motionProgram(m, ['asse'])! }], 'Ruota');
    expect(parseGlb(glb).gltf.animations.map((a: { name: string }) => a.name)).toEqual(['Tutto', 'Asse']);
    const { gltf, bin } = parseGlb(glb);
    expect(gltf.asset.version).toBe('2.0');
    expect(gltf.meshes).toHaveLength(2);
    expect(gltf.materials[0].pbrMetallicRoughness.baseColorFactor.slice(0, 3)).toEqual([0, 1, 0]);
    // Ogni accessor sta dentro il suo bufferView, ogni bufferView dentro il buffer.
    expect(gltf.buffers[0].byteLength).toBe(bin.length);
    for (const v of gltf.bufferViews) expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(bin.length);
    for (const a of gltf.accessors) expect(a.count * SIZE[a.type] * BYTES[a.componentType]).toBeLessThanOrEqual(gltf.bufferViews[a.bufferView].byteLength);
    // Animazione: solo la ruota si muove, tempi crescenti, quaternioni unitari.
    const anim = gltf.animations[0];
    const targets = new Set(anim.channels.map((c: { target: { node: number } }) => gltf.nodes[c.target.node].name));
    expect([...targets]).toEqual(['Ruota']);
    const s = anim.samplers[anim.channels.find((c: { target: { path: string } }) => c.target.path === 'rotation').sampler];
    const view = (i: number) => {
      const a = gltf.accessors[i];
      const v = gltf.bufferViews[a.bufferView];
      return new Float32Array(bin.slice(v.byteOffset, v.byteOffset + a.count * SIZE[a.type] * 4).buffer);
    };
    const times = view(s.input);
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
    const q = view(s.output);
    for (let i = 0; i < q.length; i += 4) expect(Math.hypot(q[i], q[i + 1], q[i + 2], q[i + 3])).toBeCloseTo(1, 4);
  });

  it('senza giunti: solo il modello, senza animazione', async () => {
    const d = { ...wheel(), joints: [] };
    const r = evaluateDesign(await manifold(), d);
    const { gltf } = parseGlb(animatedGlb(r.parts.map((p) => ({ id: p.id, name: p.name, mesh: p.mesh, color: '#888888' })), null, []));
    expect(gltf.animations).toBeUndefined();
  });

  it('il programma oscilla dentro il movimento libero e parte dalla posizione disegnata', () => {
    const p = motionProgram({ joints: [{ id: 'a', unit: 'deg', range: [-20, 40] }, { id: 'b', unit: 'deg', range: [0, 360], full: true }], hits: [], loose: [], errors: [], partial: false })!;
    for (let s = 0; s < 4; s += 0.1) {
      const v = p.valuesAt(s);
      expect(v.a).toBeGreaterThanOrEqual(-20);
      expect(v.a).toBeLessThanOrEqual(40);
      expect(v.b).toBeGreaterThanOrEqual(0);
      expect(v.b).toBeLessThan(360);
    }
    expect(p.valuesAt(0).a).toBeCloseTo(0);
    expect(motionProgram({ joints: [{ id: 'x', unit: 'deg', range: [0, 0] }], hits: [], loose: [], errors: [], partial: false })).toBeNull();
  });
});
