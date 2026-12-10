import { useState } from 'react';
import { import3mfArtifactsFromBuffer } from '../core/geometry/import';
import { parseGcodeSupportPaths } from '../core/geometry/gcode';
import { parseEmbeddedSlicerStatistics, parseSlicerStatistics, type EmbeddedSlicerStatistics, type SlicerStatisticsResult } from '../core/geometry/slicer-statistics';
import type { SupportArtifact } from '../core/geometry/support-artifact';
import { transformSupportArtifactToModel } from '../core/kinematics/support-removal';
import type { NeedleNoseTool } from '../core/kinematics/tool-access';
import type { Vec3 } from '../core/types';
import { supportRemovalInWorker } from '../core/geometry/engine';
import { t } from '../i18n';
import { SupportArtifactViewer } from './SupportArtifactViewer';

const GCODE_WARNING_LABELS: Record<string, () => string> = {
  'no-feature-tags': () => t('Il G-code non contiene marcatori di tipo o funzione.'),
  'no-explicit-support-tags': () => t('Nessun marcatore identifica esplicitamente supporti o interfacce.'),
  'no-support-extrusion-paths': () => t('Sono presenti marcatori supporto, ma non percorsi di estrusione riconosciuti.'),
  'volumetric-extrusion-not-converted': () => t('Estrusione volumetrica: la lunghezza del filamento non è convertibile con i dati disponibili.'),
  'firmware-retract-not-tracked': () => t('Retratta firmware G10/G11 non tracciata: i percorsi sono stati separati.'),
  'machine-coordinate-move-not-tracked': () => t('Movimento in coordinate macchina G53 non tracciato: il frame successivo non è verificabile.'),
  'work-coordinate-offset-not-tracked': () => t('Offset di lavoro G54–G59 non supportato: il frame delle coordinate non è verificabile.'),
  'arc-moves-not-expanded': () => t('Archi G2/G3 non ricostruiti: il percorso risulta incompleto.'),
  'curve-moves-not-expanded': () => t('Curve G5 non ricostruite: il percorso risulta incompleto.'),
  'flow-rate-not-tracked': () => t('Fattore di flusso M221 non valido: la quantità estrusa non è verificabile.'),
};

const STATISTICS_WARNING_LABELS: Record<string, () => string> = {
  'statistics-json-invalid': () => t('Il file JSON non è un rapporto statistiche slicer valido.'),
  'statistics-version-unsupported': () => t('Versione del rapporto statistiche non supportata.'),
  'statistics-units-unsupported': () => t('Unità del rapporto non supportate: servono mm, mm3 e g.'),
  'support-statistics-incomplete': () => t('Statistiche supporti incomplete: alcune quantità non sono disponibili.'),
};

type DiagnosticsResult =
  | {
      kind: '3mf';
      fileName: string;
      artifacts: SupportArtifact[];
      statistics: EmbeddedSlicerStatistics[];
    }
  | {
      kind: 'statistics';
      fileName: string;
      statistics: SlicerStatisticsResult;
    }
  | {
      kind: 'gcode';
      fileName: string;
      supports: number;
      interfaces: number;
      warnings: string[];
      complete: boolean;
    };

