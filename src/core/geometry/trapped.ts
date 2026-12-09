/* Supporti intrappolati: sporgenze che hanno bisogno di supporti in una zona chiusa del modello
   (dentro un corpo o sotto un meccanismo), da cui a fine stampa non si possono togliere.
   Da punti appena sotto ogni sporgenza si verificano linee di vista e corridoi di inserimento della pinza contro le mesh reali.
   Puro, su mesh di triangoli. */
import type { RawMesh } from './evaluate';
import { createMeshCollisionScene, type NeedleNoseTool } from '../kinematics/tool-access';

export interface TrappedSupport {
  /** Parti del blocco che ha la sporgenza. */
  partIds: string[];
  /** Area delle sporgenze con supporti intrappolati (mm²). */
  area: number;
  /** Parti del blocco che le chiude (il più colpito dai raggi). */
  enclosedBy: string[];
  /** Esito conservativo del corridoio d'inserimento della pinza contro le mesh. */
  toolAccess: { status: 'blocked' | 'not-verified'; testedSamples: number; clearSamples: number; note: string };
}

export const TRAPPED = {
  /** Area minima per segnalarlo (mm²). */
  minArea: 15,
  /** Punti di prova al massimo per tutto il modello. */
  maxSamples: 600,
  /** Distanza sotto la sporgenza da cui partono i raggi (mm). Deve superare le tolleranze delle facce triangolate, restando nel varco minimo verificato da minGap. */
  below: 1.5,
  /** Sotto questa luce libera (mm) non si mettono supporti: giochi dei giunti, fori dei perni. */
  minGap: 2,
  /** Lato delle celle della griglia di accelerazione (mm). */
  cell: 3,
  /** Campioni mesh massimi per il controllo utensile; oltre il budget l'esito resta non verificato. */
  toolSamples: 120,
  /** Direzioni di accesso rettilineo da provare con la pinza per ogni campione. */
  toolDirections: 4,
  /** Due orientamenti distinti per la simmetria della pinza: 0° e 90°. */
  toolRollRadians: [0, Math.PI / 2],
  toolSampleStep: 2,
  /** Profilo indicativo di pinza a becco: modificabile in base all'utensile reale. */
  needleNose: {
    jawWidthMm: 3,
    jawThicknessMm: 1.5,
    jawOpeningMm: 8,
    neckWidthMm: 5,
    neckThicknessMm: 3,
    jawLengthMm: 18,
    neckLengthMm: 20,
    insertionLengthMm: 24,
  } satisfies NeedleNoseTool,
};

// 49 direzioni: 16 orizzontali, 16 a 35,3°, 16 a 15° e il basso.
// I componenti quasi nulli vengono azzerati: i cardinali devono restare esattamente
// cardinali, altrimenti il DDA può attraversare celle laterali per errore numerico.
// La griglia angolare più fitta riduce i falsi positivi vicino ad aperture strette.
const DIRS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  const clean = (v: number) => Math.abs(v) < 1e-12 ? 0 : v;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    out.push([clean(Math.cos(a)), clean(Math.sin(a)), 0]);
  }
  // Raggi a 35,3° sotto l'orizzontale (anello già presente).
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const x = Math.cos(a), y = Math.sin(a);
    const len = Math.hypot(x, y, 1);
    out.push([clean(x / len), clean(y / len), clean(-1 / len)]);
  }
  // Un anello più radente (15°) intercetta aperture che arrivano fino a uno spigolo:
  // una traiettoria più inclinata potrebbe raggiungere il piatto prima di uscire lateralmente.
  const elevation = (15 * Math.PI) / 180;
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const horizontal = Math.cos(elevation);
    out.push([
      clean(Math.cos(a) * horizontal),
      clean(Math.sin(a) * horizontal),
      clean(-Math.sin(elevation)),
    ]);
  }
  out.push([0, 0, -1]);
  return out;
})();

interface Soup {
  tri: Float32Array; // 9 numeri per triangolo
  owner: Int32Array; // blocco di appartenenza
  min: number[];
  max: number[];
  dims: number[];
  cells: Map<number, number[]>;
}

function buildSoup(blocks: RawMesh[]): Soup {
  let n = 0;
  for (const b of blocks) n += b.indices.length / 3;
  const tri = new Float32Array(n * 9);
  const owner = new Int32Array(n);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let t = 0;
  blocks.forEach((b, bi) => {
    const p = b.positions, ix = b.indices;
    for (let i = 0; i < ix.length; i += 3, t++) {
      for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) {
        const x = p[ix[i + v] * 3 + k];
        tri[t * 9 + v * 3 + k] = x;
        if (x < min[k]) min[k] = x;
        if (x > max[k]) max[k] = x;
      }
      owner[t] = bi;
    }
  });
  const dims = [0, 1, 2].map((k) => Math.max(1, Math.ceil((max[k] - min[k]) / TRAPPED.cell)));
  const cells = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => (z * dims[1] + y) * dims[0] + x;
  for (let i = 0; i < n; i++) {
    const lo = [0, 1, 2].map((k) => Math.min(tri[i * 9 + k], tri[i * 9 + 3 + k], tri[i * 9 + 6 + k]));
    const hi = [0, 1, 2].map((k) => Math.max(tri[i * 9 + k], tri[i * 9 + 3 + k], tri[i * 9 + 6 + k]));
    const c0 = lo.map((v, k) => Math.max(0, Math.min(dims[k] - 1, Math.floor((v - min[k]) / TRAPPED.cell))));
    const c1 = hi.map((v, k) => Math.max(0, Math.min(dims[k] - 1, Math.floor((v - min[k]) / TRAPPED.cell))));
    for (let z = c0[2]; z <= c1[2]; z++) for (let y = c0[1]; y <= c1[1]; y++) for (let x = c0[0]; x <= c1[0]; x++) {
      const k = key(x, y, z);
      const list = cells.get(k);
      if (list) list.push(i);
      else cells.set(k, [i]);
    }
  }
  return { tri, owner, min, max, dims, cells };
}

