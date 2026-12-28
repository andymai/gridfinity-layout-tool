import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { hasMovedWalls } from '@/features/bin-designer/types/interior';
import { validateBinParams } from '@/features/bin-designer/utils/validation';
import { isOk } from '@/core/result';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { dividersFit } from '@/shared/utils/compartmentGrid';
import { dividerJogs } from '@/shared/utils/dividerRuns';
import { compartmentCavityExact } from './compartmentDimensions';
import {
  compartmentSizeBlocker,
  compartmentSizeTable,
  compartmentSizeText,
  planCompartmentSizes,
} from './compartmentSizePlan';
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

  it.each([[[15, 7, 20, null]], [[20, 20, null]]])(
    'stands the dividers for %j far from an even grid',
    (columns) => {
      const params = planned(bin({ width: 5 }), { columns, rows: [null] });
      const widths = measured(params).map(({ width }) => width);
      columns.forEach((mm, i) => {
        if (mm !== null) expect(widths[i]).toBeCloseTo(mm, 2);
      });
      const { innerW } = dividedInterior(params);
      const walls = (columns.length - 1) * params.compartments.thickness;
      expect(widths.reduce((sum, mm) => sum + mm, walls)).toBeCloseTo(innerW, 2);
      expect(isOk(validateBinParams(params))).toBe(true);
    }
  );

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
        },
      },
      { columns: [20, 40, null], rows: [null] }
    );
    expect(params.compartments.compartmentTexts?.slice(0, 2)).toEqual(['M3', 'M5']);
    expect(params.compartments.compartmentColors).toBeUndefined();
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

  it('reaches sizes whose dividers round to the same grid line', () => {
    const params = planned(bin({ width: 5 }), { columns: [10, 12, null], rows: [null] });
    const [first, second] = measured(params);
    expect(first.width).toBeCloseTo(10, 2);
    expect(second.width).toBeCloseTo(12, 2);
    expect(isOk(validateBinParams(params))).toBe(true);
  });

  it('gives a caption to the compartment that it belongs to, next to an L', () => {
    const base = bin();
    const params = bin({
      compartments: {
        ...base.compartments,
        cols: 2,
        rows: 2,
        // Compartment 0 is one cell at the front left, and the L wraps round it.
        cells: [0, 1, 1, 1],
        compartmentTexts: ['Bits', 'Nuts'],
      },
    });
    const texts = planned(params, { columns: [54, null], rows: [null] }).compartments
      .compartmentTexts;
    expect(texts).toEqual(['Bits', 'Nuts']);
  });

  it('keeps Merge leftover space on, and marks each compartment as drawn', () => {
    const base = bin();
    const merging = bin({ compartments: { ...base.compartments, mergeBackground: true } });
    const { compartments } = planned(merging, { columns: [null, null], rows: [null] });
    expect(compartments.mergeBackground).toBe(true);
    expect(compartments.drawnUnitCells).toEqual([0, 1]);
  });

  it('refuses a bin whose print would not have these sizes', () => {
    const sizes = { columns: [54, null], rows: [null] };
    const { base, label } = bin();
    const tapered = {
      left: 5,
      right: 0,
      front: 0,
      back: 0,
      taper: { profile: 'chamfer', bandHeight: 10, left: 5, right: 0, front: 0, back: 0 },
    } as BinParams['overhang'];
    expect(refusal(bin({ base: { ...base, tile: true } }), sizes)?.reason).toContain('base.tile');
    expect(refusal(bin({ overhang: tapered }), sizes)?.reason).toContain('taper');
    const tabs = bin({ label: { ...label, enabled: true } });
    expect(refusal(tabs, { columns: [null], rows: [27, null] })?.reason).toContain('label tabs');
    expect(refusal(tabs, { columns: [54, null], rows: [null, null] })).toBeNull();
  });

  it('refuses a grid that the generator would leave without its thick dividers', () => {
    const thick = bin({
      width: 2,
      compartments: { ...bin().compartments, thickness: 2.6 },
    });
    const columns = [...new Array<number>(10).fill(5), null];
    const plan = planCompartmentSizes(thick, { columns, rows: [null] });
    if (isOk(plan)) {
      const { innerW, innerD } = dividedInterior(thick);
      expect(dividersFit(plan.value, innerW, innerD)).toBe(true);
    } else expect(plan.error.reason).toContain('thinner dividers');
  });

  it('refuses a spacer, which has no floor to divide', () => {
    const spacer = bin({ base: { ...bin().base, spacer: true } });
    expect(refusal(spacer, { columns: [30, null], rows: [null] })?.reason).toContain('base.spacer');
  });

  it('names the grid limit of this bin, not the one of the designer', () => {
    const narrow = bin({ width: 1 });
    const problem = refusal(narrow, { columns: [5, 5, 5, null], rows: [null] });
    expect(problem?.reason).toMatch(/at most [2-9] columns/);
  });

  it('refuses rows that would take the captions off full-width tabs, and its advice works', () => {
    const label = { ...bin().label, enabled: true, span: true, rowTexts: ['Front', 'Back'] };
    const { innerD } = dividedInterior(bin());
    // A quarter of the depth stands on a line of four rows, and of no fewer.
    const quarter = innerD / 4 - bin().compartments.thickness / 2;
    const sizes = { columns: [null], rows: [quarter, null] };
    expect(refusal(bin({ label }), sizes)?.reason).toContain('label.rowTexts');
    expect(refusal(bin({ label: { ...label, rowTexts: [] } }), sizes)).toBeNull();
    expect(refusal(bin({ label: { ...label, span: false } }), sizes)).toBeNull();
    expect(refusal(bin({ label }), { columns: [null], rows: [null, null] })).toBeNull();
  });

  it('refuses a bin with no fixed dividers', () => {
    const sizes = { columns: [30, null], rows: [null] };
    expect(refusal(bin({ style: 'slotted' }), sizes)?.reason).toContain('style');
    expect(refusal(bin({ style: 'solid' }), sizes)?.reason).toContain('style');
  });
});

