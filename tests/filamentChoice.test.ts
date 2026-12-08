import { describe, expect, it } from 'vitest';
import { filamentChoices } from '../src/core/analysis/filamentChoice';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { emptyDesign, type Design } from '../src/core/types';
import { manifold, setup } from './fixtures';

const toy = (strategy: Design['printPlan']['strategy']): Design => ({
  ...emptyDesign('Pesce'),
  parts: [
    { id: 'corpo', name: 'Corpo', filamentId: 'f1', shape: { op: 'sphere', r: 15, at: [0, 0, 15] } },
    { id: 'occhio', name: 'Occhio', filamentId: 'f2', shape: { op: 'sphere', r: 3, at: [0, -14, 18] } },
    { id: 'bolla', name: 'Bolla', filamentId: 'f1', shape: { op: 'sphere', r: 4, at: [60, 0, 4] } },
  ],
  joints: [],
  printPlan: { strategy, connection: 'none' },
});

describe('scelta del colore di una parte', () => {
  it('spegne i materiali che non si attaccano alle parti che tocca, con il motivo', async () => {
    const d = toy('multicolor');
    const r = evaluateDesign(await manifold(), d);
    expect(r.touching).toEqual([['corpo', 'occhio']]);
    const c = filamentChoices(d, r.touching, setup.filaments, 'occhio');
    expect(c.map((x) => [x.filament.id, x.ok])).toEqual([['f1', true], ['f2', true], ['f3', false]]);
    expect(c[2].reason).toContain('“Corpo”');
    expect(c[2].reason).toContain('PLA');
    // una parte che non tocca niente può avere qualunque filamento
    expect(filamentChoices(d, r.touching, setup.filaments, 'bolla').every((x) => x.ok)).toBe(true);
  });

  it('con le parti separate ogni filamento va bene', async () => {
    const d = toy('separate');
    const r = evaluateDesign(await manifold(), d);
    expect(filamentChoices(d, r.touching, setup.filaments, 'occhio').every((x) => x.ok)).toBe(true);
  });
});
