import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PartResult } from '../core/geometry/evaluate';
import type { AssemblyStep } from '../core/assembly/plan';
import type { Vec3 } from '../core/types';
import { fmtNum, t } from '../i18n';
import { overallSize } from '../core/analysis/size';
import { placeAvoiding, type Rect } from '../core/plate/primeTower';
import { setViewerCapture } from './viewerCapture';
import { poseMatrices, type Chain } from '../core/kinematics/chain';
import type { MotionProgram } from '../core/kinematics/animation';

/* Anteprima 3D: rotazione (un dito / tasto sinistro), zoom (pizzico / rotellina),
   spostamento (due dita / tasto destro). In modalità montaggio anima il pezzo
   del passo corrente che arriva dalla sua direzione di inserimento. */

interface Props {
  parts: PartResult[];
  colors: Record<string, string>;
  bed: Vec3;
  assembly?: { steps: AssemblyStep[]; step: number } | null;
  /** Zona del piatto lasciata libera per la torre di spurgo. */
  keepFree?: Rect | null;
  /** Movimenti da animare (parti mobili), quando l'utente preme «Muovi». */
  motion?: { chain: Chain; program: MotionProgram } | null;
  /** Mostra le quote dell'oggetto finito (larghezza, profondità, altezza). */
  showSize?: boolean;
}

interface SceneRefs {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  group: THREE.Group;
  bed: THREE.Group;
  meshes: Map<string, THREE.Mesh>;
  anim: { partId: string; from: THREE.Vector3; start: number } | null;
  /** Quote dell'ingombro disegnate sul modello. */
  size: THREE.Group | null;
  /** Animazione dei movimenti in corso. */
  motion: { chain: Chain; program: MotionProgram; start: number } | null;
  lastFitKey: string;
}

const ANIM_MS = 1100;
const COVER = { w: 1200, h: 900, bg: 0xeef6f7 };

