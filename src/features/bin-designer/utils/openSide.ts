import type { WallConfig, WallCutout, WallSide } from '@/features/bin-designer/types';

export type OuterWallSide = Exclude<WallSide, 'interior'>;

const OPEN: Omit<WallCutout, 'cornerRadiusTop' | 'cornerRadiusBottom'> = {
  enabled: true,
  width: 100,
  depth: 100,
  alignment: 'center',
  offset: 0,
  widthMm: null,
  depthMm: null,
};

export function isOpenSide(walls: WallConfig, side: OuterWallSide): boolean {
  const cfg = walls[side];
  return (
    walls.enabled &&
    walls.shape === 'u-shape' &&
    cfg.enabled === OPEN.enabled &&
    cfg.width === OPEN.width &&
    cfg.depth === OPEN.depth &&
    cfg.alignment === OPEN.alignment &&
    cfg.offset === OPEN.offset &&
    cfg.widthMm === null &&
    (cfg.depthMm ?? null) === null
  );
}

export function openWallSides(walls: WallConfig, sides: readonly OuterWallSide[]): WallConfig {
  const next: WallConfig = { ...walls, enabled: true, shape: 'u-shape' };
  return sides.reduce<WallConfig>(
    (acc, side) => ({ ...acc, [side]: { ...acc[side], ...OPEN } }),
    next
  );
}
