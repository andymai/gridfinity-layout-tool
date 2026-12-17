import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { resolveTrayRoom } from './trayRoom';

const INTERIOR = { innerW: 120, innerD: 80, interiorHeight: 40, collarHeight: 0 };
const TRAY = { restZ: 20, topZ: 30 };
const CLEARANCE = DEFAULT_BIN_PARAMS.slide.clearanceMm;

function roomOf(
  compartments: Partial<BinParams['compartments']> = {},
  params: Partial<BinParams> = {},
  tray = TRAY
) {
  return resolveTrayRoom(
    {
      ...DEFAULT_BIN_PARAMS,
      ...params,
      compartments: { ...DEFAULT_BIN_PARAMS.compartments, thickness: 1.2, ...compartments },
    },
    INTERIOR,
    tray
  );
}

const THREE_COLUMNS = { cols: 3, rows: 1, cells: [0, 1, 2] };
const spansOf = (...args: Parameters<typeof roomOf>): number[][] =>
  roomOf(...args)
    .dividers.map(({ from, to }) => [from, to])
    .sort(([a], [b]) => a - b);
const close = (...pairs: [number, number][]): unknown[] =>
  pairs.map((pair) => pair.map((value) => expect.closeTo(value, 6)));

describe('the dividers beside a tray', () => {
  it('are none in an open bin, and none that end below the tray', () => {
    expect(spansOf()).toEqual([]);
    expect(spansOf({ ...THREE_COLUMNS, dividerHeight: TRAY.restZ })).toEqual([]);
    expect(spansOf({ ...THREE_COLUMNS, dividerHeight: TRAY.restZ + 1 })).toHaveLength(2);
  });

  it('stand on the lines of the grid, except inside a merged compartment', () => {
    expect(spansOf(THREE_COLUMNS)).toEqual(close([-20.6, -19.4], [19.4, 20.6]));
    expect(spansOf({ ...THREE_COLUMNS, cells: [0, 1, 1] })).toEqual(close([-20.6, -19.4]));
  });

  it('do not count once they have openings, which can let the tray through', () => {
    const { walls } = DEFAULT_BIN_PARAMS;
    const opened = (enabled: boolean, interior: boolean) =>
      spansOf(THREE_COLUMNS, {
        walls: { ...walls, enabled, interior: { ...walls.interior, enabled: interior } },
      });
    expect(opened(true, true)).toEqual([]);
    expect(opened(true, false)).toHaveLength(2);
    expect(opened(false, true)).toHaveLength(2);
  });

  it('take the whole width of their cells when they run across the bin', () => {
    expect(spansOf({ cols: 1, rows: 2, cells: [0, 1] })).toEqual(close([-60, 60]));
    // Only the left column is split, and a divider closes it off from the rest.
    expect(spansOf({ cols: 2, rows: 2, cells: [0, 1, 2, 1] })).toEqual(
      close([-60, -0.6], [-0.6, 0.6])
    );
  });

  it('are where a shift or a tilt moves them to', () => {
    const shifted = (offsetStart: number, offsetEnd: number) =>
      spansOf({
        ...THREE_COLUMNS,
        cells: [0, 1, 1],
        dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart, offsetEnd }],
      });
    expect(shifted(-5, -5)).toEqual(close([-25.6, -24.4]));
    const half = 0.6 * Math.hypot(1, 12 / 80);
    const reach = (12 / 80) * (40 - CLEARANCE);
    expect(shifted(-6, 6)).toEqual(close([-20 - reach - half, -20 + reach + half]));
  });

  it('end square to themselves where they are added to the bin', () => {
    // It leaves the middle before the tray's back edge, so one corner of its end counts.
    const [, angled] = spansOf({
      cols: 3,
      rows: 2,
      cells: [0, 1, 1, 2, 2, 2],
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -10, offsetEnd: 10 }],
    });
    const length = Math.hypot(20, 40);
    expect(angled[1]).toBeCloseTo(-10 + (0.6 * 40) / length, 6);
  });

  it('reach past their cells between two rows that are angled', () => {
    const [row] = spansOf({
      cols: 1,
      rows: 2,
      cells: [0, 1],
      dividerHeight: 35,
      dividerOverrides: [{ compartmentA: 0, compartmentB: 1, offsetStart: -20, offsetEnd: 20 }],
    });
    const past = (0.6 * 40) / Math.hypot(40, 120);
    expect(row).toEqual(close([-60 - past, 60 + past])[0]);
  });

  it('are left out where they stand in front of the tray or behind it', () => {
    const low = { offsetStart: -39.5, offsetEnd: -39.5 };
    const behind = (clearanceMm: number) =>
      spansOf(
        {
          cols: 1,
          rows: 2,
          cells: [0, 1],
          dividerHeight: 35,
          dividerOverrides: [{ compartmentA: 0, compartmentB: 1, ...low }],
        },
        { slide: { ...DEFAULT_BIN_PARAMS.slide, clearanceMm } }
      );
    expect(behind(0.5)).toHaveLength(1);
    expect(behind(1.5)).toEqual([]);
  });

  it('take the walls in that join a shifted divider to the ones at its ends', () => {
    // 0 | 1 1 in front and 2 | 1 1 behind it, where the front divider moved.
    const cells = [0, 1, 1, 2, 1, 1];
    const dividerOverrides = [{ compartmentA: 0, compartmentB: 1, offsetStart: 30, offsetEnd: 30 }];
    expect(spansOf({ cols: 3, rows: 2, cells, dividerOverrides })).toContainEqual(
      close([-20.6, 10.6])[0]
    );
  });

  describe('that lean', () => {
    const HALF = 0.6 * Math.SQRT2;
    const leaning = (tray?: typeof TRAY): number[][] =>
      spansOf(
        {
          ...THREE_COLUMNS,
          cells: [0, 1, 1],
          dividerOverrides: [
            { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0, rakeDeg: 45 },
          ],
        },
        {},
        tray
      );

    it('stand where they are between the underside and the top of the tray', () => {
      expect(leaning()).toEqual(close([-20 + 10 - HALF, -20 + 20 + HALF]));
    });

    it('count up to their own top beside a taller tray', () => {
      expect(leaning({ restZ: 20, topZ: 60 })).toEqual(close([-20 - HALF, HALF]));
    });
  });
});

