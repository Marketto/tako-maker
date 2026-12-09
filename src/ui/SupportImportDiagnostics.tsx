import { useState } from 'react';
import { import3mfArtifacts } from '../core/geometry/import';
import { parseGcodeSupportPaths } from '../core/geometry/gcode';
import type { SupportArtifact } from '../core/geometry/support-artifact';
import { t } from '../i18n';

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

type DiagnosticsResult =
  | {
      kind: '3mf';
      fileName: string;
      artifacts: SupportArtifact[];
    }
  | {
      kind: 'gcode';
      fileName: string;
      supports: number;
      interfaces: number;
      warnings: string[];
      complete: boolean;
    };

export function SupportImportDiagnostics() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiagnosticsResult | null>(null);

  const updateArtifactRole = (id: string, role: SupportArtifact['role']) => {
    setResult((current) => current?.kind === '3mf'
      ? { ...current, artifacts: current.artifacts.map((artifact) => artifact.id === id ? { ...artifact, role } : artifact) }
      : current);
  };

  const readFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const name = file.name.toLowerCase();
      if (name.endsWith('.3mf')) {
        const artifacts = await import3mfArtifacts(file);
        setResult({
          kind: '3mf',
          fileName: file.name,
          artifacts,
        });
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
        {t('Importa il 3MF o il G-code esportato dallo slicer per verificare quali dati sui supporti sono disponibili.')}
      </p>
      <label className="small">
        {t('File 3MF o G-code')}
        <input
          type="file"
          accept=".3mf,.gcode,.gco,.g"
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
