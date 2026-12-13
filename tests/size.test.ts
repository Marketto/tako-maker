import { describe, expect, it } from 'vitest';
import { overallSize } from '../src/core/analysis/size';
import { analysisText } from '../src/agent/tools';
import { analyze } from '../src/core/analysis';
import { evaluateDesign } from '../src/core/geometry/evaluate';
import { emptyDesign, type Design } from '../src/core/types';
import { manifold, printer, setup } from './fixtures';

describe('misure dell’oggetto finito', () => {
  it('ingombro di tutte le parti montate', () => {
    expect(overallSize([])).toBeNull();
    const s = overallSize([
      { bbox: { min: [0, 0, 0], max: [40, 20, 10] } },
      { bbox: { min: [-5, 10, 8], max: [10, 30, 25] } },
    ])!;
    expect(s.size).toEqual([45, 30, 25]);
    expect(s.min).toEqual([-5, 0, 0]);
  });

  it('arrivano anche all’assistente', async () => {
    const d: Design = { ...emptyDesign('Cubo'), parts: [{ id: 'a', name: 'A', filamentId: 'f1', shape: { op: 'box', size: [30, 20, 10] } }] };
    const r = evaluateDesign(await manifold(), d);
    const txt = analysisText(d, r.parts, setup, analyze(d, r.parts, setup, printer('bambu-a1'), new Set()));
    expect(txt).toContain('Oggetto finito (montato): 30×20×10 mm');
  });
});
