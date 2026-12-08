import type { ShapeNode, Vec3 } from '../types';
import { expandTube } from './tube';

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

const EMPTY: Bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };

function corners(b: Bounds): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
}

function fromPoints(pts: Vec3[]): Bounds {
  const b: Bounds = { min: [...EMPTY.min] as Vec3, max: [...EMPTY.max] as Vec3 };
  for (const p of pts) for (let k = 0; k < 3; k++) {
    b.min[k] = Math.min(b.min[k], p[k]);
    b.max[k] = Math.max(b.max[k], p[k]);
  }
  return b;
}

/** Rotazione come Manifold.rotate: prima attorno a X, poi Y, poi Z (gradi). */
export function rotatePoint(p: Vec3, rot: Vec3): Vec3 {
  let [x, y, z] = p;
  const [ax, ay, az] = rot.map((d) => (d * Math.PI) / 180);
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
  [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
  [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  return [x, y, z];
}

function isEmpty(b: Bounds) {
  return b.min.some((v, k) => !(v <= b.max[k]));
}

/** Ingombro stimato di una forma senza calcolare la geometria (per difetto mai più piccolo del vero,
    salvo le mesh importate, che restituiscono null). Serve alle operazioni che tagliano o dispongono parti. */
export function shapeBounds(node: ShapeNode): Bounds | null {
  let b: Bounds | null;
  switch (node.op) {
    case 'box':
      b = node.center ? { min: node.size.map((s) => -s / 2) as Vec3, max: node.size.map((s) => s / 2) as Vec3 } : { min: [0, 0, 0], max: [...node.size] as Vec3 };
      break;
    case 'cylinder': {
      const r = Math.max(node.r, node.r2 ?? node.r);
      const z0 = node.center ? -node.h / 2 : 0;
      b = { min: [-r, -r, z0], max: [r, r, z0 + node.h] };
      break;
    }
    case 'sphere':
      b = { min: [-node.r, -node.r, -node.r], max: [node.r, node.r, node.r] };
      break;
    case 'tube':
      return shapeBounds(expandTube(node));
    case 'mesh':
      return null;
    case 'union':
    case 'hull': {
      const kids = node.children.map(shapeBounds);
      if (kids.some((k) => k === null)) return null;
      b = fromPoints(kids.flatMap((k) => (isEmpty(k!) ? [] : [k!.min, k!.max])));
      break;
    }
    case 'difference':
      b = node.children.length ? shapeBounds(node.children[0]) : null;
      if (!b) return null;
      break;
    case 'intersection': {
      const kids = node.children.map(shapeBounds).filter((k): k is Bounds => !!k);
      if (!kids.length) return null;
      b = { min: [0, 1, 2].map((k) => Math.max(...kids.map((c) => c.min[k]))) as Vec3, max: [0, 1, 2].map((k) => Math.min(...kids.map((c) => c.max[k]))) as Vec3 };
      break;
    }
  }
  if (isEmpty(b)) return b;
  let pts = corners(b);
  if (node.scale !== undefined && node.scale !== 1) {
    const s = typeof node.scale === 'number' ? [node.scale, node.scale, node.scale] : node.scale;
    pts = pts.map((p) => [p[0] * s[0], p[1] * s[1], p[2] * s[2]]);
  }
  if (node.rot) pts = pts.map((p) => rotatePoint(p, node.rot!));
  if (node.at) pts = pts.map((p) => [p[0] + node.at![0], p[1] + node.at![1], p[2] + node.at![2]]);
  return fromPoints(pts);
}