/** Möller–Trumbore: distanza lungo il raggio o -1. */
function hitTri(s: Soup, i: number, o: number[], d: number[]): number {
  const T = s.tri, b = i * 9;
  const e1 = [T[b + 3] - T[b], T[b + 4] - T[b + 1], T[b + 5] - T[b + 2]];
  const e2 = [T[b + 6] - T[b], T[b + 7] - T[b + 1], T[b + 8] - T[b + 2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tv = [o[0] - T[b], o[1] - T[b + 1], o[2] - T[b + 2]];
  const u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * inv;
  if (u < 0 || u > 1) return -1;
  const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
  const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
  if (v < 0 || u + v > 1) return -1;
  const dist = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
  return dist > 1e-4 ? dist : -1;
}

/** Primo blocco colpito dal raggio, o -1 se esce (sotto il piatto conta come uscita: lì si toglie a fine stampa).
    Con `dist` restituisce invece la distanza del primo colpo (Infinity se esce). */
function cast(s: Soup, o: number[], d: number[], bedZ: number, dist?: { t: number }): number {
  // Attraversamento della griglia (Amanatides–Woo).
  const C = TRAPPED.cell;
  const cell = [0, 1, 2].map((k) => Math.max(0, Math.min(s.dims[k] - 1, Math.floor((o[k] - s.min[k]) / C))));
  const step = d.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0));
  const tMax = [0, 1, 2].map((k) => (d[k] === 0 ? Infinity : ((s.min[k] + (cell[k] + (d[k] > 0 ? 1 : 0)) * C) - o[k]) / d[k]));
  const tDelta = [0, 1, 2].map((k) => (d[k] === 0 ? Infinity : C / Math.abs(d[k])));
  const seen = new Set<number>();
  const floorT = d[2] < 0 ? (bedZ - 0.01 - o[2]) / d[2] : Infinity;
  // Il colpo più vicino resta valido anche se cade oltre la cella: un triangolo grande si prova una volta sola.
  let best = Infinity, owner = -1;
  for (;;) {
    const list = s.cells.get((cell[2] * s.dims[1] + cell[1]) * s.dims[0] + cell[0]);
    if (list) for (const i of list) {
      if (seen.has(i)) continue;
      seen.add(i);
      const t = hitTri(s, i, o, d);
      if (t > 0 && t < best) {
        best = t;
        owner = s.owner[i];
      }
    }
    const exitT = Math.min(tMax[0], tMax[1], tMax[2]);
    if (best <= exitT && best < floorT) {
      if (dist) dist.t = best;
      return owner;
    }
    if (floorT <= exitT) {
      if (dist) dist.t = floorT;
      return -1;
    }
    // Quando il raggio attraversa uno spigolo o un vertice della griglia, due o tre
    // tMax coincidono. Avanzare un solo asse visita celle che il raggio tocca soltanto
    // in un punto/una linea: i triangoli lì presenti diventano falsi ostacoli (soprattutto
    // per aperture diagonali). Avanziamo tutti gli assi simultanei entro una tolleranza
    // relativa, senza saltare celle attraversate per un intervallo positivo.
    const tieEpsilon = 1e-10 * Math.max(1, Math.abs(exitT));
    for (let k = 0; k < 3; k++) {
      if (tMax[k] > exitT + tieEpsilon) continue;
      cell[k] += step[k];
      if (cell[k] < 0 || cell[k] >= s.dims[k]) return -1;
      tMax[k] += tDelta[k];
    }
  }
}

