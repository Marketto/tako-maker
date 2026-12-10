# Passaggio di consegne — PR #77

Ultimo aggiornamento: 2026-12-10 (ora italiana).

## Repository e regole operative

- Repository: `Marketto/tako-maker`.
- PR corrente: [#77](https://github.com/Marketto/tako-maker/pull/77), draft, base `main`.
- Branch: `improve-general-reliability-ai-bridge`.
- La PR resta in bozza finché le verifiche non sono concluse; non fare merge senza richiesta dell'utente.
- Commit progressivi sul branch dedicato; non modificare direttamente `main`.
- L'utente ha chiesto di rimandare tutta la parte relativa a 3MF, G-code, slicer e stampanti. Non lavorarci in questa fase.
- Rispondere in italiano e distinguere test CI, analisi geometriche e verifiche fisiche.

## Ambito corrente

Completare ciò che è implementabile senza fixture di stampanti:
- migliorare la ritenuta dei perni e degli snodi in entrambe le direzioni;
- verificare la ritenuta anche nelle pose intermedie dei meccanismi;
- mantenere controlli generali su collegamenti, giochi, interferenze e supporti intrappolati senza riferimenti a modelli specifici;
- rendere chiara nell'interfaccia la modalità connettore MCP multi-assistente;
- distinguere i limiti reali di disponibilità ChatGPT in base al piano.

## Stato PR #77

Modifiche già committate:
- test dei perni rotanti: ora controlla che il mozzo sia trattenuto sia verso la testa del perno sia verso il lato opposto;
- controllo cinematico: campiona la ritenuta anche al punto medio della corsa e, per i giunti a giro completo, a 0°, 90°, 180° e 270°;
- strumenti MCP: annotazioni standard per distinguere strumenti read-only da strumenti che modificano il progetto;
- UI: etichetta «Connettore MCP» e istruzioni non più limitate a Claude;
- documentazione: chiarito che il server MCP remoto esiste già e che ChatGPT richiede un piano compatibile e configurazione da web;
- i18n: nuove frasi registrate in `source.json`, con fallback inglese dichiarato nei test.

CI:
- run #466 sul commit `811c1bb`: **423 test superati in 46 file**, build del connettore e build PWA completate con successo; deploy saltato correttamente perché la PR è draft;
- anche il run documentale #? sul commit `fb34d1b` è terminato con successo;
- Non è stato eseguito alcun test fisico; le conclusioni restano geometriche.

## Stato PR #76

La PR [#76](https://github.com/Marketto/tako-maker/pull/76) è stata unita a `main` il 10/12/2026. Commit di merge: `4b4b32297b95381e77d2ae53eed642ed52696f5f`. Il deploy Pages e la pubblicazione del Worker sono stati verificati con esito positivo. La parte relativa a importazione post-slicing, 3MF/G-code e multi-slicer è ora esplicitamente fuori ambito fino a nuova richiesta.

## Obiettivo di prodotto

Migliorare in modo generale il sistema di progettazione, non creare correzioni specifiche per un singolo giocattolo:
- conservare i modelli statici già riusciti (portaoggetti per testiera letto, supporto telecamera Xiaomi, mascherina scheda madre/case ATX, mascherina protezione tasto accensione);
- rendere più affidabili modelli con parti mobili, meccanismi, snodi e incastri;
- evitare supporti intrappolati e giunti che si sganciano;
- per rimuovere un supporto deve poter entrare una pinza a becco: valutare dimensioni utensile, spazio di inserimento, apertura dei becchi, presa e traiettoria, distinguendo sempre pre-screen geometrico e prova fisica;
- ridurre la dipendenza dai servizi AI per operazioni deterministiche, senza sacrificare qualità e flessibilità.

## Storico tecnico PR #76

### Diagnosi dei workflow recenti (storico PR #76)

1. `tests/i18n.test.ts`: il workflow #48266519953 ha mostrato una sola chiave obsoleta: `Circa {area} mm² di sporgenze. Conviene stampare le parti separate e montarle: ogni pezzo si stampa con le zone interne raggiungibili.`. Rimossa in `19b24a4`. Lo script di estrazione ora segnala separatamente chiavi mancanti e obsolete.
2. `tests/trapped.test.ts`: con `below=1.5` il caso `housing('side')` passa; prima falliva perché l'origine del raggio era troppo vicina alla superficie triangolata.
3. `tests/trapped.test.ts`: la diagnostica temporanea del workflow #48266960212 ha mostrato 82 campioni nel caso angolare: 81 avevano almeno una via rettilinea libera, uno (circa `[21, 28.36, 21.5]`) era ostruito dal componente che contiene guscio e ruota in tutte le 49 direzioni. Quindi l'aspettativa originaria `housing('corner') => []` era troppo forte: un'apertura sullo spigolo non garantisce che un meccanismo interno non blocchi la linea di accesso. I test ora separano cavità angolare libera senza ruota (nessun supporto intrappolato) e cavità con meccanismo (può restare una zona occlusa). La diagnostica è stata rimossa nel commit `08d5c13`.

### Correzione DDA committata in PR #76 — verificata dalla CI

Nel metodo `cast()` di `src/core/geometry/trapped.ts`, il vecchio attraversamento Amanatides–Woo sceglieva un solo asse alla volta anche quando due o tre valori `tMax` coincidevano. Sui bordi/vertici della griglia questo poteva visitare celle che il raggio tocca solo in un punto/una linea e trattare triangoli tangenti come ostacoli, generando falsi positivi sulle aperture laterali/diagonali.

Il commit `9aab045` avanza ora tutti gli assi il cui `tMax` coincide con il minimo entro una tolleranza relativa `1e-10 * max(1, abs(exitT))`. È un'ipotesi tecnica motivata dal codice e dai casi falliti, **non sufficiente da sola**: il test laterale ha poi richiesto anche l'offset di 1,5 mm e il test sullo spigolo richiede un raggio più radente. Se i test restano rossi, non allargare le tolleranze alla cieca e non indebolire i test: aggiungere test unitari del traversal con raggi su faccia, spigolo e vertice; verificare anche raggi quasi paralleli e celle di bordo.

### Catalogo i18n (storico PR #76)

Lo script da rispettare è `npm run i18n:extract` (check: `node tools/i18n/extract.mjs --check`). L'ambiente di questa sessione non ha eseguito il repository localmente; il commit `6f56889` ricostruisce le chiavi interessate in base allo script e al codice. Verificare in CI. Non modificare il catalogo a mano per supposizione se il controllo continua a fallire: leggere il log completo e replicare esattamente il generatore.

## Architettura e limiti attuali del pre-screen supporti (storico PR #76)

- `src/core/geometry/trapped.ts`: costruisce una griglia spaziale di triangoli e lancia raggi da punti sotto le sporgenze. `TRAPPED` definisce `minArea=15`, `maxSamples=600`, `below=1.5`, `minGap=2`, `cell=3`, più un budget separato per i campioni pinza.
- Le direzioni correnti sono 49 (16 orizzontali, 16 a 35,3°, 16 a 15° e una verso il basso). L'origine dei raggi è a 1,5 mm sotto la sporgenza; il varco verticale minimo viene comunque verificato prima con `minGap=2 mm`. Non sono una prova fisica di estrazione.
- `trappedSupports()` integra ora il volume rigido della pinza contro le mesh triangolari reali: costruisce un BVH una volta e lo riutilizza per campioni/direzioni. Il controllo include i due becchi separati e il collo lungo un inserimento rettilineo; `blocked` e `not-verified` restano distinti. Il profilo standard (3 mm becchi, apertura 8 mm, collo 5×3 mm, lunghezza becchi 18 mm, collo 20 mm, inserimento 24 mm) è soltanto indicativo e va calibrato sulla pinza reale.
- `src/core/kinematics/tool-access.ts`: contiene `checkNeedleNoseAccess` (pre-screening AABB), `checkNeedleNoseMeshAccess` e `createMeshCollisionScene` (BVH + SAT OBB/triangolo). È stato aggiunto `checkNeedleNoseGripFit`, filtro dimensionale tra diametro noto del supporto e intervallo di apertura configurato: `grip-fit` non certifica contatto, forza, attrito o tenuta. Il controllo mesh verifica solo l'accesso rettilineo del volume rigido; non verifica ancora la chiusura cinematica, la presa effettiva, la rotazione o la traiettoria mesh di estrazione.
- Nello stesso modulo `checkSupportExtraction` esegue un pre-screening della traiettoria traslazionale AABB. `path-clear` significa soltanto percorso AABB libero, non collisione mesh, presa effettiva o estrazione fisica.
- `tests/tool-access.test.ts`: copre pinze, collisioni, corridoi stretti, un corridoio ampio delimitato da pareti mesh reali (esito `reach-clear`), input e budget. Il test positivo riduce il rischio che il controllo classifichi ogni ambiente come bloccato.
- `src/core/analysis/trapped.ts`: mostra avvisi che dichiarano esplicitamente che l'analisi dei raggi non simula ingresso e manovra della pinza; offre separazione parti o richiesta all'assistente.
- `tests/trapped.test.ts`: test guscio chiuso, apertura inferiore, laterale, angolo e parte cava chiusa. Non cambiare aspettative per far passare il CI senza una motivazione geometrica.

## Attività differite — supporti post-slicing e verifiche fisiche

1. Collegare `checkNeedleNoseGripFit` alla geometria effettiva dei supporti quando è disponibile un diametro/ingombro affidabile; non inventare una misura standard. Poi simulare apertura/chiusura dei becchi contro mesh e supporto, contatto e presa.
2. Aggiungere traiettorie mesh di estrazione con traslazione e rotazione, includendo il supporto come corpo mobile e verificando collisioni contro tutte le altre parti; mantenere gli stati `blocked` e `not-verified`.
3. Rendere configurabile il profilo pinza nell'interfaccia o nelle impostazioni utente; sostituire i valori indicativi con misure della pinza effettiva.
4. Correggere i messaggi UI: distinguere ostacolo mesh, spazio insufficiente per l'utensile e campionamento non verificato, senza affermare sempre che la cavità è chiusa.
5. Verificare performance e memoria su mesh dense e su telefono. La costruzione BVH è riutilizzata; il calcolo degli intervalli è stato reso iterativo per evitare spread su grandi array.
6. Fare regressione su modelli statici già riusciti e su più meccanismi generici; poi verificare fisicamente stampa e rimozione dei supporti.
7. In seguito integrare ChatGPT via MCP nel prodotto e ridurre la dipendenza AI preservando qualità/elasticità. Non dichiarare concluso ciò che non è stato verificato.

## Cronologia tecnica rilevante precedente

Tra i commit già presenti nella PR: `fb6f242`, `190b77f`, `c02480d`, `d2f4f40`, `ffaa2b3`, `8e41247`, oltre a correzioni successive. I dettagli dei test e dei limiti sono descritti sopra e nei test del repository. La PR include anche aggiornamenti a `docs/CONNETTORE.md` per distinguere il connettore MCP pubblico dal tool MCP remoto usato tramite Responses API e i relativi limiti di piano/costo.


### Avvisi sui supporti: distinzione tra ostacolo e impossibilità (09/12)

Aggiornata `src/core/analysis/trapped.ts`: l'interfaccia non dichiara più che i supporti «non si possono togliere» solo perché l'analisi ha trovato un ostacolo. Ora distingue:
- **blocked**: il profilo indicativo della pinza incontra ostacoli lungo le traiettorie rettilinee campionate; non è una prova che manovre alternative o un altro utensile siano impossibili;
- **not-verified**: il campionamento non basta per concludere se l'accesso sia praticabile.

Anche il dettaglio della domanda e il prompt all'assistente sono stati resi coerenti. Le nuove chiavi sono in `src/i18n/source.json`; aggiunto il fallback inglese in `src/i18n/locales/en.json`, usato dalle altre lingue quando manca una traduzione specifica. CI sul commit `ffdb564` avviata; esito da verificare.

**Limiti ancora aperti:** i supporti non sono entità geometriche modellate dal Design DSL: vengono suggeriti/attivati per lo slicer, quindi il diametro effettivo del supporto non è disponibile in modo affidabile. Non collegare `checkNeedleNoseGripFit` a una misura inventata. La simulazione corrente verifica il volume rigido della pinza in inserimento rettilineo, non la chiusura dei becchi, la presa o l'estrazione con rotazione. Il profilo pinza resta indicativo e non calibrato su un utensile reale.


### Verifica CI e rifinitura avvisi (09/12)

- Il run GitHub Actions `48274296044` sul commit `9ee71e7` è **verde**: 350/350 test in 40 file, build connettore MCP, build principale e fallback 404 superati.
- Gli avvisi UI ora distinguono l'ostacolo del profilo di pinza testato dall'accesso non verificato; entrambi specificano che non provano l'impossibilità assoluta di rimozione. Il testo conserva il riferimento alla parte che contiene la zona.
- Le due nuove frasi sono tradotte in inglese. Per le altre lingue si usa il fallback inglese previsto da `src/i18n/index.ts`; aggiungere le traduzioni locali è un'attività residua. Il test i18n codifica esplicitamente questa eccezione e verifica che le traduzioni inglesi esistano.
- Durante la correzione sono stati eliminati dal catalogo sorgente i messaggi precedenti che affermavano erroneamente che i supporti non fossero rimovibili; il controllo `i18n:extract --check` passa nella CI verde.


### Orientamento della pinza durante l'accesso (09/12)

- `ToolAccessInput` accetta ora `rollRadians`: la pinza può essere ruotata attorno al proprio asse di avvicinamento senza cambiare la direzione di inserimento. Il controllo AABB e quello mesh applicano la stessa base ruotata a becchi e collo.
- Aggiunti test sia per il pre-screening AABB sia per le mesh: in un corridoio stretto lungo un asse l'orientamento predefinito collide, la rotazione di 90° libera il passaggio; una rotazione non finita viene rifiutata.
- Questa è una verifica di orientamento durante l'inserimento rettilineo, non una simulazione di rotazione dentro la cavità, presa o estrazione.
- `trappedSupports` prova ora due orientamenti distinti (0° e 90°) per ciascuna delle direzioni di accesso campionate. La pinza è simmetrica rispetto a una rotazione di 180°, quindi questi due assetti coprono le due configurazioni ortogonali senza esplorare angoli ridondanti. Il numero di campioni di superficie resta limitato dal budget esistente.
- La prima CI ha individuato un errore: i volumi mesh erano ruotati ma gli offset che separano i becchi no. Corretto in `f56b779`; la CI `48282632358` è verde (353/353 test, build connettore MCP, build principale e fallback 404 superati).
- Integrazione degli orientamenti nel rilevatore: commit `0acea5c`. Il run `48282873438` sul successivo head documentale `d31c5a5` è **verde**: 353/353 test in 40 file, build connettore MCP, build principale e fallback 404 superati. Il run intermedio `48282798003` è stato annullato automaticamente quando la PR è avanzata al commit documentale; non è un fallimento di test.


### Confine reale tra Printopus e slicer: geometria dei supporti (09/12)

Verifica del flusso sorgente completata su `evaluate.ts`, `geometry/import.ts`, `core/export/threemf.ts`, `bambu3mf.ts`, `stl.ts` e `docs/3MF.md`:

- Printopus **non esegue lo slicing**: prepara mesh delle parti e genera un progetto 3MF (Bambu Studio/derivati o PrusaSlicer) oppure STL separati. Nel 3MF scrive impostazioni come `enable_support` / `support_material_auto`, tipo e interfaccia dei supporti; la generazione effettiva dei supporti avviene successivamente nello slicer.
- `evaluateDesign()` chiama `trappedSupports()` sulle mesh delle parti orientate. Questi risultati sono campioni/aree di sporgenza e accessibilità stimata, non mesh dei supporti fisici che lo slicer creerà.
- `importModelFile()` accetta STL/3MF ma unisce tutte le mesh e trasla il minimo a (0,0,0). Non conserva l'identità delle parti/volumi né offre una distinzione supporti/modello: non è un canale valido per attribuire automaticamente una geometria importata ai supporti.
- Il 3MF esportato da Printopus precede lo slicing e contiene la geometria del modello più metadati/impostazioni. Non si può ricavare da quel file la geometria effettiva dei supporti auto-generati.

**Conseguenza architetturale:** la simulazione presa/estrazione non può essere collegata correttamente al solo `Design` né al 3MF di progetto generato da Printopus. Serve un artefatto post-slicing fornito dallo slicer o esportato dall'utente, con geometria in coordinate coerenti con il pezzo. Il contratto d'ingresso dovrà mantenere separati almeno: mesh del modello/ostacoli, mesh del supporto da afferrare, provenienza e unità/trasformazione; diametro o asse di presa saranno opzionali e utilizzabili solo se misurati/forniti, mai dedotti da un valore standard. Se la sorgente non identifica supporti e ostacoli in modo affidabile, l'esito deve restare `not-verified`.

**Non implementato in questa sottofase:** parser G-code, estrazione di mesh da pacchetti 3MF post-slicing o collegamento diretto a uno slicer. I formati/varianti e le semantiche dei dati di supporto non sono ancora verificati per Bambu/Orca, Prusa e gli altri slicer supportati. Prima di scegliere un parser o una dipendenza occorre un campione reale post-slicing per ciascun formato che si intende supportare.


### Strategia indipendente dallo slicer per i supporti post-slicing (09/12)

Indicazione di prodotto confermata: Anycubic è lo slicer usato per i test dell'utente, ma Printopus deve restare compatibile con slicer diversi. Non introdurre un flusso obbligatorio o un modello dati dipendente da Anycubic.

Architettura da perseguire:
- **Contratto interno neutrale** (`SupportArtifact`): geometria triangolare in millimetri, trasformazione esplicita verso il sistema di coordinate del modello/piatto, ruolo (supporto / interfaccia / ostacolo / sconosciuto), identificativo e provenienza. Diametro e asse di presa sono opzionali e non vanno inferiti da un preset.
- **Import 3MF post-slicing**: trattare 3MF come pacchetto OPC/ZIP e leggere relazioni, modelli, componenti, istanze e trasformazioni; conservare mesh separate e coordinate mondo. Riconoscere supporti soltanto quando il pacchetto li identifica con evidenza verificabile. Il formato 3MF standard non garantisce da solo che ogni slicer esporti la geometria dei supporti come oggetti separati.
- **Import G-code**: possibile percorso alternativo per ricostruire traiettorie depositate, ma i commenti/etichette di feature e i comandi variano tra slicer. Il parser base deve preservare i segmenti e i metadati disponibili; la classificazione dei supporti richiede adapter verificati. La ricostruzione delle traiettorie non equivale automaticamente a una mesh volumetrica accurata.
- **Adapter opzionali**: normalizzare le differenze dei formati specifici (famiglia Bambu/Orca/Anycubic, PrusaSlicer e altri) dietro lo stesso contratto, senza far dipendere il core dal nome del produttore.
- **Fallback sicuro**: se si ottiene soltanto la mesh del modello, o non è possibile distinguere i supporti, mostrare che l'analisi di presa/estrazione non è verificata; mai trattare tutto il modello come supporto.

Anycubic Slicer Next è il primo campione pratico perché è disponibile all'utente ed è già usato per verificare l'export 3MF; la compatibilità universale sarà ottenuta per livelli e verificata con fixture reali, non dichiarata sulla sola base dell'estensione del file. La CI sul commit precedente `405ce16` è verde (run `48286075421`); questa nota non aggiunge ancora parser né dichiara supportati nuovi slicer.


### Primo contratto neutrale per gli artefatti post-slicing (09/12)

Aggiunto `src/core/geometry/support-artifact.ts`: definisce `SupportArtifact` indipendente dallo slicer, con mesh triangolare, unità esplicita in mm, matrice 4×4 verso il frame del modello, ruolo/provenienza e dati di presa opzionali. `validateSupportArtifact()` controlla identificativo, ruolo, unità, sorgente, mesh, indici, trasformazione e misure opzionali; `isIdentifiedSupport()` ammette alla futura analisi soltanto gli artefatti classificati esplicitamente come `support`. Aggiunti test in `tests/support-artifact.test.ts` per mesh valide, ruolo sconosciuto, indici fuori intervallo, trasformazioni non finite e misure di presa non valide.

Questo è il confine dati per i futuri adapter, non un parser 3MF/G-code e non prova ancora la presa/estrazione. Non classifica automaticamente mesh di file arbitrari. CI da verificare sul nuovo head.


### Importazione 3MF multi-oggetto senza perdita di coordinate (09/12)

- Aggiunta `collect3mfArtifacts()` e `import3mfArtifacts()` in `src/core/geometry/import.ts`. Il percorso usa `ThreeMFLoader`, mantiene ogni mesh separata, conserva la matrice mondo (inclusi i transform di parent e componenti) e crea `SupportArtifact` nel contratto neutrale.
- Gli identificativi derivano dai nomi degli oggetti quando presenti e vengono resi univoci anche se lo slicer ripete i nomi.
- Il ruolo viene sempre impostato a `unknown`: la presenza di una mesh in un 3MF post-slicing non prova che sia un supporto. Non viene eseguita normalizzazione all'origine in questo nuovo percorso.
- Il vecchio `importModelFile()` resta invariato per la visualizzazione/import generica che richiede una mesh unica normalizzata; il nuovo percorso è separato per non rompere i flussi esistenti.
- Aggiunti test per mesh separate, coordinate locali, trasformazioni mondo annidate, nomi duplicati e classificazione conservativa. Questo non è ancora un parser semantico dei metadati supporto specifici Bambu/Orca/Anycubic né dimostra che un file esportato da ciascuno slicer contenga i supporti.
- CI sul nuovo HEAD da verificare.


### Controllo esplicito delle unità nei pacchetti 3MF (09/12)

- Verificato il comportamento di `ThreeMFLoader` della versione `three@0.180`: il loader legge l'attributo `unit` ma non converte le coordinate in millimetri. Dichiarare sempre `units: 'mm'` senza controllare il file poteva quindi produrre artefatti con scala errata quando il pacchetto usava pollici, centimetri o metri.
- Aggiunta `validate3mfMillimeterUnits()` prima del parsing: controlla il documento radice e tutti i documenti modello annidati nell'archivio. Accetta `millimeter` e l'unità omessa (default 3MF = millimetri); rifiuta in modo esplicito le altre unità anziché applicare una scala indovinata.
- Aggiunti test per unità mm, unità omessa, pollici/centimetri e unità non-mm in un componente esterno. Il vecchio import generico `importModelFile()` non cambia.
- Limite ancora aperto: il loader standard non conserva i metadati specifici degli slicer (`model_settings.config`, relazioni/istanze e ruoli supporto). Il prossimo passo deve leggere il pacchetto ZIP/XML in modo mirato e validare i riferimenti tra oggetti, senza dedurre il ruolo dalle sole mesh.
- La CI va verificata sul nuovo HEAD prima di considerare conclusa questa sottofase.


### Correzione del fallback i18n per l'avviso sulle unità 3MF (09/12)

Il primo workflow dopo l'aggiunta del controllo unità ha correttamente segnalato che il nuovo messaggio non era incluso nell'elenco esplicito delle chiavi ammesse al fallback inglese: 41 file di test erano verdi, ma `tests/i18n.test.ts` falliva sulle lingue senza traduzione locale. Aggiunta la chiave all'elenco di fallback e verificata la presenza della traduzione inglese. Non è stato indebolito il controllo: il messaggio rimane obbligatorio nel catalogo sorgente e nel catalogo inglese. La CI sul nuovo HEAD è da verificare.


### Verifica CI del controllo unità 3MF (09/12)

Il workflow GitHub Actions `48302596692` sul commit `1389bb45dd6ee721427446cd0570c3b481174083` è **verde**: 363/363 test in 42 file; build connettore MCP, typecheck/build principale e fallback 404 superati. Il workflow precedente `48302172982` aveva fallito esclusivamente perché il nuovo messaggio non era ammesso nella lista esplicita di fallback inglese e perché il catalogo sorgente non era ancora stato rigenerato in ordine; entrambi i problemi sono stati corretti e il controllo non è stato disattivato. La PR resta draft e non è stata unita.


Verifica successiva dopo l'aggiornamento della descrizione PR e della documentazione: workflow `48302891110` sul HEAD `5589ad17f711c7ac59d942d905e1bd1ce8cefc3a` nuovamente **verde**. Test, build connettore, typecheck/build principale e fallback 404 completati; deploy saltato per PR draft.


### Primo adapter G-code neutrale: percorsi supporto esplicitamente marcati (09/12)

- Aggiunto `src/core/geometry/gcode.ts` con `parseGcodeSupportPaths()`: legge solo estrusioni accompagnate da marcatori espliciti, distinguendo supporto e interfaccia. Riconosce `;TYPE:` (dialetto Slic3r/Prusa e varianti) e `; FEATURE:` (tag firmware compatibili Bambu). Il test upstream [OrcaSlicer test_gcodeprocessor.cpp](https://github.com/OrcaSlicer/OrcaSlicer/blob/0299b5c2d78bd87094430245e85ab8293f7b77a1/tests/fff_print/test_gcodeprocessor.cpp) include esplicitamente `; FEATURE: Support`; aggiunto un fixture corrispondente.
- Il parser gestisce G20/G21, G90/G91, M82/M83, G92, G28, cambio utensile, retrazioni e reset E. Le unità coordinate/filamento vengono riportate a mm.
- Il risultato è volutamente una polilinea di centrolinea con lunghezza di filamento estruso e riferimenti alle righe sorgenti; **non è una mesh**, non contiene larghezza/altezza del cordone e non permette ancora di calcolare diametro o presa. Le mosse ad arco G2/G3 sono segnalate come incomplete, non approssimate in segmenti rettilinei.
- Se mancano marcatori di feature espliciti, il parser non classifica estrusioni come supporto e restituisce `complete: false`. Aggiunti test sintetici per marcatori Prusa/Orca, coordinate assolute/relative, unità in pollici, reset/retrazioni, cambio utensile e archi.
- Riferimenti di formato: [Prusa G-code Viewer](https://help.prusa3d.com/article/prusaslicer-g-code-viewer_193152) documenta i commenti `;TYPE:` e le informazioni aggiunte da PrusaSlicer 2.3+; [OrcaSlicer McpTools.hpp](https://github.com/OrcaSlicer/OrcaSlicer/blob/0299b5c2d78bd87094430245e85ab8293f7b77a1/src/slic3r/GUI/Mcp/McpTools.hpp) fa riferimento ai nomi inglesi dei tag `;FEATURE:`.
- Questi sono adapter iniziali basati sui commenti, non certificazione di compatibilità con ogni versione/slicer. Restano fixture G-code reali, validazione delle varianti effettive Anycubic/Bambu/Orca/Prusa/Cura e ricostruzione volumetrica (se fattibile) prima di usare i percorsi per la verifica di presa.
- CI sul nuovo HEAD da verificare.


### Correzione del primo test G-code e verifica CI (09/12)

Il primo workflow `48303337189` ha rilevato che il parser non produceva percorsi: `positionCopy()` restituiva un riferimento alla stessa tupla mutabile, quindi la posizione iniziale cambiava insieme a quella finale e ogni segmento risultava di lunghezza zero. Corretto creando una copia effettiva dei tre assi. Raffinato anche `G28` per non assumere che gli assi non richiesti siano stati homed; aggiunto un test dedicato. Il test di diagnostica ora controlla che un file con marcatori e movimenti supporto espliciti non produca avvisi.

Il workflow `48303829116` sul commit `7dde1f40a3588d0b387b7ce4626a503a70b5ef7f` è **verde**: 370/370 test in 43 file; build connettore MCP, typecheck/build principale e fallback 404 superati. Il deploy è saltato perché la PR è draft.

**Limiti del parser G-code:** gli archi G2/G3 sono dichiarati incompleti; non sono ancora coperti tutti i comandi firmware, i formati compressi o le varianti dei commenti. I percorsi sono solo centrolinee e non rappresentano il volume del supporto. Prima di collegarli alla simulazione di presa servono fixture reali da slicer e una ricostruzione volumetrica attendibile (larghezza/altezza o mesh esportata); in assenza, l'esito resta `not-verified`.


Il risultato G-code espone ora esplicitamente `coordinateFrame: 'machine'`: le coordinate sono nel sistema macchina/bed del G-code, non nel sistema locale del modello. Senza metadati affidabili di piazzamento, origine e trasformazione della piastra, non vengono trasformate né confrontate con le mesh del modello. Aggiunto un test per impedire che il frame venga perso nei consumer futuri.


Verifica successiva dopo l'esplicitazione del frame macchina: workflow `48304150898` sul commit `25b6cbcba4ad5e2e68a77bd35f40527e584ef21a` **verde**, 370/370 test in 43 file; build connettore, build principale e fallback 404 superati. Il deploy resta saltato per PR draft.


### Riconoscimento esplicito dei supporti nel 3MF Core (09/12)

- Il 3MF Core definisce il tipo oggetto `support` e `solidsupport`. L'importatore ora legge questi attributi XML e li usa solo per oggetti con mesh diretta, nome presente e non ambiguo. Il nome viene associato al `Mesh.name` conservato da `ThreeMFLoader`.
- Gli oggetti compositi, senza nome, di tipo `model`/`surface`/`other` o con nomi in conflitto restano `unknown`. Non si deduce il ruolo dal nome commerciale, dal colore o dalla forma della mesh. Il tipo standard non identifica l'interfaccia, che resta da gestire tramite adapter specifici solo quando i metadati lo provano.
- Aggiunti test ZIP/XML per `support`, `solidsupport`, tipi non-supporto, oggetti compositi, nome mancante, entità XML e conflitti; test anche sul passaggio del ruolo nel `SupportArtifact`.
- Riferimento: [3MF Core Specification v1.3.0, Object Resources](https://github.com/3MFConsortium/spec_core/blob/master/3MF%20Core%20Specification.md) definisce i valori validi del tipo oggetto e il comportamento dei supporti.
- Il workflow `48304592246` sul commit `b10e526c79d658d77ce3f61eda0a2becd3f63c04` è **verde**: 373/373 test in 43 file; build connettore, build principale e fallback 404 superati. Il deploy è saltato per PR draft.
- Limite: molti slicer possono non usare i tipi standard per i supporti post-slicing o possono salvare i supporti nel G-code/estensioni proprietarie. Il fallback resta `unknown` finché non abbiamo fixture reali che dimostrino una classificazione ulteriore.


### Ottimizzazione lettura metadati 3MF e CI (09/12)

- Consolidata la lettura del pacchetto in un solo passaggio ZIP per l'importatore dedicato: unità e ruoli espliciti vengono analizzati dagli stessi XML già estratti. Le stringhe XML vengono rilasciate prima del parsing della scena Three.js; il loader esegue poi il proprio parsing del 3MF. Evitata la precedente doppia decompressione aggiuntiva del pacchetto da parte dei due controlli indipendenti.
- Il workflow `48305083483` sul commit `d8fe7c6a7385dbcb0e3b5d61ff0e1a399a2eddc1` è **verde**: 373/373 test in 43 file; build connettore MCP, typecheck/build principale e fallback 404 superati. Deploy saltato per PR draft.


### Fixture del marcatore G-code Bambu-compatible (09/12)

Il parser è stato verificato anche con una fixture che riproduce il marcatore `; FEATURE: Support` usato nei test upstream di OrcaSlicer (il test distingue i tag `FEATURE:` per firmware Bambu-compatibile dai tag `TYPE:` Slic3r-compatible). Il test verifica che l'estrusione sotto il marcatore supporto venga raccolta e che `Outer wall` successivo non venga classificato come supporto. Resta una fixture di test, non un file G-code reale completo esportato da uno slicer.

Il workflow `48305500502` sul commit `075ed17a7a33feb2a930cd7e7e2a1657fdd6ae97` è **verde**: 374/374 test in 43 file; build connettore MCP, typecheck/build principale e fallback 404 superati. Deploy saltato per PR draft.


### Pre-screen mesh della traiettoria di estrazione e collegamento SupportArtifact (09/12)

- Aggiunta `checkMeshSupportExtraction()` in `tool-access.ts`: campiona la traslazione rigida di una mesh di supporto già staccata contro un BVH di mesh ostacolo nello stesso frame. Ogni triangolo del supporto è racchiuso nel proprio AABB; il margine di collisione include `clearance + sampleStep/2` per non lasciare intervalli non verificati tra campioni. È conservativo e può segnalare falsi blocchi.
- Budget espliciti per campioni e query AABB; superare il budget restituisce `not-verified`, mai `path-clear`. Risultati `blocked` riportano distanza, mesh ostacolo e triangolo supporto.
- Aggiunto `support-removal.ts`: applica la matrice 4x4 col-major di `SupportArtifact` nel frame del modello, rifiuta trasformazioni non affini/singolari e collega solo artefatti con ruolo esplicito `support` a `checkMeshSupportExtraction()`. Gli ostacoli devono essere già nello stesso frame.
- Test su collisione, percorso libero, budget, input malformati, trasformazione e ruolo unknown. La CI `48307355241` sul commit `e54d16b89ec9d7270a047d82a57f0ea2cd01e2f4` è **verde**: 382/382 test in 44 file; build connettore MCP, build principale e fallback 404 superati.
- **Limite fondamentale:** `path-clear` certifica solo la traslazione della mesh già distaccata. Non verifica inserimento pinza, contatto/presa, forza, rotazione, flessione o rottura iniziale delle interfacce. La funzione non è ancora collegata a `trappedSupports` né a un flusso UI; non mostrare questo risultato come "supporto rimovibile".


### Pre-screen combinato per candidato di rimozione con pinza (09/12)

- Aggiunta `checkSupportArtifactRemovalCandidate()` in `support-removal.ts`: per artefatti con ruolo esplicito `support` combina accesso mesh della pinza, fit dimensionale dei becchi e pre-screen di traslazione mesh dopo il distacco.
- Il diametro deve essere una misura locale attendibile al punto di presa (`grip.diameterMm`); il punto `target` deve ricadere sulla superficie mesh entro una tolleranza esplicita e un budget di triangoli. In assenza di misura o punto verificabile restituisce `not-verified`.
- Prova per default due roll della pinza (0°/90°) e riusa il BVH degli ostacoli. Se accesso, fit dimensionale e traslazione passano, restituisce `candidate`, non `removable`.
- Test aggiunti per target lontano, diametro mancante, fit incompatibile e percorso candidato. CI `48308099653` sul commit `5901769d406e98c54d23457a2cdd70186887718f` **verde**: 385/385 test in 44 file; build connettore MCP, build principale e fallback 404 superati.
- Limite ancora sostanziale: non verifica contatto effettivo, chiusura dei becchi sul supporto, forza/attrito, rottura dell'interfaccia, rotazione/manovra del supporto durante l'estrazione. Non è ancora collegato a `trappedSupports` o alla UI; il risultato `candidate` è soltanto un pre-screen geometrico.


Il workflow `48308354646` sul commit documentale `e25ae6d76366447eef00b95968f4e38a0713fb28` è anch'esso **verde**: 385/385 test in 44 file, build connettore, build principale e fallback 404 superati. Nessun deploy perché la PR resta draft.


Il candidato ora può ricevere una direzione di estrazione distinta da quella usata per inserire la pinza: se non specificata, l'estrazione resta opposta all'avvicinamento. Aggiunto un test con accesso pinza libero ma traiettoria di estrazione separata bloccata. Workflow `48308632187` sul commit `a37ddcb44ad929fd31d5aa491ce12e4f9e6d4609` **verde**: 386/386 test in 44 file; build connettore, build principale e fallback 404 superati.


Il controllo combinato valida ora anche la direzione di estrazione indipendente (vettore unitario), limita a 16 gli orientamenti roll configurabili e mantiene il budget sulla ricerca del punto di presa. Workflow `48308934098` sul commit `ff4e5b45ba09a1759c1799389ab85ead01665e9a` **verde**: 386/386 test in 44 file; build connettore, build principale e fallback 404 superati.


### Punto di presa locale associato alla misura di diametro (09/12)

- Esteso `SupportArtifact.grip` con `position` locale: la misura `diameterMm` è riferita proprio a quel punto, non a una dimensione globale della mesh. La validazione rifiuta coordinate grip non finite o vettori asse non validi.
- `checkSupportArtifactRemovalCandidate` non accetta più un target indipendente che potrebbe non corrispondere alla misura: trasforma la posizione locale nel frame modello, la verifica sulla superficie triangolata entro `targetToleranceMm` e un budget massimo di triangoli, poi la usa per l'accesso pinza.
- Senza posizione locale, diametro attendibile o punto sulla mesh entro tolleranza, l'esito è `not-verified`. Aggiunto test di trasformazione del punto grip insieme alla mesh.
- Workflow `48309546597` sul commit `7080f1626cc62381fd320f8796bf1bbaab75f5df` **verde**: 388/388 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Coerenza diametro grip e trasformazioni 3MF (09/12)

- Il diametro locale viene convertito nel frame modello solo se la matrice applica una trasformazione affine con scala uniforme (rotazione/riflessione + traslazione + scala uniforme). Il diametro viene moltiplicato per quel fattore; scale non uniformi o shear restituiscono `not-verified` perché trasformerebbero la sezione in modo anisotropo e la sola misura scalare non sarebbe attendibile.
- La ricerca del punto grip usa prima il bounding box di ogni triangolo come filtro, poi la distanza punto-triangolo; il budget massimo evita scansioni illimitate. Test su scala uniforme, scala non uniforme e budget.
- Workflow `48310206897` sul commit `bf0757485b49a06bd123f9b33484da4a052fa13d` **verde**: 390/390 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### G-code: modalità volumetrica e firmware retract (09/12)

- Il parser riconosce `M200 D...` e continua a raccogliere le geometrie delle linee supporto, ma restituisce `filamentExtrusionMm: null` in modalità volumetrica: il valore E in mm³ non viene falsamente dichiarato come lunghezza di filamento. Il risultato resta `complete: false` con warning esplicito.
- `G10/G11` interrompono la polilinea e aggiungono `firmware-retract-not-tracked`; non vengono collegati segmenti attraverso una retrazione non modellata.
- Test aggiunti per attivazione/disattivazione M200 e firmware retract. CI `48310791230` sul commit `80581a01bff27d50d7ac5ced87b2a3efd3659604` **verde**: 392/392 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### G-code: coordinate frame e spline non supportati (09/12)

- `G53` e i sistemi di coordinate `G54`–`G59` interrompono la classificazione dei percorsi e rendono il frame non verificato; non vengono riutilizzate coordinate potenzialmente stale.
- `G5` spline viene segnalato come non espanso, come già avveniva per `G2/G3`. Il parser non approssima curve con segmenti rettilinei.
- CI `48311335142` sul commit `c7b475d` **verde**: 394/394 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


Il workflow `48311576660` sul commit `47a0de364cdfdf1e7566c70be5fb3f3706d6b1f6` (documentazione e commenti aggiornati) è **verde**: 394/394 test in 44 file, build connettore, build principale e fallback 404 superati. Deploy saltato perché la PR è draft.


### Diagnostica post-slicing nell'interfaccia (09/12)

- Aggiunto il pannello "Analisi post-slicing" in PrintPanel: accetta file `3MF` e G-code (`.gcode`, `.gco`, `.g`) esportati dallo slicer.
- Per 3MF mostra mesh totali, supporti/interfacce esplicitamente identificati e oggetti sconosciuti. Per G-code mostra percorsi supporto/interfaccia, warning e frame macchina.
- Il pannello conserva solo un riepilogo, non le mesh importate; è una diagnostica per raccogliere evidenze reali multi-slicer, non una verifica di presa o rimovibilità. Il prossimo passo è collegare l'importazione al flusso di analisi senza classificare automaticamente gli oggetti sconosciuti.
- CI `48312450534` sul commit `2a36c0658f54e486e967259f4a7d0684751b9172` **verde**: 394/394 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Validazione difensiva del contratto SupportArtifact (09/12)

- `isIdentifiedSupport()` ora invoca prima `validateSupportArtifact()` e legge il ruolo soltanto dopo una validazione positiva: input `null`, oggetti incompleti o mesh malformate non causano eccezioni.
- Aggiunti test runtime per `null`, oggetto vuoto e artefatto incompleto.
- CI workflow `48354510372` sul commit `06ad362369e479ba9fec6043943b04f8289c01c2` **verde**: 395/395 test in 44 file; build connettore MCP, build principale e fallback 404 superati. Il deploy resta saltato perché la PR è draft.


### G-code: fattore di flusso per estrusore (09/12)

- Il parser applica i comandi `M221 S...` al calcolo di `filamentExtrusionMm`, mantenendo il fattore per utensile (`M221 Tn S...`). La coordinata E cumulativa resta quella comandata dal firmware; il fattore modifica soltanto la quantità effettiva riportata.
- Fattori fuori dall'intervallo prudenziale 0–1000 vengono ignorati e generano `flow-rate-not-tracked`, così il risultato resta incompleto invece di riportare una misura falsa.
- Test aggiunti per override 50% e 150% su estrusori diversi e per valori non validi. CI workflow `48355220972` sul commit `df419a6` **verde**: 397/397 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Diagnostica G-code localizzata (09/12)

- Il pannello post-slicing traduce ora i codici di warning del parser in messaggi leggibili: marcatori assenti, estrusione volumetrica, firmware retract, frame macchina/offset non supportati, archi/spline non ricostruiti e fattore M221 non valido.
- Le stringhe sono registrate tramite chiamate `t()` statiche, incluse nel catalogo sorgente e nel fallback inglese; le altre lingue usano il fallback senza mostrare codici tecnici grezzi.
- CI workflow `48356023004` sul commit `07ca8f5` **verde**: 397/397 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Rimozione supporti: ostacoli obbligatori per una verifica positiva (09/12)

- `checkSupportArtifactExtraction()` e `checkSupportArtifactRemovalCandidate()` ora restituiscono `not-verified` se la geometria degli ostacoli/modello manca o è una lista vuota. Non viene più possibile ottenere un esito `path-clear`/`candidate` soltanto perché non è stata fornita alcuna mesh ambiente.
- Gli input runtime con lista ostacoli mancante vengono gestiti senza eccezioni. I test usano un ostacolo di fixture lontano per rappresentare un ambiente noto ma libero.
- CI workflow `48356677518` sul commit `7a47717` **verde**: 398/398 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Presa: orientamento della pinza rispetto all'asse del supporto (09/12)

- Il campo opzionale `grip.axis` di `SupportArtifact` è ora definito come asse longitudinale locale del supporto al punto di presa.
- Se l'asse è disponibile e non parallelo alla direzione di avvicinamento, `checkSupportArtifactRemovalCandidate()` trasforma l'asse nel frame modello e calcola il roll della pinza per allineare la larghezza delle ganasce all'asse del supporto, mantenendo l'apertura trasversale. Se l'asse è parallelo all'avvicinamento o non trasformabile, l'esito è `not-verified` anziché scegliere un orientamento arbitrario.
- Se l'asse non è fornito, resta il fallback dei roll 0°/90°; se il chiamante fornisce esplicitamente `rollRadians`, prevale la configurazione esplicita. Questo migliora l'orientamento geometrico, ma non simula ancora contatto/forza/attrito o distacco.
- CI workflow `48357462271` sul commit `da150eb` **verde**: 399/399 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Profilo pinza a becco configurabile dall'utente (09/12)

- Aggiunto `UserSetup.needleNoseTool` con le otto dimensioni geometriche della pinza. Il profilo generico precedente è ora centralizzato in `DEFAULT_NEEDLE_NOSE_TOOL` e usato solo come fallback.
- In Impostazioni è presente la sezione Pinza a becco: l'utente può inserire le misure, salvarle tutte insieme o ripristinare il profilo generico. Il salvataggio valida valori positivi e profondità d'inserimento non superiore alla lunghezza fisica ganasce+collo; la validazione core applica lo stesso vincolo anche all'accesso su mesh.
- `orientInputFor()` trasferisce il profilo a `evaluateDesign()` e `trappedSupports()`. Le sessioni aperte ricalcolano l'analisi quando il profilo viene salvato; la procedura guidata di modifica stampante conserva la configurazione.
- Il profilo configura solo gli ingombri geometrici della pinza: non misura né simula forza, attrito, contatto, tenuta o rottura iniziale. Le dimensioni vanno misurate sull'utensile reale.
- CI workflow `48359481773` sul commit `8b598ba` **verde**: 401/401 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Diagnostica post-slicing: misure di presa mancanti (09/12)

- Il riepilogo 3MF mostra ora quanti supporti espliciti dispongono di un punto e diametro di presa misurati e quanti ne sono privi. La diagnostica non avvia il test di rimozione se mancano geometria ostacolo o dati di presa attendibili.
- Rimossi dal catalogo i18n i vecchi messaggi non più usati; i nuovi messaggi restano estratti tramite chiamate `t()` statiche e hanno fallback inglese.
- CI workflow `48360985681` sul commit `8a5b4b9` **verde**: 401/401 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Classificazione manuale degli oggetti 3MF senza metadati (09/12)

- Il pannello post-slicing elenca le mesh separate del 3MF e permette di assegnare esplicitamente il ruolo `support`, `interface`, `obstacle` o `unknown`. È un intervento manuale e locale alla diagnostica corrente: non modifica il file e non applica euristiche ai nomi.
- Il riepilogo aggiorna conteggi e disponibilità di punto/diametro grip mentre si classificano gli oggetti. La classificazione non avvia ancora la simulazione di rimovibilità: restano necessari geometria ostacolo correttamente associata e misure di presa attendibili.
- CI workflow `48361642169` sul commit `f90a18d` **verde**: 401/401 test in 44 file; build connettore MCP, build principale e fallback 404 superati.


### Statistiche supporti OrcaSlicer-compatible (09/12)

- Aggiunto `parseSlicerStatistics()` per il formato versionato `statistics.json` v1: verifica unità esplicite mm/mm3/g, legge volume e peso supporti per filamento e per oggetto, rifiuta versioni/unità sconosciute e mantiene `null` quando una quantità manca o non è finita.
- Aggiunto `parseEmbeddedSlicerStatistics()` per i file `Metadata/plate_N.statistics.json` incorporati nei 3MF sliced. Il pannello legge sia il JSON esportato separatamente sia i rapporti incorporati nel 3MF, mostrando totale e dettaglio per oggetto.
- La documentazione OrcaSlicer indica che `Gcode.3MF` include G-code e informazioni printer/material/process; le statistiche sono opzionali (attivazione `Export statistics with G-code`) e possono includere support volume/weight per filamento e oggetto. `Toolpaths as OBJ` esporta invece il preview 3D dei percorsi. Questi dati non costituiscono una mesh di supporto né indicano posizione o traiettoria di estrazione: restano diagnostica quantitativa. Riferimento: [OrcaSlicer – Import and Export](https://github.com/OrcaSlicer/OrcaSlicer/wiki/import_export), sezioni Export Sliced / Export Statistics.
- Non è ancora dimostrato che ogni versione di Anycubic Slicer Next esporti lo stesso schema; servono fixture reali prima di dichiarare compatibilità.
- CI workflow `48364552768` sul commit `1600a7b` **verde**: 409/409 test in 45 file; build connettore MCP, build principale e fallback 404 superati.


### Collegamento tra artefatti 3MF e pre-screen di rimozione (09/12)

- Aggiunta `checkImportedSupportArtifactRemovalCandidate()`: riceve l'elenco di artefatti importati e classificati, seleziona il supporto tramite ID e costruisce la scena collisioni usando esclusivamente le mesh con ruolo esplicito `obstacle`.
- Supporto e ostacoli vengono trasformati nel frame comune del modello prima del controllo. Le mesh `unknown` e `interface` non vengono promosse automaticamente a ostacoli; se non resta almeno un ostacolo esplicito, l'esito è `not-verified`.
- Gestiti ID assenti/duplicati, ruoli errati e trasformazioni non valide con esito prudente. Aggiunti test d'integrazione con ostacoli lontani, mesh non classificate, interfacce e trasformazioni invalide.
- Il bridge core è collegato al pannello UI tramite Web Worker: la UI raccoglie punto/diametro grip misurati e direzioni, mentre il worker esegue il pre-screen. Non è un test fisico né prova che il supporto sia rimovibile.

- Verifica CI del branch sul commit `459630b`: workflow `48410363267` **verde**, 413/413 test in 45 file; build connettore MCP, build principale e fallback 404 superati. Deploy saltato perché la PR resta draft.


### Pre-screen di rimozione collegato alla UI e al Web Worker (10/12)

- Il pannello **Analisi post-slicing** invoca ora `checkSupportArtifactRemovalCandidate()` tramite `supportRemovalInWorker()`: la verifica di collisione non viene eseguita sul thread dell'interfaccia e non carica il motore CSG.
- L'utente seleziona un artefatto classificato esplicitamente come supporto e classifica separatamente le mesh del modello come ostacoli. Inserisce coordinate locali del punto di presa, diametro misurato, direzione di avvicinamento nel frame modello e distanza di estrazione; la direzione di estrazione è opzionale e, se omessa, usa il verso opposto all'avvicinamento.
- Il controllo usa il profilo pinza configurato nelle Impostazioni (fallback generico solo se non configurato). Le mesh ostacolo vengono trasformate nel frame del modello; input mancanti o trasformazioni non valide non vengono sostituiti con valori inventati.
- L'esito resta un pre-screen geometrico: non simula contatto/chiusura effettiva dei becchi, forza, attrito, rottura iniziale o rotazioni/manovre del supporto. Il punto grip è attualmente inserito manualmente in coordinate locali; manca una selezione interattiva direttamente sulla mesh.
- I workflow `48463571576` e `48463711999` hanno rilevato che le nuove frasi mancavano dalla whitelist di fallback inglese per le altre lingue. Aggiunti i 33 fallback in `tests/i18n.test.ts` e le traduzioni inglesi in `src/i18n/locales/en.json`. Il run `48463838763` ha poi superato 413 test e build MCP, ma ha rilevato un tipo `Vec3` readonly incompatibile con il tuple mutabile richiesto dal core; corretto in `e1a4a50`.
- CI `48463970239` sul commit `e1a4a50` **verde**: 413/413 test in 45 file, build connettore MCP, build principale e fallback 404 superati. Deploy saltato perché la PR resta draft. Nessun test fisico né fixture reale post-slicing Anycubic/Bambu/Orca/Prusa è stato eseguito in questa sottofase.


### Selezione interattiva del punto grip sulla mesh 3D (10/12)

- Aggiunto `SupportArtifactViewer`, visualizzatore Three.js dedicato agli artefatti post-slicing importati dal 3MF: supporti, interfacce, ostacoli e oggetti non classificati hanno colori distinti.
- La scena applica le trasformazioni originali `transformToModel`; il tocco/click su un supporto selezionato usa il raycasting Three.js e converte il punto d'intersezione dal frame modello alle coordinate locali dell'artefatto con `worldToLocal`.
- Le tre coordinate grip vengono compilate dalla selezione e restano modificabili manualmente. Il diametro continua a richiedere una misura attendibile: non viene dedotto dalla mesh.
- Rotazione/zoom tramite OrbitControls; selezione solo sul supporto esplicitamente selezionato, così un tap su un ostacolo non può impostare accidentalmente il grip.
- CI workflow `48469403732` sul commit `a98142f` **verde**: test, build connettore MCP, build principale e fallback 404 superati. Deploy saltato perché la PR è draft.
- Limiti: il viewer mostra la geometria importata, non la mesh generata dei supporti se lo slicer non la esporta separatamente; non simula contatto, forza, attrito, rottura o rotazioni di estrazione.


- **Legenda del visualizzatore 3D (10/12):** aggiunta legenda colori per supporto, modello/ostacolo, interfaccia e mesh non classificata. L'etichetta accessibile riutilizza una chiave i18n esistente. CI finale del codice `48469676780` sul commit `147e910` **verde**: test, build MCP, build principale e fallback 404 superati.


### Metadati di provenienza 3MF (10/12)

- Aggiunto il rilevamento conservativo dello slicer dai metadati espliciti del pacchetto: Anycubic Slicer Next (chiave client ACNext), Bambu Studio, OrcaSlicer, PrusaSlicer, Cura e Creality Print; per gli altri valori Application non vuoti viene conservata la stringa originale.
- La versione viene registrata solo quando dichiarata; il dato rilevato viene associato agli artefatti importati e può essere sovrascritto da una provenienza esplicita fornita dall'adapter.
- Test sintetici per i formati di metadati riconosciuti, metadati assenti, exporter sconosciuto e archivio non valido.
- CI workflow `48502971808` sul commit `2c532ed` **verde**: test, build connettore, build principale e fallback 404 superati. Il deploy resta saltato perché la PR è draft.
- Questi test verificano il parsing dei metadati, non costituiscono fixture reali post-slicing né certificano l'estrazione delle mesh supporto dai singoli slicer.


### Test d'integrazione provenienza 3MF (10/12)

- Aggiunti test del percorso `import3mfArtifactsFromBuffer()`: il pacchetto viene ispezionato per unità, dichiarazione del ruolo e metadati di provenienza; viene verificata l'associazione di slicer/versione agli artefatti e la precedenza della provenienza esplicita dell'adapter.
- Nei test Node il parser `ThreeMFLoader` è sostituito da una scena mesh controllata: il loader Three.js richiede `DOMParser`, disponibile nel browser ma non nell'ambiente Vitest Node. Questi test quindi verificano il bridge e i metadati, non il parsing completo del modello da parte di Three.js.
- CI workflow `48506146553` sul commit `e9a9d81` **verde**: 423/423 test in 46 file, build connettore MCP, build principale e fallback 404 superati. Deploy saltato perché la PR resta draft.
