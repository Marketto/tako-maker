import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Takotta, type Mood } from './Takotta';
import { pickPhrase, type PhraseKind } from './phrases';
import { onCheer } from './bus';
import { classifyPress, gazeOffset } from './gestures';
import type { Snapshot } from '../../app/session';
import { t } from '../../i18n';

/* Takotta nell'area di lavoro: cambia espressione in base a cosa succede, dice frasi di
   incitamento nel fumetto e si lascia toccare (R02): segue il dito con lo sguardo, salta al
   tocco, si lascia accarezzare (trascina sopra) e abbracciare (tieni premuto). Da ferma
   incoraggia dopo 45 s e si addormenta dopo 2 minuti. Con «riduci movimento» resta ferma
   (niente sguardo né effetti) ma continua a parlare. */

const BUBBLE_MS = 4500;
const MOOD_MS = 3000;
const IDLE_MS = 45_000;
const SLEEP_MS = 120_000;
const FX_MS = 1400;

type Fx = { id: number; kind: 'bubble' | 'star'; x: number; dx: number; delay: number; size: number };
type Pose = 'jump' | 'hug' | null;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function busyMood(label: string): Mood {
  return /modifico|calcolo|importo/i.test(label) ? 'concentrata' : 'pensierosa';
}

let fxSeq = 0;

