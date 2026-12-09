/**
 * Verifiche geometriche conservative per l'accesso e l'estrazione con pinza a becco.
 *
 * Sono disponibili sia un pre-screening AABB sia un controllo del volume rigido dei
 * becchi e del collo contro mesh triangolari. Nessuno dei due certifica la presa:
 * apertura/chiusura attorno al supporto, manovra e traiettoria mesh dell'estrazione
 * restano verifiche successive.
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
/** Esito del solo controllo dimensionale di compatibilità tra becchi e supporto. */
export type NeedleNoseGripFitResult =
  | { status: 'invalid'; reason: string }
  | { status: 'blocked'; reason: string; requiredOpeningMm: number; availableOpeningMm: number }
  | { status: 'grip-fit'; requiredOpeningMm: number; availableOpeningMm: number; note: string };

/**
 * Controlla se il diametro del supporto rientra nell'intervallo di apertura della pinza.
 * Non prova contatto, forza di serraggio, attrito o tenuta: è soltanto un filtro dimensionale.
 */
export function checkNeedleNoseGripFit(input: {
  tool: NeedleNoseTool;
  supportDiameterMm: number;
  clearanceMm?: number;
  minJawOpeningMm?: number;
}): NeedleNoseGripFitResult {
  const { tool } = input;
  if (!tool || !finitePositive(tool.jawOpeningMm) ||
      !Number.isFinite(input.supportDiameterMm) || input.supportDiameterMm <= 0 ||
      (input.clearanceMm !== undefined && (!Number.isFinite(input.clearanceMm) || input.clearanceMm < 0)) ||
      (input.minJawOpeningMm !== undefined && (!Number.isFinite(input.minJawOpeningMm) || input.minJawOpeningMm < 0))) {
    return { status: 'invalid', reason: 'Diametro del supporto, apertura o gioco non validi' };
  }
  const requiredOpeningMm = input.supportDiameterMm + (input.clearanceMm ?? 0);
  const availableOpeningMm = tool.jawOpeningMm;
  const minOpening = input.minJawOpeningMm ?? 0;
  if (requiredOpeningMm > availableOpeningMm || input.supportDiameterMm < minOpening) {
    return {
      status: 'blocked',
      requiredOpeningMm,
      availableOpeningMm,
      reason: requiredOpeningMm > availableOpeningMm
        ? 'Il supporto è più largo dell’apertura utile dei becchi'
        : 'Il supporto è più piccolo dell’apertura minima configurata',
    };
  }
  return {
    status: 'grip-fit',
    requiredOpeningMm,
    availableOpeningMm,
    note: 'Compatibilità dimensionale soltanto: contatto, forza di serraggio, attrito e tenuta non sono verificati.',
  };
}

