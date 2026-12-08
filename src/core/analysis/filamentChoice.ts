/* Quali filamenti si possono dare a una parte: niente materiali che non si attaccano tra loro
   (es. PLA e PETG) su parti che si toccano e si stampano insieme. Zero token: regola in locale. */
import type { Design, Filament } from '../types';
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