export function MascotDock({ snap, tips, compact }: { snap: Snapshot; tips: string[]; compact: boolean }) {
  const [bubble, setBubble] = useState<string | null>(null);
  const [flash, setFlash] = useState<Mood | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [pose, setPose] = useState<{ kind: Pose; n: number }>({ kind: null, n: 0 });
  const [fx, setFx] = useState<Fx[]>([]);
  const timers = useRef<{ bubble?: number; mood?: number; fx?: number }>({});
  const btn = useRef<HTMLButtonElement>(null);

  const say = useCallback((kind: PhraseKind, mood: Mood | null = null) => {
    setBubble(pickPhrase(kind));
    window.clearTimeout(timers.current.bubble);
    timers.current.bubble = window.setTimeout(() => setBubble(null), BUBBLE_MS);
    if (mood) {
      setFlash(mood);
      window.clearTimeout(timers.current.mood);
      timers.current.mood = window.setTimeout(() => setFlash(null), MOOD_MS);
    }
  }, []);

  // Bolle e stelline che salgono attorno a Takotta (come il fondale)
  const burst = useCallback((n: number) => {
    if (reducedMotion()) return;
    const add: Fx[] = Array.from({ length: n }, (_, i) => ({
      id: ++fxSeq,
      kind: i % 3 === 2 ? 'star' : 'bubble',
      x: 10 + Math.random() * 80,
      dx: Math.random() * 40 - 20,
      delay: Math.random() * 300,
      size: 8 + Math.random() * 10,
    }));
    setFx((cur) => [...cur, ...add]);
    window.setTimeout(() => setFx((cur) => cur.filter((f) => !add.includes(f))), FX_MS + 400);
  }, []);

  // Benvenuto all'apertura del progetto
  useEffect(() => {
    say(snap.project.design.parts.length ? 'benvenuto' : 'nuovo');
    const tm = timers.current;
    return () => {
      window.clearTimeout(tm.bubble);
      window.clearTimeout(tm.mood);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reazioni allo stato del progetto
  const prev = useRef(snap);
  const designAtBusy = useRef(snap.project.design);
  useEffect(() => {
    const p = prev.current;
    prev.current = snap;
    if (snap.busy && !p.busy) {
      designAtBusy.current = p.project.design;
      say('pensa');
      return;
    }
    if (snap.error && snap.error !== p.error) return say('errore');
    const finished = !snap.busy && p.busy;
    const changed = finished ? snap.project.design !== designAtBusy.current : !snap.busy && snap.project.design !== p.project.design;
    if (changed && snap.project.design.parts.length) return say('modifica', 'felice');
    if (snap.questions.length > p.questions.length && !snap.busy) say('domanda');
  }, [snap, say]);

  // Eventi esterni (esportazione, montaggio)
  useEffect(
    () =>
      onCheer((kind) => {
        if (kind === 'export') {
          say(kind, 'stupita');
          burst(8);
        } else say(kind, kind !== 'montaggio' || Math.random() < 0.5 ? 'felice' : null);
      }),
    [say, burst],
  );

  // Pausa: una frase gentile dopo 45 s, poi un pisolino dopo 2 minuti. Ogni gesto la sveglia.
  useEffect(() => {
    let idle = 0;
    let sleep = 0;
    const arm = () => {
      window.clearTimeout(idle);
      window.clearTimeout(sleep);
      idle = window.setTimeout(() => !document.hidden && say('ozio'), IDLE_MS);
      sleep = window.setTimeout(() => {
        setAsleep(true);
        say('sonno');
      }, SLEEP_MS);
    };
    const wake = () => {
      setAsleep(false);
      arm();
    };
    arm();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(idle);
      window.clearTimeout(sleep);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [say]);

  // Sguardo che segue il dito (o il mouse); da sola ogni tanto si guarda intorno
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    let wander = 0;
    const look = (x: number, y: number) => {
      const el = btn.current;
      if (!el) return;
      el.style.setProperty('--look-x', `${x.toFixed(1)}px`);
      el.style.setProperty('--look-y', `${y.toFixed(1)}px`);
    };
    const roam = () => {
      window.clearTimeout(wander);
      wander = window.setTimeout(() => {
        const a = Math.random() * Math.PI * 2;
        look(Math.cos(a) * 5, Math.sin(a) * 3);
        roam();
      }, 3000 + Math.random() * 3000);
    };
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = btn.current?.getBoundingClientRect();
        if (!r) return;
        const g = gazeOffset(e.clientX, e.clientY, r.left + r.width / 2, r.top + r.height * 0.42);
        look(g.x, g.y);
      });
      roam();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', onMove);
    roam();
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(wander);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
    };
  }, []);

  // Tocco, carezza e abbraccio
  const press = useRef<{ t: number; x: number; y: number; travel: number; petted: boolean; hug?: number } | null>(null);
  const hug = () => {
    setPose((p) => ({ kind: 'hug', n: p.n + 1 }));
    say('abbraccio', 'felice');
    burst(6);
  };
  const onDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    press.current = { t: performance.now(), x: e.clientX, y: e.clientY, travel: 0, petted: false };
    press.current.hug = window.setTimeout(() => {
      const p = press.current;
      if (p && classifyPress(performance.now() - p.t, p.travel) === 'hug') {
        p.petted = true; // gesto già usato: il rilascio non conta come tocco
        hug();
      }
    }, 700);
  };
  const onMovePress = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    p.travel += Math.hypot(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
    if (!p.petted && classifyPress(performance.now() - p.t, p.travel) === 'pet') {
      p.petted = true;
      say('carezza', 'innamorata');
      burst(9);
    }
  };
  const onUp = () => {
    const p = press.current;
    press.current = null;
    if (p?.hug) window.clearTimeout(p.hug);
    if (p && !p.petted && classifyPress(performance.now() - p.t, p.travel) === 'tap') {
      setPose((s) => ({ kind: 'jump', n: s.n + 1 }));
      say('coccola', 'felice');
      burst(4);
    }
  };

  const mood: Mood = snap.error ? 'triste' : snap.busy ? busyMood(snap.busy) : flash ?? (asleep ? 'dorme' : 'normale');

  return (
    <div className={`mascot-dock ${compact ? 'compact' : ''}`}>
      {bubble && (
        <div className="speech" role="status" key={bubble}>
          {bubble}
        </div>
      )}
      <button
        ref={btn}
        className={`mascot-btn ${pose.kind ?? ''}`}
        key={pose.n}
        onPointerDown={onDown}
        onPointerMove={onMovePress}
        onPointerUp={onUp}
        onPointerCancel={() => (press.current = null)}
        onClick={(e) => {
          // Tastiera e lettori di schermo (detail 0): il tocco col dito passa dai pointer qui sopra
          if (e.detail === 0) {
            setPose((st) => ({ kind: 'jump', n: st.n + 1 }));
            say('coccola', 'felice');
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={t('Coccola Takotta')}
      >
        <Takotta mood={mood} size={compact ? 76 : 132} tips={tips} />
        <span className="mascot-fx" aria-hidden="true">
          {fx.map((f) => (
            <i
              key={f.id}
              className={`fx-${f.kind}`}
              style={{ left: `${f.x}%`, width: f.size, height: f.size, animationDelay: `${f.delay}ms`, ['--dx' as string]: `${f.dx.toFixed(0)}px` } as CSSProperties}
            />
          ))}
        </span>
      </button>
    </div>
  );
}