/** Copertina: il modello visto di tre quarti su fondo chiaro, senza piatto, a dimensione fissa. */
async function renderCover(r: SceneRefs): Promise<Uint8Array | undefined> {
  const box = new THREE.Box3().setFromObject(r.group);
  if (box.isEmpty()) return undefined;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  try {
    renderer.setSize(COVER.w, COVER.h, false);
    renderer.setClearColor(COVER.bg, 1);
    const camera = new THREE.PerspectiveCamera(30, COVER.w / COVER.h, 1, 10000);
    camera.up.set(0, 0, 1);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.98;
    camera.position.copy(sphere.center).add(new THREE.Vector3(0.6, -0.8, 0.55).normalize().multiplyScalar(dist));
    camera.lookAt(sphere.center);
    const bedVisible = r.bed.visible;
    r.bed.visible = false;
    renderer.render(r.scene, camera);
    r.bed.visible = bedVisible;
    const blob = await new Promise<Blob | null>((ok) => renderer.domElement.toBlob(ok, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export function Viewer3D({ parts, colors, bed, assembly, keepFree = null, motion = null, showSize = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const refs = useRef<SceneRefs | null>(null);

  // Inizializzazione della scena
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
    camera.up.set(0, 0, 1);
    camera.position.set(250, -300, 220);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.screenSpacePanning = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8170, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(200, -150, 400);
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-200, 200, 100);
    scene.add(fill);
    const group = new THREE.Group();
    const bedGroup = new THREE.Group();
    scene.add(group, bedGroup);
    const r: SceneRefs = { renderer, scene, camera, controls, group, bed: bedGroup, meshes: new Map(), anim: null, motion: null, size: null, lastFitKey: '' };
    refs.current = r;

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (r.anim) {
        const m = r.meshes.get(r.anim.partId);
        const t = Math.min(1, (now - r.anim.start) / ANIM_MS);
        const e = 1 - Math.pow(1 - t, 3);
        if (m) m.position.copy(r.anim.from).multiplyScalar(1 - e);
        if (t >= 1) r.anim = null;
      }
      if (r.motion) {
        const mats = poseMatrices(r.motion.chain, r.motion.program.valuesAt((now - r.motion.start) / 1000));
        for (const [id, m] of r.meshes) {
          const mat = mats.get(id);
          m.matrixAutoUpdate = false;
          if (mat) m.matrix.fromArray(mat);
          else m.matrix.identity();
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);
    setViewerCapture(() => renderCover(r));
    return () => {
      setViewerCapture(null);
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      refs.current = null;
    };
  }, []);

  // Piatto di stampa
  useEffect(() => {
    const r = refs.current!;
    r.bed.clear();
    const [bx, by] = bed;
    const grid = new THREE.GridHelper(Math.max(bx, by), Math.round(Math.max(bx, by) / 20), 0x5fb8c4, 0x3d5088); // tema marino: piatto scuro come il fondale
    grid.rotation.x = Math.PI / 2;
    grid.position.set(bx / 2, by / 2, -0.05);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.MeshBasicMaterial({ color: 0x22305e, transparent: true, opacity: 0.75 }));
    plate.position.set(bx / 2, by / 2, -0.1);
    r.bed.add(plate, grid);
    if (keepFree) {
      // Zona della torre di spurgo: riquadro a righe rosa
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      if (g) {
        g.fillStyle = 'rgba(255,79,160,0.22)';
        g.fillRect(0, 0, 64, 64);
        g.strokeStyle = 'rgba(255,79,160,0.85)';
        g.lineWidth = 8;
        for (let k = -64; k < 128; k += 22) {
          g.beginPath();
          g.moveTo(k, 64);
          g.lineTo(k + 64, 0);
          g.stroke();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(keepFree.w / 16, keepFree.d / 16);
      const zone = new THREE.Mesh(new THREE.PlaneGeometry(keepFree.w, keepFree.d), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      zone.position.set(keepFree.x + keepFree.w / 2, keepFree.y + keepFree.d / 2, 0.02);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(keepFree.w, keepFree.d, 0.01)), new THREE.LineBasicMaterial({ color: 0xff4fa0 }));
      edge.position.copy(zone.position);
      r.bed.add(zone, edge);
    }
  }, [bed, keepFree?.x, keepFree?.y, keepFree?.w, keepFree?.d]);

  // Mesh delle parti
  useEffect(() => {
    const r = refs.current!;
    for (const m of r.meshes.values()) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    r.group.clear();
    r.meshes.clear();
    if (!parts.length) {
      // Nessun pezzo: si inquadra tutto il piatto, con il suo centro al centro della vista.
      r.lastFitKey = '';
      frame(r, new THREE.Vector3(bed[0] / 2, bed[1] / 2, 0), Math.hypot(bed[0], bed[1]) / 2);
      return;
    }

    const box = new THREE.Box3();
    for (const p of parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.mesh.positions, 3));
      g.setIndex(new THREE.BufferAttribute(p.mesh.indices, 1));
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: colors[p.id] ?? '#c9c4b8', roughness: 0.55, metalness: 0.05, flatShading: true, transparent: true });
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = p.id;
      r.group.add(mesh);
      r.meshes.set(p.id, mesh);
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    // Come nel file esportato: al centro del piatto o accanto alla torre di spurgo.
    const c = box.getCenter(new THREE.Vector3());
    const spot = placeAvoiding(box.max.x - box.min.x, box.max.y - box.min.y, bed, keepFree);
    if (spot) r.group.position.set(spot.x - box.min.x, spot.y - box.min.y, -box.min.z);
    else r.group.position.set(bed[0] / 2 - c.x, bed[1] / 2 - c.y, -box.min.z);

    const size = box.getSize(new THREE.Vector3());
    const fitKey = size.toArray().map((v) => Math.round(v / 10)).join(',');
    if (fitKey !== r.lastFitKey) {
      r.lastFitKey = fitKey;
      frame(r, new THREE.Vector3(bed[0] / 2, bed[1] / 2, size.z / 2), Math.max(size.length() / 2, 30));
    }
  }, [parts, colors, bed, keepFree?.x, keepFree?.y, keepFree?.w, keepFree?.d]);

  // Montaggio
  useEffect(() => {
    const r = refs.current!;
    if (!assembly || !assembly.steps.length) {
      for (const m of r.meshes.values()) {
        m.visible = true;
        m.position.set(0, 0, 0);
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.opacity = 1;
        mat.emissive.setHex(0x000000);
      }
      r.anim = null;
      return;
    }
    const order = new Map(assembly.steps.map((s, i) => [s.partId, i]));
    for (const [id, m] of r.meshes) {
      const i = order.get(id) ?? -1;
      const mat = m.material as THREE.MeshStandardMaterial;
      m.position.set(0, 0, 0);
      m.visible = i <= assembly.step;
      mat.opacity = 1;
      mat.emissive.setHex(i === assembly.step ? 0x2a2410 : 0x000000);
    }
    const cur = assembly.steps[assembly.step];
    if (cur && cur.distance > 0) {
      const from = new THREE.Vector3(...cur.approach).multiplyScalar(cur.distance);
      r.meshes.get(cur.partId)?.position.copy(from);
      r.anim = { partId: cur.partId, from, start: performance.now() };
    } else r.anim = null;
  }, [assembly, parts]);

  // Quote dell'oggetto finito: scatola sottile e tre misure in mm sui lati.
  useEffect(() => {
    const r = refs.current!;
    if (r.size) {
      r.group.remove(r.size);
      r.size.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material & { map?: THREE.Texture };
        mat?.map?.dispose();
        mat?.dispose();
      });
      r.size = null;
    }
    const all = overallSize(parts);
    if (!showSize || !all) return;
    const [w, d, h] = all.size;
    const [x0, y0, z0] = all.min;
    const [x1, y1, z1] = all.max;
    const g = new THREE.Group();
    const color = 0xff4fa0;
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, d, h)), new THREE.LineDashedMaterial({ color, dashSize: 2, gapSize: 1.5, transparent: true, opacity: 0.8 }));
    box.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    box.computeLineDistances();
    g.add(box);
    const big = Math.max(w, d, h);
    const off = big * 0.06;
    const line = (a: THREE.Vector3, b: THREE.Vector3) => g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color })));
    const label = (text: string, at: THREE.Vector3) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 96;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.roundRect(4, 14, 248, 68, 34);
      ctx.fill();
      ctx.fillStyle = '#7a1450';
      ctx.font = 'bold 44px Fredoka Variable, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 50);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
      s.position.copy(at);
      s.scale.set(big * 0.22, big * 0.0825, 1);
      s.renderOrder = 10;
      g.add(s);
    };
    // Larghezza sul bordo davanti in basso, profondità sul lato destro in basso, altezza sullo spigolo davanti a destra.
    line(new THREE.Vector3(x0, y0 - off, z0), new THREE.Vector3(x1, y0 - off, z0));
    label(t('{n} mm', { n: fmtNum(w, 1, 0) }), new THREE.Vector3((x0 + x1) / 2, y0 - off * 2.2, z0));
    line(new THREE.Vector3(x1 + off, y0, z0), new THREE.Vector3(x1 + off, y1, z0));
    label(t('{n} mm', { n: fmtNum(d, 1, 0) }), new THREE.Vector3(x1 + off * 2.6, (y0 + y1) / 2, z0));
    line(new THREE.Vector3(x1 + off, y0 - off, z0), new THREE.Vector3(x1 + off, y0 - off, z1));
    label(t('{n} mm', { n: fmtNum(h, 1, 0) }), new THREE.Vector3(x1 + off * 2.6, y0 - off, (z0 + z1) / 2));
    r.group.add(g);
    r.size = g;
  }, [showSize, parts]);

  // Movimenti: animazione delle parti mobili
  useEffect(() => {
    const r = refs.current!;
    if (motion && !assembly) r.motion = { ...motion, start: performance.now() };
    else {
      r.motion = null;
      for (const m of r.meshes.values()) {
        m.matrixAutoUpdate = true;
        m.updateMatrix();
      }
    }
  }, [motion, assembly, parts]);

  return <div ref={host} className="viewer" aria-label={t('Anteprima 3D: trascina per ruotare, pizzica o usa la rotellina per lo zoom')} />;
}

/** Punta la camera su `target` da una distanza che fa stare in vista una sfera di raggio `radius`. */
function frame(r: SceneRefs, target: THREE.Vector3, radius: number) {
  const dist = (radius / Math.sin((r.camera.fov * Math.PI) / 360)) * 1.1;
  r.controls.target.copy(target);
  r.camera.position.copy(target).add(new THREE.Vector3(0.55, -0.75, 0.55).normalize().multiplyScalar(dist));
  r.camera.far = dist * 10;
  r.camera.updateProjectionMatrix();
}