describe('compartmentSizeText', () => {
  it('lists no sizes for a leaning divider, so a card shows that sizing drops the lean', () => {
    const params = planned(bin(), { columns: [54, null], rows: [null] });
    expect(compartmentSizeText(params)?.columns).toMatch(/^54 \| /);
    const [wall] = params.compartments.dividerOverrides ?? [];
    const leaning = {
      ...params,
      compartments: { ...params.compartments, dividerOverrides: [{ ...wall, rakeDeg: 10 }] },
    };
    expect(compartmentSizeText(leaning)).toBeNull();
  });
});

describe('compartmentSizeTable', () => {
  it('reads back the sizes that were planned, with ids from the front left', () => {
    const table = compartmentSizeTable(planned(bin(), { columns: [20, null], rows: [27, null] }));
    expect(table?.columns[0]).toBeCloseTo(20, 2);
    expect(table?.rows[0]).toBeCloseTo(27, 2);
    expect(table?.ids).toEqual([0, 1, 2, 3]);
  });

  it('has no sizes for merged compartments', () => {
    const merged = { cols: 2, rows: 2, thickness: 1.2, cells: [0, 0, 1, 2] };
    expect(compartmentSizeTable(bin({ compartments: merged }))).toBeNull();
  });
});

describe('refusals', () => {
  it('names the kind of a refusal and the room there is', () => {
    const params = bin();
    const { innerW } = dividedInterior(params);
    expect(refusal(params, { columns: [innerW, null], rows: [null] })?.refusal).toEqual({
      kind: 'noRoom',
      roomMm: innerW - params.compartments.thickness,
    });
    expect(refusal(params, { columns: [2, null], rows: [null] })?.refusal.kind).toBe('tooSmall');
  });

  it('says which bins take no sizes', () => {
    const { base } = DEFAULT_BIN_PARAMS;
    expect(compartmentSizeBlocker(bin())).toBeNull();
    expect(compartmentSizeBlocker(bin({ style: 'slotted' }))?.refusal.kind).toBe('notDivided');
    expect(compartmentSizeBlocker(bin({ base: { ...base, spacer: true } }))?.refusal.kind).toBe(
      'noInside'
    );
  });
});
