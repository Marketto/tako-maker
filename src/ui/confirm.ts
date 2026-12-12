// R22 Conferme con la finestra dell'app, mai confirm() del browser (stile di sistema «marketto.github.io dice»,
// fuori dal mare di Printopus). Qui solo la logica, senza DOM: una domanda alla volta, le altre aspettano in fila;
// la finestra (SeaConfirm) la mostra e chiama answer().
export interface Ask {
  /** Domanda, già tradotta: è il titolo della finestra. */
  title: string;
  /** Spiegazione facoltativa sotto il titolo. */
  text?: string;
  /** Pulsante che conferma, col nome dell'azione (es. «Elimina»). */
  yes: string;
  /** Azione che non si annulla: il focus parte da «Annulla». */
  danger?: boolean;
}

type Pending = Ask & { resolve: (ok: boolean) => void };

export function createAsker() {
  const queue: Pending[] = [];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  return {
    /** Mostra la domanda e risolve true (conferma) o false (Annulla, Esc, tocco fuori). */
    ask(q: Ask): Promise<boolean> {
      return new Promise((resolve) => {
        queue.push({ ...q, resolve });
        if (queue.length === 1) emit();
      });
    },
    current(): Ask | null {
      return queue[0] ?? null;
    },
    answer(ok: boolean) {
      const q = queue.shift();
      if (!q) return;
      q.resolve(ok);
      emit();
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

/** Le conferme di tutta l'app: `if (await askConfirm({ title, yes: t('Elimina'), danger: true })) …` */
export const asker = createAsker();
export const askConfirm = (q: Ask) => asker.ask(q);
