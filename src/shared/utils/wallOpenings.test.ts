import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { wallOpeningRects } from './wallOpenings';

const SPAN = 80;
const HEIGHT = 30;
const BIN: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };

const openings = (over: Partial<BinParams>, side: 'front' | 'back' = 'front') =>
  wallOpeningRects({ ...BIN, ...over }, side, SPAN, HEIGHT, false);

const CUTOUT: Partial<BinParams> = {
  walls: {
    ...BIN.walls,
    enabled: true,
    front: { ...BIN.walls.front, enabled: true, width: 50, depth: 50 },
    back: { ...BIN.walls.back, enabled: false },
  },
};
const HANDLES: Partial<BinParams> = {
  handles: {
    ...BIN.handles,
    enabled: true,
    count: 2,
    front: { ...BIN.handles.front, enabled: true, width: 20 },
    back: { ...BIN.handles.back, enabled: true, width: 20 },
  },
};

describe('wallOpeningRects', () => {
  it('finds nothing in a plain wall', () => {
    expect(openings({})).toEqual([]);
  });

  it('opens a cutout at the top of its own wall', () => {
    const [cutout, ...others] = openings(CUTOUT);
    expect(others).toEqual([]);
    expect(cutout.maxZ).toBe(HEIGHT);
    expect(cutout.maxU - cutout.minU).toBeCloseTo(SPAN / 2);
    expect(cutout.minZ).toBeGreaterThan(HEIGHT * 0.4);
    expect(openings(CUTOUT, 'back')).toEqual([]);
  });

  it('gives each handle, and none on the wall of the label tabs', () => {
    const handles = openings(HANDLES);
    expect(handles).toHaveLength(2);
    expect(handles[0].maxU).toBeLessThan(handles[1].minU);
    expect(openings(HANDLES, 'back')).toHaveLength(2);
    expect(openings({ ...HANDLES, label: { ...BIN.label, enabled: true } }, 'back')).toEqual([]);
  });
});
