import { describe, expect, it } from 'vitest';
import { isErr } from '@/core/result';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { planFingerAccess } from '../components/panel/CutoutsSection/fingerAccessPlan';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import { DEFAULT_BIN_PARAMS } from '../constants';
import type { BinParams, Cutout } from '../types';
import { binDimensions } from '@/shared/utils/binDimensions';
import { fingerAccessCutouts } from './fingerAccessRule';

const pocket = (extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', 'rectangle', 30, 30, 60, 20),
  cutDepth: 12,
  ...extra,
});
const design = (cutouts: Cutout[]): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts,
});
const ids = { id: 'f', groupId: 'g' };
const run = (cutouts: Cutout[], id = 'p') => {
  const made = fingerAccessCutouts(design(cutouts), id, ids);
  return isErr(made) ? made.error : made.value;
};

describe('fingerAccessCutouts', () => {
  it("places the editor's plan on top, in one container with the pocket", () => {
    const bin = design([pocket()]);
    const fill = binDimensions(bin).wallHeight - bin.cutoutConfig.topOffset;
    const made = run([pocket()]) as Cutout[];
    expect(made).toHaveLength(2);
    expect(made[1]).toMatchObject({
      ...planFingerAccess(pocket(), binBoard(bin), fill),
      id: 'f',
      zIndex: 1,
      groupId: null,
      parentGroups: ['g'],
    });
    expect(made[0]).toMatchObject({ id: 'p', groupId: null, parentGroups: ['g'] });
  });

  it('binds the cut to each member of a group', () => {
    const made = run([pocket({ groupId: 'b' }), pocket({ id: 'q', groupId: 'b' })]) as Cutout[];
    expect(made.map((c) => [c.groupId, c.parentGroups])).toEqual([
      ['b', ['g']],
      ['b', ['g']],
      [null, ['g']],
    ]);
  });

  it.each<[Partial<Cutout>, RegExp]>([
    [{ shape: 'text' }, /A text pocket takes no finger access/],
    [{ shape: 'slot', finger: { bottom: 'flat' } }, /is a finger cut itself/],
    [{ x: 10, y: 10, width: 100, depth: 60 }, /No side of the pocket has room/],
  ])('refuses %j', (extra, reason) => {
    expect(run([pocket(extra)])).toMatch(reason);
  });

  it('refuses a pocket that is gone', () => {
    expect(run([pocket()], 'zz')).toBe('The floor has no such pocket.');
  });
});
