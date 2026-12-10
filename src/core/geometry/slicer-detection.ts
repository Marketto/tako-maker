import { strFromU8, unzipSync } from 'fflate';

export interface DetectedSlicerSource {
  slicer?: string;
  version?: string;
}

function readApplication(xml: string): string | null {
  const match = xml.match(/<metadata\\b[^>]*\\bname\\s*=\\s*["']Application["'][^>]*>([\\s\\S]*?)<\\/metadata>/i);
  return match?.[1]?.replace(/&amp;/gi, '&').trim() || null;
}

function readSliceInfo(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split(/\\r?\\n/)) {
    const match = line.match(/^\\s*([A-Za-z0-9_-]+)\\s*=\\s*(.*?)\\s*$/);
    if (match) values[match[1].toLowerCase()] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

/**
 * Detects only slicer identity explicitly recorded in a 3MF archive.
 * It never infers a slicer from geometry, object names, or printer model.
 */
export function detect3mfSlicerSource(data: ArrayBuffer): DetectedSlicerSource {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(data));
  } catch {
    return {};
  }

  const model = Object.entries(files).find(([path]) => /^3D\\/3dmodel\\.model$/i.test(path));
  const application = model ? readApplication(strFromU8(model[1])) : null;
  const sliceInfoEntry = Object.entries(files).find(([path]) => /^Metadata\\/slice_info\\.config$/i.test(path));
  const sliceInfo = sliceInfoEntry ? readSliceInfo(strFromU8(sliceInfoEntry[1])) : {};
  const acVersion = sliceInfo['x-acnext-client-version'];

  if (acVersion) return { slicer: 'Anycubic Slicer Next', version: acVersion };

  if (application) {
    const match = application.match(/^(BambuStudio|OrcaSlicer|PrusaSlicer|Cura(?:_SteamEngine)?|CrealityPrint|ElegooSlicer|QIDISlicer)[- _]?([0-9]+(?:\\.[0-9A-Za-z_-]+)*)?/i);
    if (match) {
      const names: Record<string, string> = {
        bambustudio: 'Bambu Studio',
        orcaslicer: 'OrcaSlicer',
        prusaslicer: 'PrusaSlicer',
        cura: 'Ultimaker Cura',
        cura_steamengine: 'Ultimaker Cura',
        crealityprint: 'Creality Print',
        elegooslicer: 'ElegooSlicer',
        qidislicer: 'QIDI Studio',
      };
      return {
        slicer: names[match[1].toLowerCase()],
        ...(match[2] ? { version: match[2] } : {}),
      };
    }
    return { slicer: application };
  }

  return {};
}
