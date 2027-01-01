import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { withNewFootWall, withStoredFootWall, withSwitchedFootWall } from './footWall';

const { base } = DEFAULT_BIN_PARAMS;
const underside = { ...base, lightweight: true, lightweightMode: 'underside' } as const;
const interior = { ...base, lightweight: true, lightweightMode: 'interior' } as const;

describe('withNewFootWall', () => {
  it('starts an underside relief at 2 mm, and keeps a wall that is set', () => {
    expect(withNewFootWall(underside).footWallThickness).toBe(2);
    const set = { ...underside, footWallThickness: 1.5 };
    expect(withNewFootWall(set)).toBe(set);
  });

  it('adds no wall to a base without the underside relief', () => {
    expect(withNewFootWall(base)).toBe(base);
    expect(withNewFootWall(interior)).toBe(interior);
  });
});

describe('withStoredFootWall', () => {
  it('writes out the 3 mm wall of a design that stores none', () => {
    expect(withStoredFootWall(underside).footWallThickness).toBe(3);
    expect(withStoredFootWall({ ...underside, footWallThickness: 1.2 }).footWallThickness).toBe(
      1.2
    );
    expect(withStoredFootWall(base)).toBe(base);
  });
});

describe('withSwitchedFootWall', () => {
  it('gives a bin that gets the underside relief a 2 mm wall', () => {
    expect(withSwitchedFootWall(base, underside).footWallThickness).toBe(2);
    expect(withSwitchedFootWall(interior, underside).footWallThickness).toBe(2);
  });

  it('keeps a wall that comes with the switch', () => {
    const after = { ...underside, footWallThickness: 1.4 };
    expect(withSwitchedFootWall(base, after)).toBe(after);
  });

  it('keeps the feet of a bin that had the relief before', () => {
    const after = { ...underside, stackingLip: false };
    expect(withSwitchedFootWall(underside, after)).toBe(after);
    expect(after.footWallThickness).toBeUndefined();
  });

  it('drops the wall with the relief', () => {
    const after = { ...interior, footWallThickness: 2 };
    expect(withSwitchedFootWall({ ...underside, footWallThickness: 2 }, after)).toEqual(interior);
  });
});
