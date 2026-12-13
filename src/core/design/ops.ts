import type { FlexiProposal, ButtonSpec, Design, Hardware, Joint, Part, Sample, ShapeNode, Vec3, PrintStrategy, Connection, HandSize } from '../types';
import { flexify, type FlexiOp } from './flexi';

/* Operazioni di modifica del Design. L'agente invia una lista di queste
   operazioni (tool "edit_design") invece di riscrivere tutto il documento:
   meno token in uscita e modifiche più facili da validare. */

export type DesignOp =
  | { op: 'set_meta'; name?: string; description?: string; children?: boolean; toy?: boolean; notes?: string; round?: boolean | null; smooth?: boolean | null; rests?: boolean | null; hand?: HandSize | null; fitsOnto?: string | null }
  | { op: 'add_part'; part: Part }
  | { op: 'update_part'; id: string; name?: string; filamentId?: string; shape?: ShapeNode; button?: Partial<ButtonSpec> | null; grip?: { ergonomic?: boolean } | null }
  | { op: 'move_part'; id: string; at?: Vec3; rot?: Vec3 }
  | { op: 'remove_part'; id: string }
  | { op: 'add_joint'; joint: Joint }
  | { op: 'update_joint'; id: string; patch: Partial<Omit<Joint, 'id'>> }
  | { op: 'remove_joint'; id: string }
  | { op: 'set_plan'; strategy?: PrintStrategy; connection?: Connection; orient?: { key: string; down: Vec3 | null } }
  | { op: 'add_hardware'; item: Hardware }
  | { op: 'update_hardware'; id: string; patch: Partial<Omit<Hardware, 'id'>> }
  | { op: 'remove_hardware'; id: string }
  | { op: 'add_sample'; sample: Sample }
  | { op: 'remove_sample'; id: string }
  | FlexiOp
  /** Proposta di corpo snodato: l'app la applica solo se l'utente conferma (solo giocattoli e modellini). */
  | ({ op: 'suggest_flexi' } & FlexiProposal)
  | { op: 'drop_flexi_suggestion'; id: string };

export const LIMITS = {
  maxParts: 40,
  maxNodes: 600,
  maxDepth: 12,
  maxHardware: 20,
  maxSamples: 6,
  maxSizeMm: 1000,
  minSizeMm: 0.2,
};

export class DesignError extends Error {}

const HANDS: HandSize[] = ['man', 'woman', 'teen', 'child', 'toddler'];

const SHAPE_OPS = new Set(['box', 'cylinder', 'sphere', 'tube', 'mesh', 'union', 'difference', 'intersection', 'hull']);
const MAX_TUBE_POINTS = 24;

function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function checkDim(n: unknown, what: string): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new DesignError(`${what}: numero non valido`);
  if (n < LIMITS.minSizeMm || n > LIMITS.maxSizeMm) throw new DesignError(`${what}: ${n} mm fuori dai limiti`);
  return n;
}

