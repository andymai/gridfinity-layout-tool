import { describe, expect, it } from 'vitest';
import { isErr } from '@/core/result';
import { cutoutDepthFrame, cutoutFloorRange } from '@/shared/utils/cutoutDepth';
import { depthAt, drawnSplit } from '@/shared/utils/cutoutSplit';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants';
import type { BinParams, Cutout, CutoutShape } from '../types';
import { splitPatch } from './pocketSplit';

const pocket = (shape: CutoutShape = 'rectangle', extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', shape, 10, 10, 30, 20),
  cutDepth: 8,
  ...extra,
});
const design: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true },
};
const set = (value: unknown, of: Cutout = pocket()) => {
  const made = splitPatch(of, value, design);
  return isErr(made) ? made.error : made.value;
};
const up = { a: [0, -30], b: [0, 30] };

describe('splitPatch', () => {
  it('cuts the side to the right of the line to the depth of side B', () => {
    const made = set({ ...up, cutDepth: 3 }) as Partial<Cutout>;
    expect(made.split).toEqual({ a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 3 });
    const cut = { ...pocket(), ...made };
    expect(depthAt(cut, { x: -5, y: 0 })).toBe(8);
    expect(depthAt(cut, { x: 5, y: 0 })).toBe(3);
  });

  it('stores the ends that a line drawn in the editor stores', () => {
    const drawn = drawnSplit(pocket(), { x: 25, y: -20 }, { x: 25, y: 60 });
    expect(set({ ...up, cutDepth: 3 })).toMatchObject({
      split: { a: (drawn as { a: unknown }).a, b: (drawn as { b: unknown }).b },
    });
  });

  it('holds side B from the floor, and removes a split with null', () => {
    const range = cutoutFloorRange(cutoutDepthFrame(design));
    expect(set({ ...up, floorMm: range.min })).toMatchObject({
      split: { depthMode: 'floor', floorMm: range.min, a: { x: 0, y: -10 } },
    });
    expect(set({ ...up, floorMm: range.max + 1 })).toMatch(/^floorMm is in mm, from /);
    expect(set(null, pocket('rectangle', { leanDeg: 10 }))).toEqual({ split: undefined });
  });

  it('refuses a side B that the builder would cut to another depth, or to no step', () => {
    const frame = cutoutDepthFrame(design);
    expect(set({ ...up, cutDepth: frame.fillDepthMm })).toHaveProperty('split');
    expect(set({ ...up, cutDepth: frame.fillDepthMm + 1 })).toMatch(/reaches the fill depth/);
    const level = frame.baseMm + frame.fillDepthMm - 8;
    expect(set({ ...up, floorMm: level })).toMatch(/would do nothing\. A floorMm of .* gives 8 mm/);
    expect(set({ ...up, floorMm: level - 1 })).toMatchObject({ split: { cutDepth: 9 } });
  });

  it.each<[unknown, RegExp, Cutout?]>([
    [{ a: [40, -30], b: [40, 30], cutDepth: 3 }, /must cross the outline of the pocket two times/],
    [{ a: [0, 0], b: [0, 0], cutDepth: 3 }, /must cross the outline/],
    [{ a: [14.99, -30], b: [14.99, 30], cutDepth: 3 }, /leaves a sliver/],
    [{ ...up, cutDepth: 8 }, /would do nothing/],
    [{ ...up }, /^split : Give the depth of side B/],
    [{ ...up, cutDepth: 3, floorMm: 2 }, /^split : Give the depth of side B/],
    [{ ...up, cutDepth: 3, side: 'a' }, /^split /],
    [{ ...up, cutDepth: 3 }, /takes no split: a mesh, text/, pocket('rectangle', { cradle: true })],
    [{ ...up, cutDepth: 3 }, /in a group takes no split/, pocket('rectangle', { groupId: 'g' })],
    [{ ...up, cutDepth: 3 }, /A leaning pocket takes no split/, pocket('circle', { leanDeg: 10 })],
    [
      { ...up, cutDepth: 3 },
      /cuts through takes no split/,
      pocket('rectangle', { depthMode: 'through' }),
    ],
  ])('refuses %j', (value, reason, of) => {
    expect(set(value, of)).toMatch(reason);
  });
});
