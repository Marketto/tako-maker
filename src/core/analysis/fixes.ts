/* Correzioni con un tocco: quando l'analisi trova un problema con una soluzione certa, la propone
   come domanda con le operazioni già pronte (zero token). Dove la soluzione non è certa resta
   «Chiedi all'assistente» con una richiesta precisa, e c'è sempre «Lascia così». */
import type { Design, Filament, PrinterSpec, Question, QuestionOption, UserSetup } from '../types';
import type { DesignOp } from '../design/ops';
import type { MotionReport } from '../kinematics/motion';
import type { StrategyEstimate } from './estimate';
import { STRATEGY_LABEL } from './estimate';
import { jointPrint, pairKey, type JointModes } from '../design/links';
import { colorsPerPlate, colorsTogether, filamentChoices } from './filamentChoice';
import { jointValue } from './motion';
import { bondsPoorly } from '../../data/guidelines';
import { t } from '../../i18n';

/** Distanza tra due colori (#rrggbb), pesata come li vede l'occhio (0 = uguali). */
export function colorDistance(a: string, b: string): number {
  const rgb = (h: string) => {
    const n = parseInt(h.replace('#', '').slice(0, 6), 16);
    return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 0, 0];
  };
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  return Math.sqrt((2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2);
}

const nameOf = (d: Design, id: string) => d.parts.find((p) => p.id === id)?.name ?? id;
const keep = (): QuestionOption => ({ id: 'keep', label: t('Lascia così') });
const filLabel = (f: Filament) => `${f.material} ${t(f.colorName)}`;

/* ---------- Movimenti: urti nel movimento previsto, parti che si sfilano o bloccate ---------- */

