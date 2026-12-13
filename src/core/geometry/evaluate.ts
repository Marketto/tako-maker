import type { ManifoldToplevel, Manifold } from 'manifold-3d';
import type { ButtonSpec, Design, Joint, NeedleNoseProfile, Part, RotaryPrint, ShapeNode, Tolerances, Vec3 } from '../types';
import { expandTube } from '../design/tube';
import { jointPrint, pairKey, printedTogether, type JointModes } from '../design/links';
import { ARCH_SAG_MM, ARTICULATED_TOY, BASE_TOLERANCES, PIN_DETENT, ROTARY_SNAP, ROTARY_SNAP_EXTRA_SUPPORT_G } from '../../data/guidelines';
import { msg } from '../../i18n';
import { settleIslands } from './islands';
import { trappedSupports, type TrappedSupport } from './trapped';
import { roundShape, styleRadius } from '../design/style';
import { junctionFillets } from './fillets';
import { evaluateOrientation, isDesignDown, orientOptions, pickOrientation, rotateMesh, supportGrams, type OrientOption } from './orient';

/* Trasforma il Design in mesh triangolari usando manifold-3d (WASM).
   Gira in un Web Worker nel browser e direttamente in Node nei test. */

export interface RawMesh {
  positions: Float32Array; // xyz per vertice
  indices: Uint32Array; // 3 indici per triangolo
}

export interface PartResult {
  id: string;
  name: string;
  filamentId?: string;
  mesh: RawMesh;
  volume: number; // mm³
  bbox: { min: Vec3; max: Vec3 };
  /** Bounding box della forma di base, prima di cerniere e perni: usato per i contatti. */
  contactBox: { min: Vec3; max: Vec3 };
  /** false se la mesh importata non è "chiusa": niente booleane, solo visualizzazione/esportazione. */
  manifold: boolean;
  warnings: string[];
}

export interface ConnectorReport {
  a: string;
  b: string;
  /** Perni inseriti tra le due parti. */
  pegs: number;
  diameter: number;
  /** Frase italiana (tradotta nell'interfaccia: qui siamo nel worker). */
  reason?: string;
  reasonVars?: Record<string, number>;
  /** Tratto di bordo più lungo senza perni vicini (mm). */
  maxSpanMm?: number;
}

export interface ButtonReport {
  id: string;
  housing: string;
  ok: boolean;
  protrusion: number;
  travel: number;
  /** Frase italiana con {name} (tradotta nell'interfaccia). */
  reason?: string;
  reasonVars?: Record<string, number>;
}

export interface OverlapReport {
  a: string;
  b: string;
  /** Volume compenetrato (mm³). */
  volume: number;
}

export interface EvalResult {
  parts: PartResult[];
  errors: string[];
  /** Perni generati per ogni coppia di parti da assemblare. */
  connectors: ConnectorReport[];
  /** Parti che si compenetrano (escluse quelle unite da giunti). */
  overlaps: OverlapReport[];
  /** Pulsanti generati (o il motivo per cui non è stato possibile). */
  buttons: ButtonReport[];
  /** Appoggio sul piatto e sporgenze, per i supporti. */
  printStats: PrintStats;
  /** Perni rotanti: già montati o in due pezzi a scatto (scelta dell'utente o dell'app). */
  jointModes: JointModes;
  /** Scatti generati sui perni: `weak` se le lamelle sono troppo corte per tenere bene. */
  detents: DetentReport[];
  /** Coppie di parti che si toccano (compenetrate o a contatto), escluse quelle unite da giunti. */
  touching: [string, string][];
}

export interface DetentReport {
  jointId: string;
  biteMm: number;
  lamellaMm: number;
  /** Lunghezza delle lamelle che servirebbe per scatti che tengono (mm). */
  needMm: number;
  weak: boolean;
}

/** Appoggio e sporgenze di un corpo, come verrebbe stampato (appoggiato alla quota più bassa). */
export interface BodyStats {
  /** Area a contatto con il piatto (mm²). */
  contactArea: number;
  /** Area delle facce rivolte verso il basso sopra il piatto, per angolo dalla verticale (fasce di 5°: 0-5°, 5-10°…, 85-90°). */
  overhang: number[];
  /** Altezza del corpo (mm). */
  height: number;
  /** true se il corpo non tocca il piatto (sospeso sopra altre parti o in aria). */
  floating: boolean;
  /** Soffitti piani ancorati da due lati opposti (cielo di un foro, tasca, arco): già contati in `overhang`,
   * si stampano a ponte se la luce non supera quella del materiale. */
  bridges?: Bridge[];
}

export interface Bridge {
  /** Area del soffitto (mm²). */
  area: number;
  /** Luce: distanza tra i due appoggi (mm). */
  span: number;
}

export interface PrintStats {
  /** Ogni parte stampata da sola (parti separate). */
  parts: Record<string, BodyStats>;
  /** Il modello montato (stampa unica o multicolore): un elemento per ogni blocco separato, con le parti che contiene. */
  together: (BodyStats & { partIds: string[] })[];
  /** Posizioni sul piatto provate: una per il modello montato (`*`) o una per parte separata. `parts` e `together` sono già nella posizione scelta. */
  orient?: OrientGroup[];
  /** Supporti in zone chiuse, da cui non si possono togliere (nella posizione di stampa scelta). */
  trapped?: TrappedSupport[];
}

export interface OrientGroup {
  /** `*` per il modello montato, altrimenti l'id della parte. */
  key: string;
  partIds: string[];
  options: OrientOption[];
  /** Indice della posizione usata. */
  chosen: number;
}

/** Dati per scegliere come appoggiare i pezzi: piatto e limiti del materiale di ogni parte. */
export interface OrientInput {
  bed: Vec3;
  overhangDeg: Record<string, number>;
  bridgeMm: Record<string, number>;
  needleNoseTool?: NeedleNoseProfile;
}

const BUCKETS = 18;

/** Calcola appoggio e sporgenze dai triangoli; bedZ è la quota del piatto. */
export function bodyStats(raw: RawMesh, bedZ: number): BodyStats {
  const p = raw.positions;
  const ix = raw.indices;
  const overhang = new Array<number>(BUCKETS).fill(0);
  let contactArea = 0;
  const flat: number[] = [];
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 2; i < p.length; i += 3) {
    minZ = Math.min(minZ, p[i]);
    maxZ = Math.max(maxZ, p[i]);
  }
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const area = len / 2;
    const z = nz / len;
    if (z >= -0.02) continue;
    const top = Math.max(p[a + 2], p[b + 2], p[c + 2]);
    if (z < -0.99 && top < bedZ + 0.05) {
      contactArea += area;
      continue;
    }
    const cz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (cz < bedZ + 0.3) continue;
    const deg = (Math.asin(Math.min(1, -z)) * 180) / Math.PI;
    overhang[Math.min(BUCKETS - 1, Math.floor(deg / 5))] += area;
    if (z < -0.99) flat.push(t);
  }
  return { contactArea, overhang, height: maxZ - bedZ, floating: minZ > bedZ + 0.05, bridges: findBridges(raw, flat) };
}

/**
 * Soffitti piani stampabili a ponte. I triangoli piani rivolti in basso (`flat`) si raggruppano in
 * soffitti collegati; un lato del bordo è un appoggio se la faccia accanto scende sotto il soffitto
 * (parete di un foro o di una tasca). È un ponte se gli appoggi stanno ai due estremi di una direzione
 * (x o y): la luce è la larghezza in quella direzione. Una mensola, appoggiata da un lato solo, non lo è.
 */
function findBridges(raw: RawMesh, flat: number[]): Bridge[] {
  if (!flat.length) return [];
  const p = raw.positions;
  const ix = raw.indices;
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  const edgeTris = new Map<string, number[]>();
  for (let t = 0; t < ix.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const e = key(ix[t + k], ix[t + ((k + 1) % 3)]);
      const l = edgeTris.get(e);
      if (l) l.push(t);
      else edgeTris.set(e, [t]);
    }
  const isFlat = new Set(flat);
  const zOf = (t: number) => p[ix[t] * 3 + 2];
  const minZ = (t: number) => Math.min(p[ix[t] * 3 + 2], p[ix[t + 1] * 3 + 2], p[ix[t + 2] * 3 + 2]);
  const seen = new Set<number>();
  const out: Bridge[] = [];
  for (const start of flat) {
    if (seen.has(start)) continue;
    const z = zOf(start);
    const region: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const t = stack.pop()!;
      region.push(t);
      for (let k = 0; k < 3; k++)
        for (const o of edgeTris.get(key(ix[t + k], ix[t + ((k + 1) % 3)])) ?? [])
          if (!seen.has(o) && isFlat.has(o) && Math.abs(zOf(o) - z) < 0.02) {
            seen.add(o);
            stack.push(o);
          }
    }
    const inRegion = new Set(region);
    const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    const anchors: [number, number, number, number][] = []; // x1, y1, x2, y2
    let area = 0;
    for (const t of region) {
      const v = [ix[t], ix[t + 1], ix[t + 2]];
      const ux = p[v[1] * 3] - p[v[0] * 3], uy = p[v[1] * 3 + 1] - p[v[0] * 3 + 1];
      const wx = p[v[2] * 3] - p[v[0] * 3], wy = p[v[2] * 3 + 1] - p[v[0] * 3 + 1];
      area += Math.abs(ux * wy - uy * wx) / 2;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [v[k], v[(k + 1) % 3]];
        for (const d of [0, 1]) {
          lo[d] = Math.min(lo[d], p[a * 3 + d]);
          hi[d] = Math.max(hi[d], p[a * 3 + d]);
        }
        const others = (edgeTris.get(key(a, b)) ?? []).filter((o) => !inRegion.has(o));
        if (others.some((o) => minZ(o) < z - 0.02)) anchors.push([p[a * 3], p[a * 3 + 1], p[b * 3], p[b * 3 + 1]]);
      }
    }
    const spans = [0, 1].filter((d) => {
      // Appoggio su quel lato: il lato del bordo sta tutto lì (non basta toccarlo con un estremo).
      const near = (c: number) => anchors.some((e) => Math.abs(e[d] - c) < 0.5 && Math.abs(e[d + 2] - c) < 0.5);
      return near(lo[d]) && near(hi[d]);
    });
    if (spans.length) out.push({ area, span: Math.min(...spans.map((d) => hi[d] - lo[d])) });
  }
  return out;
}

