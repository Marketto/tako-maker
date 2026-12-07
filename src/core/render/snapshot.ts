/* Istantanea del modello per il controllo visivo dell'AI: rasterizzatore software
   puro (niente WebGL), gira nel browser, nel worker, in Node e nel connettore.
   Disegna 4 viste in una griglia 2×2 con ombreggiatura piatta e contorni. */
import { zlibSync } from 'fflate';

export interface SnapshotPart {
  positions: Float32Array;
  indices: Uint32Array;
  /** Colore #rrggbb. */
  color: string;
}

export interface View {
  label: string;
  /** Azimut in gradi (0 = guardo da -Y verso +Y, cioè il davanti) ed elevazione in gradi. */
  az: number;
  el: number;
}

export const DEFAULT_VIEWS: View[] = [
  { label: '3/4 davanti', az: -35, el: 25 },
  { label: 'davanti', az: 0, el: 0 },
  { label: 'lato destro', az: 90, el: 0 },
  { label: 'dall’alto', az: 0, el: 90 },
];

type V3 = [number, number, number];

function hexRgb(hex: string): V3 {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x9aa0a6;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Base della camera: right, up, forward (forward = direzione di vista). */
function camera(v: View): { r: V3; u: V3; f: V3 } {
  const az = (v.az * Math.PI) / 180;
  const el = (Math.min(89.9, v.el) * Math.PI) / 180;
  // az=0: guardo dal davanti verso +Y; az=90: dal lato destro (+X) verso -X
  const fx: V3 = [-Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), -Math.sin(el)];
  const up0: V3 = Math.abs(fx[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1];
  const r = norm(cross(fx, up0));
  const u = cross(r, fx);
  return { r, u, f: fx };
}

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Disegna una vista in un riquadro size×size dentro il buffer RGBA (stride W). */
function drawView(parts: SnapshotPart[], view: View, out: Uint8Array, W: number, ox: number, oy: number, size: number) {
  const { r, u, f } = camera(view);
  // proiezione ortografica: centra e scala sull'ingombro proiettato di tutte le parti
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of parts) {
    const P = p.positions;
    for (let i = 0; i < P.length; i += 3) {
      const v: V3 = [P[i], P[i + 1], P[i + 2]];
      const x = dot(v, r), y = dot(v, u);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (!isFinite(minX)) return;
  const pad = size * 0.08;
  const scale = (size - 2 * pad) / Math.max(maxX - minX, maxY - minY, 1e-6);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const depth = new Float32Array(size * size).fill(Infinity);
  const ids = new Int32Array(size * size).fill(-1);
  const col = new Uint8Array(size * size * 3);
  const light = norm([-f[0] * 0.6 + r[0] * -0.35 + u[0] * 0.55, -f[1] * 0.6 + r[1] * -0.35 + u[1] * 0.55, -f[2] * 0.6 + r[2] * -0.35 + u[2] * 0.55]);
  parts.forEach((p, pid) => {
    const base = hexRgb(p.color);
    const P = p.positions, I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const A: V3 = [P[a], P[a + 1], P[a + 2]], B: V3 = [P[b], P[b + 1], P[b + 2]], C: V3 = [P[c], P[c + 1], P[c + 2]];
      const n = norm(cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]));
      if (dot(n, f) >= 0) continue; // faccia sul retro
      const shade = 0.42 + 0.58 * Math.max(0, dot(n, light));
      const rgb = base.map((v) => Math.min(255, v * shade + 12)) as V3;
      const pts = [A, B, C].map((v) => [size / 2 + (dot(v, r) - cx) * scale, size / 2 - (dot(v, u) - cy) * scale, dot(v, f)]);
      const x0 = Math.max(0, Math.floor(Math.min(pts[0][0], pts[1][0], pts[2][0])));
      const x1 = Math.min(size - 1, Math.ceil(Math.max(pts[0][0], pts[1][0], pts[2][0])));
      const y0 = Math.max(0, Math.floor(Math.min(pts[0][1], pts[1][1], pts[2][1])));
      const y1 = Math.min(size - 1, Math.ceil(Math.max(pts[0][1], pts[1][1], pts[2][1])));
      const [p0, p1, p2] = pts;
      const area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0]);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const w0 = ((p1[0] - px) * (p2[1] - py) - (p1[1] - py) * (p2[0] - px)) / area;
          const w1 = ((p2[0] - px) * (p0[1] - py) - (p2[1] - py) * (p0[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * p0[2] + w1 * p1[2] + w2 * p2[2];
          const k = y * size + x;
          if (z >= depth[k]) continue;
          depth[k] = z;
          ids[k] = pid;
          col[k * 3] = rgb[0]; col[k * 3 + 1] = rgb[1]; col[k * 3 + 2] = rgb[2];
        }
      }
    }
  });
  // contorni: cambio di parte o salto di profondità
  const jump = 1.5 / Math.max(scale, 1e-6) + 0.8;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = y * size + x;
      const o = ((oy + y) * W + ox + x) * 4;
      if (ids[k] < 0) continue;
      let edge = false;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const kk = yy * size + xx;
        if (ids[kk] !== ids[k] || Math.abs(depth[kk] - depth[k]) > jump) { edge = true; break; }
      }
      const m = edge ? 0.35 : 1;
      out[o] = col[k * 3] * m; out[o + 1] = col[k * 3 + 1] * m; out[o + 2] = col[k * 3 + 2] * m; out[o + 3] = 255;
    }
  }
}

