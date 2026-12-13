import type { ShapeNode, Vec3 } from '../types';
import { msg, t } from '../../i18n';
import { slipFit } from '../calibration/tolerances';
import { materialOf, mm, num, type TemplateSpec } from './types';

const box = (size: Vec3, at: Vec3, rot?: Vec3): ShapeNode => ({ op: 'box', size: size.map(mm) as Vec3, at: at.map(mm) as Vec3, ...(rot ? { rot: rot.map(mm) as Vec3 } : {}) });

const BASE_H = 5;
const BACK_T = 5;
const BACK_L = 85;
const LIP = { h: 10, t: 4 };
const RIB = 5;

/**
 * Supporto da tavolo: base, schienale inclinato con due costole triangolari ai lati e bordo davanti
 * con l'incavo per il cavo. Il telefono appoggia sulla base e sullo schienale; la sua impronta alla base
 * è spessore / sen(angolo) più il gioco `slipFit` per lato. Si stampa in piedi: lo schienale pende
 * al massimo di 90° − angolo (≤ 40°), senza supporti.
 */
export const phoneStandTemplate: TemplateSpec = {
  id: 'supporto-telefono',
  name: msg('Supporto per telefono'),
  description: msg('Da tavolo, con l’inclinazione e lo spessore del tuo telefono con la cover.'),
  keywords: [
    'supporto per telefono', 'supporto per il telefono', 'supporto telefono', 'supporto per cellulare', 'supporto per il cellulare',
    'supporto cellulare', 'supporto per smartphone', 'supporto smartphone', 'porta telefono', 'portatelefono', 'porta cellulare', 'portacellulare',
    'phone stand', 'phone holder', 'smartphone stand', 'smartphone holder', 'mobile stand',
  ],
  params: [
    { kind: 'number', id: 'phone', label: msg('Spessore del telefono con la cover'), unit: 'mm', default: 11, min: 6, max: 25, step: 0.5 },
    { kind: 'number', id: 'angle', label: msg('Inclinazione'), unit: '°', default: 65, min: 50, max: 80, step: 1 },
    { kind: 'number', id: 'width', label: msg('Larghezza'), unit: 'mm', default: 70, min: 40, max: 160, step: 1 },
  ],
  build(v, ctx) {
    const { filamentId, tol } = materialOf(ctx);
    const T = num(v, 'phone');
    const a = num(v, 'angle');
    const W = num(v, 'width');
    const rad = (a * Math.PI) / 180;
    const tilt = 90 - a;
    const slot = T / Math.sin(rad) + 2 * slipFit(tol);
    const yFront = -(slot + LIP.t);
    const yBack = BACK_L * Math.cos(rad) + 15;
    // Schienale: lastra che ruota attorno allo spigolo davanti in basso (y = 0, sopra la base).
    const back = (x: number, w: number) => box([w, BACK_T, BACK_L], [x, 0, BASE_H], [-tilt, 0, 0]);
    const rib = (x: number): ShapeNode => ({ op: 'hull', children: [back(x, RIB), box([RIB, yBack, BASE_H], [x, 0, 0])] });
    const notch = Math.min(14, W / 3);
    return {
      version: 1,
      name: t('Supporto per telefono a {deg}°', { deg: a }),
      description: t('Supporto da tavolo con l’incavo per il cavo di ricarica.'),
      intendedUse: { children: false, rests: true },
      parts: [
        {
          id: 'supporto',
          name: t('Supporto'),
          filamentId,
          shape: {
            op: 'difference',
            children: [
              { op: 'union', children: [box([W, yBack - yFront, BASE_H], [0, yFront, 0]), box([W, LIP.t, BASE_H + LIP.h], [0, yFront, 0]), back(0, W), rib(0), rib(W - RIB)] },
              box([notch, LIP.t + 2, LIP.h + 1], [W / 2 - notch / 2, yFront - 1, BASE_H]),
            ],
          },
        },
      ],
      joints: [],
      printPlan: { strategy: 'single', connection: 'none' },
    };
  },
};
