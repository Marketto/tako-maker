import type { Vec3 } from '../types';

export type GcodeSupportRole = 'support' | 'interface';

export interface GcodeSupportPath {
  id: string;
  role: GcodeSupportRole;
  points: Vec3[];
  /** Filament length in mm, not deposited volume; null when volumetric E cannot be converted. */
  filamentExtrusionMm: number | null;
  lineStart: number;
  lineEnd: number;
  tool: number;
}

export interface GcodeSupportPathResult {
  paths: GcodeSupportPath[];
  units: 'mm';
  /** Coordinates are in the printer/G-code frame, not the model frame. */
  coordinateFrame: 'machine';
  source: { format: 'gcode'; slicer?: string; version?: string };
  /** False when comments or motion commands do not provide enough information. */
  complete: boolean;
  warnings: string[];
}

type Position = [number | null, number | null, number | null];

const EPSILON = 1e-7;

function featureRole(label: string): GcodeSupportRole | null {
  const value = label.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!value.includes('support')) return null;
  if (/\b(interface|roof|floor)\b/.test(value)) return 'interface';
  if (/^(tree )?support( material)?( base)?$/.test(value)) return 'support';
  return null;
}

function samePoint(a: Vec3, b: Vec3): boolean {
  return Math.abs(a[0] - b[0]) <= EPSILON &&
    Math.abs(a[1] - b[1]) <= EPSILON &&
    Math.abs(a[2] - b[2]) <= EPSILON;
}

function positionCopy(position: Position): Vec3 | null {
  if (position.some((value) => value === null)) return null;
  return [position[0]!, position[1]!, position[2]!];
}

/**
 * Reads explicitly tagged support extrusion centerlines from common slicer G-code.
 *
 * Recognized feature comments:
 * - Prusa/Slic3r: ;TYPE:Support material / Support material interface
 * - Bambu-compatible firmware tags (also exercised in OrcaSlicer tests): ; FEATURE: Support / Support interface
 * - Cura-style TYPE labels: SUPPORT / SUPPORT-INTERFACE
 *
 * This is a path adapter, not a mesh reconstruction. It deliberately does not
 * infer line width, layer height, contact diameter, or a grippable support volume.
 */