export function motionFixes(d: Design, m: MotionReport, answered: Set<string>, opts: { jointModes?: JointModes; separateFeasible?: boolean } = {}): Question[] {
  const out: Question[] = [];
  const ask = (key: string, q: Omit<Question, 'id' | 'key' | 'source'>) => {
    if (!answered.has(key)) out.push({ id: key, key, source: 'analysis', ...q });
  };
  for (const jm of m.joints) {
    const j = d.joints.find((x) => x.id === jm.id);
    if (!j) continue;
    const part = nameOf(d, j.partB);
    const unit = jm.unit === 'deg' ? '°' : ' mm';
    // 1. Urto dentro il movimento previsto: si limita il movimento alla parte libera trovata dal controllo.
    const hit = m.hits.find((h) => !h.combo && Object.keys(h.values).length === 1 && h.values[j.id] !== undefined);
    if (hit && jm.intended && !m.partial) {
      const [lo, hi] = jm.intended;
      const free: [number, number] = [Math.max(lo, jm.range[0]), Math.min(hi, jm.range[1])];
      const other = nameOf(d, hit.parts.find((p) => p !== j.partB) ?? hit.parts[1]);
      const at = hit.values[j.id];
      const prompt = `«${part}» (giunto ${j.id}) urta «${other}» a ${at}${unit} nel movimento previsto ${lo}…${hi}${unit}. Modifica le forme (smussa, accorcia o sposta la zona che urta, o ricava lo spazio in «${other}») perché tutto il movimento previsto sia libero. Non cambiare tipo, asse e range del giunto.`;
      if (free[1] - free[0] > 1e-6 && (free[0] !== lo || free[1] !== hi)) {
        const v = { min: jointValue(d, j.id, free[0]), max: jointValue(d, j.id, free[1]) };
        ask(`fix-range:${j.id}:${lo},${hi}:${free.join(',')}`, {
          text: t('«{part}» urta «{other}» nel movimento previsto: lo limito alla parte libera?', { part, other }),
          detail: t('Previsto da {lo} a {hi}; senza urti va da {min} a {max}.', { lo: jointValue(d, j.id, lo), hi: jointValue(d, j.id, hi), ...v }),
          options: [
            { id: 'limit', label: t('Limita il movimento da {min} a {max}', v), ops: [{ op: 'update_joint', id: j.id, patch: { range: free } }] },
            { id: 'ai', label: t('Chiedi all’assistente di fare spazio'), action: 'ask_ai', prompt },
            keep(),
          ],
        });
        continue;
      }
    }
    // 2. Parte bloccata già nella posizione disegnata: nessuna correzione certa, la richiesta va all'assistente.
    if (!jm.full && jm.range[1] - jm.range[0] <= 1e-6) {
      const by = jm.stopMax ?? jm.stopMin ?? (hit ? hit.parts.find((p) => p !== j.partB) : undefined);
      const other = by ? nameOf(d, by) : undefined;
      ask(`fix-blocked:${j.id}:${by ?? ''}:${j.partA},${j.partB}`, {
        text: t('«{part}» non riesce a muoversi: chiedo all’assistente di liberarla?', { part }),
        options: [
          {
            id: 'ai',
            label: t('Chiedi all’assistente di liberarla'),
            action: 'ask_ai',
            prompt: `«${part}» (giunto ${j.id}, ${j.type}) non riesce a muoversi${other ? `: la blocca «${other}» già nella posizione disegnata` : ''}. Lascia attorno alla parte mobile il gioco per muoversi: separa le forme che si compenetrano, ricava lo spazio per il movimento${other ? ` in «${other}»` : ''} o dividi la parte dove passa lo snodo. Non cambiare tipo e asse del giunto.`,
          },
          keep(),
        ],
      });
    }
  }
  // 3. Parti che si sfilano.
  for (const l of m.loose) {
    const j = d.joints.find((x) => x.id === l.joint);
    if (!j) continue;
    const part = nameOf(d, l.part);
    const mode = j.type === 'rotary' ? jointPrint(d, j, opts.jointModes) : undefined;
    const key = `fix-loose:${j.id}:${l.dir}:${j.type}:${mode ?? ''}`;
    if (answered.has(key)) continue;
    const options: QuestionOption[] = [];
    // Un perno già montato che si sfila lungo l'asse: il perno a scatto ha un dentino oltre il foro che lo trattiene.
    const alongAxis = l.dir.slice(1) === j.axis;
    const separate = d.printPlan.strategy === 'separate';
    const snapOk = j.type === 'rotary' && mode === 'in-place' && alongAxis && (separate || opts.separateFeasible);
    if (snapOk) {
      const ops: DesignOp[] = [{ op: 'update_joint', id: j.id, patch: { print: 'snap' } }];
      if (!separate) ops.push({ op: 'set_plan', strategy: 'separate' });
      options.push({ id: 'snap', label: t('Sì, perno a scatto'), ops });
    }
    const stop =
      j.type === 'slider'
        ? `aggiungi una battuta di fine corsa alla guida «${nameOf(d, j.partA)}» (o un dentino sul cursore) che lo fermi senza bloccare la corsa`
        : j.type === 'hinge'
          ? 'chiudi le nocche alle estremità della cerniera o aggiungi una spalla che impedisca lo sfilamento lungo l\'asse'
          : 'aggiungi una testa più larga del foro, una spalla o un anello di fermo sul perno, oppure usa "print": "snap" con le parti separate';
    options.push({
      id: 'ai',
      label: t('Chiedi all’assistente di aggiungere un fermo'),
      action: 'ask_ai',
      prompt: `«${part}» (giunto ${j.id}, ${j.type}) non è trattenuta: spingendola verso ${l.dir} si sfila. Per trattenerla ${stop}. Non cambiare il movimento previsto.`,
    });
    options.push(keep());
    out.push({
      id: key,
      key,
      source: 'analysis',
      text: snapOk ? t('«{part}» si sfila: la trattengo con un perno a scatto?', { part }) : t('«{part}» si sfila: chiedo all’assistente di aggiungere un fermo?', { part }),
      detail: snapOk
        ? separate
          ? t('Il perno esce in un pezzo a parte con un dentino che lo trattiene: i due pezzi si montano a mano.')
          : t('Il perno esce in un pezzo a parte con un dentino che lo trattiene: i due pezzi si montano a mano, quindi il modello si stampa a parti separate.')
        : undefined,
      options,
    });
  }
  return out;
}

/* ---------- Materiali che non si attaccano tra loro, stampati a contatto ---------- */

export function bondFixes(
  d: Design,
  contacts: [string, string][],
  filaments: Filament[],
  answered: Set<string>,
  opts: { volume?: (id: string) => number; linked?: [string, string][]; separateFeasible?: boolean } = {},
): Question[] {
  if (d.printPlan.strategy === 'separate') return [];
  const fil = (id: string) => filaments.find((f) => f.id === d.parts.find((p) => p.id === id)?.filamentId);
  const linked = new Set((opts.linked ?? []).map(([a, b]) => pairKey(a, b)));
  const sig = d.parts.map((p) => `${p.id}:${p.filamentId ?? ''}`).sort().join(',');
  const seen = new Set<string>();
  const out: Question[] = [];
  for (const [a, b] of contacts) {
    const fa = fil(a), fb = fil(b);
    const pk = pairKey(a, b);
    if (!fa || !fb || seen.has(pk) || !bondsPoorly(fa.material, fb.material)) continue;
    seen.add(pk);
    const key = `bond:${pk}:${sig}`;
    if (answered.has(key)) continue;
    // Prima la parte più piccola: cambiarle materiale si nota meno.
    const vol = opts.volume ?? (() => 0);
    const order = vol(a) <= vol(b) ? [[a, fa, fb], [b, fb, fa]] as const : [[b, fb, fa], [a, fa, fb]] as const;
    const options: QuestionOption[] = [];
    for (const [id, mine, theirs] of order) {
      // Il materiale della vicina, nel colore più simile; deve attaccarsi anche alle altre parti che tocca.
      const pick = filamentChoices(d, contacts, filaments, id)
        .filter((c) => c.ok && c.filament.material === theirs.material)
        .sort((x, y) => colorDistance(x.filament.hex, mine.hex) - colorDistance(y.filament.hex, mine.hex) || x.filament.id.localeCompare(y.filament.id))[0];
      if (pick)
        options.push({ id: `mat-${id}`, label: t('«{part}» in {filament}', { part: nameOf(d, id), filament: filLabel(pick.filament) }), ops: [{ op: 'update_part', id, filamentId: pick.filament.id }] });
    }
    if (opts.separateFeasible && !linked.has(pk)) options.push({ id: 'separate', label: t('Sì, stampa le parti separate e montale'), ops: [{ op: 'set_plan', strategy: 'separate' }] });
    if (!options.length) continue;
    options.push(keep());
    out.push({
      id: key,
      key,
      source: 'analysis',
      text: t('«{a}» ({ma}) e «{b}» ({mb}) si toccano ma non si attaccano tra loro: come lo correggo?', { a: nameOf(d, a), ma: fa.material, b: nameOf(d, b), mb: fb.material }),
      options,
    });
  }
  return out;
}