/** Valida ricorsivamente un nodo e restituisce il numero di nodi. */
export function validateShape(node: ShapeNode, depth = 0): number {
  if (!node || typeof node !== 'object') throw new DesignError('Nodo forma mancante');
  if (depth > LIMITS.maxDepth) throw new DesignError('Albero della forma troppo profondo');
  if (!SHAPE_OPS.has(node.op)) throw new DesignError(`Operazione forma sconosciuta: ${String((node as { op: unknown }).op)}`);
  if (node.at !== undefined && !isVec3(node.at)) throw new DesignError('"at" deve essere [x,y,z]');
  if (node.rot !== undefined && !isVec3(node.rot)) throw new DesignError('"rot" deve essere [x,y,z]');
  const blend = (node as { blend?: unknown }).blend;
  if (blend !== undefined && (node.op !== 'union' || !(typeof blend === 'number' && blend >= 0.5 && blend <= 20)))
    throw new DesignError('"blend" (raccordo morbido, 0,5–20 mm) vale solo per "union"');
  if (node.scale !== undefined) {
    const s = typeof node.scale === 'number' ? [node.scale] : isVec3(node.scale) ? node.scale : null;
    if (!s || s.some((k) => !(k >= 0.05 && k <= 20))) throw new DesignError('"scale" deve essere un numero o [x,y,z] tra 0,05 e 20');
  }
  switch (node.op) {
    case 'box':
      if (!isVec3(node.size)) throw new DesignError('box.size deve essere [x,y,z]');
      node.size.forEach((s, i) => checkDim(s, `box.size[${i}]`));
      if (node.radius !== undefined && (node.radius < 0 || !Number.isFinite(node.radius))) throw new DesignError('box.radius non valido');
      return 1;
    case 'cylinder':
      checkDim(node.h, 'cylinder.h');
      checkDim(node.r, 'cylinder.r');
      if (node.r2 !== undefined && (node.r2 < 0 || node.r2 > LIMITS.maxSizeMm)) throw new DesignError('cylinder.r2 non valido');
      if (node.radius !== undefined && (node.radius < 0 || !Number.isFinite(node.radius))) throw new DesignError('cylinder.radius non valido');
      return 1;
    case 'sphere':
      checkDim(node.r, 'sphere.r');
      return 1;
    case 'tube': {
      if (!Array.isArray(node.points) || node.points.length < 2 || node.points.length > MAX_TUBE_POINTS || !node.points.every(isVec3))
        throw new DesignError(`tube.points: da 2 a ${MAX_TUBE_POINTS} punti [x,y,z]`);
      const rs = Array.isArray(node.r) ? node.r : [node.r];
      if (Array.isArray(node.r) && node.r.length !== node.points.length) throw new DesignError('tube.r: un raggio per punto, oppure un solo raggio');
      rs.forEach((r, i) => checkDim(r, `tube.r[${i}]`));
      return node.points.length;
    }
    case 'mesh':
      if (typeof node.ref !== 'string' || !node.ref) throw new DesignError('mesh.ref mancante');
      return 1;
    default: {
      if (!Array.isArray(node.children) || node.children.length === 0) throw new DesignError(`${node.op} senza figli`);
      return 1 + node.children.reduce((n, c) => n + validateShape(c, depth + 1), 0);
    }
  }
}

