import type { Layout, StoredBaseplateParams } from '@/core/types';
import { plateScrewPadMm } from './layoutGenerationInput';
import { snapClipFitsPlate } from './snapClipFit';

export function lowProfileConnectorsFit(
  layout: Layout,
  params: StoredBaseplateParams,
  nozzleSizeMm: number
): boolean {
  if (params.connectorNubs !== true || params.connectorStyle !== 'snapClip') return true;
  const screwPadMm = plateScrewPadMm({ ...layout, baseplateParams: params }, nozzleSizeMm, true);
  return snapClipFitsPlate(params, true, nozzleSizeMm, screwPadMm);
}