export interface ToolAccessInput {
  /** Punto da raggiungere, al centro della presa. */
  target: Vec3;
  /** Direzione unitaria dall'esterno verso il bersaglio. */
  approach: Vec3;
  /** Rotazione della pinza attorno all'asse di avvicinamento (radianti). */
  rollRadians?: number;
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
  if(input.rollRadians!==undefined && !Number.isFinite(input.rollRadians)) return {status:'invalid',reason:'Rotazione della pinza non valida'};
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
  const baseX=unit(cross(seed,z)), baseY=unit(cross(z,baseX));
  const roll=input.rollRadians??0,cos=Math.cos(roll),sin=Math.sin(roll);
  const x=addScaled(baseX,baseY,sin).map((v,i)=>v+(baseX[i]*(cos-1))) as unknown as Vec3;
  const y=addScaled(baseY,baseX,-sin).map((v,i)=>v+(baseY[i]*(cos-1))) as unknown as Vec3;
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
  return {status:'reach-clear',samples,note:'È stato verificato soltanto il corridoio d’inserimento approssimato con AABB; apertura, presa e traiettoria di estrazione non sono certificate.'};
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


/** Mesh triangolare usata per il controllo preciso degli ingombri della pinza. */
export interface TriangleMesh {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

export interface MeshSupportExtractionInput {
  /** Mesh del supporto, già trasformata nel frame del modello. */
  support: TriangleMesh;
  /** Mesh ostacolo nello stesso frame del supporto. */
  obstacles: TriangleMesh[];
  /** Direzione unitaria dall'esterno verso il punto di presa; l'estrazione avviene nel verso opposto. */
  approach: Vec3;
  extractionDistanceMm: number;
  /** Tratto iniziale già distaccato e assunto libero; non viene simulata la rottura dell'interfaccia. */
  initialReleaseDistanceMm?: number;
  clearanceMm?: number;
  sampleStepMm?: number;
  maxSamples?: number;
  /** Budget delle query OBB-triangolo del supporto contro il BVH ostacoli. */
  maxTriangleChecks?: number;
}

export type MeshSupportExtractionResult =
  | { status: 'invalid'; reason: string }
  | { status: 'blocked'; atMm: number; obstacleIndex: number; supportTriangleIndex: number; testedTriangleChecks: number }
  | { status: 'not-verified'; reason: string; testedTriangleChecks: number }
  | { status: 'path-clear'; samples: number; testedTriangleChecks: number; note: string };

export interface MeshToolAccessInput extends Omit<ToolAccessInput, 'obstacles'> {
  /** Mesh reali delle parti che possono ostacolare l'utensile. */
  obstacles: TriangleMesh[];
}

interface Triangle {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  min: Vec3;
  max: Vec3;
  center: Vec3;
  owner: number;
}
interface BvhNode {
  min: Vec3;
  max: Vec3;
  left?: BvhNode;
  right?: BvhNode;
  triangles?: Triangle[];
}

const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1]*b[2]-a[2]*b[1],
  a[2]*b[0]-a[0]*b[2],
  a[0]*b[1]-a[1]*b[0],
];

function meshTriangles(meshes: TriangleMesh[]): Triangle[] | null {
  const out: Triangle[] = [];
  for (let owner=0; owner<meshes.length; owner++) {
    const mesh=meshes[owner];
    if (!mesh || !mesh.positions || !mesh.indices || mesh.positions.length%3!==0 || mesh.indices.length%3!==0)
      return null;
    for(let i=0;i<mesh.indices.length;i+=3) {
      const ids=[mesh.indices[i],mesh.indices[i+1],mesh.indices[i+2]];
      if(ids.some(id=>!Number.isInteger(id)||id<0||id*3+2>=mesh.positions.length)) return null;
      const points=ids.map(id=>[mesh.positions[id*3],mesh.positions[id*3+1],mesh.positions[id*3+2]] as Vec3);
      if(points.some(p=>!validVec3(p))) return null;
      const [a,b,c]=points;
      const min:Vec3=[0,1,2].map(k=>Math.min(a[k],b[k],c[k])) as unknown as Vec3;
      const max:Vec3=[0,1,2].map(k=>Math.max(a[k],b[k],c[k])) as unknown as Vec3;
      out.push({a,b,c,min,max,center:[(a[0]+b[0]+c[0])/3,(a[1]+b[1]+c[1])/3,(a[2]+b[2]+c[2])/3],owner});
    }
  }
  return out;
}

function buildBvh(triangles: Triangle[]): BvhNode | null {
  if(!triangles.length) return null;
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const t of triangles) for(let k=0;k<3;k++) {
    min[k]=Math.min(min[k],t.min[k]);
    max[k]=Math.max(max[k],t.max[k]);
  }
  if(triangles.length<=8) return {min:min as unknown as Vec3,max:max as unknown as Vec3,triangles};
  // Evita spread su array potenzialmente enormi: su mesh dense può superare il
  // limite di argomenti della VM e interrompere l'analisi prima del budget previsto.
  const ranges=[0,0,0];
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const t of triangles) for(let k=0;k<3;k++) {
    lo[k]=Math.min(lo[k],t.center[k]);
    hi[k]=Math.max(hi[k],t.center[k]);
  }
  for(let k=0;k<3;k++) ranges[k]=hi[k]-lo[k];
  const axis=ranges.indexOf(Math.max(ranges[0],ranges[1],ranges[2]));
  triangles.sort((a,b)=>a.center[axis]-b.center[axis]);
  const mid=Math.floor(triangles.length/2);
  return {min:min as unknown as Vec3,max:max as unknown as Vec3,left:buildBvh(triangles.slice(0,mid))!,right:buildBvh(triangles.slice(mid))!};
}

