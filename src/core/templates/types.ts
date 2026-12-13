import type { Design, Filament, Tolerances, UserSetup } from '../types';
import { tolerancesFor } from '../calibration/tolerances';

/* Modelli pronti: generatori parametrici che restituiscono un Design valido,
   calcolati dal codice con poche misure (zero token). L'AI serve solo per i ritocchi. */

export interface NumberParam {
  kind: 'number';
  id: string;
  /** Etichetta (frase italiana marcata con msg, tradotta nell'interfaccia). */
  label: string;
  unit: 'mm' | '°' | '';
  default: number;
  min: number;
  max: number;
  step: number;
  /** Mostrato solo se la scelta `param` vale `is`. */
  when?: { param: string; is: string };
}

export interface ChoiceParam {
  kind: 'choice';
  id: string;
  label: string;
  options: { id: string; label: string }[];
  default: string;
  when?: { param: string; is: string };
}

export type TemplateParam = NumberParam | ChoiceParam;
export type TemplateValues = Record<string, number | string>;

export interface TemplateContext {
  filaments: Filament[];
  /** Tolleranze calibrate dall'utente (per materiale). */
  tolerances?: UserSetup['tolerances'];
}

export interface TemplateSpec {
  id: string;
  /** Nome e descrizione brevi (msg: tradotti nell'interfaccia). */
  name: string;
  description: string;
  /** Frasi (italiano e inglese, minuscole, senza accenti) che riconoscono la richiesta in chat. */
  keywords: string[];
  params: TemplateParam[];
  build(values: TemplateValues, ctx: TemplateContext): Design;
}

/** Materiali rigidi in ordine di preferenza (il TPU è morbido: solo se non c'è altro). */
const RIGID = ['PLA', 'PETG', 'ABS', 'ASA', 'PA', 'PC'];

/** Primo filamento adatto: il primo rigido dell'utente, preferendo i materiali in `prefer`. */
export function pickFilament(filaments: Filament[], prefer: string[] = []): Filament | undefined {
  for (const m of prefer) {
    const f = filaments.find((x) => x.material === m);
    if (f) return f;
  }
  return filaments.find((x) => RIGID.includes(x.material)) ?? filaments[0];
}

/** Filamento scelto e tolleranze effettive del suo materiale. */
export function materialOf(ctx: TemplateContext, prefer?: string[]): { filamentId?: string; tol: Tolerances } {
  const f = pickFilament(ctx.filaments, prefer);
  return { filamentId: f?.id, tol: tolerancesFor(f?.material ?? 'PLA', { tolerances: ctx.tolerances }) };
}

export const num = (v: TemplateValues, id: string): number => Number(v[id]);
export const choice = (v: TemplateValues, id: string): string => String(v[id]);
/** Arrotonda al centesimo di millimetro: JSON più leggibile per l'AI. */
export const mm = (n: number): number => Math.round(n * 100) / 100;
export const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
