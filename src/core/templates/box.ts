import type { Design, Part, ShapeNode, Vec3 } from '../types';
import { fmtNum, msg, t } from '../../i18n';
import { pressFit } from '../calibration/tolerances';
import { choice, clamp, materialOf, mm, num, type TemplateSpec } from './types';

const box = (size: Vec3, at: Vec3): ShapeNode => ({ op: 'box', size: size.map(mm) as Vec3, at: at.map(mm) as Vec3 });

/** Raggio delle nocche della cerniera (mm). */
const KNUCKLE_R = 4;

/**
 * Scatola con coperchio.
 * - `press`: coperchio a parte con un bordo che entra nella scatola (gioco `pressFit`), stampato capovolto accanto.
 * - `hinge`: cerniera stampata già montata. Scatola e coperchio sono disegnati aperti, distesi sul piatto
 *   uno dietro l'altra: l'asse sta a metà tra il bordo della scatola e la faccia alta del coperchio, così
 *   chiudendo (180°) il coperchio si appoggia sul bordo. Le orecchie delle nocche scendono fino al piatto (niente supporti).
 */
export const boxTemplate: TemplateSpec = {
  id: 'scatola',
  name: msg('Scatola con coperchio'),
  description: msg('Misure interne, coperchio a pressione o con cerniera stampata già montata.'),
  keywords: [
    'scatola con coperchio', 'scatola col coperchio', 'scatola con il coperchio', 'scatolina con coperchio', 'contenitore con coperchio',
    'scatola con coperchio a cerniera', 'scatola a cerniera', 'box with lid', 'box with a lid', 'lidded box', 'hinged box', 'box with hinged lid',
  ],
  params: [
    { kind: 'number', id: 'w', label: msg('Larghezza interna'), unit: 'mm', default: 80, min: 20, max: 200, step: 1 },
    { kind: 'number', id: 'd', label: msg('Profondità interna'), unit: 'mm', default: 60, min: 20, max: 200, step: 1 },
    { kind: 'number', id: 'h', label: msg('Altezza interna'), unit: 'mm', default: 40, min: 10, max: 150, step: 1 },
    { kind: 'number', id: 'wall', label: msg('Spessore delle pareti'), unit: 'mm', default: 2, min: 1.6, max: 4, step: 0.2 },
    { kind: 'choice', id: 'lid', label: msg('Coperchio'), default: 'press', options: [{ id: 'press', label: msg('A pressione') }, { id: 'hinge', label: msg('Con cerniera') }] },
  ],
  build(v, ctx) {
    const { filamentId, tol } = materialOf(ctx);
    const [W, D, H, w] = [num(v, 'w'), num(v, 'd'), num(v, 'h'), num(v, 'wall')];
    const Wo = W + 2 * w;
    const Do = D + 2 * w;
    const hb = H + w;
    const hinged = choice(v, 'lid') === 'hinge';
    // Incavo per le dita sul bordo davanti (solo a pressione: con la cerniera c'è la linguetta del coperchio).
    const notchR = mm(clamp(Math.min(H / 3, W / 4), 3, 8));
    const notch: ShapeNode = { op: 'cylinder', h: mm(w + 2), r: notchR, rot: [90, 0, 0], at: [mm(Wo / 2), mm(w + 1), mm(hb)] };
    const shell: ShapeNode[] = [box([Wo, Do, hb], [0, 0, 0]), box([W, D, H + 1], [w, w, w])];
    const name = t('Scatola {w}×{d}×{h} mm', { w: fmtNum(W, 1, 0), d: fmtNum(D, 1, 0), h: fmtNum(H, 1, 0) });

    if (!hinged) {
      const c = pressFit(tol);
      const lipH = clamp(H / 4, 3, 6);
      const lipT = clamp(w, 1.6, 2.4);
      const y0 = Do + 10;
      const lo: Vec3 = [W - 2 * c, D - 2 * c, lipH];
      const ch = 0.6; // smusso d'invito sul bordo del coperchio
      const lid: ShapeNode = {
        op: 'union',
        children: [
          box([Wo, Do, w], [0, y0, 0]),
          {
            op: 'difference',
            children: [
              { op: 'hull', children: [box([lo[0], lo[1], lipH - ch], [w + c, y0 + w + c, w]), box([lo[0] - 2 * ch, lo[1] - 2 * ch, ch], [w + c + ch, y0 + w + c + ch, w + lipH - ch])] },
              box([lo[0] - 2 * lipT, lo[1] - 2 * lipT, lipH + 1], [w + c + lipT, y0 + w + c + lipT, w]),
            ],
          },
        ],
      };
      return {
        version: 1,
        name,
        description: t('Scatola con coperchio a pressione, stampati separati: il coperchio si stampa capovolto.'),
        intendedUse: { children: false, rests: true },
        parts: [
          { id: 'scatola', name: t('Scatola'), filamentId, shape: { op: 'difference', children: [...shell, notch] } },
          { id: 'coperchio', name: t('Coperchio'), filamentId, shape: lid },
        ],
        joints: [],
        printPlan: { strategy: 'separate', connection: 'designed' },
      };
    }

    const g = tol.hingeGap;
    const R = KNUCKLE_R;
    const hl = w; // coperchio piatto
    const e = R + g + 0.4; // distanza dell'asse dalle pareti (gioco tra le orecchie e l'altra parte)
    const yA = Do + e;
    const yl = Do + 2 * e;
    const zA = (hb + hl) / 2;
    const L = clamp(Wo * 0.7, 20, 120);
    const seg = (L - 2 * g) / 3;
    const x0 = Wo / 2 - L / 2;
    // Orecchie della scatola sotto le nocche esterne, del coperchio sotto quella centrale (stessi tratti delle nocche).
    const earA = (x: number): ShapeNode => box([seg, yA + R - (Do - w / 2), zA], [x, Do - w / 2, 0]);
    const tab = clamp(Wo / 3, 12, 40);
    const lid: Part = {
      id: 'coperchio',
      name: t('Coperchio'),
      filamentId,
      shape: {
        op: 'union',
        children: [
          box([Wo, Do, hl], [0, yl, 0]),
          // Linguetta per aprire (da chiuso sporge davanti).
          box([tab, 5, hl], [Wo / 2 - tab / 2, yl + Do - 0.01, 0]),
          box([seg, yl - (yA - R), zA], [x0 + seg + g, yA - R, 0]),
          box([seg, yl + w - (yA - R), hl], [x0 + seg + g, yA - R, 0]),
        ],
      },
    };
    const design: Design = {
      version: 1,
      name,
      description: t('Scatola con coperchio a cerniera stampata già montata: si stampa aperta, poi si chiude ruotando il coperchio.'),
      intendedUse: { children: false, rests: true },
      parts: [
        { id: 'scatola', name: t('Scatola'), filamentId, shape: { op: 'union', children: [{ op: 'difference', children: shell }, earA(x0), earA(x0 + 2 * seg + 2 * g)] } },
        lid,
      ],
      joints: [{ id: 'cerniera', type: 'hinge', partA: 'scatola', partB: 'coperchio', axis: 'x', origin: [mm(Wo / 2), mm(yA), mm(zA)], length: mm(L), radius: R, range: [0, 180] }],
      printPlan: { strategy: 'single', connection: 'none' },
    };
    return design;
  },
};
