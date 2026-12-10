/* Controllo dei movimenti: per ogni giunto trova fin dove si muove senza urti (o verifica il
   movimento previsto in `range`), prova le combinazioni di tutti i giunti e controlla che le parti
   mobili restino agganciate (non si sfilino spingendole in nessuna direzione). Lavora sulle mesh
   finali, con un limite di tempo: se lo supera, il risultato è segnato come parziale. */
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { Design, Joint, Vec3 } from '../types';
import type { RawMesh } from '../geometry/evaluate';
import { buildChain, poseMatrices, unitOf, type Chain, type ChainError, type Mat4 } from './chain';

export const MOTION = {
  /** Passo del giro dei perni e delle cerniere (gradi) e dei cursori (mm). */
  stepDeg: 7.5,
  stepMm: 1,
  /** Fin dove si prova una cerniera senza `range` (gradi per lato). */
  hingeMaxDeg: 180,
  /** Volume di compenetrazione oltre cui due parti urtano (mm³): sotto è rumore delle faccette. */
  hitMm3: 0.5,
  /** Con gli scatti la costola entra nelle scanalature: tra quelle due parti si tollera di più. */
  detentHitMm3: 8,
  /** Combinazioni casuali oltre a quelle agli estremi. */
  randomCombos: 12,
  /** Spostamenti (mm) con cui si prova a sfilare una parte mobile. */
  pullSteps: [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256],
  /** Tempo massimo del controllo (ms). */
  budgetMs: 2500,
};

export interface JointMotion {
  id: string;
  unit: 'deg' | 'mm';
  /** Movimento libero trovato (o quello previsto, se verificato senza urti). */
  range: [number, number];
  /** Gira di 360° senza urti (solo perni). */
  full?: boolean;
  /** Movimento previsto dal progetto, se indicato. */
  intended?: [number, number];
  /** Parti che fermano il movimento ai due estremi (se c'è un urto). */
  stopMin?: string;
  stopMax?: string;
}

export interface MotionHit {
  /** Valori dei giunti nella configurazione che urta. */
  values: Record<string, number>;
  parts: [string, string];
  volume: number;
  /** Urto trovato solo combinando più giunti. */
  combo: boolean;
}

export interface MotionLoose {
  joint: string;
  part: string;
  /** Direzione in cui si sfila, es. "+z". */
  dir: string;
  /** Configurazione in cui si sfila. */
  values: Record<string, number>;
}

export interface MotionReport {
  joints: JointMotion[];
  hits: MotionHit[];
  loose: MotionLoose[];
  errors: ChainError[];
  /** Tempo finito prima di aver provato tutto. */
  partial: boolean;
}

type Ctx = { w: ManifoldToplevel; parts: Map<string, Manifold>; boxes: Map<string, { min: Vec3; max: Vec3 }>; garbage: Manifold[]; deadline: number };

function toManifold(w: ManifoldToplevel, m: RawMesh): Manifold | null {
  try {
    const out = new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));
    return out.isEmpty() ? null : out;
  } catch {
    return null;
  }
}

const keep = (c: Ctx, m: Manifold) => (c.garbage.push(m), m);
const timeUp = (c: Ctx) => Date.now() > c.deadline;

/** Parti mosse nella posa, già trasformate. */
function posed(c: Ctx, mats: Map<string, Mat4>, ids: Iterable<string>): Map<string, Manifold> {
  const out = new Map<string, Manifold>();
  for (const id of ids) {
    const m = c.parts.get(id);
    if (!m) continue;
    const t = mats.get(id);
    out.set(id, t ? keep(c, m.transform(t as never)) : m);
  }
  return out;
}

function boxOf(m: Manifold): { min: Vec3; max: Vec3 } {
  const b = m.boundingBox();
  return { min: [...b.min] as Vec3, max: [...b.max] as Vec3 };
}

const boxesTouch = (a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] && b.min[k] <= a.max[k]);

function overlap(c: Ctx, a: Manifold, b: Manifold): number {
  if (!boxesTouch(boxOf(a), boxOf(b))) return 0;
  const i = keep(c, a.intersect(b));
  return i.isEmpty() ? 0 : i.volume();
}

/** Primo urto tra le parti `movers` (in posa) e tutte le altre, o tra mover di catene diverse. */
function firstHit(c: Ctx, d: Design, chain: Chain, values: Record<string, number>, onlyMovers?: Set<string>): { parts: [string, string]; volume: number } | null {
  const mats = poseMatrices(chain, values);
  const all = posed(c, mats, c.parts.keys());
  const ids = [...all.keys()];
  const detentPair = new Set(d.joints.filter((j) => j.detent?.enabled).map((j) => [j.partA, j.partB].sort().join('|')));
  for (let i = 0; i < ids.length; i++)
    for (let k = i + 1; k < ids.length; k++) {
      const a = ids[i], b = ids[k];
      if (onlyMovers && !onlyMovers.has(a) && !onlyMovers.has(b)) continue;
      // Due parti ferme tra loro non cambiano: i loro contatti sono quelli del modello, non urti di movimento.
      if (!mats.has(a) && !mats.has(b)) continue;
      const v = overlap(c, all.get(a)!, all.get(b)!);
      const limit = detentPair.has([a, b].sort().join('|')) ? MOTION.detentHitMm3 : MOTION.hitMm3;
      if (v > limit) return { parts: [a, b], volume: v };
    }
  return null;
}