function boundsOverlap(aMin:Vec3,aMax:Vec3,bMin:Vec3,bMax:Vec3):boolean {
  return [0,1,2].every(k=>aMin[k]<=bMax[k] && bMin[k]<=aMax[k]);
}

function obbBounds(center:Vec3,axes:[Vec3,Vec3,Vec3],half:Vec3):{min:Vec3;max:Vec3} {
  const extent:Vec3=[0,1,2].map(k=>half[0]*Math.abs(axes[0][k])+half[1]*Math.abs(axes[1][k])+half[2]*Math.abs(axes[2][k])) as unknown as Vec3;
  return {min:[center[0]-extent[0],center[1]-extent[1],center[2]-extent[2]],max:[center[0]+extent[0],center[1]+extent[1],center[2]+extent[2]]};
}

/** SAT esatto tra un OBB e un triangolo: assi OBB, normale triangolo e 9 prodotti vettoriali. */
function obbIntersectsTriangle(center:Vec3,axes:[Vec3,Vec3,Vec3],half:Vec3,t:Triangle):boolean {
  const edges:[Vec3,Vec3,Vec3]=[sub(t.b,t.a),sub(t.c,t.b),sub(t.a,t.c)];
  const candidates:Vec3[]=[...axes,cross3(edges[0],edges[1])];
  for(const axis of axes) for(const edge of edges) candidates.push(cross3(axis,edge));
  for(const axis of candidates) {
    const n=norm(axis);
    if(n<1e-10) continue;
    const u:Vec3=[axis[0]/n,axis[1]/n,axis[2]/n];
    const c=dot(center,u);
    const radius=half[0]*Math.abs(dot(axes[0],u))+half[1]*Math.abs(dot(axes[1],u))+half[2]*Math.abs(dot(axes[2],u));
    const pa=dot(t.a,u),pb=dot(t.b,u),pc=dot(t.c,u);
    const lo=Math.min(pa,pb,pc),hi=Math.max(pa,pb,pc);
    if(hi<c-radius || lo>c+radius) return false;
  }
  return true;
}

function bvhCollision(node:BvhNode|null,center:Vec3,axes:[Vec3,Vec3,Vec3],half:Vec3,pad:number):number {
  if(!node) return -1;
  const padded:Vec3=[half[0]+pad,half[1]+pad,half[2]+pad];
  const box=obbBounds(center,axes,padded);
  if(!boundsOverlap(box.min,box.max,node.min,node.max)) return -1;
  if(node.triangles) {
    for(const t of node.triangles) {
      if(!boundsOverlap(box.min,box.max,t.min,t.max)) continue;
      if(obbIntersectsTriangle(center,axes,padded,t)) return t.owner;
    }
    return -1;
  }
  const left=bvhCollision(node.left??null,center,axes,half,pad);
  return left>=0 ? left : bvhCollision(node.right??null,center,axes,half,pad);
}