/**
 * Area di sporgenza oltre l'angolo indicato (gradi dalla verticale). Con `bridgeMm` non conta i
 * soffitti stampabili a ponte (luce entro quella del materiale).
 */
export function overhangBeyond(s: BodyStats, deg: number, bridgeMm = 0): number {
  const all = s.overhang.reduce((sum, a, i) => (i * 5 + 2.5 > deg ? sum + a : sum), 0);
  const bridged = (s.bridges ?? []).filter((b) => b.span <= bridgeMm).reduce((sum, b) => sum + b.area, 0);
  return Math.max(0, all - bridged);
}

/** Tolleranze di base (le effettive dipendono dal materiale: core/calibration/tolerances.ts). */
export const TOL: Tolerances = BASE_TOLERANCES;

const SEG = 32;
/** Segmenti delle forme tonde disegnate: lato di circa 1,6 mm, così sfere e cilindri grandi non escono a faccette. */
export function segmentsFor(r: number): number {
  return Math.min(96, Math.max(SEG, Math.round((2 * Math.PI * r) / 1.6 / 4) * 4));
}

class Ctx {
  created: { delete(): void }[] = [];
  constructor(public w: ManifoldToplevel, public meshes: Record<string, RawMesh>) {}
  keep<T extends { delete(): void }>(m: T): T {
    this.created.push(m);
    return m;
  }
  dispose() {
    for (const m of this.created) {
      try {
        m.delete();
      } catch {
        /* già liberato */
      }
    }
    this.created = [];
  }
}

class NonManifoldMesh extends Error {}

function meshToManifold(ctx: Ctx, raw: RawMesh): Manifold {
  const { Mesh, Manifold } = ctx.w;
  const mesh = new Mesh({ numProp: 3, vertProperties: raw.positions, triVerts: raw.indices });
  mesh.merge();
  try {
    return ctx.keep(new Manifold(mesh));
  } catch {
    throw new NonManifoldMesh('La mesh importata non è chiusa (non-manifold)');
  }
}

function roundedBox(ctx: Ctx, size: Vec3, radius: number, center: boolean): Manifold {
  const { Manifold } = ctx.w;
  const r = Math.min(radius, Math.min(...size) / 2 - 0.01);
  if (r <= 0.05) return ctx.keep(Manifold.cube(size, center));
  const off: Vec3 = center ? [-size[0] / 2, -size[1] / 2, -size[2] / 2] : [0, 0, 0];
  const pts: Manifold[] = [];
  for (const x of [r, size[0] - r])
    for (const y of [r, size[1] - r])
      for (const z of [r, size[2] - r]) pts.push(ctx.keep(Manifold.sphere(r, 16).translate([x + off[0], y + off[1], z + off[2]])));
  return ctx.keep(Manifold.hull(pts));
}

/** Cilindro (o tronco di cono) con i bordi in alto e in basso arrotondati: inviluppo di due tori. */
function roundedCylinder(ctx: Ctx, h: number, r: number, r2: number, radius: number, segments: number, center: boolean): Manifold {
  const { Manifold, CrossSection } = ctx.w;
  const rad = Math.min(radius, h / 2 - 0.01, Math.min(r, r2) - 0.01);
  if (rad <= 0.05) return ctx.keep(Manifold.cylinder(h, r, r2, segments, center));
  const ring = (R: number, z: number) => {
    const c = CrossSection.circle(rad, 16);
    const cs = c.translate([R - rad, 0]);
    const m = ctx.keep(Manifold.revolve(cs, segments));
    c.delete();
    cs.delete();
    return ctx.keep(m.translate([0, 0, z]));
  };
  const m = ctx.keep(Manifold.hull([ring(r, rad), ring(r2, h - rad)]));
  return center ? ctx.keep(m.translate([0, 0, -h / 2])) : m;
}

function build(ctx: Ctx, node: ShapeNode): Manifold {
  const { Manifold } = ctx.w;
  let m: Manifold;
  switch (node.op) {
    case 'box':
      m = node.radius ? roundedBox(ctx, node.size, node.radius, !!node.center) : ctx.keep(Manifold.cube(node.size, !!node.center));
      break;
    case 'cylinder':
      m = node.radius
        ? roundedCylinder(ctx, node.h, node.r, node.r2 ?? node.r, node.radius, node.segments ?? segmentsFor(Math.max(node.r, node.r2 ?? node.r)), !!node.center)
        : ctx.keep(Manifold.cylinder(node.h, node.r, node.r2 ?? node.r, node.segments ?? segmentsFor(Math.max(node.r, node.r2 ?? node.r)), !!node.center));
      break;
    case 'sphere':
      m = ctx.keep(Manifold.sphere(node.r, segmentsFor(node.r)));
      break;
    case 'tube':
      return build(ctx, expandTube(node));
    case 'mesh': {
      const raw = ctx.meshes[node.ref];
      if (!raw) throw new Error(`Mesh importata "${node.ref}" non trovata`);
      m = meshToManifold(ctx, raw);
      break;
    }
    case 'union':
      m = ctx.keep(Manifold.union(node.children.map((c) => build(ctx, c))));
      // Unione morbida: raccordi del raggio dato dove le forme si incontrano (orecchie, muso, zampe nel corpo).
      if (node.blend) {
        const f = junctionFillets(ctx, { op: 'union', children: node.children }, (n) => build(ctx, n), node.blend);
        if (f) m = ctx.keep(Manifold.union([m, f]));
      }
      break;
    case 'difference':
      m = ctx.keep(Manifold.difference(node.children.map((c) => build(ctx, c))));
      break;
    case 'intersection':
      m = ctx.keep(Manifold.intersection(node.children.map((c) => build(ctx, c))));
      break;
    case 'hull':
      m = ctx.keep(Manifold.hull(node.children.map((c) => build(ctx, c))));
      break;
  }
  if (node.scale !== undefined && node.scale !== 1) m = ctx.keep(m.scale(node.scale));
  if (node.rot) m = ctx.keep(m.rotate(node.rot));
  if (node.at) m = ctx.keep(m.translate(node.at));
  return m;
}


/* ---------- Cerniere e scatti generati automaticamente ---------- */

/** Ruota una geometria costruita lungo Z sull'asse richiesto e la porta nell'origine del giunto. */
function placeOnAxis(ctx: Ctx, m: Manifold, j: Joint): Manifold {
  const rot: Vec3 = j.axis === 'x' ? [0, 90, 0] : j.axis === 'y' ? [-90, 0, 0] : [0, 0, 0];
  return ctx.keep(ctx.keep(m.rotate(rot)).translate(j.origin));
}

interface JointGeometry {
  addA: Manifold[];
  subA: Manifold[];
  addB: Manifold[];
  subB: Manifold[];
  /** Aggiunte ad A dopo le sottrazioni (il perno della cerniera, che attraversa lo spazio libero attorno alla nocca di B). */
  postA?: Manifold[];
  /** Scatti sul perno: interferenza e lunghezza delle lamelle (la più corta). */
  detent?: { biteMm: number; lamellaMm: number; needMm: number };
}

/**
 * Scatti sul perno (coordinate locali, asse lungo Z). Una fessura divide il perno in due lamelle a sbalzo
 * che fanno da molla; su ognuna una costola sporge oltre il foro e, girando, entra nelle scanalature del foro.
 * Un dentino su una faccia non scatterebbe: il gioco lungo l'asse lo lascerebbe scivolare via.
 * - `root`/`tip`: inizio della fessura (lamelle fisse) ed estremità libera; le costole stanno nella metà verso la punta.
 * - c'è sempre una scanalatura a 0°: è la posizione in cui il pezzo esce dalla stampa.
 */