export function validateDesign(d: Design, filamentIds?: Set<string>): void {
  if (d.parts.length > LIMITS.maxParts) throw new DesignError(`Troppe parti (max ${LIMITS.maxParts})`);
  const ids = new Set<string>();
  let nodes = 0;
  for (const p of d.parts) {
    if (!p.id || ids.has(p.id)) throw new DesignError(`Id parte duplicato o vuoto: "${p.id}"`);
    ids.add(p.id);
    nodes += validateShape(p.shape);
    if (filamentIds && p.filamentId && !filamentIds.has(p.filamentId)) {
      throw new DesignError(`Filamento "${p.filamentId}" non disponibile per la parte "${p.id}"`);
    }
  }
  if (nodes > LIMITS.maxNodes) throw new DesignError(`Modello troppo complesso (${nodes} nodi, max ${LIMITS.maxNodes})`);
  const jids = new Set<string>();
  for (const j of d.joints) {
    if (!j.id || jids.has(j.id)) throw new DesignError(`Id giunto duplicato o vuoto: "${j.id}"`);
    jids.add(j.id);
    if (!ids.has(j.partA) || !ids.has(j.partB)) throw new DesignError(`Il giunto "${j.id}" collega parti inesistenti`);
    if (!isVec3(j.origin)) throw new DesignError(`Il giunto "${j.id}" ha un'origine non valida`);
    if (!['x', 'y', 'z'].includes(j.axis)) throw new DesignError(`Il giunto "${j.id}" ha un asse non valido`);
    if (j.range !== undefined) {
      const r = j.range;
      const lim = j.type === 'slider' ? 1000 : 360;
      if (!Array.isArray(r) || r.length !== 2 || !r.every((v) => typeof v === 'number' && Math.abs(v) <= lim) || !(r[0] <= 0 && r[1] >= 0 && r[1] > r[0]))
        throw new DesignError(`Il giunto "${j.id}": "range" è [min, max] con min ≤ 0 ≤ max (${j.type === 'slider' ? 'mm' : 'gradi'}; 0 = posizione disegnata)`);
    }
    if (j.ball !== undefined && (j.type !== 'rotary' || !(typeof j.ball === 'number' && j.ball >= 3 && j.ball <= 80)))
      throw new DesignError(`Il giunto "${j.id}": "ball" (raggio della giuntura a sfera, 3–80 mm) vale solo per i perni rotanti (rotary)`);
    if (j.fit !== undefined && (j.type !== 'hinge' || typeof j.fit !== 'boolean')) throw new DesignError(`Il giunto "${j.id}": "fit" vale solo per le cerniere (hinge)`);
    if (j.print !== undefined && (j.type !== 'rotary' || !['in-place', 'snap'].includes(j.print))) throw new DesignError(`Il giunto "${j.id}": "print" vale solo per i giunti rotary ("in-place" o "snap")`);
  }
  if (d.intendedUse.hand !== undefined && !HANDS.includes(d.intendedUse.hand)) throw new DesignError(`"hand" non valido: usa ${HANDS.join(', ')}`);
  for (const p of d.parts) {
    if (p.grip !== undefined && (typeof p.grip !== 'object' || (p.grip.ergonomic !== undefined && typeof p.grip.ergonomic !== 'boolean'))) throw new DesignError(`La parte "${p.id}": "grip" deve essere un oggetto, es. {} o {"ergonomic":true}`);
    const b = p.button;
    if (!b) continue;
    if (!ids.has(b.housing) || b.housing === p.id) throw new DesignError(`Il pulsante "${p.id}" deve indicare in "housing" la parte che lo contiene`);
    if (d.parts.find((x) => x.id === b.housing)?.button) throw new DesignError(`Il pulsante "${p.id}" non può stare dentro un altro pulsante`);
    if (b.protrusionMm !== undefined && !(b.protrusionMm >= 0.5 && b.protrusionMm <= 6)) throw new DesignError(`Il pulsante "${p.id}" ha una sporgenza non valida (0,5-6 mm)`);
    if (b.feel !== undefined && b.feel !== 'click' && b.feel !== 'soft') throw new DesignError(`Il pulsante "${p.id}" ha un tipo di risposta non valido`);
  }
  const hw = d.hardware ?? [];
  if (hw.length > LIMITS.maxHardware) throw new DesignError(`Troppi elementi da acquistare (max ${LIMITS.maxHardware})`);
  const hids = new Set<string>();
  for (const h of hw) {
    if (!h.id || hids.has(h.id)) throw new DesignError(`Id elemento da acquistare duplicato o vuoto: "${h.id}"`);
    hids.add(h.id);
    if (typeof h.name !== 'string' || !h.name.trim()) throw new DesignError(`L'elemento "${h.id}" non ha un nome`);
    if (!Number.isInteger(h.qty) || h.qty < 1 || h.qty > 100) throw new DesignError(`L'elemento "${h.id}" ha una quantità non valida (1-100)`);
    if (h.decision !== undefined && h.decision !== 'buy' && h.decision !== 'printed') throw new DesignError(`L'elemento "${h.id}" ha una scelta non valida`);
  }
  const samples = d.samples ?? [];
  if (samples.length > LIMITS.maxSamples) throw new DesignError(`Troppe prove di misura (max ${LIMITS.maxSamples})`);
  const sids = new Set<string>();
  for (const s of samples) {
    if (!s.id || sids.has(s.id)) throw new DesignError(`Id prova duplicato o vuoto: "${s.id}"`);
    sids.add(s.id);
    if (typeof s.name !== 'string' || !s.name.trim()) throw new DesignError(`La prova "${s.id}" non ha un nome`);
    if (!Array.isArray(s.regions) || !s.regions.length || s.regions.length > 4) throw new DesignError(`La prova "${s.id}" deve avere da 1 a 4 zone`);
    for (const r of s.regions) {
      if (!ids.has(r.part)) throw new DesignError(`La prova "${s.id}" usa una parte inesistente: "${r.part}"`);
      if (!isVec3(r.min) || !isVec3(r.max) || [0, 1, 2].some((k) => !(r.max[k] - r.min[k] >= 1 && r.max[k] - r.min[k] <= 200)))
        throw new DesignError(`La prova "${s.id}" ha una zona non valida: min e max in mm, ogni lato tra 1 e 200`);
    }
  }
  const plan = d.printPlan;
  if (!plan) return;
  if (!['single', 'multicolor', 'separate', 'layer-swap'].includes(plan.strategy)) throw new DesignError(`Strategia di stampa non valida: "${plan.strategy}"`);
  if (!['glue', 'snap', 'none', 'designed'].includes(plan.connection)) throw new DesignError(`Unione delle parti non valida: "${plan.connection}" (glue, snap, none o designed)`);
  for (const [key, down] of Object.entries(plan.orient ?? {})) {
    if (key !== '*' && !ids.has(key)) throw new DesignError(`Posizione sul piatto per una parte inesistente: "${key}"`);
    if (!isVec3(down) || Math.hypot(...down) < 0.1) throw new DesignError(`Posizione sul piatto non valida per "${key}": serve la direzione verso il piatto, es. [0, 0, 1] per capovolgere`);
  }
}

