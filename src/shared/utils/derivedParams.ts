import type { BinParams } from '@/shared/types/bin';
import { withResolvedCutoutDepths } from './cutoutDepth';
import { withFloorBand } from './floorBand';
import { withSyncedLidHeight } from './lidHeightUnits';
import { normalizeSlant } from './slantPlan';
import { withSyncedWallDraft } from './wallDraft';

/**
 * Every value that follows from other settings: the lid height, the lip of a
 * slanted bin, the flare of a leaning wall, the cutout depths and a color band
 * that follows the floor. Runs wherever a design is written or loaded, so a new
 * derived value belongs here.
 *
 * The order is part of the result: the lid is measured with the lip that a
 * slant takes away, and a slant looks at the flare as it was stored.
 *
 * Returns `params` itself when nothing changes.
 */
export function withStoreSyncs(params: BinParams): BinParams {
  return withFloorBand(
    withResolvedCutoutDepths(withSyncedWallDraft(normalizeSlant(withSyncedLidHeight(params))))
  );
}
