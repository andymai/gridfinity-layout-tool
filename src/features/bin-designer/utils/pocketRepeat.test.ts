import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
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
const set = (value: unknown, of: Cutout = pocket()) => {
  const made = repeatPatch(of, value, floor);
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

  it('writes a ring about the pocket, and keeps the fields that the value leaves out', () => {
    const middle = pocket('circle', { x: 55, y: 35 });
    const made = set({ mode: 'radial', count: 6, radius: 20 }, middle) as Partial<Cutout>;
    expect(made.array).toMatchObject({ mode: 'radial', count: 6, radius: 20, startAngle: 0 });
    expect(expandCutoutArray({ ...middle, ...made })).toHaveLength(6);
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

  it.each<[unknown, RegExp, Cutout?]>([
    [{ ...grid, cols: 7 }, /the floor holds 6 columns with these rows, and 3 rows/],
    [{ ...grid, rows: 4 }, /and 3 rows with these columns/],
    [{ ...grid, cols: 50, rows: 50, pitchX: 1, pitchY: 1 }, /400 copies at most/],
    [{ mode: 'radial', count: 6, radius: 20 }, /a radius of 10 mm at most stays on the floor/],
    [{ ...grid, cols: 0 }, /^repeat cols: /],
    [{ ...grid, extra: 1 }, /^repeat /],
    [grid, /shape path takes no repeat/, pocket('path')],
    [grid, /in a group takes no repeat/, pocket('circle', { groupId: 'g' })],
  ])('refuses %j', (value, reason, of) => {
    expect(set(value, of)).toMatch(reason);
  });
});
