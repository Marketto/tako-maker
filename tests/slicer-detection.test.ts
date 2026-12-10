import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { detect3mfSlicerSource } from '../src/core/geometry/slicer-detection';

function archive(application?: string, sliceInfo?: string): ArrayBuffer {
  const files: Record<string, Uint8Array> = {};
  if (application) {
    files['3D/3dmodel.model'] = strToU8(
      '<?xml version="1.0"?><model><metadata name="Application">' +
      application +
      '</metadata></model>',
    );
  }
  if (sliceInfo) files['Metadata/slice_info.config'] = strToU8(sliceInfo);
  const zipped = zipSync(files);
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}

describe('identificazione slicer dai metadati 3MF', () => {
  it('identifica Anycubic Slicer Next dalla versione client esplicita', () => {
    expect(detect3mfSlicerSource(archive(
      'BambuStudio-2.0.0.3',
      'X-ACNext-Client-Type = slicer\nX-ACNext-Client-Version = 2.0.0.3',
    ))).toEqual({ slicer: 'Anycubic Slicer Next', version: '2.0.0.3' });
  });

  it.each([
    ['BambuStudio-2.0.3.4', 'Bambu Studio', '2.0.3.4'],
    ['OrcaSlicer-2.3.0', 'OrcaSlicer', '2.3.0'],
    ['PrusaSlicer-2.8.1', 'PrusaSlicer', '2.8.1'],
    ['Cura_SteamEngine-5.8.0', 'Ultimaker Cura', '5.8.0'],
    ['CrealityPrint-6.0.0', 'Creality Print', '6.0.0'],
  ])('riconosce %s', (application, slicer, version) => {
    expect(detect3mfSlicerSource(archive(application))).toEqual({ slicer, version });
  });

  it('non inventa un produttore o una versione quando i metadati mancano', () => {
    expect(detect3mfSlicerSource(archive())).toEqual({});
    expect(detect3mfSlicerSource(archive('VendorCustomExporter'))).toEqual({
      slicer: 'VendorCustomExporter',
    });
  });

  it('restituisce un risultato vuoto per archivi non validi', () => {
    expect(detect3mfSlicerSource(new ArrayBuffer(4))).toEqual({});
  });
});
