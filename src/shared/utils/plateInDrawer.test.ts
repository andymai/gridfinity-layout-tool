import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { Layout, StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import {
  plateFollowsDrawer,
  plateMeetsDrawer,
  plateThatFillsDrawer,
  plateThatFollows,
} from './plateInDrawer';

interface Setup {
  readonly grid?: readonly [number, number];
  readonly measured?: readonly [number, number];
  readonly params?: Partial<StoredBaseplateParams>;
}

function layoutOf({ grid = [10, 8], measured, params }: Setup): Layout {
  const base = createTestLayout();
  return {
    ...base,
    drawer: {
      ...base.drawer,
      width: gridUnits(grid[0]),
      depth: gridUnits(grid[1]),
      ...(measured ? { measuredMm: { width: measured[0], depth: measured[1] } } : {}),
    },
    ...(params ? { baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params } } : {}),
  };
}

const margins = (x: number, y: number): Partial<StoredBaseplateParams> => ({
  paddingLeft: mm(x),
  paddingRight: mm(x),
  paddingFront: mm(y),
  paddingBack: mm(y),
});

describe('plateThatFillsDrawer', () => {
  it('fills the gap around a grid that fits, half on each side', () => {
    expect(plateThatFillsDrawer(layoutOf({ measured: [430, 345] }))).toMatchObject({
      ...margins(5, 4.5),
      paddingAnchor: 'c',
    });
  });

  it('keeps the other settings of the plate', () => {
    const params = { magnetHoles: true, lightweight: false };

    expect(plateThatFillsDrawer(layoutOf({ params, measured: [430, 345] }))).toMatchObject(params);
  });

  it('never makes a plate that is larger than the drawer', () => {
    const measured = [430.017, 345.333] as const;
    const next = plateThatFillsDrawer(layoutOf({ measured }));

    expect(next).not.toBeNull();
    if (next === null) return;
    expect(420 + next.paddingLeft + next.paddingRight).toBeLessThanOrEqual(measured[0]);
    expect(336 + next.paddingFront + next.paddingBack).toBeLessThanOrEqual(measured[1]);
  });

  it('puts the whole gap where the anchor leaves it', () => {
    const params = { paddingAnchor: 'bl' } as const;

    expect(plateThatFillsDrawer(layoutOf({ params, measured: [430, 345] }))).toMatchObject({
      paddingLeft: 0,
      paddingRight: 10,
      paddingFront: 0,
      paddingBack: 9,
      paddingAnchor: 'bl',
    });
  });

  it('keeps an uneven split', () => {
    const params = { ...margins(0, 4.5), paddingRight: mm(10), paddingAnchor: 'custom' as const };

    expect(plateThatFillsDrawer(layoutOf({ params, measured: [440, 345] }))).toMatchObject({
      paddingLeft: 0,
      paddingRight: 20,
      paddingFront: 4.5,
      paddingBack: 4.5,
    });
  });

  it('stays even when an odd gap was split a hundredth apart', () => {
    const params = { ...margins(5, 4.5), paddingRight: mm(5.01) };

    expect(plateThatFillsDrawer(layoutOf({ params, measured: [460, 345] }))).toMatchObject({
      paddingLeft: 20,
      paddingRight: 20,
    });
  });

  it.each([
    ['the drawer has room for another unit', { measured: [600, 345] as const }],
    ['the grid is larger than the drawer', { measured: [400, 345] as const }],
    ['the drawer has no measurement', {}],
    [
      'the plate has its own size',
      { params: { syncWithLayout: false }, measured: [430, 345] as const },
    ],
  ])('is null when %s', (_name, setup) => {
    expect(plateThatFillsDrawer(layoutOf(setup))).toBeNull();
  });

  it('is null for a shaped drawer', () => {
    const layout = layoutOf({ measured: [430, 345] });
    const outline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 420, y: 0 },
        { x: 420, y: 200 },
        { x: 0, y: 336 },
      ],
    };

    expect(plateThatFillsDrawer({ ...layout, drawer: { ...layout.drawer, outline } })).toBeNull();
  });
});

describe('plateFollowsDrawer', () => {
  it.each([
    ['a plate with no margins', {}],
    ['a plate that fills its drawer', { params: margins(5, 4.5), measured: [430, 345] as const }],
  ])('is true for %s', (_name, setup) => {
    expect(plateFollowsDrawer(layoutOf(setup))).toBe(true);
  });

  it.each([
    ['margins set by hand', { params: margins(3, 3), measured: [430, 345] as const }],
    ['margins set to zero by hand', { params: { paddingAnchor: 'custom' as const } }],
  ])('is false for %s', (_name, setup) => {
    expect(plateFollowsDrawer(layoutOf(setup))).toBe(false);
  });
});

describe('plateMeetsDrawer', () => {
  it('is true for a plate that reaches the walls', () => {
    expect(plateMeetsDrawer(layoutOf({ params: margins(5, 4.5), measured: [430, 345] }))).toBe(
      true
    );
  });

  it.each([
    ['the drawer has no measurement', { params: margins(5, 4.5) }],
    ['one side has a gap', { params: margins(5, 0), measured: [430, 345] as const }],
    ['the grid alone fills the drawer', { params: margins(0, 0), measured: [420, 336] as const }],
    [
      'the plate has its own size',
      { params: { ...margins(5, 4.5), syncWithLayout: false }, measured: [430, 345] as const },
    ],
  ])('is false when %s', (_name, setup) => {
    expect(plateMeetsDrawer(layoutOf(setup))).toBe(false);
  });
});

describe('plateThatFollows', () => {
  it('fills the gap when the grid fits the drawer', () => {
    expect(plateThatFollows(layoutOf({ measured: [430, 345] }))).toMatchObject(margins(5, 4.5));
  });

  it.each([
    ['the drawer has room for another unit', [500, 345]],
    ['the grid is larger than the drawer', [340, 345]],
    ['the size was cleared', undefined],
  ] as const)('has no margins while %s', (_name, measured) => {
    const params = { ...margins(5, 4.5), paddingAnchor: 'custom', magnetHoles: true } as const;
    const next = plateThatFollows(layoutOf({ measured, params }));

    expect(next).toMatchObject({ ...margins(0, 0), magnetHoles: true });
    expect(plateFollowsDrawer(layoutOf({ params: next ?? {} }))).toBe(true);
  });

  it('changes nothing when there are no margins to take away', () => {
    expect(plateThatFollows(layoutOf({ measured: [500, 345] }))).toBeNull();
  });
});
