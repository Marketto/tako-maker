import { describe, expect, it } from 'vitest';
import { applyOps, DesignError } from '../src/core/design/ops';
import { shapeBounds } from '../src/core/design/bounds';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { emptyDesign, type Design } from '../src/core/types';
import { manifold, printer, setup } from './fixtures';
import { withoutUserChoices } from '../src/agent/tools';
import { analyze } from '../src/core/analysis';

const body = (): Design => ({
  ...emptyDesign('Bruco'),
  intendedUse: { children: false, toy: true },
  parts: [
    { id: 'corpo', name: 'Corpo', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'sphere', r: 15, scale: [2, 3, 1.2], at: [0, 0, 6] }, { op: 'box', size: [100, 120, 20], at: [-50, -60, -20] }] } },
    { id: 'coda', name: 'Coda', filamentId: 'f1', shape: { op: 'sphere', r: 5, at: [0, 48, 8] } },
  ],
  joints: [{ id: 'perno_coda', type: 'rotary', partA: 'corpo', partB: 'coda', axis: 'z', origin: [0, 42, 4] }],
});

describe('ingombro stimato delle forme', () => {
  it('somma, interseca, scala e ruota', () => {
    const b = shapeBounds({ op: 'union', children: [{ op: 'box', size: [10, 20, 30] }, { op: 'sphere', r: 5, scale: [2, 1, 1], at: [0, 0, 40] }] })!;
    expect(b.min).toEqual([-10, -5, 0]);
    expect(b.max).toEqual([10, 20, 45]);
    const r = shapeBounds({ op: 'box', size: [10, 2, 2], rot: [0, 0, 90] })!;
    expect(r.max[1]).toBeCloseTo(10);
    expect(shapeBounds({ op: 'mesh', ref: 'x' })).toBeNull();
  });
});

describe('corpo snodato (flexi)', () => {
  it('taglia la parte in segmenti uniti da cerniere e sposta i giunti esistenti', () => {
    const d = applyOps(body(), [{ op: 'flexi', id: 'corpo', along: 'y', segments: 4 }]);
    expect(d.parts.map((p) => p.id)).toEqual(['corpo_1', 'corpo_2', 'corpo_3', 'corpo_4', 'coda']);
    expect(d.parts[1].name).toBe('Corpo 2');
    const snodi = d.joints.filter((j) => j.id.startsWith('corpo_snodo'));
    expect(snodi).toHaveLength(3);
    expect(snodi.every((j) => j.type === 'hinge' && j.axis === 'z' && j.fit)).toBe(true);
    expect(d.joints.find((j) => j.id === 'perno_coda')!.partA).toBe('corpo_4');
  });

  it('segmenti interi, mai a contatto, nocche dentro il corpo', async () => {
    const w = await manifold();
    const d = applyOps(body(), [{ op: 'flexi', id: 'corpo', along: 'y', segments: 3 }]);
    const r = evaluateDesign(w, d);
    expect(r.errors).toEqual([]);
    const m = (id: string) => {
      const p = r.parts.find((x) => x.id === id)!;
      return new w.Manifold(new w.Mesh({ numProp: 3, vertProperties: p.mesh.positions, triVerts: p.mesh.indices }));
    };
    for (const id of ['corpo_1', 'corpo_2', 'corpo_3']) expect(m(id).decompose().length).toBe(1);
    expect(m('corpo_1').minGap(m('corpo_2'), 2)).toBeGreaterThan(0.2);
    expect(m('corpo_2').minGap(m('corpo_3'), 2)).toBeGreaterThan(0.2);
    // nessuna nocca sporge: l'ingombro totale resta quello del corpo intero
    const whole = evaluateDesign(w, body()).parts.find((p) => p.id === 'corpo')!.bbox;
    const top = Math.max(...['corpo_1', 'corpo_2', 'corpo_3'].map((id) => r.parts.find((p) => p.id === id)!.bbox.max[2]));
    expect(top).toBeLessThanOrEqual(whole.max[2] + 0.01);
  });

  it('rifiuta segmenti troppo corti o parametri sbagliati', () => {
    expect(() => applyOps(body(), [{ op: 'flexi', id: 'corpo', along: 'y', segments: 12 }])).toThrow(/troppo corti/);
    expect(() => applyOps(body(), [{ op: 'flexi', id: 'corpo', along: 'y', segments: 1 }])).toThrow(DesignError);
    expect(() => applyOps(body(), [{ op: 'flexi', id: 'boh', along: 'y', segments: 3 }])).toThrow(/non trovata/);
  });

  it('una parte troppo sottile per lo snodo dà un errore chiaro', async () => {
    const thin: Design = { ...emptyDesign('Lastra'), intendedUse: { children: false, toy: true }, parts: [{ id: 'l', name: 'Lastra', filamentId: 'f1', shape: { op: 'box', size: [30, 60, 4] } }], joints: [] };
    const r = evaluateDesign(await manifold(), applyOps(thin, [{ op: 'flexi', id: 'l', along: 'y', segments: 3 }]));
    expect(r.errors.join(' ')).toMatch(/troppo bass/);
  });

  it('solo giocattoli e modellini', () => {
    const d = { ...body(), intendedUse: { children: false } };
    expect(() => applyOps(d, [{ op: 'flexi', id: 'corpo', along: 'y', segments: 3 }])).toThrow(/giocattoli e modellini/);
    expect(() => applyOps(d, [{ op: 'suggest_flexi', id: 'corpo', along: 'y', segments: 3 }])).toThrow(/toy/);
  });
});

describe('corpo snodato solo con la conferma dell’utente', () => {
  it('dall’assistente arriva come proposta; l’app chiede e applica solo il sì', async () => {
    const ai = withoutUserChoices({ op: 'flexi', id: 'corpo', along: 'y', segments: 3 });
    expect(ai.op).toBe('suggest_flexi');
    const d = applyOps(body(), [ai]);
    expect(d.parts.map((p) => p.id)).toEqual(['corpo', 'coda']);
    expect(d.flexiProposals).toHaveLength(1);
    const r = evaluateDesign(await manifold(), d);
    const q = analyze(d, r.parts, setup, printer('bambu-a1'), new Set()).questions.find((x) => x.key.startsWith('flexi:corpo'))!;
    expect(q.text).toContain('Corpo');
    const yes = applyOps(d, q.options.find((o) => o.id === 'yes')!.ops!);
    expect(yes.parts.map((p) => p.id)).toEqual(['corpo_1', 'corpo_2', 'corpo_3', 'coda']);
    expect(yes.flexiProposals ?? []).toHaveLength(0);
    const no = applyOps(d, q.options.find((o) => o.id === 'no')!.ops!);
    expect(no.parts.map((p) => p.id)).toEqual(['corpo', 'coda']);
    expect(no.flexiProposals).toBeUndefined();
  });

  it('niente domanda se non è un giocattolo', async () => {
    const d = { ...applyOps(body(), [{ op: 'suggest_flexi', id: 'corpo', along: 'y', segments: 3 }]), intendedUse: { children: false } };
    const r = evaluateDesign(await manifold(), d);
    expect(analyze(d, r.parts, setup, printer('bambu-a1'), new Set()).questions.some((x) => x.key.startsWith('flexi:'))).toBe(false);
  });
});
