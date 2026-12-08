import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { checkMotion } from '../src/core/kinematics/motion';
import { buildChain, poseMatrices, apply, jointMatrix } from '../src/core/kinematics/chain';
import { applyOps } from '../src/core/design/ops';
import { emptyDesign, type Design, type Joint } from '../src/core/types';
import { manifold } from './fixtures';

const run = async (d: Design) => {
  const w = await manifold();
  const r = evaluateDesign(w, d);
  expect(r.errors).toEqual([]);
  return checkMotion(w, d, r.parts, r.touching);
};

/** Scatola aperta con coperchio su cerniera lungo il bordo posteriore. */
const box = (range?: [number, number]): Design => ({
  ...emptyDesign('Scatola'),
  parts: [
    { id: 'scatola', name: 'Scatola', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'box', size: [40, 30, 20] }, { op: 'box', size: [36, 26, 20], at: [2, 2, 2] }] } },
    { id: 'coperchio', name: 'Coperchio', filamentId: 'f1', shape: { op: 'box', size: [40, 30, 3], at: [0, 0, 20.6] } },
  ],
  joints: [{ id: 'cerniera', type: 'hinge', partA: 'scatola', partB: 'coperchio', axis: 'x', origin: [20, 30, 21], length: 24, radius: 3.5, ...(range ? { range } : {}) } as Joint],
});

describe('catena cinematica', () => {
  it('ruota attorno all’asse con la regola della mano destra', () => {
    const j: Joint = { id: 'j', type: 'rotary', partA: 'a', partB: 'b', axis: 'z', origin: [10, 0, 0] };
    const p = apply(jointMatrix(j, 90), [20, 0, 0]);
    expect(p[0]).toBeCloseTo(10);
    expect(p[1]).toBeCloseTo(10);
  });

  it('le parti appese si muovono con la madre; quelle attaccate senza giunto la seguono', () => {
    const d: Design = {
      ...emptyDesign('Braccio'),
      parts: ['base', 'braccio', 'mano', 'guanto'].map((id) => ({ id, name: id, filamentId: 'f1', shape: { op: 'box', size: [1, 1, 1] } })),
      joints: [
        { id: 'spalla', type: 'rotary', partA: 'base', partB: 'braccio', axis: 'z', origin: [0, 0, 0] },
        { id: 'polso', type: 'rotary', partA: 'braccio', partB: 'mano', axis: 'z', origin: [10, 0, 0] },
      ],
    };
    const chain = buildChain(d, [['mano', 'guanto']]);
    expect([...chain.moving.get('spalla')!].sort()).toEqual(['braccio', 'guanto', 'mano']);
    const m = poseMatrices(chain, { spalla: 90 });
    const tip = apply(m.get('guanto')!, [10, 0, 0]);
    expect(tip[0]).toBeCloseTo(0);
    expect(tip[1]).toBeCloseTo(10);
    expect(chain.errors).toEqual([]);
    const loop = buildChain({ ...d, joints: [...d.joints, { id: 'x', type: 'rotary', partA: 'mano', partB: 'braccio', axis: 'z', origin: [0, 0, 0] }] });
    expect(loop.errors[0].kind).toBe('two-joints');
  });
});

describe('controllo dei movimenti', () => {
  it('trova fin dove si apre il coperchio e cosa lo ferma', async () => {
    const m = await run(box());
    const j = m.joints[0];
    // Regola della mano destra attorno a +x: gli angoli negativi alzano il coperchio, quelli positivi lo spingono nella scatola.
    expect(j.range[1]).toBeLessThanOrEqual(8);
    expect(j.range[0]).toBeLessThan(-80);
    expect(j.stopMax).toBe('scatola');
    expect(m.loose).toEqual([]);
  });

  it('segnala un urto dentro il movimento previsto', async () => {
    const m = await run(box([-90, 30]));
    expect(m.hits.length).toBeGreaterThan(0);
    expect(m.hits[0].parts.sort()).toEqual(['coperchio', 'scatola']);
  });

  it('una ruota sul perno gira di 360° e resta agganciata', async () => {
    const d: Design = {
      ...emptyDesign('Ruota'),
      parts: [
        { id: 'telaio', name: 'Telaio', filamentId: 'f1', shape: { op: 'box', size: [30, 10, 20] } },
        { id: 'ruota', name: 'Ruota', filamentId: 'f1', shape: { op: 'cylinder', r: 12, h: 6, rot: [-90, 0, 0], at: [15, 10.6, 10] } },
      ],
      joints: [{ id: 'asse', type: 'rotary', partA: 'telaio', partB: 'ruota', axis: 'y', origin: [15, 13, 10], radius: 3 }],
    };
    const m = await run(d);
    expect(m.joints[0].full).toBe(true);
    expect(m.hits).toEqual([]);
  });

  it('un cursore senza battute si sfila', async () => {
    const d: Design = {
      ...emptyDesign('Cassetto'),
      parts: [
        { id: 'guida', name: 'Guida', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'box', size: [20, 40, 12] }, { op: 'box', size: [14, 42, 8], at: [3, -1, 2] }] } },
        { id: 'cassetto', name: 'Cassetto', filamentId: 'f1', shape: { op: 'box', size: [13, 30, 7], at: [3.5, 5, 2.5] } },
      ],
      joints: [{ id: 'corsa', type: 'slider', partA: 'guida', partB: 'cassetto', axis: 'y', origin: [10, 20, 6] }],
    };
    const m = await run(d);
    expect(m.loose.map((l) => l.part)).toEqual(['cassetto']);
  });

  it('un corpo snodato prova anche le combinazioni e non urta', async () => {
    const d = applyOps(
      {
        ...emptyDesign('Bruco'),
        intendedUse: { children: false, toy: true },
        parts: [{ id: 'corpo', name: 'Corpo', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'sphere', r: 15, scale: [1.6, 3.4, 1.1], at: [0, 0, 6] }, { op: 'box', size: [100, 120, 20], at: [-50, -60, -20] }] } }],
        joints: [],
      },
      [{ op: 'flexi', id: 'corpo', along: 'y', segments: 4 }],
    );
    const m = await run(d);
    expect(m.joints).toHaveLength(3);
    for (const j of m.joints) {
      expect(j.range[0]).toBeLessThan(-5);
      expect(j.range[1]).toBeGreaterThan(5);
    }
    expect(m.loose).toEqual([]);
  }, 60000);
});
