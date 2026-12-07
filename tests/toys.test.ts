import { describe, expect, it } from 'vitest';
import { applyOps, DesignError, validateShape } from '../src/core/design/ops';
import { evaluateDesign, segmentsFor } from '../src/core/geometry/evaluate';
import { designSnapshot, encodePng, renderSheet } from '../src/core/render/snapshot';
import { analyze } from '../src/core/analysis';
import { catalogText } from '../src/data/catalog';
import { openaiAdapter } from '../src/agent/providers/openai';
import { geminiAdapter } from '../src/agent/providers/gemini';
import { KeyRouter } from '../src/agent/providers/keyRouter';
import { Budget, type KV } from '../src/agent/budget';
import { runAgent } from '../src/agent/runner';
import { SKILLS } from '../src/agent/skills';
import { LIMITS } from '../src/agent/config';
import type { ApiRequest } from '../src/agent/client';
import type { ToolEnv } from '../src/agent/tools';
import { apiReport } from '../src/connector/server';
import { designKey, memoryStore, type ConnectorState } from '../src/connector/state';
import { emptyDesign, type Design, type ShapeNode } from '../src/core/types';
import { manifold, printer, setup } from './fixtures';
import { connectorSession } from './connectorApp';
import { handleRpc } from '../src/connector/server';

const memKV = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

const toy = (shape: ShapeNode): Design => ({ ...emptyDesign('Giocattolo'), parts: [{ id: 'a', name: 'A', filamentId: 'f1', shape }] });

describe('forme morbide', () => {
  it('scale trasforma una sfera in un ellissoide', async () => {
    const r = evaluateDesign(await manifold(), toy({ op: 'sphere', r: 10, scale: [2, 1, 0.5] }));
    const { min, max } = r.parts[0].bbox;
    expect(max[0] - min[0]).toBeCloseTo(40, 0);
    expect(max[1] - min[1]).toBeCloseTo(20, 0);
    expect(max[2] - min[2]).toBeCloseTo(10, 0);
  });

  it('tube passa per i punti e si rastrema', async () => {
    const r = evaluateDesign(await manifold(), toy({ op: 'tube', points: [[0, 0, 5], [30, 0, 5], [30, 20, 5]], r: [5, 3, 1.5] }));
    expect(r.errors).toEqual([]);
    const { min, max } = r.parts[0].bbox;
    expect(min[0]).toBeCloseTo(-5, 0);
    expect(max[1]).toBeCloseTo(21.5, 0);
    // più sottile di un tubo a raggio costante
    const full = evaluateDesign(await manifold(), toy({ op: 'tube', points: [[0, 0, 5], [30, 0, 5], [30, 20, 5]], r: 5 }));
    expect(r.parts[0].volume).toBeLessThan(full.parts[0].volume * 0.7);
  });

  it('valida scale e tube', () => {
    expect(() => validateShape({ op: 'sphere', r: 5, scale: [1, 0, 1] })).toThrow(DesignError);
    expect(() => validateShape({ op: 'tube', points: [[0, 0, 0]], r: 2 })).toThrow(DesignError);
    expect(() => validateShape({ op: 'tube', points: [[0, 0, 0], [1, 1, 1]], r: [2] })).toThrow(DesignError);
    expect(validateShape({ op: 'tube', points: [[0, 0, 0], [10, 0, 0], [20, 5, 0]], r: 2, scale: 1.5 })).toBe(3);
    const d = applyOps(emptyDesign(), [{ op: 'add_part', part: { id: 'b', name: 'B', filamentId: 'f1', shape: { op: 'sphere', r: 8, scale: [1, 1, 1.4] } } }], new Set(['f1']));
    expect(d.parts).toHaveLength(1);
  });

  it('le forme tonde grandi non escono a faccette', () => {
    expect(segmentsFor(2)).toBe(32);
    expect(segmentsFor(22)).toBeGreaterThanOrEqual(80);
    expect(segmentsFor(200)).toBe(96);
  });

  it('il catalogo ha le regole dei giocattoli', () => {
    const txt = catalogText(['giocattoli']);
    expect(txt).toContain('Prima il gioco');
    expect(txt).toContain('32 mm');
  });
});

describe('istantanea del modello', () => {
  it('disegna 4 viste in un PNG', async () => {
    const r = evaluateDesign(await manifold(), toy({ op: 'sphere', r: 10 }));
    const s = renderSheet([{ positions: r.parts[0].mesh.positions, indices: r.parts[0].mesh.indices, color: '#ff0000' }]);
    expect([s.width, s.height]).toEqual([768, 768]);
    // il centro della prima vista è colorato (rosso ombreggiato), l'angolo è sfondo
    const at = (x: number, y: number) => Array.from(s.rgba.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 3));
    const c = at(192, 192);
    expect(c[0]).toBeGreaterThan(c[1] + 60);
    expect(at(5, 5)).toEqual([246, 244, 240]);
    const png = encodePng(s.width, s.height, s.rgba);
    expect(Array.from(png.subarray(0, 4))).toEqual([137, 80, 78, 71]);
    const b64 = designSnapshot(r.parts, setup.filaments);
    expect(b64 && b64.length).toBeGreaterThan(1000);
    expect(designSnapshot([], setup.filaments)).toBeNull();
  });
});