/** `blocks`: i blocchi stampati insieme, già nella posizione di stampa. `overhangDeg`: oltre questo angolo dalla verticale serve il supporto. */
export function trappedSupports(blocks: { partIds: string[]; mesh: RawMesh }[], bedZ: number, overhangDeg = 45): TrappedSupport[] {
  if (!blocks.length) return [];
  const soup = buildSoup(blocks.map((b) => b.mesh));
  const limit = Math.cos((overhangDeg * Math.PI) / 180); // -nz oltre questo valore: serve il supporto
  // Sporgenze che chiedono supporti (non appoggiate al piatto).
  const over: { i: number; area: number; c: number[] }[] = [];
  const T = soup.tri;
  for (let i = 0; i < soup.owner.length; i++) {
    const b = i * 9;
    const u = [T[b + 3] - T[b], T[b + 4] - T[b + 1], T[b + 5] - T[b + 2]];
    const v = [T[b + 6] - T[b], T[b + 7] - T[b + 1], T[b + 8] - T[b + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) continue;
    if (-n[2] / len < limit) continue;
    const c = [(T[b] + T[b + 3] + T[b + 6]) / 3, (T[b + 1] + T[b + 4] + T[b + 7]) / 3, (T[b + 2] + T[b + 5] + T[b + 8]) / 3];
    if (c[2] < bedZ + 0.3) continue;
    over.push({ i, area: len / 2, c });
  }
  if (!over.length) return [];
  // Campioni pesati per area: i triangoli più grandi contano di più, senza superare maxSamples.
  const total = over.reduce((s, o) => s + o.area, 0);
  const per = total / TRAPPED.maxSamples;
  const byBlock = new Map<number, { area: number; unknownArea: number; hits: Map<number, number>; tested: number; clear: number }>();
  const meshScene = createMeshCollisionScene(blocks.map((b) => b.mesh));
  const stride = Math.max(1, Math.ceil(Math.min(TRAPPED.maxSamples, over.length) / TRAPPED.toolSamples));
  let acc = 0, sampleIndex = 0;
  for (const o of over) {
    acc += o.area;
    if (acc < per && over.length > TRAPPED.maxSamples) continue;
    const weight = over.length > TRAPPED.maxSamples ? acc : o.area;
    acc = 0;
    // Luce sotto la sporgenza: se è un gioco di pochi decimi (perni, snodi) lì non vanno supporti.
    const gap = { t: Infinity };
    cast(soup, [o.c[0], o.c[1], o.c[2] - 0.05], [0, 0, -1], bedZ, gap);
    if (gap.t < TRAPPED.minGap) continue;
    const start: [number, number, number] = [o.c[0], o.c[1], o.c[2] - TRAPPED.below];
    const hits = new Map<number, number>();
    const exits: [number, number, number][] = [];
    for (const d of DIRS) {
      const who = cast(soup, start, d, bedZ);
      if (who < 0) {
        if (exits.length < TRAPPED.toolDirections) exits.push(d);
      } else {
        hits.set(who, (hits.get(who) ?? 0) + 1);
      }
    }
    const blk = soup.owner[o.i];
    const rec = byBlock.get(blk) ?? { area: 0, unknownArea: 0, hits: new Map(), tested: 0, clear: 0 };
    sampleIndex++;
    let status: 'clear' | 'blocked' | 'not-verified';
    if (!exits.length) {
      // Nessuna linea di accesso: la pinza rigida non può essere inserita con un avvicinamento rettilineo.
      status = 'blocked';
    } else if (sampleIndex % stride !== 0 || !meshScene) {
      status = 'not-verified';
    } else {
      status = 'blocked';
      let unknown = false;
      rec.tested++;
      for (const d of exits) {
        for (const rollRadians of TRAPPED.toolRollRadians) {
          const result = meshScene.checkNeedleNoseAccess({
            target: start,
            approach: [-d[0], -d[1], -d[2]] as [number, number, number],
            rollRadians,
            tool: TRAPPED.needleNose,
            clearanceMm: 0.3,
            sampleStepMm: TRAPPED.toolSampleStep,
            maxSamples: 128,
          });
          if (result.status === 'reach-clear') {
            status = 'clear';
            rec.clear++;
            break;
          }
          if (result.status === 'not-verified' || result.status === 'invalid') unknown = true;
          if (result.status === 'blocked') hits.set(result.obstacleIndex, (hits.get(result.obstacleIndex) ?? 0) + 1);
        }
        if (status === 'clear') break;
      }
      if (status !== 'clear' && unknown) status = 'not-verified';
    }
    if (status === 'blocked') rec.area += weight;
    else if (status === 'not-verified') rec.unknownArea += weight;
    for (const [k, v] of hits) rec.hits.set(k, (rec.hits.get(k) ?? 0) + v);
    byBlock.set(blk, rec);
  }
  const out: TrappedSupport[] = [];
  for (const [blk, rec] of byBlock) {
    const area = rec.area + rec.unknownArea;
    if (area < TRAPPED.minArea) continue;
    // Chi la chiude: il blocco più colpito tra gli altri; se i raggi colpiscono solo lei stessa, è chiusa al suo interno.
    const others = [...rec.hits.entries()].filter(([k]) => k !== blk).sort((a, b) => b[1] - a[1]);
    const enc = others[0]?.[0] ?? blk;
    const status = rec.area >= TRAPPED.minArea ? 'blocked' : 'not-verified';
    out.push({
      partIds: blocks[blk].partIds,
      area: Math.round(area),
      enclosedBy: blocks[enc].partIds,
      toolAccess: {
        status,
        testedSamples: rec.tested,
        clearSamples: rec.clear,
        note: status === 'blocked'
          ? 'Collisione rilevata o nessuna traiettoria rettilinea per il volume dei becchi e del collo.'
          : 'Campionamento insufficiente per verificare tutto l’accesso della pinza.',
      },
    });
  }
  return out;
}
