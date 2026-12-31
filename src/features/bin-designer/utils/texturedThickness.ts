import type { BinParams } from '@/features/bin-designer/types';
import { LID_TEXTURE_PLATE_MM, lidPlateMm } from '@/shared/utils/lidTexturePlan';
import { WALL_TEXTURE_WALL_MM } from '@/shared/utils/wallTexturePlan';

const names = (named: readonly string[], path: string): boolean =>
  named.some((other) => other === path || path.startsWith(`${other}.`));

/**
 * A change that turns a texture on, with the wall or the lid top as thick as
 * the panel's own switch makes it. A thickness in `named` stays as given.
 */
export function withTexturedThickness(
  before: BinParams,
  after: BinParams,
  named: readonly string[] = []
): BinParams {
  const wall =
    after.wallTexture !== undefined &&
    before.wallTexture === undefined &&
    after.wallThickness < WALL_TEXTURE_WALL_MM &&
    !names(named, 'wallThickness');
  const walled = wall ? { ...after, wallThickness: WALL_TEXTURE_WALL_MM } : after;
  if (
    names(named, 'lid.topThicknessMm') ||
    walled.lid.texture === undefined ||
    before.lid.texture !== undefined ||
    lidPlateMm(walled) >= LID_TEXTURE_PLATE_MM
  ) {
    return walled;
  }
  return { ...walled, lid: { ...walled.lid, topThicknessMm: LID_TEXTURE_PLATE_MM } };
}
