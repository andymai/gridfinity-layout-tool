import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { DrawerOutline, Layout, StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { centerGrid, centerWholeCells, gridWrites, plateGridOf } from './centerGrid';
import type { PlateGrid } from './centerGrid';

const grid = (over: Partial<PlateGrid> = {}): PlateGrid => ({
  width: 10,
  depth: 8,
  gridUnitMm: 42,
  gridUnitMmY: 42,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  ...over,
});

describe('centerGrid', () => {
  it('evens the margins of each axis and keeps the plate size', () => {
    expect(
      centerGrid(grid({ paddingLeft: 12, paddingRight: 4, paddingFront: 0, paddingBack: 5 }))
    ).toMatchObject({
      width: 10,
      depth: 8,
      paddingLeft: 8,
      paddingRight: 8,
      paddingFront: 2.5,
      paddingBack: 2.5,
    });
  });

  it('leaves margins that differ by a rounding step alone', () => {
    const even = { paddingLeft: 3.76, paddingRight: 3.75 };
    expect(centerGrid(grid(even))).toMatchObject(even);
  });

  it('fills a measured drawer when the plate has no margin', () => {
    expect(centerGrid(grid({ measured: { width: 436, depth: 350 } }))).toMatchObject({
      paddingLeft: 8,
      paddingRight: 8,
      paddingFront: 7,
      paddingBack: 7,
    });
  });

  it('adds no margin where the drawer has room for one more cell', () => {
    expect(centerGrid(grid({ measured: { width: 520, depth: 350 } }))).toMatchObject({
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 7,
    });
  });

  it('keeps the clearance of a plate smaller than its drawer', () => {
    expect(
      centerGrid(grid({ paddingLeft: 14, paddingRight: 0, measured: { width: 436, depth: 336 } }))
    ).toMatchObject({ paddingLeft: 7, paddingRight: 7 });
  });

  it('shrinks margins that run past the measured drawer', () => {
    expect(
      centerGrid(grid({ paddingLeft: 30, paddingRight: 0, measured: { width: 436, depth: 336 } }))
    ).toMatchObject({ paddingLeft: 8, paddingRight: 8 });
  });
});

describe('centerWholeCells', () => {
  it('is null for a grid with no half cell', () => {
    expect(centerWholeCells(grid())).toBeNull();
  });

  it('turns the half cell into margin on both sides', () => {
    expect(
      centerWholeCells(grid({ width: 10.5, paddingLeft: 6, paddingRight: 2, paddingFront: 4 }))
    ).toMatchObject({
      width: 10,
      depth: 8,
      paddingLeft: 14.5,
      paddingRight: 14.5,
      paddingFront: 2,
      paddingBack: 2,
    });
  });

  it('uses the pitch of each axis', () => {
    expect(centerWholeCells(grid({ depth: 8.5, gridUnitMmY: 50 }))).toMatchObject({
      depth: 8,
      paddingFront: 12.5,
      paddingBack: 12.5,
      paddingLeft: 0,
    });
  });

  it('fills the measured drawer with the freed half cell', () => {
    expect(
      centerWholeCells(grid({ width: 10.5, measured: { width: 451, depth: 336 } }))
    ).toMatchObject({ width: 10, paddingLeft: 15.5, paddingRight: 15.5 });
  });

  it('keeps a part of a cell that is not a half, since the bins move in half steps only', () => {
    expect(centerWholeCells(grid({ width: 4.25 }))).toBeNull();
    expect(centerWholeCells(grid({ width: 4.25, depth: 3.5 }))).toMatchObject({
      width: 4.25,
      depth: 3,
    });
  });

  it('is null when the freed room does not fit in the margins', () => {
    const wide = grid({ width: 4.5, paddingLeft: 100, paddingRight: 100 });
    expect(centerWholeCells(wide)).toBeNull();
    expect(centerWholeCells({ ...wide, paddingRight: 79 })).toMatchObject({
      paddingLeft: 100,
      paddingRight: 100,
    });
  });

  it('never leaves an axis with no cell', () => {
    expect(centerWholeCells(grid({ width: 0.5 }))).toBeNull();
    expect(centerWholeCells(grid({ width: 0.5, depth: 8.5 }))).toMatchObject({
      width: 0.5,
      depth: 8,
    });
  });
});

const layoutWith = (
  drawer: Partial<Layout['drawer']>,
  params: Partial<StoredBaseplateParams> = {}
): { layout: Layout; params: StoredBaseplateParams } => {
  const base = createTestLayout();
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, ...params };
  return {
    layout: { ...base, drawer: { ...base.drawer, ...drawer }, baseplateParams: stored },
    params: stored,
  };
};

