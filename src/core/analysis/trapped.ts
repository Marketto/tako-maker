/* Supporti intrappolati in zone chiuse: avviso e domanda con le soluzioni (zero token per «parti separate»). */
import type { Design, Question, QuestionOption } from '../types';
import type { DesignOp } from '../design/ops';
import type { TrappedSupport } from '../geometry/trapped';
import { pairKey } from '../design/links';
import { fmtNum, t } from '../../i18n';

export function trappedAdvice(d: Design, trapped: TrappedSupport[] | undefined, answered: Set<string>): { warnings: string[]; questions: Question[] } {
  const warnings: string[] = [];
  const questions: Question[] = [];
  const name = (ids: string[]) => ids.map((id) => `«${d.parts.find((p) => p.id === id)?.name ?? id}»`).join(', ');
  for (const tr of trapped ?? []) {
    const self = tr.enclosedBy.every((id) => tr.partIds.includes(id));
    const area = fmtNum(tr.area, 0);
    const one = tr.partIds.length === 1;
    const parts = name(tr.partIds);
    const inside = name(tr.enclosedBy);
    const text = self
      ? one
        ? t('{parts} presenta sporgenze con supporti in una zona che l’analisi dei raggi considera chiusa al suo interno. La verifica non simula l’ingresso e la manovra di una pinza a becco: controlla l’accessibilità prima di stampare.', { parts })
        : t('{parts} presentano sporgenze con supporti in una zona che l’analisi dei raggi considera chiusa al loro interno. La verifica non simula l’ingresso e la manovra di una pinza a becco: controlla l’accessibilità prima di stampare.', { parts })
      : one
        ? t('{parts} presenta sporgenze con supporti in una zona che l’analisi dei raggi considera chiusa dentro {inside}. La verifica non simula l’ingresso e la manovra di una pinza a becco: controlla l’accessibilità prima di stampare.', { parts, inside })
        : t('{parts} presentano sporgenze con supporti in una zona che l’analisi dei raggi considera chiusa dentro {inside}. La verifica non simula l’ingresso e la manovra di una pinza a becco: controlla l’accessibilità prima di stampare.', { parts, inside });
    warnings.push(text);
    const key = `trapped:${d.printPlan.strategy}:${[...tr.partIds].sort().join(',')}`;
    if (answered.has(key)) continue;
    const options: QuestionOption[] = [];
    // Stampare separate le parti già distinte: possibile se non le unisce una cerniera stampata già montata.
    const ids = new Set([...tr.partIds, ...tr.enclosedBy]);
    const links = d.joints.filter((j) => ids.has(j.partA) && ids.has(j.partB));
    const hinged = links.some((j) => j.type === 'hinge');
    if (!self && d.printPlan.strategy !== 'separate' && !hinged) {
      const ops: DesignOp[] = [
        ...d.joints.filter((j) => j.type === 'rotary' && j.print !== 'snap').map((j) => ({ op: 'update_joint' as const, id: j.id, patch: { print: 'snap' as const } })),
        { op: 'set_plan', strategy: 'separate' },
      ];
      options.push({ id: 'separate', label: t('Sì, stampa le parti separate e montale'), hint: t('i perni diventano a scatto, da montare a mano'), ops });
    }
    const pairs = [...new Set(links.map((j) => pairKey(j.partA, j.partB)))].length;
    options.push({
      id: 'split',
      label: t('Chiedi all’assistente come dividere il modello'),
      action: 'ask_ai',
      prompt: self
        ? `${name(tr.partIds)} ha supporti potenzialmente difficili da rimuovere in una zona che l’analisi considera chiusa al suo interno (circa ${area} mm²). Prima verifica se una pinza a becco può entrare, aprirsi, afferrare il supporto e sfilarlo; se non è possibile, dividilo in parti da stampare separate e da montare (perni o incastri), così ogni pezzo si stampa con le zone interne accessibili e senza supporti da togliere.`
        : `${name(tr.partIds)} ha supporti potenzialmente difficili da rimuovere dentro ${name(tr.enclosedBy)} (circa ${area} mm²${pairs ? ', con parti mobili che li uniscono' : ''}). Prima verifica l’accesso con una pinza a becco, compresi inserimento, apertura dei becchi, presa e traiettoria di estrazione; se non è praticabile, dividi il modello in parti da stampare separate e da montare (perni a scatto, incastri o un guscio in due metà), così nessun supporto resta chiuso dentro.`,
    });
    options.push({ id: 'keep', label: t('No, lascia così') });
    questions.push({
      id: key,
      key,
      source: 'analysis',
      text,
      detail: self
        ? t('Circa {area} mm² di sporgenze interessate. È un controllo geometrico preliminare: non considera le dimensioni delle pinze, l’apertura dei becchi o lo spazio per manovrarle. Verifica manualmente l’accesso prima di scegliere come stampare.', { area })
        : t('Circa {area} mm² di sporgenze interessate. È un controllo geometrico preliminare: non considera le dimensioni delle pinze, l’apertura dei becchi o lo spazio per manovrarle. Verifica manualmente l’accesso prima di scegliere come stampare.', { area }),
      options,
    });
  }
  return { warnings, questions };
}
