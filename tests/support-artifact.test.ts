import { describe, expect, it } from 'vitest';
import { isIdentifiedSupport, validateSupportArtifact, type SupportArtifact } from '../src/core/geometry/support-artifact';

const artifact = (overrides: Partial<SupportArtifact> = {}): SupportArtifact => ({
  id: 'support-1',
  role: 'support',
  mesh: {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
  },
  units: 'mm',
  transformToModel: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  source: { format: '3mf', slicer: 'fixture' },
  ...overrides,
});

describe('post-slicing support artifact contract', () => {
  it('rejects null and malformed runtime values without throwing', () => {
    expect(isIdentifiedSupport(null as unknown as SupportArtifact)).toBe(false);
    expect(isIdentifiedSupport({} as SupportArtifact)).toBe(false);
    expect(isIdentifiedSupport({ role: 'support' } as SupportArtifact)).toBe(false);
  });

  it('accepts a valid support mesh with an explicit transform', () => {
    expect(validateSupportArtifact(artifact()).ok).toBe(true);
    expect(isIdentifiedSupport(artifact())).toBe(true);
  });

  it('does not classify an unknown mesh as a support', () => {
    expect(isIdentifiedSupport(artifact({ role: 'unknown' }))).toBe(false);
    expect(isIdentifiedSupport(artifact({ role: 'obstacle' }))).toBe(false);
  });

  it('rejects invalid indices and non-finite transforms', () => {
    expect(validateSupportArtifact(artifact({
      mesh: { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 3]) },
    }))).toMatchObject({ ok: false, reason: 'index-out-of-range' });
    const matrix = [...artifact().transformToModel];
    matrix[12] = Number.NaN;
    expect(validateSupportArtifact(artifact({ transformToModel: matrix }))).toMatchObject({ ok: false, reason: 'invalid-transform' });
  });

  it('rejects non-finite local grip positions', () => {
    expect(validateSupportArtifact(artifact({
      grip: { diameterMm: 2, position: [Number.NaN, 0, 0] },
    }))).toMatchObject({ ok: false, reason: 'invalid-grip-position' });
  });

  it('rejects guessed or invalid grip dimensions', () => {
    expect(validateSupportArtifact(artifact({ grip: { diameterMm: 0 } }))).toMatchObject({ ok: false, reason: 'invalid-grip-diameter' });
    expect(validateSupportArtifact(artifact({ grip: { diameterMm: 2, axis: [0, 0, 0] } }))).toMatchObject({ ok: false, reason: 'invalid-grip-axis' });
  });
});