/** `assembled`: stampato già montato, la posizione 0 è quella di stampa e non deve toccare (si salderebbe). */
function pinDetent(ctx: Ctx, pinR: number, holeR: number, slotW: number, root: number, tip: number, angles: number[], tol: Tolerances, assembled: boolean) {
  const { Manifold } = ctx.w;
  const L = tip - root;
  const t = Math.max(0.4, pinR - slotW / 2);
  // Interferenza voluta, ridotta se le lamelle sono corte o spesse (si spezzerebbero).
  // Mai più di quanto la fessura lascia chiudere le lamelle.
  const bite = Math.min(slotW / 2 - 0.1, Math.max(PIN_DETENT.minBiteMm, Math.min(PIN_DETENT.reachMm - tol.detentClearance, (PIN_DETENT.maxStrain * L * L) / (1.5 * t))));
  const rr = Math.min(PIN_DETENT.ribR, pinR * 0.45);
  const c = holeR + bite - rr;
  const z0 = root + L / 2;
  const z1 = tip - 0.3;
  const rib = (y: number) => ctx.keep(ctx.keep(Manifold.cylinder(z1 - z0, rr, rr, 16)).translate([0, y, z0]));
  const ribs = [rib(c), rib(-c)];
  const grooves: Manifold[] = [];
  for (const a of [...new Set([0, ...angles.map((x) => ((x % 360) + 360) % 360)])]) {
    // Ruotando B di `a` (verso antiorario attorno a +Z) la scanalatura arriva sulla costola a 90°.
    const rad = ((90 - a) * Math.PI) / 180;
    // Scanalatura stretta attorno alla costola e un po' più vicina all'asse: in posizione la lamella resta
    // precaricata, quindi non c'è gioco (PIN_DETENT.seatMm). Lungo l'asse resta il gioco delle cerniere.
    // Già montato, la posizione di stampa ha il gioco delle cerniere tutto attorno, altrimenti si salderebbe.
    const free = assembled && a === 0;
    const gc = free ? c : c - Math.min(PIN_DETENT.seatMm, bite / 3) - PIN_DETENT.grooveClearanceMm;
    const gr = rr + (free ? tol.hingeGap : PIN_DETENT.grooveClearanceMm);
    for (const s of [1, -1]) {
      const g = ctx.keep(ctx.keep(Manifold.cylinder(z1 - z0 + 2 * tol.hingeGap, gr, gr, 16)).translate([s * gc * Math.cos(rad), s * gc * Math.sin(rad), z0 - tol.hingeGap]));
      grooves.push(g);
    }
  }
  const slot = ctx.keep(ctx.keep(Manifold.cube([2 * (pinR + rr + 1), slotW, L])).translate([-(pinR + rr + 1), -slotW / 2, root]));
  // Lunghezza delle lamelle che basterebbe per scatti che tengono (interferenza almeno `weakBiteMm`).
  const needL = Math.sqrt((PIN_DETENT.weakBiteMm * 1.5 * t) / PIN_DETENT.maxStrain);
  return { ribs, grooves, slot, bite, L, needL };
}

/** Cerniera stampabile già montata: nocche A-B-A con perno integrato in A. */
export function hingeGeometry(ctx: Ctx, j: Joint, tol: Tolerances = TOL): JointGeometry {
  const { Manifold } = ctx.w;
  const L = j.length ?? 30;
  const R = j.radius ?? 4;
  const g = tol.hingeGap;
  const seg = (L - 2 * g) / 3;
  const pinR = R * 0.45;
  const z0 = -L / 2;
  const cyl = (h: number, r: number, z: number) => ctx.keep(ctx.keep(Manifold.cylinder(h, r, r, SEG)).translate([0, 0, z]));

  const kA1 = cyl(seg, R, z0);
  const kB = cyl(seg, R, z0 + seg + g);
  const kA2 = cyl(seg, R, z0 + 2 * (seg + g));
  const pin = cyl(L - 0.2, pinR, z0 + 0.1);
  const bZ0 = z0 + seg + g;
  const bZ1 = z0 + 2 * seg + g;

  // Il perno va aggiunto dopo aver scavato lo spazio attorno alla nocca B, altrimenti lo scavo ne toglie il tratto centrale.
  const out: JointGeometry = { addA: [], subA: [], addB: [], subB: [], postA: [] };
  if (j.detent?.enabled) {
    // Scatti: il perno è diviso a metà della nocca B, ogni metà è spaccata in due lamelle a sbalzo con le costole.
    const half = (sign: 1 | -1) => {
      // Lamelle dalla faccia della nocca B fino a metà nocca (costruite sul lato -Z).
      const root = -Math.abs(sign === 1 ? bZ1 : bZ0);
      // Il ribaltamento della metà positiva inverte il verso degli angoli: si compensa qui.
      const angles = (j.detent!.anglesDeg?.length ? j.detent!.anglesDeg : [0, 90]).map((a) => (sign === 1 ? -a : a));
      const d = pinDetent(ctx, pinR, pinR + tol.pinClearance, Math.max(1, pinR * 0.6), root, -0.3, angles, tol, true);
      const body = ctx.keep(ctx.keep(Manifold.union([cyl(L / 2 - 0.1 - 0.3, pinR, -(L / 2 - 0.1)), ...d.ribs])).subtract(d.slot));
      // Costruita verso -Z: per la metà positiva si ribalta.
      out.detent = !out.detent || d.bite < out.detent.biteMm ? { biteMm: d.bite, lamellaMm: d.L, needMm: d.needL } : out.detent;
      return { pin: sign === 1 ? ctx.keep(body.rotate([180, 0, 0])) : body, grooves: d.grooves.map((m) => (sign === 1 ? ctx.keep(m.rotate([180, 0, 0])) : m)) };
    };
    for (const h of [half(-1), half(1)]) {
      out.postA!.push(placeOnAxis(ctx, h.pin, j));
      out.subB.push(...h.grooves.map((m) => placeOnAxis(ctx, m, j)));
    }
  } else {
    out.postA!.push(placeOnAxis(ctx, pin, j));
  }
  out.addA.push(placeOnAxis(ctx, kA1, j), placeOnAxis(ctx, kA2, j));
  // Con l'asse orizzontale gli archi stampati sopra perno e nocche si abbassano un po':
  // foro "ovale" con gioco extra in alto (vedi ARCH_SAG_MM).
  const withSag = (m: Manifold): Manifold[] => (j.axis === 'z' ? [m] : [m, ctx.keep(m.translate([0, 0, ARCH_SAG_MM]))]);
  // Spazio libero attorno alle nocche dell'altra parte.
  out.subA.push(...withSag(placeOnAxis(ctx, cyl(seg + 2 * g, R + g, z0 + seg), j)));
  out.subB.push(
    ...withSag(placeOnAxis(ctx, cyl(seg + g, R + g, z0 - 0.01), j)),
    ...withSag(placeOnAxis(ctx, cyl(seg + g, R + g, z0 + 2 * seg + g + 0.01), j)),
    ...withSag(placeOnAxis(ctx, cyl(L + 1, pinR + tol.pinClearance, z0 - 0.5), j)),
  );
  out.addB.push(placeOnAxis(ctx, kB, j));
  return out;
}

/** Pelle sopra e sotto le nocche di una cerniera adattata allo spessore (mm). */
export const HINGE_FIT_SKIN = 1.0;

/** Cerniera `fit`: lunghezza e quota lungo l'asse presi dal tratto comune alle due parti attorno all'asse,
    meno una pelle sopra e sotto, così le nocche restano dentro il corpo. */
function fitHinge(ctx: Ctx, j: Joint, A: Manifold, B: Manifold, tol: Tolerances): { joint: Joint; capsA: Manifold[]; clearB: Manifold[] } {
  const R = j.radius ?? 4;
  const k = AXIS_INDEX[j.axis];
  const [u, v] = [0, 1, 2].filter((x) => x !== k);
  const U = ctx.keep(ctx.w.Manifold.union([A, B]));
  // Sonde sottili sull'asse e attorno, sul bordo delle nocche (non nel taglio tra le parti):
  // le nocche devono stare sotto la superficie più bassa e sopra quella più alta.
  let lo = -Infinity;
  let hi = Infinity;
  for (const deg of [null, 45, 135, 225, 315]) {
    const o = [...j.origin] as Vec3;
    if (deg !== null) {
      o[u] += (R + 0.4) * Math.cos((deg * Math.PI) / 180);
      o[v] += (R + 0.4) * Math.sin((deg * Math.PI) / 180);
    }
    const span = spanOnAxis(ctx, U, { ...j, origin: o }, 0.3);
    if (!span) throw new Error('lo snodo è più largo della parte in quel punto: usa meno segmenti o una parte più larga');
    lo = Math.max(lo, span[0]);
    hi = Math.min(hi, span[1]);
  }
  lo += HINGE_FIT_SKIN;
  hi -= HINGE_FIT_SKIN;
  if (hi - lo < 6) throw new Error(`lo snodo è troppo basso (${(hi - lo).toFixed(1)} mm, servono almeno 6): parte troppo sottile in quel punto`);
  const origin = [...j.origin] as Vec3;
  origin[k] = (lo + hi) / 2;
  const joint: Joint = { ...j, origin, length: hi - lo };
  // Sopra e sotto le nocche: la colonna attorno all'asse è tutta di A (la superficie resta continua),
  // e B ne resta lontano del gioco. Senza, la pelle di B toccherebbe le nocche di A e si salderebbe.
  const half = (hi - lo) / 2;
  const col = (r: number, z0: number, z1: number) => placeOnAxis(ctx, ctx.keep(ctx.keep(ctx.w.Manifold.cylinder(z1 - z0, r, r, SEG)).translate([0, 0, z0])), joint);
  const g = tol.hingeGap;
  const capsA = [ctx.keep(U.intersect(col(R, -2000, -half))), ctx.keep(U.intersect(col(R, half, 2000)))].filter((m) => !m.isEmpty());
  const clearB = [col(R + g, -2000, -half + 0.01), col(R + g, half - 0.01, 2000)];
  return { joint, capsA, clearB };
}

