import { bodyParamsForDetach } from '@/features/baseplate/utils/splitPlanner';
import { snapClipLevels } from '@/shared/constants/connectors';
import { computeCellBoundariesMm } from '@/shared/generation/cellDecomposition';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import { connectorEdges, edgeCarriesSlot, hasAllEdgeSlots } from '@/shared/types/bin';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';

export function onePieceCutsOuterSlots(plate: ResolvedBaseplateParams): boolean {
  const body = bodyParamsForDetach(plate);
  const edges = connectorEdges(body);
  if (edges === undefined || !hasAllEdgeSlots(body)) return false;
  if (
    body.connectorStyle === 'snapClip' &&
    !snapClipLevels(baseplateTotalHeight(body), body.connectorFitOffset ?? 0, body.nozzleSizeMm)
      .viable
  ) {
    return false;
  }
  const alongX = computeCellBoundariesMm(body.width, 1, body.fractionalEdgeX).length > 0;
  const alongY = computeCellBoundariesMm(body.depth, 1, body.fractionalEdgeY).length > 0;
  return (
    (alongY && edgeCarriesSlot(edges.left, true, body.paddingLeft)) ||
    (alongY && edgeCarriesSlot(edges.right, true, body.paddingRight)) ||
    (alongX && edgeCarriesSlot(edges.front, true, body.paddingFront)) ||
    (alongX && edgeCarriesSlot(edges.back, true, body.paddingBack))
  );
}
