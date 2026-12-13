import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ProjectSession } from '../app/session';
import { loadProject, printerOf, useStore } from '../app/store';
import { bedOf } from '../core/analysis/estimate';
import { Viewer3D } from './Viewer3D';
import { ChatPanel } from './ChatPanel';
import { PrintPanel } from './PrintPanel';
import { AssemblyPanel } from './AssemblyPanel';
import { BudgetBadge } from './Settings';
import { MusicButton } from './MusicButton';
import { MascotDock } from './mascot/MascotDock';
import { PartColorChooser } from './PartColors';
import { buildChain } from '../core/kinematics/chain';
import { motionProgram } from '../core/kinematics/animation';
import { animatedGlb } from '../core/export/glb';
import { downloadBlob } from '../app/download';
import { fmtNum, t } from '../i18n';
import { plateKeepFree } from '../core/plate';
import { SeaBackdrop, SeaIconButton, SeaMessage, SeaPebble } from './sea/controls';
import { Icon } from './Icon';
import { overallSize } from '../core/analysis/size';

type Tab = 'chat' | 'print' | 'assembly';

export function Workspace({ projectId, onBack, onSettings }: { projectId: string; onBack: () => void; onSettings: () => void }) {
  const [session, setSession] = useState<ProjectSession | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let opened: ProjectSession | null = null;
    void loadProject(projectId).then(async (p) => {
      if (!p) return setFailed(true);
      const s = await ProjectSession.open(p);
      opened = s;
      if (alive) setSession(s);
      else s.dispose();
    });
    return () => {
      alive = false;
      opened?.dispose();
    };
  }, [projectId]);
  if (failed) return <SeaMessage>{t('Progetto non trovato.')} <button className="link" onClick={onBack}>{t('Torna indietro')}</button></SeaMessage>;
  if (!session) return <SeaMessage><span className="spinner" /> {t('Carico il progetto…')}</SeaMessage>;
  return <WorkspaceInner session={session} onBack={onBack} onSettings={onSettings} />;
}

