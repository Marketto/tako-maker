import type { Design, PrinterSpec, Question, UserSetup } from '../core/types';
import { motionSummary } from '../core/analysis/motion';
import { overallSize } from '../core/analysis/size';
import type { MotionReport } from '../core/kinematics/motion';
import { applyOps, DesignError, type DesignOp } from '../core/design/ops';
import type { AnalysisReport } from '../core/analysis';
import type { ButtonReport, ConnectorReport, DetentReport, OverlapReport, PrintStats } from '../core/geometry/evaluate';
import type { JointModes } from '../core/design/links';
import type { PartStat } from '../core/analysis/estimate';
import { fmtTime, STRATEGY_LABEL } from '../core/analysis/estimate';
import type { ServerTool, ToolDef } from './client';
import { LIMITS, SEARCH_DOMAINS } from './config';
import { CATALOG_TOPICS, catalogText } from '../data/catalog';

/* Strumenti esposti all'AI. Tutti tranne web_search girano nel browser:
   costano zero e restituiscono risposte compatte per risparmiare token. */

export interface SearchResult {
  title: string;
  url: string;
  site: string;
  author?: string;
  license: string;
  summary: string;
  printInPlace?: boolean;
}

export interface ToolEnv {
  design(): Design;
  commit(d: Design, summary?: string): void;
  setup: UserSetup;
  printer: PrinterSpec;
  /** Calcola la geometria (Web Worker) e restituisce statistiche per parte. */
  evaluate(d: Design): Promise<{ parts: PartStat[]; errors: string[]; connectors?: ConnectorReport[]; overlaps?: OverlapReport[]; buttons?: ButtonReport[]; printStats?: PrintStats; jointModes?: JointModes; detents?: DetentReport[]; touching?: [string, string][]; motion?: MotionReport | null }>;
  /** Istantanea del modello (PNG base64) per il controllo visivo dell'AI; assente se disattivato. */
  snapshot?(parts: PartStat[]): string | null;
  analyze(d: Design, parts: PartStat[], extras?: { connectors?: ConnectorReport[]; overlaps?: OverlapReport[]; buttons?: ButtonReport[]; printStats?: PrintStats; jointModes?: JointModes; detents?: DetentReport[]; touching?: [string, string][]; motion?: MotionReport | null }): AnalysisReport;
}

