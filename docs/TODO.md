# Da fare

Attività in corso o da fare. Quando una è conclusa, spostala in [COMPLETED.md](COMPLETED.md) con la data.

## Da verificare

- **Misure dell'oggetto finito (08/12):** in alto a destra sull'anteprima c'è la pastiglia «L × P × A mm». Toccandola compaiono sul modello 3D la scatola tratteggiata e le tre quote. Controllare a 390 px che non copra i pulsanti «Muovi» e «3D», che sul telefono ora sono sotto.
- **Supporti in zone chiuse (08/12):**
  - Sulla seppia a spinta devono comparire gli avvisi «zona chiusa» per il corpo, per le braccia e per le camme.
  - Su un guscio con una ruota dentro deve comparire la proposta di stampare le parti separate.
  - Una cavità aperta verso il piatto non deve dare avvisi.
  - Il calcolo in più deve restare sotto il secondo anche sul telefono.
- **Takotta e icone (08/12):** su un telefono vero controllare che Takotta segua il dito con lo sguardo, che trascinando sopra arrivino la carezza (occhi a cuore, bolle) e tenendo premuto l'abbraccio, senza far scorrere la pagina; che dopo 2 minuti fermi si addormenti e si svegli al tocco. Installare l'app e controllare la nuova icona su Android (anche rotonda) e iPhone, e la favicon nella scheda del browser.

- **Movimenti, animazioni e colori (08/12):**
  - Con un modello con parti mobili (coperchio, ruota, seppia snodata), dopo l'anteprima arrivano gli avvisi «urta», «si sfila» e «non riesce a muoversi». Controllare che siano sensati e che l'assistente li corregga.
  - «Muovi» anima le parti mobili.
  - Il file del pulsante «3D» (.glb) va aperto nel Visualizzatore 3D di Windows, in Anteprima di macOS e su https://gltf-viewer.donmccurdy.com: deve contenere le animazioni «Tutti i movimenti» e una per parte.
  - Il controllo deve restare sotto i 2,5 s.
  - Nella scelta del colore: la casella «Cambia anche le altre parti in…» e l'avviso quando il piatto supera i colori della stampante, per esempio una A1 senza AMS con 2 colori.
- **Corpo flessibile e colori delle parti (08/12):**
  - Chiedere una seppia o un pesce «flexi». L'assistente deve impostare `toy` e proporre `suggest_flexi`; l'app deve chiedere conferma prima di snodare il corpo (mai su oggetti che non sono giocattoli o modellini).
  - Stampare un corpo da 4 segmenti in PLA: gli snodi devono staccarsi con una piccola torsione e piegarsi di circa ±15° senza saldarsi. Se si saldano, aumentare `FLEXI.gap` o il gioco delle cerniere.
  - Toccando il nome di una parte in basso sul modello (in alto sul telefono) si apre la scelta del colore. Controllare che i materiali incompatibili (es. PETG su occhi incassati in un corpo PLA) siano spenti e che il motivo sia leggibile a 390 px.
- **Giocattoli con parti mobili (07/12):** rifare la seppia kawaii e un altro giocattolo snodato. Controllare che:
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

- **Disposizione sul piatto in diagonale.**
  - Per la stampa del supporto Nordli lo slicer ha messo gli oggetti in diagonale: un pezzo era stretto e lungo quasi quanto la larghezza del piatto.
  - Idea: in `core`, provare la diagonale quando un pezzo lungo non entra dritto o lascia poco spazio.
- **Tema marino.** Il kelp è disegnato solo nei generatori dei mockup (`tools/mockup/`): manca in `src/ui/sea/shapes.ts`.
