import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { WallConfig } from '@/features/bin-designer/types';
import { isOpenSide, openWallSides } from '@/features/bin-designer/utils/openSide';

const walls: WallConfig = {
  ...DEFAULT_BIN_PARAMS.walls,
  enabled: true,
  shape: 'scoop',
  front: {
    enabled: true,
    width: 40,
    depth: 30,
    alignment: 'left',
    offset: 6,
    widthMm: 20,
    depthMm: 12,
  },
};

describe('openWallSides', () => {
  it('cuts the side as wide and as deep as it goes, as a u-shape', () => {
    const next = openWallSides(walls, ['front']);
    expect(next.shape).toBe('u-shape');
    expect(next.front).toEqual({
      enabled: true,
      width: 100,
      depth: 100,
      alignment: 'center',
      offset: 0,
      widthMm: null,
      depthMm: null,
    });
    expect(isOpenSide(next, 'front')).toBe(true);
  });

  it('leaves the other sides as they were', () => {
    const next = openWallSides(walls, ['front']);
    expect(next.back).toEqual(walls.back);
    expect(next.left).toEqual(walls.left);
    expect(next.interior).toEqual(walls.interior);
  });

  it('opens every side it is given', () => {
    const next = openWallSides(walls, ['left', 'right']);
    expect(isOpenSide(next, 'left')).toBe(true);
    expect(isOpenSide(next, 'right')).toBe(true);
    expect(isOpenSide(next, 'front')).toBe(false);
  });

  it('turns the feature on', () => {
    const next = openWallSides({ ...walls, enabled: false }, ['back']);
    expect(next.enabled).toBe(true);
  });
});

describe('isOpenSide', () => {
  it('is false for a partial cutout or a shape that leaves wall standing', () => {
    expect(isOpenSide(walls, 'front')).toBe(false);
    const open = openWallSides(walls, ['front']);
    expect(isOpenSide({ ...open, shape: 'funnel' }, 'front')).toBe(false);
    expect(isOpenSide({ ...open, enabled: false }, 'front')).toBe(false);
    expect(isOpenSide({ ...open, front: { ...open.front, depthMm: 10 } }, 'front')).toBe(false);
  });
});
