import { describe, expect, it } from 'vitest';
import { checkNeedleNoseAccess, checkNeedleNoseGripFit, checkNeedleNoseMeshAccess, checkSupportExtraction, checkMeshSupportExtraction, type NeedleNoseTool, type TriangleMesh } from '../src/core/kinematics/tool-access';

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


function boxMesh(min: [number,number,number], max: [number,number,number]): TriangleMesh {
  const [x0,y0,z0]=min,[x1,y1,z1]=max;
  return {
    positions: new Float32Array([
      x0,y0,z0, x1,y0,z0, x1,y1,z0, x0,y1,z0,
      x0,y0,z1, x1,y0,z1, x1,y1,z1, x0,y1,z1,
    ]),
    indices: new Uint32Array([
      0,2,1, 0,3,2, 4,5,6, 4,6,7,
      0,1,5, 0,5,4, 1,2,6, 1,6,5,
      2,3,7, 2,7,6, 3,0,4, 3,4,7,
    ]),
  };
}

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



describe('accesso pinza a becco su mesh triangolari', () => {
  it('rifiuta una profondità di inserimento maggiore della lunghezza fisica della pinza', () => {
    const result = checkNeedleNoseMeshAccess({
      target: [0, 0, 0],
      approach: [0, 0, 1],
      tool: { ...tool, insertionLengthMm: tool.jawLengthMm + tool.neckLengthMm + 1 },
      obstacles: [boxMesh([-10, -10, -10], [-9, -9, -9])],
    });
    expect(result.status).toBe('invalid');
  });


  it('rileva la collisione dei becchi o del collo con triangoli reali', () => {
    const r=checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,
      obstacles:[boxMesh([-10,-10,-12],[10,10,-8])],
    });
    expect(r.status).toBe('blocked');
  });

  it('verifica un passaggio ampio delimitato da pareti mesh reali', () => {
    const r=checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,
      obstacles:[
        boxMesh([-20,-12,-30],[-12,12,0]),
        boxMesh([12,-12,-30],[20,12,0]),
      ],
    });
    expect(r.status).toBe('reach-clear');
  });

  it('lascia passare la pinza quando la mesh è fuori dal corridoio', () => {
    const r=checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,
      obstacles:[boxMesh([30,30,-12],[40,40,-8])],
    });
    expect(r.status).toBe('reach-clear');
    if(r.status==='reach-clear') expect(r.note).toContain('triangoli mesh');
  });

  it('consente di ruotare la pinza attorno all’asse di inserimento per sfruttare un corridoio orientato', () => {
    const walls = [
      boxMesh([-6,-30,-30],[-5,30,0]),
      boxMesh([5,-30,-30],[6,30,0]),
    ];
    expect(checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:walls,
    }).status).toBe('blocked');
    expect(checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:walls,rollRadians:Math.PI/2,
    }).status).toBe('reach-clear');
  });

  it('rifiuta una rotazione della pinza non finita', () => {
    expect(checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:[],rollRadians:NaN,
    }).status).toBe('invalid');
  });

  it('applica la stessa rotazione anche al pre-screening AABB', () => {
    const walls = [
      { min: [-6,-30,-30] as const, max: [-5,30,0] as const },
      { min: [5,-30,-30] as const, max: [6,30,0] as const },
    ];
    expect(checkNeedleNoseAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:walls,
    }).status).toBe('blocked');
    expect(checkNeedleNoseAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:walls,rollRadians:Math.PI/2,
    }).status).toBe('reach-clear');
  });

  it('non promuove mesh malformate o budget insufficiente a esito libero', () => {
    expect(checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,
      obstacles:[{positions:new Float32Array([0,0,0]),indices:new Uint32Array([0,1,2])}],
    }).status).toBe('invalid');
    expect(checkNeedleNoseMeshAccess({
      target:[0,0,0],approach:[0,0,1],tool,obstacles:[],
      sampleStepMm:0.1,maxSamples:10,
    }).status).toBe('not-verified');
  });
});

