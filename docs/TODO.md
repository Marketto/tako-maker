# Da fare

Attività in corso o da fare. Quando una è conclusa, spostala in [COMPLETED.md](COMPLETED.md) con la data.

> **Ambito corrente (10/12/2026):** rimandare per richiesta dell'utente tutte le verifiche legate a file 3MF/G-code, slicer e stampanti, incluse fixture reali e compatibilità multi-slicer. Non riprenderle finché l'utente non lo richiede. Proseguire con affidabilità generale dei modelli, meccanismi, ritenuta dei giunti e integrazione MCP.

## Da verificare

- **Comandi rapidi senza AI (13/12):** in chat, su un modello con più parti, provare «colora la ruota di rosso», «fai tutto bianco», «rinomina il coperchio in Tappo», «togli la bandierina», «fallo più grande del 20%», «rendilo alto 8 cm», «ruota il coperchio di 90°», «sposta la maniglia di 5 mm a destra», «annulla». Devono essere fatti subito con la nota «Fatto dall'app, senza AI»; le richieste più complesse devono andare ancora all'assistente.
- **Giunture organiche per giocattoli (13/12):** chiedere all'assistente un maialino o un orsetto snodato e controllare che zampe e testa siano compenetrate nel corpo con `ball` sui giunti, che si veda solo una linea sottile (niente tasche o dischi), che orecchie e muso abbiano `blend` e che i perni siano a scatto con parti separate. Stampare una zampa: gioco della sfera, scatto, superficie della calotta (può servire un supporto leggero sotto la sfera).
- **Correzioni con un tocco (13/12):** con un coperchio che urta nel movimento previsto, un perno corto che si sfila, un occhio in PETG su un corpo in PLA e un modello con più colori di quelli della stampante, controllare che arrivino le domande con la correzione, che toccandola il problema sparisca dopo il ricalcolo e che «Lascia così» non la riproponga. Controllare a 390 px che le etichette lunghe delle opzioni (es. «“Occhio” in PLA Giallo», l'elenco dei colori uniti) si leggano.
- **Modelli pronti (13/12):** stampare una volta ogni modello con le misure predefinite ([MODELLI-PRONTI.md](MODELLI-PRONTI.md)). Controllare che:
  - scatola a pressione: il coperchio entri e resti chiuso senza forzare (gioco `pressFit`, circa 0,2 mm per lato);
  - scatola con cerniera: stampata aperta senza supporti nelle nocche, si chiuda ruotando il coperchio di 180° e il coperchio appoggi sul bordo;
  - gancio da anta: la fetta di prova calzi sull’anta, l’anta si chiuda ancora con il ponte da 3 mm e il gancio regga un cappotto; gancio con le viti: fori a goccia puliti e viti da 4 mm a filo;
  - distanziale: la vite da 6 mm passi senza gioco eccessivo;
  - supporto per telefono: il telefono con la cover entri nella sede, il supporto non si ribalti e il cavo passi dall’incavo;
  - manopola a D: entri a pressione su un albero da 6 mm (potenziometro) senza spaccarsi e non giri a vuoto.
  - In chat: «scatola con coperchio», «manopola», «phone stand» mostrano il modulo senza consumare token; richieste ambigue o di modifica vanno all’assistente. Home e modulo a 390 px su un telefono vero.

- **Misure dell'oggetto finito (08/12):** in alto a destra sull'anteprima c'è la pastiglia «L × P × A mm». Toccandola compaiono sul modello 3D la scatola tratteggiata e le tre quote. Controllare a 390 px che non copra i pulsanti «Muovi» e «3D», che sul telefono ora sono sotto.
- **Supporti in zone chiuse e rimozione con pinze a becco (09/12):** stato e limiti dettagliati in [Integrazione dei supporti reali dello slicer](TODO.md#integrazione-dei-supporti-reali-dello-slicer-09-12) e [Compatibilità multi-slicer](TODO.md#compatibilità-multi-slicer-per-lanalisi-dei-supporti-09-12).
  - [x] Verifica dell'accesso rettilineo con due becchi, collo, collisioni mesh e roll alternativi; avvisi distinti tra ostacolo del profilo provato e accesso non verificato.
  - [x] Profilo pinza a becco configurabile in Impostazioni con dimensioni reali; profilo generico solo come fallback. Le modifiche salvate aggiornano le analisi dei progetti aperti.
  - [x] Pre-screen di estrazione mesh già staccata e candidato di rimozione che combina accesso, punto/diametro grip misurati, orientamento rispetto all'asse locale e traslazione; geometria ostacolo mancante restituisce `not-verified`.
  - [x] Aggiunto il flusso diagnostico 3MF con classificazione manuale esplicita di mesh sconosciute (`support`, `interface`, `obstacle`, `unknown`), senza euristiche e senza modificare il file.
- [x] Aggiunto parser `statistics.json` v1 OrcaSlicer-compatible, sia come file autonomo sia incorporato in `Metadata/plate_N.statistics.json` nel 3MF sliced; legge volumi/pesi aggregati e per oggetto, senza dedurre geometria.
- [x] Collegato il bridge al pannello UI tramite Web Worker: selezione esplicita del supporto e degli ostacoli, punto grip selezionabile sulla mesh 3D e coordinate locali modificabili, diametro misurato, direzione di accesso/estrazione e distanza. Il profilo pinza configurato viene riutilizzato. Il controllo resta un pre-screen geometrico.
- [ ] Validare il formato statistics.json e i marcatori G-code su fixture reali di Anycubic Slicer Next, Bambu Studio/OrcaSlicer e PrusaSlicer; non dichiarare compatibilità senza fixture/versioni verificate.
  - [ ] Simulare chiusura/contatto dei becchi, forza/attrito, distacco iniziale e manovre/rotazioni durante l'estrazione. Il risultato `candidate` resta un pre-screen geometrico, non una certificazione di rimovibilità.
  - [ ] Calibrare e validare il profilo con una pinza reale; misurare prestazioni su modelli densi e telefono.
- **Takotta e icone (08/12):** su un telefono vero controllare che Takotta segua il dito con lo sguardo, che trascinando sopra arrivino la carezza (occhi a cuore, bolle) e tenendo premuto l'abbraccio, senza far scorrere la pagina; che dopo 2 minuti fermi si addormenti e si svegli al tocco. Installare l'app e controllare la nuova icona su Android (anche rotonda) e iPhone, e la favicon nella scheda del browser.

- **Movimenti, animazioni e colori (08/12):**
  - Con un modello con parti mobili (coperchio, ruota, cerniere o leve), dopo l'anteprima arrivano gli avvisi «urta», «si sfila» e «non riesce a muoversi». Controllare che siano sensati e che l'assistente li corregga.
  - «Muovi» anima le parti mobili.
  - Il file del pulsante «3D» (.glb) va aperto nel Visualizzatore 3D di Windows, in Anteprima di macOS e su https://gltf-viewer.donmccurdy.com: deve contenere le animazioni «Tutti i movimenti» e una per parte.
  - Il controllo deve restare sotto i 2,5 s.
  - Nella scelta del colore: la casella «Cambia anche le altre parti in…» e l'avviso quando il piatto supera i colori della stampante, per esempio una A1 senza AMS con 2 colori.
- **Corpo flessibile e colori delle parti (08/12):**
  - Chiedere un animale o un giocattolo «flexi». L'assistente deve impostare `toy` e proporre `suggest_flexi`; l'app deve chiedere conferma prima di snodare il corpo (mai su oggetti che non sono giocattoli o modellini).
  - Stampare un corpo da 4 segmenti in PLA: gli snodi devono staccarsi con una piccola torsione e piegarsi di circa ±15° senza saldarsi. Se si saldano, aumentare `FLEXI.gap` o il gioco delle cerniere.
  - Toccando il nome di una parte in basso sul modello (in alto sul telefono) si apre la scelta del colore. Controllare che i materiali incompatibili (es. PETG su occhi incassati in un corpo PLA) siano spenti e che il motivo sia leggibile a 390 px.
- **Giocattoli con parti mobili (07/12):** provare un giocattolo snodato e un secondo modello con cinematica diversa. Controllare che:
  - l'assistente legga la voce `giocattoli` e parta dal gioco (2–3 parti che si muovono in modo sensato, giunti nascosti nel corpo);
  - le forme siano volumi tondi (ellissoidi con `scale`, `tube` per arti e tentacoli) e non lastre estruse;
  - gli occhi siano scuri con riflesso;
  - dopo la modifica arrivi l'immagine del controllo visivo (anche con il connettore) e l'assistente si corregga al massimo due volte;
  - il costo in più resti intorno a 800 token per immagine.
- **Meccanismi sui giunti (18/11):** rifare il cruscotto da bracciolo. Controllare che il volante abbia un giunto rotary a scatto che non si sfila, che la manetta abbia gli scatti dell'app e resti in posizione dopo un urto, che la raganella faccia clic con gli scatti dell'app e che la manetta abbia l'aspetto di una manetta. Per la sella: misurare il bracciolo e stampare prima il campione dell'aggancio (la versione stampata era quella più corta).
- **Pubblicazione sulle piattaforme (18/11):** pubblicare un modello vero su MakerWorld e su Makeronline con il pacchetto. Controllare che il sito accetti il 3MF con il profilo (non solo come file del modello), che la copertina vada bene e che la descrizione si legga bene incollata.
- **Misure verificate e campioni d'aggancio (17/11):** rifare il supporto della telecamera per il letto. Controllare che l'assistente cerchi le misure del letto e della telecamera, chieda quelle che non trova (spessore della sponda, attacco della telecamera) invece di inventarle, e che il modello arrivi con un campione minimo della pinza e della sede da provare prima della stampa intera.
- **Scatti precaricati e interfaccia dei supporti (16/11):** ristampare la manopola con gli scatti: deve servire una spinta decisa per cambiare posizione, senza gioco; se è troppo dura o le lamelle si crepano, ridurre `PIN_DETENT.reachMm`. Controllare che la superficie sopra i supporti in PLA esca liscia e che i supporti si stacchino ancora a mano.
- **Gusci robusti (16/11):** riesportare il cruscotto e controllare nello slicer che gli oggetti abbiano 3 pareti, fondo da 7 strati con i supporti e 20%; dopo la stampa, che il riempimento non si veda e la pelle resti attaccata staccando i supporti.
- **Backup nel cloud.**
  1. Registra le app Dropbox e Google.
  2. Salva `DROPBOX_APP_KEY` e `GOOGLE_CLIENT_ID` come variabili del repository ([BACKUP.md](BACKUP.md)).
  3. Prova il collegamento.
  4. Pulisci il browser e prova il ripristino dal wizard.
  5. Dopo un'ora, prova «Ricollega» di Google.

  Senza le variabili resta solo il backup su file.
- **Perno rotante a scatto e già montato.** Stampa un volante con manovella e un piatto girevole. Controlla che:
  - lo scatto entri a mano senza spezzare le lamelle e non si sfili tirando (dentino 0,7 mm oltre il foro, `ROTARY_SNAP` in `src/data/guidelines.ts`);
  - con gli scatti (`detent`) il pezzo resti fermo nelle posizioni scelte senza cadere per il peso e scatti in modo netto (`PIN_DETENT`);
  - il pezzo già montato si stacchi e giri.
- **Raccordi, baricentro e impugnature.** Con «armonizza le forme» attivo chiedi un oggetto con più forme, per esempio una lampada con piede, stelo e braccio, o un manico. Controlla che:
  - i raccordi nascondano le giunzioni e non chiudano fori o incastri;
  - la domanda sulla stabilità esca solo per modelli davvero instabili;
  - con una maniglia arrivino le domande su ergonomia e mano, e l'assistente rispetti le misure.
- **Consumo di token con il connettore.** Badge e impostazioni devono mostrare la stima dopo `printopus_apri`.

## Da fare

- **Verifica reale della rimozione dei supporti:** stato e attività residue sono mantenuti nella sezione [Integrazione dei supporti reali dello slicer](#integrazione-dei-supporti-reali-dello-slicer-09-12) per evitare duplicazioni. Il profilo pinza è configurabile; restano calibrazione fisica, presa/forza e traiettorie con rotazioni.

- **Disposizione sul piatto in diagonale.**
  - Per la stampa del supporto Nordli lo slicer ha messo gli oggetti in diagonale: un pezzo era stretto e lungo quasi quanto la larghezza del piatto.
  - Idea: in `core`, provare la diagonale quando un pezzo lungo non entra dritto o lascia poco spazio.
- **Tema marino.** Il kelp è disegnato solo nei generatori dei mockup (`tools/mockup/`): manca in `src/ui/sea/shapes.ts`.


## Integrazione dei supporti reali dello slicer (09/12)

- [ ] **Ottenere geometria post-slicing identificabile.** Printopus genera progetti 3MF/STL e imposta l'uso dei supporti, ma non esegue lo slicing: `trappedSupports()` analizza le mesh del modello, non le mesh auto-generate dallo slicer.
- [x] Pannello in PrintPanel per importare 3MF/G-code/JSON statistiche; mostra mesh, percorsi, warning, ruoli e disponibilità di misure grip.
- [x] Classificazione manuale di mesh 3MF senza metadati come `support`, `interface`, `obstacle` o `unknown`, senza euristiche e senza modificare il file.
- [x] Parser statistiche OrcaSlicer-compatible v1, autonomo o incorporato in `Metadata/plate_N.statistics.json`: unità validate, volume/peso aggregati e per oggetto. Dati quantitativi, non geometria. Riferimento: [OrcaSlicer Import/Export](https://github.com/OrcaSlicer/OrcaSlicer/wiki/import_export).
- [ ] Raccogliere fixture reali post-slicing per Anycubic Slicer Next, Bambu Studio/OrcaSlicer, PrusaSlicer e altri; verificare versioni, ruoli, coordinate, unità e statistiche realmente esportate.
- [x] Definire `SupportArtifact`: mesh, coordinate/trasformazione, unità, ruolo, provenienza e misure grip opzionali; validazione conservativa.
- [x] Import 3MF non distruttivo (`collect3mfArtifacts` / `import3mfArtifacts`): conserva mesh separate e matrici mondo; i ruoli non espliciti restano `unknown` e sono assegnabili manualmente.
- [x] Non riutilizzare `importModelFile()` per i supporti: il percorso dedicato preserva identità e trasformazioni.
- [x] Integrare gli artefatti classificati nel pannello e nel Web Worker; se mancano geometria identificabile, dati di presa o budget sufficiente, restituire `not-verified`.
- [x] Selezionare direttamente sulla mesh 3D il punto grip del supporto attivo; il viewer converte il punto in coordinate locali e compila i campi X/Y/Z. Diametro e direzioni restano misure/immissioni esplicite.
- [x] Pre-screen `checkMeshSupportExtraction` e bridge `checkSupportArtifactExtraction`: traslazione rigida di una mesh già staccata contro mesh ostacolo; se la geometria ostacolo manca o è vuota, restituisce `not-verified`.
- [x] `checkSupportArtifactRemovalCandidate`: accesso pinza, punto/diametro grip misurati, asse longitudinale per orientare il roll e pre-screen di traslazione; trasformazioni non uniformi/shear restano `not-verified`.
- [ ] Simulare chiusura/contatto dei becchi, forza/attrito, rottura iniziale, rotazione/manovra del supporto e traiettoria combinata di utensile e supporto. `candidate` non equivale a supporto estraibile.
- [ ] Calibrare il profilo con una pinza reale e misurare prestazioni su modelli densi e telefoni.

### Compatibilità multi-slicer per l'analisi dei supporti (09/12)

- [x] Contratto core neutrale (`SupportArtifact`) e validazione.
- [x] Import 3MF non distruttivo con ruoli espliciti `support`/`solidsupport`; ruoli ambigui o assenti restano `unknown`.
- [x] Parser G-code per `;TYPE:` / `;FEATURE:`: centrolinee nel frame macchina, E in mm quando noto, M200 volumetrico `null`, M221 per estrusore, G10/G11, G53/G54–G59, archi G2/G3 e spline G5 gestiti conservativamente. Non ricostruisce ancora mesh né larghezza/altezza.
- [x] Parser `statistics.json` v1 OrcaSlicer-compatible, incluso nei 3MF sliced in `Metadata/plate_N.statistics.json`; i dati sono volumi/pesi e non posizione o geometria.
- [ ] Adapter verificati e fixture reali per Anycubic Slicer Next, Bambu Studio/OrcaSlicer, PrusaSlicer e altri; non dichiarare compatibilità senza fixture/versioni.
- [ ] Matrice di compatibilità con livelli espliciti: progetto pre-slicing; geometria post-slicing; supporti identificati; traiettorie ricostruite; simulazione di presa/estrazione.
- [x] Fallback conservativo: oggetti sconosciuti non inferiti; dati mancanti, unità non supportate, ostacoli assenti o budget insufficiente producono `unknown`/`not-verified` invece di un esito positivo.


- **CI del pre-screen UI/worker (10/12):** run `48463970239` sul commit `e1a4a50` **verde**: 413/413 test in 45 file, build MCP, build principale e fallback 404 superati. Deploy saltato perché la PR è draft. I due errori intermedi (fallback inglese mancante e tipo `Vec3` readonly) sono stati corretti.
- **Selezione grip su mesh 3D (10/12):** run `48469676780` sul commit `147e910` **verde**: test, build MCP, build principale e fallback 404 superati. Il viewer Three.js restituisce il punto selezionato nel frame locale dell'artefatto e mostra una legenda dei ruoli.


- **Provenienza 3MF (10/12):** [x] rilevamento slicer/versione dai metadati espliciti e associazione agli artefatti; test sintetici e CI `48502971808` verdi. [ ] Verifica con progetti reali esportati dalle versioni indicate; non equivale ancora a compatibilità post-slicing end-to-end.


- **Test d'integrazione provenienza 3MF (10/12):** [x] verificata l'associazione dei metadati al contratto degli artefatti e la precedenza della provenienza esplicita dell'adapter tramite test del percorso di importazione con `ThreeMFLoader` mockato. CI `48506146553`: 423/423 test in 46 file, build MCP, build principale e fallback 404 superati. Il parsing Three.js di un file reale resta da verificare in browser con fixture reali.
