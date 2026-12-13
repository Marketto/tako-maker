/* Catalogo dei dettagli di progettazione: regole pratiche provate in stampa
   (PLA e PETG, ugello 0,4 mm, strato 0,2 mm). Testi destinati solo all'AI:
   restano in italiano. Le tolleranze effettive le applica l'app
   (core/calibration/tolerances.ts): qui ci sono forme, proporzioni e trucchi.
   Fonte: esperienza di stampa reale dell'autore; per aggiungere una voce
   basta una nuova riga in CATALOG (e una sezione in docs/CATALOGO.md). */

export type CatalogTopic =
  | 'giochi'
  | 'cerniere'
  | 'molle'
  | 'scatti'
  | 'perni'
  | 'fermi'
  | 'click'
  | 'impugnature'
  | 'guide'
  | 'pareti'
  | 'imbarcamento'
  | 'supporti'
  | 'parti-sottili'
  | 'orientamento'
  | 'multimateriale'
  | 'slicer'
  | 'diagnosi'
  | 'giocattoli'
  | 'movimenti';

export interface CatalogEntry {
  topic: CatalogTopic;
  title: string;
  rules: string[];
}

export const CATALOG: CatalogEntry[] = [
  {
    topic: 'giochi',
    title: 'Giochi tra parti',
    rules: [
      'Parti che si accoppiano: circa 0,2 mm per lato; guide che scorrono: 0,15 mm; assi che ruotano: 0,1–0,15 mm di gioco radiale.',
      'PETG contro PETG: almeno 0,6 mm dove le parti sono stampate già montate, sotto si saldano.',
      'I fori verticali piccoli escono circa 0,4 mm più stretti del disegno: allargali o affidati alla calibrazione.',
      'Dove un gioco laterale dà fastidio, due spine di centraggio (Ø4 in fori Ø4,7) recuperano il gioco meglio che stringere tutto.',
    ],
  },
  {
    topic: 'cerniere',
    title: 'Cerniere e assi',
    rules: [
      'Asse parallelo al piatto per le cerniere stampate già montate.',
      'Sopra un asse orizzontale l’arco del foro cede di 0,2–0,4 mm: foro ovale, più gioco in alto (circa 0,45) che ai lati (0,15). L’app lo aggiunge da sola alle cerniere del DSL.',
      'Per una cerniera che resta in posizione: una lamella a molla che preme su scanalature (vedi fermi) invece di stringere l’asse.',
      'Parti che girano su un perno (volanti, ruote, manopole): giunto rotary con un mozzo pieno su B, attraversato dall’asse. Se già montato servirebbero molti supporti (es. una manovella a L sopra il volante), l’app lo divide in due pezzi con perno a scatto, ognuno appoggiato di piatto.',
      'Volante o ruota da montare a mano: giunto rotary con `print: snap` (perno spaccato con dentino che scatta oltre il mozzo e non si sfila). Niente baionette o spine disegnate a mano: senza gioco calibrato si sfilano o si bloccano.',
    ],
  },
  {
    topic: 'molle',
    title: 'Molle stampate',
    rules: [
      'Molle a S stampate sdraiate: la S sta nel piano del piatto, così i bracci si flettono dentro gli strati e non si delaminano.',
      'Spessore del nastro con altezza 2 mm: 0,7 mm morbida, 0,8 mm media, 0,95 mm dura.',
      'Montala con un precarico di circa 0,8 mm e falla scorrere in un canale del fondo, così non si torce.',
      'Le molle sottili (e i pettini di molle) vanno stampate su un foglio di 0,4 mm che si stacca a mano, con le orecchie fuori dall’ingombro: un brim riempirebbe le fessure.',
    ],
  },
  {
    topic: 'scatti',
    title: 'Ganci a scatto',
    rules: [
      'Gancio a sbalzo tipico: braccio 8 mm × 1,4 mm, dente 0,7 mm (1,0 è già troppo duro).',
      'Il bordo che trattiene il dente: almeno 1,1 mm; faccia di ritenuta inclinata di 25° (si serra da sola) e smusso sullo spigolo.',
      'Rampa d’ingresso lunga e precarico di 0,1 mm: entra dolce e non balla.',
      'Su incastri lunghi o larghi metti ganci intermedi, uno ogni 40 mm al massimo.',
      'Presa tipo connettore USB: dita a molla da 0,8 mm, fessura 0,6 mm, bozzetto da 0,3 mm.',
    ],
  },
  {
    topic: 'perni',
    title: 'Perni e fori',
    rules: [
      'Perni a pressione: nervature schiacciabili da 0,25 mm sul perno; con perno 2,4 mm in foro 2,9 mm la tenuta è buona.',
      'Perni lontani dai bordi: lascia almeno una parete piena attorno al foro.',
    ],
  },
  {
    topic: 'fermi',
    title: 'Fermi a scatto (detent)',
    rules: [
      'Su una parte che gira (volante, manetta, manovella) gli scatti sono il `detent` del giunto rotary: lamelle precaricate e giochi calibrati li genera l’app. Lamelle e ruote dentate disegnate a mano non tengono: al primo urto la parte scende.',
      'Raganella o clic continuo: `detent` del giunto con molte posizioni (ogni 30° circa, non meno di 3 mm d’arco tra due scanalature sul bordo del foro).',
      'Parti che non girano (cursori, sportelli scorrevoli): lamella a molla fissata alle due estremità sopra una cavità, con una costola che entra in scanalature.',
      'Interferenza della costola 0,6 mm, raggio della scanalatura 1,5 mm (più largo della costola), precarico 0,1 mm.',
      'Più scanalature ad angoli diversi danno più posizioni stabili.',
      'Su un perno che gira lo scatto va sul perno stesso: le lamelle del perno spaccato fanno da molla e le costole entrano nelle scanalature del foro. Un dentino sulla faccia non scatta: il gioco lungo l’asse lo lascia scivolare via.',
    ],
  },
  {
    topic: 'impugnature',
    title: 'Impugnature e maniglie',
    rules: [
      'Presa a mano piena: sezione tonda o ovale da 35–40 mm per un uomo adulto, 30–35 per una donna, 28–33 a 11–14 anni, 22–28 a 6–10 anni, 18–22 a 3–5 anni; zona impugnata lunga almeno la larghezza della mano più 2 cm (120, 110, 100, 85, 70 mm).',
      'Sezione ovale (circa 1,2:1) se l’impugnatura deve far capire il verso o trasmettere una torsione; tonda se gira in mano.',
      'Niente spigoli dove appoggiano dita e palmo; eventuali incavi per le dita larghi 20–22 mm negli adulti (15–17 nei bambini) e poco profondi (2–3 mm), altrimenti vanno bene solo a una mano.',
      'Maniglia ad arco: almeno 30 mm di spazio libero per le dita (adulti), 25 mm per i bambini.',
    ],
  },
  {
    topic: 'click',
    title: 'Pulsanti con click',
    rules: [
      'Stelo con denti a 45° che passa tra due lamelle con 0,25 mm di interferenza: fa click alla pressione e al rilascio.',
      'Guida il pulsante con linguette sui 4 lati in canali con 0,15 mm di gioco; più è alta la zona guidata, meno si inclina.',
      'Le linguette fanno anche da fine corsa. Non vincolare due volte (spine e linguette insieme si bloccano).',
      'Per un pulsante morbido basta una molla a S sotto lo stelo, senza denti.',
    ],
  },
  {
    topic: 'guide',
    title: 'Guide e cursori',
    rules: [
      'Gioco 0,15 mm per lato nelle guide; guida lunga almeno quanto la larghezza del cursore, altrimenti si impunta.',
      'Un solo sistema di centraggio per direzione: troppi vincoli fanno bloccare il pezzo.',
    ],
  },
  {
    topic: 'pareti',
    title: 'Pareti, pelli e intarsi',
    rules: [
      'Sopra una cavità lascia una pelle di almeno 0,6 mm (3 strati).',
      'Gusci nello slicer: 3 pareti, pelle sopra 1,2 mm, fondo 1 mm (1,4 mm sopra i supporti), riempimento 20%: con meno il riempimento si vede dalle superfici curve e la pelle si strappa con i supporti. L\'app li scrive nel 3MF.',
      'Supporti dello stesso materiale: interfaccia di 3 strati con linee a 0,2 mm e distanza di uno strato (0,2 mm). Con l\'interfaccia rada dei profili standard la superficie sopra i supporti esce ruvida e sfilacciata.',
      'Intarsi di colore: 0,6 mm di profondità (3 strati) bastano.',
      'Niente lamelle sotto 1,7 mm stampate nel vuoto: si rompono o non si formano.',
      'Sbalzi: preferisci forme autoportanti a 45° invece dei supporti.',
    ],
  },
  {
    topic: 'imbarcamento',
    title: 'Pezzi che si sollevano dal piatto',
    rules: [
      'Pezzi grandi e piatti in PETG: piatto a 80 °C, ventola al 10–30% e spenta sui primi 5 strati, stampante coperta.',
      'Su PEI testurizzato il brim in PETG è difficile da togliere: meglio le orecchie anti-sollevamento (dischi di raggio 4–6 mm alti 0,4 mm, cioè 2 strati) agli angoli, con collo largo 4 mm e spesso 0,6 mm; con colli da 1,2 mm si strappano via la superficie.',
      'Angoli vivi grandi si sollevano: arrotonda gli spigoli in pianta.',
      'L’app imposta da sola brim o orecchie nel file per lo slicer: non disegnarli tu.',
    ],
  },
  {
    topic: 'supporti',
    title: 'Supporti',
    rules: [
      'Supporti ad albero nel file per lo slicer, impostati dall’app: non disegnarli nella geometria.',
      'Interfaccia nel materiale opposto: PETG sotto il PLA va bene; PLA sotto il PETG solo con più ugelli, perché con un ugello solo il PETG vicino diventa fragile e si spacca.',
      'Strati alternati PLA/PETG nello stesso supporto non funzionano.',
      'Niente sporgenze dentro zone chiuse (cavità di un corpo, meccanismi stampati già montati dentro un guscio): i supporti lì non si tolgono più. Dividi in pezzi da montare: guscio in due metà, perni a scatto, coperchio a incastro. L’app lo segnala come «zona chiusa».',
      'Un cuneo di supporto staccabile deve essere largo almeno 1,2 mm sul pezzo e 8 mm sul piatto: una striscia sottile viene buttata giù dall’ugello.',
    ],
  },
  {
    topic: 'parti-sottili',
    title: 'Parti piccole e sottili',
    rules: [
      'Parti piccole o alte e strette si staccano: brim o orecchie (l’app li imposta) oppure stampale coricate.',
      'Più pezzi sottili insieme: un foglio comune di 0,4 mm che si stacca a mano li tiene fermi.',
    ],
  },
  {
    topic: 'orientamento',
    title: 'Orientamento di stampa',
    rules: [
      'La faccia più visibile in basso sul piatto: esce liscia (per esempio i tasti con le lettere nei primi strati).',
      'Scritte sulla faccia appoggiata al piatto: disegnale specchiate.',
      'Le parti che si flettono vanno orientate in modo che la flessione stia dentro gli strati, non tra uno strato e l’altro.',
    ],
  },
  {
    topic: 'multimateriale',
    title: 'Colori e materiali diversi',
    rules: [
      'PLA e PETG non si incollano tra loro: non metterli a contatto nello stesso pezzo, ma ottimi come interfaccia dei supporti.',
      'PLA e PETG nello stesso piatto: temperature compatibili, circa 230 °C per il PETG e 225 °C per il PLA, anche nelle varianti del profilo per ugello indurito o ad alto flusso.',
      'Nei piatti multicolore la zona della torre di spurgo deve restare libera (l’app la tiene libera nella disposizione).',
    ],
  },
  {
    topic: 'slicer',
    title: 'File per lo slicer',
    rules: [
      'Un oggetto per piatto con una parte per materiale: oggetti separati a contatto fanno scattare “troppo vicino” e alcuni siti li rifiutano.',
      'Lo slicer appoggia ogni oggetto al piatto e lo centra sulla sua origine.',
      'Per rinforzare una zona debole: una parte modificatore con riempimento 100% e più pareti, invece di ingrossare il pezzo.',
      'Il file da caricare sui siti (per esempio Maker Online) va salvato dallo slicer.',
    ],
  },
  {
    topic: 'diagnosi',
    title: 'Diagnosi di una stampa venuta male',
    rules: [
      'Da foto o descrizione indica al massimo 3 cause probabili, dalla più probabile.',
      'Proponi prima il rimedio più economico (impostazione dello slicer) e solo dopo modifiche al modello.',
      'Suggerisci un test rapido: un provino della sola zona modificata prima di ristampare il pezzo grande.',
      'Ragiona con i numeri (giochi, spessori, temperature) e cambia una cosa alla volta.',
    ],
  },
  {
    topic: 'giocattoli',
    title: 'Giocattoli e personaggi con parti mobili',
    rules: [
      'Prima il gioco, poi la forma: decidi cosa fa il bambino (piega, scodinzola, annuisce, sbatte le ali, rotola, gira a scatti) e rendilo il centro del giocattolo. Il movimento deve vedersi e avere senso per il personaggio.',
      'Un giocattolo snodato ha almeno 2–3 parti mobili. Un solo pezzo che gira piatto sul tavolo è un soprammobile, non un gioco.',
      'Corpo flessibile che ondeggia (pesci, serpenti, bruchi, seppie, draghi): disegna il corpo intero, imposta `toy` e proponi `suggest_flexi` (4–8 segmenti lungo il corpo). L’app chiede conferma all’utente prima di snodarlo. Non disegnare a mano segmenti e snodi.',
      'Movimenti che funzionano: catena di segmenti con giunti `rotary` in serie (asse x o y = si piega su e giù; asse z = serpeggia sul tavolo), testa su perno, ali o pinne su cerniera, ruote su asse, pancia che gira a scatti.',
      'Un volume unico, non pezzi accostati: disegna ogni arto, la testa o la coda che entra nel corpo per almeno un terzo del suo spessore, come se fosse tutto un pezzo. Nel giunto `rotary` metti `ball` (raggio 0,8–1 volta lo spessore dell’arto) con l’origine al centro dell’attaccatura: l’app ritaglia una sfera dal corpo e la dà al pezzo mobile, così resta solo una linea sottile e la sagoma è continua. Niente tasche, dischi o fessure disegnati a mano per la spalla o l’anca. Con almeno 2 parti mobili usa `set_plan` con `"strategy":"separate"`: ogni pezzo si stampa a sé, senza supporti chiusi nelle giunture, e si monta a scatto.',
      'Raccordi morbidi: le forme dello stesso pezzo (muso, orecchie, guance, zoccoli) uniscile con `"blend"` su `union` (2–4 mm), così sembrano modellate e non incollate.',
      'Nascondi la meccanica: il perno sta dentro il corpo o nell’attaccatura (spalla, collo, base della coda) e il pezzo mobile esce dal corpo. Niente piastre, mozzi o perni a vista: è quello che fa sembrare il giocattolo un pezzo meccanico.',
      'Volumi pieni e tondi: sfere, ellissoidi (`sphere` con `scale`), `tube` rastremati per arti, tentacoli e code, `hull` tra sfere. Niente lastre estruse (cilindri bassi o box piatti) per arti, pinne o tentacoli: sezione tonda o a goccia, più sottile verso la punta.',
      'Proporzioni da personaggio: testa grande (circa metà dell’altezza), corpo tozzo, arti corti e grossi, piedi o base larghi.',
      'Faccia: occhi scuri (nero o colore molto scuro) con un piccolo riflesso bianco in alto; a metà altezza della testa o poco sotto, distanti tra loro circa la larghezza di un occhio. Bocca piccola, guance tonde. Occhi colorati (viola, rosa) sembrano macchie.',
      'Intarsi della faccia: `intersection` tra la forma dell’occhio e la testa allargata di 0,6 mm, così seguono la superficie; non spostarli sulla fronte o sul dorso.',
      '3–4 colori: uno principale, uno per pancia e dettagli, uno scuro per gli occhi. Le parti mobili di un colore diverso fanno capire cosa si muove.',
      'Appoggio: taglio piano di pochi mm sotto il corpo e baricentro basso. Prese tonde da 15–25 mm per manine; misura complessiva 70–120 mm per un giocattolo da tenere in mano.',
      'Sotto i 3 anni: nessun pezzo che si può staccare deve entrare in un cilindro di 32 mm di diametro e 57 mm di altezza (pericolo di soffocamento). Usa giunti che non si sfilano e niente parti sottili sotto 2,4 mm.',
    ],
  },
  {
    topic: 'movimenti',
    title: 'Parti mobili: movimenti liberi e agganciati',
    rules: [
      'Ogni parte che si muove ha un giunto verso la parte che la regge; una parte si muove con un giunto solo. Le catene (braccio → avambraccio → mano) si fanno appendendo un giunto alla parte mobile del precedente.',
      'Indica con `range` il movimento voluto quando ha dei limiti (coperchio [0,110], leva [-30,30]); senza, l’app trova da sola fin dove si muove.',
      'L’app prova ogni giunto da solo e tutti insieme (estremi e posizioni a caso): gli avvisi «urta» dicono quali parti si toccano e in che posizione. Correggi la forma (smussi, tagli di sgombero, parti più corte) o riduci `range`.',
      'Una parte mobile deve restare agganciata in ogni posizione: «si sfila» vuol dire che spingendola in una direzione esce. Perni con testa o battuta, nocche chiuse ai due lati, cursori con battute alle due estremità.',
      'Le parti attaccate a una parte mobile (occhi, decorazioni) si muovono con lei: non devono toccare anche il pezzo vicino, altrimenti bloccano lo snodo.',
    ],
  },
];