describe('compatibilità dimensionale della presa con pinza a becco', () => {
  it('accetta un supporto che rientra nell’apertura utile', () => {
    const r = checkNeedleNoseGripFit({ tool, supportDiameterMm: 2, clearanceMm: 0.2, minJawOpeningMm: 1 });
    expect(r.status).toBe('grip-fit');
    if (r.status === 'grip-fit') expect(r.note).toContain('non sono verificati');
  });

  it('rifiuta un supporto più largo dell’apertura massima', () => {
    expect(checkNeedleNoseGripFit({ tool, supportDiameterMm: 9 }).status).toBe('blocked');
  });

  it('rifiuta un supporto sotto la minima apertura configurata', () => {
    expect(checkNeedleNoseGripFit({ tool, supportDiameterMm: 0.4, minJawOpeningMm: 0.5 }).status).toBe('blocked');
  });

  it('rifiuta misure non valide', () => {
    expect(checkNeedleNoseGripFit({ tool, supportDiameterMm: 0 }).status).toBe('invalid');
    expect(checkNeedleNoseGripFit({ tool, supportDiameterMm: 2, clearanceMm: -1 }).status).toBe('invalid');
  });
});

describe('estrazione supporto con mesh triangolari', () => {
  it('rileva una parete che intercetta la traslazione rigida del supporto', () => {
    const result = checkMeshSupportExtraction({
      support: boxMesh([0, 0, 0], [1, 1, 1]),
      obstacles: [boxMesh([-2, 0, 0], [-1, 1, 1])],
      approach: [1, 0, 0],
      extractionDistanceMm: 2,
      sampleStepMm: 1,
      clearanceMm: 0.1,
    });
    expect(result.status).toBe('blocked');
    if (result.status === 'blocked') {
      expect(result.atMm).toBe(1);
      expect(result.obstacleIndex).toBe(0);
      expect(result.testedTriangleQueries).toBeGreaterThan(0);
    }
  });

  it('restituisce path-clear solo per una traslazione mesh libera e già staccata', () => {
    const result = checkMeshSupportExtraction({
      support: boxMesh([0, 0, 0], [1, 1, 1]),
      obstacles: [boxMesh([-10, -10, -10], [-9, -9, -9])],
      approach: [1, 0, 0],
      extractionDistanceMm: 3,
      sampleStepMm: 1,
    });
    expect(result.status).toBe('path-clear');
    if (result.status === 'path-clear') {
      expect(result.samples).toBe(4);
      expect(result.note).toContain('già staccato');
    }
  });

  it('non dichiara libero un percorso che supera il budget di campioni o query AABB', () => {
    const support = boxMesh([0, 0, 0], [1, 1, 1]);
    const obstacles = [boxMesh([-10, -10, -10], [-9, -9, -9])];
    expect(checkMeshSupportExtraction({
      support, obstacles, approach: [1, 0, 0], extractionDistanceMm: 10,
      sampleStepMm: 1, maxSamples: 2,
    }).status).toBe('not-verified');
    expect(checkMeshSupportExtraction({
      support, obstacles, approach: [1, 0, 0], extractionDistanceMm: 1,
      sampleStepMm: 1, maxTriangleQueries: 1,
    }).status).toBe('not-verified');
  });

  it('rifiuta mesh, vettori e distanze malformati', () => {
    expect(checkMeshSupportExtraction({
      support: { positions: [], indices: [] }, obstacles: [],
      approach: [1, 0, 0], extractionDistanceMm: 1,
    }).status).toBe('invalid');
    expect(checkMeshSupportExtraction({
      support: boxMesh([0, 0, 0], [1, 1, 1]), obstacles: [],
      approach: [2, 0, 0], extractionDistanceMm: 1,
    }).status).toBe('invalid');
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