export function SupportImportDiagnostics({ tool }: { tool: NeedleNoseTool }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiagnosticsResult | null>(null);
  const [supportId, setSupportId] = useState('');
  const [gripX, setGripX] = useState('');
  const [gripY, setGripY] = useState('');
  const [gripZ, setGripZ] = useState('');
  const [gripDiameter, setGripDiameter] = useState('');
  const [approachX, setApproachX] = useState('');
  const [approachY, setApproachY] = useState('');
  const [approachZ, setApproachZ] = useState('');
  const [extractX, setExtractX] = useState('');
  const [extractY, setExtractY] = useState('');
  const [extractZ, setExtractZ] = useState('');
  const [extractDistance, setExtractDistance] = useState('');
  const [removalBusy, setRemovalBusy] = useState(false);
  const [removalResult, setRemovalResult] = useState<Awaited<ReturnType<typeof supportRemovalInWorker>> | null>(null);
  const [removalError, setRemovalError] = useState<string | null>(null);

  const updateArtifactRole = (id: string, role: SupportArtifact['role']) => {
    setResult((current) => current?.kind === '3mf'
      ? { ...current, artifacts: current.artifacts.map((artifact) => artifact.id === id ? { ...artifact, role } : artifact) }
      : current);
  };


  const resetGripInputs = () => {
    setGripX('');
    setGripY('');
    setGripZ('');
    setGripDiameter('');
  };

  const resetRemovalInputs = () => {
    resetGripInputs();
    setApproachX('');
    setApproachY('');
    setApproachZ('');
    setExtractX('');
    setExtractY('');
    setExtractZ('');
    setExtractDistance('');
  };

  const runRemovalCheck = async () => {
    if (result?.kind !== '3mf') return;
    setRemovalBusy(true);
    setRemovalError(null);
    setRemovalResult(null);
    try {
      const support = result.artifacts.find((artifact) => artifact.id === supportId && artifact.role === 'support');
      if (!support) throw new Error(t('Seleziona un supporto identificato.'));
      const gripFields = [gripX, gripY, gripZ, gripDiameter];
      if (gripFields.some((value) => value.trim() === '')) throw new Error(t('Inserisci coordinate locali e diametro misurato validi.'));
      const localGrip = gripFields.map(Number);
      if (localGrip.some((value, index) => !Number.isFinite(value) || (index === 3 && value <= 0))) {
        throw new Error(t('Inserisci coordinate locali e diametro misurato validi.'));
      }
      const rawApproach = [approachX, approachY, approachZ].map(Number);
      if ([approachX, approachY, approachZ].some((value) => value.trim() === '') || rawApproach.some((value) => !Number.isFinite(value))) {
        throw new Error(t('Inserisci una direzione di avvicinamento misurata.'));
      }
      const approachLength = Math.hypot(...rawApproach);
      if (approachLength < 1e-9) throw new Error(t('La direzione di avvicinamento non può essere nulla.'));
      const approach: Vec3 = [rawApproach[0] / approachLength, rawApproach[1] / approachLength, rawApproach[2] / approachLength];
      const distance = Number(extractDistance);
      if (extractDistance.trim() === '' || !Number.isFinite(distance) || distance <= 0) throw new Error(t('Inserisci una distanza di estrazione valida.'));
      const obstacleArtifacts = result.artifacts.filter((artifact) => artifact.role === 'obstacle');
      if (!obstacleArtifacts.length) throw new Error(t('Classifica almeno una mesh del modello come ostacolo.'));
      const obstacles = obstacleArtifacts.map((artifact) => {
        const transformed = transformSupportArtifactToModel(artifact);
        if (!transformed.ok) throw new Error(t('Una mesh ostacolo non può essere trasformata nel frame del modello.'));
        return transformed.mesh;
      });
      const extractionValues = [extractX, extractY, extractZ];
      const hasExtractionDirection = extractionValues.some((value) => value.trim() !== '');
      let extractionDirection: Vec3 | undefined;
      if (hasExtractionDirection) {
        if (extractionValues.some((value) => value.trim() === '')) throw new Error(t('Completa tutte e tre le componenti della direzione di estrazione.'));
        const raw = extractionValues.map(Number);
        if (raw.some((value) => !Number.isFinite(value))) throw new Error(t('La direzione di estrazione non è valida.'));
        const length = Math.hypot(...raw);
        if (length < 1e-9) throw new Error(t('La direzione di estrazione non può essere nulla.'));
        extractionDirection = [raw[0] / length, raw[1] / length, raw[2] / length];
      }
      const checkedSupport: SupportArtifact = {
        ...support,
        grip: { position: [localGrip[0], localGrip[1], localGrip[2]], diameterMm: localGrip[3] },
      };
      const checked = await supportRemovalInWorker({
        support: checkedSupport,
        obstacles,
        approach,
        extractionDistanceMm: distance,
        extractionDirection,
        targetToleranceMm: 0.25,
        tool,
        clearanceMm: 0.3,
        maxSamples: 128,
        accessMaxSamples: 128,
        maxTargetTriangles: 200000,
        maxTriangleQueries: 200000,
      });
      setRemovalResult(checked);
    } catch (cause) {
      setRemovalError(cause instanceof Error ? cause.message : t('Verifica di rimozione non riuscita.'));
    } finally {
      setRemovalBusy(false);
    }
  };

  const readFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    setRemovalResult(null);
    setRemovalError(null);
    setSupportId('');
    resetRemovalInputs();
    try {
      const name = file.name.toLowerCase();
      if (name.endsWith('.3mf')) {
        const buffer = await file.arrayBuffer();
        const artifacts = import3mfArtifactsFromBuffer(buffer);
        const statistics = parseEmbeddedSlicerStatistics(new Uint8Array(buffer));
        setResult({
          kind: '3mf',
          fileName: file.name,
          artifacts,
          statistics,
        });
      } else if (name.endsWith('.json')) {
        const statistics = parseSlicerStatistics(await file.text());
        setResult({ kind: 'statistics', fileName: file.name, statistics });
      } else if (/\.(gcode|gco|g)$/i.test(name)) {
        const parsed = parseGcodeSupportPaths(await file.text());
        setResult({
          kind: 'gcode',
          fileName: file.name,
          supports: parsed.paths.filter((path) => path.role === 'support').length,
          interfaces: parsed.paths.filter((path) => path.role === 'interface').length,
          warnings: parsed.warnings,
          complete: parsed.complete,
        });
      } else {
        throw new Error(t('Formato non supportato: scegli un file 3MF o G-code.'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Impossibile leggere il file.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="material-note support-import">
      <summary><strong>{t('Analisi post-slicing')}</strong></summary>
      <p className="small muted">
        {t('Importa 3MF, G-code o JSON statistiche dello slicer per verificare quali dati sui supporti sono disponibili.')}
      </p>
      <label className="small">
        {t('File 3MF, G-code o JSON statistiche')}
        <input
          type="file"
          accept=".3mf,.gcode,.gco,.g,.json"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void readFile(file);
          }}
        />
      </label>
      {busy && <p className="small muted">{t('Analisi del file in corso…')}</p>}
      {error && <p className="small warn">{error}</p>}
      {result?.kind === '3mf' && (
        <div className="support-import-result">
          <p><strong>{t('3MF: {file}', { file: result.fileName })}</strong></p>
          <p className="small">
            {t('{total} mesh · {supports} supporti · {interfaces} interfacce · {unknown} non classificati', {
              total: result.artifacts.length,
              supports: result.artifacts.filter((artifact) => artifact.role === 'support').length,
              interfaces: result.artifacts.filter((artifact) => artifact.role === 'interface').length,
              unknown: result.artifacts.filter((artifact) => artifact.role === 'unknown').length,
            })}
          </p>
          {result.artifacts.some((artifact) => artifact.role === 'support') && (
            <p className="small muted">
              {t('{withGrip} supporti con punto e diametro di presa misurati · {withoutGrip} senza misure di presa', {
                withGrip: result.artifacts.filter((artifact) => artifact.role === 'support' && !!artifact.grip?.diameterMm && !!artifact.grip.position).length,
                withoutGrip: result.artifacts.filter((artifact) => artifact.role === 'support' && !(artifact.grip?.diameterMm && artifact.grip.position)).length,
              })}
            </p>
          )}
          <p className="small muted">
            {t('Puoi classificare manualmente gli oggetti senza metadati. Non vengono usate euristiche e la scelta vale solo per questa analisi.')}
          </p>
          <div className="support-import-artifacts">
            {result.artifacts.map((artifact) => (
              <label className="support-import-artifact small" key={artifact.id}>
                <span title={artifact.id}>{artifact.id}</span>
                <select
                  aria-label={t('Ruolo per {id}', { id: artifact.id })}
                  value={artifact.role}
                  onChange={(event) => updateArtifactRole(artifact.id, event.currentTarget.value as SupportArtifact['role'])}
                >
                  <option value="unknown">{t('Non classificato')}</option>
                  <option value="support">{t('Supporto')}</option>
                  <option value="interface">{t('Interfaccia')}</option>
                  <option value="obstacle">{t('Modello/ostacolo')}</option>
                </select>
              </label>
            ))}
          </div>
          {!result.artifacts.some((artifact) => artifact.role === 'support') && (
            <p className="small muted">{t('Nessun supporto identificato: assegna manualmente il ruolo solo agli oggetti che sai essere supporti.')}</p>
          )}

          <div className="support-removal-check">
            <strong className="small">{t('Pre-screen geometrico con pinza a becco')}</strong>
            <p className="small muted">{t('Il controllo richiede dati misurati: punto e diametro locali sul supporto, direzione di accesso e distanza di estrazione. Non simula forza, attrito o distacco iniziale.')}</p>
            <label className="small">
              {t('Supporto da verificare')}
              <select value={supportId} onChange={(event) => { setSupportId(event.currentTarget.value); resetGripInputs(); setRemovalResult(null); setRemovalError(null); }}>
                <option value="">{t('Scegli un supporto')}</option>
                {result.artifacts.filter((artifact) => artifact.role === 'support').map((artifact) => (
                  <option key={artifact.id} value={artifact.id}>{artifact.id}</option>
                ))}
              </select>
            </label>
            <p className="small muted">{t('Tocca la superficie del supporto nella vista 3D per impostare il punto di presa; puoi ancora correggere le coordinate qui sotto.')}</p>
            <SupportArtifactViewer
              artifacts={result.artifacts}
              supportId={supportId}
              onPick={(point) => {
                setGripX(point[0].toFixed(3));
                setGripY(point[1].toFixed(3));
                setGripZ(point[2].toFixed(3));
                setRemovalResult(null);
                setRemovalError(null);
              }}
            />
            <div className="support-artifact-legend" aria-label={t('Pre-screen geometrico con pinza a becco')}>
              <span><i className="support-legend-dot support-legend-support" />{t('Supporto')}</span>
              <span><i className="support-legend-dot support-legend-obstacle" />{t('Modello/ostacolo')}</span>
              <span><i className="support-legend-dot support-legend-interface" />{t('Interfaccia')}</span>
              <span><i className="support-legend-dot support-legend-unknown" />{t('Non classificato')}</span>
            </div>
            <div className="support-import-artifact">
              <label className="small">{t('Punto di presa locale X (mm)')}<input type="number" step="any" value={gripX} onChange={(event) => setGripX(event.currentTarget.value)} /></label>
              <label className="small">{t('Punto di presa locale Y (mm)')}<input type="number" step="any" value={gripY} onChange={(event) => setGripY(event.currentTarget.value)} /></label>
              <label className="small">{t('Punto di presa locale Z (mm)')}<input type="number" step="any" value={gripZ} onChange={(event) => setGripZ(event.currentTarget.value)} /></label>
              <label className="small">{t('Diametro misurato al punto di presa (mm)')}<input type="number" min="0.01" step="any" value={gripDiameter} onChange={(event) => setGripDiameter(event.currentTarget.value)} /></label>
            </div>
            <p className="small">{t('Direzione di avvicinamento della pinza (componenti X, Y, Z)')}</p>
            <div className="support-import-artifact">
              <input aria-label={t('Avvicinamento X')} type="number" step="any" placeholder="X" value={approachX} onChange={(event) => setApproachX(event.currentTarget.value)} />
              <input aria-label={t('Avvicinamento Y')} type="number" step="any" placeholder="Y" value={approachY} onChange={(event) => setApproachY(event.currentTarget.value)} />
              <input aria-label={t('Avvicinamento Z')} type="number" step="any" placeholder="Z" value={approachZ} onChange={(event) => setApproachZ(event.currentTarget.value)} />
            </div>
            <label className="small">{t('Distanza di estrazione (mm)')}<input type="number" min="0.01" step="any" value={extractDistance} onChange={(event) => setExtractDistance(event.currentTarget.value)} /></label>
            <p className="small">{t('Direzione di estrazione (opzionale: se vuota usa il verso opposto all’avvicinamento)')}</p>
            <div className="support-import-artifact">
              <input aria-label={t('Estrazione X')} type="number" step="any" placeholder="X" value={extractX} onChange={(event) => setExtractX(event.currentTarget.value)} />
              <input aria-label={t('Estrazione Y')} type="number" step="any" placeholder="Y" value={extractY} onChange={(event) => setExtractY(event.currentTarget.value)} />
              <input aria-label={t('Estrazione Z')} type="number" step="any" placeholder="Z" value={extractZ} onChange={(event) => setExtractZ(event.currentTarget.value)} />
            </div>
            <button className="btn" type="button" disabled={removalBusy || busy || !result.artifacts.some((artifact) => artifact.role === 'support')} onClick={() => void runRemovalCheck()}>
              {removalBusy ? t('Verifica geometrica in corso…') : t('Verifica accesso e traiettoria')}
            </button>
            {removalError && <p className="small warn">{removalError}</p>}
            {removalResult && (
              <div className="support-import-result">
                <p><strong>{t('Esito: {status}', { status: removalResult.status })}</strong></p>
                {'reason' in removalResult && <p className="small">{removalResult.reason}</p>}
                {'stage' in removalResult && <p className="small muted">{t('Fase: {stage}', { stage: removalResult.stage })}</p>}
                {'note' in removalResult && <p className="small muted">{removalResult.note}</p>}
                <p className="small muted">{t('Un candidato geometrico non certifica la rimovibilità fisica: presa, forza, attrito, rottura iniziale e manovre rotazionali restano da verificare.')}</p>
              </div>
            )}
          </div>
          <div className="support-import-statistics">
            <strong className="small">{t('Statistiche incorporate nel 3MF')}</strong>
            {result.statistics.length === 0 && (
              <p className="small muted">{t('Questo 3MF non contiene rapporti statistiche riconosciuti. Puoi esportare anche il file statistics.json dallo slicer.')}</p>
            )}
            {result.statistics.map(({ path, statistics }) => (
              <div key={path}>
                <p className="small muted">{path}{statistics.generator ? ' · ' + statistics.generator : ''}</p>
                <p className="small">
                  {t('Volume supporti: {volume} mm³ · peso: {weight} g', {
                    volume: statistics.totalSupportVolumeMm3 === null ? '—' : statistics.totalSupportVolumeMm3.toFixed(3),
                    weight: statistics.totalSupportWeightG === null ? '—' : statistics.totalSupportWeightG.toFixed(4),
                  })}
                </p>
                {statistics.objects.length > 0 && (
                  <ul className="small">
                    {statistics.objects.map((object) => (
                      <li key={object.name + ':' + object.instance}>
                        {object.name} #{object.instance}: {object.supportVolumeMm3 === null ? '—' : object.supportVolumeMm3.toFixed(3)} mm³ · {object.supportWeightG === null ? '—' : object.supportWeightG.toFixed(4)} g
                      </li>
                    ))}
                  </ul>
                )}
                {statistics.warnings.length > 0 && (
                  <ul className="small warn">
                    {statistics.warnings.map((warning) => <li key={warning}>{STATISTICS_WARNING_LABELS[warning]?.() ?? warning}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {result?.kind === 'statistics' && (
        <div className="support-import-result">
          <p><strong>{t('Statistiche: {file}', { file: result.fileName })}</strong></p>
          {result.statistics.generator && <p className="small muted">{result.statistics.generator} · {t('versione {version}', { version: result.statistics.version ?? '?' })}</p>}
          <p className="small">
            {t('Volume supporti: {volume} mm³ · peso: {weight} g', {
              volume: result.statistics.totalSupportVolumeMm3 === null ? '—' : result.statistics.totalSupportVolumeMm3.toFixed(3),
              weight: result.statistics.totalSupportWeightG === null ? '—' : result.statistics.totalSupportWeightG.toFixed(4),
            })}
          </p>
          {result.statistics.objects.length > 0 && (
            <ul className="small">
              {result.statistics.objects.map((object) => (
                <li key={object.name + ':' + object.instance}>
                  {object.name} #{object.instance}: {object.supportVolumeMm3 === null ? '—' : object.supportVolumeMm3.toFixed(3)} mm³ · {object.supportWeightG === null ? '—' : object.supportWeightG.toFixed(4)} g
                </li>
              ))}
            </ul>
          )}
          {result.statistics.warnings.length > 0 && (
            <ul className="small warn">
              {result.statistics.warnings.map((warning) => <li key={warning}>{STATISTICS_WARNING_LABELS[warning]?.() ?? warning}</li>)}
            </ul>
          )}
          <p className="small muted">
            {t('Queste sono quantità aggregate: non indicano posizione, forma o traiettoria di estrazione dei supporti.')}
          </p>
        </div>
      )}
      {result?.kind === 'gcode' && (
        <div className="support-import-result">
          <p><strong>{t('G-code: {file}', { file: result.fileName })}</strong></p>
          <p className="small">
            {t('{supports} percorsi supporto · {interfaces} percorsi interfaccia', {
              supports: result.supports,
              interfaces: result.interfaces,
            })}
          </p>
          <p className="small muted">
            {t('Le coordinate sono nel frame macchina, non ancora trasformate nel frame del modello; i percorsi non sono mesh.')}
          </p>
          {!result.complete && (
            <p className="small muted">{t('Analisi parziale: alcuni dati o comandi non sono supportati.')}</p>
          )}
          {result.warnings.length > 0 && (
            <ul className="small">
              {result.warnings.map((warning) => <li key={warning}>{GCODE_WARNING_LABELS[warning]?.() ?? warning}</li>)}
            </ul>
          )}
        </div>
      )}
      {result && (
        <p className="small muted">
          {t('Questa diagnostica non esegue ancora il test di accesso e rimozione: servono geometria ostacolo e dati di presa attendibili.')}
        </p>
      )}
    </details>
  );
}
