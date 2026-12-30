import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, WallCutout } from '@/shared/types/bin';
import { openCutoutCorners } from './wallCutoutCorners';

const CAVITY = { innerW: 123.1, innerD: 123.1, wallHeight: 58 };
const OFF: WallCutout = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: false };
const OPEN: WallCutout = { ...OFF, enabled: true, width: 100, depth: 100 };

function withWalls(walls: Partial<BinParams['walls']>, over: Partial<BinParams> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    walls: {
      ...DEFAULT_BIN_PARAMS.walls,
      enabled: true,
      shape: 'u-shape',
      front: OFF,
      back: OFF,
      left: OFF,
      right: OFF,
      interior: OFF,
      ...walls,
    },
    ...over,
  };
}

const corners = (params: BinParams): string[] =>
  openCutoutCorners(params, CAVITY).map((c) => `${c.frontBack} ${c.leftRight}`);

describe('openCutoutCorners', () => {
  it('opens the corner between two open neighbors', () => {
    expect(corners(withWalls({ front: OPEN, left: OPEN }))).toEqual(['front left']);
    expect(corners(withWalls({ back: OPEN, right: OPEN }))).toEqual(['back right']);
  });

  it('opens all four corners when every side is open', () => {
    const all = withWalls({ front: OPEN, back: OPEN, left: OPEN, right: OPEN });
    expect(corners(all)).toHaveLength(4);
  });

  it('keeps every corner for one open side and for two that lie opposite', () => {
    expect(corners(withWalls({ front: OPEN }))).toEqual([]);
    expect(corners(withWalls({ front: OPEN, back: OPEN }))).toEqual([]);
  });

  it('follows a cutout that its offset pushes against the corner', () => {
    const pushed = (offset: number): WallCutout => ({ ...OPEN, width: 95, offset });
    expect(corners(withWalls({ front: pushed(-50), left: pushed(-50) }))).toEqual(['front left']);
    expect(corners(withWalls({ back: pushed(-50), left: pushed(50) }))).toEqual(['back left']);
    expect(corners(withWalls({ front: pushed(-50), left: pushed(50) }))).toEqual([]);
    expect(corners(withWalls({ front: pushed(0), left: pushed(0) }))).toEqual([]);
  });

  it('needs the U-shape', () => {
    expect(corners(withWalls({ front: OPEN, left: OPEN, shape: 'scoop' }))).toEqual([]);
    expect(corners(withWalls({ front: OPEN, left: OPEN, shape: 'funnel' }))).toEqual([]);
  });

  it('needs wall cutouts on, and a cut that is deep enough to build', () => {
    expect(corners(withWalls({ front: OPEN, left: OPEN, enabled: false }))).toEqual([]);
    expect(corners(withWalls({ front: OPEN, left: { ...OPEN, depth: 0 } }))).toEqual([]);
  });

  it('leaves a custom shape alone', () => {
    const cellMask: BinParams['cellMask'] = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    expect(corners(withWalls({ front: OPEN, left: OPEN }, { cellMask }))).toEqual([]);
  });

  it('keeps the post that a magnetic lid hangs its magnet pad on', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const walls = { front: OPEN, left: OPEN };
    expect(corners(withWalls(walls, { lid: { ...lid, attachment: 'magnetic' } }))).toEqual([]);
    expect(corners(withWalls(walls, { lid: { ...lid, attachment: 'clickRails' } }))).toEqual([
      'front left',
    ]);
  });
});
