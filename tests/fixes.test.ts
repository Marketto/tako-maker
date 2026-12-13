import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { checkMotion } from '../src/core/kinematics/motion';
import { applyOps, type DesignOp } from '../src/core/design/ops';
import { analyze } from '../src/core/analysis';
import { bondFixes, colorDistance, colorFixes, mergeSimilarColors, motionFixes } from '../src/core/analysis/fixes';
import { tooManyColors } from '../src/core/analysis/filamentChoice';
import { emptyDesign, type Design, type Joint, type Question } from '../src/core/types';
import { manifold, printer, setup } from './fixtures';

const motionOf = async (d: Design) => {
  const w = await manifold();
  const r = evaluateDesign(w, d);
  expect(r.errors).toEqual([]);
  return { r, m: checkMotion(w, d, r.parts, r.touching) };
};
const opsOf = (q: Question | undefined, id: string): DesignOp[] => q!.options.find((o) => o.id === id)!.ops!;
const fil = new Set(setup.filaments.map((f) => f.id));

/** Scatola con coperchio su cerniera; `range` = movimento previsto. */
const box = (range: [number, number]): Design => ({
  ...emptyDesign('Scatola'),
  parts: [
    { id: 'scatola', name: 'Scatola', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'box', size: [40, 30, 20] }, { op: 'box', size: [36, 26, 20], at: [2, 2, 2] }] } },
    { id: 'coperchio', name: 'Coperchio', filamentId: 'f1', shape: { op: 'box', size: [40, 30, 3], at: [0, 0, 20.6] } },
  ],
  joints: [{ id: 'cerniera', type: 'hinge', partA: 'scatola', partB: 'coperchio', axis: 'x', origin: [20, 30, 21], length: 24, radius: 3.5, range, detent: { enabled: false } } as Joint],
});

/** Ruota sottile su un perno già montato: troppo corta per la testa, si sfila lungo l'asse. */
const wheel = (): Design => ({
  ...emptyDesign('Ruota'),
  parts: [
    { id: 'telaio', name: 'Telaio', filamentId: 'f1', shape: { op: 'box', size: [30, 10, 20] } },
    { id: 'ruota', name: 'Ruota', filamentId: 'f1', shape: { op: 'cylinder', r: 12, h: 2, rot: [-90, 0, 0], at: [15, 10.6, 10] } },
  ],
  joints: [{ id: 'asse', type: 'rotary', partA: 'telaio', partB: 'ruota', axis: 'y', origin: [15, 13, 10], radius: 3, print: 'in-place', detent: { enabled: false } }],
});

describe('correzioni con un tocco: movimenti', () => {
  it('un urto nel movimento previsto: limita il movimento alla parte libera e l’urto sparisce', async () => {
    const d = box([-90, 30]);
    const { m } = await motionOf(d);
    expect(m.hits.length).toBeGreaterThan(0);
    const q = motionFixes(d, m, new Set()).find((x) => x.key.startsWith('fix-range:cerniera'));
    expect(q).toBeDefined();
    expect(q!.options.map((o) => o.id)).toEqual(['limit', 'ai', 'keep']);
    const fixed = applyOps(d, opsOf(q, 'limit'), fil);
    const [lo, hi] = fixed.joints[0].range!;
    expect(lo).toBe(-90);
    expect(hi).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThan(30);
    const after = await motionOf(fixed);
    expect(after.m.hits).toEqual([]);
    expect(motionFixes(fixed, after.m, new Set())).toEqual([]);
    // Già risposta: non si ripropone.
    expect(motionFixes(d, m, new Set([q!.key])).some((x) => x.key === q!.key)).toBe(false);
  });

  it('un perno già montato che si sfila diventa a scatto (parti separate) e resta agganciato', async () => {
    const d = wheel();
    const { m } = await motionOf(d);
    expect(m.loose.map((l) => l.dir)).toEqual(['+y']);
    const q = motionFixes(d, m, new Set(), { separateFeasible: true }).find((x) => x.key.startsWith('fix-loose:asse'));
    expect(q!.options.map((o) => o.id)).toEqual(['snap', 'ai', 'keep']);
    const fixed = applyOps(d, opsOf(q, 'snap'), fil);
    expect(fixed.joints[0].print).toBe('snap');
    expect(fixed.printPlan.strategy).toBe('separate');
    const after = await motionOf(fixed);
    expect(after.m.loose).toEqual([]);
    // Senza parti separate possibili resta solo la richiesta all'assistente.
    const ask = motionFixes(d, m, new Set(), { separateFeasible: false })[0];
    expect(ask.options.map((o) => o.id)).toEqual(['ai', 'keep']);
    expect(ask.options[0].prompt).toContain('+y');
  });

  it('un cursore che si sfila o una parte bloccata: richiesta precisa all’assistente', () => {
    const d: Design = {
      ...emptyDesign('Cassetto'),
      parts: ['guida', 'cassetto'].map((id) => ({ id, name: id, filamentId: 'f1', shape: { op: 'box', size: [5, 5, 5] } })),
      joints: [{ id: 'corsa', type: 'slider', partA: 'guida', partB: 'cassetto', axis: 'y', origin: [0, 0, 0] }],
    };
    const qs = motionFixes(d, { joints: [{ id: 'corsa', unit: 'mm', range: [0, 0], stopMax: 'guida' }], hits: [], loose: [{ joint: 'corsa', part: 'cassetto', dir: '+y', values: {} }], errors: [], partial: false }, new Set());
    expect(qs.map((q) => q.key.split(':')[0])).toEqual(['fix-blocked', 'fix-loose']);
    for (const q of qs) {
      expect(q.options.map((o) => o.id)).toEqual(['ai', 'keep']);
      expect(q.options[0].action).toBe('ask_ai');
    }
    expect(qs[1].options[0].prompt).toContain('battuta di fine corsa');
  });
});

