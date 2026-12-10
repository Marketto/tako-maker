import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { analyze } from '../src/core/analysis';
import { applyOps } from '../src/core/design/ops';
import { emptyDesign, type Design } from '../src/core/types';
import { manifold, printer, setup } from './fixtures';

const orient = { bed: [256, 256, 256] as [number, number, number], overhangDeg: {}, bridgeMm: {} };

const run = async (d: Design) => {
  const r = evaluateDesign(await manifold(), d, {}, {}, orient);
  expect(r.errors).toEqual([]);
  return { r, a: analyze(d, r.parts, setup, printer('bambu-a1'), new Set(), { printStats: r.printStats }) };
};

/** Guscio chiuso con dentro una ruota su perno: caso generale di meccanismo racchiuso. */
const housing = (opening: 'closed' | 'bottom' | 'side' | 'corner', includeWheel = true): Design => ({
  ...emptyDesign('Guscio'),
  parts: [
    {
      id: 'guscio',
      name: 'Guscio',
      filamentId: 'f1',
      shape: { op: 'difference', children: [{ op: 'box', size: [40, 40, 34] }, { op: 'box', size: [30, 30, 24], at: opening === 'side' ? [5, -1, 5] : opening === 'corner' ? [5, -1, -1] : [5, 5, opening === 'bottom' ? -1 : 5] }] },
    },
    ...(includeWheel ? [{ id: 'ruota', name: 'Ruota', filamentId: 'f1', shape: { op: 'cylinder' as const, r: 9, h: 6, rot: [0, 90, 0] as [number, number, number], at: [17, 20, 17] as [number, number, number] } }] : []),
  ],
  joints: includeWheel ? [{ id: 'asse', type: 'rotary' as const, partA: 'guscio', partB: 'ruota', axis: 'x' as const, origin: [20, 20, 17] as [number, number, number], radius: 2 }] : [],
  printPlan: { strategy: 'single', connection: 'none' },
});

describe('supporti intrappolati', () => {
  it('una ruota chiusa nel suo guscio: avviso e domanda per stamparle separate', async () => {
    const { r, a } = await run(housing('closed'));
    const tr = r.printStats.trapped ?? [];
    const wheel = tr.find((x) => x.partIds.includes('ruota'));
    expect(wheel?.enclosedBy).toContain('guscio');
    // Il rilevatore a raggi è preliminare: l'azione proposta deve chiedere una verifica reale
    // di inserimento, apertura, presa e traiettoria della pinza prima di scegliere come dividere il modello.
    const prompt = a.questions.find((x) => x.key.startsWith('trapped:') && x.key.includes('ruota'))!.options.find((o) => o.id === 'split')!.prompt!;
    expect(prompt).toContain('pinza a becco');
    expect(prompt).toContain('traiettoria di estrazione');
    const q = a.questions.find((x) => x.key.startsWith('trapped:') && x.key.includes('ruota'))!;
    expect(q.text).toContain('«Ruota»');
    expect(q.text).toContain('«Guscio»');
    expect(q.text).toMatch(/non è dimostrata impossibile|non è possibile concludere/i);
    const sep = q.options.find((o) => o.id === 'separate')!;
    const d2 = applyOps(housing('closed'), sep.ops!);
    expect(d2.printPlan.strategy).toBe('separate');
    expect(d2.joints[0].print).toBe('snap');
    expect(q.options.find((o) => o.id === 'split')?.action).toBe('ask_ai');
  });

  it('una cavità aperta verso il piatto segnala i punti troppo stretti per la pinza', async () => {
    const { r } = await run(housing('bottom'));
    expect((r.printStats.trapped ?? []).some((x) => x.toolAccess.status === 'blocked')).toBe(true);
  });

  it('una cavità aperta lateralmente segnala i punti in cui il collo della pinza collide', async () => {
    const { r } = await run(housing('side'));
    expect((r.printStats.trapped ?? []).some((x) => x.toolAccess.status === 'blocked')).toBe(true);
  });

  it('una cavità angolare libera per i raggi può restare troppo stretta per il profilo pinza', async () => {
    const { r } = await run(housing('corner', false));
    expect((r.printStats.trapped ?? []).some((x) => x.toolAccess.status === 'blocked')).toBe(true);
  });

  it('un meccanismo può ostruire la traiettoria rettilinea anche con apertura sullo spigolo', async () => {
    const { r } = await run(housing('corner'));
    const tr = r.printStats.trapped ?? [];
    expect(tr.length).toBeGreaterThan(0);
    expect(tr.some((x) => x.enclosedBy.includes('guscio'))).toBe(true);
  });

  it('una parte cava chiusa: chiede di dividerla', async () => {
    const d: Design = {
      ...emptyDesign('Cubo cavo'),
      parts: [{ id: 'cubo', name: 'Cubo', filamentId: 'f1', shape: { op: 'difference', children: [{ op: 'box', size: [30, 30, 30] }, { op: 'box', size: [20, 20, 20], at: [5, 5, 5] }] } }],
      joints: [],
      printPlan: { strategy: 'single', connection: 'none' },
    };
    const { a } = await run(d);
    const q = a.questions.find((x) => x.key.startsWith('trapped:'))!;
    expect(q.text).toContain('zona interna a «Cubo»');
    expect(q.text).toContain('non è dimostrata impossibile');
    expect(q.options.map((o) => o.id)).toEqual(['split', 'keep']);
  });
});