function WorkspaceInner({ session, onBack, onSettings }: { session: ProjectSession; onBack: () => void; onSettings: () => void }) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const { setup, settings } = useStore();
  const [tab, setTab] = useState<Tab>('chat');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [colorOf, setColorOf] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [showSize, setShowSize] = useState(false);
  const finished = useMemo(() => overallSize(snap.parts), [snap.parts]);
  const printer = printerOf(setup!);
  const bed = bedOf(setup!, printer);
  // La zona della torre si mostra quando l'anteprima coincide con il piatto (stampa multicolore unica).
  const keepFree = snap.project.design.printPlan.strategy === 'multicolor' ? plateKeepFree(snap.project.design, setup!, printer) : null;

  const colors = useMemo(() => {
    const byId = new Map(setup!.filaments.map((f) => [f.id, f.hex]));
    return Object.fromEntries(snap.project.design.parts.map((p) => [p.id, byId.get(p.filamentId ?? '') ?? '#c9c4b8']));
  }, [snap.project.design, setup]);

  const tips = useMemo(() => setup!.filaments.map((f) => f.hex), [setup]);
  const compact = useMediaQuery('(max-width: 760px)');
  const hasAssembly = (snap.assembly?.steps.length ?? 0) > 1;
  useEffect(() => {
    if (step >= (snap.assembly?.steps.length ?? 0)) setStep(0);
  }, [snap.assembly, step]);
  useEffect(() => {
    if (tab === 'assembly' && hasAssembly) {
      setStep(0);
      setPlaying(true);
    } else setPlaying(false);
  }, [tab, hasAssembly]);

  const assemblyView = tab === 'assembly' && snap.assembly ? { steps: snap.assembly.steps, step } : null;
  // Movimenti delle parti mobili: programma dell'animazione dal controllo dei movimenti.
  const motion = useMemo(() => {
    const program = motionProgram(snap.motion);
    return program ? { chain: buildChain(snap.project.design, snap.touching), program } : null;
  }, [snap.motion, snap.project.design, snap.touching]);
  // Animazione 3D da scaricare: tutti i movimenti insieme, poi uno per ogni parte mobile.
  const downloadMotion = () => {
    if (!motion || !snap.motion) return;
    const d = snap.project.design;
    const clips = [{ name: t('Tutti i movimenti'), program: motion.program }];
    for (const id of motion.program.joints) {
      const j = d.joints.find((x) => x.id === id);
      const program = motionProgram(snap.motion, [id]);
      if (j && program) clips.push({ name: t('Movimento di {part}', { part: d.parts.find((p) => p.id === j.partB)?.name ?? j.partB }), program });
    }
    const glb = animatedGlb(snap.parts.map((p) => ({ id: p.id, name: p.name, mesh: p.mesh, color: colors[p.id] ?? '#c9c4b8' })), motion.chain, clips, d.name || snap.project.name);
    const slug = (d.name || snap.project.name || 'modello').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'modello';
    downloadBlob(new Blob([glb.buffer as ArrayBuffer], { type: 'model/gltf-binary' }), `${slug}-animazione.glb`);
  };
  const pendingQuestions = snap.questions.length;

  return (
    <div className="workspace sea">
      <SeaBackdrop />
      <header className="topbar">
        <SeaIconButton shell="dollar" small onClick={onBack} aria-label={t('Torna ai modelli')}><Icon name="back" size={20} /></SeaIconButton>
        <div className="title" title={snap.project.design.name}>{snap.project.design.name}</div>
        <div className="row gap">
          <BudgetBadge usage={snap.project.usage} />
          <MusicButton sea small />
          <SeaIconButton shell="dollar" small disabled={!snap.project.undo.length || !!snap.busy} onClick={() => session.undo()} aria-label={t('Annulla ultima modifica')} title={t('Annulla')}><Icon name="undo" size={20} /></SeaIconButton>
          <SeaIconButton shell="dollar" small onClick={onSettings} aria-label={t('Impostazioni')}><Icon name="settings" size={20} /></SeaIconButton>
        </div>
      </header>

      <div className="ws-body">
        <div className="ws-viewer">
          <Viewer3D parts={snap.parts} colors={colors} bed={bed} assembly={assemblyView} keepFree={keepFree} motion={moving && !assemblyView ? motion : null} showSize={showSize && !assemblyView} />
          {(finished || motion) && !assemblyView && (
            /* Una riga sola: movimenti a sinistra, misure a destra (sul telefono i movimenti sono solo icone). */
            <div className="view-tools">
              {motion && (
                <>
                  <button className={`motion-play ${moving ? 'on' : ''}`} onClick={() => setMoving(!moving)} aria-pressed={moving} aria-label={moving ? t('Ferma i movimenti') : t('Mostra i movimenti delle parti mobili')}>
                    <Icon name={moving ? 'pause' : 'play'} size={18} /> <span className="tool-text">{moving ? t('Ferma') : t('Muovi')}</span>
                  </button>
                  <button className="motion-play" onClick={downloadMotion} aria-label={t('Scarica l’animazione 3D (.glb), da aprire in un visualizzatore 3D')} title={t('Scarica l’animazione 3D (.glb), da aprire in un visualizzatore 3D')}>
                    <Icon name="download" size={18} /> <span className="tool-text">3D</span>
                  </button>
                </>
              )}
              {finished && (
                <button
                  className={`size-badge ${showSize ? 'on' : ''}`}
                  onClick={() => setShowSize(!showSize)}
                  aria-pressed={showSize}
                  aria-label={t('Misure dell’oggetto finito: larghezza {w} mm, profondità {d} mm, altezza {h} mm. Tocca per mostrarle sul modello.', { w: fmtNum(finished.size[0], 1, 0), d: fmtNum(finished.size[1], 1, 0), h: fmtNum(finished.size[2], 1, 0) })}
                  title={t('Larghezza × profondità × altezza dell’oggetto finito')}
                >
                  <Icon name="ruler" size={18} />
                  <span>{t('{w} × {d} × {h} mm', { w: fmtNum(finished.size[0], 0, 0), d: fmtNum(finished.size[1], 0, 0), h: fmtNum(finished.size[2], 0, 0) })}</span>
                </button>
              )}
            </div>
          )}
          {!snap.parts.length && <div className="viewer-hint">{t('L’anteprima 3D comparirà qui')}</div>}
          {colorOf && <PartColorChooser session={session} snap={snap} setup={setup!} printer={printer} partId={colorOf} onClose={() => setColorOf(null)} />}
          {settings.mascotOn && <MascotDock snap={snap} tips={tips} compact={compact} />}
          {snap.parts.length > 0 && (
            <div className="viewer-legend">
              {snap.parts.map((p) => (
                <button key={p.id} className={colorOf === p.id ? 'on' : ''} onClick={() => setColorOf(colorOf === p.id ? null : p.id)} aria-label={t('Cambia il colore di {name}', { name: p.name })}>
                  <span className="dot" style={{ background: colors[p.id] }} />
                  {p.name}
                </button>
              ))}
              {keepFree && <span><span className="dot tower" />{t('Torre di spurgo')}</span>}
            </div>
          )}
        </div>

        <aside className="ws-panel" data-tab={tab}>
          <nav className="tabs" role="tablist">
            <SeaPebble role="tab" aria-selected={tab === 'chat'} on={tab === 'chat'} onClick={() => setTab('chat')}>
              {t('Assistente')}{pendingQuestions > 0 && tab !== 'chat' && <span className="pill">{pendingQuestions}</span>}
            </SeaPebble>
            <SeaPebble role="tab" aria-selected={tab === 'print'} on={tab === 'print'} onClick={() => setTab('print')}>{t('Stampa')}</SeaPebble>
            <SeaPebble role="tab" aria-selected={tab === 'assembly'} on={tab === 'assembly'} onClick={() => setTab('assembly')} disabled={!hasAssembly} title={hasAssembly ? '' : t('Disponibile con parti separate')}>
              {t('Montaggio')}
            </SeaPebble>
          </nav>
          <div className="tab-body">
            {tab === 'chat' && <ChatPanel session={session} snap={snap} />}
            {tab === 'print' && <PrintPanel session={session} snap={snap} />}
            {tab === 'assembly' && <AssemblyPanel snap={snap} step={step} setStep={setStep} playing={playing} setPlaying={setPlaying} />}
          </div>
        </aside>
      </div>
    </div>
  );
}

function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}
