import type { Drawer, StoredBaseplateParams } from '@/core/types';
import { normalizeSplitOverride } from '@/shared/utils/splitOverrideShape';

/** The drawer fields that size a plate synced to its layout. */
export type PlateDrawer = Pick<Drawer, 'width' | 'depth' | 'fractionalEdgeX' | 'fractionalEdgeY'>;

// The generator plans a custom split only when it still describes the plate,
// and drops it in silence otherwise, so a proposal must fit before it applies.
export function splitFits(params: StoredBaseplateParams, drawer: PlateDrawer): boolean {
  if (params.splitOverride === undefined) return true;
  const synced = params.syncWithLayout !== false;
  const width = synced ? drawer.width : (params.baseplateWidth ?? drawer.width);
  const depth = synced ? drawer.depth : (params.baseplateDepth ?? drawer.depth);
  const edgeX = synced ? (drawer.fractionalEdgeX ?? 'end') : (params.fractionalEdgeX ?? 'end');
  const edgeY = synced ? (drawer.fractionalEdgeY ?? 'end') : (params.fractionalEdgeY ?? 'end');
  return normalizeSplitOverride(params.splitOverride, width, depth, edgeX, edgeY) !== undefined;
}
