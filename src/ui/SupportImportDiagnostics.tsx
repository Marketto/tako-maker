import { useState } from 'react';
import { import3mfArtifacts } from '../core/geometry/import';
import { parseGcodeSupportPaths } from '../core/geometry/gcode';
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
      total: number;
      supports: string[];
      supportsWithGrip: number;
      supportsWithoutGrip: number;
      interfaces: number;
      unknown: number;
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
          total: artifacts.length,
          supports: artifacts.filter((artifact) => artifact.role === 'support').map((artifact) => artifact.id),
          supportsWithGrip: artifacts.filter((artifact) => artifact.role === 'support' && !!artifact.grip?.diameterMm && !!artifact.grip.position).length,
          supportsWithoutGrip: artifacts.filter((artifact) => artifact.role === 'support' && !(artifact.grip?.diameterMm && artifact.grip.position)).length,
          interfaces: artifacts.filter((artifact) => artifact.role === 'interface').length,
          unknown: artifacts.filter((artifact) => artifact.role === 'unknown').length,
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
            {t('{total} mesh · {supports} supporti identificati · {interfaces} interfacce · {unknown} sconosciuti', {
              total: result.total,
              supports: result.supports.length,
              interfaces: result.interfaces,
              unknown: result.unknown,
            })}
          </p>
          {result.supports.length > 0 && (
            <p className="small muted">
              {t('{withGrip} supporti con punto e diametro di presa misurati · {withoutGrip} senza misure di presa', {
                withGrip: result.supportsWithGrip,
                withoutGrip: result.supportsWithoutGrip,
              })}
            </p>
          )}
          {result.supports.length > 0 && (
            <ul className="small">
              {result.supports.slice(0, 8).map((id) => <li key={id}>{id}</li>)}
            </ul>
          )}
          {result.supports.length === 0 && (
            <p className="small muted">{t('Nessun supporto identificato: senza metadati espliciti gli oggetti restano sconosciuti.')}</p>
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
