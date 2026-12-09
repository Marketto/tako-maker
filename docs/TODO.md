# Da fare

Attività in corso o da fare. Quando una è conclusa, spostala in [COMPLETED.md](COMPLETED.md) con la data.

## Da verificare

- **Supporti in zone chiuse e rimozione con pinze a becco (09/12):** stato attuale e limiti tecnici sono dettagliati nelle sezioni [Integrazione dei supporti reali dello slicer](TODO.md#integrazione-dei-supporti-reali-dello-slicer-09-12) e [Compatibilità multi-slicer](TODO.md#compatibilità-multi-slicer-per-lanalisi-dei-supporti-09-12). I punti ancora aperti sono integrazione nel flusso di analisi, presa/estrazione fisica e fixture post-slicing reali. 
  - Non considerare un supporto estraibile solo perché un raggio geometrico trova un'apertura: deve poter passare una pinza a becco.
  - Modellare l'utensile come volume con profilo configurabile: spessore/larghezza dei becchi, apertura utile, larghezza del collo e lunghezza raggiungibile.
  - Verificare in sequenza ingresso, orientamento, apertura/chiusura dei becchi, presa sul supporto e traiettoria di estrazione, controllando le collisioni lungo tutto il movimento. È stato aggiunto `checkNeedleNoseGripFit` per il solo filtro dimensionale diametro/apertura; va collegato a misure reali del supporto e non equivale a una presa verificata.
  - La verifica deve distinguere almeno: estraibile con pinza, accesso insufficiente/manovra impossibile, non estraibile e non verificato per limite di calcolo. Non dichiarare «estraibile» se è stata verificata soltanto la raggiungibilità.
  - [x] Il profilo standard è prudenziale e ora modificabile dall'utente in Impostazioni; il valore generico resta solo un fallback. Le dimensioni configurate vengono passate al pre-screen di accesso. Non assumere che tutte le pinze a becco abbiano le stesse dimensioni.
  - Aggiungere casi sintetici con apertura inferiore, laterale e diagonale: una via d'uscita stretta per un raggio può comunque essere troppo piccola per la pinza; una cavità chiusa deve restare non estraibile.
  - Testare anche supporti in posizioni diverse dentro lo stesso guscio e impedire che il supporto stesso ostruisca l'inserimento dei becchi.
  - Mantenere separati i controlli di accessibilità, manovrabilità e traiettoria di estrazione; non usare un singolo campionamento di raggi come prova fisica.
  - Misurare il costo computazionale e mantenere il controllo entro il budget dell'analisi sul telefono; se il budget scade, mostrare «non verificato», non un esito positivo.
  - **Stato CI (09/12):** workflow #48272304202 sul commit `1dd7c29`: 350/350 test superati (40 file), build connettore, typecheck e build principale superati. Aggiunto `checkNeedleNoseGripFit` con test per diametro del supporto, apertura massima e apertura minima: è soltanto un filtro dimensionale, non una prova di contatto o tenuta. Il BVH/SAT continua a controllare i due becchi e il collo durante l'inserimento rettilineo; manovra e traiettoria mesh di estrazione restano da implementare. Il profilo pinza è indicativo; ora è configurabile dall'utente in Impostazioni, ma va ancora calibrato con un utensile reale. Vedi [PROGRESS.md](PROGRESS.md).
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

- **Verifica reale della rimozione dei supporti.** La verifica di accesso ora supporta anche orientamenti alternativi della pinza attorno all'asse di inserimento (`rollRadians`), con test su un corridoio anisotropo. Il rilevatore `trappedSupports` prova già due orientamenti ortogonali (0° e 90°) per le traiettorie rettilinee, entro il budget di campionamento; misurare il costo sui modelli densi e non confondere questa scelta con una manovra di rotazione dentro la cavità.  L'avviso ora distingue ostacolo del profilo pinza e accesso non verificato, senza dichiarare impossibile la rimozione. Le nuove stringhe hanno fallback inglese per le lingue non ancora tradotte. Restano da implementare: calibrazione del profilo con una pinza reale; simulazione della chiusura dei becchi e della presa; traiettoria mesh di estrazione con traslazioni e rotazioni. I supporti generati dallo slicer non hanno al momento un diametro noto nel Design DSL: non usare misure arbitrarie per il test di presa. Verificare anche la resa delle nuove frasi in più lingue.

- **Disposizione sul piatto in diagonale.**
  - Per la stampa del supporto Nordli lo slicer ha messo gli oggetti in diagonale: un pezzo era stretto e lungo quasi quanto la larghezza del piatto.
  - Idea: in `core`, provare la diagonale quando un pezzo lungo non entra dritto o lascia poco spazio.
- **Tema marino.** Il kelp è disegnato solo nei generatori dei mockup (`tools/mockup/`): manca in `src/ui/sea/shapes.ts`.


## Integrazione dei supporti reali dello slicer (09/12)

- [ ] **Ottenere geometria post-slicing identificabile.** Printopus genera progetti 3MF/STL e imposta l'uso dei supporti, ma non esegue lo slicing: le mesh analizzate da `trappedSupports()` sono quelle del modello, non i supporti auto-generati. Il 3MF di progetto non contiene la mesh dei supporti generati dopo lo slicing.
- [x] Aggiunto in PrintPanel il pannello diagnostico per importare 3MF/G-code post-slicing e visualizzare mesh/ruoli espliciti, percorsi e warning localizzati senza dichiarare rimovibilità.
- [ ] Raccogliere file reali post-slicing per ogni slicer da supportare (Anycubic come primo caso pratico, oltre a Bambu Studio/Orca e PrusaSlicer) e verificare quali dati sono effettivamente disponibili: mesh supporti separata, volumi/istanze, G-code con marcatori di feature o soltanto traiettorie estruse. Non presumere che i formati abbiano la stessa struttura.
- [x] Definire un contratto `SupportArtifact` esplicito: mesh del supporto, sistema di coordinate/trasformazione, unità, identificativo/provenienza e misura opzionale del grip (`position` locale, `diameterMm` misurato in quel punto, asse opzionale). Il diametro/asse di presa deve provenire da una misura o da geometria analizzata, non da una costante arbitraria.
- [ ] Non riutilizzare `importModelFile()` come import diretto dei supporti: oggi unisce le mesh STL/3MF e le normalizza all'origine, perdendo identità e coordinate assolute necessarie alla collisione. Creare un percorso dedicato solo dopo aver verificato il formato sorgente scelto.
- [ ] Collegare l'artefatto post-slicing alla simulazione di apertura/chiusura dei becchi e alla traiettoria mesh di estrazione. Se manca geometria identificabile o il budget è insufficiente, restituire `not-verified`; non dedurre che il supporto sia estraibile.
- [x] Aggiunto pre-screen `checkMeshSupportExtraction` e bridge `checkSupportArtifactExtraction`: applica la trasformazione dell'artefatto nel frame modello e controlla la sola traslazione rigida di una mesh già staccata contro le mesh ostacolo, con budget e margine conservativo. Se la geometria ostacolo manca o è vuota, il bridge restituisce `not-verified`; `path-clear` non equivale a rimovibilità.
- [x] Aggiunto `checkSupportArtifactRemovalCandidate`: combina accesso pinza, punto di presa verificato sulla mesh, fit dimensionale basato su diametro locale misurato e pre-screen di traslazione dopo distacco; la direzione di estrazione può differire da quella di inserimento. Se è noto l'asse longitudinale locale del supporto, orienta il roll della pinza per allineare le ganasce; in caso di asse parallelo all'avvicinamento restituisce `not-verified`. Senza asse usa i roll 0°/90°. Il diametro viene scalato solo con trasformazioni uniformi; scale non uniformi/shear restano `not-verified`.
- [ ] Integrare il candidato in `trappedSupports`/UI e modellare contatto/chiusura reale dei becchi, forza/attrito, rottura iniziale, rotazione/manovra del supporto. `candidate` non equivale a supporto estraibile.
- [ ] Prima di aggiungere parser o dipendenze, documentare i campioni reali, i limiti di versione e i test fixture. Evitare di legarsi a un solo slicer o a un formato non stabile.


### Compatibilità multi-slicer per l'analisi dei supporti (09/12)

- [x] Definire il primo contratto core indipendente dal produttore (`src/core/geometry/support-artifact.ts`): mesh, coordinate, unità, ruolo, provenienza e misure di presa opzionali, con validazione e test. Restano da estendere il contratto a percorsi/estrusioni e a metadati di incertezza.
- [x] Aggiunto un primo import 3MF non distruttivo (`collect3mfArtifacts` / `import3mfArtifacts`): conserva mesh separate e matrici mondo, con ID univoci. Classifica come `support` solo oggetti mesh nominati e non ambigui dichiarati `type="support"` / `type="solidsupport"` nel 3MF Core; gli altri restano `unknown`. Aggiunto il controllo delle unità: accetta millimetri/default e rifiuta unità non convertite da `ThreeMFLoader`. **Restano da fare**: verificare relazioni/istanze, metadati slicer e fixture reali post-slicing; non inferire ruoli senza evidenza.
- [x] Prototipo G-code neutrale (`src/core/geometry/gcode.ts`): legge solo estrusioni marcate esplicitamente `;TYPE:` / `;FEATURE:`, distingue supporto/interfaccia e conserva centrolinea, lunghezza E quando nota (null in modalità volumetrica M200), righe sorgenti e frame macchina (non trasformato nel frame del modello). Interrompe i segmenti e segnala G10/G11 non tracciati; archi G2/G3 e spline G5 restano incompleti; G53/G54–G59 disattivano la classificazione perché il frame macchina non è noto. Non ricostruisce una mesh né deduce larghezza/altezza. **Da validare** con fixture reali/versioni dei vari slicer e da estendere per altri comandi/offset.
- [ ] Adapter verificati e fixture reali per Anycubic Slicer Next (primo caso di prova), Bambu Studio/OrcaSlicer, PrusaSlicer e altri slicer richiesti. Il test Anycubic non deve creare una dipendenza del prodotto da Anycubic.
- [ ] Matrice di compatibilità con livelli espliciti: progetto pre-slicing; geometria post-slicing; supporti identificati; traiettorie ricostruite; simulazione di presa/estrazione. Non mostrare un generico bollino "compatibile" quando manca il livello necessario.
- [ ] Fallback conservativo: se i supporti non sono identificabili, mantenere `not-verified` e chiedere un'esportazione alternativa, senza dedurre il diametro o la geometria.
