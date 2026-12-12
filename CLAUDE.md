# CLAUDE.md

Istruzioni per sviluppare questo progetto con Claude Code.

## Comandi

- `npm run dev`: server di sviluppo
- `npm test`: Vitest (core e agente con API simulata, nessuna chiamata reale)
- `npm run typecheck`, `npm run build`

Esegui sempre `npm test && npm run build` prima di proporre un commit.

## Router

| Se la richiesta parla di… | Dove | Agente | Come si verifica |
|---|---|---|---|
| geometria, analisi, nuove funzioni di calcolo | `src/core/` (puro, testabile in Node) | — | `npm test` |
| DSL: nodi e operazioni | `core/types.ts`, `core/design/ops.ts`, `core/geometry/evaluate.ts`, `agent/prompts/dsl.md`, `docs/DESIGN-DSL.md` | — | `npm test` |
| agente, skill dell'AI, provider, prezzi | `src/agent/` (`config.ts`, `providers/`, `skills/`) | — | `npm test` (API simulata) |
| interfaccia, accessibilità, Takotta | `src/ui/` (frasi in `ui/mascot/phrases.ts`, disegno da `tools/mascot/takotta.py`) | `Explore` per trovare | `npm test && npm run build`, layout a 390 px |
| testi e lingue | `src/i18n/` | — | `npm run i18n:extract && npm run i18n:check-locales` |
| materiali, tolleranze, regole di stampa | `src/data/guidelines.ts`, `src/data/catalog.ts` | — | `npm run catalogo:doc`, `npm test` |

Cerca con `grep -n` e leggi solo le righe utili (file grandi come `src/styles.css` a pezzi).

## Regole del progetto

- **Lingua**: UI, prompt, documentazione e messaggi in italiano semplice; identificatori del codice in inglese.
- **L’AI modifica, il codice calcola**: nuove funzioni geometriche o di analisi vanno in `src/core` (puro, testabile in Node), non nei prompt.
- **Zero token quando possibile**: se una decisione si può prendere con una regola o una domanda con opzioni, falla in `core/analysis` con le `ops` sulla `QuestionOption`.
- **Skill**: una cartella in `src/agent/skills/` con `SKILL.md`. Tieni le istruzioni brevi: finiscono nel prompt (in cache, ma pur sempre token).
- **DSL**: se aggiungi un nodo o un’operazione, aggiorna insieme `core/types.ts`, `core/design/ops.ts` (validazione), `core/geometry/evaluate.ts`, `agent/prompts/dsl.md`, `docs/DESIGN-DSL.md` e i test.
- **Lingue**: ogni testo per l'utente passa da `t('frase italiana', { segnaposto })` (o `msg()` per costanti tradotte più avanti); niente stringhe composte a pezzi, usa i segnaposti `{nome}` e frasi intere per singolare/plurale. Numeri con `fmtNum`. Dopo aver cambiato frasi: `npm run i18n:extract` e aggiorna tutte le lingue in `src/i18n/locales/` (`npm run i18n:check-locales`). Il codice nel worker della geometria usa solo `msg()` (la traduzione avviene nell'interfaccia). I testi destinati solo all'AI restano in italiano.
- **Prezzi e modelli** di tutti i provider solo in `src/agent/config.ts` (`PROVIDERS`).
- **Provider AI**: il formato interno resta quello della Messages API di Claude; per un nuovo provider scrivi un adattatore in `src/agent/providers/` (build/parse/classify) con i suoi test, senza toccare runner e skill.
- **Linee guida di stampa** (materiali, tolleranze, temperature) solo in `src/data/guidelines.ts`; le tolleranze effettive passano sempre da `core/calibration/tolerances.ts`, mai valori fissi nella geometria. Regole pratiche di progettazione (molle, scatti, orecchie…) in `src/data/catalog.ts`, poi `npm run catalogo:doc`.
- **Mai** chiavi, token o dati personali nel codice, nei test o nei fixture. Il sito è pubblico.
- **Licenze**: non aggiungere al repository modelli 3D di terzi. Il modello d’esempio è originale.
- **Takotta**: non modificare a mano `src/ui/mascot/sprites.ts` né le icone; cambia `tools/mascot/takotta.py` e rigenera con `python3 tools/mascot/takotta.py` (poi riconverti le PNG delle icone). Frasi nuove in `ui/mascot/phrases.ts`, brevi e gentili.
- **Accessibilità e mobile**: bersagli tattili ≥ 40 px, etichette `aria-label` sui pulsanti a icona, layout verificato a 390 px di larghezza.
- **Pulizia**: file temporanei, report, schermate e copie di prova li cancella a fine attività chi li ha creati (agente, skill, strumento, test), quando non servono più; restano solo gli archivi voluti (es. `docs/proposte/`).

## Lavoro in sospeso

Prima di iniziare leggi `docs/TODO.md`: attività in corso, da fare e da verificare. Quando una è conclusa, spostala in `docs/COMPLETED.md`.

## Struttura

Vedi `docs/ARCHITETTURA.md`. File chiave: `app/session.ts` (orchestrazione), `agent/runner.ts`
(ciclo agente), `core/analysis/index.ts` (domande automatiche), `core/geometry/evaluate.ts` (CSG).
