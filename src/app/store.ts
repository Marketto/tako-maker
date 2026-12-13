import { useSyncExternalStore } from 'react';
import { get, set, del, keys } from 'idb-keyval';
import type { Design, UserSetup } from '../core/types';
import type { RawMesh } from '../core/geometry/evaluate';
import { DEFAULT_SETTINGS } from '../agent/config';
import type { KeyEntry } from '../agent/providers/types';
import type { ChatTurn } from '../agent/runner';
import type { TemplateValues } from '../core/templates';
import type { SearchResult } from '../agent/tools';
import type { TokenTally } from '../agent/budget';

/* Stato persistente. Tutto resta sul dispositivo dell'utente:
   - localStorage: configurazione, impostazioni, (opzionale) chiave API
   - sessionStorage: chiave API se l'utente non vuole ricordarla
   - IndexedDB: progetti, mesh importate, cache delle ricerche */

export { PRINTERS, printerById, printerOf } from './printers';

export type AiMode = 'api' | 'manual' | 'connector';

export type Settings = typeof DEFAULT_SETTINGS & {
  searchFirst: boolean;
  rememberKey: boolean;
  /** Musica di sottofondo (spenta di default). */
  musicOn: boolean;
  musicVolume: number;
  /** Mascotte e frasi di incitamento. */
  mascotOn: boolean;
  /** Come lavora l'assistente: chiavi API, copia e incolla con una chat, connettore per Claude. */
  aiMode: AiMode;
  /** Indirizzo del connettore MCP (se diverso da quello pubblicato con l'app). */
  connectorUrl?: string;
  /** Lingua scelta (codice, es. "it"); se assente si usa quella del dispositivo. */
  language?: string;
};

interface AppState {
  setup: UserSetup | null;
  settings: Settings;
  /** Chiavi AI in ordine di priorità (la prima viene provata per prima). */
  keys: KeyEntry[];
}

const LS = { setup: 'm3d.setup', settings: 'm3d.settings', keys: 'm3d.keys', legacyKey: 'm3d.apikey' };

function load(): AppState {
  const parse = <T,>(k: string): T | null => {
    try {
      return JSON.parse(localStorage.getItem(k) ?? 'null') as T;
    } catch {
      return null;
    }
  };
  const saved = parse<Partial<Settings> & { proxyUrl?: string; accessCode?: string }>(LS.settings) ?? {};
  const settings = { ...DEFAULT_SETTINGS, searchFirst: true, rememberKey: true, musicOn: false, musicVolume: 0.4, mascotOn: true, aiMode: 'api' as AiMode, ...saved };
  let keys: KeyEntry[] = [];
  try {
    keys = JSON.parse(localStorage.getItem(LS.keys) ?? sessionStorage.getItem(LS.keys) ?? '[]');
  } catch {
    keys = [];
  }
  // Migrazione dalla versione con una sola chiave Claude (ed eventuale proxy)
  const legacy = localStorage.getItem(LS.legacyKey) ?? sessionStorage.getItem(LS.legacyKey);
  if (!keys.length && (legacy || saved.proxyUrl)) {
    if (saved.proxyUrl) keys.push({ id: uid(), provider: 'anthropic', label: 'Proxy Claude', key: '', baseUrl: saved.proxyUrl, accessCode: saved.accessCode, enabled: true });
    if (legacy) keys.push({ id: uid(), provider: 'anthropic', label: 'Claude', key: legacy, enabled: true });
  }
  return { setup: parse<UserSetup>(LS.setup), settings, keys };
}

export const uid = () => Math.random().toString(36).slice(2, 10);

let state: AppState = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const store = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  setSetup(setup: UserSetup | null) {
    state = { ...state, setup };
    if (setup) localStorage.setItem(LS.setup, JSON.stringify(setup));
    else localStorage.removeItem(LS.setup);
    emit();
  },
  setSettings(patch: Partial<Settings>) {
    state = { ...state, settings: { ...state.settings, ...patch } };
    localStorage.setItem(LS.settings, JSON.stringify(state.settings));
    if (patch.rememberKey !== undefined) store.setKeys(state.keys);
    emit();
  },
  setKeys(keys: KeyEntry[]) {
    state = { ...state, keys: keys.map((k) => ({ ...k, key: k.key.trim() })) };
    for (const k of [LS.keys, LS.legacyKey]) {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    }
    if (state.keys.length) (state.settings.rememberKey ? localStorage : sessionStorage).setItem(LS.keys, JSON.stringify(state.keys));
    emit();
  },
};

