import { describe, expect, it } from 'vitest';
import { parseGcodeSupportPaths } from '../src/core/geometry/gcode';

describe('G-code support path adapter', () => {
  it('recognizes Prusa-style TYPE tags and Orca/Bambu FEATURE tags', () => {
    const gcode = [
      'G21',
      'G90',
      'M82',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z1',
      'G1 X10 Y0 E1',
      'G1 X20 Y0 E2',
      '; FEATURE: Support interface',
      'G1 X20 Y10 E3',
      ';TYPE:External perimeter',
      'G1 X30 Y10 E4',
    ].join('\n');

    const result = parseGcodeSupportPaths(gcode, { slicer: 'fixture', version: '1' });
    expect(result.warnings).toEqual([]);
    expect(result.paths).toHaveLength(2);
    expect(result.paths[0]).toMatchObject({
      role: 'support',
      points: [[0, 0, 1], [10, 0, 1], [20, 0, 1]],
      filamentExtrusionMm: 2,
      lineStart: 7,
      lineEnd: 8,
    });
    expect(result.paths[1]).toMatchObject({
      role: 'interface',
      points: [[20, 0, 1], [20, 10, 1]],
      filamentExtrusionMm: 1,
      lineStart: 10,
      lineEnd: 10,
    });
    expect(result.coordinateFrame).toBe('machine');
    expect(result.complete).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.source).toEqual({ format: 'gcode', slicer: 'fixture', version: '1' });
  });

  it('accepts the Bambu-compatible FEATURE: Support marker exercised by OrcaSlicer', () => {
    const gcode = [
      'G21',
      'G90',
      'M83',
      'G28',
      '; FEATURE: Support',
      'G1 X10 Y20 Z0.2',
      'G1 X10 Y30 E0.8',
      '; FEATURE: Outer wall',
      'G1 X20 Y30',
      'G1 X30 Y30 E0.8',
    ].join('\n');

    const result = parseGcodeSupportPaths(gcode);
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].role).toBe('support');
    expect(result.paths[0].points).toEqual([[10, 20, 0.2], [10, 30, 0.2]]);
    expect(result.paths[0].filamentExtrusionMm).toBeCloseTo(0.8);
    expect(result.complete).toBe(true);
  });

  it('supports relative XYZ and relative extrusion without joining across mode changes', () => {
    const gcode = [
      'G21',
      'G90',
      'M83',
      'G28',
      ';TYPE:SUPPORT',
      'G1 X1 Y2 Z3',
      'G1 X2 E0.5',
      'G91',
      'G1 X1 E0.5',
    ].join('\n');

    const result = parseGcodeSupportPaths(gcode);
    expect(result.paths).toHaveLength(2);
    expect(result.paths[0].points).toEqual([[1, 2, 3], [2, 2, 3]]);
    expect(result.paths[0].filamentExtrusionMm).toBeCloseTo(0.5);
    expect(result.paths[1].points).toEqual([[2, 2, 3], [3, 2, 3]]);
    expect(result.paths[1].filamentExtrusionMm).toBeCloseTo(0.5);
  });

  it('keeps unhomed axes unknown when G28 homes only selected axes', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28 X Y',
      ';TYPE:Support material',
      'G1 X0 Y0 Z1',
      'G1 X10 E1',
    ].join('\n'));
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].points).toEqual([[0, 0, 1], [10, 0, 1]]);
  });

  it('converts inch-mode coordinates and filament length to millimeters', () => {
    const gcode = [
      'G20',
      'G90',
      'M83',
      'G28',
      ';TYPE:SUPPORT-INTERFACE',
      'G1 X0 Y0 Z0',
      'G1 X1 Y0 E0.1',
    ].join('\n');

    const result = parseGcodeSupportPaths(gcode);
    expect(result.units).toBe('mm');
    expect(result.paths[0].role).toBe('interface');
    expect(result.paths[0].points[1]).toEqual([25.4, 0, 0]);
    expect(result.paths[0].filamentExtrusionMm).toBeCloseTo(2.54);
  });

  it('honors extrusion resets, retractions, and tool changes as path boundaries', () => {
    const gcode = [
      'G21',
      'G90',
      'M82',
      'G28',
      ';FEATURE: Support',
      'G1 X0 Y0 Z0',
      'G1 X1 E1',
      'G1 E0.5',
      'G92 E0',
      'G1 X2 E1',
      'T1',
      'G1 X3 E2',
    ].join('\n');

    const result = parseGcodeSupportPaths(gcode);
    expect(result.paths).toHaveLength(3);
    expect(result.paths.map((path) => path.tool)).toEqual([0, 0, 1]);
    expect(result.paths.map((path) => path.filamentExtrusionMm)).toEqual([1, 1, 2]);
  });

  it('applies M221 flow overrides per tool to reported filament extrusion', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      'M221 S50',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E2',
      'M221 T1 S150',
      'T1',
      'G1 X20 E2',
    ].join('\\n'));

    expect(result.paths).toHaveLength(2);
    expect(result.paths[0].filamentExtrusionMm).toBeCloseTo(1);
    expect(result.paths[1].filamentExtrusionMm).toBeCloseTo(3);
    expect(result.paths.map((path) => path.tool)).toEqual([0, 1]);
    expect(result.complete).toBe(true);
  });

  it('does not trust invalid M221 flow factors', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      'M221 S1200',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
    ].join('\\n'));

    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].filamentExtrusionMm).toBeCloseTo(1);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('flow-rate-not-tracked');
  });

  it('keeps volumetric extrusion paths but does not misreport their E values as filament millimeters', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      'M200 D1.75',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
      'M200 D0',
      ';TYPE:Support material',
      'G1 X20',
      'G1 X30 E2',
    ].join('\n'));

    expect(result.paths).toHaveLength(2);
    expect(result.paths[0].filamentExtrusionMm).toBeNull();
    expect(result.paths[1].filamentExtrusionMm).toBeCloseTo(2);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('volumetric-extrusion-not-converted');
  });

  it('breaks support paths and marks firmware retract commands as untracked', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
      'G10',
      'G11',
      'G1 X20 E1',
    ].join('\n'));

    expect(result.paths).toHaveLength(2);
    expect(result.paths[0].points).toEqual([[0, 0, 0], [10, 0, 0]]);
    expect(result.paths[1].points).toEqual([[10, 0, 0], [20, 0, 0]]);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('firmware-retract-not-tracked');
  });

  it('does not classify untagged or unrelated extrusion as support', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
      ';TYPE:External perimeter',
      'G1 X20 E2',
    ].join('\n'));

    expect(result.paths).toEqual([]);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('no-explicit-support-tags');
  });

  it('stops classifying paths after unsupported machine/work coordinate modes', () => {
    const machine = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
      'G53 G0 X100 Y100 Z100',
      'G1 X20 E1',
    ].join('\n'));
    expect(machine.paths).toHaveLength(1);
    expect(machine.complete).toBe(false);
    expect(machine.warnings).toContain('machine-coordinate-move-not-tracked');

    const workOffset = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G54',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G1 X10 E1',
    ].join('\n'));
    expect(workOffset.paths).toEqual([]);
    expect(workOffset.complete).toBe(false);
    expect(workOffset.warnings).toContain('work-coordinate-offset-not-tracked');
  });

  it('marks spline moves as incomplete rather than flattening them into straight paths', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G5 X10 Y0 I2 J0 P2 Q0 E1',
    ].join('\n'));
    expect(result.paths).toEqual([]);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('curve-moves-not-expanded');
  });

  it('marks curved support motion as incomplete instead of flattening it into a false straight path', () => {
    const result = parseGcodeSupportPaths([
      'G21',
      'G90',
      'M83',
      'G28',
      ';TYPE:Support material',
      'G1 X0 Y0 Z0',
      'G2 X10 Y0 I5 J0 E1',
    ].join('\n'));

    expect(result.paths).toEqual([]);
    expect(result.complete).toBe(false);
    expect(result.warnings).toContain('arc-moves-not-expanded');
  });
});
