import type { Design, ShapeNode, Vec3 } from '../types';
import { fmtNum, msg, t } from '../../i18n';
import { passFit, slipFit } from '../calibration/tolerances';
import { choice, clamp, materialOf, mm, num, type TemplateSpec } from './types';

const box = (size: Vec3, at: Vec3): ShapeNode => ({ op: 'box', size: size.map(mm) as Vec3, at: at.map(mm) as Vec3 });

/** Spessore dei bracci del gancio e della piastra da avvitare (mm). */
const ARM = 4;
const PLATE = 5;
/** Vite a testa svasata: diametro del gambo e della testa, profondità della svasatura (mm). */
const SCREW = { d: 4, head: 8, sink: 2.2 };

/**
 * Gancio disegnato in posizione d'uso (profilo nel piano Y-Z, largo lungo X) e stampato
 * coricato su un fianco (`orient`): gli strati seguono il profilo e il gancio non si spacca sotto carico.
 * - `door`: si appende sopra un'anta o una mensola di spessore noto (gioco `slipFit`), con la prova di misura.
 * - `screws`: piastra con due fori svasati da avvitare al muro.
 */
export const hookTemplate: TemplateSpec = {
  id: 'gancio',
  name: msg('Gancio da parete o da anta'),
  description: msg('Da appendere sopra un’anta o da avvitare al muro.'),
  keywords: [
    'gancio da parete', 'gancio a parete', 'gancio per parete', 'gancio da muro', 'gancio per anta', 'gancio da anta', 'gancio per l anta',
    'gancio per porta', 'gancio per la porta', 'gancio da porta', 'gancio sopra la porta', 'gancio per armadio', 'gancio per mensola',
    'wall hook', 'door hook', 'over door hook', 'over the door hook', 'cabinet hook', 'cabinet door hook',
  ],
  params: [
    { kind: 'choice', id: 'mount', label: msg('Come si fissa'), default: 'door', options: [{ id: 'door', label: msg('Sopra un’anta') }, { id: 'screws', label: msg('Con le viti') }] },
    { kind: 'number', id: 'door', label: msg('Spessore dell’anta o della mensola'), unit: 'mm', default: 18, min: 5, max: 50, step: 0.5, when: { param: 'mount', is: 'door' } },
    { kind: 'number', id: 'depth', label: msg('Profondità del gancio'), unit: 'mm', default: 25, min: 10, max: 60, step: 1 },
    { kind: 'number', id: 'width', label: msg('Larghezza'), unit: 'mm', default: 20, min: 12, max: 60, step: 1 },
  ],
  build(v, ctx) {
    const { filamentId, tol } = materialOf(ctx, ['PETG']);
    const depth = num(v, 'depth');
    const W = num(v, 'width');
    const tip = clamp(depth * 0.5, 10, 20);
    const t0 = ARM;
    const base: Design = {
      version: 1,
      name: t('Gancio'),
      intendedUse: { children: false, rests: false },
      parts: [],
      joints: [],
      // Coricato sul fianco (x = 0 sul piatto).
      printPlan: { strategy: 'single', connection: 'none', orient: { '*': [-1, 0, 0] } },
    };
    // Uncino in basso: barra orizzontale e punta che risale, partendo da y = y0.
    const hookAt = (y0: number, z0: number): ShapeNode[] => [
      box([W, 2 * t0 + depth, t0], [0, y0, z0]),
      box([W, t0, tip], [0, y0 + t0 + depth, z0]),
    ];

    if (choice(v, 'mount') === 'screws') {
      const plateH = 55;
      const r = SCREW.d / 2 + passFit(tol);
      const rh = SCREW.head / 2 + passFit(tol);
      // Foro a goccia: il gancio si stampa coricato (+x in alto); la punta a 1,6 r dà un tetto a meno di 40°
      // dalla verticale, così il soffitto del foro si stampa senza supporti.
      const tip = (rr: number, h: number, z: number): ShapeNode => ({ op: 'box', size: [0.2, 0.2, mm(h)], at: [mm(1.6 * rr - 0.2), -0.1, mm(z)] });
      const hole = (z: number): ShapeNode => ({
        op: 'union',
        rot: [-90, 0, 0],
        at: [mm(W / 2), 0, z],
        children: [
          { op: 'hull', children: [{ op: 'cylinder', h: PLATE + 2, r: mm(r), at: [0, 0, -1] }, tip(r, PLATE + 2, -1)] },
          {
            op: 'hull',
            children: [
              { op: 'cylinder', h: SCREW.sink + 0.01, r: mm(r), r2: mm(rh), at: [0, 0, mm(PLATE - SCREW.sink)] },
              tip(r, 0.2, PLATE - SCREW.sink),
              tip(rh, 0.2, PLATE - 0.19),
            ],
          },
        ],
      });
      return {
        ...base,
        name: t('Gancio da avvitare'),
        description: t('Gancio con due fori svasati per viti da 4 mm, si stampa coricato su un fianco.'),
        parts: [
          {
            id: 'gancio',
            name: t('Gancio'),
            filamentId,
            shape: { op: 'difference', children: [{ op: 'union', children: [box([W, PLATE, plateH], [0, 0, 0]), ...hookAt(PLATE - t0, 0)] }, hole(plateH - 8), hole(plateH - 30)] },
          },
        ],
        hardware: [{ id: 'viti', name: t('Vite a testa svasata'), qty: 2, spec: t('Ø 4 mm'), purpose: t('fissare il gancio al muro') }],
      };
    }

    const T = num(v, 'door');
    const gap = T + 2 * slipFit(tol);
    const top = 3; // ponte sopra l'anta: sottile, perché l'anta deve ancora chiudersi
    const clip = 20;
    const leg = 45;
    // Origine: angolo dietro in basso; l'anta occupa y ∈ [t0, t0 + gap] sotto z = zTop.
    const zTop = leg;
    const shape: ShapeNode = {
      op: 'union',
      children: [
        box([W, 2 * t0 + gap, top], [0, 0, zTop]),
        box([W, t0, clip + top], [0, 0, zTop - clip]),
        box([W, t0, leg + top], [0, t0 + gap, 0]),
        ...hookAt(t0 + gap, 0),
      ],
    };
    return {
      ...base,
      name: t('Gancio per anta da {mm} mm', { mm: fmtNum(T, 1, 0) }),
      description: t('Gancio da appendere sopra un’anta o una mensola, si stampa coricato su un fianco.'),
      intendedUse: { ...base.intendedUse, fitsOnto: t('anta o mensola spessa {mm} mm', { mm: fmtNum(T, 1, 0) }) },
      parts: [{ id: 'gancio', name: t('Gancio'), filamentId, shape }],
      samples: [
        {
          id: 'aggancio',
          name: t('Fetta del gancio'),
          check: t('Infilala sull’anta: deve entrare senza forzare e non ballare.'),
          regions: [{ part: 'gancio', min: [-1, -1, mm(zTop - clip - 1)], max: [6, mm(2 * t0 + gap + 1), mm(zTop + top + 1)] }],
        },
      ],
    };
  },
};