export const TOOL_DEFS: Record<string, ToolDef | ServerTool> = {
  web_search: {
    type: 'web_search_20250305',
    name: 'web_search',
    max_uses: LIMITS.maxSearchUses,
    allowed_domains: SEARCH_DOMAINS,
  },
  // Schede tecniche di prodotti reali (mobili, apparecchi): stessa ricerca web, senza limiti di sito.
  cerca_misure: {
    type: 'web_search_20250305',
    name: 'web_search',
    max_uses: LIMITS.maxSpecSearchUses,
  },
  show_results: {
    name: 'show_results',
    description: 'Mostra all’utente i modelli trovati, come schede selezionabili. Chiamalo una sola volta alla fine della ricerca.',
    input_schema: {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          maxItems: 6,
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              url: { type: 'string' },
              site: { type: 'string' },
              author: { type: 'string' },
              license: { type: 'string', description: 'Es. "CC BY 4.0", oppure "?" se non chiara' },
              summary: { type: 'string', description: 'Una frase in italiano' },
              printInPlace: { type: 'boolean' },
            },
            required: ['title', 'url', 'site', 'license', 'summary'],
          },
        },
      },
      required: ['results'],
    },
  },
  edit_design: {
    name: 'edit_design',
    description:
      'Modifica il modello con una lista di operazioni del Design DSL. Le modifiche sono atomiche: se una operazione non è valida nessuna viene applicata e ricevi l’errore. In caso di successo ricevi ingombri delle parti e analisi di stampa.',
    input_schema: {
      type: 'object',
      properties: {
        ops: { type: 'array', items: { type: 'object', properties: { op: { type: 'string', description: 'Nome dell’operazione' } }, required: ['op'] }, description: 'Operazioni: set_meta, add_part, update_part, move_part, remove_part, add_joint, update_joint, remove_joint, set_plan' },
        summary: { type: 'string', description: 'Descrizione brevissima della modifica, per la cronologia (es. "schermo più grande")' },
      },
      required: ['ops'],
    },
  },
  ask_user: {
    name: 'ask_user',
    description: 'Fai UNA domanda all’utente: con poche opzioni brevi, oppure con `free_text` per farti scrivere misure o dettagli (le opzioni allora sono facoltative, es. «Non so misurarlo»). Usalo se la scelta cambia molto il risultato o se manca una misura critica.',
    input_schema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: { type: 'array', maxItems: 5, items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' } }, required: ['id', 'label'] } },
        multi: { type: 'boolean' },
        free_text: { type: 'boolean', description: 'true = l’utente può scrivere la risposta (misure, modello esatto…)' },
      },
      required: ['question'],
    },
  },
  consulta_catalogo: {
    name: 'consulta_catalogo',
    description: 'Regole pratiche provate in stampa (misure, giochi, forme) per molle, cerniere, scatti, perni, fermi, click, guide, pareti, imbarcamento, supporti, parti sottili, orientamento, multimateriale, file per lo slicer e diagnosi. Chiamalo prima di disegnare un meccanismo o rispondere a un problema di stampa.',
    input_schema: {
      type: 'object',
      properties: { argomenti: { type: 'array', items: { type: 'string', enum: CATALOG_TOPICS }, description: 'Argomenti da leggere (vuoto = tutti)' } },
    },
  },
  print_report: {
    name: 'print_report',
    description: 'Stime locali per ogni strategia di stampa (tempo, grammi, scarto, fattibilità) e avvisi.',
    input_schema: { type: 'object', properties: {} },
  },
};

export function toolsFor(names: string[]): (ToolDef | ServerTool)[] {
  return names.map((n) => TOOL_DEFS[n]).filter(Boolean);
}

/** Riassunto compatto dell'analisi da rimandare all'AI. */
export function reportText(r: AnalysisReport): string {
  const lines = r.estimates.map(
    (e) => `- ${STRATEGY_LABEL[e.strategy]}: ${e.feasible ? `${fmtTime(e.timeS)}, ${e.filamentG.toFixed(0)} g, scarto ${e.wasteG.toFixed(0)} g, piatti ${e.plates}` : `non possibile (${e.reason})`}`,
  );
  if (r.warnings.length) lines.push(...r.warnings.map((w) => `! ${w}`));
  if (r.motion?.joints.length) lines.push(motionSummary(r.motion));
  return lines.join('\n');
}

export function partsText(d: Design, parts: PartStat[], setup: UserSetup): string {
  const fil = new Map(setup.filaments.map((f) => [f.id, `${f.material} ${f.colorName}`]));
  return parts
    .map((p) => {
      const name = d.parts.find((x) => x.id === p.id)?.name ?? p.id;
      const size = [0, 1, 2].map((k) => (p.bbox.max[k] - p.bbox.min[k]).toFixed(0)).join('×');
      return `${p.id} "${name}" ${size} mm, ${fil.get(p.filamentId ?? '') ?? 'senza filamento'}`;
    })
    .join('; ');
}

/** Parti e analisi in testo per l'AI (usato anche dall'app per il connettore). */
export function analysisText(d: Design, parts: PartStat[], setup: UserSetup, r: AnalysisReport): string {
  const all = overallSize(parts);
  const size = all ? `\nOggetto finito (montato): ${all.size.map((v) => v.toFixed(0)).join('×')} mm (larghezza×profondità×altezza)` : '';
  return `Parti: ${partsText(d, parts, setup)}${size}\nAnalisi:\n${reportText(r)}\n${r.summary}`;
}

export type ToolOutcome =
  | { kind: 'result'; content: string; isError?: boolean; /** PNG base64 del modello, per il controllo visivo. */ image?: string }
  | { kind: 'question'; question: Question }
  | { kind: 'results'; results: SearchResult[] };