function findIndex<T extends { id: string }>(list: T[], id: string, what: string): number {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) throw new DesignError(`${what} "${id}" non trovato`);
  return i;
}

/** Applica le operazioni in modo atomico: se una fallisce, il design resta invariato. */
export function applyOps(design: Design, ops: DesignOp[], filamentIds?: Set<string>): Design {
  const d: Design = structuredClone(design);
  for (const o of ops) {
    switch (o.op) {
      case 'set_meta':
        if (o.name !== undefined) d.name = String(o.name).slice(0, 80);
        if (o.description !== undefined) d.description = String(o.description).slice(0, 500);
        if (o.children !== undefined) d.intendedUse.children = !!o.children;
        if (o.toy !== undefined) d.intendedUse.toy = !!o.toy;
        if (o.notes !== undefined) d.intendedUse.notes = String(o.notes).slice(0, 300);
        if (o.rests !== undefined) {
          if (o.rests === null) delete d.intendedUse.rests;
          else d.intendedUse.rests = !!o.rests;
        }
        if (o.fitsOnto !== undefined) {
          const what = o.fitsOnto === null ? '' : String(o.fitsOnto).trim().slice(0, 120);
          if (what) d.intendedUse.fitsOnto = what;
          else delete d.intendedUse.fitsOnto;
        }
        if (o.hand !== undefined) {
          if (o.hand === null) delete d.intendedUse.hand;
          else d.intendedUse.hand = o.hand;
        }
        for (const k of ['round', 'smooth'] as const) {
          if (o[k] === undefined) continue;
          const style = { ...d.style };
          if (o[k] === null) delete style[k];
          else style[k] = !!o[k];
          d.style = Object.keys(style).length ? style : undefined;
        }
        break;
      case 'add_part':
        if (d.parts.some((p) => p.id === o.part.id)) throw new DesignError(`La parte "${o.part.id}" esiste già`);
        d.parts.push(o.part);
        break;
      case 'update_part': {
        const p = d.parts[findIndex(d.parts, o.id, 'Parte')];
        if (o.name !== undefined) p.name = o.name;
        if (o.filamentId !== undefined) p.filamentId = o.filamentId;
        if (o.shape !== undefined) p.shape = o.shape;
        if (o.grip === null) delete p.grip;
        else if (o.grip !== undefined) p.grip = { ...p.grip, ...o.grip };
        if (o.button === null) delete p.button;
        else if (o.button !== undefined) p.button = { ...p.button, ...o.button } as ButtonSpec;
        break;
      }
      case 'move_part': {
        const p = d.parts[findIndex(d.parts, o.id, 'Parte')];
        p.shape = { op: 'union', children: [p.shape], at: o.at, rot: o.rot };
        break;
      }
      case 'remove_part':
        d.parts.splice(findIndex(d.parts, o.id, 'Parte'), 1);
        d.joints = d.joints.filter((j) => j.partA !== o.id && j.partB !== o.id);
        if (d.flexiProposals) d.flexiProposals = d.flexiProposals.filter((x) => x.id !== o.id);
        if (d.samples) d.samples = d.samples.filter((x) => x.regions.every((r) => r.part !== o.id));
        if (d.printPlan.orient) delete d.printPlan.orient[o.id];
        break;
      case 'add_joint':
        if (d.joints.some((j) => j.id === o.joint.id)) throw new DesignError(`Il giunto "${o.joint.id}" esiste già`);
        d.joints.push(o.joint);
        break;
      case 'update_joint': {
        const j = d.joints[findIndex(d.joints, o.id, 'Giunto')];
        Object.assign(j, o.patch);
        break;
      }
      case 'remove_joint':
        d.joints.splice(findIndex(d.joints, o.id, 'Giunto'), 1);
        break;
      case 'set_plan':
        if (o.strategy) d.printPlan.strategy = o.strategy;
        if (o.connection) d.printPlan.connection = o.connection;
        if (o.orient) {
          const orient = { ...(d.printPlan.orient ?? {}) };
          if (o.orient.down) orient[o.orient.key] = o.orient.down;
          else delete orient[o.orient.key];
          d.printPlan.orient = Object.keys(orient).length ? orient : undefined;
        }
        break;
      case 'add_hardware': {
        const list = (d.hardware ??= []);
        if (list.some((h) => h.id === o.item?.id)) throw new DesignError(`L'elemento "${o.item.id}" esiste già`);
        // La scelta spetta all'utente: l'app gliela chiede.
        const { decision: _ignored, ...item } = o.item ?? ({} as Hardware);
        list.push({ ...item, name: String(item.name ?? '').slice(0, 80), spec: item.spec?.slice(0, 60), purpose: item.purpose?.slice(0, 120) });
        break;
      }
      case 'update_hardware': {
        const list = d.hardware ?? [];
        const h = list[findIndex(list, o.id, 'Elemento da acquistare')];
        const before = { name: h.name, qty: h.qty, spec: h.spec };
        Object.assign(h, o.patch);
        // Se cambia cosa comprare, l'utente deve confermare di nuovo.
        if (o.patch.decision === undefined && (h.name !== before.name || h.qty !== before.qty || h.spec !== before.spec)) delete h.decision;
        break;
      }
      case 'remove_hardware': {
        const list = d.hardware ?? [];
        list.splice(findIndex(list, o.id, 'Elemento da acquistare'), 1);
        break;
      }
      case 'add_sample': {
        const list = (d.samples ??= []);
        if (list.some((x) => x.id === o.sample?.id)) throw new DesignError(`La prova "${o.sample.id}" esiste già`);
        list.push({ ...o.sample, name: String(o.sample?.name ?? '').slice(0, 60), check: o.sample?.check?.slice(0, 160) });
        break;
      }
      case 'flexi':
        if (!d.intendedUse.toy && !d.intendedUse.children) throw new DesignError('Il corpo snodato è solo per giocattoli e modellini.');
        flexify(d, o);
        if (d.flexiProposals) d.flexiProposals = d.flexiProposals.filter((x) => x.id !== o.id);
        break;
      case 'suggest_flexi': {
        if (!d.intendedUse.toy && !d.intendedUse.children)
          throw new DesignError('Il corpo snodato è solo per giocattoli e modellini: se lo è, imposta prima set_meta con "toy": true.');
        findIndex(d.parts, o.id, 'Parte');
        const { op: _op, ...prop } = o;
        d.flexiProposals = [...(d.flexiProposals ?? []).filter((x) => x.id !== o.id), prop];
        break;
      }
      case 'drop_flexi_suggestion':
        if (d.flexiProposals) d.flexiProposals = d.flexiProposals.filter((x) => x.id !== o.id);
        if (!d.flexiProposals?.length) delete d.flexiProposals;
        break;
      case 'remove_sample': {
        const list = d.samples ?? [];
        list.splice(findIndex(list, o.id, 'Prova'), 1);
        break;
      }
      default:
        throw new DesignError(`Operazione sconosciuta: ${JSON.stringify(o)}`);
    }
  }
  validateDesign(d, filamentIds);
  return d;
}

/** Visita i nodi; `subtractive` è true per i nodi che vengono sottratti (fori, tasche). */
export function walkShape(
  node: ShapeNode,
  fn: (n: ShapeNode, ctx: { subtractive: boolean; path: number[] }) => void,
  ctx: { subtractive: boolean; path: number[] } = { subtractive: false, path: [] },
): void {
  fn(node, ctx);
  if ('children' in node) {
    node.children.forEach((c, i) => {
      const subtractive = ctx.subtractive || (node.op === 'difference' && i > 0);
      walkShape(c, fn, { subtractive, path: [...ctx.path, i] });
    });
  }
}
