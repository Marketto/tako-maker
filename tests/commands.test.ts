import { describe, expect, it } from 'vitest';
import { findFilament, findPart, parseCommand } from '../src/core/commands/parse';
import { applyOps } from '../src/core/design/ops';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { emptyDesign, type Design, type Filament } from '../src/core/types';
import { manifold } from './fixtures';

const fil: Filament[] = [
  { id: 'f1', material: 'PLA', colorName: 'Bianco', hex: '#ffffff' },
  { id: 'f2', material: 'PLA', colorName: 'Rosso', hex: '#d63a32' },
  { id: 'f3', material: 'PLA', colorName: 'Rosso scuro', hex: '#a3162b' },
  { id: 'f4', material: 'PETG', colorName: 'Nero', hex: '#111111' },
  { id: 'f5', material: 'PLA', colorName: 'Verde oliva', hex: '#6b7a2a' },
] as Filament[];

const toy = (): Design => ({
  ...emptyDesign('Carretto'),
  parts: [
    { id: 'telaio', name: 'Telaio', filamentId: 'f1', shape: { op: 'box', size: [40, 20, 10] } },
    { id: 'ruota', name: 'Ruota anteriore', filamentId: 'f1', shape: { op: 'cylinder', r: 6, h: 4, rot: [90, 0, 0], at: [8, -2, 6] } },
    { id: 'bandiera', name: 'Bandierina', filamentId: 'f1', shape: { op: 'box', size: [2, 2, 20], at: [30, 9, 10] } },
  ],
  joints: [{ id: 'asse', type: 'rotary', partA: 'telaio', partB: 'ruota', axis: 'y', origin: [8, 0, 6], radius: 2 }],
});

const run = (text: string, d = toy()) => parseCommand(text, d, fil);

describe('comandi rapidi senza AI', () => {
  it('riconosce parti e colori in modo prudente', () => {
    const d = toy();
    expect(findPart('la ruota', d)).toBe('ruota');
    expect(findPart('ruota anteriore', d)).toBe('ruota');
    expect(findPart('la coda', d)).toBeNull();
    expect(findFilament('rossa', fil)?.id).toBe('f2');
    expect(findFilament('rosso scuro', fil)?.id).toBe('f3');
    expect(findFilament('red', fil)?.id).toBe('f2');
    expect(findFilament('nero', fil, 'PETG')?.id).toBe('f4');
    expect(findFilament('verde', fil)?.id).toBe('f5');
    expect(findFilament('blu', fil)).toBeNull();
  });

  it('colore di una parte o di tutto', () => {
    const r = run('Colora la ruota di rosso, per favore!');
    expect(r?.kind).toBe('ops');
    if (r?.kind !== 'ops') return;
    expect(r.ops).toEqual([{ op: 'update_part', id: 'ruota', filamentId: 'f2' }]);
    const all = run('fai tutto verde oliva');
    expect(all?.kind === 'ops' && all.ops.length).toBe(3);
    expect(run('make everything red')?.kind).toBe('ops');
    // colore che l'utente non ha: lo dice senza chiamare l'AI
    expect(run('colora la ruota di blu')).toEqual({ kind: 'refuse', reply: { key: 'noColor', vars: { color: 'blu' } } });
  });

  it('rinomina, elimina e annulla', () => {
    const r = run('rinomina la bandierina in Bandiera Pirata');
    expect(r?.kind === 'ops' && r.ops[0]).toEqual({ op: 'update_part', id: 'bandiera', name: 'Bandiera Pirata' });
    const m = run('chiama il modello Carretto del nonno');
    expect(m?.kind === 'ops' && m.ops[0]).toEqual({ op: 'set_meta', name: 'Carretto del nonno' });
    expect(run('togli la bandierina')?.kind).toBe('ops');
    expect(run('annulla')).toEqual({ kind: 'undo' });
  });

  it('scala tutto il modello, giunti compresi', async () => {
    const r = run('fallo più grande del 50%');
    expect(r?.kind).toBe('ops');
    if (r?.kind !== 'ops') return;
    const d = applyOps(toy(), r.ops, new Set(fil.map((f) => f.id)));
    expect(d.joints[0].origin).toEqual([12, 0, 9]);
    const e = evaluateDesign(await manifold(), d);
    expect(e.errors).toEqual([]);
    const tel = e.parts.find((p) => p.id === 'telaio')!.bbox;
    expect(tel.max[0] - tel.min[0]).toBeCloseTo(60, 1);
    const h = run('rendilo alto 6 cm');
    expect(h?.kind === 'ops' && h.reply.vars?.pct).toBe(200);
    expect(run('raddoppia')?.kind).toBe('ops');
  });

  it('ruota e sposta solo le parti senza giunti', async () => {
    const r = run('ruota la bandierina di 90°');
    expect(r?.kind).toBe('ops');
    const m = run('sposta la bandierina di 5 mm a sinistra');
    expect(m?.kind).toBe('ops');
    if (m?.kind !== 'ops') return;
    const d = applyOps(toy(), m.ops, new Set(fil.map((f) => f.id)));
    const e = evaluateDesign(await manifold(), d);
    expect(e.parts.find((p) => p.id === 'bandiera')!.bbox.min[0]).toBeCloseTo(25, 1);
    expect(run('sposta la ruota di 5 mm a destra')?.kind).toBe('refuse');
    expect(run('alza la bandierina di 2 mm')?.kind).toBe('ops');
  });

  it('le richieste vere restano all’assistente', () => {
    for (const t of ['fai una scatola rossa con coperchio', 'aggiungi un manico al telaio', 'rendi la ruota più robusta e colorala di rosso', 'togli 2 mm dall’altezza', 'come si stampa meglio?', 'colora la coda di rosso'])
      expect(run(t)).toBeNull();
  });
});
