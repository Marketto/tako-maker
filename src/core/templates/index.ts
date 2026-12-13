import type { Design } from '../types';
import { validateDesign } from '../design/ops';
import { boxTemplate } from './box';
import { hookTemplate } from './hook';
import { spacerTemplate } from './spacer';
import { phoneStandTemplate } from './phoneStand';
import { knobTemplate } from './knob';
import type { TemplateContext, TemplateParam, TemplateSpec, TemplateValues } from './types';

export type { TemplateContext, TemplateParam, TemplateSpec, TemplateValues } from './types';

/** Modelli pronti, nell'ordine in cui compaiono nella Home. Guida: docs/MODELLI-PRONTI.md */
export const TEMPLATES: TemplateSpec[] = [boxTemplate, hookTemplate, spacerTemplate, phoneStandTemplate, knobTemplate];

export function templateById(id: string): TemplateSpec | undefined {
  return TEMPLATES.find((s) => s.id === id);
}

/** Valori predefiniti di tutti i parametri. */
export function defaultValues(spec: TemplateSpec): TemplateValues {
  return Object.fromEntries(spec.params.map((p) => [p.id, p.default]));
}

/** Il parametro si mostra con queste scelte? (es. lo spessore dell'anta solo per il gancio da anta) */
export function paramVisible(p: TemplateParam, values: TemplateValues): boolean {
  return !p.when || values[p.when.param] === p.when.is;
}

/** Valori completi e nei limiti: numeri mancanti o non validi → predefinito, fuori dai limiti → al limite. */
export function normalizeValues(spec: TemplateSpec, values: TemplateValues): TemplateValues {
  const out: TemplateValues = {};
  for (const p of spec.params) {
    const v = values[p.id];
    if (p.kind === 'choice') out[p.id] = p.options.some((o) => o.id === v) ? String(v) : p.default;
    else {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
      out[p.id] = Number.isFinite(n) ? Math.min(p.max, Math.max(p.min, n)) : p.default;
    }
  }
  return out;
}

/** Costruisce il modello e lo valida con le stesse regole delle operazioni dell'AI. */
export function buildTemplate(spec: TemplateSpec, values: TemplateValues, ctx: TemplateContext): Design {
  const d = spec.build(normalizeValues(spec, values), ctx);
  validateDesign(d, new Set(ctx.filaments.map((f) => f.id)));
  return d;
}

/* ---------- Riconoscimento in chat ---------- */

/** Minuscole, senza accenti né punteggiatura, spazi singoli. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Parole che indicano una modifica, una ricerca, una domanda o una forma particolare: decide l'assistente. */
const REJECT = [
  'aggiungi', 'aggiungere', 'togli', 'rimuovi', 'sposta', 'cambia', 'modifica', 'metti', 'rendi', 'sostituisci', 'ingrandisci', 'rimpicciolisci',
  'cerca', 'cercami', 'trova', 'trovami', 'a forma di', 'come un', 'come una', 'ispirato', 'ispirata', 'personaggio', 'remix',
  'add', 'remove', 'move', 'change', 'modify', 'replace', 'make it', 'search', 'find', 'look for', 'shaped', 'like a', 'inspired',
];
/** Oltre questa lunghezza la richiesta contiene dettagli che un modello pronto non sa seguire. */
const MAX_WORDS = 14;

const has = (text: string, phrase: string) => ` ${text} `.includes(` ${normalizeText(phrase)} `);

/** Modello pronto chiaramente richiesto dal testo, altrimenti null (testi ambigui, modifiche, domande o più modelli). */
export function matchTemplate(text: string): TemplateSpec | null {
  if (text.includes('?')) return null;
  const n = normalizeText(text);
  if (!n || n.split(' ').length > MAX_WORDS) return null;
  if (REJECT.some((w) => has(n, w))) return null;
  const found = TEMPLATES.filter((s) => s.keywords.some((k) => has(n, k)));
  return found.length === 1 ? found[0] : null;
}
