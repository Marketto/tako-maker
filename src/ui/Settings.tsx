import { SupportLink } from './SupportLink';
import { useEffect, useState } from 'react';
import { store, useStore, type ProjectUsage } from '../app/store';
import { Budget } from '../agent/budget';
import { MODELS } from '../agent/config';
import { AiModePicker } from './AiModePicker';
import { fmtNum, t } from '../i18n';
import { LanguagePicker } from './LanguagePicker';
import { CloudSettings } from './CloudBackup';
import { SeaButton, SeaIconButton, SeaSwitch } from './sea/controls';
import { Icon } from './Icon';
import type { NeedleNoseProfile } from '../core/types';
import { DEFAULT_NEEDLE_NOSE_TOOL } from '../core/kinematics/tool-access';

function useSpend() {
  const { settings } = useStore();
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 3000);
    return () => clearInterval(t);
  }, []);
  return { rec: new Budget(localStorage, settings.monthlyCapUsd).current(), cap: settings.monthlyCapUsd };
}

/** Token in forma breve: 850, 12,4k, 1,2M. */
export function fmtTokens(n: number): string {
  if (n < 1000) return fmtNum(n, 0);
  if (n < 1_000_000) return `${fmtNum(n / 1000, n < 10_000 ? 1 : 0, 0)}k`;
  return `${fmtNum(n / 1_000_000, 1, 0)}M`;
}

/** Riepilogo del consumo di un progetto, una riga per modalità usata. */
export function projectUsageText(u: ProjectUsage | undefined): string {
  const lines: string[] = [];
  if (u?.api?.calls) lines.push(t('Chiavi API: {tokens} token, {usd} dollari ({calls} richieste)', { tokens: fmtTokens(u.api.inputTokens + u.api.outputTokens), usd: fmtNum(u.api.usd, 3, 2), calls: u.api.calls }));
  if (u?.manual?.calls) lines.push(t('Copia e incolla: circa {tokens} token ({calls} risposte)', { tokens: fmtTokens(u.manual.inputTokens + u.manual.outputTokens), calls: u.manual.calls }));
  if (u?.connector?.calls) lines.push(t('Connettore: circa {tokens} token ({calls} chiamate)', { tokens: fmtTokens(u.connector.inputTokens + u.connector.outputTokens), calls: u.connector.calls }));
  return lines.length ? lines.join('\n') : t('Nessun consumo di token in questo progetto.');
}

/** Spesa del mese (chiavi API) o token stimati del progetto (copia e incolla, connettore). */
export function BudgetBadge({ usage }: { usage?: ProjectUsage }) {
  const { settings } = useStore();
  const { rec, cap } = useSpend();
  const detail = `${t('Questo progetto:')}\n${projectUsageText(usage)}`;
  if (settings.aiMode !== 'api') {
    const est = settings.aiMode === 'manual' ? usage?.manual : usage?.connector;
    const n = (est?.inputTokens ?? 0) + (est?.outputTokens ?? 0);
    return (
      <span className="budget" title={detail} aria-label={t('Token stimati per questo progetto: {tokens}', { tokens: fmtTokens(n) })}>
        ≈{fmtTokens(n)}
      </span>
    );
  }
  const pct = Math.min(100, (rec.usd / cap) * 100);
  return (
    <span className={`budget ${pct > 80 ? 'hot' : ''}`} title={`${t('Spesa del mese: ${spent} su ${cap}', { spent: rec.usd.toFixed(3), cap })}\n\n${detail}`}>
      ${rec.usd.toFixed(2)}
    </span>
  );
}

/** Rifinitura delle forme per tutti i progetti (la stessa scelta della domanda nel progetto). */
function ShapeSettings() {
  const { setup } = useStore();
  if (!setup) return null;
  const style = setup.style ?? {};
  const set = (patch: Partial<NonNullable<typeof setup.style>>) => store.setSetup({ ...setup, style: { ...style, ...patch } });
  return (
    <section>
      <h3>{t('Forme')}</h3>
      <SeaSwitch checked={!!style.round} onChange={(e) => set(e.target.checked ? { round: true } : { round: false, smooth: false })}>
        {t('Arrotonda angoli e spigoli vivi')}
      </SeaSwitch>
      <SeaSwitch checked={!!style.round && !!style.smooth} disabled={!style.round} onChange={(e) => set({ smooth: e.target.checked })}>
        {t('Armonizza le forme (curve più ampie, forme morbide)')}
      </SeaSwitch>
    </section>
  );
}

