# Modelli pronti

Oggetti comuni creati dal codice con poche misure, **senza l’assistente** (zero token). L’assistente serve dopo,
per i ritocchi. Codice: `src/core/templates/` (puro, testato in `tests/templates.test.ts`).

## Come si usano

- **Home → «Modelli pronti»**: apre un progetto nuovo con il modulo delle misure in chat.
- **In chat**: in un progetto vuoto, se il messaggio chiede chiaramente uno di questi oggetti
  (`matchTemplate`), l’app risponde da sola con il modulo invece di chiamare l’assistente.
  Il riconoscimento è prudente: frasi chiave precise (italiano e inglese), niente domande (`?`), niente richieste
  di modifica, ricerca o forme particolari («aggiungi», «cerca», «a forma di»…), massimo 14 parole e un solo modello
  riconosciuto. Altrimenti decide l’assistente come sempre.
- Nel modulo: **«Crea il modello»** sostituisce il disegno (si può annullare) e parte la solita analisi;
  **«Chiedi all’assistente»** toglie il modulo e manda la richiesta originale all’assistente.
  Dopo la creazione, «Cambia le misure» riapre il modulo per rifare il modello.

In `ProjectSession.send()` la risposta locale è nel metodo privato `tryTemplate(text)`, subito dopo il controllo
della domanda in attesa; `send(text, force, false)` la salta. Il modulo è un messaggio della chat con il campo
`template: { id, text?, values?, done? }` (`ChatItem`, disegnato da `ui/TemplateCard.tsx`).

## Modelli

| id | Nome | Misure | Note di stampa |
|---|---|---|---|
| `scatola` | Scatola con coperchio | larghezza, profondità, altezza interne; pareti; coperchio a pressione o con cerniera | A pressione: due pezzi, bordo del coperchio con gioco `pressFit` e smusso d’invito, incavo per le dita. Con cerniera: stampata già montata, aperta e distesa sul piatto; asse a metà tra il bordo della scatola e la faccia alta del coperchio, orecchie delle nocche fino al piatto, linguetta per aprire, `range` 0–180° |
| `gancio` | Gancio da parete o da anta | sopra un’anta (spessore) o con le viti; profondità; larghezza | Stampato coricato su un fianco (`orient`): gli strati seguono il profilo. Anta: gioco `slipFit`, `fitsOnto` e una prova di misura (fetta). Viti: due fori svasati a goccia per viti da 4 mm (gioco `passFit`), dichiarate in `hardware` |
| `distanziale` | Distanziale o rondella | diametro esterno, diametro della vite o del perno, altezza | Foro allargato di `passFit`; parete minima 1,6 mm |
| `supporto-telefono` | Supporto per telefono | spessore con la cover, inclinazione (50–80°), larghezza | Base, schienale con due costole, bordo con incavo per il cavo. Sede = spessore / sen(angolo) + 2 `slipFit`. Schienale al massimo 40° dalla verticale: niente supporti |
| `manopola` | Manopola | diametro dell’albero, albero tondo o a D, diametro, altezza, righe per la presa | Foro cieco con gioco `pressFit`, piatto della D a d/4 dal centro, segno dalla parte del piatto. Stampata capovolta (`orient`), smusso a circa 39° |

Filamento: il primo rigido dell’utente (il gancio preferisce il PETG). Giochi e tolleranze vengono da
`core/calibration/tolerances.ts` (`pressFit`, `slipFit`, `passFit`, `hingeGap`), quindi seguono materiale e calibrazione.

## Aggiungere un modello

1. Un file in `src/core/templates/` che esporta una `TemplateSpec`: `id`, `name` e `description` con `msg()`,
   `keywords` (minuscole, senza accenti), `params` (numeri con unità, minimo, massimo, passo; scelte; `when` per
   mostrare un parametro solo con una certa scelta) e `build(values, ctx)` che restituisce un `Design`.
2. Aggiungilo a `TEMPLATES` in `src/core/templates/index.ts`.
3. I test controllano da soli tutte le scelte e le misure minime e massime: geometria senza errori, appoggiata
   al piatto, senza supporti (esclusi perno e nocche delle cerniere, generati dall’app). Aggiungi le frasi
   da riconoscere al test di `matchTemplate`.
4. `npm run i18n:extract` e traduzioni in tutte le lingue.