/** Tratto della parte lungo l'asse del giunto, entro `r` dall'asse (coordinate del mondo); null se l'asse non la attraversa. */
function spanOnAxis(ctx: Ctx, m: Manifold, j: Joint, r: number): [number, number] | null {
  const probe = placeOnAxis(ctx, ctx.keep(ctx.keep(ctx.w.Manifold.cylinder(4000, r, r, SEG)).translate([0, 0, -2000])), j);
  const hit = ctx.keep(m.intersect(probe));
  if (hit.isEmpty() || hit.volume() < 0.01) return null;
  const k = AXIS_INDEX[j.axis];
  const b = hit.boundingBox() as Box;
  return [b.min[k], b.max[k]];
}

const AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;

/** Allarga un corpo di `g` in tutte le direzioni (unione di copie spostate lungo gli assi): lo spazio libero attorno a B. */
function grow(ctx: Ctx, m: Manifold, g: number): Manifold {
  const moves: Vec3[] = [[g, 0, 0], [-g, 0, 0], [0, g, 0], [0, -g, 0], [0, 0, g], [0, 0, -g]];
  return ctx.keep(ctx.w.Manifold.union([m, ...moves.map((v) => ctx.keep(m.translate(v)))]));
}

/**
 * Giunto rotante: perno su A che attraversa il mozzo di B (la parte di B lungo l'asse).
 * - `in-place`: stampato già montato. Attorno a B resta un gioco su tutte le facce, il perno finisce
 *   con una testa conica dentro una svasatura del mozzo: B gira ma non si sfila.
 * - `snap`: due pezzi separati. Il perno è spaccato in due lamelle con un dentino in punta:
 *   si infila nel mozzo, scatta oltre la faccia lontana e B gira libero.
 * - `loose` (campioni di prova): perno liscio, senza testa né fessura.
 */
export function rotaryGeometry(ctx: Ctx, j: Joint, A: Manifold, B: Manifold, mode: RotaryPrint | 'loose', tol: Tolerances = TOL): JointGeometry {
  const { Manifold } = ctx.w;
  const R = j.radius ?? 5;
  const snap = mode === 'snap';
  const pinR = snap ? Math.max(R * 0.5, ROTARY_SNAP.minPinR) : Math.max(R * 0.5, 1.5);
  const clr = tol.pinClearance;
  const g = tol.hingeGap;
  const k = AXIS_INDEX[j.axis];
  const o = j.origin[k];
  const hub = spanOnAxis(ctx, B, j, pinR + clr);
  if (!hub) throw new Error('il perno non attraversa la parte che ruota: metti l\'origine del giunto sull\'asse del mozzo');
  const aSpan = spanOnAxis(ctx, A, j, pinR + clr);
  // Coordinate locali lungo l'asse: 0 nell'origine, verso positivo da A verso B.
  const aMid = aSpan ? (aSpan[0] + aSpan[1]) / 2 : o;
  const dir = (hub[0] + hub[1]) / 2 >= aMid ? 1 : -1;
  const loc = (v: number) => (v - o) * dir;
  const [hn, hfOuter] = [loc(hub[0]), loc(hub[1])].sort((a, b) => a - b);
  // Giuntura a sfera: il perno finisce dentro B (dentino o testa in una camera chiusa), così da fuori non si vede.
  const hiddenRoom = (snap ? ROTARY_SNAP.axialPlayMm + 4 : 1) + ROTARY_SNAP.hiddenSkinMm;
  const hf = j.ball && hfOuter - hiddenRoom - hn >= ROTARY_SNAP.minHiddenHubMm ? hfOuter - hiddenRoom : hfOuter;
  const aNear = aSpan ? Math.min(loc(aSpan[0]), loc(aSpan[1])) : hn - 6;
  const start = hn - Math.min(6, Math.max(1, hn - aNear));
  const cyl = (z0: number, z1: number, r1: number, r2 = r1) => ctx.keep(ctx.keep(Manifold.cylinder(z1 - z0, r1, r2, SEG)).translate([0, 0, z0]));
  const place = (m: Manifold) => placeOnAxis(ctx, dir === 1 ? m : ctx.keep(m.rotate([180, 0, 0])), j);
  // Sopra un asse orizzontale gli archi del foro si abbassano: gioco in più verso l'alto.
  const withSag = (m: Manifold): Manifold[] => (j.axis === 'z' ? [m] : [m, ctx.keep(m.translate([0, 0, ARCH_SAG_MM]))]);

  // A non tocca B da nessuna parte: si toglie ad A il corpo di B allargato del gioco (solo vicino ad A).
  const ab = A.boundingBox() as Box;
  const near = ctx.keep(ctx.keep(Manifold.cube([0, 1, 2].map((d) => ab.max[d] - ab.min[d] + 4 * g) as Vec3)).translate(ab.min.map((v) => v - 2 * g) as Vec3));
  const bNearA = ctx.keep(B.intersect(near));
  const out: JointGeometry = { addA: [], subA: bNearA.isEmpty() ? [] : [grow(ctx, bNearA, g)], addB: [], subB: [], postA: [] };

  const hubLen = hf - hn;
  // Col pezzo ribaltato (dir = -1) il verso degli angoli si inverte: si compensa qui.
  const detentAngles = j.detent?.enabled ? (j.detent.anglesDeg?.length ? j.detent.anglesDeg : [0, 90, 180, 270]).map((a) => a * dir) : null;
  if (snap) {
    const { lipMm: lip, axialPlayMm: play } = ROTARY_SNAP;
    const tipZ = hf + play;
    // Il dentino supera il foro (gioco compreso) di `lip`: è questo che lo tiene, il gioco non conta.
    const barbR = pinR + clr + lip;
    const parts = [cyl(start, tipZ, pinR), cyl(tipZ, tipZ + 0.6, barbR), cyl(tipZ + 0.6, tipZ + 0.6 + 2 * lip + 0.6, barbR, pinR - 0.3)];
    // Fessura che divide il perno in due lamelle lungo tutto il mozzo: si stringono per passare nel foro.
    const slotW = Math.max(1.5, 2 * lip + 0.1);
    const slot0 = hn;
    if (detentAngles) {
      const d = pinDetent(ctx, pinR, pinR + clr, slotW, slot0, tipZ, detentAngles, tol, false);
      parts.push(...d.ribs);
      out.subB.push(...d.grooves.map(place));
      out.detent = { biteMm: d.bite, lamellaMm: d.L, needMm: d.needL };
    }
    const slot = ctx.keep(ctx.keep(Manifold.cube([2 * (barbR + 1), slotW, tipZ + 10 - slot0])).translate([-(barbR + 1), -slotW / 2, slot0]));
    out.postA!.push(place(ctx.keep(ctx.keep(Manifold.union(parts)).subtract(slot))));
    // Foro con invito sulla faccia d'ingresso e spazio libero per il dentino oltre la faccia lontana.
    out.subB.push(
      ...withSag(place(cyl(Math.min(start, hn) - 1, hf + 1, pinR + clr))),
      place(cyl(hn - 0.01, hn + lip, pinR + clr + lip, pinR + clr)),
      place(cyl(hf, tipZ + 4, barbR + clr)),
    );
  } else {
    // Testa conica (45°) a filo della faccia lontana, in una svasatura con lo stesso gioco del foro.
    const c = Math.min(1.5, Math.max(0.8, pinR * 0.5));
    const head = mode === 'in-place' && hubLen >= c + 2;
    const pinEnd = head ? hf - c : hf;
    const parts = [cyl(start, pinEnd, pinR)];
    if (head) parts.push(cyl(pinEnd, hf - 0.01, pinR, pinR + c - 0.01));
    let pin = ctx.keep(Manifold.union(parts));
    if (detentAngles) {
      // Già montato: le lamelle arrivano fino alla testa (che quindi tiene un po' meno);
      // per questo con gli scatti l'app preferisce i due pezzi a scatto (vedi evaluateDesign).
      const slotW = Math.max(1.2, pinR * 0.6);
      const d = pinDetent(ctx, pinR, pinR + clr, slotW, hn, pinEnd, detentAngles, tol, true);
      const slot = ctx.keep(ctx.keep(Manifold.cube([2 * (pinR + c + 1), slotW, hf + 1 - hn])).translate([-(pinR + c + 1), -slotW / 2, hn]));
      pin = ctx.keep(ctx.keep(Manifold.union([pin, ...d.ribs])).subtract(slot));
      out.subB.push(...d.grooves.map(place));
      out.detent = { biteMm: d.bite, lamellaMm: d.L, needMm: d.needL };
    }
    out.postA!.push(place(pin));
    out.subB.push(...withSag(place(cyl(Math.min(start, hn) - 1, hf + 1, pinR + clr))));
    if (head) {
      const z0 = hf - c - 0.41 * clr;
      out.subB.push(place(cyl(z0, hf + 1, pinR + clr, pinR + clr + hf + 1 - z0)));
    }
  }
  return out;
}

export interface RotaryChoiceParams {
  overhangDeg: number;
  bridgeMm: number;
  bed: Vec3;
}

/** Già montato o due pezzi a scatto: si sceglie lo scatto se il pezzo montato richiede molti più supporti
    delle due parti stampate ognuna nella posizione migliore. */
export function chooseRotaryPrint(ctx: Ctx, A: Manifold, B: Manifold, p: RotaryChoiceParams): RotaryPrint {
  const raw = (m: Manifold) => {
    const mesh = m.getMesh();
    return positionsOnly(mesh.vertProperties, mesh.numProp, mesh.triVerts);
  };
  const best = (m: Manifold) => supportGrams(orientOptions(raw(m), p)[0]?.supportMm3 ?? 0);
  const together = best(ctx.keep(ctx.w.Manifold.union([A, B])));
  const apart = best(A) + best(B);
  return together - apart >= ROTARY_SNAP_EXTRA_SUPPORT_G ? 'snap' : 'in-place';
}

