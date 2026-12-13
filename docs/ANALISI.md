# Analisi locali

Dopo ogni modifica `core/analysis/index.ts` esegue controlli deterministici e produce domande e avvisi.

## Stime (`estimate.ts`)

Modello volutamente semplice e trasparente, per **confrontare** le strategie:

- filamento estruso ≈ volume pieno × 0,4 (3 pareti, pelli di 1-1,2 mm, 20% di riempimento: i gusci scritti nel 3MF);
- tempo ≈ volume estruso / (flusso tipico della stampante × 0,5) + 5 minuti per piatto;
- **multicolore**: per ogni strato da 0,2 mm, cambi = colori presenti − 1; ogni cambio aggiunge il tempo e lo spurgo tipici del sistema (`multi.changeS`, `multi.purgeMm3` in `printers.json`);
- **parti separate**: un piatto per colore (di più se l’area non basta), 2 minuti per cambio bobina manuale, nessuno scarto, penalità per il montaggio;
- **cambio a quota**: possibile solo se ogni colore occupa una fascia di altezza distinta; una pausa per colore.
- **perni rotanti**: se un giunto `rotary` conviene in due pezzi a scatto (vedi `chooseRotaryPrint` e docs/DESIGN-DSL.md), stampa unica, multicolore e cambio a quota non sono possibili: l'analisi propone le parti separate. Se l'utente resta sulla stampa unica, il perno esce già montato.

Punteggio = ore + grammi di scarto / 20 + penalità (montaggio, attenzione richiesta). Vince il più basso.

## Domande automatiche

| Quando | Domanda | Effetto |
|---|---|---|
| La strategia migliore è diversa da quella attuale | “Conviene passare a …?” con il confronto dei numeri | `set_plan.strategy` |
| Strategia “parti separate” e parti a contatto (escluse quelle unite da un giunto) | “Come vuoi unire le parti?” A incastro / Da incollare | `set_plan.connection` → perni generati |
| Giunti senza scelta sullo scatto | “Ci sono parti mobili. Vuoi che si fermino a scatto?” (scelta per giunto se più di uno) | `update_joint.detent` |
| Elemento da comprare a parte non ancora confermato (uno per domanda) | “Serve un elemento da comprare a parte: 4 × Magnete (6×2 mm). Va bene o cerco un’alternativa stampata?” | `update_hardware.decision`; con «alternativa stampata» parte una richiesta all’assistente (skill modifica-modello) |
| Pulsanti senza sporgenza scelta | “Quanto devono sporgere i pulsanti?” 1 / 2 / 3 mm (con i bambini consiglia almeno 2 mm) | `update_part.button.protrusionMm` |
| Pulsanti senza risposta scelta | “Devono fare click o essere morbidi?” | `update_part.button.feel` |
| Pulsante di colore diverso dal guscio senza multicolore | “Usiamo lo stesso colore?” | `update_part.filamentId` |
| Preferenza di forma non ancora scelta (una volta sola, per tutti i progetti) | “Arrotondo angoli e spigoli vivi dei modelli?”, poi, se sì, “Vuoi anche armonizzare le forme?” | `UserSetup.style` (anche nelle Impostazioni, sezione «Forme») |
| Parte con `grip` senza scelta | “«Leva» si impugna: vuoi che sia ergonomica?”; se la mano è già nota il sì chiede subito all'assistente forma e misure | `update_part.grip.ergonomic` (+ richiesta all'assistente) |
| Impugnatura ergonomica senza `hand` | “Per chi è pensata l'impugnatura?” (uomo, donna, 11–14, 6–10, 3–5 anni; per i bambini solo le età giovani), con diametro consigliato | `set_meta.hand` + richiesta all'assistente con diametro e lunghezza da `HAND_GRIP` |
| Modello instabile appoggiato (`rests` non scelto) | “Il modello deve stare in piedi da solo, appoggiato su un piano?”: sì chiede all'assistente di renderlo stabile | `set_meta.rests` |
| Oggetto per bambini con spigoli vivi, se l'utente non arrotonda già tutto | “Arrotondo gli spigoli esterni (2 mm)?” | `radius` su box e cilindri non sottrattivi |

## Correzioni con un tocco (`analysis/fixes.ts`)

Quando un problema ha una soluzione certa, l'avviso arriva con una domanda e le operazioni già pronte (zero token).
Ogni domanda ha «Lascia così»; dove la soluzione non è certa c'è «Chiedi all'assistente» con una richiesta precisa.

