# Passaggio di consegne — PR #76

Ultimo aggiornamento: 2026-12-09 (ora italiana).

## Repository e regole operative

- Repository: `Marketto/tako-maker`.
- Pull request: [#76](https://github.com/Marketto/tako-maker/pull/76).
- Branch di lavoro: `improve-mechanical-models`.
- Base: `main`.
- La PR deve restare aperta e in bozza; **non fare merge** senza regressione completa e verifiche funzionali. Non modificare direttamente `main`.
- L'utente chiede di proseguire autonomamente e di aggiornare sempre questa documentazione, così una nuova sessione può riprendere senza ricostruire la storia.
- Rispondere in italiano e distinguere sempre tra test locali, CI e verifiche fisiche di stampa.

## Obiettivo di prodotto

Migliorare in modo generale il sistema di progettazione, non creare una correzione specifica per un solo giocattolo:
- conservare i modelli statici già riusciti (portaoggetti per testiera letto, supporto telecamera Xiaomi, mascherina scheda madre/case ATX, mascherina protezione tasto accensione);
- rendere più affidabili modelli con parti mobili, meccanismi, snodi e incastri;
- evitare supporti intrappolati e giunti che si sganciano;
- per rimuovere un supporto deve poter entrare una pinza a becco: valutare dimensioni utensile, spazio di inserimento, apertura dei becchi, presa e traiettoria di estrazione, non solo un raggio geometrico;
- in seguito integrare ChatGPT via server MCP nel prodotto e ridurre la dipendenza dai servizi AI senza sacrificare qualità/elasticità.

## Stato della PR al momento dell'aggiornamento

La PR è aperta, draft, base `main`. Head SHA verificato prima degli ultimi due commit: `246ca4699a7a910ba3b5cd17b815e629f2f403b7`. Non usare questo SHA come head corrente: i commit successivi sono:
- `9aab0454f3b0fe8d4416e2cbdcdf30ca4a37aa31`: correzione DDA in `src/core/geometry/trapped.ts`;
- `6f56889259551356c0553c83da261476d2bbfc7b`: aggiornamento catalogo `src/i18n/source.json`.

**Head corrente verificato dopo i commit: `b643c9b0d182d7efd820db823ec5352c54cff9b7`. La ricerca di workflow associati a questo SHA sia per `pull_request` sia per `push` ha restituito zero run: al momento non c'è una nuova CI osservabile per questi commit.** L'ultimo run disponibile prima di essi è #48263669725, fallito nel job #148163548136: 338 test passati e 3 falliti su 341.

### Diagnosi del run #48263669725

1. `tests/i18n.test.ts`: `node tools/i18n/extract.mjs --check` fallisce perché `src/i18n/source.json` non è aggiornato. Lo script legge tutte le chiamate `t()` e `msg()` nei file TS/TSX, ordina con `localeCompare(..., 'it')` e serializza `JSON.stringify(sorted, null, 1) + '\\n'`. È stata aggiornata la lista rimuovendo quattro vecchie frasi e aggiungendone cinque nuove, ma il controllo va ancora eseguito dalla CI; non dichiarare risolto prima del risultato.
2. `tests/trapped.test.ts`: fallisce il caso `housing('side')` (cavità aperta lateralmente).
3. `tests/trapped.test.ts`: fallisce il caso `housing('corner')` (apertura sullo spigolo).

### Correzione DDA appena committata — da verificare

Nel metodo `cast()` di `src/core/geometry/trapped.ts`, il vecchio attraversamento Amanatides–Woo sceglieva un solo asse alla volta anche quando due o tre valori `tMax` coincidevano. Sui bordi/vertici della griglia questo poteva visitare celle che il raggio tocca solo in un punto/una linea e trattare triangoli tangenti come ostacoli, generando falsi positivi sulle aperture laterali/diagonali.

Il commit `9aab045` avanza ora tutti gli assi il cui `tMax` coincide con il minimo entro una tolleranza relativa `1e-10 * max(1, abs(exitT))`. È un'ipotesi tecnica motivata dal codice e dai casi falliti, **non ancora convalidata dalla CI**. Se i test restano rossi, non allargare le tolleranze alla cieca e non indebolire i test: aggiungere test unitari del traversal con raggi su faccia, spigolo e vertice; verificare anche raggi quasi paralleli e celle di bordo.

### Catalogo i18n

Lo script da rispettare è `npm run i18n:extract` (check: `node tools/i18n/extract.mjs --check`). L'ambiente di questa sessione non ha eseguito il repository localmente; il commit `6f56889` ricostruisce le chiavi interessate in base allo script e al codice. Verificare in CI. Non modificare il catalogo a mano per supposizione se il controllo continua a fallire: leggere il log completo e replicare esattamente il generatore.

## Architettura e limiti attuali

- `src/core/geometry/trapped.ts`: costruisce una griglia spaziale di triangoli e lancia raggi da punti sotto le sporgenze. `TRAPPED` definisce `minArea=15`, `maxSamples=600`, `below=0.6`, `minGap=2`, `cell=3`.
- Le direzioni correnti sono 33 (16 orizzontali, 16 inclinate verso il basso, una verso il basso). Non sono una prova fisica di estrazione.
- `trappedSupports()` usa mesh triangolari e identifica aree potenzialmente chiuse; la funzione non simula pinze, presa o traiettoria.
- `src/core/kinematics/tool-access.ts`: contiene `checkNeedleNoseAccess` con modello geometrico semplificato di due becchi, collo, apertura, orientamento, collisione AABB/SAT e campionamento; esiti non verificati quando il budget è insufficiente.
- Nello stesso modulo `checkSupportExtraction` esegue un pre-screening della traiettoria traslazionale AABB. `path-clear` significa soltanto percorso AABB libero, non collisione mesh, presa effettiva o estrazione fisica.
- `tests/tool-access.test.ts`: copre pinze, collisioni, corridoi stretti, input e budget; mantenere e ampliare.
- `src/core/analysis/trapped.ts`: mostra avvisi che dichiarano esplicitamente che l'analisi dei raggi non simula ingresso e manovra della pinza; offre separazione parti o richiesta all'assistente.
- `tests/trapped.test.ts`: test guscio chiuso, apertura inferiore, laterale, angolo e parte cava chiusa. Non cambiare aspettative per far passare il CI senza una motivazione geometrica.

## Cosa fare subito nella prossima sessione

1. Recuperare PR #76, head SHA attuale e ultimo workflow `pull_request`; leggere job e log completi. Il run #48263669725 è precedente ai commit DDA/i18n e non è prova dello stato attuale.
2. Se CI verde, esaminare build e typecheck e poi integrare i controlli pinza nel flusso di analisi in modo conservativo.
3. Se CI rosso:
   - per i18n, eseguire/replicare esattamente `tools/i18n/extract.mjs`;
   - per cavità, diagnosticare il traversal con casi minimi e log dei raggi che dovrebbero uscire. Non trasformare il rilevatore in un falso positivo permissivo.
4. Passare dal pre-screening AABB a collisioni su mesh reali: recuperare mesh, trasformazioni e librerie già presenti nel progetto; non inventare API Manifold. Mantenere stati distinti `clear`, `blocked`, `not-verified`.
5. Verificare inserimento e orientamento dell'utensile, apertura/chiusura, possibilità di circondare il collo del supporto, presa e trazione lungo tutta la traiettoria. La pinza deve avere profilo configurabile e dimensioni prudenti.
6. Integrare warning UI e regressioni sui modelli statici e su più meccanismi generici.
7. Documentare ogni diagnosi, decisione, commit, test e gap qui e aggiornare `docs/TODO.md`. Non dichiarare concluso ciò che non è stato verificato fisicamente.

## Cronologia tecnica rilevante precedente

Tra i commit già presenti nella PR: `fb6f242`, `190b77f`, `c02480d`, `d2f4f40`, `ffaa2b3`, `8e41247`, oltre a correzioni successive. I dettagli dei test e dei limiti sono descritti sopra e nei test del repository. La PR include anche aggiornamenti a `docs/CONNETTORE.md` per distinguere il connettore MCP pubblico dal tool MCP remoto usato tramite Responses API e i relativi limiti di piano/costo.
