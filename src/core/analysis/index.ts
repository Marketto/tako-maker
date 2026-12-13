import type { Design, HandSize, PrinterSpec, Question, UserSetup, Vec3 } from '../types';
import type { MotionReport } from '../kinematics/motion';
import { motionWarnings } from './motion';
import { tooManyColors } from './filamentChoice';
import { trappedAdvice } from './trapped';
import { bondFixes, colorFixes, motionFixes } from './fixes';
import type { DesignOp } from '../design/ops';
import { walkShape } from '../design/ops';
import { findContacts, overhangBeyond, PEG_SPACING, type PrintStats, type BodyStats, type ButtonReport, type ConnectorReport, type OverlapReport, type DetentReport } from '../geometry/evaluate';
import { pairKey, prefersSnap, printedTogether, type JointModes } from '../design/links';
import { material } from '../../data/materials';
import { bondsPoorly, guideline, MAX_SLENDERNESS, MIN_CONTACT_MM2, minWall, SMALL_PART_BRIM_MM, SUPPORT_MIN_AREA_MM2, supportInterfaceFor, plaSupportWeakensPetg, LARGE_FLAT_MM2, LARGE_FLAT_MAX_H, MIXED_PLA_PETG_C, ROUND_RADIUS_MM, HAND_GRIP, STABILITY, SUPPORT_INTERFACE_MIN_MM2 } from '../../data/guidelines';
import { fitPairs, pendingSamples } from '../calibration/coupons';
import { bedOf, estimateStrategies, fitsBed, fmtTime, STRATEGY_LABEL, type PartStat, type StrategyEstimate } from './estimate';
import { fmtNum, t } from '../../i18n';
import { hardwareLabel, hardwareOf, toBuy } from '../hardware';
import { plateKeepFree } from '../plate';
import { isDesignDown, isRisky, supportGrams, type OrientOption } from '../geometry/orient';
import { effectiveStyle, roundShape, sharpBoxes } from '../design/style';
import { stability } from './stability';

export { roundShape, sharpBoxes };

/* Controlli deterministici eseguiti dopo OGNI modifica, senza chiamare l'AI:
   - strategia di stampa (multicolore / parti separate / cambio a quota)
   - tipo di collegamento tra parti separate (colla / incastro)
   - parti mobili → scatti
   - uso da parte di bambini → spigoli arrotondati, parti piccole
   - dimensioni rispetto al piatto, compatibilità materiali */

export interface PrintHint {
  supports: boolean;
  /** Brim in mm (0 = nessuno). */
  brim: number;
  /** Filamento per l'interfaccia dei supporti (materiale che non aderisce al pezzo). */
  interfaceFilamentId?: string;
  /** Brim a "orecchie" (dischetti agli angoli) invece del bordo intero: si toglie meglio (PETG, pezzi grandi). */
  ears?: boolean;
}

export interface AnalysisReport {
  estimates: StrategyEstimate[];
  recommended?: StrategyEstimate;
  questions: Question[];
  warnings: string[];
  /** Consigli di buona pratica (meno urgenti degli avvisi). */
  tips: string[];
  /** Indicazioni per ogni materiale usato. */
  materialNotes: { material: string; nozzleC: [number, number]; bedC: [number, number]; tips: string[] }[];
  summary: string;
  /** Impostazioni di stampa per parte da scrivere nel file per lo slicer (supporti, brim, interfaccia). */
  printHints: Record<string, PrintHint>;
  /** Controllo dei movimenti (arriva dopo il calcolo, se il modello ha giunti). */
  motion?: MotionReport;
}

/** Cilindro del test "small parts" (diametro 31,7 mm, profondità 57,1 mm). */
const SMALL_PART = { d: 31.7, depth: 57.1 };

function sig(design: Design): string {
  return design.parts.map((p) => `${p.id}:${p.filamentId ?? ''}`).sort().join(',');
}

/** Supporti necessari: corpo sospeso o sporgenze oltre l'angolo tollerato dal materiale più delicato (i ponti corti no). */
export function needsSupports(s: BodyStats, materials: string[]): boolean {
  const deg = Math.min(...materials.map((m) => guideline(m).overhangDeg));
  const bridge = Math.min(...materials.map((m) => guideline(m).bridgeMm));
  return s.floating || overhangBeyond(s, deg, bridge) > SUPPORT_MIN_AREA_MM2;
}

