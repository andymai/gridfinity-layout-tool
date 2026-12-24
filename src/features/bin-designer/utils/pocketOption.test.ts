import { describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS, POCKET_OPTIONS } from '@/agent/contract';
import type { PocketOption } from '@/agent/contract';
import { isErr } from '@/core/result';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { MAX_CUTOUT_CHAMFER, MAX_CUTOUT_CLEARANCE } from '../types';
import { DEFAULT_BIN_PARAMS } from '../constants';
import type { BinParams, Cutout, CutoutShape } from '../types';
import { defaultArrayConfig } from '@/shared/utils/cutoutArray';
import { cutoutDepthFrame, cutoutFloorRange } from '@/shared/utils/cutoutDepth';
import { pocketOptionPatch } from './pocketOption';

const pocket = (shape: CutoutShape, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout('p', shape, 10, 10, 30, 20),
  cutDepth: 5,
  ...extra,
});
// A solid bin on a flat base, 6 units tall: the floor under a pocket is the fill alone.
const design = {
  ...DEFAULT_BIN_PARAMS,
  width: 3,
  depth: 2,
  height: 6,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true },
} as BinParams;
const set = (shape: CutoutShape, field: PocketOption, value: unknown, extra?: Partial<Cutout>) => {
  const made = pocketOptionPatch(pocket(shape, extra), field, value, design);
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
    expect(set('slot', 'labelMode', 'socket')).toEqual({ labelMode: 'socket', engraveLabel: true });
    expect(set('slot', 'labelMode', 'engrave', { labelMode: 'socket' })).toEqual({
      labelMode: 'engrave',
    });
    expect(set('rectangle', 'cornerRadius', 10)).toEqual({ cornerRadius: 10 });
    expect(set('trapezoid', 'cornerRadius', 2)).toEqual({ cornerRadius: 2 });
    expect(set('slot', 'keepApart', true)).toEqual({ keepApart: true });
    expect(set('slot', 'keepApart', null)).toEqual({ keepApart: undefined });
    expect(set('rectangle', 'keepApart', false, { cradle: true })).toEqual({ keepApart: false });
    expect(set('circle', 'leanDeg', -30)).toEqual({ leanDeg: -30 });
    expect(set('circle', 'leanDeg', 0, { leanDeg: 20 })).toEqual({ leanDeg: undefined });
    expect(set('circle', 'leanDeg', 0, { depthMode: 'through' })).toEqual({ leanDeg: undefined });
    expect(set('circle', 'depthMode', 'through')).toEqual({ depthMode: 'through' });
    expect(set('circle', 'depthMode', 'fixed', { depthMode: 'floor', floorMm: 2 })).toEqual({
      depthMode: undefined,
    });
    expect(set('circle', 'floorMm', 3, { depthMode: 'floor', floorMm: 2 })).toEqual({ floorMm: 3 });
  });

  it('starts the floor mode from the floor that the pocket has', () => {
    const frame = cutoutDepthFrame(design);
    const held = set('circle', 'depthMode', 'floor') as Partial<Cutout>;
    expect(held).toEqual({ depthMode: 'floor', floorMm: frame.fillDepthMm - 5 });
    const range = cutoutFloorRange(frame);
    expect(set('circle', 'depthMode', 'floor', { cutDepth: frame.fillDepthMm })).toEqual({
      depthMode: 'floor',
      floorMm: range.min,
    });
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
    ['text', 'labelMode', 'socket', /no label plate/],
    ['circle', 'labelMode', 'plate', /labelMode is engrave or socket/],
    ['rectangle', 'cornerRadius', 10.5, /cornerRadius is in mm, from 0 to 10 for this pocket/],
    ['circle', 'cornerRadius', 1, /Only a rectangle or a trapezoid/],
    ['text', 'keepApart', true, /has no spacing/],
    ['rectangle', 'leanDeg', 10, /A cradle takes no leanDeg/, { cradle: true }],
    ['knifeSlot', 'leanDeg', 10, /A knifeSlot pocket does not lean/],
    ['circle', 'leanDeg', 81, /whole degrees, from -80 to 80/],
    ['circle', 'leanDeg', 30, /cuts through does not lean/, { depthMode: 'through' }],
    ['circle', 'leanDeg', 10.5, /whole degrees/],
    ['mesh', 'depthMode', 'floor', /A mesh pocket has a fixed depth only/],
    ['circle', 'depthMode', 'deep', /depthMode is fixed, floor or through/],
    ['circle', 'depthMode', 'through', /A leaning pocket does not cut through/, { leanDeg: 20 }],
    ['circle', 'depthMode', 'through', /in a group does not cut through/, { groupId: 'g' }],
    ['circle', 'floorMm', 3, /Set depthMode to floor first/],
    ['circle', 'floorMm', 0.1, /floorMm is in mm, from 0\.6 to /, { depthMode: 'floor' }],
    ['circle', 'floorMm', 400, /floorMm is in mm/, { depthMode: 'floor' }],
    ['rectangle', 'cornerRadius', 2, /A cradle takes no cornerRadius/, { cradle: true }],
    ['rectangle', 'chamferWidth', 1, /A cradle takes no chamferWidth/, { cradle: true }],
    ['rectangle', 'entryProfile', 'round', /A cradle takes no entryProfile/, { cradle: true }],
    ['slot', 'keepApart', 'yes', /keepApart is true, false, or null/],
  ])('refuses %s %s = %j', (shape, field, value, reason, extra) => {
    expect(set(shape, field, value, extra)).toMatch(reason);
  });

  it('counts the copies of the other pockets that cut, for the limit of a design', () => {
    const full = { mode: 'grid' as const, cols: 20, rows: 20, pitchX: 1, pitchY: 1 };
    const array = { ...defaultArrayConfig(10, 10), ...full };
    const other = (hidden: boolean): Cutout => ({ ...pocket('circle'), id: 'o', array, hidden });
    const two = { mode: 'grid', cols: 2, rows: 1, pitchX: 20, pitchY: 20 };
    const on = (cutouts: Cutout[]) =>
      pocketOptionPatch(pocket('circle'), 'repeat', two, { ...design, cutouts });
    expect(isErr(on([other(false)]))).toBe(true);
    expect(isErr(on([other(true)]))).toBe(false);
    expect(isErr(on([{ ...pocket('circle'), array }]))).toBe(false);
  });

  it('makes a slot or a circle a finger cut, and no other shape', () => {
    expect(set('slot', 'finger', 'curved')).toEqual({ finger: { bottom: 'curved' } });
    expect(set('circle', 'finger', 'flat')).toEqual({ finger: { bottom: 'flat' } });
    expect(set('slot', 'finger', null)).toEqual({ finger: undefined });
    expect(set('slot', 'finger', 'deep')).toBe('finger is curved, flat or null.');
    expect(set('rectangle', 'finger', 'curved')).toMatch(/use fingerAccess\.<n> with its id/);
  });

  it('makes a rectangle a cradle, and holds the scoop off a cradle', () => {
    expect(set('rectangle', 'cradle', true)).toEqual({ cradle: true });
    expect(set('rectangle', 'cradle', false)).toEqual({ cradle: undefined });
    expect(set('circle', 'cradle', true)).toBe('Only a rectangle is a cradle.');
    expect(set('rectangle', 'cradle', 'yes')).toBe('cradle is true or false.');
    expect(set('rectangle', 'scoop', 2, { cradle: true })).toMatch(/cradle/);
    expect(set('rectangle', 'scoop', 2)).toEqual({ scoopRadiusW: 2, scoopRadiusD: 2 });
  });

  it('has a rule for each option of the contract', () => {
    for (const field of POCKET_OPTIONS) {
      expect(typeof set('circle', field, undefined)).toBe('string');
    }
  });
});
