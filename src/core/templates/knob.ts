import type { ShapeNode } from '../types';
import { fmtNum, msg, t } from '../../i18n';
import { pressFit } from '../calibration/tolerances';
import { choice, clamp, materialOf, mm, num, type TemplateSpec } from './types';

/** Smusso in alto: rientro / altezza (circa 39° dalla verticale, si stampa capovolto senza supporti). */
const CHAMFER = 0.8;
/** Parete minima attorno all'albero (mm). */
const MIN_WALL = 3;

/**
 * Manopola: corpo tondo con smusso in alto, righe per la presa (scanalature), foro cieco dal basso
 * per l'albero (tondo o con lato piatto, «D», piatto a d/4 dal centro come negli alberi da 6 mm)
 * con il gioco a pressione `pressFit`, e un segno in alto dalla parte del piatto. Si stampa capovolta.
 */
export const knobTemplate: TemplateSpec = {
  id: 'manopola',
  name: msg('Manopola'),
  description: msg('Per un albero tondo o con lato piatto, con le righe per la presa.'),
  keywords: ['manopola', 'manopole', 'pomello', 'pomelli', 'knob', 'knobs'],
  params: [
    { kind: 'number', id: 'shaft', label: msg('Diametro dell’albero'), unit: 'mm', default: 6, min: 2, max: 20, step: 0.1 },
    { kind: 'choice', id: 'shape', label: msg('Albero'), default: 'd', options: [{ id: 'd', label: msg('Con lato piatto (D)') }, { id: 'round', label: msg('Tondo') }] },
    { kind: 'number', id: 'diameter', label: msg('Diametro della manopola'), unit: 'mm', default: 30, min: 12, max: 100, step: 1 },
    { kind: 'number', id: 'h', label: msg('Altezza'), unit: 'mm', default: 18, min: 8, max: 50, step: 1 },
    { kind: 'number', id: 'ribs', label: msg('Righe per la presa'), unit: '', default: 18, min: 0, max: 40, step: 1 },
  ],
  build(v, ctx) {
    const { filamentId, tol } = materialOf(ctx);
    const d = num(v, 'shaft');
    const c = pressFit(tol);
    const rh = d / 2 + c;
    const R = Math.max(num(v, 'diameter') / 2, rh + MIN_WALL);
    const h = num(v, 'h');
    const ch = clamp(h / 8, 0.8, 2);
    const depth = clamp(h * 0.75, Math.min(8, h - 2), h - 2);
    const n = Math.round(num(v, 'ribs'));
    const rf = clamp((Math.PI * R) / Math.max(n, 1) * 0.45, 0.8, 2);
    const flutes: ShapeNode[] = Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n + Math.PI / 2;
      return { op: 'cylinder', h: h + 2, r: mm(rf), at: [mm((R + rf * 0.35) * Math.cos(a)), mm((R + rf * 0.35) * Math.sin(a)), -1] };
    });
    const cyl: ShapeNode = { op: 'cylinder', h: mm(depth + 1), r: mm(rh), at: [0, 0, -1] };
    // Piatto della D verso +y, a d/4 dal centro (più il gioco).
    const hole: ShapeNode =
      choice(v, 'shape') === 'd'
        ? { op: 'intersection', children: [cyl, { op: 'box', size: [mm(2 * rh + 2), mm(rh + 1 + d / 4 + c), mm(depth + 2)], at: [mm(-rh - 1), mm(-rh - 1), -1.5] }] }
        : cyl;
    // Segno fino al bordo (aperto di lato): stampato sul piatto non resta un soffitto chiuso.
    const mark: ShapeNode = { op: 'box', size: [1.2, mm(R * 0.7), 1.6], at: [-0.6, mm(R * 0.35), mm(h - 0.8)] };
    return {
      version: 1,
      name: t('Manopola Ø {d} mm', { d: fmtNum(2 * R, 1, 0) }),
      description: t('Manopola per albero da {d} mm.', { d: fmtNum(d, 1, 0) }),
      intendedUse: { children: false },
      parts: [
        {
          id: 'manopola',
          name: t('Manopola'),
          filamentId,
          shape: {
            op: 'difference',
            children: [
              { op: 'union', children: [{ op: 'cylinder', h: mm(h - ch), r: mm(R) }, { op: 'cylinder', h: mm(ch), r: mm(R), r2: mm(R - CHAMFER * ch), at: [0, 0, mm(h - ch)] }] },
              hole,
              mark,
              ...flutes,
            ],
          },
        },
      ],
      joints: [],
      // Capovolta: la faccia di sopra esce liscia sul piatto e il foro dell'albero resta aperto verso l'alto (niente soffitto).
      printPlan: { strategy: 'single', connection: 'none', orient: { '*': [0, 0, 1] } },
    };
  },
};