describe('controllo visivo nel ciclo agente', () => {
  const usage = { input_tokens: 100, output_tokens: 50 };
  const add = (id: string) => ({ type: 'tool_use', id, name: 'edit_design', input: { ops: [{ op: 'add_part', part: { id, name: id, filamentId: 'f1', shape: { op: 'sphere', r: 8, at: [0, 0, 8] } } }] } });

  it('manda l’immagine dopo edit_design, al massimo due volte per messaggio', async () => {
    const w = await manifold();
    let current = emptyDesign();
    const e: ToolEnv = {
      design: () => current,
      commit: (d) => void (current = d),
      setup,
      printer: printer('bambu-a1'),
      evaluate: async (d) => {
        const r = evaluateDesign(w, d);
        return { parts: r.parts, errors: r.errors };
      },
      analyze: (d, parts) => analyze(d, parts, setup, printer('bambu-a1'), new Set()),
      snapshot: (parts) => designSnapshot(parts, setup.filaments),
    };
    const seen: { messages: { content: unknown }[] }[] = [];
    const responses = [
      { id: '1', stop_reason: 'tool_use', usage, content: [add('p1')] },
      { id: '2', stop_reason: 'tool_use', usage, content: [add('p2')] },
      { id: '3', stop_reason: 'tool_use', usage, content: [add('p3')] },
      { id: '4', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'Fatto.' }] },
    ];
    const fetchFn = (async (_u: string, init: RequestInit) => {
      seen.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify(responses.shift()), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new KeyRouter(() => [{ id: 'k', provider: 'anthropic', label: 'T', key: 'x', enabled: true }], memKV(), new Budget(memKV(), 10), fetchFn);
    const out = await runAgent({ skill: SKILLS['crea-modello'], text: 'un polpo', history: [], env: e, client, economy: false, meshes: [] });
    expect(out.text).toBe('Fatto.');
    const last = seen[3].messages;
    const results = last.filter((m) => Array.isArray(m.content)).flatMap((m) => m.content as { type: string; content?: unknown }[]).filter((b) => b.type === 'tool_result');
    const withImage = results.filter((b) => Array.isArray(b.content));
    expect(withImage).toHaveLength(LIMITS.maxSnapshots);
    const parts = withImage[1].content as { type: string; text?: string; source?: { media_type: string } }[];
    expect(parts[0].text).toContain('ultima immagine');
    expect(parts[1].source?.media_type).toBe('image/png');
    expect(typeof results[2].content).toBe('string');
  });
});

describe('immagini con gli altri provider', () => {
  const req: ApiRequest = {
    tier: 'smart',
    max_tokens: 100,
    system: [{ type: 'text', text: 'x' }],
    messages: [
      { role: 'user', content: 'fai' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'edit_design', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: [{ type: 'text', text: 'OK' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] }] },
    ],
  };
  const key = (provider: 'openai' | 'gemini') => ({ id: provider, provider, label: provider, key: 'k', enabled: true });

  it('OpenAI: risultato in testo e immagine come messaggio dell’utente', () => {
    const b = JSON.parse(String(openaiAdapter.build(req, 'm', key('openai')).init.body));
    expect(b.input.slice(-2)).toEqual([
      { type: 'function_call_output', call_id: 'c1', output: 'OK' },
      { role: 'user', content: [{ type: 'input_image', image_url: 'data:image/png;base64,AAAA' }] },
    ]);
  });

  it('Gemini: immagine in linea dopo la risposta della funzione', () => {
    const b = JSON.parse(String(geminiAdapter.build(req, 'm', key('gemini')).init.body));
    const parts = b.contents[2].parts;
    expect(parts[0].functionResponse.response).toEqual({ result: 'OK' });
    expect(parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: 'AAAA' } });
  });
});

describe('controllo visivo nel connettore', () => {
  it('l’analisi può portare l’istantanea, solo in base64 valido', async () => {
    const store = memoryStore();
    const state: ConnectorState = { v: 1, updatedAt: 0, setup, printer: printer('bambu-a1'), design: emptyDesign('P'), answered: [], language: 'it', languageName: 'Italian', notes: [] };
    await store.put('ABCD-EFGH-JK', state, null);
    const deps = { store, appUrl: 'https://example.org/' };
    const key = designKey(state);
    await apiReport(deps, 'ABCD-EFGH-JK', { key, text: 'ok', questions: [], errors: [], image: 'iVBORw0KGgo=' });
    expect(store.data.get('ABCD-EFGH-JK')!.state.report?.image).toBe('iVBORw0KGgo=');
    await apiReport(deps, 'ABCD-EFGH-JK', { key, text: 'ok', questions: [], errors: [], image: '<script>' });
    expect(store.data.get('ABCD-EFGH-JK')!.state.report?.image).toBeUndefined();
  });

  it('dopo printopus_modifica la chat riceve testo e immagine', async () => {
    const code = 'ABCD-EFGH-JK';
    const state: ConnectorState = { v: 1, updatedAt: 0, setup, printer: printer('bambu-a1'), design: emptyDesign('P'), answered: [], language: 'it', languageName: 'Italian', notes: [] };
    const { deps } = await connectorSession(code, state, { snapshot: true });
    const r = (await handleRpc(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'printopus_modifica', arguments: { codice: code, ops: [{ op: 'add_part', part: { id: 'a', name: 'A', filamentId: 'f1', shape: { op: 'sphere', r: 10, at: [0, 0, 10] } } }] } } },
      deps,
    )) as { result: { content: { type: string; text?: string; mimeType?: string }[] } };
    expect(r.result.content.map((c) => c.type)).toEqual(['text', 'image']);
    expect(r.result.content[0].text).toContain('Immagine del modello');
    expect(r.result.content[1].mimeType).toBe('image/png');
  });
});
