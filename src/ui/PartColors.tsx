import { useMemo } from 'react';
import type { ProjectSession } from '../app/session';
import type { Filament } from '../core/types';
import { filamentChoices } from '../core/analysis/filamentChoice';
import { t } from '../i18n';

type Snap = ReturnType<ProjectSession['getSnapshot']>;

/** Scelta del colore di una parte tra i filamenti disponibili; quelli incompatibili sono spenti con il motivo. */
export function PartColorChooser({ session, snap, filaments, partId, onClose }: { session: ProjectSession; snap: Snap; filaments: Filament[]; partId: string; onClose: () => void }) {
  const part = snap.project.design.parts.find((p) => p.id === partId);
  const choices = useMemo(() => filamentChoices(snap.project.design, snap.touching, filaments, partId), [snap.project.design, snap.touching, filaments, partId]);
  if (!part) return null;
  return (
    <div className="part-colors" role="dialog" aria-label={t('Colore di {name}', { name: part.name })}>
      <div className="part-colors-head">
        <strong>{t('Colore di {name}', { name: part.name })}</strong>
        <button className="icon-close" onClick={onClose} aria-label={t('Chiudi')}>✕</button>
      </div>
      <ul>
        {choices.map(({ filament: f, ok, reason }) => (
          <li key={f.id}>
            <button
              className={f.id === part.filamentId ? 'on' : ''}
              disabled={!ok || !!snap.busy}
              aria-pressed={f.id === part.filamentId}
              onClick={() => {
                if (f.id !== part.filamentId) session.applyLocal([{ op: 'update_part', id: part.id, filamentId: f.id }]);
                onClose();
              }}
            >
              <span className="dot" style={{ background: f.hex }} />
              <span>
                {f.material} {t(f.colorName)}
                {reason && <small>{reason}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