function supportTriangleObb(
  triangle: Triangle,
  shift: Vec3,
): { center: Vec3; axes: [Vec3, Vec3, Vec3]; half: Vec3 } | null {
  const translate = (p: Vec3): Vec3 => [p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]];
  const points = [translate(triangle.a), translate(triangle.b), translate(triangle.c)];
  const edge = sub(points[1], points[0]);
  const edgeLength = norm(edge);
  const normalRaw = cross3(edge, sub(points[2], points[0]));
  const normalLength = norm(normalRaw);
  if (edgeLength < 1e-10 || normalLength < 1e-10) return null;
  const x: Vec3 = [edge[0] / edgeLength, edge[1] / edgeLength, edge[2] / edgeLength];
  const z: Vec3 = [normalRaw[0] / normalLength, normalRaw[1] / normalLength, normalRaw[2] / normalLength];
  const yRaw = cross3(z, x);
  const yLength = norm(yRaw);
  if (yLength < 1e-10) return null;
  const y: Vec3 = [yRaw[0] / yLength, yRaw[1] / yLength, yRaw[2] / yLength];
  const axes: [Vec3, Vec3, Vec3] = [x, y, z];
  const origin: Vec3 = [
    (points[0][0] + points[1][0] + points[2][0]) / 3,
    (points[0][1] + points[1][1] + points[2][1]) / 3,
    (points[0][2] + points[1][2] + points[2][2]) / 3,
  ];
  const projections = points.map((point) => {
    const delta = sub(point, origin);
    return axes.map((axis) => dot(delta, axis));
  });
  const min = [0, 1, 2].map((axis) => Math.min(...projections.map((p) => p[axis])));
  const max = [0, 1, 2].map((axis) => Math.max(...projections.map((p) => p[axis])));
  const middle = min.map((value, axis) => (value + max[axis]) / 2);
  const center: Vec3 = [
    origin[0] + x[0] * middle[0] + y[0] * middle[1] + z[0] * middle[2],
    origin[1] + x[1] * middle[0] + y[1] * middle[1] + z[1] * middle[2],
    origin[2] + x[2] * middle[0] + y[2] * middle[1] + z[2] * middle[2],
  ];
  const half: Vec3 = [
    (max[0] - min[0]) / 2,
    (max[1] - min[1]) / 2,
    (max[2] - min[2]) / 2,
  ];
  return { center, axes, half };
}

/**
 * Controlla la sola traslazione rigida di un supporto mesh già staccato.
 * Ogni triangolo del supporto è racchiuso in un OBB e confrontato con il BVH
 * delle mesh ostacolo: è conservativo (può segnalare falsi blocchi), non può
 * certificare presa, rotazione, flessione o distacco dell'interfaccia.
 */