| Problema | Correzione | Chiave |
|---|---|---|
| Urto dentro il movimento previsto (`range`), un giunto da solo | «Limita il movimento da … a …»: `update_joint.range` = parte libera trovata dal controllo (non se il controllo è parziale) | `fix-range:giunto:previsto:libero` |
| Perno già montato che si sfila lungo l'asse | «Sì, perno a scatto»: `print: "snap"` e, se serve, `set_plan.strategy: separate` (solo se le parti separate sono possibili) | `fix-loose:giunto:direzione:tipo:modo` |
| Altre parti che si sfilano (cursori, cerniere) o bloccate | solo richiesta all'assistente: battuta, nocche chiuse, spazio per il movimento | `fix-loose:…`, `fix-blocked:…` |
| Materiali che non si attaccano (PLA/PETG…) a contatto | una delle due parti prende il materiale della vicina, nel colore più simile tra i filamenti dell'utente (solo se va bene anche con le altre parti che tocca); oppure parti separate, se possibili e non unite da un giunto stampato montato | `bond:coppia:colori` |
| Più colori di quelli che la stampante stampa insieme | «Unisci i colori simili» (solo colori dello stesso materiale, i più vicini per primi, finché bastano); parti separate o cambio a quota se possibili e non già proposti dalla domanda sulla strategia | `colors:strategia:max:colori` |

Non automatizzati: urti che compaiono solo combinando più giunti, elementi sottili, scatti deboli (servono forme nuove).

## Avvisi

- parti piccole (prova del cilindro “small parts”, Ø 31,7 mm) staccabili, per bambini sotto i 3 anni;
- parti che non entrano nel piatto;
- materiali che richiedono camera chiusa su stampanti aperte;
- articolazioni stampate già montate con strategia a parti separate;
- tratti di bordo lunghi senza ganci tra parti a incastro (oltre 1,5 volte la distanza tra i perni);
- agganci disegnati a mano (`connection: designed`) tra parti che si compenetrano senza giunto, le stesse coppie del campione «Aggancio» (`fitPairs`): il gioco è quello del disegno, non quello calibrato. L'avviso chiede un giunto per le parti che girano o scattano e di provare gli altri agganci con i campioni. Nato da un volante con baionetta disegnata che si sfilava e da una manetta e una raganella con lamelle a mano che non scattavano;
- pulsanti che non si possono generare (guscio troppo sottile, tasto troppo piccolo, tasto non sopra il guscio);
- elementi acquistati in oggetti per bambini (fissarli bene; magneti e pile a bottone);
- elementi da sostituire con una soluzione stampata non ancora sostituiti;
- modello che si usa appoggiato (`rests: true`) e cade o si ribalta con meno di 10° di inclinazione (15° per i bambini). Il baricentro
  (`core/analysis/stability.ts`) è quello di tutte le parti montate, nella posizione disegnata, pesato con la densità del materiale;
  la base è l'inviluppo dei punti entro 0,5 mm dal più basso (`STABILITY`). Con `rests` non scelto è una domanda; con `false` niente.

## Guida di montaggio (`core/assembly/plan.ts`)

Parte dalla parte più voluminosa, poi aggiunge per ampiezza le parti che toccano quelle già montate,
scegliendo ogni volta quella con più contatti. Ogni passo ha testo, consigli (colla, pressione, scatti)
e una direzione d’arrivo usata dall’anteprima per l’animazione.

## Linee guida per stampante e materiale (`src/data/guidelines.ts`)

Per ogni materiale: temperature indicative, ritiro, sbalzo e ponte massimi, delta sulle tolleranze,
idoneità a scatti/incastri, tendenza a deformarsi, consigli pratici. Per la stampante: cinematica
(CoreXY o piatto mobile), camera chiusa, ugello (`printers.json`).

| Controllo | Quando |
|---|---|
| Elementi sottili | box non sottrattivi più sottili di 3 linee di estrusione (2,4 mm per bambini) |
| Pezzi alti e stretti | stampante a piatto mobile, altezza > 60 mm e > 3 volte il lato minore |
| Deformazione | materiali come ABS/ASA/PA/PC con pezzi più lunghi di 100 mm → brim |
| Materiali incompatibili | parti a contatto nella stessa stampa che aderiscono male (PLA/PETG, PLA/ABS…) |
| Scatti fragili | incastri o scatti in PLA → suggerisce PETG se disponibile |
| Ritiro | materiali con ritiro > 0,4% e pezzi da incastrare → compensare la scala |
| Cerniere | asse verticale o parti in TPU |