export function analyze(
  design: Design,
  parts: PartStat[],
  setup: UserSetup,
  printer: PrinterSpec,
  answered: Set<string>,
  extras: { connectors?: ConnectorReport[]; overlaps?: OverlapReport[]; buttons?: ButtonReport[]; printStats?: PrintStats; jointModes?: JointModes; detents?: DetentReport[]; touching?: [string, string][]; motion?: MotionReport | null } = {},
): AnalysisReport {
  const questions: Question[] = [];
  const warnings: string[] = [];
  const s = sig(design);
  const pname0 = (id: string) => design.parts.find((x) => x.id === id)?.name ?? id;
  const bed = bedOf(setup, printer);
  const filById = new Map(setup.filaments.map((f) => [f.id, f]));

  /* ---- Strategia ---- */
  const modes = extras.jointModes ?? {};
  const linked = printedTogether(design, modes);
  const snapRotary = prefersSnap(design, modes);
  const estimates = estimateStrategies(parts, setup, printer, linked, snapRotary.length > 0);
  const feasible = estimates.filter((e) => e.feasible);
  const recommended = feasible[0];
  const current = design.printPlan.strategy;
  const currentEst = estimates.find((e) => e.strategy === current);

  let proposedStrategy: string | undefined;
  if (recommended && recommended.strategy !== current && parts.length > 0) {
    const key = `strategy:${recommended.strategy}:${s}`;
    if (!answered.has(key)) {
      proposedStrategy = recommended.strategy;
      const why = currentEst && currentEst.feasible
        ? t('Stima: {time} e {waste} g di scarto, contro {curTime} e {curWaste} g.', {
            time: fmtTime(recommended.timeS),
            waste: recommended.wasteG.toFixed(0),
            curTime: fmtTime(currentEst.timeS),
            curWaste: currentEst.wasteG.toFixed(0),
          })
        : currentEst?.reason
          ? t('La strategia attuale non è possibile: {reason}.', { reason: currentEst.reason.toLowerCase() })
          : undefined;
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Conviene passare a: {strategy}?', { strategy: t(STRATEGY_LABEL[recommended.strategy]) }),
        detail: why,
        options: [
          { id: 'yes', label: t('Sì, cambia'), ops: [{ op: 'set_plan', strategy: recommended.strategy }] },
          { id: 'no', label: t('No, resta su {strategy}', { strategy: t(STRATEGY_LABEL[current]) }) },
        ],
      });
    }
  }

  /* ---- Aggancio a un oggetto esistente: prima un campione di prova ---- */
  const fitsOnto = design.intendedUse.fitsOnto;
  if (fitsOnto && design.parts.length && !design.samples?.length) {
    warnings.push(t('Il modello si aggancia a «{object}»: prima di stamparlo tutto serve un campione piccolo della zona d’aggancio, per provare le misure. Chiedilo all’assistente.', { object: fitsOnto }));
  }

  /* ---- Elementi da comprare a parte: conferma per ognuno ---- */
  for (const h of hardwareOf(design)) {
    const item = hardwareLabel(h);
    if (h.decision === 'printed') {
      warnings.push(t('"{item}" va ancora sostituito con una soluzione stampata: chiedilo all\'assistente.', { item }));
      continue;
    }
    if (h.decision === 'buy') continue;
    const key = `hardware:${h.id}:${item}`;
    if (answered.has(key)) continue;
    questions.push({
      id: key,
      key,
      source: 'analysis',
      text: t('Serve un elemento da comprare a parte: {item}. Va bene o cerco un\'alternativa stampata?', { item }),
      detail: h.purpose ? t('Serve per: {purpose}.', { purpose: h.purpose }) : undefined,
      options: [
        { id: 'buy', label: t('Va bene, lo compro'), ops: [{ op: 'update_hardware', id: h.id, patch: { decision: 'buy' } }] },
        {
          id: 'printed',
          label: t('Cerca un\'alternativa stampata'),
          hint: t('usa l\'assistente AI'),
          ops: [{ op: 'update_hardware', id: h.id, patch: { decision: 'printed' } }],
          action: 'ask_ai',
          prompt: h.purpose
            ? t('Sostituisci "{item}" ({purpose}) con una soluzione stampata, senza elementi da comprare.', { item, purpose: h.purpose })
            : t('Sostituisci "{item}" con una soluzione stampata, senza elementi da comprare.', { item }),
        },
      ],
    });
  }
  if (design.intendedUse.children) {
    const small = toBuy(design);
    if (small.length)
      warnings.push(
        t('È per bambini: fissa bene gli elementi acquistati ({items}) in modo che non si possano staccare. Magneti e pile a bottone ingeriti sono molto pericolosi.', {
          items: small.map((h) => h.name).join(', '),
        }),
      );
  }

  /* ---- Cerniere tra parti di colori diversi senza multicolore ---- */
  const multiOk = estimates.find((e) => e.strategy === 'multicolor')?.feasible;
  if (!multiOk) {
    const partName = (id: string) => design.parts.find((x) => x.id === id)?.name ?? id;
    const fil = (id: string) => design.parts.find((x) => x.id === id)?.filamentId;
    const label = (id: string) => {
      const f = filById.get(fil(id) ?? '');
      return f ? `${f.material} ${t(f.colorName)}` : t('senza filamento');
    };
    for (const p of design.parts.filter((x) => x.button && fil(x.id) !== fil(x.button.housing))) {
      const h = p.button!.housing;
      const key = `buttoncolor:${p.id}:${s}`;
      if (answered.has(key)) continue;
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Il pulsante "{button}" è stampato già montato in "{housing}": usiamo lo stesso colore?', { button: p.name, housing: partName(h) }),
        detail: t('Senza stampa multicolore devono uscire insieme dallo stesso piatto, quindi dello stesso filamento.'),
        options: [
          { id: 'a', label: t('Tutto {filament}', { filament: label(h) }), ops: [{ op: 'update_part', id: p.id, filamentId: fil(h) }] },
          { id: 'b', label: t('Tutto {filament}', { filament: label(p.id) }), ops: [{ op: 'update_part', id: h, filamentId: fil(p.id) }] },
          { id: 'no', label: t('Lascia così') },
        ],
      });
    }
    for (const j of design.joints.filter((x) => x.type !== 'slider' && fil(x.partA) !== fil(x.partB))) {
      const key = `jointcolor:${j.id}:${s}`;
      if (answered.has(key)) continue;
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('"{a}" e "{b}" sono unite da una cerniera stampata già montata: usiamo lo stesso colore?', { a: partName(j.partA), b: partName(j.partB) }),
        detail: t('Senza stampa multicolore devono uscire insieme dallo stesso piatto, quindi dello stesso filamento.'),
        options: [
          { id: 'a', label: t('Tutto {filament}', { filament: label(j.partA) }), ops: [{ op: 'update_part', id: j.partB, filamentId: fil(j.partA) }] },
          { id: 'b', label: t('Tutto {filament}', { filament: label(j.partB) }), ops: [{ op: 'update_part', id: j.partA, filamentId: fil(j.partB) }] },
          { id: 'no', label: t('Lascia così') },
        ],
      });
    }
  }

  /* ---- Corpo snodato proposto dall'assistente: solo giocattoli e modellini, solo con la conferma ---- */
  if (design.intendedUse.toy || design.intendedUse.children) {
    for (const f of design.flexiProposals ?? []) {
      const part = design.parts.find((p) => p.id === f.id);
      if (!part) continue;
      const key = `flexi:${f.id}:${f.along}:${f.segments}`;
      if (answered.has(key)) continue;
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Rendo snodato «{name}», come i giocattoli flexi?', { name: part.name }),
        detail: t('Lo taglio in {n} segmenti uniti da snodi stampati già montati, che si piegano a destra e a sinistra. Si stampa tutto insieme, nello stesso materiale.', { n: f.segments }),
        options: [
          { id: 'yes', label: t('Sì, rendilo snodato'), ops: [{ op: 'flexi', ...f }] },
          { id: 'no', label: t('No, lascialo intero'), ops: [{ op: 'drop_flexi_suggestion', id: f.id }] },
        ],
      });
    }
  }

  /* ---- Collegamento tra parti separate ---- */
  if (design.printPlan.strategy === 'separate' && design.printPlan.connection === 'none') {
    // Le parti unite da un giunto hanno già il loro collegamento.
    const jointed = new Set(design.joints.filter((j) => j.type !== 'slider').map((j) => pairKey(j.partA, j.partB)));
    const contacts = findContacts(parts.map((p) => ({ id: p.id, box: p.contactBox ?? p.bbox }))).filter((c) => !jointed.has(pairKey(c.a, c.b)));
    const key = `connection:${s}`;
    if (contacts.length && !answered.has(key)) {
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Come vuoi unire le parti?'),
        detail: contacts.length === 1 ? t('Ho trovato 1 punto di contatto.') : t('Ho trovato {n} punti di contatto.', { n: contacts.length }),
        options: [
          { id: 'snap', label: t('A incastro'), hint: t('perni a pressione, senza colla'), ops: [{ op: 'set_plan', connection: 'snap' }] },
          { id: 'glue', label: t('Da incollare'), hint: t('perni di centraggio con gioco per la colla'), ops: [{ op: 'set_plan', connection: 'glue' }] },
        ],
      });
    }
  }

  /* ---- Agganci disegnati a mano tra parti separate ----
     Con `connection: designed` l'app non aggiunge perni: dove due parti si compenetrano senza un giunto
     il gioco è quello disegnato, non quello calibrato, e il campione «Aggancio» ne prova uno solo.
     Perni che girano, baionette, scatti e raganelle disegnati a mano si sfilano, si bloccano o non
     scattano: per quelli serve un giunto. Stesse coppie dei campioni (fitPairs). */
  const handMade = fitPairs(design, Object.fromEntries(parts.map((p) => [p.id, { ...p.bbox, mesh: p.mesh }])));
  if (handMade.length) {
    warnings.push(
      t('Queste parti si uniscono con agganci disegnati, senza i giochi calibrati: {pairs}. Se una parte deve girare o scattare in posizione, chiedi all\'assistente un giunto (perno rotante a scatto, scatti): il gioco lo calcola l\'app. Gli altri agganci provali con i campioni di prova prima di stampare tutto.', {
        pairs: handMade.map((c) => `"${c.a.name}" – "${c.b.name}"`).join(', '),
      }),
    );
  }

  /* ---- Pulsanti: sporgenza e risposta alla pressione ---- */
  const btns = design.parts.filter((p) => p.button);
  const names = (list: typeof btns) => list.map((p) => `"${p.name}"`).join(', ');
  const noProt = btns.filter((p) => p.button!.protrusionMm === undefined);
  if (noProt.length) {
    const key = `button-prot:${noProt.map((p) => p.id).join(',')}`;
    if (!answered.has(key)) {
      const set = (mm: number): DesignOp[] => noProt.map((p) => ({ op: 'update_part', id: p.id, button: { protrusionMm: mm } }));
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: noProt.length === 1 ? t('Quanto deve sporgere il pulsante "{name}"?', { name: noProt[0].name }) : t('Quanto devono sporgere i pulsanti ({names})?', { names: names(noProt) }),
        detail: design.intendedUse.children ? t('Per i bambini è meglio che sporgano almeno 2 mm: si trovano e si premono più facilmente.') : undefined,
        options: [
          { id: '1', label: '1 mm', hint: t('quasi a filo, elegante'), ops: set(1) },
          { id: '2', label: '2 mm', hint: t('classico, facile da premere'), ops: set(2) },
          { id: '3', label: '3 mm', hint: t('ben in rilievo, si trova al tatto'), ops: set(3) },
        ],
      });
    }
  }
  const noFeel = btns.filter((p) => p.button!.feel === undefined);
  if (noFeel.length) {
    const key = `button-feel:${noFeel.map((p) => p.id).join(',')}`;
    if (!answered.has(key)) {
      const set = (feel: 'click' | 'soft'): DesignOp[] => noFeel.map((p) => ({ op: 'update_part', id: p.id, button: { feel } }));
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: noFeel.length === 1 ? t('Quando premi "{name}", deve fare "click" o essere morbido?', { name: noFeel[0].name }) : t('Quando li premi, i pulsanti ({names}) devono fare "click" o essere morbidi?', { names: names(noFeel) }),
        options: [
          { id: 'click', label: t('Con il click'), hint: t('si sente lo scatto, corsa breve'), ops: set('click') },
          { id: 'soft', label: t('Morbido'), hint: t('senza scatto, ritorno dolce'), ops: set('soft') },
        ],
      });
    }
  }
  for (const r of extras.buttons ?? []) {
    if (r.ok || !r.reason) continue;
    const vars = Object.fromEntries(Object.entries(r.reasonVars ?? {}).map(([k, v]) => [k, fmtNum(v, 1, 0)]));
    warnings.push(t(r.reason, { ...vars, name: pname0(r.id) }));
  }

  // Scatti con lamelle corte: l'interferenza è ridotta per non spezzarle, quindi la posizione si perde facilmente.
  for (const r of extras.detents ?? []) {
    if (!r.weak) continue;
    const j = design.joints.find((x) => x.id === r.jointId);
    if (!j) continue;
    warnings.push(
      t('Gli scatti tra "{a}" e "{b}" terranno poco: le lamelle del perno sono lunghe solo {mm} mm. Chiedi all\'assistente di allungare il perno e la parte attorno (almeno {min} mm).', {
        a: pname0(j.partA),
        b: pname0(j.partB),
        mm: fmtNum(r.lamellaMm, 1, 0),
        min: fmtNum(Math.ceil(r.needMm), 0, 0),
      }),
    );
  }

  /* ---- Parti mobili → scatti ---- */
  const undecided = design.joints.filter((j) => j.detent === undefined);
  if (undecided.length) {
    const key = `detent:${undecided.map((j) => j.id).join(',')}`;
    if (!answered.has(key)) {
      const name = (id: string) => design.parts.find((p) => p.id === id)?.name ?? id;
      const all: DesignOp[] = undecided.map((j) => ({ op: 'update_joint', id: j.id, patch: { detent: { enabled: true } } }));
      const none: DesignOp[] = undecided.map((j) => ({ op: 'update_joint', id: j.id, patch: { detent: { enabled: false } } }));
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Ci sono parti mobili. Vuoi che si fermino a scatto in alcune posizioni?'),
        detail: t('Lo scatto le tiene ferme finché non le muovi con decisione.'),
        multi: undecided.length > 1,
        baseOps: undecided.length > 1 ? none : undefined,
        options:
          undecided.length > 1
            ? undecided.map((j) => ({ id: j.id, label: name(j.partB), ops: [{ op: 'update_joint', id: j.id, patch: { detent: { enabled: true } } }] as DesignOp[] }))
            : [
                { id: 'yes', label: t('Sì, con scatto'), ops: all },
                { id: 'no', label: t('No, movimento libero'), ops: none },
              ],
      });
    }
  }

  /* ---- Cerniere stampate già montate con parti separate ---- */
  if (design.printPlan.strategy === 'separate') {
    const name = (id: string) => design.parts.find((x) => x.id === id)?.name ?? id;
    for (const j of design.joints.filter((x) => x.type !== 'slider')) {
      const fa = design.parts.find((x) => x.id === j.partA)?.filamentId;
      const fb = design.parts.find((x) => x.id === j.partB)?.filamentId;
      warnings.push(
        fa === fb
          ? t('"{a}" e "{b}" sono unite da un\'articolazione stampata già montata: restano insieme nello stesso piatto.', { a: name(j.partA), b: name(j.partB) })
          : t('"{a}" e "{b}" hanno un\'articolazione stampata già montata ma colori diversi: vanno stampate insieme (multicolore) oppure dello stesso colore.', { a: name(j.partA), b: name(j.partB) }),
      );
    }
  }

  /* ---- Rifinitura delle forme (chiesta una volta sola, vale per tutti i progetti) ---- */
  const style = effectiveStyle(design, setup);
  if (design.parts.length && style.round === undefined && !answered.has('style:round')) {
    questions.push({
      id: 'style:round',
      key: 'style:round',
      source: 'analysis',
      text: t('Arrotondo angoli e spigoli vivi dei modelli?'),
      detail: t('Te lo chiedo una volta sola: vale per tutti i progetti. Puoi cambiarlo nelle Impostazioni, o chiedere in chat di fare diversamente in un progetto.'),
      options: [
        { id: 'yes', label: t('Sì, arrotonda'), hint: t('raggio {r} mm, fori esclusi', { r: ROUND_RADIUS_MM }), prefs: { round: true } },
        { id: 'no', label: t('No, lascia gli spigoli vivi'), prefs: { round: false, smooth: false } },
      ],
    });
  } else if (design.parts.length && style.round && style.smooth === undefined && !answered.has('style:smooth')) {
    questions.push({
      id: 'style:smooth',
      key: 'style:smooth',
      source: 'analysis',
      text: t('Vuoi anche armonizzare le forme?'),
      detail: t('Curve più ampie e forme morbide e raccordate, anche nei nuovi disegni dell\'assistente. Vale per tutti i progetti.'),
      options: [
        { id: 'yes', label: t('Sì, armonizza'), prefs: { smooth: true } },
        { id: 'no', label: t('No, basta arrotondare'), prefs: { smooth: false } },
      ],
    });
  }

  /* ---- Impugnature: ergonomiche e per quale mano ---- */
  {
    const grips = design.parts.filter((p) => p.grip);
    const names = (list: typeof grips) => list.map((p) => `«${p.name}»`).join(', ');
    // Richiesta per l'assistente (solo per l'AI, in italiano): forma e misure per la mano scelta.
    const gripPrompt = (list: typeof grips, hand: HandSize) => {
      const g = HAND_GRIP[hand];
      return `Rendi ergonomica l'impugnatura di ${names(list)} per ${g.who}: sezione tonda o ovale da ${g.diameter[0]}–${g.diameter[1]} mm, zona impugnata lunga almeno ${g.length} mm, forme morbide che riempiono la mano, niente spigoli dove appoggiano le dita. Non cambiare giunti, agganci e parti mobili.`;
    };
    const hand = design.intendedUse.hand;
    const undecided = grips.filter((p) => p.grip!.ergonomic === undefined);
    const key = `grip:${undecided.map((p) => p.id).join(',')}`;
    if (undecided.length && !answered.has(key)) {
      const yes: DesignOp[] = undecided.map((p) => ({ op: 'update_part', id: p.id, grip: { ergonomic: true } }));
      const no: DesignOp[] = undecided.map((p) => ({ op: 'update_part', id: p.id, grip: { ergonomic: false } }));
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: undecided.length === 1 ? t('«{name}» si impugna: vuoi che sia ergonomica?', { name: undecided[0].name }) : t('Queste parti si impugnano: {names}. Vuoi che siano ergonomiche?', { names: names(undecided) }),
        detail: t('Forme morbide che riempiono la mano, con le misure adatte a chi la usa.'),
        options: [
          hand ? { id: 'yes', label: t('Sì, ergonomica'), ops: yes, action: 'ask_ai', prompt: gripPrompt(undecided, hand) } : { id: 'yes', label: t('Sì, ergonomica'), ops: yes },
          { id: 'no', label: t('No, va bene così'), ops: no },
        ],
      });
    }
    const ergonomic = grips.filter((p) => p.grip!.ergonomic);
    if (ergonomic.length && !hand && !answered.has('hand')) {
      const options = (Object.keys(HAND_GRIP) as HandSize[])
        .filter((h) => !design.intendedUse.children || h === 'teen' || h === 'child' || h === 'toddler')
        .map((h) => ({
          id: h,
          label: t(HAND_GRIP[h].label),
          hint: t('impugnatura da {min}–{max} mm', { min: HAND_GRIP[h].diameter[0], max: HAND_GRIP[h].diameter[1] }),
          ops: [{ op: 'set_meta', hand: h }] as DesignOp[],
          action: 'ask_ai' as const,
          prompt: gripPrompt(ergonomic, h),
        }));
      questions.push({ id: 'hand', key: 'hand', source: 'analysis', text: t('Per chi è pensata l\'impugnatura?'), detail: t('Età e mano di chi la userà: ne dipendono spessore e lunghezza.'), options });
    }
  }

  /* ---- Stabilità sul piano (posizione d'uso = come è disegnato) ---- */
  if (design.intendedUse.rests !== false && parts.length) {
    const st = stability(parts, (id) => material(filById.get(id ?? '')?.material ?? 'PLA').density);
    const limit = design.intendedUse.children ? STABILITY.childrenTipDeg : STABILITY.minTipDeg;
    if (st && st.tipDeg < limit) {
      const falls = st.marginMm <= 0;
      const deg = fmtNum(st.tipDeg, 0, 0);
      if (design.intendedUse.rests === undefined) {
        if (!answered.has('rests')) {
          const why = falls ? 'cade da solo: il baricentro è fuori dalla base d\'appoggio' : `si ribalta inclinandolo di soli ${Math.round(st.tipDeg)}°: il baricentro è a ${Math.round(st.marginMm)} mm dal bordo della base e alto ${Math.round(st.heightMm)} mm`;
          questions.push({
            id: 'rests',
            key: 'rests',
            source: 'analysis',
            text: t('Il modello deve stare in piedi da solo, appoggiato su un piano?'),
            detail: falls ? t('Appoggiato come è disegnato cade: il baricentro è fuori dalla base.') : t('Appoggiato come è disegnato si ribalta inclinandolo di soli {deg}°.', { deg }),
            options: [
              {
                id: 'yes',
                label: t('Sì, deve stare appoggiato'),
                ops: [{ op: 'set_meta', rests: true }],
                action: 'ask_ai',
                prompt: `Appoggiato sul piano come è disegnato, il modello ${why}. Rendilo stabile senza cambiarne l'uso: allarga la base o la zona d'appoggio, abbassa le parti pesanti o aggiungi materiale in basso. Non toccare giunti, agganci e parti mobili.`,
              },
              { id: 'no', label: t('No, si tiene in mano o si appende'), ops: [{ op: 'set_meta', rests: false }] },
            ],
          });
        }
      } else {
        warnings.push(falls ? t('Appoggiato sul piano il modello cade: il baricentro è fuori dalla base. Allarga la base o abbassa le parti pesanti.') : t('Appoggiato sul piano il modello si ribalta inclinandolo di soli {deg}°: allarga la base o abbassa le parti pesanti.', { deg }));
      }
    }
  }

  /* ---- Bambini ---- */
  if (design.intendedUse.children) {
    // Con l'arrotondamento attivo ci pensa già il calcolo della geometria.
    const sharp = style.round ? [] : design.parts.map((p) => ({ p, n: sharpBoxes(p.shape) })).filter((x) => x.n > 0);
    const key = `round:${s}:${sharp.reduce((a, x) => a + x.n, 0)}`;
    if (sharp.length && !answered.has(key)) {
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('È per bambini: arrotondo gli spigoli esterni (raggio {r} mm)?', { r: ROUND_RADIUS_MM }),
        detail: t('Spigoli vivi trovati in: {parts}.', { parts: sharp.map((x) => x.p.name).join(', ') }),
        options: [
          { id: 'yes', label: t('Sì, arrotonda'), ops: sharp.map((x) => ({ op: 'update_part', id: x.p.id, shape: roundShape(x.p.shape) })) },
          { id: 'no', label: t('No, lascia così') },
        ],
      });
    }
    const separate = design.printPlan.strategy === 'separate';
    for (const p of parts) {
      const sz = [0, 1, 2].map((k) => p.bbox.max[k] - p.bbox.min[k]).sort((a, b) => a - b);
      const small = sz[1] < SMALL_PART.d && sz[2] < SMALL_PART.depth;
      const isLoose = separate || design.joints.some((j) => j.partB === p.id);
      if (small && isLoose) {
        const name = design.parts.find((x) => x.id === p.id)?.name ?? p.id;
        warnings.push(t('"{name}" è piccola: se si stacca può essere ingerita. Non adatta a bambini sotto i 3 anni.', { name }));
      }
    }
  }

  /* ---- Piatto e materiali ---- */
  for (const p of parts) {
    const size: Vec3 = [0, 1, 2].map((k) => p.bbox.max[k] - p.bbox.min[k]) as Vec3;
    if (!fitsBed(size, bed)) {
      const name = design.parts.find((x) => x.id === p.id)?.name ?? p.id;
      warnings.push(t('"{name}" ({size} mm) non entra nel piatto {bed} mm.', { name, size: size.map((v) => v.toFixed(0)).join('×'), bed: bed.join('×') }));
    }
  }
  const usedMaterials = new Set(design.parts.map((p) => filById.get(p.filamentId ?? '')?.material).filter(Boolean) as string[]);
  for (const m of usedMaterials) {
    const info = material(m);
    if (info.needsEnclosure && !printer.enclosed) warnings.push(t('{material} su una stampante aperta tende a deformarsi: valuta PLA o PETG.', { material: t(info.label) }));
  }
  for (const p of design.parts) if (p.filamentId && !filById.has(p.filamentId)) warnings.push(t('La parte "{name}" usa un filamento che non hai più.', { name: p.name }));

  /* ---- Coerenza della forma tra parti da assemblare ---- */
  const pname = (id: string) => design.parts.find((x) => x.id === id)?.name ?? id;
  const statOf = (id: string) => parts.find((p) => p.id === id);
  const jointed = new Set(design.joints.map((j) => [j.partA, j.partB].sort().join('|')));
  const fmt = (v: number) => fmtNum(v, 1);

  // 1. Compenetrazioni: si ricava nella parte più grande la sede esatta della più piccola
  for (const o of extras.overlaps ?? []) {
    const va = statOf(o.a)?.volume ?? 0;
    const vb = statOf(o.b)?.volume ?? 0;
    const [big, small] = va >= vb ? [o.a, o.b] : [o.b, o.a];
    const bigPart = design.parts.find((p) => p.id === big);
    const smallPart = design.parts.find((p) => p.id === small);
    if (!bigPart || !smallPart) continue;
    const key = `overlap:${[o.a, o.b].sort().join('|')}:${Math.round(o.volume)}`;
    if (answered.has(key)) continue;
    questions.push({
      id: key,
      key,
      source: 'analysis',
      text: t('"{small}" entra dentro "{big}": ricavo in "{big}" la sede esatta, così le forme combaciano?', { small: pname(small), big: pname(big) }),
      detail: t('Si sovrappongono per circa {vol} cm³: stampate così non si potrebbero montare (o lo slicer le fonderebbe).', { vol: fmt(o.volume / 1000) }),
      options: [
        { id: 'yes', label: t('Sì, crea la sede'), ops: [{ op: 'update_part', id: big, shape: { op: 'difference', children: [bigPart.shape, smallPart.shape] } }] },
        { id: 'no', label: t('No, lascia così') },
      ],
    });
  }

  // 2. Parti quasi a contatto (piccolo spazio non voluto) e 3. bordi non allineati
  const boxOf = (id: string) => statOf(id)?.contactBox ?? statOf(id)?.bbox;
  for (let i = 0; i < parts.length; i++)
    for (let k = i + 1; k < parts.length; k++) {
      const A = boxOf(parts[i].id)!;
      const B = boxOf(parts[k].id)!;
      const ia = parts[i].id, ib = parts[k].id;
      if (jointed.has([ia, ib].sort().join('|'))) continue;
      for (const axis of [2, 0, 1] as const) {
        const o1 = ((axis + 1) % 3) as 0 | 1 | 2;
        const o2 = ((axis + 2) % 3) as 0 | 1 | 2;
        const ov = (d: number) => Math.min(A.max[d], B.max[d]) - Math.max(A.min[d], B.min[d]);
        const minFace = (d: number) => Math.min(A.max[d] - A.min[d], B.max[d] - B.min[d]);
        if (ov(o1) < minFace(o1) * 0.5 || ov(o2) < minFace(o2) * 0.5) continue;
        const gapUp = B.min[axis] - A.max[axis];
        const gapDown = A.min[axis] - B.max[axis];
        const gap = gapUp > 0 ? gapUp : gapDown > 0 ? gapDown : 0;
        if (gap > 0.05 && gap <= 2) {
          const mover = (statOf(ia)?.volume ?? 0) < (statOf(ib)?.volume ?? 0) ? ia : ib;
          const towards = mover === ib ? (gapUp > 0 ? -1 : 1) : gapUp > 0 ? 1 : -1;
          const at: Vec3 = [0, 0, 0];
          at[axis] = towards * gap;
          const key = `gap:${[ia, ib].sort().join('|')}:${gap.toFixed(2)}`;
          if (!answered.has(key))
            questions.push({
              id: key,
              key,
              source: 'analysis',
              text: t('Tra "{a}" e "{b}" c\'è uno spazio di {gap} mm: le avvicino perché combacino?', { a: pname(ia), b: pname(ib), gap: fmt(gap) }),
              detail: design.printPlan.strategy === 'separate' ? t('Rimarrebbe una fessura visibile dopo il montaggio.') : t('Stampate insieme uscirebbero come pezzi staccati.'),
              options: [
                { id: 'yes', label: t('Sì, avvicinale'), ops: [{ op: 'move_part', id: mover, at }] },
                { id: 'no', label: t('No, lo spazio è voluto') },
              ],
            });
          break;
        }
        // Facce a contatto: le sagome dovrebbero combaciare se sono quasi uguali
        if (Math.abs(gap) <= 0.05 && (Math.abs(B.min[axis] - A.max[axis]) <= 0.3 || Math.abs(A.min[axis] - B.max[axis]) <= 0.3)) {
          const sizes = [o1, o2].map((d) => [A.max[d] - A.min[d], B.max[d] - B.min[d]]);
          const near = sizes.every(([x, y]) => Math.abs(x - y) <= 3 && Math.min(x, y) > 5);
          if (!near) break;
          const offs = [o1, o2].map((d) => (B.min[d] + B.max[d]) / 2 - (A.min[d] + A.max[d]) / 2);
          const sameSize = sizes.every(([x, y]) => Math.abs(x - y) <= 0.3);
          const misaligned = offs.some((o) => Math.abs(o) > 0.2);
          if (sameSize && misaligned) {
            const mover = (statOf(ia)?.volume ?? 0) < (statOf(ib)?.volume ?? 0) ? ia : ib;
            const at: Vec3 = [0, 0, 0];
            [o1, o2].forEach((d, n) => (at[d] = mover === ib ? -offs[n] : offs[n]));
            const key = `align:${[ia, ib].sort().join('|')}:${offs.map((o) => o.toFixed(1)).join(',')}`;
            if (!answered.has(key))
              questions.push({
                id: key,
                key,
                source: 'analysis',
                text: t('I bordi di "{a}" e "{b}" sono sfalsati di {off} mm: li allineo?', { a: pname(ia), b: pname(ib), off: fmt(Math.max(...offs.map(Math.abs))) }),
                detail: t('Hanno la stessa sagoma: allineate, il pezzo montato avrà bordi continui.'),
                options: [
                  { id: 'yes', label: t('Sì, allinea'), ops: [{ op: 'move_part', id: mover, at }] },
                  { id: 'no', label: t('No, è voluto') },
                ],
              });
          } else if (!sameSize) {
            const diff = Math.max(...sizes.map(([x, y]) => Math.abs(x - y)));
            warnings.push(t('"{a}" e "{b}" hanno sagome quasi uguali ma diverse di {diff} mm: i bordi non combaciano e si vedrà un gradino.', { a: pname(ia), b: pname(ib), diff: fmt(diff) }));
          }
        }
        break;
      }
    }

  // 4. Perni: ce ne devono essere almeno due vicino ai bordi per ogni coppia
  for (const c of extras.connectors ?? []) {
    const spacing = design.printPlan.connection === 'snap' ? PEG_SPACING.snap : PEG_SPACING.glue;
    if (c.pegs >= 2 && (c.maxSpanMm ?? 0) > spacing * 1.5)
      warnings.push(
        t('Tra "{a}" e "{b}" c\'è un tratto di bordo di circa {mm} mm senza ganci: lì le parti possono aprirsi. Allarga quel bordo (almeno 6 mm) per far posto a un gancio intermedio.', {
          a: pname(c.a),
          b: pname(c.b),
          mm: c.maxSpanMm!,
        }),
      );
    if (c.pegs >= 2) continue;
    if (c.pegs === 1) warnings.push(t('Tra "{a}" e "{b}" c\'è spazio per un solo perno: il pezzo può ruotare. Allarga i bordi di contatto o aggiungi colla.', { a: pname(c.a), b: pname(c.b) }));
    else warnings.push(t('Tra "{a}" e "{b}" non ho potuto mettere perni: {reason}.', { a: pname(c.a), b: pname(c.b), reason: t(c.reason ?? 'spazio insufficiente', Object.fromEntries(Object.entries(c.reasonVars ?? {}).map(([k, v]) => [k, fmtNum(v, 1)]))) }));
  }

  /* ---- Campioni di prova: pezzi ritagliati attorno alle parti incerte ---- */
  if (parts.length) {
    const todo = pendingSamples(design, setup, Object.fromEntries(parts.map((p) => [p.id, { ...p.bbox, mesh: p.mesh }])));
    const key = `calib:${todo.map((s) => s.id).join(',')}`;
    if (todo.length && !answered.has(key)) {
      const count = todo.reduce((n, s) => n + (s.values?.length ?? 1), 0);
      questions.push({
        id: key,
        key,
        source: 'analysis',
        text: t('Ci sono parti mobili o incastri: vuoi stampare prima dei campioni di prova, ritagliati dal modello, per controllare i giochi e le misure?'),
        detail: t('{n} campioni: {tests}. Pochi minuti di stampa, poi scegli il campione migliore.', { n: count, tests: todo.map((s) => `${s.name} (${s.values?.length ?? 1})`).join(', ') }),
        options: [
          { id: 'yes', label: t('Sì, prepara i campioni'), hint: t('un piatto per materiale'), action: 'calibration' },
          { id: 'no', label: t('No, uso i valori consigliati') },
        ],
      });
    }
  }

  /* ---- Linee guida per stampante e materiali ---- */
  const tips: string[] = [];
  const nozzle = setup.nozzle ?? printer.nozzle ?? 0.4;
  const wall = minWall(nozzle, design.intendedUse.children);
  const partMat = (id: string) => filById.get(design.parts.find((x) => x.id === id)?.filamentId ?? '')?.material ?? 'PLA';
  const thin: string[] = [];
  for (const p of design.parts) {
    walkShape(p.shape, (node, ctx) => {
      if (node.op === 'box' && !ctx.subtractive && Math.min(...node.size) < wall - 0.01) thin.push(`${p.name} (${Math.min(...node.size)} mm)`);
    });
  }
  if (thin.length) {
    const vars = { wall: fmtNum(wall, 2, 0), nozzle: fmtNum(nozzle, 2, 0), parts: [...new Set(thin)].slice(0, 3).join(', ') + (thin.length > 3 ? '…' : '') };
    warnings.push(
      design.intendedUse.children
        ? t('Elementi più sottili del consigliato ({wall} mm con ugello {nozzle} mm, per bambini): {parts}.', vars)
        : t('Elementi più sottili del consigliato ({wall} mm con ugello {nozzle} mm): {parts}.', vars),
    );
  }

  const tall: string[] = [];
  for (const p of parts) {
    const sz = [0, 1, 2].map((k) => p.bbox.max[k] - p.bbox.min[k]);
    const name = design.parts.find((x) => x.id === p.id)?.name ?? p.id;
    const g = guideline(partMat(p.id));
    const foot = Math.min(sz[0], sz[1]);
    if (printer.kinematics === 'bedslinger' && sz[2] > 60 && sz[2] / Math.max(foot, 1) > 3) tall.push(`"${name}"`);
    if (g.warps && Math.max(sz[0], sz[1]) > 100) tips.push(t('"{name}" è grande in {material}: aggiungi un brim per evitare che gli angoli si sollevino.', { name, material: partMat(p.id) }));
  }

  if (tall.length) {
    warnings.push(
      tall.length === 1
        ? t('{parts} è alto e stretto: sulle stampanti a piatto mobile possono oscillare. Usa un brim o stampali coricati.', { parts: tall[0] })
        : t('{parts} sono alti e stretti: sulle stampanti a piatto mobile possono oscillare. Usa un brim o stampali coricati.', { parts: tall.join(', ') }),
    );
  }

  const articulated = design.joints.filter((j) => j.type !== 'slider');
  for (const j of articulated) {
    const name = design.parts.find((x) => x.id === j.partB)?.name ?? j.partB;
    if (j.axis === 'z' && j.type === 'hinge') warnings.push(t('La cerniera di "{name}" ha l\'asse verticale: stampata già montata funziona meglio con l\'asse parallelo al piatto.', { name }));
    if ([j.partA, j.partB].some((id) => partMat(id) === 'TPU')) warnings.push(t('La cerniera di "{name}" è in TPU: è flessibile, meglio PLA o PETG per le parti rigide.', { name }));
  }

  const usesSnap =
    (design.printPlan.strategy === 'separate' && (design.printPlan.connection === 'snap' || snapRotary.length > 0)) || articulated.some((j) => j.detent?.enabled);
  if (usesSnap) {
    const weak = [...new Set(design.parts.map((p) => partMat(p.id)))].filter((m) => !guideline(m).goodForSnap && m !== 'TPU');
    const hasPetg = setup.filaments.some((f) => guideline(f.material).goodForSnap);
    if (weak.length)
      tips.push(
        hasPetg
          ? t('Incastri e scatti in {materials} possono rompersi con l\'uso: per le parti che si muovono spesso usa il PETG che hai.', { materials: weak.join(', ') })
          : t('Incastri e scatti in {materials} possono rompersi con l\'uso: se puoi, per quelle parti usa PETG.', { materials: weak.join(', ') }),
      );
  }

  const fits = usesSnap || articulated.length > 0 || (design.printPlan.strategy === 'separate' && design.printPlan.connection !== 'none');
  for (const m of usedMaterials) {
    const g = guideline(m);
    if (fits && g.shrinkPct > 0.4) tips.push(t('{material} ritira circa lo {pct}%: per i pezzi da incastrare compensa la scala nello slicer (o fai i campioni di prova).', { material: m, pct: fmtNum(g.shrinkPct, 2, 0) }));
  }

  // Materiali che non aderiscono tra loro, stampati a contatto
  if (design.printPlan.strategy !== 'separate') {
    // Contatti veri dalla geometria (anche gli intarsi); senza, quelli tra facce affiancate.
    const contacts = extras.touching ? extras.touching.map(([a, b]) => ({ a, b })) : findContacts(parts.map((p) => ({ id: p.id, box: p.contactBox ?? p.bbox })));
    const bad = new Set<string>();
    for (const c of contacts) {
      const a = partMat(c.a), b = partMat(c.b);
      if (bondsPoorly(a, b)) bad.add([a, b].sort().join('|'));
    }
    for (const pair of bad) {
      const [a, b] = pair.split('|');
      warnings.push(t('{a} e {b} aderiscono male tra loro: stampati a contatto le parti possono staccarsi. Usa lo stesso materiale o stampale separate.', { a, b }));
    }
    // Correzione con un tocco: materiale della vicina o parti separate.
    questions.push(
      ...bondFixes(design, contacts.map((c) => [c.a, c.b] as [string, string]), setup.filaments, answered, {
        volume: (id) => statOf(id)?.volume ?? 0,
        linked,
        separateFeasible: !!estimates.find((e) => e.strategy === 'separate')?.feasible,
      }),
    );
  }

  /* ---- Supporti e adesione al piatto ---- */
  const printHints: Record<string, PrintHint> = {};
  if (extras.printStats) {
    const together = design.printPlan.strategy !== 'separate';
    // Le parti stampate già montate (cerniere, pulsanti) escono insieme anche con le parti separate.
    const linkedIds = new Set(linked.flat());
    const raw: { ids: string[]; s: BodyStats }[] = together
      ? extras.printStats.together.map((b) => ({ ids: b.partIds, s: b }))
      : [
          ...Object.entries(extras.printStats.parts)
            .filter(([id]) => !linkedIds.has(id))
            .map(([id, s]) => ({ ids: [id], s })),
          // Nel modello montato i blocchi includono anche le parti separate che li toccano: quelle si misurano da sole.
          ...extras.printStats.together
            .filter((b) => b.partIds.some((id) => linkedIds.has(id)))
            .map((b) => ({ ids: b.partIds.filter((id) => linkedIds.has(id)), s: b })),
        ];
    // Blocchi che contengono le stesse parti (es. una nocca staccata) diventano un unico corpo.
    const bodies: { ids: string[]; s: BodyStats }[] = [];
    for (const b of raw) {
      const hit = bodies.find((x) => x.ids.some((id) => b.ids.includes(id)));
      if (!hit) {
        bodies.push({ ids: [...b.ids], s: { ...b.s, overhang: [...b.s.overhang] } });
        continue;
      }
      for (const id of b.ids) if (!hit.ids.includes(id)) hit.ids.push(id);
      hit.s = {
        contactArea: hit.s.contactArea + b.s.contactArea,
        overhang: hit.s.overhang.map((a, i) => a + b.s.overhang[i]),
        height: Math.max(hit.s.height, b.s.height),
        floating: hit.s.floating || b.s.floating,
        bridges: [...(hit.s.bridges ?? []), ...(b.s.bridges ?? [])],
      };
    }
    const ownedMaterials = setup.filaments.map((f) => f.material);
    const canSwap = !!printer.multi && setup.hasMulti;
    for (const { ids, s } of bodies) {
      if (!ids.length) continue;
      const names = ids.map((id) => `"${pname(id)}"`).join(', ');
      const mats = [...new Set(ids.map((id) => partMat(id)))];
      const deg = Math.min(...mats.map((m) => guideline(m).overhangDeg));
      const bridge = Math.min(...mats.map((m) => guideline(m).bridgeMm));
      const over = overhangBeyond(s, deg, bridge);
      const supports = needsSupports(s, mats);
      const side = Math.sqrt(Math.max(s.contactArea, 1));
      const unstable = !s.floating && (s.contactArea < MIN_CONTACT_MM2 || s.height > MAX_SLENDERNESS * side);
      let interfaceFilamentId: string | undefined;
      if (supports && mats.length === 1) {
        const multiNozzle = !!printer.multi?.multiNozzle;
        const partner = supportInterfaceFor(mats[0], ownedMaterials, multiNozzle);
        if (!partner && plaSupportWeakensPetg(mats[0], ownedMaterials, multiNozzle))
          tips.push(t('Per i supporti di {names} (in PETG) non uso il PLA: con un solo ugello, negli strati in cui si alternano i due materiali la temperatura scende e il PETG vicino diventa fragile e si può dividere. Meglio supporti in PETG con un piccolo distacco.', { names }));
        // Con un ugello solo il cambio di materiale aggiunge la torre di spurgo: conviene solo con molti supporti.
        const worth = multiNozzle || over >= SUPPORT_INTERFACE_MIN_MM2;
        if (partner && canSwap && worth) interfaceFilamentId = setup.filaments.find((f) => f.material === partner)?.id;
        if (partner && canSwap && !worth)
          tips.push(t('Per i supporti di {names} non uso il {b} come interfaccia: sono pochi, e con un ugello solo il cambio di filamento aggiungerebbe la torre di spurgo e tempo di stampa. Si staccano bene anche così.', { b: partner, names }));
        else if (partner)
          tips.push(
            canSwap
              ? t('Hai sia {a} che {b}: per i supporti di {names} uso il {b} come interfaccia, così si staccano puliti (non si attacca al {a}). L\'ho impostato nel file per lo slicer: Supporti → Filamento per l\'interfaccia.', { a: mats[0], b: partner, names })
              : t('Hai sia {a} che {b}: con un sistema multicolore potresti stampare l\'interfaccia dei supporti di {names} in {b}, che non si attacca al {a} e si stacca facilmente.', { a: mats[0], b: partner, names }),
          );
      }
      if (s.floating)
        warnings.push(
          ids.length === 1
            ? t('{names} non poggia sul piatto: nella stampa va sostenuto dai supporti (li ho attivati nel file per lo slicer).', { names })
            : t('{names} non poggiano sul piatto: nella stampa vanno sostenuti dai supporti (li ho attivati nel file per lo slicer).', { names }),
        );
      else if (supports)
        tips.push(
          t('{names}: circa {area} cm² di sporgenze oltre {deg}°. Ho attivato i supporti ad albero nel file per lo slicer (i ponti fino a {bridge} mm si stampano anche senza).', {
            names,
            area: fmtNum(over / 100, 1),
            deg,
            bridge,
          }),
        );
      if (unstable && ids.length > 1)
        warnings.push(
          t('{names} appoggiano sul piatto solo per {area} mm²: durante la stampa possono staccarsi o oscillare. Ho aggiunto un brim di {brim} mm nel file per lo slicer; se sono alte e sottili, tienile con i supporti o stampale coricate.', {
            names,
            area: Math.round(s.contactArea),
            brim: SMALL_PART_BRIM_MM,
          }),
        );
      else if (unstable)
        warnings.push(
          t('{names} appoggia sul piatto solo {area} mm²: durante la stampa può staccarsi o oscillare. Ho aggiunto un brim di {brim} mm nel file per lo slicer; se è alta e sottile, tienila con i supporti o stampala coricata.', {
            names,
            area: Math.round(s.contactArea),
            brim: SMALL_PART_BRIM_MM,
          }),
        );
      // Pezzi grandi e piatti in materiali che si imbarcano (o PETG, il cui brim sul PEI ruvido si toglie male): orecchie agli angoli.
      const big = s.contactArea > LARGE_FLAT_MM2 && s.height < LARGE_FLAT_MAX_H;
      const warpy = mats.some((m) => guideline(m).warps);
      const petg = mats.some((m) => m.startsWith('PETG'));
      const ears = (unstable && petg) || (big && (warpy || petg));
      if (big && (warpy || petg))
        tips.push(
          ids.length === 1
            ? t('{names} è grande e piatto: per evitare che gli angoli si sollevino ho messo le “orecchie” anti-sollevamento nel file per lo slicer. Si staccano facilmente a fine stampa.', { names })
            : t('{names} sono grandi e piatti: per evitare che gli angoli si sollevino ho messo le “orecchie” anti-sollevamento nel file per lo slicer. Si staccano facilmente a fine stampa.', { names }),
        );
      for (const id of ids) printHints[id] = { supports, brim: unstable || ears ? SMALL_PART_BRIM_MM : 0, interfaceFilamentId, ears: ears || undefined };
    }
  }

  /* ---- Posizione sul piatto (core/geometry/orient.ts) ---- */
  for (const g of extras.printStats?.orient ?? []) {
    const pick = g.options[g.chosen];
    if (!pick) continue;
    const names = g.key === '*' ? `"${design.name}"` : `"${pname(g.key)}"`;
    const density = material(partMat(g.partIds[0] ?? '')).density;
    const grams = (o: OrientOption) => Math.round(supportGrams(o.supportMm3, density));
    const drawn = g.options.find((o) => isDesignDown(o.down));
    if (drawn && !isDesignDown(pick.down) && !design.printPlan.orient?.[g.key])
      tips.push(
        t('Per stampare {names} lo appoggio {position}: circa {g} g di supporti invece di {g0} g nella posizione del disegno. Nel file per lo slicer è già girato; puoi cambiare posizione nella scheda Stampa.', {
          names,
          position: orientLabel(pick.down),
          g: grams(pick),
          g0: grams(drawn),
        }),
      );
    if (pick.risky.length) {
      const worst = [...pick.risky].sort((a, b) => b.height / b.width - a.height / a.width)[0];
      warnings.push(
        t('{names}: in questa posizione i supporti arrivano a {h} mm sotto una zona larga circa {w} mm. Supporti così alti e stretti possono piegarsi o staccarsi a metà stampa. Scegli un\'altra posizione nella scheda Stampa, oppure chiedi all\'assistente di inclinare di più quella parete o di aggiungere un rinforzo sotto.', {
          names,
          h: Math.round(worst.height),
          w: Math.round(worst.width),
        }),
      );
      // Domanda a opzioni (zero token): passare alla posizione migliore senza supporti fragili.
      const safe = g.options.filter((o) => o.fits && !o.risky.some(isRisky)).sort((a, b) => a.score - b.score)[0];
      const key = `orient:${g.key}:${pick.down.map((v) => v.toFixed(2)).join(',')}`;
      if (safe && !answered.has(key))
        questions.push({
          id: key,
          key,
          source: 'analysis',
          text: t('Cambio posizione sul piatto per {names}?', { names }),
          detail:
            grams(safe) > 0
              ? t('{position}: circa {g} g di supporti, senza zone fragili.', { position: capitalize(orientLabel(safe.down)), g: grams(safe) })
              : t('{position}: senza supporti.', { position: capitalize(orientLabel(safe.down)) }),
          options: [
            { id: 'yes', label: t('Sì, appoggialo {position}', { position: orientLabel(safe.down) }), ops: [{ op: 'set_plan', orient: { key: g.key, down: safe.down } }] },
            { id: 'no', label: t('No, lo sistemo io') },
          ],
        });
    }
  }

  // PLA e PETG nello stesso piatto (multicolore o interfaccia dei supporti): finestra di temperatura comune
  {
    const together = design.printPlan.strategy !== 'separate';
    const fams = new Set<string>();
    if (together) for (const m of usedMaterials) fams.add(m.startsWith('PLA') ? 'PLA' : m.startsWith('PETG') ? 'PETG' : m);
    for (const h of Object.values(printHints)) {
      const f = h.interfaceFilamentId && setup.filaments.find((x) => x.id === h.interfaceFilamentId);
      if (f) fams.add(f.material.startsWith('PLA') ? 'PLA' : f.material.startsWith('PETG') ? 'PETG' : f.material);
    }
    if (fams.has('PLA') && fams.has('PETG'))
      tips.push(t('Nello stesso piatto ci sono PLA e PETG: lo slicer vuole temperature compatibili. Usa circa {petg} °C per il PETG e {pla} °C per il PLA, anche nelle varianti per ugello indurito o ad alto flusso del profilo.', { petg: MIXED_PLA_PETG_C.PETG, pla: MIXED_PLA_PETG_C.PLA }));
  }

  // Torre di spurgo: zona lasciata libera sul piatto
  const zone = plateKeepFree(design, setup, printer);
  if (zone)
    tips.push(
      t('Torre di spurgo: ho lasciato libera la zona {x1}–{x2} × {y1}–{y2} mm, dove {slicer} la mette di solito (nell\'anteprima è il riquadro a righe). Se la sposti nello slicer, tienila lontana dal modello.', {
        x1: Math.round(zone.x),
        x2: Math.round(zone.x + zone.w),
        y1: Math.round(zone.y),
        y2: Math.round(zone.y + zone.d),
        slicer: printer.slicer,
      }),
    );

  const materialNotes = [...usedMaterials].map((m) => {
    const g = guideline(m);
    return { material: m, nozzleC: g.nozzleC, bedC: g.bedC, tips: g.tips.map((x) => t(x)) };
  });

  const summary = recommended
    ? t('Consigliato: {strategy} · {time} · {grams} g', { strategy: t(STRATEGY_LABEL[recommended.strategy]), time: fmtTime(recommended.timeS), grams: recommended.filamentG.toFixed(0) }) +
      (recommended.wasteG >= 1 ? t(' (+{waste} g scarto)', { waste: recommended.wasteG.toFixed(0) }) : '')
    : parts.length
      ? t('Nessuna strategia di stampa possibile con la configurazione attuale.')
      : '';

  if (extras.motion) {
    warnings.push(...motionWarnings(design, extras.motion));
    questions.push(...motionFixes(design, extras.motion, answered, { jointModes: modes, separateFeasible: !!estimates.find((e) => e.strategy === 'separate')?.feasible }));
  }
  const trapped = trappedAdvice(design, extras.printStats?.trapped, answered);
  warnings.push(...trapped.warnings);
  questions.push(...trapped.questions);
  const colorLimit = tooManyColors(design, printer, setup);
  if (colorLimit) {
    warnings.unshift(colorLimit);
    questions.push(...colorFixes(design, setup, printer, answered, { estimates, proposed: proposedStrategy, detail: colorLimit }));
  }
  return { estimates, recommended, questions, warnings, tips, materialNotes, summary, printHints, motion: extras.motion ?? undefined };
}

/** Come è appoggiato il pezzo rispetto al disegno, in parole semplici (per frasi come «lo appoggio …»).
 *  Destra e davanti come nella vista 3D: la camera guarda verso +Y, quindi il davanti è −Y e la destra +X. */
export function orientLabel(down: Vec3): string {
  const [x, y, z] = down;
  if (z < -0.996) return t('come l\'hai disegnato');
  if (z > 0.996) return t('capovolto');
  if (Math.abs(z) < 0.05 && (Math.abs(x) > 0.996 || Math.abs(y) > 0.996)) {
    if (x > 0.996) return t('coricato sul fianco destro');
    if (x < -0.996) return t('coricato sul fianco sinistro');
    if (y > 0.996) return t('coricato sul retro');
    return t('coricato sul davanti');
  }
  return t('su una faccia inclinata');
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