export function useStore(): AppState {
  return useSyncExternalStore(store.subscribe, store.get);
}

/* ---------- Progetti ---------- */

export interface ChatItem extends ChatTurn {
  id: string;
  costUsd?: number;
  /** Token della risposta: esatti con le chiavi API, stimati (`estimated`) con il copia e incolla. */
  tokens?: { input: number; output: number; estimated?: boolean };
  results?: SearchResult[];
  skill?: string;
  /** Risposta dell'app a un comando rapido, senza AI. */
  local?: boolean;
  /** Modulo di un modello pronto (core/templates): `text` richiesta originale, `values` misure usate, `done` modello creato. */
  template?: { id: string; text?: string; values?: TemplateValues; done?: boolean };
}

export interface Project {
  id: string;
  name: string;
  design: Design;
  undo: Design[];
  chat: ChatItem[];
  answered: string[];
  meshIds: string[];
  reference?: SearchResult;
  /** Collegamento alla chat tramite connettore: codice, versione sincronizzata, note già mostrate. */
  /** `linked`: la chat ha aperto il progetto o vi ha scritto (il pannello diventa compatto). */
  /** `usageSeen`: consumo della chat già contato (il connettore lo somma dall'inizio della sessione). */
  connector?: { code: string; v: number; notesAt: number; linked?: boolean; usageSeen?: TokenTally };
  /** Consumo di token del progetto per modalità (api esatto, le altre stimate). */
  usage?: ProjectUsage;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectUsage {
  api?: TokenTally & { usd: number };
  manual?: TokenTally;
  connector?: TokenTally;
}

const P = (id: string) => `project:${id}`;
const M = (id: string) => `mesh:${id}`;

export async function listProjects(): Promise<Project[]> {
  const ks = (await keys()).filter((k) => String(k).startsWith('project:'));
  const all = await Promise.all(ks.map((k) => get<Project>(k)));
  return (all.filter(Boolean) as Project[]).sort((a, b) => b.updatedAt - a.updatedAt);
}
export const loadProject = (id: string) => get<Project>(P(id));
export type ProjectEvent = { type: 'saved' | 'deleted'; id: string };
const projectListeners = new Set<(e: ProjectEvent) => void>();
/** Avvisa quando un progetto viene salvato o eliminato (per il salvataggio nel cloud). */
export function onProjectChange(l: (e: ProjectEvent) => void) {
  projectListeners.add(l);
  return () => projectListeners.delete(l);
}
const notify = (e: ProjectEvent) => projectListeners.forEach((l) => l(e));

export async function saveProject(p: Project) {
  await set(P(p.id), { ...p, updatedAt: Date.now() });
  notify({ type: 'saved', id: p.id });
}
export async function deleteProject(p: Project) {
  await Promise.all(p.meshIds.map((m) => del(M(m))));
  await del(P(p.id));
  notify({ type: 'deleted', id: p.id });
}
/** Ripristina un progetto da un backup così com'è (data compresa). `announce`: da caricare anche nel cloud. */
export async function restoreProject(p: Project, meshes: StoredMesh[], announce = false) {
  await Promise.all(meshes.map((m) => set(M(m.id), m)));
  await set(P(p.id), p);
  if (announce) notify({ type: 'saved', id: p.id });
}

export interface StoredMesh {
  id: string;
  name: string;
  mesh: RawMesh;
}
export const saveMesh = (m: StoredMesh) => set(M(m.id), m);
export const loadMesh = (id: string) => get<StoredMesh>(M(id));

/* ---------- Cache delle ricerche ---------- */

export async function cachedSearch(query: string, maxAgeDays: number): Promise<SearchResult[] | null> {
  const hit = await get<{ at: number; results: SearchResult[] }>(`search:${normalizeQuery(query)}`);
  if (!hit || Date.now() - hit.at > maxAgeDays * 86400_000) return null;
  return hit.results;
}
export const storeSearch = (query: string, results: SearchResult[]) => set(`search:${normalizeQuery(query)}`, { at: Date.now(), results });
export const normalizeQuery = (q: string) => q.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