Le stesse regole, con le tolleranze effettive, sono nel blocco “Linee guida da rispettare” del prompt
(in cache), così l'AI crea modelli già conformi.

## Tolleranze e campioni di prova (`src/core/calibration/`)

Tolleranza effettiva = base → delta del materiale → valore calibrato dall'utente (`UserSetup.tolerances[materiale]`).
Per ogni coppia di parti si usa la tolleranza più larga dei due materiali.

I campioni sono **pezzi del modello ritagliati** attorno alle parti incerte (`planSamples`), non forme generiche:

| Prova | Quando | Campione | Quanti |
|---|---|---|---|
| Cerniera | giunti `hinge` | ritaglio dei due pezzi lungo la cerniera, stampato montato | 3 (consigliato −0,1 / 0 / +0,1 mm) |
| Perno rotante | giunti `rotary` (preferito quello senza scatto) | ritaglio attorno al perno, perno liscio (`print: "loose"`, senza testa né dentino) da infilare a mano; asse in verticale, perno verso l'alto, pezzo forato accanto | 3 (`pinClearance`) |
| Scatto | giunti con scatto | ritaglio del giunto con scatto | 3 (`detentClearance`) |
| Incastro a pressione / Perno da incollare | collegamento `snap` / `glue` | perno + blocco con foro (i perni li aggiunge l'app) | 3 |
| Aggancio | parti separate con collegamento `designed` i cui ingombri si compenetrano (senza giunto); la zona si restringe a ciò che di un pezzo entra nell'ingombro dell'altro, provando prima il pezzo più piccolo e poi il più grande (una spina sotto un volante grande) | ritaglio della zona comune dei due pezzi; agganci uguali ripetuti si provano una volta | 1 |
| Prova di misura | `design.samples` dichiarate dall'AI (oggetti esterni, copie dello stesso pezzo) | le zone indicate | 1 |

Per ogni tipo di giunto e materiale si sceglie un solo giunto, il più piccolo. Nei perni rotanti e nei perni
dell'app il gioco sta tutto nel foro: si stampa **un solo pezzo con il perno** e 3 pezzi forati da provare uno
alla volta (`sharedPin`, `Coupon.drop`). Fa eccezione la prova del gioco su un giunto con scatto: il dentino
del perno si sposta col gioco, quindi ogni variante ha il suo perno. I campioni da 3 hanno da 1 a
3 segni incavati sulle facce lontane dal giunto. I pezzi delle prove da 1 si stampano affiancati, ciascuno
nel verso (dritto o capovolto) con meno sporgenze (`arrange.ts`).
Ogni pezzo nel file dei campioni ha i supporti se servono, con la stessa regola del modello
(`needsSupports`, vedi sotto: il cielo di un foro è un ponte e non li chiede). Le briciole del ritaglio
(pezzetti sotto i 2 mm, `dropCrumbs`) non si stampano. I pezzi nello slicer dicono ruolo e parte
d'origine («perno da …», «foro da …», «ritaglio di …») e ogni prova, nel `LEGGIMI.txt` e nella chat,
elenca i pezzi che contiene (`SampleSeries.pieces`): una parte del modello chiamata «Supporto…» non
va confusa con i supporti di stampa.

L'app chiede se stampare i campioni quando ci sono giochi non ancora tarati per quel materiale o prove di
misura nuove: la chiave della domanda contiene gli id delle prove, quindi una prova nuova la ripropone.
Si scaricano solo i giochi non tarati e le prove di misura (tutto, se è già tutto tarato). Un 3MF per
piatto, un materiale per piatto; con più piatti si scarica uno zip con `LEGGIMI.txt`. La scelta del
campione migliore si fa nella scheda Stampa → Campioni di prova; le prove di misura non salvano valori:
se un aggancio non va, lo si dice all'assistente.

Se il modello ha `intendedUse.fitsOnto` (si aggancia a un oggetto esistente) e nessuna prova di misura, l'analisi avvisa:
prima di stampare tutto serve un campione della zona d'aggancio. L'avviso arriva anche all'assistente, che aggiunge la prova.

## Coerenza della forma e perni di incastro

Dopo ogni modifica, per le parti che vanno montate:

| Controllo | Proposta (zero token) |
|---|---|
| Parti che si compenetrano | ricavare nella parte più grande la sede esatta della più piccola (`difference`) |
| Spazio di 0,05–2 mm tra parti che dovrebbero toccarsi | avvicinarle (`move_part`) |
| Facce a contatto con la stessa sagoma ma sfalsate | allinearle (`move_part`) |
| Sagome quasi uguali (differenza ≤ 3 mm) | avviso: si vedrà un gradino |

**Perni** (parti separate a incastro o da incollare, `core/geometry/evaluate.ts → placePegs`):
1. il contatto viene ruotato su +Z e i due pezzi “affettati” appena sotto e sopra il piano: l'intersezione è la sagoma reale della faccia comune (anche i bordi sottili delle scatole cave);
2. la sagoma si restringe di raggio + gioco + 1,2 mm di parete: dove resta spazio il perno ha materiale tutto intorno;
3. i punti si scelgono sul contorno ristretto, quindi **vicino ai bordi**, il più distanti tra loro (almeno 2, fino a 6; diametro da 6 a 3 mm);
4. ogni perno è verificato: il foro deve stare tutto nel materiale della parte superiore e il perno poggiare sul pieno.

Se non c'è spazio per due perni l'app avvisa (un solo perno lascia ruotare il pezzo) e indica lo spessore di parete necessario.

## Torre di spurgo (`src/core/plate/`)

Quando lo stesso piatto contiene più colori (stampa multicolore unica, o parti separate di colori
diversi esportate insieme) lo slicer stampa una torre di spurgo. L'app lascia libera la zona dove lo
slicer della stampante la mette di solito:

- **Dati:** `multi.tower` in `src/data/printers.json`.
  - Posizione iniziale e misure tratte dal codice e dai profili degli slicer ufficiali, per 4 colori.
  - `null` se lo slicer di solito non la usa (es. CORE One INDX, AD5X).
  - Se assente, si usano i valori della famiglia di slicer (`TOWER_DEFAULTS`).
- **Dimensioni:** la torre cresce con il numero di colori: quelle quadrate in lato, quella di PrusaSlicer in profondità. Alla zona si aggiungono brim e 5 mm di margine.
- **Disposizione:** il modello resta al centro se non tocca la zona, altrimenti si sposta accanto, il più vicino possibile al centro (`placeAvoiding`). Con le parti separate il riempimento a righe salta la zona.
- **Stima:** la stampa multicolore risulta impossibile se modello e torre non entrano insieme nel piatto.
- **Anteprima:** la zona compare come riquadro rosa a righe; nella scheda Stampa un consiglio ne riporta le coordinate.

Bambu Studio può spostare la torre vicino agli oggetti quando si dispone il piatto: le coordinate sono
il punto di partenza degli slicer, non una garanzia.

## Supporti e adesione al piatto

Dopo ogni modifica il Worker della geometria misura, per ogni corpo come verrebbe stampato
(`bodyStats` in `core/geometry/evaluate.ts`):

- l'**area d'appoggio** sul piatto;
- le **sporgenze**: area delle facce rivolte verso il basso, per angolo dalla verticale;
- i **ponti**: soffitti piani appoggiati da due lati opposti (cielo di un foro, tasca, arco tra due
  pilastri), con la luce tra gli appoggi. Un lato del soffitto è un appoggio se la faccia accanto scende
  (parete sotto); una mensola, appoggiata da un lato solo, resta una sporgenza;
- se il corpo **non tocca il piatto**.

Quale corpo si misura dipende dalla strategia:
- **stampa unica o multicolore**: i blocchi del modello montato;
- **parti separate**: ogni parte da sola, tranne quelle stampate già montate (cerniere, pulsanti), che restano insieme.

Con le soglie di `src/data/guidelines.ts` l'analisi decide:

| Caso | Cosa fa l'app |
|---|---|
| Scatti sul perno con interferenza sotto `PIN_DETENT.weakBiteMm` (0,35 mm: lamelle corte, l'interferenza è ridotta per non spezzarle) | avviso con la lunghezza delle lamelle che servirebbe; la propone l'assistente |
| Sporgenze oltre l'angolo massimo del materiale (> 15 mm², esclusi i ponti entro la luce del materiale, `bridgeMm`) o corpo sospeso (`needsSupports`) | supporti ad albero attivati nel 3MF (`enable_support`, `support_type` per Bambu/Orca; `support_material` per PrusaSlicer) con interfaccia fitta (`SUPPORT_SURFACE`: 3 strati a 0,2 mm, distanza di uno strato se l'interfaccia è dello stesso materiale) e consiglio |
| Sempre, per ogni oggetto | gusci robusti nel 3MF (`SHELLS`): 3 pareti, pelle sopra 1,2 mm, fondo 1 mm (1,4 mm con i supporti, così staccandoli non viene via la pelle), riempimento 20%. I profili standard hanno 2 pareti, fondo di 0,6 mm e 15%: il riempimento si vede dalle superfici curve e la pelle sopra i supporti si strappa (`wall_loops`, `top_shell_*`, `bottom_shell_*`, `sparse_infill_density`; `perimeters`, `*_solid_*`, `fill_density` per PrusaSlicer) |
| Appoggio < 40 mm² o pezzo snello (altezza > 6 × lato d'appoggio) | brim di 5 mm nel 3MF e avviso |
| Supporti su un pezzo in PLA e l'utente ha anche PETG | interfaccia dei supporti nel materiale opposto (non aderisce, si stacca pulita): impostata nel 3MF se c'è un sistema multicolore (`support_interface_filament` / `support_material_interface_extruder`), altrimenti solo consigliata. Con un ugello solo, solo da 25 cm² di sporgenze in su (`SUPPORT_INTERFACE_MIN_MM2`): il cambio di materiale aggiunge la torre di spurgo in ogni piatto, anche con pezzi di un colore solo |
| Supporti su un pezzo in PETG e l'utente ha anche PLA | interfaccia in PLA **solo** con più ugelli (doppio ugello, cambio utensile: `multi.multiNozzle`). Con un ugello solo (AMS, ACE, CFS…) negli strati in cui si alternano i materiali la temperatura scende e il PETG vicino ai supporti si salda male e si divide: l'app usa supporti in PETG e lo spiega |

Le impostazioni sono scritte per oggetto: gli slicer che non le riconoscono le ignorano. Se l'utente cambia il profilo,
restano comunque modificabili nello slicer.

## Posizione sul piatto (`src/core/geometry/orient.ts`)

L'app sceglie come appoggiare il pezzo sul piatto, invece di usare sempre la posizione del disegno. Il disegno resta
nella posizione d'uso; il 3MF e gli STL escono già girati.

- **Posizioni provate**: le sei facce del riquadro e le facce piatte più grandi del pezzo (almeno il 4% della superficie).
- **Supporti stimati** con una griglia in pianta di 2 mm: sotto ogni faccia oltre l'angolo del materiale c'è una colonna
  che scende fino al piatto o alla superficie del pezzo più vicina. I grammi sono il volume delle colonne per
  `SUPPORT_FILL` (15%). I ponti corti riducono la stima nella stessa proporzione dell'area di sporgenza.
- **Supporti fragili**: una zona sostenuta (celle collegate) con supporti alti almeno `RISKY_SUPPORT_MM` (30 mm) e
  `RISKY_SUPPORT_RATIO` (2,5) volte la sua larghezza tipica (2 × area / perimetro). Caso reale: un cruscotto capovolto,
  con i bordi delle ali a sbalzo in alto: pochi grammi di supporti, ma alberi alti 8 cm in uno spazio stretto, che si
  sono piegati a metà stampa.
- **Punteggio**: grammi di supporto + 150 per ogni zona fragile + altezza × 0,05; esclusa se non entra nel piatto.
- **Gruppi**: con la stampa unica o multicolore gira tutto il modello montato (`*`); con le parti separate ogni parte per
  conto suo, tranne quelle stampate già montate. Il cambio colore a quota resta com'è disegnato (fasce orizzontali). Con
  cerniere o pulsanti stampati montati resta la posizione del disegno, finché l'utente non ne sceglie un'altra.
- **Scelta dell'utente**: scheda Stampa → «Come appoggiarlo sul piatto», salvata in `printPlan.orient`. Se la posizione
  scelta ha supporti fragili, l'analisi avvisa e propone (domanda a opzioni, zero token) la migliore senza zone fragili.
- I risultati sono in cache nel Worker: scegliere una posizione o cambiare colore non ricalcola le posizioni.

## Movimenti delle parti mobili (`src/core/kinematics/`)

Il controllo parte dopo l'anteprima: nel worker della geometria, su una copia delle mesh finali, con un limite di 2,5 s. Se il tempo finisce prima, il risultato è segnato come parziale e c'è un avviso.

**Catena (`chain.ts`)**
- Ogni giunto muove la sua parte B e tutto quello che è appeso a lei.
- Le parti senza giunto che toccano una parte mobile (occhi, decorazioni: coppie `touching` del calcolo) si muovono con lei.
- Una parte che è B di due giunti, o un anello di giunti, è un errore.
- Rotazioni con la regola della mano destra attorno all'asse, cursori in mm.
- Le stesse matrici servono al controllo, all'anteprima animata e al file `.glb`.

**Controllo (`motion.ts`)**
1. **Ogni giunto da solo.**
   - Con `range`: si percorre tutto il movimento previsto e si segnala il primo urto.
   - Senza `range`: si cerca fin dove si muove, a passi di 7,5° o di 1 mm, e quale parte lo ferma.
   - Perni: giro completo se non urtano mai.
   - Cerniere: fino a ±180°.
   - Cursori: finché la parte esce del tutto dalla guida, e allora «si sfila».
2. **Combinazioni.** Tutti i giunti al minimo, tutti al massimo, alternati, più 12 posizioni a caso dentro i movimenti liberi. Un urto che compare solo qui è segnalato come «muovendo più parti insieme».
3. **Presa.** Nella posizione disegnata e agli estremi, la parte mobile (con quelle appese) viene spinta in linea retta lungo l'asse e le due perpendicolari, da 1 mm fino a uscire del tutto. Se non tocca mai niente «si sfila». Per i cursori si prova solo di lato.

Un urto è una compenetrazione oltre 0,5 mm³ (8 mm³ tra le due parti di un giunto con gli scatti, dove la costola entra nelle scanalature). Gli avvisi tradotti sono in `analysis/motion.ts`. All'AI arriva anche «Movimenti liberi senza urti», cioè fin dove va ogni giunto e cosa lo ferma.

**Animazione (`animation.ts`)**
- Ogni giunto oscilla dalla posizione disegnata ai suoi estremi liberi (85%), con uno sfasamento tra giunti vicini, così le catene ondeggiano.
- I perni liberi fanno un giro intero.
- Nell'app c'è il pulsante «Muovi» sull'anteprima.
- «⬇ 3D» scarica un `.glb` (glTF 2.0, `core/export/glb.ts`) che contiene:
  - le parti con i loro colori;
  - un'animazione «Tutti i movimenti» e una per ogni parte mobile;
  - unità in metri, asse Y in alto, base a terra.

## Colori per piatto

`tooManyColors` (`analysis/filamentChoice.ts`) avvisa quando un piatto ha più filamenti diversi di quelli che la stampante stampa insieme:
- gli slot del sistema multicolore, se l'utente lo ha;
- altrimenti 1.

Con le parti separate o il cambio colore a quota ogni piatto ha un colore solo. Lo stesso avviso compare nella scelta del colore di una parte. Nella stessa scelta, una casella permette di ricolorare insieme tutte le parti dello stesso colore, saltando quelle a cui il nuovo materiale non si attaccherebbe.

## Supporti intrappolati (`src/core/geometry/trapped.ts`)

Il controllo lavora sul modello nella posizione di stampa scelta: tutto insieme, oppure ogni parte da sola se le parti si stampano separate.

1. Si prendono le sporgenze oltre l'angolo del materiale, staccate dal piatto e con più di 2 mm di vuoto sotto. Sotto i 2 mm sono giochi di perni e snodi, dove non vanno supporti.
2. Si scelgono fino a 600 punti, pesati per area, appena sotto le sporgenze.
3. Da ogni punto partono raggi in 13 direzioni: 8 orizzontali, 4 in diagonale verso il basso e 1 verso il basso. Il calcolo usa una griglia di celle da 3 mm.
4. Se nessun raggio esce dal modello, il supporto è intrappolato. Un raggio che arriva sotto il piatto conta come uscita: una cavità aperta verso il piatto si svuota a fine stampa.
5. Oltre 15 mm² c'è un avviso con una domanda:
   - se le parti sono già distinte e nessuna cerniera stampata già montata le unisce: «stampa le parti separate e montale» (perni a scatto, strategia separata, zero token);
   - in ogni caso: «chiedi all'assistente come dividere il modello»;
   - oppure: «lascia così».