/* ---------- Perni di collegamento tra parti separate ---------- */

export interface Contact {
  a: string;
  b: string;
  axis: 0 | 1 | 2;
  /** Centro della zona di contatto. */
  center: Vec3;
  /** Lato minore della zona di contatto (mm). */
  span: number;
  /** +1 se B sta "sopra" A lungo l'asse. */
  dir: 1 | -1;
  depthA: number;
  depthB: number;
}

type Box = { min: Vec3; max: Vec3 };

/** Trova le coppie di parti che si toccano su una faccia (dai bounding box). */
export function findContacts(boxes: { id: string; box: Box }[], tol = 0.3): Contact[] {
  const out: Contact[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let k = i + 1; k < boxes.length; k++) {
      const A = boxes[i].box;
      const B = boxes[k].box;
      for (const axis of [2, 0, 1] as const) {
        const o1 = ((axis + 1) % 3) as 0 | 1 | 2;
        const o2 = ((axis + 2) % 3) as 0 | 1 | 2;
        const ov = (d: 0 | 1 | 2) => Math.min(A.max[d], B.max[d]) - Math.max(A.min[d], B.min[d]);
        if (ov(o1) <= 2 || ov(o2) <= 2) continue;
        let dir: 1 | -1 | 0 = 0;
        if (Math.abs(A.max[axis] - B.min[axis]) <= tol) dir = 1;
        else if (Math.abs(B.max[axis] - A.min[axis]) <= tol) dir = -1;
        if (!dir) continue;
        const center: Vec3 = [0, 0, 0];
        center[axis] = dir === 1 ? A.max[axis] : A.min[axis];
        for (const d of [o1, o2]) center[d] = (Math.max(A.min[d], B.min[d]) + Math.min(A.max[d], B.max[d])) / 2;
        out.push({
          a: boxes[i].id,
          b: boxes[k].id,
          axis,
          center,
          span: Math.min(ov(o1), ov(o2)),
          dir,
          depthA: A.max[axis] - A.min[axis],
          depthB: B.max[axis] - B.min[axis],
        });
        break;
      }
    }
  return out;
}

/* Perni di allineamento/incastro posizionati lungo i bordi della superficie che combacia.
   1. si porta l'asse del contatto su +Z (B sopra A);
   2. si "affettano" A e B appena sotto/sopra il piano di contatto: l'intersezione è la sagoma reale
      della faccia comune (funziona anche con i bordi sottili delle scatole cave);
   3. la sagoma viene ristretta di raggio + gioco + parete: dove resta spazio, il perno ha materiale intorno;
   4. si scelgono punti sul contorno ristretto (cioè vicino ai bordi), il più distanti possibile tra loro. */

const PEG_WALL = 1.2;
/** Distanza massima tra due perni lungo il bordo: sui bordi lunghi servono ganci intermedi. */
export const PEG_SPACING = { snap: 40, glue: 60 };
const MAX_PEGS = 16;

function toZ(m: Manifold, axis: 0 | 1 | 2, dir: 1 | -1): Manifold {
  let r = m;
  if (axis === 0) r = r.rotate([0, -90, 0]);
  else if (axis === 1) r = r.rotate([90, 0, 0]);
  if (dir === -1) r = r.rotate([180, 0, 0]);
  return r;
}

function fromZ(m: Manifold, axis: 0 | 1 | 2, dir: 1 | -1): Manifold {
  let r = m;
  if (dir === -1) r = r.rotate([180, 0, 0]);
  if (axis === 0) r = r.rotate([0, 90, 0]);
  else if (axis === 1) r = r.rotate([-90, 0, 0]);
  return r;
}

export function pointToZ([x, y, z]: Vec3, axis: 0 | 1 | 2, dir: 1 | -1): Vec3 {
  let p: Vec3 = axis === 0 ? [-z, y, x] : axis === 1 ? [x, -z, y] : [x, y, z];
  if (dir === -1) p = [p[0], -p[1], -p[2]];
  return p;
}

type P2 = [number, number];

/** Campiona i contorni ogni `step` mm. */
function sampleContours(polys: P2[][], step: number): P2[] {
  const out: P2[] = [];
  for (const poly of polys)
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i];
      const [x1, y1] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(1, Math.floor(len / step));
      for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
    }
  return out;
}

