import { SUPPORT_URL } from '../data/links';
import { t } from '../i18n';
import { Icon } from './Icon';

/** Link discreto per sostenere il progetto (niente pubblicità nell'app). */
export function SupportLink() {
  return (
    <a className="support-link" href={SUPPORT_URL} target="_blank" rel="noreferrer">
      <Icon name="coffee" size={18} /> {t('Ti piace Printopus? Sostieni il progetto su Ko-fi').replace('Ko-fi', 'Ko\u2011fi')}
    </a>
  );
}