/** Dimensioni della pinza reale: rendono il pre-screen geometrico configurabile e non legato a un solo utensile. */
function NeedleNoseSettings() {
  const { setup } = useStore();
  const profile = setup?.needleNoseTool ?? DEFAULT_NEEDLE_NOSE_TOOL;
  const [draft, setDraft] = useState<NeedleNoseProfile>(DEFAULT_NEEDLE_NOSE_TOOL);
  useEffect(() => setDraft(profile), [setup?.needleNoseTool]);
  if (!setup) return null;
  const fields: { key: keyof NeedleNoseProfile; label: string }[] = [
    { key: 'jawWidthMm', label: t('Larghezza ganasce (mm)') },
    { key: 'jawThicknessMm', label: t('Spessore ganasce (mm)') },
    { key: 'jawOpeningMm', label: t('Apertura massima ganasce (mm)') },
    { key: 'neckWidthMm', label: t('Larghezza collo (mm)') },
    { key: 'neckThicknessMm', label: t('Spessore collo (mm)') },
    { key: 'jawLengthMm', label: t('Lunghezza ganasce (mm)') },
    { key: 'neckLengthMm', label: t('Lunghezza collo (mm)') },
    { key: 'insertionLengthMm', label: t('Profondità d’inserimento (mm)') },
  ];
  const update = (key: keyof NeedleNoseProfile, value: number) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const valid = Object.values(draft).every((value) => Number.isFinite(value) && value > 0) &&
    draft.insertionLengthMm <= draft.jawLengthMm + draft.neckLengthMm;
  return (
    <section>
      <h3>{t('Pinza a becco')}</h3>
      <details className="material-note needle-nose-settings">
        <summary><strong>{t('Dimensioni della pinza')}</strong></summary>
        <p className="small muted">
          {t('Inserisci le misure della tua pinza. Se non le configuri, viene usato un profilo generico indicativo.')}
        </p>
        <p className="small muted">
          {t('Il controllo verifica gli ingombri geometrici, non la forza di serraggio, l’attrito o la tenuta della presa.')}
        </p>
        {!valid && (
          <p className="small warn">
            {t('Le misure devono essere positive e la profondità non può superare la lunghezza totale di ganasce e collo.')}
          </p>
        )}
        <div className="needle-nose-fields">
          {fields.map(({ key, label }) => (
            <label key={key} className="small">
              {label}
              <input
                type="number"
                min="0.1"
                max="1000"
                step="0.1"
                value={draft[key]}
                onChange={(event) => update(key, Number(event.currentTarget.value))}
              />
            </label>
          ))}
        </div>
        <div className="row gap wrap">
          <SeaButton disabled={!valid} onClick={() => store.setSetup({ ...setup, needleNoseTool: { ...draft } })}>
            {t('Salva profilo pinza')}
          </SeaButton>
          <SeaButton variant="secondary" onClick={() => {
            setDraft(DEFAULT_NEEDLE_NOSE_TOOL);
            store.setSetup({ ...setup, needleNoseTool: undefined });
          }}>
            {t('Ripristina profilo generico')}
          </SeaButton>
        </div>
      </details>
    </section>
  );
}

