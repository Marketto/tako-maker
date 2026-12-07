# Soluzione agentica: router, skill, strumenti

## Router (`src/agent/router.ts`)

Due livelli, per non spendere token solo per capire cosa vuole l’utente:

1. **Regole locali** (espressioni regolari in italiano, gestiscono le lettere accentate):
   - parole come “cerca”, “trova”, “alternative” → `cerca-modelli`;
   - nessun modello aperto → `cerca-modelli` (o `crea-modello` se nelle impostazioni la ricerca iniziale è disattivata);
   - domande su colori, materiali, tempi, strategia → `consiglia-stampa`;
   - verbi di modifica (“rendi”, “aggiungi”, “sposta”, “più”, “meno”…) → `modifica-modello`;
   - altre domande → `spiega`.
   Le regole rilevano anche indizi come “bambina”, “figlio”, “nipote”: l’app imposta subito `children: true` nel design, senza AI.
2. **Fallback con Haiku** solo se le regole hanno confidenza bassa e l’opzione è attiva: prompt di poche righe con le descrizioni delle skill, `max_tokens: 10`, risposta = nome della skill.

L’utente può forzare una skill (es. “Salta la ricerca e crealo da zero”, “Crealo ispirandoti a questo”).

## Skill (`src/agent/skills/<nome>/SKILL.md`)

Ogni skill è un file Markdown con frontmatter, nello stile delle Agent Skills di Claude:

```markdown
---
name: modifica-modello
description: …              # usata dal router AI
tier: smart                 # fast = Haiku 5.5, smart = Sonnet 5.5
tools: edit_design, ask_user
max_tokens: 4000
---
Istruzioni…
```

| Skill | Modello | Strumenti | Scopo |
|---|---|---|---|
| `cerca-modelli` | Haiku | `web_search`, `show_results` | trovare 3-6 modelli gratuiti con licenza che permette modifiche |
| `crea-modello` | Sonnet | `consulta_catalogo`, `cerca_misure`, `edit_design`, `ask_user` | costruire un modello parametrico nuovo |
| `modifica-modello` | Sonnet | `consulta_catalogo`, `cerca_misure`, `edit_design`, `ask_user` | migliorie mirate al modello corrente |
| `consiglia-stampa` | Haiku | `print_report`, `consulta_catalogo`, `edit_design` | colori, materiali, strategia, tempi; diagnosi di stampe venute male (il router ci manda “si è staccato”, “si imbarca”, “fragile”…) |
| `spiega` | Haiku | — | domande generali |

In **modalità risparmio** tutte le skill usano Haiku.

Per aggiungere una skill: crea la cartella con `SKILL.md`, aggiungi il nome al tipo `SkillName`
in `skills/index.ts`, eventualmente una regola nel router e gli strumenti in `tools.ts`.

## Strumenti (`src/agent/tools.ts`)

| Strumento | Dove gira | Cosa fa |
|---|---|---|
| `web_search` | server Anthropic | ricerca limitata ai domini dei repository di modelli, max 3 usi per richiesta |
| `show_results` | browser | mostra le schede risultato; **termina il ciclo** senza un’altra chiamata |
| `edit_design` | browser | applica operazioni DSL in modo atomico, calcola la geometria nel worker, risponde con ingombri e analisi compatta (più l’istantanea del controllo visivo), oppure con un errore da correggere |
| `cerca_misure` | server Anthropic | la stessa `web_search`, senza limiti di sito, per le schede tecniche di mobili e apparecchi su cui il modello si aggancia; max 2 usi per richiesta |
| `ask_user` | browser | mette in pausa il ciclo e mostra una domanda con opzioni, oppure a risposta libera (`free_text`, es. misure): la risposta si scrive nel campo della chat. Anche senza `free_text`, il testo scritto in chat mentre c'è una domanda aperta vale come risposta |
| `print_report` | browser | stime per strategia + avvisi |
| `consulta_catalogo` | browser | regole pratiche del [catalogo dei dettagli](CATALOGO.md) per argomento; nel copia e incolla e nel connettore è già nel testo |

## Misure di oggetti reali