export function parseGcodeSupportPaths(
  gcode: string,
  source: { slicer?: string; version?: string } = {},
): GcodeSupportPathResult {
  const paths: GcodeSupportPath[] = [];
  const warnings = new Set<string>();
  const position: Position = [null, null, null];
  const extrusionByTool = new Map<number, number>();
  const flowPercentByTool = new Map<number, number>();
  let role: GcodeSupportRole | null = null;
  let tool = 0;
  let absolutePosition = true;
  let absoluteExtrusion = true;
  let unitScale = 1;
  let volumetricExtrusion = false;
  let coordinateFrameKnown = true;
  let nextId = 1;
  let active: GcodeSupportPath | null = null;
  let supportMarkers = 0;
  let featureMarkers = 0;

  const breakPath = () => { active = null; };

  const parseWords = (line: string): Record<string, number> => {
    const words: Record<string, number> = {};
    for (const match of line.matchAll(/([A-Z])\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)/gi)) {
      const key = match[1].toUpperCase();
      const value = Number(match[2]);
      if (Number.isFinite(value)) words[key] = value;
    }
    return words;
  };

  const move = (words: Record<string, number>, lineNumber: number, allowPath: boolean) => {
    const start = positionCopy(position);
    const axes = ['X', 'Y', 'Z'] as const;
    for (let axis = 0; axis < 3; axis++) {
      const key = axes[axis];
      if (words[key] === undefined) continue;
      const delta = words[key] * unitScale;
      position[axis] = absolutePosition ? delta : position[axis] === null ? null : position[axis]! + delta;
    }

    const oldE = extrusionByTool.get(tool) ?? 0;
    const nextE = words.E === undefined
      ? oldE
      : absoluteExtrusion ? words.E * unitScale : oldE + words.E * unitScale;
    extrusionByTool.set(tool, nextE);
    const commandedExtrusionDelta = nextE - oldE;
    const extrusionDelta = commandedExtrusionDelta * (flowPercentByTool.get(tool) ?? 100) / 100;
    const end = positionCopy(position);
    const moved = !!start && !!end && !samePoint(start, end);

    if (!allowPath || !coordinateFrameKnown || !role || extrusionDelta <= EPSILON || !moved || !start || !end) {
      breakPath();
      return;
    }

    if (active && active.role === role && active.tool === tool &&
        samePoint(active.points[active.points.length - 1], start)) {
      active.points.push(end);
      if (volumetricExtrusion || active.filamentExtrusionMm === null) active.filamentExtrusionMm = null;
      else active.filamentExtrusionMm += extrusionDelta;
      active.lineEnd = lineNumber;
    } else {
      active = {
        id: 'gcode-support-' + nextId++,
        role,
        points: [start, end],
        filamentExtrusionMm: volumetricExtrusion ? null : extrusionDelta,
        lineStart: lineNumber,
        lineEnd: lineNumber,
        tool,
      };
      paths.push(active);
    }
  };

  const lines = gcode.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const semicolon = raw.indexOf(';');
    const code = (semicolon >= 0 ? raw.slice(0, semicolon) : raw).trim();
    const comment = semicolon >= 0 ? raw.slice(semicolon + 1).trim() : '';

    const marker = comment.match(/^(?:TYPE|FEATURE)\s*:\s*(.+)$/i);
    if (marker) {
      featureMarkers++;
      role = featureRole(marker[1]);
      if (role) supportMarkers++;
      breakPath();
    }

    if (!code) continue;

    const toolChange = code.match(/^T(\d+)/i);
    if (toolChange) {
      tool = Number(toolChange[1]);
      breakPath();
      continue;
    }

    const command = code.match(/^(?:N\d+\s*)?([GMT]\d+)/i)?.[1]?.toUpperCase();
    if (!command) continue;
    const words = parseWords(code);

    switch (command) {
      case 'G20':
        unitScale = 25.4;
        breakPath();
        continue;
      case 'G21':
        unitScale = 1;
        breakPath();
        continue;
      case 'G90':
        absolutePosition = true;
        breakPath();
        continue;
      case 'G91':
        absolutePosition = false;
        breakPath();
        continue;
      case 'M82':
        absoluteExtrusion = true;
        breakPath();
        continue;
      case 'M83':
        absoluteExtrusion = false;
        breakPath();
        continue;
      case 'M200':
        volumetricExtrusion = words.D === undefined || words.D > 0;
        if (volumetricExtrusion) warnings.add('volumetric-extrusion-not-converted');
        breakPath();
        continue;
      case 'M221': {
        if (words.S === undefined) continue;
        const targetTool = words.T === undefined ? tool : words.T;
        if (!Number.isInteger(targetTool) || targetTool < 0 ||
            !Number.isFinite(words.S) || words.S < 0 || words.S > 1000) {
          warnings.add('flow-rate-not-tracked');
          breakPath();
          continue;
        }
        flowPercentByTool.set(targetTool, words.S);
        breakPath();
        continue;
      }
      case 'G10':
      case 'G11':
        warnings.add('firmware-retract-not-tracked');
        breakPath();
        continue;
      case 'G53':
        coordinateFrameKnown = false;
        position[0] = position[1] = position[2] = null;
        warnings.add('machine-coordinate-move-not-tracked');
        breakPath();
        continue;
      case 'G54':
      case 'G55':
      case 'G56':
      case 'G57':
      case 'G58':
      case 'G59':
        coordinateFrameKnown = false;
        position[0] = position[1] = position[2] = null;
        warnings.add('work-coordinate-offset-not-tracked');
        breakPath();
        continue;
      case 'G92': {
        const axes = ['X', 'Y', 'Z'] as const;
        for (let axis = 0; axis < 3; axis++) {
          const key = axes[axis];
          if (words[key] !== undefined) position[axis] = words[key] * unitScale;
        }
        if (words.E !== undefined) extrusionByTool.set(tool, words.E * unitScale);
        breakPath();
        continue;
      }
      case 'G28': {
        const axes = ['X', 'Y', 'Z'] as const;
        const requested = axes.filter((axis) =>
          words[axis] !== undefined || new RegExp('(?:^|\\\\s)' + axis + '(?=\\\\s|[-+\\\\d.]|$)', 'i').test(code),
        );
        for (let axis = 0; axis < 3; axis++) {
          if (!requested.length || requested.includes(axes[axis])) position[axis] = 0;
        }
        breakPath();
        continue;
      }
      case 'G0':
        move(words, index + 1, false);
        continue;
      case 'G1':
        move(words, index + 1, true);
        continue;
      case 'G2':
      case 'G3':
        if (role) warnings.add('arc-moves-not-expanded');
        move(words, index + 1, false);
        continue;
      case 'G5':
        if (role) warnings.add('curve-moves-not-expanded');
        move(words, index + 1, false);
        continue;
      default:
        continue;
    }
  }

  if (!featureMarkers) warnings.add('no-feature-tags');
  else if (!supportMarkers) warnings.add('no-explicit-support-tags');
  if (supportMarkers && !paths.length) warnings.add('no-support-extrusion-paths');

  return {
    paths,
    units: 'mm',
    coordinateFrame: 'machine',
    source: { format: 'gcode', ...source },
    complete: warnings.size === 0,
    warnings: [...warnings],
  };
}
