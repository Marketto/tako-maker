import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { asker } from '../confirm';
import { t } from '../../i18n';
import { SeaButton } from './controls';

/** Finestra di conferma nello stile del mare (R22): titolo collegato, Esc o tocco fuori = Annulla,
    nelle azioni che non si annullano il focus parte da «Annulla», poi torna a chi l'ha aperta. Montata una volta. */
export function SeaConfirm() {
  const q = useSyncExternalStore(asker.subscribe, asker.current, asker.current);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!q) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLButtonElement>(q.danger ? '[data-k="no"]' : '[data-k="yes"]')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); asker.answer(false); } };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.({ preventScroll: true }); };
  }, [q]);
  if (!q) return null;
  return (
    <div className="sheet-backdrop" onClick={() => asker.answer(false)}>
      <div ref={box} className="sheet sea" role="alertdialog" aria-modal="true" aria-labelledby={`${id}t`} aria-describedby={q.text ? `${id}d` : undefined} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head"><h2 id={`${id}t`}>{q.title}</h2></header>
        {q.text && <p id={`${id}d`} className="muted">{q.text}</p>}
        <div className="row gap">
          <SeaButton data-k="no" variant="secondary" onClick={() => asker.answer(false)}>{t('Annulla')}</SeaButton>
          <SeaButton data-k="yes" onClick={() => asker.answer(true)}>{q.yes}</SeaButton>
        </div>
      </div>
    </div>
  );
}
