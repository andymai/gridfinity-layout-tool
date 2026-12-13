import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { createTestLayout } from '@/test/testUtils';
import { lowProfileConnectorsFit } from './lowProfileFit';
import { snapClipFitsPlate } from './snapClipFit';

const SNAP_CLIPS: StoredBaseplateParams = {
  ...DEFAULT_BASEPLATE_PARAMS,
  magnetHoles: false,
  connectorNubs: true,
  connectorStyle: 'snapClip',
};

const fits = (params: StoredBaseplateParams): boolean =>
  lowProfileConnectorsFit(createTestLayout({ baseplateParams: params }), params, 0.4);

describe('lowProfileConnectorsFit', () => {
  it('refuses snap clips on a floorless low plate, as the panel switch does', () => {
    expect(snapClipFitsPlate(SNAP_CLIPS, true, 0.4, 0)).toBe(false);
    expect(fits(SNAP_CLIPS)).toBe(false);
  });

  it('takes snap clips over magnets or a solid floor, and every other connector', () => {
    expect(fits({ ...SNAP_CLIPS, magnetHoles: true })).toBe(true);
    expect(fits({ ...SNAP_CLIPS, solidFloor: true })).toBe(true);
    expect(fits({ ...SNAP_CLIPS, connectorStyle: 'dovetail' })).toBe(true);
    expect(fits({ ...SNAP_CLIPS, connectorNubs: false })).toBe(true);
    expect(fits(DEFAULT_BASEPLATE_PARAMS)).toBe(true);
  });
});