/** Le scelte sugli elementi da acquistare spettano all'utente: l'AI non può impostarle. */
export function withoutUserChoices(o: DesignOp): DesignOp {
  // Il corpo snodato lo applica l'app dopo la conferma dell'utente: dall'assistente arriva solo come proposta.
  if (o && o.op === 'flexi') {
    const { op: _op, ...prop } = o;
    return { op: 'suggest_flexi', ...prop };
  }
  if (o && o.op === 'update_hardware' && o.patch && 'decision' in o.patch) {
    const { decision: _d, ...patch } = o.patch;
    return { ...o, patch };
  }
  // Sporgenza e risposta dei pulsanti le sceglie l'utente (domande dell'app).
  const bare = <T extends { protrusionMm?: number; feel?: unknown }>(b: T): T => {
    const { protrusionMm: _p, feel: _f, ...rest } = b;
    return rest as T;
  };
  if (o && o.op === 'add_part' && o.part?.button) return { ...o, part: { ...o.part, button: bare(o.part.button) } };
  if (o && o.op === 'update_part' && o.button) return { ...o, button: bare(o.button) };
  return o;
}

export async function runTool(name: string, input: unknown, env: ToolEnv): Promise<ToolOutcome> {
  const args = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case 'edit_design': {
      const ops = Array.isArray(args.ops) ? (args.ops as DesignOp[]).map(withoutUserChoices) : [];
      if (!ops.length) return { kind: 'result', content: 'Nessuna operazione ricevuta.', isError: true };
      let next: Design;
      try {
        next = applyOps(env.design(), ops, new Set(env.setup.filaments.map((f) => f.id)));
      } catch (e) {
        const msg = e instanceof DesignError ? e.message : `Operazioni non valide: ${(e as Error).message}`;
        return { kind: 'result', content: msg, isError: true };
      }
      const ev = await env.evaluate(next);
      if (ev.errors.length) return { kind: 'result', content: `Geometria non valida: ${ev.errors.join(' | ')}`, isError: true };
      env.commit(next, typeof args.summary === 'string' ? args.summary : undefined);
      const report = env.analyze(next, ev.parts, ev);
      let image: string | undefined;
      try {
        image = env.snapshot?.(ev.parts) ?? undefined;
      } catch {
        image = undefined; // l'istantanea è un aiuto: se fallisce si prosegue senza
      }
      const all = overallSize(ev.parts);
      const size = all ? `\nOggetto finito (montato): ${all.size.map((v) => v.toFixed(0)).join('×')} mm (larghezza×profondità×altezza)` : '';
      return { kind: 'result', content: `OK. Parti: ${partsText(next, ev.parts, env.setup)}${size}\nAnalisi:\n${reportText(report)}`, image };
    }
    case 'consulta_catalogo': {
      const topics = Array.isArray(args.argomenti) ? args.argomenti.map(String) : undefined;
      return { kind: 'result', content: catalogText(topics) };
    }
    case 'print_report': {
      const d = env.design();
      const ev = await env.evaluate(d);
      return { kind: 'result', content: reportText(env.analyze(d, ev.parts, ev)) };
    }
    case 'ask_user': {
      const opts = Array.isArray(args.options) ? (args.options as { id: string; label: string }[]) : [];
      const text = String(args.question ?? '');
      const options = opts.slice(0, 5).map((o) => ({ id: String(o.id), label: String(o.label) }));
      const freeText = !!args.free_text || options.length < 2;
      return {
        kind: 'question',
        question: { id: `agent:${Date.now()}`, key: `agent:${text}`, text, options, multi: !!args.multi && !freeText, ...(freeText ? { freeText } : {}), source: 'agent' },
      };
    }
    case 'show_results': {
      const list = Array.isArray(args.results) ? (args.results as SearchResult[]) : [];
      return { kind: 'results', results: list.filter((r) => r && /^https:\/\//.test(r.url)).slice(0, 6) };
    }
    default:
      return { kind: 'result', content: `Strumento sconosciuto: ${name}`, isError: true };
  }
}
