import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { checkMotion } from '../src/core/kinematics/motion';
import { analyze } from '../src/core/analysis';
import { tolerancesByPart } from '../src/core/calibration/tolerances';
import { applyOps } from '../src/core/design/ops';
import { buildTemplate, defaultValues, matchTemplate, normalizeValues, paramVisible, templateById, TEMPLATES, type TemplateValues } from '../src/core/templates';
import { pickFilament } from '../src/core/templates/types';
import type { Design } from '../src/core/types';
import { orientInputFor } from '../src/core/plate';
import { manifold, printer, setup } from './fixtures';

const ctx = { filaments: setup.filaments, tolerances: setup.tolerances };

/** Tutte le combinazioni delle scelte con le misure predefinite. */
function variants(id: string): TemplateValues[] {
  const spec = templateById(id)!;
  let out: TemplateValues[] = [defaultValues(spec)];
  for (const p of spec.params) if (p.kind === 'choice') out = out.flatMap((v) => p.options.map((o) => ({ ...v, [p.id]: o.id })));
  return out;
}

async function evaluate(d: Design) {
  const w = await manifold();
  return evaluateDesign(w, d, {}, tolerancesByPart(d, setup), orientInputFor(d, setup, printer('bambu-a1')));
}

const size = (b: { min: number[]; max: number[] }) => [0, 1, 2].map((k) => b.max[k] - b.min[k]);

