/* Corpo snodato "flexi": taglia una parte in segmenti lungo un asse orizzontale e li unisce con
   cerniere verticali stampate già montate. Tra un segmento e l'altro resta un taglio a V che lascia
   ruotare ogni snodo di ±bendDeg nel piano del piatto. Tutto in DSL: la geometria la fa evaluate. */
import type { Design, Joint, Part, ShapeNode, Vec3 } from '../types';
import { shapeBounds } from './bounds';
import { DesignError } from './ops';

export interface FlexiOp {
  op: 'flexi';
  /** Parte da snodare. */
  id: string;
  /** Asse lungo cui si susseguono i segmenti (orizzontale). */
  along: 'x' | 'y';
  /** Numero di segmenti (2-12). */
  segments: number;
  /** Rotazione massima di ogni snodo da ciascun lato, in gradi (5-45, predefinito 25). */
  bendDeg?: number;
  /** Tratto da snodare lungo l'asse (mm, coordinate del mondo); predefinito: tutta la parte. */
  from?: number;
  to?: number;
}

export const FLEXI = {
  minSegments: 2,
  maxSegments: 12,
  defaultBendDeg: 15,
  /** Distanza minima tra due tagli (mm): sotto, i segmenti sono troppo corti per le nocche. */
  minPitch: 8,
  /** Gioco del taglio sull'asse dello snodo (mm). */
  gap: 0.5,
  /** Raggio delle nocche: frazione della larghezza della parte, con limiti (mm). */
  knuckle: { frac: 0.16, min: 2.6, max: 5 },
};

/** Semispazio delimitato da un piano perpendicolare all'asse, ruotato di `deg` attorno alla verticale. */
function halfSpace(along: 'x' | 'y', side: 1 | -1, pivot: Vec3, deg: number, S: number): ShapeNode {
  // Costruito con l'asse lungo +Y, poi girato se l'asse è X.
  const box: ShapeNode = { op: 'box', size: [2 * S, S, 2 * S], at: [-S, side === 1 ? 0 : -S, -S] };
  const turn = along === 'y' ? deg : deg - 90;
  return { op: 'union', children: [box], rot: [0, 0, turn], at: pivot };
}

/** Regione a cuneo dopo (+1) o prima (-1) del taglio in `pivot`: il cuneo si apre allontanandosi dallo snodo. */
function wedge(along: 'x' | 'y', side: 1 | -1, pivot: Vec3, halfDeg: number, S: number): ShapeNode {
  const k = along === 'y' ? 1 : 0;
  const p = [...pivot] as Vec3;
  p[k] += (side * FLEXI.gap) / 2;
  return { op: 'intersection', children: [halfSpace(along, side, p, halfDeg, S), halfSpace(along, side, p, -halfDeg, S)] };
}

export function flexify(d: Design, o: FlexiOp): void {
  const i = d.parts.findIndex((p) => p.id === o.id);
  if (i < 0) throw new DesignError(`Parte "${o.id}" non trovata`);
  const part = d.parts[i];
  if (o.along !== 'x' && o.along !== 'y') throw new DesignError('flexi.along: "x" o "y"');
  if (!Number.isInteger(o.segments) || o.segments < FLEXI.minSegments || o.segments > FLEXI.maxSegments) throw new DesignError(`flexi.segments: da ${FLEXI.minSegments} a ${FLEXI.maxSegments}`);
  const bend = o.bendDeg ?? FLEXI.defaultBendDeg;
  if (!(bend >= 5 && bend <= 45)) throw new DesignError('flexi.bendDeg: tra 5 e 45 gradi');
  if (part.button) throw new DesignError('Un pulsante non si può snodare');
  const b = shapeBounds(part.shape);
  if (!b) throw new DesignError('flexi: per le mesh importate indica "from" e "to"');
  const k = o.along === 'y' ? 1 : 0;
  const w = 1 - k; // asse orizzontale perpendicolare
  const from = o.from ?? b.min[k];
  const to = o.to ?? b.max[k];
  if (!(to > from)) throw new DesignError('flexi: "to" deve essere maggiore di "from"');
  const pitch = (to - from) / o.segments;
  if (pitch < FLEXI.minPitch) throw new DesignError(`flexi: segmenti troppo corti (${pitch.toFixed(1)} mm, minimo ${FLEXI.minPitch}): usane meno`);

  const S = 2 * Math.max(...[0, 1, 2].map((a) => Math.abs(b.max[a]) + Math.abs(b.min[a]))) + 50;
  const center = (b.min[w] + b.max[w]) / 2;
  const zMid = (b.min[2] + b.max[2]) / 2;
  const width = b.max[w] - b.min[w];
  const R = Math.min(FLEXI.knuckle.max, Math.max(FLEXI.knuckle.min, width * FLEXI.knuckle.frac));
  const cuts = Array.from({ length: o.segments - 1 }, (_, n) => from + pitch * (n + 1));
  const pivotAt = (c: number): Vec3 => {
    const p: Vec3 = [0, 0, zMid];
    p[k] = c;
    p[w] = center;
    return p;
  };

  const ids = Array.from({ length: o.segments }, (_, n) => `${part.id}_${n + 1}`);
  for (const id of ids) if (d.parts.some((p) => p.id === id)) throw new DesignError(`flexi: la parte "${id}" esiste già`);
  const segs: Part[] = ids.map((id, n) => {
    const limits: ShapeNode[] = [];
    if (n > 0) limits.push(wedge(o.along, 1, pivotAt(cuts[n - 1]), bend / 2, S));
    if (n < o.segments - 1) limits.push(wedge(o.along, -1, pivotAt(cuts[n]), bend / 2, S));
    const { button: _b, ...rest } = part;
    return { ...rest, id, name: `${part.name} ${n + 1}`, shape: { op: 'intersection', children: [part.shape, ...limits] } };
  });
  d.parts.splice(i, 1, ...segs);

  // I giunti che usavano la parte passano al segmento che contiene la loro origine.
  const segOf = (v: number) => ids[Math.min(o.segments - 1, Math.max(0, cuts.filter((c) => v > c).length))];
  for (const j of d.joints) {
    if (j.partA === part.id) j.partA = segOf(j.origin[k]);
    if (j.partB === part.id) j.partB = segOf(j.origin[k]);
  }
  if (d.samples) d.samples = d.samples.filter((s) => s.regions.every((r) => r.part !== part.id));
  if (d.printPlan.orient?.[part.id]) {
    const down = d.printPlan.orient[part.id];
    delete d.printPlan.orient[part.id];
    for (const id of ids) d.printPlan.orient[id] = down;
  }

  const joints: Joint[] = cuts.map((c, n) => ({
    id: `${part.id}_snodo_${n + 1}`,
    type: 'hinge',
    partA: ids[n],
    partB: ids[n + 1],
    axis: 'z',
    origin: pivotAt(c),
    radius: Math.round(R * 10) / 10,
    fit: true,
  }));
  for (const j of joints) if (d.joints.some((x) => x.id === j.id)) throw new DesignError(`flexi: il giunto "${j.id}" esiste già`);
  d.joints.push(...joints);
}
