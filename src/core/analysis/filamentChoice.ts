/* Quali filamenti si possono dare a una parte: niente materiali che non si attaccano tra loro
   (es. PLA e PETG) su parti che si toccano e si stampano insieme. Zero token: regola in locale. */
import type { Design, Filament, PrinterSpec, UserSetup } from '../types';
import { bondsPoorly } from '../../data/guidelines';
import { t } from '../../i18n';

export interface FilamentChoice {
  filament: Filament;
  ok: boolean;
  /** Perché non si può scegliere (testo per l'utente). */
  reason?: string;
}

/** Parti che toccano `partId` e si stampano attaccate (`touching` viene dal calcolo della geometria, senza giunti). */
export function touchingParts(design: Design, touching: [string, string][], partId: string): string[] {
  if (design.printPlan.strategy === 'separate') return [];
  return touching.filter(([a, b]) => a === partId || b === partId).map(([a, b]) => (a === partId ? b : a));
}

export function filamentChoices(design: Design, touching: [string, string][], filaments: Filament[], partId: string): FilamentChoice[] {
  const neighbours = touchingParts(design, touching, partId);
  const matOf = (id: string) => filaments.find((f) => f.id === design.parts.find((p) => p.id === id)?.filamentId)?.material;
  const nameOf = (id: string) => design.parts.find((p) => p.id === id)?.name ?? id;
  return filaments.map((f) => {
    const bad = neighbours.filter((n) => {
      const m = matOf(n);
      return !!m && bondsPoorly(f.material, m);
    });
    if (!bad.length) return { filament: f, ok: true };
    const material = matOf(bad[0])!;
    const names = bad.map((n) => `“${nameOf(n)}”`).join(', ');
    return { filament: f, ok: false, reason: t('Tocca {names}, in {material}: {mine} e {material} non si attaccano tra loro.', { names, material, mine: f.material }) };
  });
}

/** Colori che la stampante stampa insieme sullo stesso piatto: gli slot del sistema multicolore, se l'utente lo ha, altrimenti 1. */
export function colorsPerPlate(printer: PrinterSpec, setup: Pick<UserSetup, 'hasMulti'>): number {
  return printer.multi && (setup.hasMulti || !printer.multi.optional) ? printer.multi.slots : 1;
}

/** Colori (filamenti diversi) stampati insieme in un piatto, secondo la strategia: con le parti separate ogni piatto ha un colore solo. */
export function colorsTogether(design: Design): number {
  if (design.printPlan.strategy === 'separate' || design.printPlan.strategy === 'layer-swap') return 1;
  return new Set(design.parts.map((p) => p.filamentId ?? '')).size;
}

/** Avviso se un piatto ha più colori di quelli che la stampante gestisce insieme (null se va bene). */
export function tooManyColors(design: Design, printer: PrinterSpec, setup: Pick<UserSetup, 'hasMulti'>): string | null {
  const k = colorsTogether(design);
  const max = colorsPerPlate(printer, setup);
  if (k <= max) return null;
  return max === 1
    ? t('Sullo stesso piatto ci sono {k} colori, ma la {printer} ne stampa uno alla volta: usa un colore solo, stampa le parti separate o il cambio colore a quota.', { k, printer: `${printer.brand} ${printer.model}` })
    : t('Sullo stesso piatto ci sono {k} colori, ma la {printer} ne stampa al massimo {max} insieme: riduci i colori o stampa le parti separate.', { k, max, printer: `${printer.brand} ${printer.model}` });
}