/** Sposta dal valore 0 verso `dir` finché non urta; restituisce l'ultimo valore libero. */
function sweep(c: Ctx, d: Design, chain: Chain, j: Joint, dir: 1 | -1, limit: number): { reach: number; stop?: string } {
  const step = unitOf(j) === 'deg' ? MOTION.stepDeg : MOTION.stepMm;
  const movers = chain.moving.get(j.id)!;
  let last = 0;
  for (let v = step; v <= limit + 1e-9; v += step) {
    if (timeUp(c)) return { reach: last };
    const hit = firstHit(c, d, chain, { [j.id]: dir * v }, movers);
    if (hit) return { reach: last, stop: movers.has(hit.parts[0]) ? hit.parts[1] : hit.parts[0] };
    last = dir * v;
  }
  return { reach: dir * limit };
}

/** Una parte mobile si sfila se, spinta in linea retta in una direzione, non tocca mai niente. */
function escapes(c: Ctx, chain: Chain, j: Joint, values: Record<string, number>): string | null {
  const movers = chain.moving.get(j.id)!;
  const mats = poseMatrices(chain, values);
  const all = posed(c, mats, c.parts.keys());
  const others = [...all.entries()].filter(([id]) => !movers.has(id));
  const moving = [...all.entries()].filter(([id]) => movers.has(id));
  if (!others.length) return null;
  // L'asse del giunto segue la parte madre nella posa.
  const parentMat = mats.get(j.partA);
  const ax: Vec3 = j.axis === 'x' ? [1, 0, 0] : j.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
  const rot = (v: Vec3): Vec3 => (parentMat ? ([0, 1, 2].map((r) => parentMat[r] * v[0] + parentMat[4 + r] * v[1] + parentMat[8 + r] * v[2]) as Vec3) : v);
  const perp: Vec3[] = j.axis === 'x' ? [[0, 1, 0], [0, 0, 1]] : j.axis === 'y' ? [[1, 0, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0]];
  const dirs: { v: Vec3; name: string }[] = [];
  const name = (v: Vec3, s: string) => `${s}${'xyz'[v.findIndex((k) => k !== 0)]}`;
  // Il cursore si muove lungo l'asse: quella direzione la controlla il giro, non la presa.
  if (j.type !== 'slider') dirs.push({ v: ax, name: name(ax, '+') }, { v: ax.map((k) => -k) as Vec3, name: name(ax, '-') });
  for (const p of perp) dirs.push({ v: p, name: name(p, '+') }, { v: p.map((k) => -k) as Vec3, name: name(p, '-') });
  const span = Math.max(...moving.map(([, m]) => {
    const b = boxOf(m);
    return Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  }));
  const reach = span + Math.max(...others.map(([, m]) => {
    const b = boxOf(m);
    return Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
  })) + 2;
  for (const dir of dirs) {
    const v = rot(dir.v);
    let free = true;
    for (const dist of [...MOTION.pullSteps.filter((s) => s < reach), reach]) {
      if (timeUp(c)) return null;
      const shifted = moving.map(([, m]) => keep(c, m.translate([v[0] * dist, v[1] * dist, v[2] * dist])));
      if (shifted.some((m) => others.some(([, o]) => overlap(c, m, o) > MOTION.hitMm3))) {
        free = false;
        break;
      }
    }
    if (free) return dir.name;
  }
  return null;
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export function checkMotion(w: ManifoldToplevel, d: Design, meshes: { id: string; mesh: RawMesh }[], touching: [string, string][] = []): MotionReport {
  const report: MotionReport = { joints: [], hits: [], loose: [], errors: [], partial: false };
  if (!d.joints.length) return report;
  const chain = buildChain(d, touching);
  report.errors.push(...chain.errors);
  const c: Ctx = { w, parts: new Map(), boxes: new Map(), garbage: [], deadline: Date.now() + MOTION.budgetMs };
  try {
    for (const p of meshes) {
      const m = toManifold(w, p.mesh);
      if (m) {
        c.garbage.push(m);
        c.parts.set(p.id, m);
      }
    }
    // 1. Ogni giunto da solo, gli altri fermi.
    for (const j of chain.order) {
      if (!c.parts.has(j.partB)) continue;
      const unit = unitOf(j);
      const jm: JointMotion = { id: j.id, unit, range: [0, 0], intended: j.range };
      if (j.range) {
        // Movimento previsto: lo percorro tutto e segnalo il primo urto.
        const step = unit === 'deg' ? MOTION.stepDeg : MOTION.stepMm;
        const [lo, hi] = j.range;
        let ok = true;
        for (let v = lo; v <= hi + 1e-9; v += step) {
          if (timeUp(c)) break;
          const hit = firstHit(c, d, chain, { [j.id]: Math.min(v, hi) }, chain.moving.get(j.id));
          if (hit) {
            report.hits.push({ values: { [j.id]: Math.round(Math.min(v, hi) * 10) / 10 }, parts: hit.parts, volume: hit.volume, combo: false });
            ok = false;
            break;
          }
        }
        jm.range = ok ? [lo, hi] : [0, 0];
        if (!ok) {
          // Per l'anteprima: quello che si muove davvero.
          const up = sweep(c, d, chain, j, 1, Math.max(hi, 0));
          const down = sweep(c, d, chain, j, -1, Math.max(-lo, 0));
          jm.range = [down.reach, up.reach];
        }
      } else if (j.type === 'rotary') {
        const up = sweep(c, d, chain, j, 1, 360);
        if (up.reach >= 360) {
          jm.full = true;
          jm.range = [0, 360];
        } else {
          const down = sweep(c, d, chain, j, -1, 360);
          jm.range = [down.reach, up.reach];
          jm.stopMin = down.stop;
          jm.stopMax = up.stop;
        }
      } else {
        const lim = j.type === 'hinge' ? MOTION.hingeMaxDeg : sliderLimit(c, j);
        const up = sweep(c, d, chain, j, 1, lim);
        const down = sweep(c, d, chain, j, -1, lim);
        jm.range = [down.reach, up.reach];
        jm.stopMin = down.stop;
        jm.stopMax = up.stop;
        // Un cursore che arriva in fondo senza urti esce dalla sua guida.
        if (j.type === 'slider' && (!up.stop || !down.stop) && !timeUp(c))
          report.loose.push({ joint: j.id, part: j.partB, dir: `${up.stop ? '-' : '+'}${j.axis}`, values: {} });
      }
      report.joints.push(jm);
    }

    // 2. Combinazioni: tutti al minimo, tutti al massimo, alternati, e qualche configurazione casuale.
    const moving = report.joints.filter((m) => m.range[1] - m.range[0] > 1e-6);
    if (moving.length > 1) {
      const pick = (m: JointMotion, f: number) => (m.full ? f * 360 : m.range[0] + (m.range[1] - m.range[0]) * f);
      const combos: Record<string, number>[] = [
        Object.fromEntries(moving.map((m) => [m.id, pick(m, 0)])),
        Object.fromEntries(moving.map((m) => [m.id, pick(m, 1)])),
        Object.fromEntries(moving.map((m, i) => [m.id, pick(m, i % 2)])),
        Object.fromEntries(moving.map((m, i) => [m.id, pick(m, 1 - (i % 2))])),
      ];
      const rnd = lcg(moving.length * 7919 + d.parts.length);
      for (let n = 0; n < MOTION.randomCombos; n++) combos.push(Object.fromEntries(moving.map((m) => [m.id, pick(m, rnd())])));
      for (const values of combos) {
        if (timeUp(c)) break;
        const hit = firstHit(c, d, chain, values);
        if (hit && !report.hits.some((h) => h.parts.join() === hit.parts.join())) {
          report.hits.push({ values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Math.round(v * 10) / 10])), parts: hit.parts, volume: hit.volume, combo: true });
        }
      }
    }

    // 3. Presa: nella posizione disegnata e agli estremi, ogni parte mobile non deve sfilarsi.
    for (const m of report.joints) {
      const j = d.joints.find((x) => x.id === m.id)!;
      if (report.loose.some((l) => l.joint === j.id)) continue;
      // La ritenuta va verificata anche durante la corsa: un fermo può funzionare agli estremi
      // ma perdere presa in una posa intermedia. Per un giro completo campioniamo ogni quadrante.
      const poses = (m.full ? [0, 90, 180, 270] : [0, m.range[0], (m.range[0] + m.range[1]) / 2, m.range[1]])
        .filter((v, i, a) => a.findIndex((x) => Math.abs(x - v) < 1e-6) === i);
      for (const v of poses) {
        if (timeUp(c)) break;
        const values = { [j.id]: v };
        const dir = escapes(c, chain, j, values);
        if (dir) {
          report.loose.push({ joint: j.id, part: j.partB, dir, values });
          break;
        }
      }
    }
    report.partial = timeUp(c);
    for (const m of report.joints) m.range = [Math.round(m.range[0] * 10) / 10, Math.round(m.range[1] * 10) / 10];
  } finally {
    for (const g of c.garbage) {
      try {
        g.delete();
      } catch {
        /* già liberato */
      }
    }
  }
  return report;
}

/** Corsa massima da provare per un cursore: quanto basta perché la parte esca del tutto. */
function sliderLimit(c: Ctx, j: Joint): number {
  const a = c.parts.get(j.partA), b = c.parts.get(j.partB);
  if (!a || !b) return 50;
  const k = j.axis === 'x' ? 0 : j.axis === 'y' ? 1 : 2;
  const ba = boxOf(a), bb = boxOf(b);
  return Math.ceil(ba.max[k] - ba.min[k] + bb.max[k] - bb.min[k] + 2);
}