Regola nel prompt di sistema (vale per chiave API, copia e incolla e connettore): quando il modello si aggancia a un oggetto
esistente, l'AI non inventa le misure. Elenca quelle critiche, cerca la scheda tecnica del modello esatto, chiede quelle che
mancano (scritte, o una foto con un righello appoggiato) e altrimenti dice che non le ha. Poi imposta `fitsOnto` e aggiunge
una prova di misura per ogni zona d'aggancio; se manca, l'analisi lo segnala (vedi [ANALISI.md](ANALISI.md)). Nell'app la chat
non riceve foto: l'AI chiede le misure scritte.

## Ciclo agente (`src/agent/runner.ts`)

1. Prompt di sistema a blocchi: regole generali + specifica DSL (solo se la skill modifica) + istruzioni della skill + stampante e filamenti. **L’ultimo blocco e l’ultimo strumento sono marcati per il prompt caching.**
2. Messaggio utente = `<contesto>` (design attuale compatto, analisi, mesh importate, riferimento scelto) + richiesta. Della chat precedente vengono inviati solo gli ultimi 6 messaggi di testo.
3. Ciclo fino a 6 iterazioni: risposta → esecuzione strumenti → `tool_result` → nuova chiamata.
4. `ask_user` salva lo stato (messaggi + id della chiamata) e la UI riprende con `resumeAgent` quando l’utente risponde.
5. `pause_turn` (ricerca web lunga) viene gestito proseguendo il ciclo.
6. **Controllo visivo** (impostazione `visualCheck`, attiva di default): dopo un `edit_design` riuscito il `tool_result` contiene anche un PNG 768×768 con 4 viste del modello calcolato nei colori dei filamenti (`core/render/snapshot.ts`, rasterizzatore software senza WebGL) e l'invito a correggersi se il risultato è brutto o diverso dalla richiesta. Al massimo 2 immagini per messaggio (`LIMITS.maxSnapshots`); la seconda chiede di concludere. Con OpenAI l'immagine segue come messaggio dell'utente, con Gemini come parte `inlineData`. Nel connettore l'app aggiunge l'istantanea all'analisi che manda al server, e `printopus_modifica` la restituisce alla chat come contenuto immagine MCP. Nel copia e incolla non c'è.

## Domande che NON passano dall’AI

Le domande delle user story (strategia multicolore/separata, incastro/colla, scatti, spigoli per bambini)
sono generate da `core/analysis` dopo ogni modifica. Ogni opzione porta con sé le operazioni DSL da
applicare: rispondere costa zero token. Ogni domanda ha una chiave stabile e non viene riproposta
finché il modello non cambia in modo rilevante.

## Provider e router delle chiavi (`src/agent/providers/`)

L'app funziona con **Claude**, **GPT** (OpenAI) e **Gemini** (Google). L'utente può inserire più chiavi,
anche dello stesso provider, e ordinarle per priorità.

- **Formato interno**: quello della Messages API di Claude (`agent/client.ts`). Gli adattatori traducono:
  - `anthropic.ts`: diretto (o tramite il proxy opzionale), con prompt caching esplicito;
  - `openai.ts`: Responses API: `instructions`, `function_call` / `function_call_output`, ricerca `web_search`; cache automatica;
  - `gemini.ts`: `generateContent`: ruolo `model`, `functionCall` / `functionResponse` con la **firma del ragionamento** conservata, `googleSearch`; schema ridotto al sottoinsieme supportato; cache implicita.
- **KeyRouter** (`keyRouter.ts`): prova le chiavi in ordine. Se una risponde con errore:

| Errore | Effetto |
|---|---|
| credito/quota esauriti | pausa di 24 ore (o “Riprova” nelle impostazioni) |
| chiave non valida | esclusa finché non viene modificata |
| troppe richieste | pausa di 60 secondi |
| servizio sovraccarico o rete | pausa di 20 secondi |
| richiesta rifiutata | si prova la chiave successiva |

  e passa subito alla successiva. Se nessuna funziona, il messaggio elenca il motivo per ciascuna.
- **Modelli per livello** (`config.ts → PROVIDERS`): ogni provider ha un modello veloce e uno intelligente; le skill scelgono il livello, il router il provider.
- **Costi**: ogni risposta viene conteggiata con i prezzi del provider e del modello effettivamente usati.
