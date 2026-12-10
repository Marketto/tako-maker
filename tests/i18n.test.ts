import { describe, expect, it, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { detectLocale, fmtNum, LOCALES, locale, setLocale, t } from '../src/i18n';

const root = join(__dirname, '..');
const source: Record<string, string> = JSON.parse(readFileSync(join(root, 'src/i18n/source.json'), 'utf8'));
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('traduzioni', () => {
  afterEach(() => setLocale('it'));

  it('source.json è aggiornato con le frasi del codice', () => {
    expect(() => execFileSync('node', ['tools/i18n/extract.mjs', '--check'], { cwd: root, stdio: 'pipe' })).not.toThrow();
  });

  for (const l of LOCALES.filter((x) => x.code !== 'it')) {
    it(`${l.code}: tutte le frasi tradotte, con gli stessi segnaposti`, () => {
      const file = join(root, `src/i18n/locales/${l.code}.json`);
      expect(existsSync(file)).toBe(true);
      const dict: Record<string, string> = JSON.parse(readFileSync(file, 'utf8'));
      const englishFallbackKeys = [
        '{parts}: il profilo di pinza provato incontra ostacoli lungo le traiettorie rettilinee campionate per circa {area} mm² di supporti in una zona interna a {inside}. La rimozione non è dimostrata impossibile.',
        '{parts}: l’accesso della pinza a circa {area} mm² di supporti in una zona interna a {inside} non è stato verificato completamente. Non è possibile concludere se siano rimovibili.',
        'Il file 3MF usa unità diverse dai millimetri, non supportate da questo importatore',
        "Analisi post-slicing",
        "Analisi del file in corso…",
        "Formato non supportato: scegli un file 3MF o G-code.",
        "Impossibile leggere il file.",
        "3MF: {file}",
        "G-code: {file}",
        "{supports} percorsi supporto · {interfaces} percorsi interfaccia",
        "Le coordinate sono nel frame macchina, non ancora trasformate nel frame del modello; i percorsi non sono mesh.",
        "Analisi parziale: alcuni dati o comandi non sono supportati.",
        "{withGrip} supporti con punto e diametro di presa misurati · {withoutGrip} senza misure di presa",
        "Questa diagnostica non esegue ancora il test di accesso e rimozione: servono geometria ostacolo e dati di presa attendibili.",
        "Importa 3MF, G-code o JSON statistiche dello slicer per verificare quali dati sui supporti sono disponibili.",
        "Il file JSON non è un rapporto statistiche slicer valido.",
        "Versione del rapporto statistiche non supportata.",
        "Unità del rapporto non supportate: servono mm, mm3 e g.",
        "Statistiche supporti incomplete: alcune quantità non sono disponibili.",
        "Statistiche: {file}",
        "versione {version}",
        "Volume supporti: {volume} mm³ · peso: {weight} g",
        "Queste sono quantità aggregate: non indicano posizione, forma o traiettoria di estrazione dei supporti.",
        "Statistiche incorporate nel 3MF",
        "File 3MF, G-code o JSON statistiche",
        "Questo 3MF non contiene rapporti statistiche riconosciuti. Puoi esportare anche il file statistics.json dallo slicer.",
        "{total} mesh · {supports} supporti · {interfaces} interfacce · {unknown} non classificati",
        "Puoi classificare manualmente gli oggetti senza metadati. Non vengono usate euristiche e la scelta vale solo per questa analisi.",
        "Ruolo per {id}",
        "Non classificato",
        "Supporto",
        "Interfaccia",
        "Modello/ostacolo",
        "Nessun supporto identificato: assegna manualmente il ruolo solo agli oggetti che sai essere supporti.",
        "Larghezza ganasce (mm)",
        "Spessore ganasce (mm)",
        "Apertura massima ganasce (mm)",
        "Larghezza collo (mm)",
        "Spessore collo (mm)",
        "Lunghezza ganasce (mm)",
        "Lunghezza collo (mm)",
        "Profondità d’inserimento (mm)",
        "Pinza a becco",
        "Dimensioni della pinza",
        "Inserisci le misure della tua pinza. Se non le configuri, viene usato un profilo generico indicativo.",
        "Il controllo verifica gli ingombri geometrici, non la forza di serraggio, l’attrito o la tenuta della presa.",
        "Ripristina profilo generico",
        "Salva profilo pinza",
        "Le misure devono essere positive e la profondità non può superare la lunghezza totale di ganasce e collo.",
        "Il G-code non contiene marcatori di tipo o funzione.",
        "Nessun marcatore identifica esplicitamente supporti o interfacce.",
        "Sono presenti marcatori supporto, ma non percorsi di estrusione riconosciuti.",
        "Estrusione volumetrica: la lunghezza del filamento non è convertibile con i dati disponibili.",
        "Retratta firmware G10/G11 non tracciata: i percorsi sono stati separati.",
        "Movimento in coordinate macchina G53 non tracciato: il frame successivo non è verificabile.",
        "Offset di lavoro G54–G59 non supportato: il frame delle coordinate non è verificabile.",
        "Archi G2/G3 non ricostruiti: il percorso risulta incompleto.",
        "Curve G5 non ricostruite: il percorso risulta incompleto.",
        "Fattore di flusso M221 non valido: la quantità estrusa non è verificabile.",
        "Avvicinamento X",
        "Avvicinamento Y",
        "Avvicinamento Z",
        "Classifica almeno una mesh del modello come ostacolo.",
        "Completa tutte e tre le componenti della direzione di estrazione.",
        "Diametro misurato al punto di presa (mm)",
        "Direzione di avvicinamento della pinza (componenti X, Y, Z)",
        "Direzione di estrazione (opzionale: se vuota usa il verso opposto all’avvicinamento)",
        "Distanza di estrazione (mm)",
        "Esito: {status}",
        "Estrazione X",
        "Estrazione Y",
        "Estrazione Z",
        "Fase: {stage}",
        "Il controllo richiede dati misurati: punto e diametro locali sul supporto, direzione di accesso e distanza di estrazione. Non simula forza, attrito o distacco iniziale.",
        "Inserisci coordinate locali e diametro misurato validi.",
        "Inserisci una direzione di avvicinamento misurata.",
        "Inserisci una distanza di estrazione valida.",
        "La direzione di avvicinamento non può essere nulla.",
        "La direzione di estrazione non è valida.",
        "La direzione di estrazione non può essere nulla.",
        "Pre-screen geometrico con pinza a becco",
        "Punto di presa locale X (mm)",
        "Punto di presa locale Y (mm)",
        "Punto di presa locale Z (mm)",
        "Scegli un supporto",
        "Seleziona un supporto identificato.",
        "Supporto da verificare",
        "Un candidato geometrico non certifica la rimovibilità fisica: presa, forza, attrito, rottura iniziale e manovre rotazionali restano da verificare.",
        "Una mesh ostacolo non può essere trasformata nel frame del modello.",
        "Verifica accesso e traiettoria",
        "Verifica di rimozione non riuscita.",
        "Verifica geometrica in corso…",
        "Tocca la superficie del supporto nella vista 3D per impostare il punto di presa; puoi ancora correggere le coordinate qui sotto.",
        "Connettore MCP",
        "Parli con Claude o con un assistente compatibile MCP; per ChatGPT servono un piano e permessi che consentano le modifiche. L’app riceve le modifiche e mostra anteprima e domande.",
        "In un progetto premi «Collega alla chat»: l’app ti mostra l’indirizzo da aggiungere nell’assistente compatibile (una volta sola) e il codice da scrivere in chat.",
        "Indirizzo MCP da aggiungere nell’assistente: {url}",
      ];
      const missing = Object.keys(source).filter((k) => !dict[k]?.trim() && !englishFallbackKeys.includes(k));
      for (const k of englishFallbackKeys) expect(source[k]).toBeTruthy();
      const english: Record<string, string> = JSON.parse(readFileSync(join(root, 'src/i18n/locales/en.json'), 'utf8'));
      expect(englishFallbackKeys.every((k) => !!english[k]?.trim())).toBe(true);
      const wrong = Object.keys(source).filter((k) => dict[k] && holes(dict[k]) !== holes(k));
      expect(missing).toEqual([]);
      expect(wrong).toEqual([]);
    });
  }

  it('sostituisce i segnaposti e cambia lingua', async () => {
    expect(t('Ho trovato {n} punti di contatto.', { n: 3 })).toBe('Ho trovato 3 punti di contatto.');
    await setLocale('en');
    expect(locale()).toBe('en');
    expect(t('Ho trovato {n} punti di contatto.', { n: 3 })).toMatch(/3/);
    expect(t('Ho trovato {n} punti di contatto.', { n: 3 })).not.toMatch(/Ho trovato/);
    expect(t('frase che non esiste')).toBe('frase che non esiste');
  });

  it('arabo da destra a sinistra', async () => {
    const g = globalThis as { document?: unknown };
    g.document ??= { documentElement: {} };
    await setLocale('ar');
    expect(document.documentElement.dir).toBe('rtl');
    await setLocale('it');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('numeri con il separatore della lingua', async () => {
    expect(fmtNum(0.25, 2)).toBe('0,25');
    expect(fmtNum(1.2, 2, 0)).toBe('1,2');
    await setLocale('en');
    expect(fmtNum(0.25, 2)).toBe('0.25');
  });

  it('riconosce la lingua del dispositivo', () => {
    expect(detectLocale(['de-AT', 'en'])).toBe('de');
    expect(detectLocale(['no-NO'])).toBe('nb');
    expect(detectLocale(['xx'])).toBe('en');
    expect(detectLocale(['hi-IN', 'it-IT'])).toBe('it');
    expect(detectLocale(['be-BY'])).toBe('be');
  });
});