describe('the corners beside a tray', () => {
  const corners = (...args: Parameters<typeof roomOf>): number[] => {
    const { wallCornerMm, dividerCornerMm } = roomOf(...args);
    return [wallCornerMm, dividerCornerMm];
  };
  const shell = expect.closeTo(2.55, 9);

  it('are round where walls meet, and sharp beside a divider', () => {
    expect(corners()).toEqual([shell, 0]);
    expect(corners(THREE_COLUMNS)).toEqual([shell, 0]);
  });

  it('are as round as the fillet is built, not as it is asked for', () => {
    expect(corners({}, { interiorFilletMm: 1 })).toEqual([shell, shell]);
    expect(corners({}, { interiorFilletMm: 8 })).toEqual([8, 8]);
    const built = expect.closeTo((40 - 1.2 - 0.2) / 2, 9);
    expect(corners(THREE_COLUMNS, { interiorFilletMm: 30 })).toEqual([built, built]);
  });

  it('follow the compartment in the middle, where the tray stands', () => {
    const cells = [0, 1, 1, 1, 1, 1];
    expect(corners({ cols: 6, rows: 1, cells }, { interiorFilletMm: 15 })).toEqual([15, 15]);
  });

  it('are no rounder beside a shifted divider than its compartment is deep or wide', () => {
    const cells = [0, 1, 1, 1];
    const moved = [{ compartmentA: 0, compartmentB: 1, offsetStart: 0.1, offsetEnd: 0.1 }];
    const flat = { ...INTERIOR, innerD: 18 };
    const built = expect.closeTo((18 - 0.2) / 2, 9);
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      interiorFilletMm: 15,
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 4,
        rows: 1,
        cells,
        dividerOverrides: moved,
      },
    };
    expect(resolveTrayRoom(params, flat, TRAY)).toMatchObject({
      wallCornerMm: built,
      dividerCornerMm: built,
    });
  });

  it('leave a fillet out that has no room above a raised floor', () => {
    const cells = [0, 1, 1, 1, 1, 1];
    const raisedTo = (floorRaises: Array<number | null>) =>
      corners(
        { cols: 6, rows: 1, cells, dividerHeight: 21, floorRaises },
        { interiorFilletMm: 10 }
      );
    expect(raisedTo([null, 19])).toEqual([shell, 0]);
    expect(raisedTo([null, 5])).toEqual([10, 10]);
    expect(raisedTo([19, null])).toEqual([10, 10]);
  });

  it('stay behind a divider that is added to the bin, and not behind one that is left standing', () => {
    const behind = (dividerHeight?: number) =>
      roomOf({ ...THREE_COLUMNS, dividerHeight }).cornerBehindDividerMm;
    expect(behind(35)).toEqual(shell);
    expect(behind()).toBe(0);
  });

  it('leave a fillet out that ends below the tray', () => {
    const low = { ...THREE_COLUMNS, dividerHeight: TRAY.restZ };
    expect(corners(low, { interiorFilletMm: 8 })).toEqual([shell, 0]);
  });
});
