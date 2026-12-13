import { msg, t, fmtNum } from '../../i18n';
import { passFit } from '../calibration/tolerances';
import { materialOf, mm, num, type TemplateSpec } from './types';

/** Parete minima attorno al foro (mm, catalogo «pareti»). */
const MIN_WALL = 1.6;

/** Distanziale o rondella: cilindro forato. Il foro è allargato del gioco di passaggio (`passFit`). */
export const spacerTemplate: TemplateSpec = {
  id: 'distanziale',
  name: msg('Distanziale o rondella'),
  description: msg('Cilindro forato per viti e perni.'),
  keywords: ['distanziale', 'distanziali', 'rondella', 'rondelle', 'spessore forato', 'spacer', 'spacers', 'washer', 'washers'],
  params: [
    { kind: 'number', id: 'outer', label: msg('Diametro esterno'), unit: 'mm', default: 16, min: 5, max: 120, step: 0.5 },
    { kind: 'number', id: 'inner', label: msg('Diametro della vite o del perno'), unit: 'mm', default: 6, min: 1, max: 100, step: 0.1 },
    { kind: 'number', id: 'h', label: msg('Altezza'), unit: 'mm', default: 8, min: 1, max: 100, step: 0.5 },
  ],
  build(v, ctx) {
    const { filamentId, tol } = materialOf(ctx);
    const hole = num(v, 'inner') / 2 + passFit(tol);
    // Il diametro esterno non scende sotto foro + due pareti minime.
    const R = Math.max(num(v, 'outer') / 2, hole + MIN_WALL);
    const h = num(v, 'h');
    const label = h <= 3 ? t('Rondella') : t('Distanziale');
    return {
      version: 1,
      name: h <= 3 ? t('Rondella Ø {d} mm', { d: fmtNum(R * 2, 1, 0) }) : t('Distanziale Ø {d} mm', { d: fmtNum(R * 2, 1, 0) }),
      intendedUse: { children: false },
      parts: [
        {
          id: 'distanziale',
          name: label,
          filamentId,
          shape: { op: 'difference', children: [{ op: 'cylinder', h, r: mm(R) }, { op: 'cylinder', h: h + 2, r: mm(hole), at: [0, 0, -1] }] },
        },
      ],
      joints: [],
      printPlan: { strategy: 'single', connection: 'none' },
    };
  },
};
