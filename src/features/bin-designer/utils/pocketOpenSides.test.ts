import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import { isErr } from '@/core/result';
import { effectiveOpenSides } from '@/shared/utils/cutoutOpenSides';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants';
import { MIN_OPEN_SIDE_WIDTH_MM } from '../types';
import type { BinParams, Cutout, CutoutShape } from '../types';
import { openSidesPatch } from './pocketOpenSides';

const pocket = (shape: CutoutShape = 'rectangle', extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', shape, 10, 10, 30, 20),
  cutDepth: 8,
  ...extra,
});
const bin = (cutouts: Cutout[], extra: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true },
  cutouts,
  ...extra,
});
const set = (value: unknown, of: Cutout = pocket(), design: BinParams = bin([of])) => {
  const made = openSidesPatch(of, value, design);
  return isErr(made) ? made.error : made.value;
};

describe('openSidesPatch', () => {
  it('holds the least width of the editor', () => {
    expect(CUTOUT_CHANGE_LIMITS.OPEN_SIDE_MIN_MM).toBe(MIN_OPEN_SIDE_WIDTH_MM);
  });

  it('writes the walls in the order of the editor, and the builder opens them', () => {
    const made = set([
      { side: 'left', widthMm: 12 },
      { side: 'front', tunnel: true },
    ]);
    expect(made).toEqual({
      openSides: [
        { side: 'front', tunnel: true },
        { side: 'left', widthMm: 12 },
      ],
    });
    const stored = { ...pocket(), ...(made as Partial<Cutout>) };
    expect(effectiveOpenSides(stored, bin([stored])).map((s) => s.side)).toEqual(['front', 'left']);
  });

  it('closes the walls with null or an empty list, also where a blocker holds', () => {
    expect(set(null)).toEqual({ openSides: undefined });
    expect(set([])).toEqual({ openSides: undefined });
    expect(set(null, pocket('rectangle', { leanDeg: 20 }))).toEqual({ openSides: undefined });
  });

  it('opens the two ends of a cradle that is square to the bin', () => {
    const cradle = pocket('rectangle', { cradle: true });
    expect(set([{ side: 'front' }, { side: 'back', tunnel: true }], cradle)).toHaveProperty(
      'openSides'
    );
    expect(set([{ side: 'left' }], cradle)).toMatch(/only the walls at its two ends/);
    expect(set([{ side: 'front', widthMm: 10 }], cradle)).toMatch(/Leave widthMm out/);
    expect(set([{ side: 'left' }], { ...cradle, rotation: 90 })).toHaveProperty('openSides');
    expect(set([{ side: 'front' }], { ...cradle, rotation: 30 })).toMatch(/square to the bin/);
  });

  it.each<[unknown, RegExp, Cutout?, Partial<BinParams>?]>([
    [[{ side: 'front' }, { side: 'front', tunnel: true }], /names each wall once/],
    [[{ side: 'top' }], /^openSides /],
    [[{ side: 'front', widthMm: 0.5 }], /^openSides /],
    [[{ side: 'front', deep: true }], /^openSides /],
    ['front', /^openSides /],
    [[{ side: 'front' }], /A text pocket opens no wall/, pocket('text')],
    [[{ side: 'front' }], /A leaning pocket opens no wall/, pocket('rectangle', { leanDeg: 20 })],
    [
      [{ side: 'front' }],
      /Only a solid bin/,
      undefined,
      { base: { ...DEFAULT_BIN_PARAMS.base, solid: false } },
    ],
  ])('refuses %j', (value, reason, of = pocket(), extra = {}) => {
    expect(set(value, of, bin([of], extra))).toMatch(reason);
  });
});
