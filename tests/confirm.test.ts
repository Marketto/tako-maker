// R22: conferme con la finestra dell'app (SeaConfirm), mai confirm()/alert()/prompt() del browser.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createAsker } from '../src/ui/confirm';

describe('conferme dell\'app', () => {
  it('una domanda alla volta: risponde sì o no, le altre aspettano in fila', async () => {
    const a = createAsker();
    let cambi = 0;
    a.subscribe(() => cambi++);
    const p1 = a.ask({ title: 'Eliminare "A"?', yes: 'Elimina', danger: true });
    const p2 = a.ask({ title: 'Scollegare?', yes: 'Scollega' });
    expect(a.current()?.title).toBe('Eliminare "A"?');
    expect(a.current()?.danger).toBe(true);
    a.answer(false);
    await expect(p1).resolves.toBe(false);
    expect(a.current()?.title).toBe('Scollegare?');
    a.answer(true);
    await expect(p2).resolves.toBe(true);
    expect(a.current()).toBeNull();
    a.answer(true); // senza domande aperte non succede niente
    expect(cambi).toBe(3);
  });

  it('nessuna finestra del browser nel codice dell\'app', () => {
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.(tsx?|jsx?)$/.test(f) ? [join(d, f)] : []));
    const trovati: string[] = [];
    for (const f of files('src')) readFileSync(f, 'utf8').split('\n').forEach((riga, i) => {
      const r = riga.replace(/\/\/.*$/, '');
      if (/^\s*(\*|\/\*)/.test(riga) || /^\s*(alert|confirm|prompt)\s*\([^)]*\)\s*(:|\{)/.test(r)) return; // commenti, tipi e metodi
      if (/(^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/.test(r)) trovati.push(`${f}:${i + 1}`);
    });
    expect(trovati, 'usa askConfirm di src/ui/confirm.ts').toEqual([]);
  });
});
