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
  /** Lunghezza del collo/corpo inserito dietro ai becchi (mm). */
  neckLengthMm: number;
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
  /** Numero massimo di campioni; oltre il limite il controllo resta non verificato. */
  maxSamples?: number;
}
export type ToolAccessResult =
  | { status: 'invalid'; reason: string }
  | { status: 'blocked'; atMm: number; obstacleIndex: number }
  | { status: 'not-verified'; reason: string }
  | { status: 'reach-clear'; samples: number; note: string };

const finitePositive = (n: number) => Number.isFinite(n) && n > 0;
const dot = (a: Vec3, b: Vec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0]+b[0]*s, a[1]+b[1]*s, a[2]+b[2]*s];
const norm = (v: Vec3) => Math.hypot(v[0],v[1],v[2]);

function validVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
}

function validBox(b: Aabb): boolean {
  return !!b && validVec3(b.min) && validVec3(b.max) && [0,1,2].every(k => b.min[k] <= b.max[k]);
}

/** Intersezione tra AABB e parallelepipedo utensile orientato (SAT sui 15 assi). */
function obbIntersectsAabb(center: Vec3, axes: [Vec3,Vec3,Vec3], half: Vec3, box: Aabb, pad: number): boolean {
  const bc: Vec3 = [(box.min[0]+box.max[0])/2,(box.min[1]+box.max[1])/2,(box.min[2]+box.max[2])/2];
  const bh: Vec3 = [(box.max[0]-box.min[0])/2+pad,(box.max[1]-box.min[1])/2+pad,(box.max[2]-box.min[2])/2+pad];
  const world: Vec3[] = [[1,0,0],[0,1,0],[0,0,1]];
  const delta=sub(bc,center);
  const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const candidates: Vec3[]=[...world,...axes];
  for(const a of world) for(const b of axes) candidates.push(cross(a,b));
  for(const axis of candidates) {
    const n=norm(axis);
    if(n<1e-10) continue;
    const u:Vec3=[axis[0]/n,axis[1]/n,axis[2]/n];
    const ra=half[0]*Math.abs(dot(u,axes[0]))+half[1]*Math.abs(dot(u,axes[1]))+half[2]*Math.abs(dot(u,axes[2]));
    const rb=bh[0]*Math.abs(u[0])+bh[1]*Math.abs(u[1])+bh[2]*Math.abs(u[2]);
    if(Math.abs(dot(delta,u))>ra+rb) return false;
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
  const dims=[tool.jawWidthMm,tool.jawThicknessMm,tool.neckWidthMm,tool.neckThicknessMm,tool.jawLengthMm,tool.neckLengthMm,tool.insertionLengthMm];
  if(dims.some(n=>!finitePositive(n)) || !Number.isFinite(tool.jawOpeningMm) || tool.jawOpeningMm<0)
    return {status:'invalid',reason:'Dimensioni utensile non valide'};
  if(!validVec3(input.target)) return {status:'invalid',reason:'Punto bersaglio non valido'};
  if(!Array.isArray(input.obstacles) || !input.obstacles.every(validBox)) return {status:'invalid',reason:'AABB ostacolo non valido'};
  if(!validVec3(input.approach)) return {status:'invalid',reason:'Direzione di avvicinamento non valida'};
  const length=norm(input.approach);
  if(!Number.isFinite(length) || Math.abs(length-1)>1e-3) return {status:'invalid',reason:'La direzione di avvicinamento deve essere unitaria'};
  const step=input.sampleStepMm ?? 1;
  const pad=input.clearanceMm ?? 0.3;
  const maxSamples=input.maxSamples ?? 512;
  if(!finitePositive(step) || !Number.isFinite(pad) || pad<0 || !Number.isInteger(maxSamples) || maxSamples<2) return {status:'invalid',reason:'Passo, gioco o budget non validi'};
  const samples=Math.ceil(tool.insertionLengthMm/step)+1;
  if(!Number.isFinite(samples) || samples>maxSamples) return {status:'not-verified',reason:'Budget di campionamento insufficiente: accesso non verificato'};
  // Costruisce una base ortonormale stabile: asse Z lungo l'inserimento.
  const z=input.approach;
  const seed: Vec3=Math.abs(z[2])<0.9?[0,0,1]:[0,1,0];
  const cross=(a:Vec3,b:Vec3):Vec3=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const unit=(v:Vec3):Vec3=>{const n=norm(v);return [v[0]/n,v[1]/n,v[2]/n];};
  const x=unit(cross(seed,z)), y=unit(cross(z,x));
  const axes:[Vec3,Vec3,Vec3]=[x,y,z];
  // Due becchi separati: il loro ingombro laterale include l'apertura impostata.
  // L'inflazione di mezzo passo lungo l'asse di moto copre anche gli spazi
  // attraversati tra due campioni, evitando collisioni perse per tunnelling.
  const halfJaw:Vec3=[tool.jawThicknessMm/2,tool.jawWidthMm/2,tool.jawLengthMm/2+step/2];
  const halfNeck:Vec3=[tool.neckThicknessMm/2,tool.neckWidthMm/2,tool.neckLengthMm/2+step/2];
  for(let i=0;i<samples;i++) {
    // t è la distanza residua della punta dal bersaglio: entrambi i volumi
    // traslano rigidamente, mantenendo invariata la distanza reciproca.
    const depth=Math.min(i*step,tool.insertionLengthMm);
    const retreat=tool.insertionLengthMm-depth;
    const jawBase=addScaled(input.target,z,-retreat-tool.jawLengthMm/2);
    const neckCenter=addScaled(input.target,z,-retreat-tool.jawLengthMm-tool.neckLengthMm/2);
    const jawOffset=tool.jawOpeningMm/2+tool.jawThicknessMm/2;
    const leftJaw=addScaled(jawBase,x,-jawOffset);
    const rightJaw=addScaled(jawBase,x,jawOffset);
    for(let j=0;j<input.obstacles.length;j++) {
      const box=input.obstacles[j];
      if(obbIntersectsAabb(leftJaw,axes,halfJaw,box,pad) ||
         obbIntersectsAabb(rightJaw,axes,halfJaw,box,pad) ||
         obbIntersectsAabb(neckCenter,axes,halfNeck,box,pad))
        return {status:'blocked',atMm:depth,obstacleIndex:j};
    }
  }
  return {status:'reach-clear',samples:samples+1,note:'È stato verificato soltanto il corridoio d’inserimento approssimato con AABB; apertura, presa e traiettoria di estrazione non sono certificate.'};
}


export interface SupportExtractionInput {
  /** Ingombro AABB del supporto da estrarre, nella posa iniziale. */
  support: Aabb;
  /** Direzione di inserimento della pinza: l'estrazione avviene nel verso opposto. */
  approach: Vec3;
  /** Ostacoli fissi; non includere il supporto da estrarre. */
  obstacles: Aabb[];
  /** Distanza necessaria per portare il supporto fuori dal vano (mm). */
  extractionDistanceMm: number;
  clearanceMm?: number;
  sampleStepMm?: number;
  /** Numero massimo di campioni per rispettare il budget. */
  maxSamples?: number;
}
export type SupportExtractionResult =
  | { status: 'invalid'; reason: string }
  | { status: 'blocked'; atMm: number; obstacleIndex: number }
  | { status: 'not-verified'; reason: string }
  | { status: 'path-clear'; samples: number; note: string };

/**
 * Pre-screening AABB della traiettoria del supporto mentre viene tirato fuori.
 * Non simula deformazione, presa della pinza, rotazione del pezzo o collisioni mesh.
 * Un esito path-clear è quindi soltanto un corridoio AABB libero, non una garanzia fisica.
 */
export function checkSupportExtraction(input: SupportExtractionInput): SupportExtractionResult {
  const {support, approach, obstacles}=input;
  if(!validBox(support) || !Array.isArray(obstacles) || !obstacles.every(validBox))
    return {status:'invalid',reason:'AABB del supporto o degli ostacoli non valido'};
  if(!validVec3(approach)) return {status:'invalid',reason:'Direzione di avvicinamento non valida'};
  const length=norm(approach);
  if(!Number.isFinite(length) || Math.abs(length-1)>1e-3)
    return {status:'invalid',reason:'La direzione di avvicinamento deve essere unitaria'};
  if(!finitePositive(input.extractionDistanceMm))
    return {status:'invalid',reason:'Distanza di estrazione non valida'};
  const step=input.sampleStepMm ?? 1;
  const pad=input.clearanceMm ?? 0.3;
  const maxSamples=input.maxSamples ?? 512;
  if(!finitePositive(step) || !Number.isFinite(pad) || pad<0 || !Number.isInteger(maxSamples) || maxSamples<2)
    return {status:'invalid',reason:'Passo, gioco o budget non validi'};
  const samples=Math.ceil(input.extractionDistanceMm/step)+1;
  if(samples>maxSamples)
    return {status:'not-verified',reason:'Budget di campionamento insufficiente: percorso non verificato'};
  // Dilata l'AABB del supporto di metà passo in ogni asse percorso: evita di saltare
  // ostacoli sottili tra campioni consecutivi anche con un'estrazione obliqua.
  const halfStep=[Math.abs(approach[0])*step/2,Math.abs(approach[1])*step/2,Math.abs(approach[2])*step/2];
  for(let i=0;i<samples;i++) {
    const distance=Math.min(i*step,input.extractionDistanceMm);
    const shift=-distance;
    const min:Vec3=[0,1,2].map(k=>support.min[k]+approach[k]*shift-halfStep[k]-pad) as unknown as Vec3;
    const max:Vec3=[0,1,2].map(k=>support.max[k]+approach[k]*shift+halfStep[k]+pad) as unknown as Vec3;
    for(let j=0;j<obstacles.length;j++) {
      const box=obstacles[j];
      const intersects=[0,1,2].every(k=>min[k]<=box.max[k] && box.min[k]<=max[k]);
      if(intersects) return {status:'blocked',atMm:distance,obstacleIndex:j};
    }
  }
  return {
    status:'path-clear',
    samples,
    note:'Solo la traiettoria traslazionale AABB del supporto è libera. Presa, rotazione, mesh reali e comportamento della pinza non sono verificati.',
  };
}