/** Pesce: corpo e bolla rossi, occhio bianco in PETG incassato nel corpo PLA. */
const fish = (strategy: Design['printPlan']['strategy'] = 'multicolor', eye = 'f3'): Design => ({
  ...emptyDesign('Pesce'),
  parts: [
    { id: 'corpo', name: 'Corpo', filamentId: 'f1', shape: { op: 'sphere', r: 15, at: [0, 0, 15] } },
    { id: 'occhio', name: 'Occhio', filamentId: eye, shape: { op: 'sphere', r: 3, at: [0, -14, 18] } },
    { id: 'bolla', name: 'Bolla', filamentId: 'f1', shape: { op: 'sphere', r: 4, at: [60, 0, 4] } },
  ],
  joints: [],
  printPlan: { strategy, connection: 'none' },
});

describe('correzioni con un tocco: materiali e colori', () => {
  it('PLA e PETG a contatto: la parte piccola prende il materiale della vicina, nel colore più simile', async () => {
    const d = fish();
    const r = evaluateDesign(await manifold(), d);
    const rep = analyze(d, r.parts, setup, printer('bambu-a1'), new Set(), { touching: r.touching });
    const q = rep.questions.find((x) => x.key.startsWith('bond:'));
    expect(q!.options.map((o) => o.id)).toEqual(['mat-occhio', 'mat-corpo', 'separate', 'keep']);
    // Bianco → il PLA più chiaro è il giallo, non il rosso.
    expect(opsOf(q, 'mat-occhio')).toEqual([{ op: 'update_part', id: 'occhio', filamentId: 'f2' }]);
    const fixed = applyOps(d, opsOf(q, 'mat-occhio'), fil);
    const after = analyze(fixed, evaluateDesign(await manifold(), fixed).parts, setup, printer('bambu-a1'), new Set(), { touching: r.touching });
    expect(after.questions.some((x) => x.key.startsWith('bond:'))).toBe(false);
    expect(after.warnings.some((w) => w.includes('aderiscono male'))).toBe(false);
    // Con le parti separate il problema non c'è.
    expect(bondFixes(fish('separate'), r.touching, setup.filaments, new Set())).toEqual([]);
  });

  it('troppi colori per la stampante: unisce i colori simili dello stesso materiale', async () => {
    const d = fish('multicolor', 'f2');
    const p = printer('bambu-a1');
    const noMulti = { ...setup, hasMulti: false };
    expect(tooManyColors(d, p, noMulti)).not.toBeNull();
    const r = evaluateDesign(await manifold(), d);
    const rep = analyze(d, r.parts, noMulti, p, new Set(), { touching: r.touching });
    const q = rep.questions.find((x) => x.key.startsWith('colors:'));
    expect(q!.options[0].id).toBe('merge');
    expect(q!.options.at(-1)!.id).toBe('keep');
    // Il giallo (una parte sola) diventa rosso.
    expect(opsOf(q, 'merge')).toEqual([{ op: 'update_part', id: 'occhio', filamentId: 'f1' }]);
    const fixed = applyOps(d, opsOf(q, 'merge'), fil);
    expect(tooManyColors(fixed, p, noMulti)).toBeNull();
    expect(colorFixes(fixed, noMulti, p, new Set())).toEqual([]);
  });

  it('non unisce materiali diversi', () => {
    expect(mergeSimilarColors(fish(), setup.filaments, 1)).toBeNull();
    expect(colorDistance('#ffffff', '#ffffff')).toBe(0);
    expect(colorDistance('#f4f4f0', '#f5cf2d')).toBeLessThan(colorDistance('#f4f4f0', '#d63a32'));
  });
});
