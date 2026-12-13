/* Avvisi del controllo dei movimenti (per l'utente, tradotti) e riassunto per l'AI. */
import type { Design } from '../types';
import type { MotionReport } from '../kinematics/motion';
import { fmtNum, t } from '../../i18n';

const nameOf = (d: Design, id: string) => d.parts.find((p) => p.id === id)?.name ?? id;
const jointName = (d: Design, id: string) => {
  const j = d.joints.find((x) => x.id === id);
  return j ? nameOf(d, j.partB) : id;
};
/** Valore di un giunto con l'unità: gradi o mm. */
export const jointValue = (d: Design, id: string, v: number) => {
  const j = d.joints.find((x) => x.id === id);
  return j?.type === 'slider' ? t('{n} mm', { n: fmtNum(v, 1) }) : t('{n}°', { n: fmtNum(v, 1) });
};

export function motionWarnings(d: Design, m: MotionReport): string[] {
  const out: string[] = [];
  for (const e of m.errors) {
    if (e.kind === 'two-joints') out.push(t('«{part}» è la parte mobile di due giunti: può muoversi con uno solo. Toglierne uno o unire le due parti fisse.', { part: nameOf(d, e.part) }));
    else out.push(t('I giunti attorno a «{part}» formano un anello: le parti non potrebbero muoversi.', { part: nameOf(d, e.part) }));
  }
  for (const j of m.joints) {
    if (j.full || j.range[1] - j.range[0] > 1e-6) continue;
    const by = j.stopMax ?? j.stopMin;
    out.push(
      by
        ? t('«{part}» non riesce a muoversi: la blocca «{other}». Staccale o dividi «{other}» dove passa lo snodo.', { part: jointName(d, j.id), other: nameOf(d, by) })
        : t('«{part}» non riesce a muoversi.', { part: jointName(d, j.id) }),
    );
  }
  for (const h of m.hits) {
    const [a, b] = h.parts.map((p) => nameOf(d, p));
    const config = Object.entries(h.values)
      .map(([id, v]) => t('{part} a {value}', { part: jointName(d, id), value: jointValue(d, id, v) }))
      .join(', ');
    out.push(h.combo ? t('Muovendo più parti insieme ({config}), «{a}» urta «{b}».', { config, a, b }) : t('«{a}» urta «{b}» nel movimento previsto ({config}).', { config, a, b }));
  }
  for (const l of m.loose)
    out.push(t('«{part}» non è trattenuta: spingendola verso {dir} si sfila. Serve un fermo (testa del perno, nocche chiuse, battuta di fine corsa).', { part: nameOf(d, l.part), dir: l.dir }));
  if (m.partial) out.push(t('Il controllo dei movimenti non ha fatto in tempo a provare tutte le combinazioni: ricontrolla le parti mobili nell’anteprima animata.'));
  return out;
}

/** Testo solo per l'AI: quanto si muove ogni giunto, e cosa lo ferma. */
export function motionSummary(m: MotionReport): string {
  if (!m.joints.length) return '';
  const lines = m.joints.map((j) => {
    const u = j.unit === 'deg' ? '°' : ' mm';
    const span = j.full ? 'giro completo' : `${j.range[0]}…${j.range[1]}${u}`;
    const stops = [j.stopMin && `in basso lo ferma ${j.stopMin}`, j.stopMax && `in alto lo ferma ${j.stopMax}`].filter(Boolean).join(', ');
    const intended = j.intended ? ` (previsto ${j.intended[0]}…${j.intended[1]}${u})` : '';
    return `- ${j.id}: ${span}${intended}${stops ? `, ${stops}` : ''}`;
  });
  return `Movimenti liberi senza urti (giunto: da…a; per vederli l'app li anima nell'anteprima):\n${lines.join('\n')}`;
}
