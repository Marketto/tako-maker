/* Animazione 3D in un file glTF binario (.glb): le parti con i loro colori e i movimenti dei
   giunti come animazione che si ripete. Si apre in qualunque visualizzatore 3D (Windows, macOS,
   Android, siti come gltf-viewer, Blender) e si gira con il dito: non è un video. */
import type { RawMesh } from '../geometry/evaluate';
import { poseMatrices, type Chain, type Mat4 } from '../kinematics/chain';
import type { MotionProgram } from '../kinematics/animation';

export interface GlbPart {
  id: string;
  name: string;
  mesh: RawMesh;
  /** Colore #rrggbb. */
  color: string;
}

/** Fotogrammi al secondo dei movimenti campionati. */
export const GLB_FPS = 20;

function srgbToLinear(hex: string): number[] {
  const n = parseInt(/^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '9aa0a6', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.pow(c / 255, 2.2));
}

/** Quaternione [x, y, z, w] della parte di rotazione di una matrice rigida (per colonne). */
export function quaternionOf(m: Mat4): [number, number, number, number] {
  const [m00, m10, m20, , m01, m11, m21, , m02, m12, m22] = m;
  const tr = m00 + m11 + m22;
  let x, y, z, w;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  return [x, y, z, w];
}

/** `clips`: animazioni nel file (la prima parte da sola nei visualizzatori; le altre si scelgono dal loro elenco). */
export function animatedGlb(parts: GlbPart[], chain: Chain | null, clips: { name: string; program: MotionProgram }[], title = 'Printopus'): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const add = (data: ArrayBufferView, target?: number): number => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(bytes, new Uint8Array(pad));
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
    offset += bytes.length + pad;
    return bufferViews.length - 1;
  };
  const accessor = (a: Record<string, unknown>) => (accessors.push(a), accessors.length - 1);

  // Centro in pianta e base a terra, come sul piatto.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let i = 0; i < p.mesh.positions.length; i += 3) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], p.mesh.positions[i + k]);
    hi[k] = Math.max(hi[k], p.mesh.positions[i + k]);
  }

  const meshes: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [{ name: title, rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2], scale: [0.001, 0.001, 0.001], children: [1] }, { name: 'centro', translation: [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]], children: [] }];
  const partNode = new Map<string, number>();
  for (const p of parts) {
    if (!p.mesh.indices?.length) continue;
    const pos = p.mesh.positions;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
    const posAcc = accessor({ bufferView: add(new Float32Array(pos), 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
    const idxAcc = accessor({ bufferView: add(new Uint32Array(p.mesh.indices), 34963), componentType: 5125, count: p.mesh.indices.length, type: 'SCALAR' });
    materials.push({ name: p.name, pbrMetallicRoughness: { baseColorFactor: [...srgbToLinear(p.color), 1], metallicFactor: 0.05, roughnessFactor: 0.55 } });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: posAcc }, indices: idxAcc, material: materials.length - 1 }] });
    nodes.push({ name: p.name, mesh: meshes.length - 1 });
    partNode.set(p.id, nodes.length - 1);
    (nodes[1].children as number[]).push(nodes.length - 1);
  }

  const animations: Record<string, unknown>[] = [];
  for (const { name: clipName, program } of chain ? clips : []) {
    const frames = Math.round(program.periodS * GLB_FPS);
    const times = new Float32Array(frames + 1).map((_, i) => (i * program.periodS) / frames);
    const poses = Array.from(times, (s) => poseMatrices(chain!, program.valuesAt(s)));
    const input = accessor({ bufferView: add(times), componentType: 5126, count: times.length, type: 'SCALAR', min: [0], max: [program.periodS] });
    const samplers: Record<string, unknown>[] = [];
    const channels: Record<string, unknown>[] = [];
    for (const [id, node] of partNode) {
      if (!poses.some((m) => m.has(id))) continue;
      const tr = new Float32Array(times.length * 3);
      const rot = new Float32Array(times.length * 4);
      poses.forEach((m, i) => {
        const mat = m.get(id) ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
        tr.set([mat[12], mat[13], mat[14]], i * 3);
        rot.set(quaternionOf(mat), i * 4);
      });
      // Quaternioni consecutivi dallo stesso lato, così l'interpolazione non fa il giro lungo.
      for (let i = 1; i < times.length; i++) {
        const d = rot[i * 4] * rot[i * 4 - 4] + rot[i * 4 + 1] * rot[i * 4 - 3] + rot[i * 4 + 2] * rot[i * 4 - 2] + rot[i * 4 + 3] * rot[i * 4 - 1];
        if (d < 0) for (let k = 0; k < 4; k++) rot[i * 4 + k] = -rot[i * 4 + k];
      }
      samplers.push({ input, output: accessor({ bufferView: add(tr), componentType: 5126, count: times.length, type: 'VEC3' }), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path: 'translation' } });
      samplers.push({ input, output: accessor({ bufferView: add(rot), componentType: 5126, count: times.length, type: 'VEC4' }), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path: 'rotation' } });
    }
    if (channels.length) animations.push({ name: clipName, samplers, channels });
  }

  const bin = new Uint8Array(offset);
  let o = 0;
  for (const c of chunks) {
    bin.set(c, o);
    o += c.length;
  }
  const gltf = {
    asset: { version: '2.0', generator: 'Printopus' },
    scene: 0,
    scenes: [{ name: title, nodes: [0] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: bin.length }],
    ...(animations.length ? { animations } : {}),
  };
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  const jpad = (4 - (json.length % 4)) % 4;
  if (jpad) {
    const padded = new Uint8Array(json.length + jpad).fill(0x20);
    padded.set(json);
    json = padded;
  }
  const total = 12 + 8 + json.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // glTF
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, json.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // JSON
  out.set(json, 20);
  dv.setUint32(20 + json.length, bin.length, true);
  dv.setUint32(24 + json.length, 0x004e4942, true); // BIN
  out.set(bin, 28 + json.length);
  return out;
}
