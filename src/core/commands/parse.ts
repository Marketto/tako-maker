/* Comandi rapidi: richieste semplici in chat (colore, nome, elimina, scala, ruota, sposta)
   eseguite dall'app senza chiamare l'AI. Il riconoscimento è prudente: si accetta solo un
   messaggio che è tutto un comando chiaro; il resto va all'assistente come prima.
   Lingue: italiano e inglese. Le risposte per l'utente le traduce chi chiama (t()). */
import type { Design, Filament, ShapeNode, Vec3 } from '../types';
import type { DesignOp } from '../design/ops';
import { shapeBounds } from '../design/bounds';

export type CommandResult =
  | { kind: 'ops'; ops: DesignOp[]; reply: Reply }
  | { kind: 'undo' }
  /** Comando riconosciuto ma non eseguibile senza l'assistente (es. parte con giunti da spostare). */
  | { kind: 'refuse'; reply: Reply };

/** Risposta da tradurre: chiave italiana di t() e valori dei segnaposti. */
export interface Reply {
  key: ReplyKey;
  vars?: Record<string, string | number>;
}

export type ReplyKey =
  | 'color'
  | 'colorAll'
  | 'rename'
  | 'renameModel'
  | 'remove'
  | 'scale'
  | 'rotate'
  | 'move'
  | 'needsAiJoints'
  | 'needsAiScale'
  | 'noColor';

const strip = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/[^\p{L}\p{N}%°.,\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Toglie cortesie e punteggiatura finale: «per favore puoi colorare…» → «colorare…». */
function clean(text: string): string {
  // Virgole e punti solo dentro i numeri (1,5 mm); altrove sono pause della frase.
  let s = strip(text).replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(per favore|perfavore|please|ehi|ciao|ok|dai)\s+/, '');
  s = s.replace(/^(puoi|potresti|mi|riesci a|can you|could you|please)\s+/, '');
  s = s.replace(/\s+(per favore|please|grazie|thanks)$/, '');
  return s.replace(/\s+/g, ' ').trim();
}

const stem = (w: string) => {
  let x = w.replace(/(chi|che)$/, 'c').replace(/(ghi|ghe)$/, 'g');
  if (x.length > 4) x = x.replace(/[aeio]$/, '');
  return x;
};

const EN_COLORS: Record<string, string> = {
  red: 'rosso', blue: 'blu', green: 'verde', yellow: 'giallo', orange: 'arancione', black: 'nero', white: 'bianco', grey: 'grigio', gray: 'grigio',
  pink: 'rosa', purple: 'viola', violet: 'viola', brown: 'marrone', gold: 'oro', silver: 'argento', beige: 'beige', light: 'chiaro', dark: 'scuro',
};

/** Filamento il cui nome di colore corrisponde alle parole date (es. «rossa», «verde oliva», «red»). */
export function findFilament(words: string, filaments: Filament[], material?: string): Filament | null {
  const want = strip(words)
    .split(' ')
    .filter((w) => w && !['di', 'in', 'il', 'la', 'lo', 'del', 'della', 'colore', 'color', 'the', 'to', 'a'].includes(w))
    .map((w) => stem(EN_COLORS[w] ?? w));
  if (!want.length) return null;
  const mat = material?.toUpperCase();
  const scored = filaments
    .filter((f) => !mat || f.material.toUpperCase() === mat)
    .map((f) => {
      const have = strip(f.colorName).split(' ').map(stem);
      if (!want.every((w) => have.includes(w) || w === stem(strip(f.material)))) return null;
      return { f, extra: have.length - want.filter((w) => have.includes(w)).length };
    })
    .filter((x): x is { f: Filament; extra: number } => !!x)
    .sort((a, b) => a.extra - b.extra);
  return scored[0]?.f ?? null;
}

