import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { LocaleRoot } from './App';
import '@fontsource/m-plus-rounded-1c/latin-500.css';
import '@fontsource/m-plus-rounded-1c/latin-800.css';
// Sottoinsiemi caricati solo se la pagina usa quei caratteri (unicode-range).
import '@fontsource/m-plus-rounded-1c/latin-ext-500.css';
import '@fontsource/m-plus-rounded-1c/latin-ext-800.css';
import '@fontsource/m-plus-rounded-1c/cyrillic-500.css';
import '@fontsource/m-plus-rounded-1c/cyrillic-800.css';
import '@fontsource/m-plus-rounded-1c/greek-500.css';
import '@fontsource/m-plus-rounded-1c/greek-800.css';
// Fredoka (OFL 1.1) per il tema marino; per gli alfabeti che non copre resta M PLUS Rounded 1c.
import '@fontsource-variable/fredoka/wght.css';
import './styles.css';
import { armMusicResume } from './ui/MusicButton';
import { detectLocale, setLocale, t } from './i18n';
import { store } from './app/store';
import { cloud } from './app/cloud';

/* Aggiornamenti senza dover toccare niente: la nuova versione si installa da sola appena l'app
   si apre (nei primi secondi non c'è lavoro da perdere) o quando la metti da parte (cambio app,
   schermo spento). Mentre la usi compare solo la barra, per non ricaricare sotto le dita. */
const OPENING_MS = 8000;
const openedAt = Date.now();
let updating = false;
const applyUpdate = () => {
  if (updating) return;
  updating = true;
  void updateSW(true);
};
const updateSW = registerSW({
  onNeedRefresh() {
    if (Date.now() - openedAt < OPENING_MS || document.visibilityState === 'hidden') return applyUpdate();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') applyUpdate();
    });
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    const label = document.createElement('span');
    label.textContent = t('È disponibile una nuova versione.');
    bar.appendChild(label);
    const btn = document.createElement('button');
    btn.textContent = t('Aggiorna');
    btn.onclick = applyUpdate;
    bar.appendChild(btn);
    document.body.appendChild(bar);
  },
  onRegisteredSW(_url, reg) {
    // Controlla se c'è una versione nuova anche quando l'app resta aperta a lungo, e ogni volta che torna in primo piano.
    if (!reg) return;
    setInterval(() => void reg.update(), 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update();
    });
  },
});

armMusicResume();

// La lingua va caricata prima del primo disegno, per non mostrare testi misti.
// Anche il ritorno da Dropbox o Google (collegamento del cloud) va gestito prima di disegnare.
void Promise.allSettled([setLocale(store.get().settings.language ?? detectLocale()), cloud.init()]).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LocaleRoot />
    </StrictMode>,
  );
});
