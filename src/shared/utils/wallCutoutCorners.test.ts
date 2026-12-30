import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT as OFF } from '@/shared/constants/bin';
import { DEFAULT_LID_HINGE_CONFIG } from '@/shared/types/bin';
import type { BinParams, WallCutout } from '@/shared/types/bin';
import { openCutoutCorners } from './wallCutoutCorners';

const CAVITY = { innerW: 123.1, innerD: 123.1, wallHeight: 58 };
const OPEN: WallCutout = { ...OFF, enabled: true, width: 100, depth: 100 };
const at = (offset: number): WallCutout => ({ ...OPEN, width: 95, offset });

function corners(walls: Partial<BinParams['walls']>, over: Partial<BinParams> = {}): string[] {
  const closed = { ...DEFAULT_BIN_PARAMS.walls, enabled: true, left: OFF, right: OFF };
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    walls: { ...closed, shape: 'u-shape', ...walls },
    ...over,
  };
  return openCutoutCorners(params, CAVITY).map((c) => `${c.frontBack} ${c.leftRight}`);
}

describe('openCutoutCorners', () => {
  it.each<[string, Partial<BinParams['walls']>, string[]]>([
    ['front and left open', { front: OPEN, left: OPEN }, ['front left']],
    ['back and right open', { back: OPEN, right: OPEN }, ['back right']],
    ['front and left pushed together', { front: at(-50), left: at(-50) }, ['front left']],
    ['back and left pushed together', { back: at(-50), left: at(50) }, ['back left']],
    ['left pushed to the other end', { front: at(-50), left: at(50) }, []],
    ['both centered and short of the corner', { front: at(0), left: at(0) }, []],
    ['one open side', { front: OPEN }, []],
    ['opposite open sides', { front: OPEN, back: OPEN }, []],
    ['a scoop', { front: OPEN, left: OPEN, shape: 'scoop' }, []],
    ['a funnel', { front: OPEN, left: OPEN, shape: 'funnel' }, []],
    ['wall cutouts off', { front: OPEN, left: OPEN, enabled: false }, []],
    ['a cut with no depth', { front: OPEN, left: { ...OPEN, depth: 0 } }, []],
  ])('%s', (_name, walls, expected) => {
    expect(corners(walls)).toEqual(expected);
  });

  it('opens all four corners when every side is open', () => {
    expect(corners({ front: OPEN, back: OPEN, left: OPEN, right: OPEN })).toHaveLength(4);
  });

  it('leaves a custom shape alone', () => {
    const cellMask: BinParams['cellMask'] = { cols: 2, rows: 2, cells: [1, 1, 1, 0] };
    expect(corners({ front: OPEN, left: OPEN }, { cellMask })).toEqual([]);
  });

  it('keeps only the posts that a lid hangs its magnet pads on', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const hinge = { ...DEFAULT_LID_HINGE_CONFIG, side: 'back', catchMode: 'magnets' } as const;
    const short: WallCutout = { ...OPEN, width: 30, offset: -50 };
    const walls = { front: short, back: short, left: OPEN };
    const withLid = (over: Partial<BinParams['lid']>): string[] =>
      corners(walls, { width: 3, depth: 3, height: 9, lid: { ...lid, ...over } });
    expect(withLid({ attachment: 'magnetic' })).toEqual([]);
    expect(withLid({ attachment: 'clickRails' })).toEqual(['front left', 'back left']);
    expect(withLid({ attachment: 'hinge', hinge })).toEqual(['back left']);
  });
});
