import { strFromU8, unzipSync } from 'fflate';

export interface SlicerObjectSupportStatistics {
  name: string;
  instance: number;
  supportVolumeMm3: number | null;
  supportWeightG: number | null;
}

export interface SlicerStatisticsResult {
  status: 'parsed' | 'partial' | 'unsupported' | 'invalid';
  generator?: string;
  version?: number;
  totalSupportVolumeMm3: number | null;
  totalSupportWeightG: number | null;
  objects: SlicerObjectSupportStatistics[];
  warnings: string[];
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonNegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Legge il formato versionato statistics.json di OrcaSlicer e derivati compatibili.
 *  Le statistiche sono solo quantità aggregate: non forniscono geometria né posizione dei supporti.
 */
export function parseSlicerStatistics(input: string | unknown): SlicerStatisticsResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input) as unknown;
    } catch {
      return {
        status: 'invalid',
        totalSupportVolumeMm3: null,
        totalSupportWeightG: null,
        objects: [],
        warnings: ['statistics-json-invalid'],
      };
    }
  }

  const root = record(data);
  if (!root) {
    return {
      status: 'invalid',
      totalSupportVolumeMm3: null,
      totalSupportWeightG: null,
      objects: [],
      warnings: ['statistics-json-invalid'],
    };
  }

  const version = typeof root.version === 'number' && Number.isInteger(root.version) ? root.version : undefined;
  const generator = typeof root.generator === 'string' ? root.generator : undefined;
  if (version !== 1) {
    return {
      status: 'unsupported',
      generator,
      version,
      totalSupportVolumeMm3: null,
      totalSupportWeightG: null,
      objects: [],
      warnings: ['statistics-version-unsupported'],
    };
  }

  const units = record(root.units);
  if (units?.length !== 'mm' || units.volume !== 'mm3' || units.weight !== 'g') {
    return {
      status: 'unsupported',
      generator,
      version,
      totalSupportVolumeMm3: null,
      totalSupportWeightG: null,
      objects: [],
      warnings: ['statistics-units-unsupported'],
    };
  }

  const summary = record(root.summary);
  if (!summary) {
    return {
      status: 'invalid',
      generator,
      version,
      totalSupportVolumeMm3: null,
      totalSupportWeightG: null,
      objects: [],
      warnings: ['support-statistics-incomplete'],
    };
  }

  const warnings: string[] = [];
  const filaments = Array.isArray(summary.filaments) ? summary.filaments : [];
  const supportRows = filaments.map((item) => record(record(item)?.support));
  const volumes = supportRows.map((row) => nonNegative(row?.volume));
  const weights = supportRows.map((row) => nonNegative(row?.weight));
  const volumeSum = volumes.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const weightSum = weights.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const totalSupportVolumeMm3 = supportRows.length && volumes.every((value) => value !== null) && Number.isFinite(volumeSum)
    ? volumeSum
    : null;
  const totalSupportWeightG = supportRows.length && weights.every((value) => value !== null) && Number.isFinite(weightSum)
    ? weightSum
    : null;

  const objectsRaw = Array.isArray(root.objects) ? root.objects : [];
  const objects = objectsRaw.flatMap((item): SlicerObjectSupportStatistics[] => {
    const row = record(item);
    if (!row || typeof row.name !== 'string' || typeof row.instance !== 'number' ||
        !Number.isInteger(row.instance) || row.instance < 0) return [];
    return [{
      name: row.name,
      instance: row.instance,
      supportVolumeMm3: nonNegative(row.support_volume),
      supportWeightG: nonNegative(row.support_weight),
    }];
  });

  if (totalSupportVolumeMm3 === null || totalSupportWeightG === null || !objects.length || objectsRaw.length !== objects.length ||
      objects.some((object) => object.supportVolumeMm3 === null || object.supportWeightG === null)) {
    warnings.push('support-statistics-incomplete');
  }

  return {
    status: warnings.length ? 'partial' : 'parsed',
    generator,
    version,
    totalSupportVolumeMm3,
    totalSupportWeightG,
    objects,
    warnings,
  };
}


export interface EmbeddedSlicerStatistics {
  path: string;
  statistics: SlicerStatisticsResult;
}

/** Estrae i rapporti statistics.json incorporati nei 3MF sliced OrcaSlicer-compatibili. */
export function parseEmbeddedSlicerStatistics(zipBytes: Uint8Array): EmbeddedSlicerStatistics[] {
  try {
    const files = unzipSync(zipBytes);
    return Object.entries(files)
      .filter(([path]) => /^Metadata\/plate_\d+\.statistics\.json$/i.test(path))
      .map(([path, bytes]) => ({
        path,
        statistics: parseSlicerStatistics(strFromU8(bytes)),
      }));
  } catch {
    return [];
  }
}
