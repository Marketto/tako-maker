import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseEmbeddedSlicerStatistics, parseSlicerStatistics } from '../src/core/geometry/slicer-statistics';

const sample = {
  version: 1,
  generator: 'OrcaSlicer 2.5.0',
  units: { time: 's', length: 'mm', volume: 'mm3', weight: 'g' },
  summary: {
    filaments: [
      { id: 1, support: { volume: 12.5, weight: 0.0125 } },
      { id: 2, support: { volume: 3.5, weight: 0.0035 } },
    ],
  },
  objects: [
    { name: 'Housing', instance: 0, support_volume: 10, support_weight: 0.01 },
    { name: 'Wheel', instance: 1, support_volume: 6, support_weight: 0.006 },
  ],
};

describe('statistiche supporti post-slicing', () => {
  it('legge quantità aggregate e per oggetto con unità esplicite', () => {
    const result = parseSlicerStatistics(sample);
    expect(result).toMatchObject({
      status: 'parsed',
      generator: 'OrcaSlicer 2.5.0',
      version: 1,
      totalSupportVolumeMm3: 16,
      totalSupportWeightG: 0.016,
      objects: [
        { name: 'Housing', instance: 0, supportVolumeMm3: 10, supportWeightG: 0.01 },
        { name: 'Wheel', instance: 1, supportVolumeMm3: 6, supportWeightG: 0.006 },
      ],
      warnings: [],
    });
  });

  it('accetta JSON testuale e rifiuta input non JSON', () => {
    expect(parseSlicerStatistics(JSON.stringify(sample)).status).toBe('parsed');
    expect(parseSlicerStatistics('{broken').warnings).toContain('statistics-json-invalid');
  });

  it('non interpreta versioni o unità sconosciute come millimetri', () => {
    expect(parseSlicerStatistics({ ...sample, version: 2 }).status).toBe('unsupported');
    expect(parseSlicerStatistics({
      ...sample,
      units: { ...sample.units, length: 'inch' },
    }).warnings).toContain('statistics-units-unsupported');
  });

  it('restituisce parziale quando mancano dati supporto, senza inventare zeri', () => {
    const incomplete = {
      ...sample,
      summary: { filaments: [{ id: 1, support: { volume: 4 } }] },
      objects: [{ name: 'Housing', instance: 0, support_volume: 4 }],
    };
    const result = parseSlicerStatistics(incomplete);
    expect(result.status).toBe('partial');
    expect(result.totalSupportVolumeMm3).toBe(4);
    expect(result.totalSupportWeightG).toBeNull();
    expect(result.objects[0].supportWeightG).toBeNull();
    expect(result.warnings).toContain('support-statistics-incomplete');
  });

  it('non restituisce somme infinite e segnala righe oggetto malformate', () => {
    const overflow = parseSlicerStatistics({
      ...sample,
      summary: { filaments: [{ support: { volume: 1e308, weight: 1 } }, { support: { volume: 1e308, weight: 1 } }] },
      objects: [{ name: 'Housing', instance: 0, support_volume: 1, support_weight: 1 }, null],
    });
    expect(overflow.status).toBe('partial');
    expect(overflow.totalSupportVolumeMm3).toBeNull();
    expect(overflow.warnings).toContain('support-statistics-incomplete');
  });

  it('estrae i rapporti statistics.json incorporati nei 3MF sliced', () => {
    const archive = zipSync({
      'Metadata/plate_1.statistics.json': strToU8(JSON.stringify(sample)),
      'Metadata/other.json': strToU8('{}'),
      '3D/3dmodel.model': strToU8('<model />'),
    });
    const embedded = parseEmbeddedSlicerStatistics(archive);
    expect(embedded).toHaveLength(1);
    expect(embedded[0].path).toBe('Metadata/plate_1.statistics.json');
    expect(embedded[0].statistics.totalSupportVolumeMm3).toBe(16);
  });

  it('ignora archivi non ZIP o senza statistiche riconosciute', () => {
    expect(parseEmbeddedSlicerStatistics(new Uint8Array([1, 2, 3]))).toEqual([]);
    expect(parseEmbeddedSlicerStatistics(zipSync({ 'Metadata/other.json': strToU8('{}') }))).toEqual([]);
  });

  it('non accetta numeri negativi o non finiti', () => {
    const result = parseSlicerStatistics({
      ...sample,
      summary: { filaments: [{ support: { volume: -1, weight: Infinity } }] },
    });
    expect(result.status).toBe('partial');
    expect(result.totalSupportVolumeMm3).toBeNull();
    expect(result.totalSupportWeightG).toBeNull();
  });
});
