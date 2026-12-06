import { describe, expect, it } from 'vitest';
import { isErr } from '@/core/result';
import { resolveScoop } from '@/shared/utils/cutoutScoopHelpers';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants';
import type { BinParams, Cutout, CutoutShape } from '../types';
import { scoopPatch } from './pocketScoop';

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
  const made = scoopPatch(of, value, design);
  return isErr(made) ? made.error : made.value;
};

describe('scoopPatch', () => {
  it('writes one radius to both axes, and the builder cuts it', () => {
    const made = set(5) as Partial<Cutout>;
    expect(made).toEqual({ scoopRadiusW: 5, scoopRadiusD: 5 });
    expect(resolveScoop({ ...pocket(), ...made }, 8)).toMatchObject({ w: 5, d: 5 });
    expect(set(4, pocket('circle'))).toEqual({ scoopRadiusW: 4, scoopRadiusD: 4 });
  });

  it('writes a radius for each axis of a rectangle, and the edges that the value names', () => {
    expect(set({ w: 6, d: 0 })).toEqual({ scoopRadiusW: 6, scoopRadiusD: 0 });
    expect(set({ w: 6, d: 2, edges: { back: false } })).toEqual({
      scoopRadiusW: 6,
      scoopRadiusD: 2,
      scoopEdges: { left: true, right: true, front: true, back: false },
    });
    const kept = pocket('rectangle', {
      scoopEdges: { left: false, right: true, front: true, back: true },
    });
    expect(set({ w: 1, d: 1, edges: { back: false } }, kept)).toMatchObject({
      scoopEdges: { left: false, right: true, front: true, back: false },
    });
  });

  it.each<[unknown, RegExp, Cutout?]>([
    [8.5, /is 8 mm at most/],
    [5, /is 3 mm at most/, pocket('rectangle', { cutDepth: 3 })],
    [{ w: 2, d: 9 }, /is 8 mm at most/],
    [-1, /^scoop /],
    [{ w: 2 }, /^scoop /],
    [{ w: 2, d: 2, edges: { top: true } }, /^scoop /],
    [{ w: 2, d: 2 }, /A circle pocket takes one scoop radius/, pocket('circle')],
    [
      { w: 2, d: 2, edges: { back: false } },
      /in a group takes no scoop edges/,
      pocket('rectangle', { groupId: 'g' }),
    ],
    [2, /A text pocket takes no scoop/, pocket('text')],
    [2, /cuts through has no floor/, pocket('rectangle', { depthMode: 'through' })],
    [2, /Set finger to flat first/, pocket('slot', { finger: { bottom: 'curved' } })],
  ])('refuses %j', (value, reason, of) => {
    expect(set(value, of)).toMatch(reason);
  });

  it('takes a scoop on a finger cut with a flat floor', () => {
    expect(set(2, pocket('slot', { finger: { bottom: 'flat' } }))).toHaveProperty('scoopRadiusW');
  });
});