/** Parte nominata nel testo: nome intero, oppure una parola distintiva (≥ 4 lettere) di una sola parte. */
export function findPart(text: string, d: Design): string | null {
  const s = ` ${strip(text)} `;
  const full = d.parts
    .map((p) => ({ id: p.id, n: strip(p.name) }))
    .filter((p) => p.n && s.includes(` ${p.n} `))
    .sort((a, b) => b.n.length - a.n.length);
  if (full.length) return full[0].id;
  const byId = d.parts.find((p) => s.includes(` ${strip(p.id).replace(/_/g, ' ')} `));
  if (byId) return byId.id;
  const words = new Map<string, string[]>();
  for (const p of d.parts)
    for (const w of new Set(strip(p.name).split(' ').filter((w) => w.length >= 4))) words.set(stem(w), [...(words.get(stem(w)) ?? []), p.id]);
  const hits = new Set<string>();
  for (const w of s.trim().split(' ')) {
    const ids = words.get(stem(w));
    if (ids?.length === 1) hits.add(ids[0]);
  }
  return hits.size === 1 ? [...hits][0] : null;
}

/** Come findPart, ma il testo deve essere solo il nome della parte (con l'articolo): niente frasi più lunghe. */
export function partExact(text: string, d: Design): string | null {
  const t = strip(text).replace(/^(il|lo|la|i|gli|le|l|the|my|mio|mia)\s+/, '').trim();
  if (!t || t.split(' ').length > 4) return null;
  const id = findPart(t, d);
  if (!id) return null;
  const p = d.parts.find((x) => x.id === id)!;
  const name = strip(p.name);
  const words = name.split(' ').map(stem);
  // Il testo deve essere il nome, l'id o parole del nome (es. «ruota» per «Ruota anteriore»).
  return t === name || t === strip(p.id).replace(/_/g, ' ') || t.split(' ').every((w) => words.includes(stem(w))) ? id : null;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const num = (s: string) => parseFloat(s.replace(',', '.'));

/** Parte senza giunti, pulsanti o campioni: si può trasformare da sola senza scollegare niente. */
const free = (d: Design, id: string) => !d.joints.some((j) => j.partA === id || j.partB === id) && !d.parts.find((p) => p.id === id)?.button;

const wrap = (shape: ShapeNode, extra: Partial<ShapeNode>): ShapeNode => ({ op: 'union', children: [shape], ...extra }) as ShapeNode;

function centerOf(shape: ShapeNode): Vec3 | null {
  const b = shapeBounds(shape);
  return b ? ([0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as Vec3) : null;
}

const DIRS: [RegExp, Vec3][] = [
  [/^(a destra|destra|right|to the right)$/, [1, 0, 0]],
  [/^(a sinistra|sinistra|left|to the left)$/, [-1, 0, 0]],
  [/^(avanti|in avanti|davanti|forward|front)$/, [0, -1, 0]],
  [/^(indietro|dietro|back|backward|backwards)$/, [0, 1, 0]],
  [/^(su|in su|in alto|sopra|up)$/, [0, 0, 1]],
  [/^(giu|in giu|in basso|sotto|down)$/, [0, 0, -1]],
];

type Rule = (s: string, raw: string, d: Design, filaments: Filament[]) => CommandResult | null;

const undoRule: Rule = (s): CommandResult | null => (/^(annulla|annulla l ultima modifica|torna indietro|undo)$/.test(s) ? { kind: 'undo' } : null);

/** Testo originale (con maiuscole e accenti) della coda del messaggio lunga quanto `tail`. */
const original = (raw: string, tail: string) => raw.trim().replace(/[.!?]+$/, '').trim().slice(-tail.length).trim();

const renameModel: Rule = (s, raw): CommandResult | null => {
  const m = s.match(/^(?:chiama|rinomina|intitola) (?:il )?(?:modello|progetto) (?:in |come )?(.+)$/) ?? s.match(/^(?:rename|call) the (?:model|project) (?:to |as )?(.+)$/);
  if (!m) return null;
  const name = original(raw, m[1]);
  return { kind: 'ops', ops: [{ op: 'set_meta', name }], reply: { key: 'renameModel', vars: { name } } };
};

const renamePart: Rule = (s, raw, d): CommandResult | null => {
  const m = s.match(/^(?:rinomina|chiama) (.+?) (?:in|come) (.+)$/) ?? s.match(/^rename (.+?) (?:to|as) (.+)$/);
  const id = m && partExact(m[1], d);
  if (!m || !id) return null;
  const name = original(raw, m[2]);
  return { kind: 'ops', ops: [{ op: 'update_part', id, name }], reply: { key: 'rename', vars: { part: d.parts.find((p) => p.id === id)!.name, name } } };
};

const scaleRule: Rule = (s, _raw, d): CommandResult | null => {
  let m: RegExpMatchArray | null;
  let factor: number | null = null;
  if ((m = s.match(new RegExp(`^(?:fallo |rendilo |fai |make it )?(?:piu grande|ingrandisci(?:lo)?|bigger|larger|scale up) (?:del |di |by )?${NUM} ?%$`)))) factor = 1 + num(m[1]) / 100;
  else if ((m = s.match(new RegExp(`^(?:fallo |rendilo |fai |make it )?(?:piu piccolo|rimpicciolisci(?:lo)?|riduci(?:lo)?|smaller|scale down) (?:del |di |by )?${NUM} ?%$`)))) factor = 1 - num(m[1]) / 100;
  else if (/^(raddoppia|raddoppialo|doppio|double it|double the size)$/.test(s)) factor = 2;
  else if (/^(dimezza|dimezzalo|half|halve it|half the size)$/.test(s)) factor = 0.5;
  else if ((m = s.match(new RegExp(`^(?:fallo |rendilo |fai |make it |scala a |scale to )?(alto|largo|lungo|profondo|tall|wide|long|deep) ${NUM} ?(mm|cm)$`)))) {
    const all = d.parts.map((p) => shapeBounds(p.shape));
    if (!all.length || all.some((b) => !b)) return { kind: 'refuse', reply: { key: 'needsAiScale' } };
    const axis = /alto|tall/.test(m[1]) ? 2 : /largo|wide/.test(m[1]) ? 0 : 1;
    const lo = Math.min(...all.map((b) => b!.min[axis])), hi = Math.max(...all.map((b) => b!.max[axis]));
    if (hi - lo > 0) factor = (num(m[2]) * (m[3] === 'cm' ? 10 : 1)) / (hi - lo);
  }
  if (factor === null || !(factor > 0.1 && factor <= 10) || !d.parts.length) return null;
  if (d.parts.some((p) => p.button) || d.hardware?.length || d.samples?.length) return { kind: 'refuse', reply: { key: 'needsAiScale' } };
  const f = Math.round(factor * 1000) / 1000;
  const r2 = (v: number) => Math.round(v * f * 100) / 100;
  const ops: DesignOp[] = [
    ...d.parts.map((p) => ({ op: 'update_part' as const, id: p.id, shape: wrap(p.shape, { scale: f }) })),
    ...d.joints.map((j) => ({ op: 'update_joint' as const, id: j.id, patch: { origin: j.origin.map(r2) as Vec3, ...(j.radius ? { radius: r2(j.radius) } : {}), ...(j.length ? { length: r2(j.length) } : {}) } })),
  ];
  return { kind: 'ops', ops, reply: { key: 'scale', vars: { pct: Math.round(f * 100) } } };
};

const rotateRule: Rule = (s, _raw, d): CommandResult | null => {
  const m = s.match(new RegExp(`^(?:ruota|gira|rotate|turn) (.+?) (?:di |by )?${NUM} ?(?:°|gradi|deg|degrees)( in avanti| indietro| di lato| forward| backward| sideways)?$`));
  const id = m && partExact(m[1], d);
  if (!m || !id) return null;
  const part = d.parts.find((p) => p.id === id)!;
  if (!free(d, id)) return { kind: 'refuse', reply: { key: 'needsAiJoints', vars: { part: part.name } } };
  const c = centerOf(part.shape);
  if (!c) return { kind: 'refuse', reply: { key: 'needsAiScale' } };
  const deg = num(m[2]);
  const how = m[3]?.trim() ?? '';
  const rot: Vec3 = /avanti|forward/.test(how) ? [deg, 0, 0] : /indietro|backward/.test(how) ? [-deg, 0, 0] : /lato|sideways/.test(how) ? [0, deg, 0] : [0, 0, deg];
  const shape = wrap(wrap(part.shape, { at: [-c[0], -c[1], -c[2]] }), { rot, at: c });
  return { kind: 'ops', ops: [{ op: 'update_part', id, shape }], reply: { key: 'rotate', vars: { part: part.name, deg } } };
};

const moveRule: Rule = (s, _raw, d): CommandResult | null => {
  let name: string, amount: number, unit: string, where: string;
  let m = s.match(new RegExp(`^(?:sposta|muovi|move) (.+?) (?:di |by )?${NUM} ?(mm|cm) (.+)$`));
  if (m) [name, amount, unit, where] = [m[1], num(m[2]), m[3], m[4]];
  else if ((m = s.match(new RegExp(`^(alza|abbassa|raise|lower) (.+?) (?:di |by )?${NUM} ?(mm|cm)$`)))) [where, name, amount, unit] = [/alza|raise/.test(m[1]) ? 'su' : 'giu', m[2], num(m[3]), m[4]];
  else return null;
  const dir = DIRS.find(([re]) => re.test(where.trim()));
  const id = partExact(name, d);
  if (!dir || !id) return null;
  const part = d.parts.find((p) => p.id === id)!;
  if (!free(d, id)) return { kind: 'refuse', reply: { key: 'needsAiJoints', vars: { part: part.name } } };
  const mm = amount * (unit === 'cm' ? 10 : 1);
  return { kind: 'ops', ops: [{ op: 'update_part', id, shape: wrap(part.shape, { at: dir[1].map((v) => v * mm) as Vec3 }) }], reply: { key: 'move', vars: { part: part.name, mm } } };
};

const removeRule: Rule = (s, _raw, d): CommandResult | null => {
  const m = s.match(/^(?:elimina|togli|rimuovi|cancella|delete|remove) (.+)$/);
  const id = m && d.parts.length > 1 ? partExact(m[1], d) : null;
  // «togli 2 mm…», «elimina il supporto per…»: solo se il resto è il nome della parte.
  if (!m || !id || /\d/.test(m[1])) return null;
  return { kind: 'ops', ops: [{ op: 'remove_part', id }], reply: { key: 'remove', vars: { part: d.parts.find((p) => p.id === id)!.name } } };
};

const colorRule: Rule = (s, _raw, d, filaments): CommandResult | null => {
  const m =
    s.match(/^(?:colora|colorare|dipingi|fai|rendi|metti) (.+?) (?:di |in |del colore |color )?(\S+(?: \S+)?)$/) ??
    s.match(/^(?:make|paint|color|colour) (.+?) (?:in )?(\S+(?: \S+)?)$/);
  if (!m) return null;
  // «fai una scatola rossa» è una richiesta nuova, non un cambio di colore.
  if (/^(un|una|uno|un altra|a|an|another) /.test(m[1])) return null;
  const all = /^(tutto|tutta|tutte|tutti|tutto il modello|il modello|everything|all|the model|it)$/.test(m[1]);
  const id = all ? null : partExact(m[1], d);
  if (!all && !id) return null;
  const words = m[2];
  const mat = words.match(/\b(pla|petg|abs|asa|tpu|pc|pa)\b/i)?.[1];
  const colorWords = words.replace(/\b(pla|petg|abs|asa|tpu|pc|pa)\b/i, '').trim() || words;
  const looksColor = colorWords.split(' ').some((w) => EN_COLORS[w] || /^(ross|blu|verd|giall|ner|bianc|grig|rosa|viola|aranci|marron|azzurr|oro|argent|beige)/.test(stem(w)));
  const f = findFilament(colorWords, filaments, mat) ?? (mat ? findFilament(colorWords, filaments) : null);
  if (!f) return looksColor ? { kind: 'refuse', reply: { key: 'noColor', vars: { color: colorWords } } } : null;
  const ids = all ? d.parts.map((p) => p.id) : [id!];
  const color = `${f.material} ${f.colorName}`;
  return {
    kind: 'ops',
    ops: ids.filter((pid) => d.parts.find((p) => p.id === pid)!.filamentId !== f.id).map((pid) => ({ op: 'update_part' as const, id: pid, filamentId: f.id })),
    reply: all ? { key: 'colorAll', vars: { color } } : { key: 'color', vars: { part: d.parts.find((p) => p.id === id)!.name, color } },
  };
};

/** In ordine: i comandi con verbi specifici prima, il colore (il più generico) per ultimo. */
const RULES: Rule[] = [undoRule, renameModel, renamePart, scaleRule, rotateRule, moveRule, removeRule, colorRule];

export function parseCommand(text: string, d: Design, filaments: Filament[]): CommandResult | null {
  const s = clean(text);
  if (!s || s.length > 90) return null;
  for (const rule of RULES) {
    const r = rule(s, text, d, filaments);
    if (r) return r;
  }
  return null;
}
