import { BufferGeometry, Mesh, Matrix4, type Object3D } from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import type { RawMesh } from './evaluate';
import type { SupportArtifact, SupportArtifactRole } from './support-artifact';
import { detect3mfSlicerSource } from './slicer-detection';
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
 * parte. Il ruolo è "support" solo per oggetti mesh nominati e dichiarati
 * esplicitamente come support/solidsupport nella specifica 3MF; negli altri
 * casi resta "unknown".
 */
export function collect3mfArtifacts(
  root: Object3D,
  source: { slicer?: string; version?: string } = {},
  supportObjectNames: ReadonlySet<string> = new Set(),
): SupportArtifact[] {
  root.updateMatrixWorld(true);
  const artifacts: SupportArtifact[] = [];
  const usedIds = new Set<string>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute('position')) return;
    const objectName = object.name?.trim() || '';
    const baseId = objectName || '3mf-mesh';
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) id = `${baseId}#${suffix++}`;
    usedIds.add(id);
    const transform = [...mesh.matrixWorld.elements];
    artifacts.push({
      id,
      role: supportObjectNames.has(objectName) ? 'support' : 'unknown',
      mesh: fromLocalGeometry(mesh.geometry),
      units: 'mm',
      transformToModel: transform,
      source: { format: '3mf', ...source },
    });
  });
  return artifacts;
}

function get3mfModelXmls(data: ArrayBuffer): string[] {
  const files = unzipSync(new Uint8Array(data));
  return Object.entries(files)
    .filter(([path]) => /^3D\/(?:[^/]+\.model|.+\/.+\.model)$/i.test(path))
    .map(([, bytes]) => strFromU8(bytes));
}

function validate3mfModelXmls(models: readonly string[]): void {
  for (const xml of models) {
    const root = xml.match(/<model\b([^>]*)>/i);
    if (!root) continue;
    const unit = root[1].match(/\bunit\s*=\s*["']([^"']+)["']/i)?.[1] ?? 'millimeter';
    if (unit.toLowerCase() !== 'millimeter') {
      throw new Error(t('Il file 3MF usa unità diverse dai millimetri, non supportate da questo importatore'));
    }
  }
}

function collect3mfSupportNamesFromXml(models: readonly string[]): Set<string> {
  const candidates = new Map<string, SupportArtifactRole | null>();

  const decodeAttribute = (value: string): string => value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi,
    (_entity, token: string) => {
      const lower = token.toLowerCase();
      if (lower === 'amp') return '&';
      if (lower === 'quot') return '"';
      if (lower === 'apos') return "'";
      if (lower === 'lt') return '<';
      if (lower === 'gt') return '>';
      const codePoint = lower.startsWith('#x')
        ? Number.parseInt(lower.slice(2), 16)
        : Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    },
  );

  for (const xml of models) {
    for (const match of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/gi)) {
      const attributes = match[1];
      const body = match[2];
      if (!/<mesh\b/i.test(body) || /<components\b/i.test(body)) continue;

      const nameMatch = attributes.match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const rawName = nameMatch?.[1] ?? nameMatch?.[2];
      if (!rawName) continue;
      const name = decodeAttribute(rawName).trim();
      if (!name) continue;

      const typeMatch = attributes.match(/\btype\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const type = (typeMatch?.[1] ?? typeMatch?.[2] ?? 'model').toLowerCase();
      const role: SupportArtifactRole | null =
        type === 'support' || type === 'solidsupport' ? 'support' : null;

      if (candidates.has(name)) {
        if (candidates.get(name) !== role) candidates.set(name, null);
      } else {
        candidates.set(name, role);
      }
    }
  }

  return new Set(
    [...candidates.entries()]
      .filter((entry): entry is [string, 'support'] => entry[1] === 'support')
      .map(([name]) => name),
  );
}

/**
 * Reads explicit 3MF Core support object declarations.
 *
 * Only named objects with a direct mesh and type="support" or
 * type="solidsupport" are eligible. Names must resolve unambiguously across
 * every model part in the archive; composites, unnamed objects and conflicts
 * stay unknown. This avoids guessing roles from vendor names or mesh shape.
 */
export function collect3mfSupportObjectNames(data: ArrayBuffer): Set<string> {
  return collect3mfSupportNamesFromXml(get3mfModelXmls(data));
}

function inspect3mfArchive(data: ArrayBuffer): Set<string> {
  const modelXmls = get3mfModelXmls(data);
  validate3mfModelXmls(modelXmls);
  return collect3mfSupportNamesFromXml(modelXmls);
}

/**
 * ThreeMFLoader r180 conserva le trasformazioni ma non converte le unità dichiarate
 * nei singoli documenti .model. Accettiamo quindi solo millimetri (o unità omessa,
 * che la specifica 3MF definisce come millimetri), evitando di etichettare come mm
 * coordinate che in realtà sono pollici, centimetri o metri.
 */
export function validate3mfMillimeterUnits(data: ArrayBuffer): void {
  validate3mfModelXmls(get3mfModelXmls(data));
}

/** Importa un 3MF conservando mesh separate, ruoli prudenti e trasformazioni. */
export function import3mfArtifactsFromBuffer(
  buffer: ArrayBuffer,
  source: { slicer?: string; version?: string } = {},
): SupportArtifact[] {
  const supportObjectNames = inspect3mfArchive(buffer);
  const detectedSource = detect3mfSlicerSource(buffer);
  const scene = new ThreeMFLoader().parse(buffer) as Object3D;
  const artifacts = collect3mfArtifacts(scene, { ...detectedSource, ...source }, supportObjectNames);
  if (!artifacts.length) throw new Error(t('Il file 3MF non contiene mesh'));
  return artifacts;
}

export async function import3mfArtifacts(
  file: File,
  source: { slicer?: string; version?: string } = {},
): Promise<SupportArtifact[]> {
  return import3mfArtifactsFromBuffer(await file.arrayBuffer(), source);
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
