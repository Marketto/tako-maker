import { useMemo, useState } from 'react';
import type { ProjectSession } from '../app/session';
import type { DesignOp } from '../core/design/ops';
import type { PrinterSpec, UserSetup } from '../core/types';
import { colorsPerPlate, colorsTogether, filamentChoices } from '../core/analysis/filamentChoice';
import { t } from '../i18n';
import { Icon } from './Icon';

type Snap = ReturnType<ProjectSession['getSnapshot']>;

/** Scelta del colore di una parte tra i filamenti disponibili: quelli incompatibili sono spenti con il motivo,
    si possono ricolorare insieme tutte le parti dello stesso colore e c'è un avviso se il piatto supera i colori della stampante. */
export function PartColorChooser({ session, snap, setup, printer, partId, onClose }: { session: ProjectSession; snap: Snap; setup: UserSetup; printer: PrinterSpec; partId: string; onClose: () => void }) {
  const design = snap.project.design;
  const part = design.parts.find((p) => p.id === partId);
  const [all, setAll] = useState(false);
  const filaments = setup.filaments;
  const siblings = useMemo(() => (part ? design.parts.filter((p) => p.id !== part.id && p.filamentId === part.filamentId) : []), [design, part]);
  const choices = useMemo(() => filamentChoices(design, snap.touching, filaments, partId), [design, snap.touching, filaments, partId]);
  if (!part) return null;
  const current = filaments.find((f) => f.id === part.filamentId);
  const maxColors = colorsPerPlate(printer, setup);

  /** Parti da ricolorare con `fid`: questa, e con la casella le altre dello stesso colore che possono prenderlo. */
  const targets = (fid: string) => [part, ...(all ? siblings.filter((p) => filamentChoices(design, snap.touching, filaments, p.id).find((c) => c.filament.id === fid)?.ok) : [])];
  const colorsAfter = (fid: string) => {
    const ids = new Set(targets(fid).map((p) => p.id));
    return colorsTogether({ ...design, parts: design.parts.map((p) => (ids.has(p.id) ? { ...p, filamentId: fid } : p)) });
  };

  return (
    <div className="part-colors" role="dialog" aria-label={t('Colore di {name}', { name: part.name })}>
      <div className="part-colors-head">
        <strong>{t('Colore di {name}', { name: part.name })}</strong>
        <button className="icon-close" onClick={onClose} aria-label={t('Chiudi')}><Icon name="close" size={20} /></button>
      </div>
      {siblings.length > 0 && current && (
        <label className="part-colors-all">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          <span>
            {siblings.length === 1
              ? t('Cambia anche l’altra parte in {color}', { color: `${current.material} ${t(current.colorName)}` })
              : t('Cambia anche le altre {n} parti in {color}', { n: siblings.length, color: `${current.material} ${t(current.colorName)}` })}
          </span>
        </label>
      )}
      <ul>
        {choices.map(({ filament: f, ok, reason }) => {
          const k = ok && f.id !== part.filamentId ? colorsAfter(f.id) : 0;
          const over = k > maxColors;
          return (
            <li key={f.id}>
              <button
                className={f.id === part.filamentId ? 'on' : ''}
                disabled={!ok || !!snap.busy}
                aria-pressed={f.id === part.filamentId}
                onClick={() => {
                  const ops: DesignOp[] = targets(f.id)
                    .filter((p) => p.filamentId !== f.id)
                    .map((p) => ({ op: 'update_part', id: p.id, filamentId: f.id }));
                  if (ops.length) session.applyLocal(ops);
                  onClose();
                }}
              >
                <span className="dot" style={{ background: f.hex }} />
                <span>
                  {f.material} {t(f.colorName)}
                  {reason && <small>{reason}</small>}
                  {over && <small className="warn">{t('Sullo stesso piatto ci sarebbero {k} colori: la stampante ne gestisce {max} insieme.', { k, max: maxColors })}</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