/** Griglia 2×2 di viste, sfondo chiaro. Restituisce RGBA. */
export function renderSheet(parts: SnapshotPart[], views: View[] = DEFAULT_VIEWS, cell = 384): { width: number; height: number; rgba: Uint8Array } {
  const cols = 2, rows = Math.ceil(views.length / cols);
  const W = cols * cell, H = rows * cell;
  const out = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { out[i * 4] = 246; out[i * 4 + 1] = 244; out[i * 4 + 2] = 240; out[i * 4 + 3] = 255; }
  views.forEach((v, i) => drawView(parts, v, out, W, (i % cols) * cell, Math.floor(i / cols) * cell, cell));
  // linee di separazione
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x % cell === 0 || y % cell === 0) { const o = (y * W + x) * 4; out[o] = out[o + 1] = out[o + 2] = 200; }
  }
  return { width: W, height: H, rgba: out };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG RGB 8 bit (senza alfa: più piccolo). */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4, d = y * (width * 3 + 1) + 1 + x * 3;
      raw[d] = rgba[s]; raw[d + 1] = rgba[s + 1]; raw[d + 2] = rgba[s + 2];
    }
  }
  const chunk = (type: string, data: Uint8Array) => {
    const b = new Uint8Array(12 + data.length);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(data, 8);
    dv.setUint32(8 + data.length, crc32(b.subarray(4, 8 + data.length)));
    return b;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: 6 })), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Istantanea PNG (base64) delle parti calcolate, con i colori dei filamenti. null se non ci sono mesh. */
export function designSnapshot(parts: { filamentId?: string; mesh?: { positions: Float32Array; indices?: Uint32Array } }[], filaments: { id: string; hex: string }[], cell = 384): string | null {
  const list: SnapshotPart[] = [];
  for (const p of parts) {
    if (!p.mesh?.indices?.length) continue;
    list.push({ positions: p.mesh.positions, indices: p.mesh.indices, color: filaments.find((f) => f.id === p.filamentId)?.hex ?? '#9aa0a6' });
  }
  if (!list.length) return null;
  const s = renderSheet(list, DEFAULT_VIEWS, cell);
  return toBase64(encodePng(s.width, s.height, s.rgba));
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Istruzione che accompagna l'immagine per l'AI (testo solo per l'AI: resta in italiano). */
export const SNAPSHOT_NOTE =
  'Immagine del modello calcolato, con i colori dei filamenti: 3/4 davanti, davanti, lato destro, dall’alto (in alto a sinistra, in alto a destra, in basso a sinistra, in basso a destra). Guardala come la vedrà l’utente. Se le forme non somigliano a quello che ha chiesto, se ci sono lastre piatte dove servono volumi, pezzi staccati o fuori posto, meccanismi a vista o una faccia sbagliata, correggi con edit_design. Altrimenti concludi.';
