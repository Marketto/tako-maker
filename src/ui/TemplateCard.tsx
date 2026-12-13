import { useState } from 'react';
import { defaultValues, normalizeValues, paramVisible, type TemplateSpec, type TemplateValues } from '../core/templates';
import { fmtNum, t } from '../i18n';
import { SeaPebble } from './sea/controls';

/** Valore scritto valido per il parametro numerico (virgola o punto). */
function parse(s: string): number {
  return s.trim() ? Number(s.replace(',', '.')) : NaN;
}

/** Modulo delle misure di un modello pronto: crea il modello con il codice, zero token. */
export function TemplateCard({ spec, values, done, disabled, onCreate, onAsk }: {
  spec: TemplateSpec;
  values?: TemplateValues;
  done?: boolean;
  disabled?: boolean;
  onCreate: (values: TemplateValues) => void;
  onAsk: () => void;
}) {
  const start = normalizeValues(spec, values ?? defaultValues(spec));
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(start).map(([k, v]) => [k, typeof v === 'number' ? fmtNum(v, 2, 0) : v])));
  const [open, setOpen] = useState(!done);
  const current: TemplateValues = Object.fromEntries(spec.params.map((p) => [p.id, p.kind === 'number' ? parse(text[p.id]) : text[p.id]]));
  const invalid = spec.params.filter((p) => p.kind === 'number' && paramVisible(p, current)).filter((p) => {
    const n = current[p.id] as number;
    return p.kind === 'number' && !(Number.isFinite(n) && n >= p.min && n <= p.max);
  });

  if (done && !open) {
    return (
      <div className="question template-card" role="group" aria-label={t(spec.name)}>
        <div className="q-text">{t('Modello creato: {name}', { name: t(spec.name) })}</div>
        <div className="muted small">{t('Per i ritocchi scrivi all’assistente qui sotto.')}</div>
        <div className="row gap wrap">
          <button className="btn" disabled={disabled} onClick={() => setOpen(true)}>{t('Cambia le misure')}</button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="question template-card"
      aria-label={t(spec.name)}
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid.length) return;
        onCreate(normalizeValues(spec, current));
        setOpen(false);
      }}
    >
      <div className="q-text">{t(spec.name)}</div>
      <div className="muted small">{t(spec.description)}</div>
      <div className="template-fields">
        {spec.params.filter((p) => paramVisible(p, current)).map((p) =>
          p.kind === 'choice' ? (
            <div key={p.id} className="template-field wide" role="radiogroup" aria-label={t(p.label)}>
              <span className="template-label">{t(p.label)}</span>
              <div className="segmented">
                {p.options.map((o) => (
                  <SeaPebble key={o.id} type="button" role="radio" aria-checked={text[p.id] === o.id} on={text[p.id] === o.id} onClick={() => setText({ ...text, [p.id]: o.id })}>
                    {t(o.label)}
                  </SeaPebble>
                ))}
              </div>
            </div>
          ) : (
            <label key={p.id} className="template-field">
              <span className="template-label">{t(p.label)}</span>
              <span className="template-input">
                <input
                  type="text"
                  inputMode="decimal"
                  value={text[p.id]}
                  aria-invalid={invalid.includes(p)}
                  onChange={(e) => setText({ ...text, [p.id]: e.target.value })}
                />
                {p.unit && <span className="template-unit" aria-hidden="true">{p.unit}</span>}
              </span>
              <span className={`small ${invalid.includes(p) ? 'template-bad' : 'muted'}`}>
                {t('da {min} a {max} {unit}', { min: fmtNum(p.min, 1, 0), max: fmtNum(p.max, 1, 0), unit: p.unit }).trim()}
              </span>
            </label>
          ),
        )}
      </div>
      <div className="row gap wrap">
        <button className="btn primary" type="submit" disabled={disabled || invalid.length > 0}>{done ? t('Ricrea il modello') : t('Crea il modello')}</button>
        <button className="btn" type="button" disabled={disabled} onClick={onAsk}>{t('Chiedi all’assistente')}</button>
      </div>
    </form>
  );
}
