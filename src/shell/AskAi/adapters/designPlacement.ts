import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout } from '@/core/types';
import type { BinParams } from '@/features/bin-designer/types';
import {
  registryHeightFields,
  registrySlantFields,
} from '@/features/bin-designer/store/customBinRegistry';
import { resizeOrder } from '@/features/design-linking/domain/resizeSupport';
import { acrossTurn, createBinSyncUpdate } from '@/features/design-linking/domain/syncOperations';
import type { Footprints } from '@/features/design-linking/domain/syncOperations';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';
import { canPlaceBin } from '@/shared/utils/validationPlacement';
import type { Settings } from './designCallShared';

export function factsOf(settings: Settings): LinkedSlantFacts {
  const params = settings as unknown as BinParams;
  return {
    ...registrySlantFields(params).slant,
    width: params.width,
    depth: params.depth,
    height: params.height,
    flatBase: registryHeightFields(params).socketless === true,
    fractionalEdgeX: params.fractionalEdgeX,
    fractionalEdgeY: params.fractionalEdgeY,
  };
}

export const sizeOf = (params: Settings) => ({
  width: Number(params.width),
  depth: Number(params.depth),
  height: Number(params.height),
});

export type Size = ReturnType<typeof sizeOf>;

/** What a linked bin gets when its design goes from `before` to `size`. A turned bin stays turned. */
export const updateOf = (bin: Bin, size: Size, before: Footprints) =>
  createBinSyncUpdate(acrossTurn(size, bin, before));

export function placementPlan(
  syncable: readonly Bin[],
  size: Size,
  layout: Layout,
  before: Footprints
) {
  let bins = layout.bins;
  const resize: Bin[] = [];
  const unlink: Bin[] = [];
  for (const bin of resizeOrder(syncable, size, layout, before)) {
    const { overhang: _dropped, ...moved } = { ...bin, ...updateOf(bin, size, before) };
    const rect = { x: moved.x, y: moved.y, width: moved.width, depth: moved.depth };
    const fits =
      bin.layerId === STAGING_ID ||
      canPlaceBin({ ...rect, height: moved.height }, bin.layerId, { ...layout, bins }, bin.id)
        .valid;
    if (!fits) {
      unlink.push(bin);
      continue;
    }
    resize.push(bin);
    bins = bins.map((other) => (other.id === bin.id ? moved : other));
  }
  return { resize, unlink, layout: { ...layout, bins } };
}