export function checkMeshSupportExtraction(input: MeshSupportExtractionInput): MeshSupportExtractionResult {
  if (!input || !input.support || !Array.isArray(input.obstacles)) {
    return { status: 'invalid', reason: 'Mesh del supporto o lista ostacoli non valide' };
  }
  if (!validVec3(input.approach)) return { status: 'invalid', reason: 'Direzione di estrazione non valida' };
  const directionLength = norm(input.approach);
  if (!Number.isFinite(directionLength) || Math.abs(directionLength - 1) > 1e-3) {
    return { status: 'invalid', reason: 'La direzione di estrazione deve essere unitaria' };
  }
  if (!finitePositive(input.extractionDistanceMm)) {
    return { status: 'invalid', reason: 'Distanza di estrazione non valida' };
  }
  const initialRelease = input.initialReleaseDistanceMm ?? 0;
  const step = input.sampleStepMm ?? 1;
  const clearance = input.clearanceMm ?? 0.3;
  const maxSamples = input.maxSamples ?? 512;
  const maxTriangleChecks = input.maxTriangleChecks ?? 200000;
  if (!Number.isFinite(initialRelease) || initialRelease < 0 ||
      !finitePositive(step) || !Number.isFinite(clearance) || clearance < 0 ||
      !Number.isInteger(maxSamples) || maxSamples < 2 ||
      !Number.isInteger(maxTriangleChecks) || maxTriangleChecks < 1) {
    return { status: 'invalid', reason: 'Distanza iniziale, passo, gioco o budget non validi' };
  }

  const supportTriangles = meshTriangles([input.support]);
  const obstacleTriangles = meshTriangles(input.obstacles);
  if (!supportTriangles?.length || !obstacleTriangles) {
    return { status: 'invalid', reason: 'Mesh del supporto o degli ostacoli malformate o vuote' };
  }
  const bvh = buildBvh(obstacleTriangles);
  const samples = Math.ceil(input.extractionDistanceMm / step) + 1;
  if (!Number.isFinite(samples) || samples > maxSamples) {
    return { status: 'not-verified', reason: 'Budget di campionamento insufficiente per l’estrazione mesh', testedTriangleChecks: 0 };
  }

  const sweptClearance = clearance + step / 2;
  let testedTriangleChecks = 0;
  for (let sample = 0; sample < samples; sample++) {
    const distance = initialRelease + Math.min(sample * step, input.extractionDistanceMm);
    const shift: Vec3 = [
      -input.approach[0] * distance,
      -input.approach[1] * distance,
      -input.approach[2] * distance,
    ];
    for (let supportIndex = 0; supportIndex < supportTriangles.length; supportIndex++) {
      if (++testedTriangleChecks > maxTriangleChecks) {
        return {
          status: 'not-verified',
          reason: 'Budget di collisioni triangolo/BVH insufficiente: estrazione non verificata',
          testedTriangleChecks: testedTriangleChecks - 1,
        };
      }
      const obb = supportTriangleObb(supportTriangles[supportIndex], shift);
      if (!obb) {
        return {
          status: 'invalid',
          reason: 'Il supporto contiene triangoli degeneri non verificabili',
        };
      }
      const obstacleIndex = bvhCollision(bvh, obb.center, obb.axes, obb.half, sweptClearance);
      if (obstacleIndex >= 0) {
        return {
          status: 'blocked',
          atMm: distance,
          obstacleIndex,
          supportTriangleIndex: supportIndex,
          testedTriangleChecks,
        };
      }
    }
  }

  return {
    status: 'path-clear',
    samples,
    testedTriangleChecks,
    note: initialRelease > 0
      ? 'Solo traslazione rigida mesh verificata dopo il distacco iniziale assunto. Presa, rotazione, flessione e forza non sono verificate.'
      : 'Solo traslazione rigida mesh verificata. Il supporto è assunto già staccato; presa, rotazione, flessione e distacco iniziale non sono verificati.',
  };
}

/**
 * Verifica l'inserimento dei due becchi separati e del collo contro triangoli mesh reali.
 * È un controllo di collisione del volume rigido lungo il corridoio: non certifica ancora
 * la presa del supporto, la deformazione o la traiettoria con rotazione durante l'estrazione.
 */