const OUTLINE: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 100 },
    { x: 100, y: 100 },
    { x: 100, y: 200 },
    { x: 0, y: 200 },
  ].map(({ x, y }) => ({ x: mm(x), y: mm(y) })),
};

describe('plateGridOf', () => {
  const size = { width: gridUnits(10.5), depth: gridUnits(8) };
  const measuredMm = { width: 451, depth: 340 };

  it('reads the drawer for a synced plate', () => {
    const { layout, params } = layoutWith({ ...size, measuredMm });
    expect(plateGridOf(layout, params)).toMatchObject({
      width: 10.5,
      depth: 8,
      measured: { width: 451, depth: 340 },
    });
  });

  it('reads the own size of a plate that does not sync', () => {
    const { layout, params } = layoutWith(
      { ...size, measuredMm, outline: OUTLINE },
      { syncWithLayout: false, baseplateWidth: gridUnits(6), baseplateDepth: gridUnits(4.5) }
    );
    const read = plateGridOf(layout, params);
    expect(read).toMatchObject({ width: 6, depth: 4.5 });
    expect(read?.measured).toBeUndefined();
  });

  it('is null for a shaped drawer, whose margins the shape sets', () => {
    const { layout, params } = layoutWith({ ...size, outline: OUTLINE });
    expect(plateGridOf(layout, params)).toBeNull();
  });
});

describe('gridWrites', () => {
  const whole = (layout: Layout, params: StoredBaseplateParams) => {
    const read = plateGridOf(layout, params);
    const centered = read && centerWholeCells(read);
    if (!centered) throw new Error('no whole-cell grid');
    return gridWrites(layout, params, centered);
  };
  const size = { width: gridUnits(10.5), depth: gridUnits(8.5) };

  it('resizes the drawer of a synced plate and leaves the bins in place', () => {
    const { layout, params } = layoutWith(size);
    const writes = whole(layout, params);
    expect(writes.drawer).toEqual({ width: 10, depth: 8 });
    expect(writes.params).toMatchObject({ paddingLeft: 10.5, paddingAnchor: 'c' });
    expect(writes.params.baseplateWidth).toBeUndefined();
  });

  it('moves the bins with the cells when the half cell comes first', () => {
    const { layout, params } = layoutWith({ ...size, fractionalEdgeX: 'start' });
    expect(whole(layout, params).drawer).toEqual({
      width: 10,
      depth: 8,
      shiftBins: { x: -0.5, y: 0 },
    });
  });

  it('resizes only the plate when it does not sync', () => {
    const { layout, params } = layoutWith(
      { ...size, fractionalEdgeX: 'start' },
      { syncWithLayout: false, baseplateWidth: gridUnits(6.5), baseplateDepth: gridUnits(4) }
    );
    const writes = whole(layout, params);
    expect(writes.drawer).toBeNull();
    expect(writes.params).toMatchObject({
      baseplateWidth: 6,
      baseplateDepth: 4,
      paddingLeft: 10.5,
    });
  });

  it('writes no drawer size when only the margins change', () => {
    const { layout, params } = layoutWith(size, { paddingLeft: mm(6) });
    const read = plateGridOf(layout, params);
    if (read === null) throw new Error('no grid');
    const writes = gridWrites(layout, params, centerGrid(read));
    expect(writes.drawer).toBeNull();
    expect(writes.params).toMatchObject({ paddingLeft: 3, paddingRight: 3 });
  });
});
