import { describe, it, expect } from 'vitest';
import { CONSTRAINTS } from '@/core/constants';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import { getEligibleDividers } from './compartments';
import { compartmentCavityExact } from './compartmentDimensions';
import { getDividerGeometry, getInteriorDims } from './dividerAngle';
import {
  planCompartmentResize,
  resizedDividerOverrides,
  type ResizeAxis,
  type ResizeWall,
} from './compartmentResize';
import { cutInterior } from '@/test/cutInterior';

// A 2×5 bin, the shape from the original request.
const params: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 5 };
const { innerW, innerD } = getInteriorDims(params);

function grid(cols: number, rows: number, cells: number[]): CompartmentConfig {
  return { cols, rows, thickness: 1.2, cells };
}

function wallsOf(config: CompartmentConfig): ResizeWall[] {
  const envelope = { ...params, compartments: config, dividerHeightMm: 30 };
  return getEligibleDividers(config).map((d) => ({
    ...d,
    geometry: getDividerGeometry(envelope, config, d),
  }));
}

function plan(config: CompartmentConfig, id: number, axis: ResizeAxis, walls = wallsOf(config)) {
  return planCompartmentResize(config, id, axis, cutInterior(config, innerW, innerD), walls);
}

function resize(config: CompartmentConfig, id: number, axis: ResizeAxis, mm: number) {
  const p = plan(config, id, axis);
  if (!p) throw new Error('expected a resize plan');
  const sizeOf = (next: CompartmentConfig): number => sizeIn(next, id, axis);
  return { ...config, dividerOverrides: resizedDividerOverrides(config, p, mm, sizeOf) };
}

function sizeIn(config: CompartmentConfig, id: number, axis: ResizeAxis): number {
  const interior = cutInterior(config, innerW, innerD);
  return compartmentCavityExact(config, id, interior)?.[axis] ?? Number.NaN;
}

function widthOf(config: CompartmentConfig, id: number): number {
  return sizeIn(config, id, 'width');
}

// Three compartments side by side, two grid cells each.
const row = grid(6, 1, [0, 0, 1, 1, 2, 2]);

