import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { resolveTrayRoom } from './trayRoom';

const INTERIOR = { innerW: 120, innerD: 80, interiorHeight: 40, collarHeight: 0 };
const TRAY = { restZ: 20, topZ: 30 };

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
  roomOf(...args).dividers.map(({ from, to }) => [from, to]);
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

  it('take the whole width of their cells when they run across the bin', () => {
    expect(spansOf({ cols: 1, rows: 2, cells: [0, 1] })).toEqual(close([-60, 60]));
    // Only the left column is split, and a divider closes it off from the rest.
    expect(spansOf({ cols: 2, rows: 2, cells: [0, 1, 2, 1] })).toEqual(
      close([-0.6, 0.6], [-0.6, 0.6], [-60, 0])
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
    expect(shifted(-6, 6)).toEqual(close([-26 - half, -14 + half]));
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

  it('leave a fillet out that ends below the tray', () => {
    const low = { ...THREE_COLUMNS, dividerHeight: TRAY.restZ };
    expect(corners(low, { interiorFilletMm: 8 })).toEqual([shell, 0]);
  });
});
