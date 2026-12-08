/* Catena cinematica: quali parti si muovono con quale giunto e dove stanno per una data
   configurazione dei giunti. Puro (niente manifold né three.js): lo usano il controllo dei
   movimenti, l'anteprima 3D animata e l'esportazione glTF. Matrici 4×4 in ordine per colonne. */
import type { Design, Joint, Vec3 } from '../types';

export type Mat4 = number[];

export const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

export function apply(m: Mat4, p: Vec3): Vec3 {
  return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]) as Vec3;
}

const AXIS: Record<Joint['axis'], Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Unità del movimento: gradi per cerniere e perni, millimetri per i cursori. */
export const unitOf = (j: Joint): 'deg' | 'mm' => (j.type === 'slider' ? 'mm' : 'deg');

/** Movimento di B rispetto ad A per il valore `v` (gradi in senso antiorario guardando dalla punta dell'asse, o mm). */
export function jointMatrix(j: Joint, v: number): Mat4 {
  const [ax, ay, az] = AXIS[j.axis];
  if (j.type === 'slider') return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ax * v, ay * v, az * v, 1];
  const a = (v * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  // Rotazione di Rodrigues attorno all'asse unitario, poi traslata sull'origine del giunto.
  const R = [
    t * ax * ax + c, t * ax * ay + s * az, t * ax * az - s * ay, 0,
    t * ax * ay - s * az, t * ay * ay + c, t * ay * az + s * ax, 0,
    t * ax * az + s * ay, t * ay * az - s * ax, t * az * az + c, 0,
    0, 0, 0, 1,
  ];
  const [ox, oy, oz] = j.origin;
  const T = (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  return mul(T(ox, oy, oz), mul(R, T(-ox, -oy, -oz)));
}

export type ChainError = { kind: 'two-joints'; part: string; joints: [string, string] } | { kind: 'loop'; part: string };

export interface Chain {
  /** Giunto che muove ogni parte rispetto alla sua "madre" (assente per le parti ferme). */
  jointOf: Map<string, Joint>;
  /** Parti che si muovono con ciascun giunto (la sua parte B e tutte quelle appese a lei). */
  moving: Map<string, Set<string>>;
  /** Parti senza giunto attaccate (si toccano) a una parte mobile: si muovono con lei. */
  attached: Map<string, string>;
  /** Giunti in ordine dalla radice alle foglie. */
  order: Joint[];
  /** Problemi della catena (parte mossa da due giunti, anelli). */
  errors: ChainError[];
}

/** `touching`: coppie di parti a contatto senza giunto (dal calcolo della geometria): la parte senza giunto
    segue quella mobile che tocca (es. gli occhi incassati in un segmento di un corpo snodato). */
export function buildChain(d: Design, touching: [string, string][] = []): Chain {
  const errors: ChainError[] = [];
  const jointOf = new Map<string, Joint>();
  for (const j of d.joints) {
    if (jointOf.has(j.partB)) {
      errors.push({ kind: 'two-joints', part: j.partB, joints: [jointOf.get(j.partB)!.id, j.id] });
      continue;
    }
    jointOf.set(j.partB, j);
  }
  // Anelli: risalendo dalle madri si deve arrivare a una parte ferma.
  for (const [part] of jointOf) {
    const seen = new Set<string>([part]);
    let cur = jointOf.get(part)?.partA;
    while (cur && jointOf.has(cur)) {
      if (seen.has(cur)) {
        errors.push({ kind: 'loop', part });
        jointOf.delete(part);
        break;
      }
      seen.add(cur);
      cur = jointOf.get(cur)!.partA;
    }
  }
  const inChain = (p: string) => jointOf.has(p) || attached.has(p);
  const attached = new Map<string, string>();
  for (let changed = true; changed; ) {
    changed = false;
    for (const [a, b] of touching)
      for (const [free, other] of [[a, b], [b, a]]) {
        if (inChain(free) || !inChain(other)) continue;
        attached.set(free, attached.get(other) ?? other);
        changed = true;
      }
  }
  const children = new Map<string, string[]>();
  for (const [b, j] of jointOf) children.set(j.partA, [...(children.get(j.partA) ?? []), b]);
  for (const [p, anchor] of attached) children.set(anchor, [...(children.get(anchor) ?? []), p]);
  const subtree = (p: string): Set<string> => {
    const out = new Set<string>([p]);
    for (const c of children.get(p) ?? []) for (const x of subtree(c)) out.add(x);
    return out;
  };
  const moving = new Map<string, Set<string>>();
  for (const [b, j] of jointOf) moving.set(j.id, subtree(b));
  const depth = (p: string): number => (jointOf.has(p) ? 1 + depth(jointOf.get(p)!.partA) : 0);
  const order = [...jointOf.values()].sort((a, b) => depth(a.partB) - depth(b.partB));
  return { jointOf, attached, moving, order, errors };
}

/** Posizione di ogni parte mobile per i valori dei giunti (quelli mancanti valgono 0). */
export function poseMatrices(chain: Chain, values: Record<string, number>): Map<string, Mat4> {
  const out = new Map<string, Mat4>();
  const world = (p: string): Mat4 => {
    const cached = out.get(p);
    if (cached) return cached;
    const anchor = chain.attached.get(p);
    if (anchor) {
      const m = world(anchor);
      if (m !== IDENTITY) out.set(p, m);
      return m;
    }
    const j = chain.jointOf.get(p);
    if (!j) return IDENTITY;
    const m = mul(world(j.partA), jointMatrix(j, values[j.id] ?? 0));
    out.set(p, m);
    return m;
  };
  for (const p of chain.jointOf.keys()) world(p);
  for (const p of chain.attached.keys()) world(p);
  return out;
}