/* ---------- Troppi colori sullo stesso piatto ---------- */

/** Unisce i colori più simili dello stesso materiale finché il piatto non ne ha al massimo `max`.
    Solo stesso materiale: l'adesione tra le parti non cambia. null se non basta. */
export function mergeSimilarColors(d: Design, filaments: Filament[], max: number): { ops: DesignOp[]; merges: { from: Filament; to: Filament }[] } | null {
  const byId = new Map(filaments.map((f) => [f.id, f]));
  const assign = new Map(d.parts.map((p) => [p.id, p.filamentId ?? '']));
  const merges: { from: Filament; to: Filament }[] = [];
  const used = () => [...new Set(assign.values())];
  while (used().length > max) {
    const real = used().filter((id) => byId.has(id)).sort();
    const count = (id: string) => [...assign.values()].filter((x) => x === id).length;
    let best: { from: string; to: string; cost: number; n: number } | null = null;
    for (const x of real)
      for (const y of real) {
        const fx = byId.get(x)!, fy = byId.get(y)!;
        if (x === y || fx.material !== fy.material) continue;
        const c = { from: x, to: y, cost: colorDistance(fx.hex, fy.hex), n: count(x) };
        if (!best || c.cost < best.cost - 1e-9 || (Math.abs(c.cost - best.cost) <= 1e-9 && c.n < best.n)) best = c;
      }
    if (!best) return null;
    for (const [p, f] of assign) if (f === best.from) assign.set(p, best.to);
    merges.push({ from: byId.get(best.from)!, to: byId.get(best.to)! });
  }
  if (!merges.length) return null;
  const ops: DesignOp[] = d.parts.filter((p) => (p.filamentId ?? '') !== assign.get(p.id)).map((p) => ({ op: 'update_part', id: p.id, filamentId: assign.get(p.id)! }));
  return { ops, merges };
}

export function colorFixes(
  d: Design,
  setup: Pick<UserSetup, 'hasMulti' | 'filaments'>,
  printer: PrinterSpec,
  answered: Set<string>,
  opts: { estimates?: StrategyEstimate[]; proposed?: string; detail?: string } = {},
): Question[] {
  const k = colorsTogether(d);
  const max = colorsPerPlate(printer, setup);
  if (k <= max) return [];
  const sig = d.parts.map((p) => `${p.id}:${p.filamentId ?? ''}`).sort().join(',');
  const key = `colors:${d.printPlan.strategy}:${max}:${sig}`;
  if (answered.has(key)) return [];
  const options: QuestionOption[] = [];
  const merge = mergeSimilarColors(d, setup.filaments, max);
  if (merge)
    options.push({
      id: 'merge',
      label: t('Unisci i colori simili'),
      hint: merge.merges.map((x) => t('{from} diventa {to}', { from: filLabel(x.from), to: filLabel(x.to) })).join(', '),
      ops: merge.ops,
    });
  const feasible = (s: 'separate' | 'layer-swap') => opts.proposed !== s && d.printPlan.strategy !== s && !!opts.estimates?.find((e) => e.strategy === s)?.feasible;
  if (feasible('separate')) options.push({ id: 'separate', label: t('Sì, stampa le parti separate e montale'), ops: [{ op: 'set_plan', strategy: 'separate' }] });
  if (feasible('layer-swap')) options.push({ id: 'layer-swap', label: t('Usa: {strategy}', { strategy: t(STRATEGY_LABEL['layer-swap']) }), ops: [{ op: 'set_plan', strategy: 'layer-swap' }] });
  if (!options.length) return [];
  options.push(keep());
  return [{ id: key, key, source: 'analysis', text: t('Troppi colori per un piatto: come lo correggo?'), detail: opts.detail, options }];
}
