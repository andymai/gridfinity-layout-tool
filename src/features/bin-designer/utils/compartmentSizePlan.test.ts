import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { hasMovedWalls } from '@/features/bin-designer/types/interior';
import { validateBinParams } from '@/features/bin-designer/utils/validation';
import { isOk } from '@/core/result';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { dividerJogs } from '@/shared/utils/dividerRuns';
import { compartmentCavityExact } from './compartmentDimensions';
import { planCompartmentSizes } from './compartmentSizePlan';
import type { CompartmentSizes } from './compartmentSizePlan';

const bin = (patch: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  ...patch,
});

function planned(params: BinParams, sizes: CompartmentSizes): BinParams {
  const plan = planCompartmentSizes(params, sizes);
  if (!isOk(plan)) throw new Error(plan.error.reason);
  return { ...params, compartments: plan.value };
}

/** The inside sizes that the generator gives each compartment, by id. */
function measured(params: BinParams): { width: number; depth: number }[] {
  const interior = dividedInterior(params);
  return [...new Set(params.compartments.cells)].map((id) => {
    const cavity = compartmentCavityExact(params.compartments, id, interior);
    return { width: cavity?.width ?? NaN, depth: cavity?.depth ?? NaN };
  });
}

const refusal = (params: BinParams, sizes: CompartmentSizes) => {
  const plan = planCompartmentSizes(params, sizes);
  return isOk(plan) ? null : plan.error;
};

describe('planCompartmentSizes', () => {
  it('gives one side its exact width and the other side the rest', () => {
    const params = planned(bin(), { columns: [54, null], rows: [null] });
    const [left, right] = measured(params);
    const { innerW, innerD } = dividedInterior(params);
    expect(left.width).toBeCloseTo(54, 2);
    expect(right.width).toBeCloseTo(innerW - 54 - params.compartments.thickness, 2);
    expect(left.depth).toBeCloseTo(innerD, 6);
    expect(hasMovedWalls(params.compartments)).toBe(true);
  });

  it('holds uneven columns and rows at once, with no connecting walls', () => {
    const params = planned(bin(), { columns: [20, 31.5, null], rows: [27, null] });
    const sizes = measured(params);
    expect(sizes).toHaveLength(6);
    [0, 3].forEach((id) => expect(sizes[id].width).toBeCloseTo(20, 2));
    [1, 4].forEach((id) => expect(sizes[id].width).toBeCloseTo(31.5, 2));
    [0, 1, 2].forEach((id) => expect(sizes[id].depth).toBeCloseTo(27, 2));
    const { innerW, innerD } = dividedInterior(params);
    expect(dividerJogs(params.compartments, innerW, innerD)).toEqual([]);
  });

  it.each([
    [[10, 10, null]],
    [[6, null]],
    [[null, 7, 40]],
    [[null, 5]],
    [[33.3, null, 12.1, null]],
  ])('builds a valid design for the widths %j', (columns) => {
    const params = planned(bin(), { columns, rows: [null, 30] });
    const checked = validateBinParams(params);
    expect(isOk(checked)).toBe(true);
    const sizes = measured(params);
    columns.forEach((mm, i) => {
      if (mm !== null) expect(sizes[i].width).toBeCloseTo(mm, 2);
    });
    expect(dividedInterior(params).cavities).not.toBeNull();
  });

  it('keeps the walls on the grid when the sizes are equal', () => {
    const params = planned(bin(), { columns: [null, null, null], rows: [null, null] });
    // Walls take half their thickness from each side, so the outer compartments are wider on a grid.
    const sizes = measured(params);
    expect(sizes[0].width).toBeCloseTo(sizes[1].width, 2);
    expect(params.compartments.cells.length).toBeGreaterThanOrEqual(6);
  });

  it('makes one compartment of one column and one row', () => {
    const params = planned(bin(), { columns: [null], rows: [null] });
    expect(params.compartments).toMatchObject({ cols: 1, rows: 1, cells: [0] });
    expect(hasMovedWalls(params.compartments)).toBe(false);
  });

  it('moves captions by position and drops what belongs to the old compartments', () => {
    const base = bin();
    const params = planned(
      {
        ...base,
        compartments: {
          ...base.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          compartmentTexts: ['M3', 'M5'],
          compartmentColors: ['#ff0000', null],
          mergeBackground: true,
        },
      },
      { columns: [20, 40, null], rows: [null] }
    );
    expect(params.compartments.compartmentTexts?.slice(0, 2)).toEqual(['M3', 'M5']);
    expect(params.compartments.compartmentColors).toBeUndefined();
    expect(params.compartments.mergeBackground).toBeUndefined();
  });

  it('marks single cells as drawn once a wall moves, so Bento can size them', () => {
    const { compartments } = planned(bin(), { columns: [54, null], rows: [null] });
    const single = [...new Set(compartments.cells)].filter(
      (id) => compartments.cells.filter((cell) => cell === id).length === 1
    );
    expect(compartments.drawnUnitCells ?? []).toEqual(single);
  });

  it('refuses sizes that do not fill the bin, and names the room', () => {
    const { innerW } = dividedInterior(bin());
    const found = refusal(bin(), { columns: [30, 30], rows: [null] });
    expect(found?.path).toBe('compartmentSizes.columns');
    expect(found?.reason).toContain((innerW - bin().compartments.thickness).toFixed(1));
    expect(found?.reason).toContain('null');
  });

  it('refuses compartments that are too big or too small', () => {
    expect(refusal(bin(), { columns: [200, null], rows: [null] })?.path).toBe(
      'compartmentSizes.columns'
    );
    expect(refusal(bin(), { columns: [null], rows: [3, null] })?.path).toBe(
      'compartmentSizes.rows'
    );
  });

  it('refuses narrow compartments that the finest grid cannot hold', () => {
    const found = refusal(bin(), { columns: [5, 5, 5, null], rows: [null] });
    expect(found?.reason).toContain('at most 12');
  });

  it('takes the rounding from the largest compartment, and keeps the smallest at the minimum', () => {
    const two = bin({ width: 2 });
    const { innerW } = dividedInterior(two);
    const room = innerW - two.compartments.thickness;
    const [large, small] = measured(planned(two, { columns: [room - 5 + 0.05, 5], rows: [null] }));
    expect(small.width).toBeCloseTo(5, 2);
    expect(large.width).toBeCloseTo(room - 5, 2);
  });

  it('refuses a bin with no fixed dividers', () => {
    const sizes = { columns: [30, null], rows: [null] };
    expect(refusal(bin({ style: 'slotted' }), sizes)?.reason).toContain('style');
    expect(refusal(bin({ style: 'solid' }), sizes)?.reason).toContain('style');
  });
});
