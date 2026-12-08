import { describe, expect, it } from 'vitest';
import { BODY, FACES } from '../src/ui/mascot/sprites';
import { PHRASES, pickPhrase } from '../src/ui/mascot/phrases';

describe('Takotta', () => {
  it('ha un viso per ogni umore e il segnaposto nel corpo', () => {
    expect(BODY).toContain('<!--FACE-->');
    expect(Object.keys(FACES).sort()).toEqual(['concentrata', 'confusa', 'dorme', 'felice', 'innamorata', 'normale', 'pensierosa', 'stupita', 'triste']);
  });
  it('ogni id compare una sola volta (altrimenti un tentacolo copia il disegno di un altro)', () => {
    for (const face of Object.values(FACES)) {
      const ids = [...(BODY + face).matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it('ha otto tentacoli', () => {
    expect(BODY.match(/class="tent"/g)).toHaveLength(8);
  });
  it('gli occhi aperti hanno lo sguardo che segue il dito', () => {
    expect(FACES.normale).toContain('class="look"');
  });
  it('gli id interni sono tutti con il prefisso sostituibile', () => {
    const ids = [...(BODY + Object.values(FACES).join('')).matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(5);
    expect(ids.every((id) => id.startsWith('__UID__-'))).toBe(true);
  });
  it('le punte dei tentacoli usano i colori dei filamenti', () => {
    expect(BODY).toMatch(/var\(--tip\d,/);
  });
});

describe('frasi di incitamento', () => {
  it('non ripete la stessa frase due volte di fila', () => {
    let prev = '';
    for (let i = 0; i < 30; i++) {
      const p = pickPhrase('modifica');
      expect(p).not.toBe(prev);
      expect(PHRASES.modifica).toContain(p);
      prev = p;
    }
  });
});

describe('gesti con Takotta', () => {
  it('lo sguardo va verso il dito, poco se è vicino, mai oltre il massimo', async () => {
    const { gazeOffset, MAX_LOOK } = await import('../src/ui/mascot/gestures');
    expect(gazeOffset(100, 100, 100, 100)).toEqual({ x: 0, y: 0 });
    const far = gazeOffset(1000, 0, 0, 0);
    expect(far.x).toBeCloseTo(MAX_LOOK);
    expect(gazeOffset(40, 0, 0, 0).x).toBeLessThan(far.x);
    expect(Math.abs(gazeOffset(0, -1000, 0, 0).y)).toBeLessThanOrEqual(MAX_LOOK);
  });
  it('distingue tocco, carezza e abbraccio', async () => {
    const { classifyPress } = await import('../src/ui/mascot/gestures');
    expect(classifyPress(120, 2)).toBe('tap');
    expect(classifyPress(300, 120)).toBe('pet');
    expect(classifyPress(900, 4)).toBe('hug');
    expect(classifyPress(900, 30)).toBe('tap');
  });
});