export const CATALOG_TOPICS = CATALOG.map((e) => e.topic);

export function catalogEntry(topic: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.topic === topic);
}

/** Testo compatto delle voci richieste (tutte se nessuna). */
export function catalogText(topics?: string[]): string {
  const pick = topics?.length ? CATALOG.filter((e) => topics.includes(e.topic)) : CATALOG;
  if (!pick.length) return `Nessuna voce trovata. Argomenti: ${CATALOG_TOPICS.join(', ')}.`;
  return pick.map((e) => `### ${e.title} (${e.topic})\n${e.rules.map((r) => `- ${r}`).join('\n')}`).join('\n\n');
}

/** Riga per il prompt: dice all'AI che il catalogo esiste e come chiederlo. */
export const CATALOG_HINT = `Catalogo dei dettagli provati in stampa (consulta_catalogo): ${CATALOG_TOPICS.join(', ')}.`;

/** Pagina docs/CATALOGO.md (rigenerala con `npm run catalogo:doc`). */
export function catalogMarkdown(): string {
  const out = [
    '# Catalogo dei dettagli',
    '',
    'Regole pratiche provate in stampa (PLA e PETG, ugello 0,4 mm, strato 0,2 mm) che l’assistente consulta con lo strumento `consulta_catalogo` prima di disegnare un meccanismo o rispondere a un problema di stampa. Nella modalità copia e incolla e nel connettore il catalogo è incluso per intero nel testo.',
    '',
    'La fonte è `src/data/catalog.ts`: per aggiungere una voce modifica quel file e rigenera questa pagina con `npm run catalogo:doc`. Le tolleranze effettive restano in `core/calibration/tolerances.ts` e le linee guida dei materiali in `src/data/guidelines.ts`: il catalogo descrive forme, proporzioni e trucchi.',
    '',
  ];
  for (const e of CATALOG) out.push(`## ${e.title} (\`${e.topic}\`)`, '', ...e.rules.map((r) => `- ${r}`), '');
  return out.join('\n');
}