describe('modelli pronti', () => {
  for (const spec of TEMPLATES) {
    for (const values of variants(spec.id)) {
      it(`${spec.id} ${JSON.stringify(values)}: geometria valida, stampabile, ricostruibile con le operazioni`, async () => {
        const d = buildTemplate(spec, values, ctx);
        // Le stesse regole delle modifiche dell'AI: ricostruito con add_part non cambia.
        expect(() => applyOps({ ...d, parts: [], joints: [], samples: undefined, hardware: undefined }, d.parts.map((part) => ({ op: 'add_part' as const, part })), new Set(setup.filaments.map((f) => f.id)))).not.toThrow();
        const r = await evaluate(d);
        expect(r.errors).toEqual([]);
        expect(r.overlaps).toEqual([]);
        for (const p of r.parts) {
          expect(p.manifold).toBe(true);
          const s = size(p.bbox);
          expect(Math.min(...s)).toBeGreaterThan(0.9);
          expect(Math.max(...s)).toBeLessThan(250);
          expect(p.bbox.min[2]).toBeGreaterThan(-0.01);
        }
        // Appoggiati al piatto, senza parti sospese.
        for (const g of r.printStats.together) expect(g.floating).toBe(false);
        for (const s of Object.values(r.printStats.parts)) expect(s.floating).toBe(false);
        // Niente supporti per le forme disegnate qui (perno e nocche delle cerniere li genera l'app: si valutano a parte).
        const plain = d.joints.length ? { ...d, joints: [] } : d;
        const rp = plain === d ? r : await evaluate(plain);
        const report = analyze(plain, rp.parts, setup, printer('bambu-a1'), new Set(), { printStats: rp.printStats });
        expect(Object.values(report.printHints).filter((h) => h.supports)).toEqual([]);
        expect(rp.printStats.trapped ?? []).toEqual([]);
      });
    }
  }

  for (const spec of TEMPLATES) {
    it(`${spec.id}: misure minime e massime senza errori`, async () => {
      for (const end of ['min', 'max'] as const) {
        for (const base of variants(spec.id)) {
          const values = { ...base, ...Object.fromEntries(spec.params.flatMap((p) => (p.kind === 'number' ? [[p.id, p[end]]] : []))) };
          const r = await evaluate(buildTemplate(spec, values, ctx));
          expect(r.errors, `${end} ${JSON.stringify(values)}`).toEqual([]);
          expect(r.overlaps).toEqual([]);
        }
      }
    });
  }

  it('la scatola con cerniera si chiude senza urti e il coperchio non si sfila', async () => {
    const w = await manifold();
    const d = buildTemplate(templateById('scatola')!, { lid: 'hinge' }, ctx);
    const r = await evaluate(d);
    const m = checkMotion(w, d, r.parts, r.touching);
    expect(m.errors).toEqual([]);
    expect(m.hits).toEqual([]);
    expect(m.loose).toEqual([]);
    // Chiusa (180°) il coperchio copre la scatola.
    expect(m.joints[0].range[1]).toBeGreaterThanOrEqual(180);
  });

  it('le misure seguono i parametri', async () => {
    const box = await evaluate(buildTemplate(templateById('scatola')!, { w: 50, d: 40, h: 30, wall: 2, lid: 'press' }, ctx));
    expect(size(box.parts.find((p) => p.id === 'scatola')!.bbox).map(Math.round)).toEqual([54, 44, 32]);
    const sp = await evaluate(buildTemplate(templateById('distanziale')!, { outer: 20, inner: 8, h: 5 }, ctx));
    expect(size(sp.parts[0].bbox).map((n) => Math.round(n * 10) / 10)).toEqual([20, 20, 5]);
    const knob = await evaluate(buildTemplate(templateById('manopola')!, { diameter: 40, h: 20 }, ctx));
    expect(Math.round(size(knob.parts[0].bbox)[2])).toBe(20);
  });

  it('i fori e i giochi vengono dalle tolleranze calibrate', () => {
    const hole = (d: Design) => (((d.parts[0].shape as { children: { r: number }[] }).children[1]).r);
    const base = buildTemplate(templateById('distanziale')!, { inner: 6 }, ctx);
    const calibrated = buildTemplate(templateById('distanziale')!, { inner: 6 }, { ...ctx, tolerances: { PLA: { pinClearance: 0.5 } } });
    expect(hole(calibrated) - hole(base)).toBeCloseTo(0.15, 2);
  });

  it('gancio da anta: prova di misura e oggetto su cui calza; con le viti, viti da comprare', () => {
    const door = buildTemplate(templateById('gancio')!, { mount: 'door', door: 20 }, ctx);
    expect(door.samples?.length).toBe(1);
    expect(door.intendedUse.fitsOnto).toBeTruthy();
    const screws = buildTemplate(templateById('gancio')!, { mount: 'screws' }, ctx);
    expect(screws.hardware?.[0].qty).toBe(2);
    expect(screws.printPlan.orient?.['*']).toEqual([-1, 0, 0]);
  });

  it('valori fuori dai limiti o non validi', () => {
    const spec = templateById('distanziale')!;
    expect(normalizeValues(spec, { outer: 1000, inner: 'abc', h: '2,5' })).toEqual({ outer: 120, inner: 6, h: 2.5 });
    const hook = templateById('gancio')!;
    const door = hook.params.find((p) => p.id === 'door')!;
    expect(paramVisible(door, { mount: 'door' })).toBe(true);
    expect(paramVisible(door, { mount: 'screws' })).toBe(false);
  });

  it('sceglie il primo filamento rigido', () => {
    expect(pickFilament([{ id: 'a', material: 'TPU', colorName: 'Nero', hex: '#000000' }, { id: 'b', material: 'PLA', colorName: 'Rosso', hex: '#ff0000' }])?.id).toBe('b');
    expect(pickFilament(setup.filaments, ['PETG'])?.id).toBe('f3');
  });

  it('riconosce solo le richieste chiare', () => {
    const id = (s: string) => matchTemplate(s)?.id ?? null;
    expect(id('Una scatola con coperchio')).toBe('scatola');
    expect(id('box with lid for screws')).toBe('scatola');
    expect(id('mi serve un distanziale')).toBe('distanziale');
    expect(id('Manopola per il volume')).toBe('manopola');
    expect(id('supporto per il telefono da scrivania')).toBe('supporto-telefono');
    expect(id('phone stand')).toBe('supporto-telefono');
    expect(id('gancio per l’anta della cucina')).toBe('gancio');
    expect(id('wall hook')).toBe('gancio');
    // Ambigue, modifiche, ricerche, domande o forme particolari: decide l'assistente.
    expect(id('una scatola')).toBeNull();
    expect(id('un gancio')).toBeNull();
    expect(id('aggiungi una manopola sul lato')).toBeNull();
    expect(id('cerca una manopola')).toBeNull();
    expect(id('come stampo una manopola?')).toBeNull();
    expect(id('manopola a forma di gatto')).toBeNull();
    expect(id('scatola con coperchio e una manopola')).toBeNull();
    expect(id('un portatile giocattolo per una bambina di 4 anni')).toBeNull();
  });
});
