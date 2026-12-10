/// <reference lib="webworker" />
import Module, { type ManifoldToplevel } from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { evaluateDesign, type OrientInput, type RawMesh } from './evaluate';
import { checkMotion } from '../kinematics/motion';
import { checkSupportArtifactRemovalCandidate, type SupportArtifactRemovalCandidateInput } from '../kinematics/support-removal';
import type { Design, Tolerances } from '../types';

let ready: Promise<ManifoldToplevel> | null = null;
function load() {
  ready ??= Module({ locateFile: () => wasmUrl }).then((w) => {
    w.setup();
    return w;
  });
  // Se il wasm non si scarica (rete, aggiornamento in corso) la prossima richiesta riprova.
  ready.catch(() => (ready = null));
  return ready;
}

/* Copia delle mesh dell'ultimo calcolo: le originali passano all'interfaccia, il controllo dei
   movimenti (chiesto subito dopo, a parte, per non rallentare l'anteprima) lavora su queste. */
let last: { design: Design; parts: { id: string; mesh: RawMesh }[]; touching: [string, string][] } | null = null;

type Req =
  | { id: number; kind?: 'evaluate'; design: Design; meshes: Record<string, RawMesh>; tol?: Record<string, Tolerances>; orient?: OrientInput }
  | { id: number; kind: 'motion' }
  | { id: number; kind: 'support-removal'; input: SupportArtifactRemovalCandidateInput };

self.onmessage = async (ev: MessageEvent<Req>) => {
  const req = ev.data;
  const { id } = req;
  if (req.kind === 'support-removal') {
    try {
      const removal = checkSupportArtifactRemovalCandidate(req.input);
      (self as unknown as Worker).postMessage({ id, removal });
    } catch (e) {
      (self as unknown as Worker).postMessage({ id, error: (e as Error).message });
    }
    return;
  }
  if (req.kind === 'motion') {
    try {
      const w = await load();
      const motion = last ? checkMotion(w, last.design, last.parts, last.touching) : null;
      (self as unknown as Worker).postMessage({ id, motion });
    } catch (e) {
      (self as unknown as Worker).postMessage({ id, error: (e as Error).message });
    }
    return;
  }
  const { design, meshes, tol, orient } = req;
  try {
    const w = await load();
    const result = evaluateDesign(w, design, meshes, tol ?? {}, orient);
    last = design.joints.length
      ? { design, parts: result.parts.map((p) => ({ id: p.id, mesh: { positions: p.mesh.positions.slice(), indices: p.mesh.indices.slice() } })), touching: result.touching }
      : null;
    const transfer = result.parts.flatMap((p) => [p.mesh.positions.buffer, p.mesh.indices.buffer]);
    (self as unknown as Worker).postMessage({ id, result }, transfer);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, error: (e as Error).message });
  }
};
