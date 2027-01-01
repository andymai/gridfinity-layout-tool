import { NEW_FOOT_WALL_MM, footWallMm } from '@/features/bin-designer/types/base';
import type { BaseConfig } from '@/features/bin-designer/types';

const picksUnderside = (base: BaseConfig): boolean => base.lightweightMode === 'underside';

/** The base of a new bin: a saved default can be older than the foot wall setting. */
export const withNewFootWall = (base: BaseConfig): BaseConfig =>
  picksUnderside(base) && base.footWallThickness === undefined
    ? { ...base, footWallThickness: NEW_FOOT_WALL_MM }
    : base;

/**
 * The base of a design, saved as the default for new bins. Without a foot wall
 * a design has 3mm feet but a new bin gets {@link withNewFootWall}, so the
 * default writes out the wall that the design has.
 */
export const withStoredFootWall = (base: BaseConfig): BaseConfig =>
  picksUnderside(base) ? { ...base, footWallThickness: footWallMm(base) } : base;

/**
 * `after` with the foot wall that a switch of the lightweight mode brings. A
 * bin that gets the underside relief starts as a new bin does, and one that
 * leaves it forgets its wall, so it fingerprints as if it never had the relief.
 * A bin that had the relief before keeps its feet, also when it stores no wall.
 */
export function withSwitchedFootWall(before: BaseConfig, after: BaseConfig): BaseConfig {
  if (picksUnderside(before) === picksUnderside(after)) return after;
  if (picksUnderside(after)) return withNewFootWall(after);
  const { footWallThickness: _wall, ...rest } = after;
  return rest;
}
