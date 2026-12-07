import type { ShapeNode } from '../types';

type Tube = Extract<ShapeNode, { op: 'tube' }>;

/** Un tubo è l'unione degli inviluppi di sfere consecutive: lo riscriviamo con i nodi di base,
    così geometria e raccordi lo trattano come forme convesse note. */
export function expandTube(node: Tube): ShapeNode {
  const rad = (i: number) => (Array.isArray(node.r) ? node.r[i] : node.r);
  const ball = (i: number): ShapeNode => ({ op: 'sphere', r: rad(i), at: node.points[i] });
  const segs: ShapeNode[] = [];
  for (let i = 0; i + 1 < node.points.length; i++) segs.push({ op: 'hull', children: [ball(i), ball(i + 1)] });
  return { op: 'union', children: segs, scale: node.scale, rot: node.rot, at: node.at };
}
