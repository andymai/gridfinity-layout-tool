import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS, POCKET_OPTIONS } from '@/agent/contract';
import type { PocketOption } from '@/agent/contract';
import { isErr } from '@/core/result';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { MAX_CUTOUT_CHAMFER, MAX_CUTOUT_CLEARANCE } from '../types';
import type { Cutout, CutoutShape } from '../types';
import { pocketOptionPatch } from './pocketOption';

const pocket = (shape: CutoutShape, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', shape, 10, 10, 30, 20),
  cutDepth: 5,
  ...extra,
});
const set = (shape: CutoutShape, field: PocketOption, value: unknown, extra?: Partial<Cutout>) => {
  const made = pocketOptionPatch(pocket(shape, extra), field, value);
  return isErr(made) ? made.error : made.value;
};

describe('pocketOptionPatch', () => {
  it('holds the limits of the editor', () => {
    expect(CUTOUT_CHANGE_LIMITS.CLEARANCE_MM).toBe(MAX_CUTOUT_CLEARANCE);
    expect(CUTOUT_CHANGE_LIMITS.CHAMFER_MM).toBe(MAX_CUTOUT_CHAMFER);
  });

  it('writes what the control of each option writes', () => {
    expect(set('circle', 'clearance', 0.6)).toEqual({ clearance: 0.6 });
    expect(set('rectangle', 'chamferWidth', 1.2)).toEqual({ chamferWidth: 1.2 });
    expect(set('rectangle', 'entryProfile', 'round')).toEqual({ entryProfile: 'round' });
    expect(set('rectangle', 'entryProfile', 'chamfer')).toEqual({ entryProfile: undefined });
    expect(set('rectangle', 'cornerRadius', 10)).toEqual({ cornerRadius: 10 });
    expect(set('trapezoid', 'cornerRadius', 2)).toEqual({ cornerRadius: 2 });
    expect(set('slot', 'keepApart', true)).toEqual({ keepApart: true });
    expect(set('slot', 'keepApart', null)).toEqual({ keepApart: undefined });
    expect(set('rectangle', 'keepApart', false, { cradle: true })).toEqual({ keepApart: false });
  });

  it.each<[CutoutShape, PocketOption, unknown, RegExp, Partial<Cutout>?]>([
    ['rectangle', 'clearance', 0.4, /A rectangle pocket takes no clearance/],
    ['circle', 'clearance', 5.1, /clearance is in mm, from 0 to 5/],
    ['circle', 'clearance', -1, /clearance is in mm/],
    ['circle', 'clearance', Number.NaN, /clearance is in mm/],
    ['circle', 'clearance', '1', /clearance is in mm/],
    ['rectangle', 'chamferWidth', 4.9, /from 0 to 4\.8 at this cut depth/],
    ['rectangle', 'chamferWidth', 0.2, /takes no entry chamfer/, { cutDepth: 0.2 }],
    ['text', 'chamferWidth', 0.4, /takes no entry chamfer/],
    ['text', 'entryProfile', 'round', /takes no entry profile/],
    ['circle', 'entryProfile', 'square', /entryProfile is chamfer or round/],
    ['rectangle', 'cornerRadius', 10.5, /cornerRadius is in mm, from 0 to 10 for this pocket/],
    ['circle', 'cornerRadius', 1, /Only a rectangle or a trapezoid/],
    ['text', 'keepApart', true, /has no spacing/],
    ['rectangle', 'cornerRadius', 2, /A cradle takes no cornerRadius/, { cradle: true }],
    ['rectangle', 'chamferWidth', 1, /A cradle takes no chamferWidth/, { cradle: true }],
    ['rectangle', 'entryProfile', 'round', /A cradle takes no entryProfile/, { cradle: true }],
    ['slot', 'keepApart', 'yes', /keepApart is true, false, or null/],
  ])('refuses %s %s = %j', (shape, field, value, reason, extra) => {
    expect(set(shape, field, value, extra)).toMatch(reason);
  });

  it('has a rule for each option of the contract', () => {
    for (const field of POCKET_OPTIONS) {
      expect(typeof set('circle', field, undefined)).toBe('string');
    }
  });
});
