import { describe, expect, it } from 'vitest';
import { validateCompartments } from '../../../../api/_lib/designerCompartmentValidation';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { migrateStaleCompartmentData } from '@/features/bin-designer/constants/paramMigrationCompartments';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import { resolveConstraints } from '@/shared/constraints';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import {
  clearDrawnCompartments,
  drawCompartment,
  duplicateCompartment,
  resizeGridPreservingCompartments,
  setMergeBackground,
} from './bentoDraw';
import { mergeCells, splitCompartment } from './compartments';
import { paramsWithStyle } from './paramWrite';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { isOk } from '@/core/result';
import {
  commitDividerHeight,
  dividerHeightRange,
} from '@/features/bin-designer/utils/dividerHeightRange';
import { validateBinParams } from '@/features/bin-designer/utils/validation';

const FULL: CompartmentConfig = {
  cols: 3,
  rows: 2,
  thickness: 1.2,
  cells: [0, 0, 1, 2, 3, 4],
  compartmentTexts: ['a', 'b', 'c', 'd', 'e'],
  labelPlateWidths: [1, 2, null, 1, 3],
  labelIcons: ['bolt', null, null, null, 'bolt'],
  compartmentColors: ['#ffffff', null, null, null, '#000000'],
  compartmentColorScopes: ['floor', null, null, null, 'floor'],
  floorRaises: [1, 2, 3, 4, 5],
  dividerOverrides: [
    { compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: 2 },
    { compartmentA: 3, compartmentB: 4, offsetStart: 2, offsetEnd: 2 },
  ],
};

const PARAMS: BinParams = { ...DEFAULT_BIN_PARAMS, compartments: FULL };

function must<T>(value: T | null): T {
  if (value === null) throw new Error('The edit was refused.');
  return value;
}

describe('the server takes the compartments after every change of the grid', () => {
  it.each<[string, () => CompartmentConfig]>([
    ['before any change', () => FULL],
    ['a switch to slotted', () => paramsWithStyle(PARAMS, 'slotted').compartments],
    ['a switch to solid', () => paramsWithStyle(PARAMS, 'solid').compartments],
    [
      'a switch to a spacer',
      () =>
        resolveConstraints(PARAMS, { feature: 'base.spacer', enabled: true }).params.compartments,
    ],
    ['a smaller grid from the grid buttons', () => regridCompartments(FULL, 1, 1).compartments],
    ['a smaller grid in Bento', () => resizeGridPreservingCompartments(FULL, 2, 1).config],
    ['a cleared Bento grid', () => clearDrawnCompartments(FULL)],
    ['a split', () => splitCompartment(FULL, 0)],
    ['a merge', () => must(mergeCells(FULL, [2, 5]))],
    ['the merged leftover', () => setMergeBackground(FULL, true)],
  ])('%s', (_label, change) => {
    expect(validateCompartments(change())).toBeNull();
  });

  it('repairs a saved design that kept the data of a larger grid', () => {
    const saved = {
      ...FULL,
      cols: 1,
      rows: 1,
      cells: [0],
      dividerOverrides: [...(FULL.dividerOverrides ?? []), null],
    } as unknown as CompartmentConfig;
    expect(validateCompartments(saved)).not.toBeNull();

    const { compartments } = migrateParams({ ...PARAMS, compartments: saved });
    expect(validateCompartments(compartments)).toBeNull();
    expect(compartments.compartmentTexts).toEqual(['a']);
  });

  it('does not scan a grid that is out of range, as a proposal can ask for', () => {
    const huge = { ...FULL, cols: 1e8, rows: 1e8, compartmentTexts: ['a'] };
    expect(migrateStaleCompartmentData(huge)).toBe(huge);
  });

  it('leaves a design that the server takes as it is saved', () => {
    expect(migrateParams(PARAMS).compartments).toStrictEqual(FULL);
  });
});

describe('a divider height', () => {
  it.each<[string, Partial<BinParams>]>([
    ['a 3u lipped bin', { width: 1, depth: 1, height: 3 }],
    ['the tallest lipped bin', { height: DESIGNER_CONSTRAINTS.MAX_HEIGHT }],
    [
      'a bin without a lip',
      { height: 3, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } },
    ],
  ])('the control commits on %s is accepted by the client and the server', (_label, over) => {
    const params: BinParams = { ...PARAMS, ...over };
    const range = dividerHeightRange(params);
    const committed = [range.min, range.auto, 15.7, range.max, 10_000, -5].map((v) =>
      commitDividerHeight(v, range)
    );
    for (const dividerHeight of ['auto' as const, ...committed]) {
      const next = { ...params, compartments: { ...params.compartments, dividerHeight } };
      expect(isOk(validateBinParams(next)), `client ${dividerHeight}`).toBe(true);
      expect(validateCompartments(next.compartments), `server ${dividerHeight}`).toBeNull();
    }
  });
});

describe('a tilted divider', () => {
  const square: CompartmentConfig = {
    cols: 2,
    rows: 2,
    thickness: 1.2,
    cells: [0, 1, 2, 3],
    dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: 2, offsetEnd: 2 }],
  };

  it.each<[string, CompartmentConfig]>([
    ['a merge', must(mergeCells(square, [0, 2, 3]))],
    ['the merged leftover', setMergeBackground({ ...square, drawnUnitCells: [1] }, true)],
  ])('goes when %s turns a side into an L, which meets the other on two walls', (_label, next) => {
    expect(next.cells).toEqual([0, 1, 0, 0]);
    expect(next.dividerOverrides).toBeUndefined();
  });

  it('stays when a merge elsewhere leaves both sides whole', () => {
    expect(must(mergeCells(square, [2, 3])).dividerOverrides).toEqual(square.dividerOverrides);
  });

  it('is one entry that the server takes when its two pieces become one wall', () => {
    const dividerOverrides = [0, 2].map((id) => ({
      compartmentA: id,
      compartmentB: id + 1,
      offsetStart: 2,
      offsetEnd: 2,
    }));
    const left = must(mergeCells({ ...square, dividerOverrides }, [0, 2]));
    const both = must(mergeCells(left, [1, 3]));
    expect(both.dividerOverrides).toEqual(square.dividerOverrides);
    expect(validateCompartments(both)).toBeNull();
  });
});

describe('a Bento edit', () => {
  const bento: CompartmentConfig = { cols: 4, rows: 1, thickness: 1.2, cells: [0, 0, 1, 2] };

  it('keeps a compartment that is drawn over the last of the leftover', () => {
    const merged = setMergeBackground(bento, true);
    const { config } = must(drawCompartment(merged, { col: 2, row: 0, w: 2, h: 1 }));
    expect(drawCompartment(config, { col: 2, row: 0, w: 2, h: 1 })).toBeNull();
  });

  it('gives the copy of a compartment the same raised floor', () => {
    const raised = { ...bento, floorRaises: [6] };
    const { config, id } = must(duplicateCompartment(raised, 0, { col: 2, row: 0, w: 2, h: 1 }));
    expect(config.floorRaises?.[id]).toBe(6);
  });

  it('starts with flat floors after a clear', () => {
    expect(clearDrawnCompartments(FULL).floorRaises).toBeUndefined();
  });
});