export function SettingsDialog({ onClose, onEditSetup, onFilaments }: { onClose: () => void; onEditSetup: () => void; onFilaments: () => void }) {
  const { settings } = useStore();
  const { rec } = useSpend();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sea" role="dialog" aria-modal="true" aria-label={t('Impostazioni')} onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{t('Impostazioni')}</h2>
          <SeaIconButton shell="dollar" small onClick={onClose} aria-label={t('Chiudi')}><Icon name="close" size={20} /></SeaIconButton>
        </header>

        <section>
          <h3>{t('Assistente AI')}</h3>
          <AiModePicker />
        </section>

        {(rec.manual?.calls || rec.connector?.calls || settings.aiMode !== 'api') && (
        <section>
          <h3>{t('Token con la tua chat')}</h3>
          <div className="spend">
            {rec.manual?.calls ? (
              <div>{t('Copia e incolla: circa {tokens} token questo mese ({input} letti, {output} scritti, {calls} risposte)', { tokens: fmtTokens(rec.manual.inputTokens + rec.manual.outputTokens), input: fmtTokens(rec.manual.inputTokens), output: fmtTokens(rec.manual.outputTokens), calls: rec.manual.calls })}</div>
            ) : null}
            {rec.connector?.calls ? (
              <div>{t('Connettore: circa {tokens} token questo mese ({input} letti, {output} scritti, {calls} chiamate)', { tokens: fmtTokens(rec.connector.inputTokens + rec.connector.outputTokens), input: fmtTokens(rec.connector.inputTokens), output: fmtTokens(rec.connector.outputTokens), calls: rec.connector.calls })}</div>
            ) : null}
            {!rec.manual?.calls && !rec.connector?.calls && <div>{t('Nessun consumo questo mese.')}</div>}
            <div className="muted small">{t('Sono stime: questi token li consuma la tua chat (abbonamento o piano gratuito), non l’app. Contano il testo che l’app manda e riceve; ogni nuovo messaggio nella stessa conversazione rilegge anche i precedenti, quindi il consumo reale è più alto. Per risparmiare usa una conversazione nuova per ogni progetto.')}</div>
          </div>
        </section>
        )}

        {settings.aiMode === 'api' && (
        <section>
          <h3>{t('Spesa')}</h3>
          <div className="spend">
            <div><strong>${rec.usd.toFixed(3)}</strong> {t('spesi questo mese')}</div>
            <div className="muted small">{t('{calls} chiamate · {searches} ricerche web · {cache}k token letti dalla cache', { calls: rec.calls, searches: rec.searches, cache: (rec.cacheReadTokens / 1000).toFixed(0) })}</div>
          </div>
          <label className="field">
            {t('Tetto mensile (USD)')}
            <input className="text" type="number" min={0.5} step={0.5} value={settings.monthlyCapUsd} onChange={(e) => store.setSettings({ monthlyCapUsd: Math.max(0.5, Number(e.target.value)) })} />
          </label>
          <SeaSwitch checked={settings.economy} onChange={(e) => store.setSettings({ economy: e.target.checked })}>
            {t('Modalità risparmio: usa sempre il modello veloce di ogni provider (es. {model}): più economico, modelli un po’ meno curati', { model: MODELS.fast.label })}
          </SeaSwitch>
          <SeaSwitch checked={settings.smartRouting} onChange={(e) => store.setSettings({ smartRouting: e.target.checked })}>
            {t('Se non è chiaro cosa vuoi, lascia decidere al modello veloce quale assistente usare')}
          </SeaSwitch>
          <SeaSwitch checked={settings.visualCheck} onChange={(e) => store.setSettings({ visualCheck: e.target.checked })}>
            {t('Controllo visivo: dopo ogni modifica l’assistente guarda il modello e lo corregge se è venuto male (circa 800 token in più per immagine)')}
          </SeaSwitch>
          <SeaSwitch checked={settings.searchFirst} onChange={(e) => store.setSettings({ searchFirst: e.target.checked })}>
            {t('Per un nuovo modello cerca prima online modelli gratuiti')}
          </SeaSwitch>
        </section>
        )}

        <section>
          <h3>{t('Lingua e atmosfera')}</h3>
          <LanguagePicker />
          <SeaSwitch checked={settings.mascotOn} onChange={(e) => store.setSettings({ mascotOn: e.target.checked })}>
            {t('Mostra Takotta e le frasi di incitamento')}
          </SeaSwitch>
          <label className="field">
            {t('Volume della musica')}
            <input type="range" min={0} max={1} step={0.05} value={settings.musicVolume} onChange={(e) => store.setSettings({ musicVolume: Number(e.target.value) })} />
          </label>
        </section>

        <CloudSettings />

        <ShapeSettings />

        <NeedleNoseSettings />

        <section>
          <h3>{t('Attrezzatura')}</h3>
          <div className="row gap wrap">
            <SeaButton variant="secondary" onClick={onFilaments}>{t('Modifica filamenti')}</SeaButton>
            <SeaButton variant="secondary" onClick={onEditSetup}>{t('Cambia stampante o filamenti')}</SeaButton>
          </div>
        </section>

        <p className="muted small">
          {t('I dati restano su questo dispositivo (e nel tuo cloud, se lo colleghi). Il codice è open source (licenza MIT).')}
        </p>
        <SupportLink />
      </div>
    </div>
  );
}
