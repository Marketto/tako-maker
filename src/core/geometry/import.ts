import { BufferGeometry, Mesh, Matrix4, type Object3D } from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import type { RawMesh } from './evaluate';
import type { SupportArtifact } from './support-artifact';
import { t } from '../../i18n';

/* Importa STL o 3MF scaricati dall'utente come RawMesh per la visualizzazione. */

function fromGeometry(g: BufferGeometry, m?: Matrix4): RawMesh {
  const geo = m ? g.clone().applyMatrix4(m) : g;
  const pos = geo.getAttribute('position');
  const positions = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    positions[i * 3] = pos.getX(i);
    positions[i * 3 + 1] = pos.getY(i);
    positions[i * 3 + 2] = pos.getZ(i);
  }
  const index = geo.getIndex();
  const indices = index ? new Uint32Array(index.array) : Uint32Array.from({ length: pos.count }, (_, i) => i);
  return { positions, indices };
}

/** Estrae una mesh locale senza applicare o perdere la trasformazione della scena. */
function fromLocalGeometry(g: BufferGeometry): RawMesh {
  return fromGeometry(g);
}

function merge(list: RawMesh[]): RawMesh {
  const positions = new Float32Array(list.reduce((s, m) => s + m.positions.length, 0));
  const indices = new Uint32Array(list.reduce((s, m) => s + m.indices.length, 0));
  let vo = 0, io = 0;
  for (const m of list) {
    positions.set(m.positions, vo);
    for (let i = 0; i < m.indices.length; i++) indices[io + i] = m.indices[i] + vo / 3;
    vo += m.positions.length;
    io += m.indices.length;
  }
  return { positions, indices };
}

/** Porta la mesh con il minimo in (0,0,0). */
function normalize(m: RawMesh): RawMesh {
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < m.positions.length; i++) min[i % 3] = Math.min(min[i % 3], m.positions[i]);
  for (let i = 0; i < m.positions.length; i++) m.positions[i] -= min[i % 3];
  return m;
}

/**
 * Converte una scena 3MF in mesh indipendenti.
 *
 * ThreeMFLoader risolve componenti e trasformazioni del pacchetto. Le mesh
 * restano nel proprio spazio locale e la matrice mondo viene conservata a
 * parte. Il ruolo resta intenzionalmente "unknown": il 3MF generico non
 * garantisce che una mesh sia un supporto generato dallo slicer.
 */
export function collect3mfArtifacts(
  root: Object3D,
  source: { slicer?: string; version?: string } = {},
): SupportArtifact[] {
  root.updateMatrixWorld(true);
  const artifacts: SupportArtifact[] = [];
  let meshIndex = 0;
  const usedIds = new Set<string>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute('position')) return;
    meshIndex += 1;
    const baseId = object.name?.trim() || '3mf-mesh';
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) id = `${baseId}#${suffix++}`;
    usedIds.add(id);
    const transform = [...mesh.matrixWorld.elements];
    artifacts.push({
      id,
      role: 'unknown',
      mesh: fromLocalGeometry(mesh.geometry),
      units: 'mm',
      transformToModel: transform,
      source: { format: '3mf', ...source },
    });
  });
  return artifacts;
}

/**
 * ThreeMFLoader r180 conserva le trasformazioni ma non converte le unità dichiarate
 * nei singoli documenti .model. Accettiamo quindi solo millimetri (o unità omessa,
 * che la specifica 3MF definisce come millimetri), evitando di etichettare come mm
 * coordinate che in realtà sono pollici, centimetri o metri.
 */
export function validate3mfMillimeterUnits(data: ArrayBuffer): void {
  const files = unzipSync(new Uint8Array(data));
  const models = Object.entries(files).filter(([path]) =>
    /^3D\/(?:[^/]+\.model|.+\/.+\.model)$/i.test(path),
  );
  for (const bytes of models.map(([, bytes]) => bytes)) {
    const xml = strFromU8(bytes);
    const root = xml.match(/<model\b([^>]*)>/i);
    if (!root) continue;
    const unit = root[1].match(/\bunit\s*=\s*["']([^"']+)["']/i)?.[1] ?? 'millimeter';
    if (unit.toLowerCase() !== 'millimeter') {
      throw new Error(t('Il file 3MF usa unità diverse dai millimetri, non supportate da questo importatore'));
    }
  }
}

/** Importa un 3MF conservando mesh separate, ruoli prudenti e trasformazioni. */
export async function import3mfArtifacts(
  file: File,
  source: { slicer?: string; version?: string } = {},
): Promise<SupportArtifact[]> {
  const buffer = await file.arrayBuffer();
  validate3mfMillimeterUnits(buffer);
  const scene = new ThreeMFLoader().parse(buffer) as Object3D;
  const artifacts = collect3mfArtifacts(scene, source);
  if (!artifacts.length) throw new Error(t('Il file 3MF non contiene mesh'));
  return artifacts;
}

export async function importModelFile(file: File): Promise<RawMesh> {
  const buf = await file.arrayBuffer();
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'stl') return normalize(fromGeometry(new STLLoader().parse(buf)));
  if (ext === '3mf') {
    const group = new ThreeMFLoader().parse(buf) as Object3D;
    group.updateMatrixWorld(true);
    const meshes: RawMesh[] = [];
    group.traverse((o) => {
      if ((o as Mesh).isMesh) meshes.push(fromGeometry((o as Mesh).geometry as BufferGeometry, o.matrixWorld));
    });
    if (!meshes.length) throw new Error(t('Il file 3MF non contiene mesh'));
    return normalize(merge(meshes));
  }
  throw new Error(t('Formato non supportato: usa STL o 3MF'));
}
