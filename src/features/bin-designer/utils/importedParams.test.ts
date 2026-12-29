import { describe, expect, it } from 'vitest';
import { testT as t } from '@/test/i18nTestUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { validateImportedBinParams } from './importedParams';
import { migrateParams } from '../constants/paramMigration';

function makeParams(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

describe('validateImportedBinParams', () => {
  it('should validate valid params', () => {
    const result = validateImportedBinParams(DEFAULT_BIN_PARAMS, t);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should reject non-object params', () => {
    const result = validateImportedBinParams('not an object', t);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('params must be an object');
  });

  it('should reject null params', () => {
    const result = validateImportedBinParams(null, t);

    expect(result.valid).toBe(false);
    expect(result.errors).toContain('params must be an object');
  });

  it('should validate width', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, width: -1 }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('width'))).toBe(true);
  });

  it('should reject non-finite width', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, width: NaN }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('width'))).toBe(true);
  });

  it('should validate depth', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, depth: 0 }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('depth'))).toBe(true);
  });

  it('should validate height', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, height: -5 }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('height'))).toBe(true);
  });

  it('should validate gridUnitMm', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, gridUnitMm: 0 }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('gridUnitMm'))).toBe(true);
  });

  it('should validate heightUnitMm', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, heightUnitMm: -1 }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('heightUnitMm'))).toBe(true);
  });

  it('should validate base structure', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, base: 'not an object' }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('base'))).toBe(true);
  });

  it('should validate base.style', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, base: { style: 123 } }, t);

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('base.style'))).toBe(true);
  });

  it('should validate style enum', () => {
    const result = validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, style: 'invalid' }, t);

    expect(result.valid).toBe(false);
    // The error lists every valid style, including 'solid', so it can't drift
    // from the accepted set (GH).
    expect(result.errors.some((e) => e.includes('style') && e.includes('solid'))).toBe(true);
  });

  it('should accept valid style values', () => {
    expect(validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, style: 'standard' }, t).valid).toBe(
      true
    );
    expect(validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, style: 'slotted' }, t).valid).toBe(
      true
    );
    expect(validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, style: 'solid' }, t).valid).toBe(
      true
    );
  });

  it('should validate compartments structure', () => {
    const result = validateImportedBinParams(
      { ...DEFAULT_BIN_PARAMS, compartments: 'not an object' },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('compartments'))).toBe(true);
  });

  it('should validate compartments.cols range', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 0, rows: 1, thickness: 1.2, cells: [] },
      },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('compartments.cols'))).toBe(true);
  });

  it('should validate compartments.rows range', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 1, rows: 13, thickness: 1.2, cells: [] },
      },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('compartments.rows'))).toBe(true);
  });

  it('should validate compartments.cells is array', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 1, rows: 1, thickness: 1.2, cells: 'not an array' },
      },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('compartments.cells'))).toBe(true);
  });

  it('should validate compartments.cells length matches cols × rows', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 2, rows: 2, thickness: 1.2, cells: [0, 1] },
      },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('compartments.cells length'))).toBe(true);
  });

  it.each([null, 'abc', true, 0.5])('refuses %j in compartments.cells', (cell) => {
    const compartments = { cols: 2, rows: 1, thickness: 1.2, cells: [0, cell] };
    expect(validateImportedBinParams({ ...DEFAULT_BIN_PARAMS, compartments }, t).errors).toEqual([
      'compartments.cells must contain only integers',
    ]);
  });

  it('should accept valid compartments', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        compartments: { cols: 2, rows: 2, thickness: 1.2, cells: [0, 1, 2, 3] },
      },
      t
    );

    expect(result.valid).toBe(true);
  });

  it('should accept half-unit dimensions', () => {
    const result = validateImportedBinParams(makeParams({ width: 1.5, depth: 2.5 }), t);

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('should collect multiple validation errors', () => {
    const result = validateImportedBinParams(
      {
        ...DEFAULT_BIN_PARAMS,
        width: -1,
        depth: 0,
        height: NaN,
        style: 'invalid',
      },
      t
    );

    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
  });
});

describe('importing raised shapes', () => {
  it('drops an entry that is not an object and keeps the rest', () => {
    const peg = {
      id: 'peg',
      shape: 'circle',
      x: 10,
      y: 10,
      width: 8,
      depth: 8,
      cutDepth: 20,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    const raw = { ...DEFAULT_BIN_PARAMS, raisedShapes: [null, 'peg', peg] };
    expect(validateImportedBinParams(raw, t).valid).toBe(true);
    const migrated = migrateParams(raw as unknown as Partial<BinParams>);
    expect(migrated.raisedShapes?.map((c) => c.id)).toEqual(['peg']);
  });

  it('drops the pocket fields that a raised shape does not build', () => {
    const peg = {
      id: 'peg',
      shape: 'rectangle',
      x: 10,
      y: 10,
      width: 20,
      depth: 10,
      cutDepth: 20,
      rotation: 0,
      cornerRadius: 3,
      label: 'M3',
      groupId: null,
      cradle: true,
      openSides: [{ side: 'front' }],
    };
    const migrated = migrateParams({
      ...DEFAULT_BIN_PARAMS,
      raisedShapes: [peg],
    } as unknown as Partial<BinParams>);
    const [stored] = migrated.raisedShapes ?? [];
    expect(stored?.label).toBe('');
    expect(stored).not.toHaveProperty('cradle');
    expect(stored).not.toHaveProperty('openSides');
    expect(stored?.cornerRadius).toBe(3);
  });
});