function checkNeedleNoseMeshAccessWithBvh(input: Omit<MeshToolAccessInput, 'obstacles'>, bvh: BvhNode | null): ToolAccessResult {
  const {tool}=input;
  const dims=[tool.jawWidthMm,tool.jawThicknessMm,tool.neckWidthMm,tool.neckThicknessMm,tool.jawLengthMm,tool.neckLengthMm,tool.insertionLengthMm];
  if(dims.some(n=>!finitePositive(n)) || !Number.isFinite(tool.jawOpeningMm) || tool.jawOpeningMm<0)
    return {status:'invalid',reason:'Dimensioni utensile non valide'};
  if(!validVec3(input.target)) return {status:'invalid',reason:'Punto bersaglio non valido'};
  if(!validVec3(input.approach)) return {status:'invalid',reason:'Direzione di avvicinamento non valida'};
  const length=norm(input.approach);
  if(!Number.isFinite(length)||Math.abs(length-1)>1e-3) return {status:'invalid',reason:'La direzione di avvicinamento deve essere unitaria'};
  if(input.rollRadians!==undefined && !Number.isFinite(input.rollRadians)) return {status:'invalid',reason:'Rotazione della pinza non valida'};
  const step=input.sampleStepMm??1,pad=input.clearanceMm??0.3,maxSamples=input.maxSamples??256;
  if(!finitePositive(step)||!Number.isFinite(pad)||pad<0||!Number.isInteger(maxSamples)||maxSamples<2)
    return {status:'invalid',reason:'Passo, gioco o budget non validi'};
  const samples=Math.ceil(tool.insertionLengthMm/step)+1;
  if(!Number.isFinite(samples)||samples>maxSamples) return {status:'not-verified',reason:'Budget di campionamento insufficiente: accesso non verificato'};
  const z=input.approach;
  const seed:Vec3=Math.abs(z[2])<0.9?[0,0,1]:[0,1,0];
  const x:Vec3=(()=>{const v=cross3(seed,z),n=norm(v);return [v[0]/n,v[1]/n,v[2]/n];})();
  const baseY:Vec3=(()=>{const v=cross3(z,x),n=norm(v);return [v[0]/n,v[1]/n,v[2]/n];})();
  const roll=input.rollRadians??0,cos=Math.cos(roll),sin=Math.sin(roll);
  const rolledX=addScaled(x,baseY,sin).map((v,i)=>v+x[i]*(cos-1)) as unknown as Vec3;
  const y=addScaled(baseY,x,-sin).map((v,i)=>v+baseY[i]*(cos-1)) as unknown as Vec3;
  const axes:[Vec3,Vec3,Vec3]=[rolledX,y,z];
  const halfJaw:Vec3=[tool.jawThicknessMm/2,tool.jawWidthMm/2,tool.jawLengthMm/2+step/2];
  const halfNeck:Vec3=[tool.neckThicknessMm/2,tool.neckWidthMm/2,tool.neckLengthMm/2+step/2];
  for(let i=0;i<samples;i++) {
    const depth=Math.min(i*step,tool.insertionLengthMm),retreat=tool.insertionLengthMm-depth;
    const jawBase=addScaled(input.target,z,-retreat-tool.jawLengthMm/2);
    const neckCenter=addScaled(input.target,z,-retreat-tool.jawLengthMm-tool.neckLengthMm/2);
    const offset=tool.jawOpeningMm/2+tool.jawThicknessMm/2;
    const left=addScaled(jawBase,rolledX,-offset),right=addScaled(jawBase,rolledX,offset);
    const hits=[left,right,neckCenter].map((center,j)=>bvhCollision(bvh,center,axes,j===2?halfNeck:halfJaw,pad));
    const obstacleIndex=hits.findIndex(h=>h>=0);
    if(obstacleIndex>=0) return {status:'blocked',atMm:depth,obstacleIndex:hits[obstacleIndex]};
  }
  return {status:'reach-clear',samples,note:'Collisioni verificate sui triangoli mesh per i due becchi e il collo durante l’inserimento. Presa, rotazione e traiettoria di estrazione restano da verificare.'};
}

export interface MeshCollisionScene {
  checkNeedleNoseAccess(input: Omit<MeshToolAccessInput, 'obstacles'>): ToolAccessResult;
}

/** Costruisce una sola volta il BVH delle mesh; riutilizzabile per molti punti di supporto. */
export function createMeshCollisionScene(meshes: TriangleMesh[]): MeshCollisionScene | null {
  if(!Array.isArray(meshes)) return null;
  const triangles=meshTriangles(meshes);
  if(!triangles) return null;
  const bvh=buildBvh(triangles);
  return { checkNeedleNoseAccess: (input) => checkNeedleNoseMeshAccessWithBvh(input,bvh) };
}

/** Controllo singolo: costruisce la scena e verifica un inserimento. */
export function checkNeedleNoseMeshAccess(input: MeshToolAccessInput): ToolAccessResult {
  if(!Array.isArray(input.obstacles)) return {status:'invalid',reason:'Mesh ostacoli non valide'};
  const scene=createMeshCollisionScene(input.obstacles);
  if(!scene) return {status:'invalid',reason:'Mesh ostacoli malformata'};
  const {obstacles: _obstacles, ...query}=input;
  return scene.checkNeedleNoseAccess(query);
}
