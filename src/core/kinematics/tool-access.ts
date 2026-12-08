/**
 * Pre-screening conservativo dell'accesso di una pinza a becco.
 *
 * Questo modulo NON certifica la presa né l'estrazione del supporto: controlla soltanto
 * se l'inviluppo rettangolare dell'utensile può raggiungere una posa di avvicinamento
 * senza intersecare gli AABB degli ostacoli. Per una certifica servono mesh/collisioni
 * continue e una traiettoria di estrazione, che restano un passaggio successivo.
 */
export type Vec3 = readonly [number, number, number];
export interface Aabb { min: Vec3; max: Vec3 }
export interface NeedleNoseTool {
  /** Larghezza esterna dei becchi quando sono chiusi (mm). */
  jawWidthMm: number;
  /** Spessore massimo dei becchi (mm). */
  jawThicknessMm: number;
  /** Apertura massima tra i becchi (mm). */
  jawOpeningMm: number;
  /** Larghezza del collo/corpo dietro ai becchi (mm). */
  neckWidthMm: number;
  /** Spessore del collo/corpo (mm). */
  neckThicknessMm: number;
  /** Distanza tra punta e inizio del collo (mm). */
  jawLengthMm: number;
  /** Lunghezza di inserimento necessaria per raggiungere il supporto (mm). */
  insertionLengthMm: number;
}
export interface ToolAccessInput {
  /** Punto da raggiungere, al centro della presa. */
  target: Vec3;
  /** Direzione unitaria dall'esterno verso il bersaglio. */
  approach: Vec3;
  obstacles: Aabb[];
  tool: NeedleNoseTool;
  clearanceMm?: number;
  /** Passo di campionamento lungo l'inserimento (mm). */
  sampleStepMm?: number;
}
export type ToolAccessResult =
  | { status: 'invalid'; reason: string }
  | { status: 'blocked'; atMm: number; obstacleIndex: number }
  | { status: 'reach-clear'; samples: number; note: string };

const finitePositive = (n: number) => Number.isFinite(n) && n > 0;
const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0]+b[0]*s, a[1]+b[1]*s, a[2]+b[2]*s];
const norm = (v: Vec3) => Math.hypot(v[0],v[1],v[2]);

function validBox(b: Aabb): boolean {
  return [0,1,2].every(k => Number.isFinite(b.min[k]) && Number.isFinite(b.max[k]) && b.min[k] <= b.max[k]);
}

/** Intersezione tra AABB e parallelepipedo utensile orientato (SAT sui 15 assi). */
function obbIntersectsAabb(center: Vec3, axes: [Vec3,Vec3,Vec3], half: Vec3, box: Aabb, pad: number): boolean {
  const bc: Vec3 = [(box.min[0]+box.max[0])/2,(box.min[1]+box.max[1])/2,(box.min[2]+box.max[2])/2];
  const bh: Vec3 = [(box.max[0]-box.min[0])/2+pad,(box.max[1]-box.min[1])/2+pad,(box.max[2]-box.min[2])/2+pad];
  const world: Vec3[] = [[1,0,0],[0,1,0],[0,0,1]];
  const R = world.map(w => axes.map(a => dot(w,a)));
  const Abs = R.map(row => row.map(v => Math.abs(v)+1e-9));
  const tWorld = sub(bc,center);
  const t = axes.map(a => dot(tWorld,a));
  for(let i=0;i<3;i++) {
    const ra=half[i], rb=bh[0]*Abs[0][i]+bh[1]*Abs[1][i]+bh[2]*Abs[2][i];
    if(Math.abs(t[i])>ra+rb) return false;
  }
  for(let i=0;i<3;i++) {
    const ra=half[0]*Abs[i][0]+half[1]*Abs[i][1]+half[2]*Abs[i][2], rb=bh[i];
    if(Math.abs(tWorld[i])>ra+rb) return false;
  }
  for(let i=0;i<3;i++) for(let j=0;j<3;j++) {
    const ra=half[(i+1)%3]*Abs[j][(i+2)%3]+half[(i+2)%3]*Abs[j][(i+1)%3];
    const rb=bh[(j+1)%3]*Abs[(i+2)%3][(j+1)%3]+bh[(j+2)%3]*Abs[(i+1)%3][(j+2)%3];
    const v=Math.abs(t[(i+2)%3]*R[j][(i+1)%3]-t[(i+1)%3]*R[j][(i+2)%3]);
    if(v>ra+rb) return false;
  }
  return true;
}

/**
 * Controlla il corridoio d'inserimento con l'inviluppo AABB del collo e dei becchi.
 * Un esito reach-clear significa esclusivamente "accesso geometricamente libero
 * secondo gli AABB"; non significa che la pinza possa aprirsi, mordere o sfilare.
 */
export function checkNeedleNoseAccess(input: ToolAccessInput): ToolAccessResult {
  const {tool}=input;
  const dims=[tool.jawWidthMm,tool.jawThicknessMm,tool.neckWidthMm,tool.neckThicknessMm,tool.jawLengthMm,tool.insertionLengthMm];
  if(dims.some(n=>!finitePositive(n)) || !Number.isFinite(tool.jawOpeningMm) || tool.jawOpeningMm<0)
    return {status:'invalid',reason:'Dimensioni utensile non valide'};
  if(!input.obstacles.every(validBox)) return {status:'invalid',reason:'AABB ostacolo non valido'};
  const length=norm(input.approach);
  if(!Number.isFinite(length) || Math.abs(length-1)>1e-3) return {status:'invalid',reason:'La direzione di avvicinamento deve essere unitaria'};
  const step=input.sampleStepMm ?? 1;
  const pad=input.clearanceMm ?? 0.3;
  if(!finitePositive(step) || !Number.isFinite(pad) || pad<0) return {status:'invalid',reason:'Passo o gioco non validi'};
  // Costruisce una base ortonormale stabile: asse Z lungo l'inserimento.
  const z=input.approach;
  const seed: Vec3=Math.abs(z[2])<0.9?[0,0,1]:[0,1,0];
  const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=(v:Vec3):Vec3=>{const n=norm(v);return [v[0]/n,v[1]/n,v[2]/n];};
  const x=unit(cross(seed,z)), y=unit(cross(z,x));
  const axes:[Vec3,Vec3,Vec3]=[x,y,z];
  const halfJaw:Vec3=[tool.jawWidthMm/2,tool.jawThicknessMm/2,tool.jawLengthMm/2];
  const halfNeck:Vec3=[tool.neckWidthMm/2,tool.neckThicknessMm/2,tool.insertionLengthMm/2];
  const samples=Math.ceil(tool.insertionLengthMm/step);
  for(let i=0;i<=samples;i++) {
    const depth=Math.min(i*step,tool.insertionLengthMm);
    // Punta al target alla fine: i due volumi sono arretrati lungo l'asse di avvicinamento.
    const jawCenter=addScaled(input.target,z,-depth-tool.jawLengthMm/2);
    const neckCenter=addScaled(input.target,z,-depth-tool.jawLengthMm-tool.insertionLengthMm/2);
    for(let j=0;j<input.obstacles.length;j++) {
      const box=input.obstacles[j];
      if(obbIntersectsAabb(jawCenter,axes,halfJaw,box,pad) || obbIntersectsAabb(neckCenter,axes,halfNeck,box,pad))
        return {status:'blocked',atMm:depth,obstacleIndex:j};
    }
  }
  return {status:'reach-clear',samples:samples+1,note:'È stato verificato soltanto il corridoio d’inserimento approssimato con AABB; apertura, presa e traiettoria di estrazione non sono certificate.'};
}
