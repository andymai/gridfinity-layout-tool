import { describe, expect, it } from 'vitest';
import { CHECK_LIMITS, CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { isErr } from '@/core/result';
import { ARRAY_MAX_PITCH, ARRAY_MIN_PITCH, expandCutoutArray } from '@/shared/utils/cutoutArray';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { MAX_ARRAY_COUNT } from '../types';
import type { Cutout, CutoutShape } from '../types';
import { repeatPatch } from './pocketRepeat';

const floor = { width: 120, depth: 80 };
const pocket = (shape: CutoutShape = 'circle', extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', shape, 10, 10, 10, 10),
  ...extra,
});
const set = (value: unknown, of: Cutout = pocket(), others = 0) => {
  const made = repeatPatch(of, value, floor, others);
  return isErr(made) ? made.error : made.value;
};
const grid = { mode: 'grid', cols: 4, rows: 2, pitchX: 20, pitchY: 30 };

describe('repeatPatch', () => {
  it('holds the limits of the Repeat section', () => {
    expect(CUTOUT_CHANGE_LIMITS.REPEAT_COUNT).toBe(MAX_ARRAY_COUNT);
    expect(CUTOUT_CHANGE_LIMITS.REPEAT_PITCH_MM).toEqual({
      min: ARRAY_MIN_PITCH,
      max: ARRAY_MAX_PITCH,
    });
  });

  it('writes rows and columns that stay on the floor', () => {
    const made = set(grid) as Partial<Cutout>;
    expect(made.array).toMatchObject(grid);
    const copies = expandCutoutArray({ ...pocket(), ...made });
    expect(copies).toHaveLength(8);
    expect(Math.max(...copies.map((c) => c.x + c.width))).toBeLessThanOrEqual(floor.width);
    expect(Math.max(...copies.map((c) => c.y + c.depth))).toBeLessThanOrEqual(floor.depth);
  });

  it('writes a ring that starts at the pocket, with each copy on the floor', () => {
    const right = pocket('circle', { x: 75, y: 35 });
    const made = set({ mode: 'radial', count: 6, radius: 20 }, right) as Partial<Cutout>;
    expect(made.array).toMatchObject({ mode: 'radial', count: 6, radius: 20, startAngle: 0 });
    const copies = expandCutoutArray({ ...right, ...made });
    expect(copies).toHaveLength(6);
    expect(Math.min(...copies.map((c) => c.x))).toBeCloseTo(35);
  });

  it('takes a repeat that fills the limit of a design', () => {
    expect(set(grid, pocket(), 392)).toHaveProperty('array');
  });

  it('names each copy in the order of the editor, and removes the names with null', () => {
    expect(CUTOUT_CHANGE_LIMITS.REPEAT_LABELS).toBe(CHECK_LIMITS.POCKET_COPIES);
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const made = set({ ...grid, labels: names }) as Partial<Cutout>;
    const copies = expandCutoutArray({ ...pocket(), ...made });
    const top = Math.max(...copies.map((c) => c.y));
    expect(
      copies
        .filter((c) => c.y === top)
        .sort((m, n) => m.x - n.x)
        .map((c) => c.label)
    ).toEqual(['a', 'b', 'c', 'd']);
    expect(copies.find((c) => c.x === 10 && c.y === 10)?.label).toBe('e');

    const short = set({ ...grid, labels: ['a'] }, pocket('circle', { label: 'bit' }));
    expect(
      expandCutoutArray({ ...pocket('circle', { label: 'bit' }), ...(short as Partial<Cutout>) })
        .map((c) => c.label)
        .filter((l) => l === 'bit')
    ).toHaveLength(7);
    expect(set({ ...grid, labels: [...names, 'i'] })).toBe(
      'labels has 9 names, and the repeat makes 8 copies.'
    );
    const named = { ...pocket(), ...made };
    expect((set({ ...grid, labels: null }, named) as Partial<Cutout>).array).not.toHaveProperty(
      'labels'
    );
    expect(set({ ...grid, labels: [7] })).toMatch(/^repeat /);
  });

  it('keeps the labels of a repeat that it changes, and removes a repeat with null', () => {
    const labelled = pocket('circle', {
      array: { ...(set(grid) as { array: NonNullable<Cutout['array']> }).array, labels: ['a'] },
    });
    expect((set({ ...grid, cols: 2 }, labelled) as Partial<Cutout>).array).toMatchObject({
      cols: 2,
      labels: ['a'],
    });
    expect(set(null, labelled)).toEqual({ array: undefined });
  });

  it.each<[unknown, RegExp, Cutout?, number?]>([
    [{ ...grid, cols: 7 }, /the floor holds 6 columns with these rows, and 3 rows/],
    [{ ...grid, rows: 4 }, /and 3 rows with these columns/],
    [{ ...grid, cols: 50, rows: 50, pitchX: 1, pitchY: 1 }, /the floor holds 8 columns/],
    [{ mode: 'radial', count: 4, radius: 10 }, /A copy of the ring would leave the floor/],
    [
      { mode: 'radial', count: 4, radius: 10, startAngle: 90 },
      /A copy of the ring would leave the floor/,
      pocket('circle', { x: 55, y: 10 }),
    ],
    [grid, /400 pocket copies at most, and its other pockets make 393/, pocket(), 393],
    [{ ...grid, cols: 0 }, /^repeat cols: /],
    [{ ...grid, extra: 1 }, /^repeat /],
    [grid, /shape path takes no repeat/, pocket('path')],
    [grid, /in a group takes no repeat/, pocket('circle', { groupId: 'g' })],
  ])('refuses %j', (value, reason, of, others) => {
    expect(set(value, of, others)).toMatch(reason);
  });
});