describe('planCompartmentResize', () => {
  it('sizes two compartments to 23 mm and leaves the rest to the third', () => {
    const first = resize(row, 0, 'width', 23);
    const second = resize(first, 1, 'width', 23);

    expect(widthOf(second, 0)).toBeCloseTo(23, 2);
    expect(widthOf(second, 1)).toBeCloseTo(23, 2);
    const walls = 2 * row.thickness;
    expect(widthOf(second, 2)).toBeCloseTo(innerW - 46 - walls, 2);
  });

  it('moves the far wall first, so a sized neighbour on the near side keeps its size', () => {
    const first = resize(row, 0, 'width', 23);
    expect(plan(first, 1, 'width')?.direction).toBe(1);
    expect(widthOf(resize(first, 1, 'width', 30), 0)).toBeCloseTo(23, 2);
  });

  it('moves the near wall when the far side is the bin wall', () => {
    const p = plan(row, 2, 'width');
    expect(p?.direction).toBe(-1);
    expect(widthOf(resize(row, 2, 'width', 20), 2)).toBeCloseTo(20, 2);
  });

  it('cannot change a size that the bin walls set on both sides', () => {
    expect(plan(row, 0, 'depth')).toBeNull();
  });

  it('skips a side whose neighbour is not in the movable walls', () => {
    const onlyFirstWall = wallsOf(row).filter((w) => w.compartmentB === 1);
    expect(plan(row, 2, 'width', onlyFirstWall)).toBeNull();
    expect(plan(row, 1, 'width', onlyFirstWall)?.direction).toBe(-1);
  });

  it('clamps to the range the neighbour can give up', () => {
    const p = plan(row, 0, 'width');
    if (!p) throw new Error('expected a resize plan');
    expect(widthOf(resize(row, 0, 'width', 1000), 0)).toBeCloseTo(p.maxMm, 2);
    expect(p.minMm).toBeGreaterThan(0);
  });

  it('refuses a side that meets another wall at a T-junction', () => {
    // A tall compartment on the left with two stacked neighbours on the right:
    // the wall between those two keeps its grid endpoint, so a moved side
    // would open a gap between them.
    expect(plan(grid(2, 2, [0, 1, 0, 2]), 0, 'width')).toBeNull();
    // A neighbour taller than the compartment: the compartment's own top wall
    // keeps its grid endpoint.
    expect(plan(grid(2, 2, [0, 1, 2, 1]), 0, 'width')).toBeNull();
    expect(plan(grid(2, 2, [0, 1, 2, 1]), 1, 'width')).toBeNull();
  });

  it('keeps every pocket at the minimum size after earlier edits moved its walls', () => {
    const first = resize(row, 0, 'width', 40);
    const p = plan(first, 1, 'width');
    if (!p) throw new Error('expected a resize plan');
    expect(p.minMm).toBeGreaterThanOrEqual(DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE);
    expect(p.maxMm).toBeLessThanOrEqual(
      widthOf(first, 1) + widthOf(first, 2) - DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE + 1e-6
    );

    const squeezed = resize(first, 1, 'width', 0);
    expect(widthOf(squeezed, 1)).toBeGreaterThanOrEqual(
      DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE - 1e-6
    );
    const widened = resize(first, 1, 'width', 1000);
    expect(widthOf(widened, 2)).toBeGreaterThanOrEqual(
      DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE - 1e-6
    );
  });

  it('refuses the second edit at a four-way junction once the first moved a wall there', () => {
    const quad = grid(2, 2, [0, 1, 2, 3]);
    const widened = resize(quad, 0, 'width', 23);
    expect(widthOf(widened, 0)).toBeCloseTo(23, 2);
    expect(plan(widened, 0, 'depth')).toBeNull();
    expect(plan(widened, 2, 'width')).toBeNull();
  });

  it('refuses a side whose compartment or neighbour has a leaning wall', () => {
    const leaning: CompartmentConfig = {
      ...row,
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0, rakeDeg: 30 },
      ],
    };
    expect(plan(leaning, 1, 'width')).toBeNull();
    expect(plan(leaning, 0, 'width')).toBeNull();
    expect(plan(leaning, 2, 'width')).toBeNull();
  });

  it('keeps the wall offsets inside the limit that share validation enforces', () => {
    const wide: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      width: DESIGNER_CONSTRAINTS.MAX_DIMENSION,
      depth: 1,
      gridUnitMm: CONSTRAINTS.GRID_UNIT_MM_MAX,
    };
    const dims = getInteriorDims(wide);
    const pair = grid(2, 1, [0, 1]);
    const walls = getEligibleDividers(pair).map((d) => ({
      ...d,
      geometry: getDividerGeometry({ ...wide, compartments: pair, dividerHeightMm: 30 }, pair, d),
    }));
    const p = planCompartmentResize(
      pair,
      0,
      'width',
      cutInterior(pair, dims.innerW, dims.innerD),
      walls
    );
    if (!p) throw new Error('expected a resize plan');
    for (const target of [0, 23, 10_000]) {
      const sizeOf = (next: CompartmentConfig): number =>
        compartmentCavityExact(next, 0, cutInterior(next, dims.innerW, dims.innerD))?.width ??
        Number.NaN;
      for (const o of resizedDividerOverrides(pair, p, target, sizeOf)) {
        expect(Math.abs(o.offsetStart)).toBeLessThanOrEqual(
          DESIGNER_CONSTRAINTS.MAX_DIVIDER_OFFSET_MM
        );
        expect(Math.abs(o.offsetEnd)).toBeLessThanOrEqual(
          DESIGNER_CONSTRAINTS.MAX_DIVIDER_OFFSET_MM
        );
      }
    }
  });

  it('moves the near wall when the far side has no room left', () => {
    const narrow = grid(12, 1, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
    const rightSized = resize(narrow, 2, 'width', 5);
    const leftGrown = resize(rightSized, 0, 'width', 1000);
    const p = plan(leftGrown, 1, 'width');
    expect(p?.direction).toBe(-1);
    expect(p ? p.maxMm - p.minMm : 0).toBeGreaterThan(1);
  });

  it.each([
    ['cut pockets to separate walls', 3, [-15, 15], 5],
    ['separate walls to cut pockets', 2, [-35, -5], 26],
  ] as const)('reaches the size where the move goes from %s', (_title, cols, ends, target) => {
    const bin: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2 };
    const dims = getInteriorDims(bin);
    const at = (next: CompartmentConfig) => cutInterior(next, dims.innerW, dims.innerD);
    const sizeOf = (next: CompartmentConfig): number =>
      compartmentCavityExact(next, 0, at(next))?.width ?? Number.NaN;
    const [offsetStart, offsetEnd] = ends;
    const cells = Array.from({ length: cols * 2 }, (_, id) => id);
    const tilted: CompartmentConfig = {
      ...grid(cols, 2, cells),
      thickness: 2.6,
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart, offsetEnd }],
    };
    const walls = getEligibleDividers(tilted).map((d) => ({
      ...d,
      geometry: getDividerGeometry(
        { ...bin, compartments: tilted, dividerHeightMm: 30 },
        tilted,
        d
      ),
    }));
    const p = planCompartmentResize(tilted, 0, 'width', at(tilted), walls);
    if (!p) throw new Error('expected a resize plan');
    const resized = {
      ...tilted,
      dividerOverrides: resizedDividerOverrides(tilted, p, target, sizeOf),
    };
    expect(at(resized).cavities === null).toBe(at(tilted).cavities !== null);
    expect(sizeOf(resized)).toBeCloseTo(target, 2);
  });

  it('keeps an existing angle on the moved wall', () => {
    const tilted: CompartmentConfig = {
      ...row,
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -2, offsetEnd: 2 }],
    };
    const resized = resize(tilted, 0, 'width', widthOf(tilted, 0) + 3);
    const wall = resized.dividerOverrides?.[0];
    expect(wall ? wall.offsetEnd - wall.offsetStart : Number.NaN).toBeCloseTo(4, 2);
  });

  it('sets a depth by moving the back wall', () => {
    const column = grid(1, 3, [0, 1, 2]);
    const resized = resize(column, 0, 'depth', 50);
    expect(
      compartmentCavityExact(resized, 0, cutInterior(resized, innerW, innerD))?.depth
    ).toBeCloseTo(50, 2);
  });
});
