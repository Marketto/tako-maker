import { describe, expect, it } from 'vitest';
import { checkNeedleNoseAccess, checkSupportExtraction, type NeedleNoseTool } from '../src/core/kinematics/tool-access';

const tool: NeedleNoseTool = {
  jawWidthMm: 3,
  jawThicknessMm: 1.5,
  jawOpeningMm: 8,
  neckWidthMm: 5,
  neckThicknessMm: 3,
  jawLengthMm: 18,
  neckLengthMm: 20,
  insertionLengthMm: 20,
};

describe('accesso pinza a becco (pre-screening AABB)', () => {
  it('rifiuta un corridoio ostruito', () => {
    const r = checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool,
      obstacles: [{ min: [-8,-8,-12], max: [8,8,-8] }],
    });
    expect(r.status).toBe('blocked');
  });

  it('segnala soltanto accesso libero, non estraibilità certificata', () => {
    const r = checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool, obstacles: [],
    });
    expect(r.status).toBe('reach-clear');
    if(r.status === 'reach-clear') {
      expect(r.note).toContain('non sono certificate');
      expect(r.samples).toBeGreaterThan(1);
    }
  });

  it('considera l’ingombro laterale dei becchi aperti in un passaggio stretto', () => {
    const r = checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool,
      obstacles: [
        { min: [-5.5,-3,-16], max: [-4.5,3,-12] },
        { min: [4.5,-3,-16], max: [5.5,3,-12] },
      ],
    });
    expect(r.status).toBe('blocked');
  });

  it('non dichiara libero un inserimento che supera il budget', () => {
    const r = checkNeedleNoseAccess({ target: [0,0,0], approach: [0,0,1], tool,
      obstacles: [], sampleStepMm: 0.1, maxSamples: 10 });
    expect(r.status).toBe('not-verified');
  });

  it('rifiuta ostacoli e vettori malformati senza lanciare eccezioni', () => {
    expect(checkNeedleNoseAccess({ target: [0,0] as never, approach: [0,0,1], tool, obstacles: [] }).status).toBe('invalid');
    expect(checkNeedleNoseAccess({ target: [0,0,0], approach: [0,0,1], tool, obstacles: null as never }).status).toBe('invalid');
    expect(checkSupportExtraction({ support: { min: [0,0,0], max: [1,1,1] }, approach: [0,0,1], extractionDistanceMm: 5, obstacles: null as never }).status).toBe('invalid');
  });

  it('rifiuta una direzione non unitaria e dimensioni non valide', () => {
    expect(checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,2], tool, obstacles: [],
    }).status).toBe('invalid');
    expect(checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool: {...tool, jawWidthMm: 0}, obstacles: [],
    }).status).toBe('invalid');
    expect(checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool: {...tool, neckLengthMm: 0}, obstacles: [],
    }).status).toBe('invalid');
  });

  it('verifica anche il collo della pinza, non soltanto le punte', () => {
    const r = checkNeedleNoseAccess({
      target: [0,0,0], approach: [0,0,1], tool,
      obstacles: [{ min: [-3,-3,-35], max: [3,3,-30] }],
    });
    expect(r.status).toBe('blocked');
  });
});


describe('pre-screening traiettoria di estrazione supporto', () => {
  const support = { min: [-1,-1,-1] as const, max: [1,1,1] as const };

  it('rileva un ostacolo lungo la traiettoria', () => {
    const r = checkSupportExtraction({
      support, approach: [0,0,1], extractionDistanceMm: 12,
      obstacles: [{ min: [-3,-3,-8], max: [3,3,-6] }],
    });
    expect(r.status).toBe('blocked');
  });

  it('restituisce solo un percorso AABB libero, senza certificare la presa', () => {
    const r = checkSupportExtraction({
      support, approach: [0,0,1], extractionDistanceMm: 12, obstacles: [],
    });
    expect(r.status).toBe('path-clear');
    if(r.status === 'path-clear') {
      expect(r.note).toContain('non sono verificati');
      expect(r.samples).toBeGreaterThan(1);
    }
  });

  it('non trasforma il superamento del budget in un esito positivo', () => {
    const r = checkSupportExtraction({
      support, approach: [0,0,1], extractionDistanceMm: 100,
      sampleStepMm: 0.1, maxSamples: 10, obstacles: [],
    });
    expect(r.status).toBe('not-verified');
  });

  it('rifiuta AABB e direzioni non validi', () => {
    expect(checkSupportExtraction({
      support, approach: [0,0,2], extractionDistanceMm: 10, obstacles: [],
    }).status).toBe('invalid');
    expect(checkSupportExtraction({
      support: { min: [2,0,0], max: [1,1,1] }, approach: [0,0,1],
      extractionDistanceMm: 10, obstacles: [],
    }).status).toBe('invalid');
  });
});
