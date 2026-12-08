/* Gesti con Takotta (R02 di app-forge): calcoli puri, testati in tests/mascot.test.ts.
   - sguardo: le iridi si spostano verso il dito, poco se è vicino, al massimo MAX_LOOK px;
   - pressione: tocco breve = salto, trascinare sopra = carezza, tenere premuto = abbraccio. */

export const MAX_LOOK = 7;
export const HOLD_MS = 650;
export const PET_PX = 70;
const TAP_SLOP = 12;

/** Spostamento delle iridi (unità del disegno) verso il punto (px, py), visto dal centro (cx, cy). */
export function gazeOffset(px: number, py: number, cx: number, cy: number, max = MAX_LOOK): { x: number; y: number } {
  const dx = px - cx;
  const dy = py - cy;
  const d = Math.hypot(dx, dy);
  if (d < 1) return { x: 0, y: 0 };
  const k = Math.min(1, d / 160); // attenuazione: vicino al viso si muove meno
  return { x: (dx / d) * max * k, y: (dy / d) * max * 0.6 * k };
}

export type Press = 'tap' | 'pet' | 'hug';

/** Che gesto è stato, da durata della pressione e strada fatta dal dito (px). */
export function classifyPress(ms: number, travel: number): Press {
  if (travel >= PET_PX) return 'pet';
  if (ms >= HOLD_MS && travel < TAP_SLOP) return 'hug';
  return 'tap';
}