function signedArea(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function perimeter(polys: P2[][]): number {
  let p = 0;
  for (const poly of polys) for (let i = 0; i < poly.length; i++) p += Math.hypot(poly[(i + 1) % poly.length][0] - poly[i][0], poly[(i + 1) % poly.length][1] - poly[i][1]);
  return p;
}

/** Scelta "farthest point": punti ben distribuiti, i primi due agli estremi opposti. */
export function spreadPoints(cands: P2[], count: number, minDist: number): P2[] {
  if (!cands.length) return [];
  const cx = cands.reduce((s, p) => s + p[0], 0) / cands.length;
  const cy = cands.reduce((s, p) => s + p[1], 0) / cands.length;
  let first = cands[0];
  for (const p of cands) if (Math.hypot(p[0] - cx, p[1] - cy) > Math.hypot(first[0] - cx, first[1] - cy)) first = p;
  const chosen: P2[] = [first];
  while (chosen.length < count) {
    let best: P2 | null = null;
    let bestD = -1;
    for (const p of cands) {
      const d = Math.min(...chosen.map((c) => Math.hypot(p[0] - c[0], p[1] - c[1])));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best || bestD < minDist) break;
    chosen.push(best);
  }
  return chosen;
}

function placePegs(
  ctx: Ctx,
  A: Manifold,
  B: Manifold,
  c: Contact,
  snap: boolean,
  tol: Tolerances,
): { addA: Manifold[]; subB: Manifold[]; report: Omit<ConnectorReport, 'a' | 'b'> } {
  const { Manifold } = ctx.w;
  const clearance = snap ? tol.pegSnap : tol.pegGlue;
  const At = ctx.keep(toZ(A, c.axis, c.dir));
  const Bt = ctx.keep(toZ(B, c.axis, c.dir));
  const zc = pointToZ(c.center, c.axis, c.dir)[2];
  const common = ctx.keep(ctx.keep(At.slice(zc - 0.2)).intersect(ctx.keep(Bt.slice(zc + 0.2))));
  const none = (reason: string, reasonVars?: Record<string, number>) => ({ addA: [], subB: [], report: { pegs: 0, diameter: 0, reason, reasonVars } });
  if (common.isEmpty() || common.area() < 4) return none(msg('le facce di contatto non combaciano'));

  const bbA = At.boundingBox() as Box;
  const bbB = Bt.boundingBox() as Box;
  const depth = Math.min(6, (bbB.max[2] - zc) * 0.6, (zc - bbA.min[2]) * 0.8);
  if (depth < 2) return none(msg('parti troppo sottili per i perni'));

  const fb = common.bounds();
  const faceMin = Math.min(fb.max[0] - fb.min[0], fb.max[1] - fb.min[1]);
  const spacing = snap ? PEG_SPACING.snap : PEG_SPACING.glue;
  // Lunghezza del bordo da tenere unito: contorni esterni della faccia di contatto.
  const outer = (common.toPolygons() as P2[][]).filter((poly) => signedArea(poly) > 0);
  const want = Math.max(2, Math.min(MAX_PEGS, Math.ceil(perimeter(outer) / spacing)));
  const edge = sampleContours(common.toPolygons() as P2[][], 2);
  type Try = { addA: Manifold[]; subB: Manifold[]; report: { pegs: number; diameter: number; maxSpanMm: number } };
  let best: Try | null = null;
  // Si prova dal perno più grosso al più sottile: vince il più grosso che copre tutto il bordo
  // (ganci intermedi compresi); altrimenti quello che lascia scoperto il tratto più corto.
  for (const d of [6, 5, 4, 3]) {
    if (d > faceMin * 0.35 && d > 3) continue;
    const r = d / 2;
    const region = ctx.keep(common.offset(-(r + clearance + PEG_WALL), 'Round'));
    if (region.isEmpty()) continue;
    const polys = region.toPolygons() as P2[][];
    const pts = spreadPoints(sampleContours(polys, 2), want, Math.max(4 * d, 12));
    const addA: Manifold[] = [];
    const subB: Manifold[] = [];
    const used: P2[] = [];
    for (const [x, y] of pts) {
      const hole = ctx.keep(ctx.keep(Manifold.cylinder(depth, r + clearance, r + clearance, SEG)).translate([x, y, zc - 0.01]));
      const seat = ctx.keep(ctx.keep(Manifold.cylinder(1.5, r, r, SEG)).translate([x, y, zc - 1.5]));
      const inB = ctx.keep(Bt.intersect(hole)).volume();
      const inA = ctx.keep(At.intersect(seat)).volume();
      if (inB < hole.volume() * 0.95 || inA < seat.volume() * 0.95) continue;
      const peg = ctx.keep(ctx.keep(Manifold.cylinder(depth - 0.3 + 1, r, snap ? r : r * 0.85, SEG)).translate([x, y, zc - 1]));
      addA.push(ctx.keep(fromZ(peg, c.axis, c.dir)));
      used.push([x, y]);
      subB.push(ctx.keep(fromZ(hole, c.axis, c.dir)));
    }
    if (!addA.length) continue;
    // Tratto di bordo più lontano da un perno (misurato sul contorno di contatto).
    const maxSpanMm = Math.round(2 * Math.max(0, ...edge.map((e) => Math.min(...used.map((q) => Math.hypot(e[0] - q[0], e[1] - q[1]))))));
    const t: Try = { addA, subB, report: { pegs: addA.length, diameter: d, maxSpanMm } };
    if (maxSpanMm <= spacing * 1.5) return t;
    if (!best || maxSpanMm < best.report.maxSpanMm) best = t;
  }
  if (best) return best;
  return none(msg('bordi troppo sottili per un perno da 3 mm (serve una parete di almeno {wall} mm)'), { wall: 3 + 2 * (PEG_WALL + clearance) });
}


/* ---------- Pulsanti stampati già montati ---------- */

/** Il tasto è tondo se la forma disegnata è un cilindro (anche dentro un gruppo con un solo figlio). */
function isRound(s: ShapeNode): boolean {
  if (s.op === 'cylinder') return true;
  return 'children' in s && s.children.length === 1 && isRound(s.children[0]);
}

/** Misure della meccanica del pulsante (mm). Il gioco usa la tolleranza delle cerniere. */
export const BUTTON = { skin: 1.6, flange: 1.5, flangeH: 1.2, beam: 0.8, floor: 1.2, travelSoft: 1.5, travelClick: 1.0, protrusion: 1.5, minSize: 4 };

/** Spessore del guscio necessario sotto la superficie per ospitare il pulsante. */
export function buttonDepthNeeded(feel: ButtonSpec['feel'], gap: number): number {
  const T = feel === 'click' ? BUTTON.travelClick : BUTTON.travelSoft;
  return BUTTON.skin + gap + BUTTON.flangeH + gap + BUTTON.beam + T + 0.4 + BUTTON.floor;
}

/** Tasto con gambo nel foro, flangia che lo trattiene, lamella che lo spinge su;
    con "click" due coppie di dentini superano il bordo del foro quando lo premi. */
export function buttonGeometry(
  ctx: Ctx,
  footprint: Manifold,
  housing: Manifold,
  spec: ButtonSpec,
  round: boolean,
  tol: Tolerances = TOL,
): { button?: Manifold; subH: Manifold[]; postH: Manifold[]; report: Omit<ButtonReport, 'id' | 'housing'> } {
  const { Manifold } = ctx.w;
  const bb = footprint.boundingBox() as Box;
  const w = bb.max[0] - bb.min[0];
  const d = bb.max[1] - bb.min[1];
  const cx = (bb.min[0] + bb.max[0]) / 2;
  const cy = (bb.min[1] + bb.max[1]) / 2;
  const P = spec.protrusionMm ?? BUTTON.protrusion;
  const click = spec.feel === 'click';
  const T = click ? BUTTON.travelClick : BUTTON.travelSoft;
  const g = tol.hingeGap;
  const fail = (reason: string, reasonVars?: Record<string, number>) => ({ subH: [], postH: [], report: { ok: false, protrusion: P, travel: T, reason, reasonVars } });
  if (Math.min(w, d) < BUTTON.minSize) return fail(msg('Il pulsante "{name}" è troppo piccolo: serve almeno {mm} mm di lato.'), { mm: BUTTON.minSize });

  const fp = (off: number, z0: number, h: number): Manifold =>
    round
      ? ctx.keep(ctx.keep(Manifold.cylinder(h, Math.min(w, d) / 2 + off, Math.min(w, d) / 2 + off, SEG)).translate([cx, cy, z0]))
      : ctx.keep(ctx.keep(Manifold.cube([w + 2 * off, d + 2 * off, h])).translate([cx - w / 2 - off, cy - d / 2 - off, z0]));

  // Superficie del guscio sotto l'impronta del tasto
  const probe = fp(-0.5, bb.min[2] - 500, 1000);
  const under = ctx.keep(housing.intersect(probe));
  if (under.isEmpty()) return fail(msg('Il pulsante "{name}" non si trova sopra la parte che dovrebbe contenerlo.'));
  const hb = under.boundingBox() as Box;
  const S = hb.max[2];
  const need = buttonDepthNeeded(spec.feel, g);
  if (S - hb.min[2] < need) return fail(msg('Sotto il pulsante "{name}" il guscio è troppo sottile: servono almeno {mm} mm.'), { mm: Math.ceil(need * 10) / 10 });

  const zCavTop = S - BUTTON.skin;
  const zFlTop = zCavTop - g;
  const zFlBot = zFlTop - BUTTON.flangeH;
  const zBeamTop = zFlBot - g;
  const zBeamBot = zBeamTop - BUTTON.beam;
  const zCavBot = zBeamBot - T - 0.4;

  const parts = [fp(0, zFlTop - 0.01, S + P - zFlTop + 0.01), fp(BUTTON.flange, zFlBot, BUTTON.flangeH)];
  if (click) {
    const r = Math.max(0.3, Math.min(0.6, P / 2 - 0.05));
    const zb = S + r + 0.05;
    const half = round ? [Math.min(w, d) / 2, Math.min(w, d) / 2] : [w / 2, d / 2];
    for (const [dx, dy] of [[half[0], 0], [-half[0], 0], [0, half[1]], [0, -half[1]]])
      parts.push(ctx.keep(ctx.keep(Manifold.sphere(r, 16)).translate([cx + dx, cy + dy, zb])));
  }
  const button = ctx.keep(Manifold.union(parts));
  const subH = [fp(g, zCavTop - 0.01, S + P + 2 - zCavTop), fp(BUTTON.flange + g, zCavBot, zCavTop - zCavBot)];
  // Lamella elastica sotto la flangia, ancorata alle pareti della cavità
  const span = (round ? Math.min(w, d) : w) + 2 * (BUTTON.flange + g) + 1;
  const bw = Math.min(4, (round ? Math.min(w, d) : d) * 0.6);
  const beam = ctx.keep(ctx.keep(Manifold.cube([span, bw, BUTTON.beam])).translate([cx - span / 2, cy - bw / 2, zBeamBot]));
  return { button, subH, postH: [beam], report: { ok: true, protrusion: P, travel: T } };
}

/* ---------- Valutazione completa ---------- */

/** Per ogni coppia usa la tolleranza più larga tra i due materiali (più sicuro). */
function mergeTol(a?: Tolerances, b?: Tolerances): Tolerances {
  if (!a && !b) return TOL;
  if (!a || !b) return (a ?? b)!;
  return Object.fromEntries(Object.keys(a).map((k) => [k, Math.max(a[k as keyof Tolerances], b[k as keyof Tolerances])])) as unknown as Tolerances;
}

export function evaluateDesign(
  w: ManifoldToplevel,
  design: Design,
  meshes: Record<string, RawMesh> = {},
  tolByPart: Record<string, Tolerances> = {},
  orientInput?: OrientInput,
): EvalResult {
  const ctx = new Ctx(w, meshes);
  const errors: string[] = [];
  const base = new Map<string, Manifold>();
  const rawFallback = new Map<string, RawMesh>();
  const warnings = new Map<string, string[]>();
  // Angoli e spigoli vivi arrotondati se l'utente lo preferisce (design.style già risolto con la preferenza generale).
  const radius = styleRadius(design.style);

  for (const p of design.parts) {
    warnings.set(p.id, []);
    try {
      base.set(p.id, build(ctx, radius ? roundShape(p.shape, radius) : p.shape));
    } catch (e) {
      if (e instanceof NonManifoldMesh && p.shape.op === 'mesh') {
        rawFallback.set(p.id, transformRaw(meshes[p.shape.ref], p.shape));
        warnings.get(p.id)!.push('Mesh non chiusa: le modifiche geometriche su questa parte non sono disponibili.');
      } else {
        errors.push(`Parte "${p.name}": ${(e as Error).message}`);
      }
    }
  }

  // Raccordi tra le forme che si toccano (con l'arrotondamento attivo): mai nello spazio delle altre parti,
  // allargato del gioco delle cerniere, così incastri e parti mobili restano liberi.
  if (radius) {
    for (const p of design.parts) {
      const own = base.get(p.id);
      if (!own || p.shape.op === 'mesh') continue;
      try {
        let f = junctionFillets(ctx, p.shape, (n) => build(ctx, n), radius);
        if (!f) continue;
        const gap = (tolByPart[p.id] ?? TOL).hingeGap;
        const fb = f.boundingBox() as Box;
        for (const [id, other] of base) {
          if (id === p.id) continue;
          const ob = other.boundingBox() as Box;
          if (![0, 1, 2].every((k) => ob.min[k] - gap <= fb.max[k] && fb.min[k] - gap <= ob.max[k])) continue;
          f = ctx.keep(f.subtract(grow(ctx, other, gap)));
        }
        if (!f.isEmpty()) base.set(p.id, ctx.keep(ctx.w.Manifold.union([own, f])));
      } catch {
        // Un raccordo non riuscito non blocca il pezzo: resta com'è disegnato.
      }
    }
  }

  const add = new Map<string, Manifold[]>();
  const sub = new Map<string, Manifold[]>();
  /** Aggiunte dopo le sottrazioni (es. la lamella dentro la cavità del pulsante). */
  const post = new Map<string, Manifold[]>();
  /** Geometria che sostituisce la forma disegnata (pulsanti). */
  const replaced = new Map<string, Manifold>();
  const push = (m: Map<string, Manifold[]>, id: string, list: Manifold[]) => m.set(id, [...(m.get(id) ?? []), ...list]);

  // Giunture a sfera: A e B sono disegnati compenetrati come un volume unico. B tiene la sua parte fuori da A
  // più tutto ciò che sta nella sfera; ad A si toglie la sfera. Il gioco lo aggiunge poi il perno (A − B allargato).
  for (const j of design.joints) {
    if (j.type !== 'rotary' || !j.ball) continue;
    const A = base.get(j.partA), B = base.get(j.partB);
    if (!A || !B) continue;
    try {
      const S = ctx.keep(ctx.keep(ctx.w.Manifold.sphere(j.ball, segmentsFor(j.ball))).translate(j.origin));
      const inBall = ctx.keep(ctx.keep(ctx.w.Manifold.union([A, B])).intersect(S));
      base.set(j.partB, ctx.keep(ctx.w.Manifold.union([ctx.keep(B.subtract(A)), inBall])));
      base.set(j.partA, ctx.keep(A.subtract(S)));
    } catch (e) {
      errors.push(`Giuntura a sfera "${j.id}": ${(e as Error).message}`);
    }
  }

  // Perni rotanti: già montati o in due pezzi a scatto (scelta dell'utente o dell'app, vedi chooseRotaryPrint).
  const jointModes: JointModes = {};
  const detents: DetentReport[] = [];
  const rotaries = design.joints.filter((j) => j.type === 'rotary' && base.has(j.partA) && base.has(j.partB));
  let articulatedToy = false;
  const toyLike = !!(design.intendedUse.toy || design.intendedUse.children || rotaries.some((j) => j.ball));
  if (toyLike && rotaries.length >= ARTICULATED_TOY.minRotary) {
    const all = ctx.keep(ctx.w.Manifold.union([...base.values()])).boundingBox() as Box;
    articulatedToy = Math.max(...[0, 1, 2].map((k) => all.max[k] - all.min[k])) >= ARTICULATED_TOY.minSizeMm;
  }
  for (const j of rotaries) {
    if (j.print === 'loose') continue;
    if (j.print) {
      jointModes[j.id] = j.print;
      continue;
    }
    // Giocattolo snodato grande: ogni parte mobile si stampa a sé e si monta a scatto.
    if (articulatedToy) {
      jointModes[j.id] = 'snap';
      continue;
    }
    // Con le parti separate e gli scatti il perno a scatto tiene meglio: le lamelle fanno da molla e il dentino trattiene.
    if (j.detent?.enabled && design.printPlan.strategy === 'separate') {
      jointModes[j.id] = 'snap';
      continue;
    }
    try {
      const ids = [j.partA, j.partB];
      jointModes[j.id] = chooseRotaryPrint(ctx, base.get(j.partA)!, base.get(j.partB)!, {
        overhangDeg: Math.min(...ids.map((id) => orientInput?.overhangDeg[id] ?? 45)),
        bridgeMm: Math.min(...ids.map((id) => orientInput?.bridgeMm[id] ?? 30)),
        bed: orientInput?.bed ?? [1000, 1000, 1000],
      });
    } catch {
      jointModes[j.id] = 'in-place';
    }
  }

  for (const j of design.joints) {
    if (!base.has(j.partA) || !base.has(j.partB)) continue;
    try {
      const t = mergeTol(tolByPart[j.partA], tolByPart[j.partB]);
      const fitted = j.type === 'hinge' && j.fit ? fitHinge(ctx, j, base.get(j.partA)!, base.get(j.partB)!, t) : null;
      const g =
        j.type === 'hinge'
          ? hingeGeometry(ctx, fitted?.joint ?? j, t)
          : j.type === 'rotary'
            ? rotaryGeometry(ctx, j, base.get(j.partA)!, base.get(j.partB)!, jointPrint(design, j, jointModes), t)
            : null;
      if (!g) continue;
      if (fitted) {
        g.addA.push(...fitted.capsA);
        g.subB.push(...fitted.clearB);
      }
      push(add, j.partA, g.addA);
      push(sub, j.partA, g.subA);
      push(add, j.partB, g.addB);
      push(sub, j.partB, g.subB);
      if (g.postA?.length) push(post, j.partA, g.postA);
      if (g.detent) detents.push({ jointId: j.id, ...g.detent, weak: g.detent.biteMm < PIN_DETENT.weakBiteMm });
    } catch (e) {
      errors.push(`Giunto "${j.id}": ${(e as Error).message}`);
    }
  }

  const buttons: ButtonReport[] = [];
  for (const p of design.parts) {
    const b = p.button;
    if (!b || !base.has(p.id) || !base.has(b.housing)) continue;
    try {
      const g = buttonGeometry(ctx, base.get(p.id)!, base.get(b.housing)!, b, isRound(p.shape), mergeTol(tolByPart[p.id], tolByPart[b.housing]));
      buttons.push({ id: p.id, housing: b.housing, ...g.report });
      if (!g.button) continue;
      replaced.set(p.id, g.button);
      push(sub, b.housing, g.subH);
      push(post, b.housing, g.postH);
    } catch (e) {
      errors.push(`Pulsante "${p.name}": ${(e as Error).message}`);
    }
  }

  const { strategy, connection } = design.printPlan;
  const connectors: ConnectorReport[] = [];
  const jointPairs = new Set(printedTogether(design, jointModes).map(([a, b]) => pairKey(a, b)));
  // Coppie unite da un giunto (anche a scatto): niente perni di incastro né avvisi di compenetrazione, il giunto ha già il suo gioco.
  const jointed = new Set([...jointPairs, ...design.joints.filter((j) => j.type !== 'slider').map((j) => pairKey(j.partA, j.partB))]);
  // Perni automatici solo per incastro o colla: con «designed» l'aggancio è già nel modello.
  if (strategy === 'separate' && (connection === 'snap' || connection === 'glue')) {
    const boxes = [...base.entries()].map(([id, m]) => ({ id, box: m.boundingBox() as Box }));
    for (const c of findContacts(boxes)) {
      if (jointed.has(pairKey(c.a, c.b))) continue;
      const g = placePegs(ctx, base.get(c.a)!, base.get(c.b)!, c, connection === 'snap', mergeTol(tolByPart[c.a], tolByPart[c.b]));
      connectors.push({ a: c.a, b: c.b, ...g.report });
      if (!g.addA.length) continue;
      push(add, c.a, g.addA);
      push(sub, c.b, g.subB);
    }
  }

  // Compenetrazioni tra parti (le parti unite da giunti hanno già il loro gioco)
  const overlaps: OverlapReport[] = [];
  const ids = [...base.keys()];
  for (let i = 0; i < ids.length; i++)
    for (let k = i + 1; k < ids.length; k++) {
      if (jointed.has(pairKey(ids[i], ids[k]))) continue;
      const A = base.get(ids[i])!.boundingBox() as Box;
      const B = base.get(ids[k])!.boundingBox() as Box;
      if ([0, 1, 2].some((d) => Math.min(A.max[d], B.max[d]) - Math.max(A.min[d], B.min[d]) <= 0.05)) continue;
      const v = ctx.keep(base.get(ids[i])!.intersect(base.get(ids[k])!)).volume();
      if (v > 1) overlaps.push({ a: ids[i], b: ids[k], volume: v });
    }

  const parts: PartResult[] = [];
  const finals = new Map<string, Manifold>();
  for (const p of design.parts) {
    const raw = rawFallback.get(p.id);
    if (raw) {
      parts.push(resultFromRaw(p, raw, warnings.get(p.id)!));
      continue;
    }
    let m = replaced.get(p.id) ?? base.get(p.id);
    if (!m) continue;
    const a = add.get(p.id);
    if (a?.length) m = ctx.keep(w.Manifold.union([m, ...a]));
    const s = sub.get(p.id);
    if (s?.length) m = ctx.keep(w.Manifold.difference([m, ...s]));
    const pa = post.get(p.id);
    if (pa?.length) m = ctx.keep(w.Manifold.union([m, ...pa]));
    if (m.isEmpty()) {
      errors.push(`Parte "${p.name}": la geometria risultante è vuota`);
      continue;
    }
    const mesh = m.getMesh();
    const bb = m.boundingBox() as Box;
    const cb = base.get(p.id)!.boundingBox() as Box;
    finals.set(p.id, m);
    parts.push({
      id: p.id,
      name: p.name,
      filamentId: p.filamentId,
      mesh: positionsOnly(mesh.vertProperties, mesh.numProp, mesh.triVerts),
      volume: m.volume(),
      bbox: { min: [...bb.min] as Vec3, max: [...bb.max] as Vec3 },
      contactBox: { min: [...cb.min] as Vec3, max: [...cb.max] as Vec3 },
      manifold: true,
      warnings: warnings.get(p.id)!,
    });
  }
  // Appoggio e sporgenze: ogni parte da sola e il modello montato (blocchi separati)
  const printStats: PrintStats = { parts: {}, together: [] };
  for (const r of parts) {
    if (!r.manifold) continue;
    // Stampata da sola: i pezzi staccati della parte poggiano ognuno sul piatto (come nel file esportato).
    printStats.parts[r.id] = bodyStats(settleIslands(r.mesh), r.bbox.min[2]);
  }
  const comps: { partIds: string[]; mesh: RawMesh }[] = [];
  let allMesh: RawMesh | null = null;
  // Parti a contatto (anche incassate, come gli occhi nel corpo), escluse quelle unite da un giunto:
  // servono a non mettere a contatto materiali che non si attaccano tra loro.
  const touching: [string, string][] = [];
  const fids = [...finals.keys()];
  for (let i = 0; i < fids.length; i++)
    for (let k = i + 1; k < fids.length; k++) {
      if (jointed.has(pairKey(fids[i], fids[k]))) continue;
      const A = finals.get(fids[i])!, B = finals.get(fids[k])!;
      const a = A.boundingBox() as Box, b = B.boundingBox() as Box;
      if ([0, 1, 2].some((d) => Math.min(a.max[d], b.max[d]) - Math.max(a.min[d], b.min[d]) < -0.1)) continue;
      if (A.minGap(B, 0.1) <= 0.05) touching.push([fids[i], fids[k]]);
    }

  try {
    const list = [...finals.entries()];
    if (list.length) {
      const all = list.length === 1 ? list[0][1] : ctx.keep(w.Manifold.union(list.map(([, m]) => m)));
      const bedZ = (all.boundingBox() as Box).min[2];
      if (orientInput) {
        const am = all.getMesh();
        allMesh = positionsOnly(am.vertProperties, am.numProp, am.triVerts);
      }
      for (const comp of all.decompose()) {
        ctx.keep(comp);
        const cm = comp.getMesh();
        const cbb = comp.boundingBox() as Box;
        const partIds = list
          .filter(([, m]) => {
            const b = m.boundingBox() as Box;
            return [0, 1, 2].every((k) => b.min[k] < cbb.max[k] + 0.01 && cbb.min[k] < b.max[k] + 0.01) && ctx.keep(m.intersect(comp)).volume() > 0.01;
          })
          .map(([id]) => id);
        // Pezzo staccato di una parte (es. una nocca): si attribuisce alla parte più vicina.
        if (!partIds.length) {
          const c = [0, 1, 2].map((k) => (cbb.min[k] + cbb.max[k]) / 2);
          const near = list
            .map(([id, m]) => {
              const b = m.boundingBox() as Box;
              return { id, d: Math.hypot(...[0, 1, 2].map((k) => Math.max(b.min[k] - c[k], 0, c[k] - b.max[k]))) };
            })
            .sort((a, b) => a.d - b.d)[0];
          if (near) partIds.push(near.id);
        }
        const mesh = positionsOnly(cm.vertProperties, cm.numProp, cm.triVerts);
        comps.push({ partIds, mesh });
        printStats.together.push({ partIds, ...bodyStats(mesh, bedZ) });
      }
    }
  } catch (e) {
    errors.push(`Analisi dei supporti: ${(e as Error).message}`);
  }
  if (orientInput) {
    try {
      printStats.orient = orientGroups(design, parts, comps, allMesh, printStats, orientInput, jointPairs);
    } catch (e) {
      errors.push(`Posizione sul piatto: ${(e as Error).message}`);
    }
  }
  // Supporti intrappolati: il modello montato (o ogni parte, se stampate separate) nella posizione di stampa.
  try {
    const turn = (key: string, blocks: { partIds: string[]; mesh: RawMesh }[]) => {
      const g = printStats.orient?.find((o) => o.key === key);
      const pick = g?.options[g.chosen];
      return pick && !isDesignDown(pick.down) ? blocks.map((b) => ({ partIds: b.partIds, mesh: rotateMesh(b.mesh, pick.rot, false) })) : blocks;
    };
    const lowest = (blocks: { mesh: RawMesh }[]) => Math.min(...blocks.map((b) => { let z = Infinity; for (let i = 2; i < b.mesh.positions.length; i += 3) z = Math.min(z, b.mesh.positions[i]); return z; }));
    const limit = (ids: string[]) => Math.min(...ids.map((id) => orientInput?.overhangDeg[id] ?? 45));
    const found: TrappedSupport[] = [];
    if (design.printPlan.strategy !== 'separate') {
      const blocks = turn('*', comps);
      if (blocks.length) found.push(...trappedSupports(blocks, lowest(blocks), limit(parts.map((p) => p.id)), orientInput?.needleNoseTool));
    } else {
      for (const p of parts) {
        if (!p.manifold) continue;
        const blocks = turn(p.id, [{ partIds: [p.id], mesh: settleIslands(p.mesh) }]);
        found.push(...trappedSupports(blocks, lowest(blocks), limit([p.id]), orientInput?.needleNoseTool));
      }
    }
    if (found.length) printStats.trapped = found;
  } catch (e) {
    errors.push(`Supporti interni: ${(e as Error).message}`);
  }
  ctx.dispose();
  return { parts, errors, connectors, overlaps, buttons, printStats, jointModes, detents, touching };
}

/**
 * Sceglie come appoggiare sul piatto il modello montato (stampa unica o multicolore) o ogni parte
 * separata, e riscrive `printStats` nella posizione scelta. Il cambio colore a quota resta com'è
 * disegnato (le fasce di colore sono orizzontali). Con cerniere o pulsanti stampati montati, se
 * l'utente non ha scelto, resta la posizione del disegno.
 */
function orientGroups(
  design: Design,
  parts: PartResult[],
  comps: { partIds: string[]; mesh: RawMesh }[],
  allMesh: RawMesh | null,
  printStats: PrintStats,
  input: OrientInput,
  jointPairs: Set<string>,
): OrientGroup[] {
  const { strategy, orient = {} } = design.printPlan;
  if (strategy === 'layer-swap') return [];
  const limits = (ids: string[]) => ({
    overhangDeg: Math.min(...ids.map((id) => input.overhangDeg[id] ?? 45)),
    bridgeMm: Math.min(...ids.map((id) => input.bridgeMm[id] ?? 30)),
    bed: input.bed,
  });
  const choose = (mesh: RawMesh, ids: string[], key: string, preferDesign: boolean, settle?: (m: RawMesh) => RawMesh) => {
    const o = { ...limits(ids), settle };
    const options = orientOptions(mesh, o);
    const wanted = orient[key];
    if (wanted && !options.some((x) => x.down.every((v, k) => Math.abs(v - wanted[k]) < 0.05))) {
      const { mesh: _m, ...extra } = evaluateOrientation(mesh, wanted, o);
      options.push(extra);
    }
    return { key, partIds: ids, options, chosen: pickOrientation(options, wanted, preferDesign) };
  };
  if (strategy !== 'separate') {
    if (!allMesh) return [];
    const ids = parts.map((p) => p.id);
    const inPlace = design.joints.length > 0 || design.parts.some((p) => p.button);
    const g = choose(allMesh, ids, '*', inPlace);
    const pick = g.options[g.chosen];
    if (!isDesignDown(pick.down)) {
      // Tutti i blocchi girano insieme e poggiano sulla stessa quota.
      const turned = comps.map((c) => ({ partIds: c.partIds, mesh: rotateMesh(c.mesh, pick.rot, false) }));
      let bedZ = Infinity;
      for (const c of turned) for (let i = 2; i < c.mesh.positions.length; i += 3) bedZ = Math.min(bedZ, c.mesh.positions[i]);
      printStats.together = turned.map((c) => ({ partIds: c.partIds, ...bodyStats(c.mesh, bedZ) }));
    }
    return [g];
  }
  // Parti separate: ognuna per conto suo, tranne quelle stampate già montate (cerniere, pulsanti).
  const linked = new Set([...jointPairs].flatMap((k) => k.split('|')));
  const out: OrientGroup[] = [];
  for (const r of parts) {
    if (!r.manifold || linked.has(r.id) || !printStats.parts[r.id]) continue;
    const g = choose(r.mesh, [r.id], r.id, false, settleIslands);
    const pick = g.options[g.chosen];
    printStats.parts[r.id] = pick.stats;
    out.push(g);
  }
  return out;
}

function positionsOnly(vp: Float32Array, numProp: number, tri: Uint32Array): RawMesh {
  if (numProp === 3) return { positions: new Float32Array(vp), indices: new Uint32Array(tri) };
  const n = vp.length / numProp;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = vp[i * numProp + k];
  return { positions: pos, indices: new Uint32Array(tri) };
}

/** Applica scala/rotazione/traslazione a una mesh grezza (per mesh non-manifold). */
function transformRaw(raw: RawMesh, node: ShapeNode): RawMesh {
  const pos = new Float32Array(raw.positions);
  const sc = node.scale ?? 1;
  const [sx, sy, sz] = typeof sc === 'number' ? [sc, sc, sc] : sc;
  const [rx, ry, rz] = (node.rot ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180);
  const [tx, ty, tz] = node.at ?? [0, 0, 0];
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i] * sx, y = pos[i + 1] * sy, z = pos[i + 2] * sz;
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
    pos[i] = x + tx; pos[i + 1] = y + ty; pos[i + 2] = z + tz;
  }
  return { positions: pos, indices: raw.indices };
}

function resultFromRaw(p: Part, raw: RawMesh, warnings: string[]): PartResult {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < raw.positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], raw.positions[i + k]);
      max[k] = Math.max(max[k], raw.positions[i + k]);
    }
  return { id: p.id, name: p.name, filamentId: p.filamentId, mesh: raw, volume: meshVolume(raw), bbox: { min, max }, contactBox: { min, max }, manifold: false, warnings };
}

/** Volume con segno (formula del tetraedro), valido anche per mesh "quasi" chiuse. */
export function meshVolume(raw: RawMesh): number {
  const p = raw.positions;
  const t = raw.indices;
  let v = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return Math.abs(v / 6);
}
