import { bodyParamsForDetach } from '@/features/baseplate/utils/splitPlanner';
import { snapClipLevels } from '@/shared/constants/connectors';
import { computeCellBoundariesMm } from '@/shared/generation/cellDecomposition';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import { connectorEdges, edgeCarriesSlot, hasAllEdgeSlots } from '@/shared/types/bin';
import type { BaseplateEdges, ResolvedBaseplateParams } from '@/shared/types/bin';

export interface OuterSlotEdge {
  readonly side: keyof BaseplateEdges;
  readonly slots: number;
}

function onePieceOuterSlots(plate: ResolvedBaseplateParams): readonly OuterSlotEdge[] {
  const body = bodyParamsForDetach(plate);
  const edges = connectorEdges(body);
  if (edges === undefined || body.outline !== undefined || !hasAllEdgeSlots(body)) return [];
  if (
    body.connectorStyle === 'snapClip' &&
    !snapClipLevels(baseplateTotalHeight(body), body.connectorFitOffset ?? 0, body.nozzleSizeMm)
      .viable
  ) {
    return [];
  }
  const alongX = computeCellBoundariesMm(body.width, 1, body.fractionalEdgeX).length;
  const alongY = computeCellBoundariesMm(body.depth, 1, body.fractionalEdgeY).length;
  const sides = [
    { side: 'left', slots: alongY, paddingMm: body.paddingLeft },
    { side: 'right', slots: alongY, paddingMm: body.paddingRight },
    { side: 'front', slots: alongX, paddingMm: body.paddingFront },
    { side: 'back', slots: alongX, paddingMm: body.paddingBack },
  ] as const;
  return sides
    .filter(
      ({ side, slots, paddingMm }) => slots > 0 && edgeCarriesSlot(edges[side], true, paddingMm)
    )
    .map(({ side, slots }) => ({ side, slots }));
}

export function openOuterSlots(plate: ResolvedBaseplateParams): readonly OuterSlotEdge[] {
  const marginMm = {
    left: plate.paddingLeft,
    right: plate.paddingRight,
    front: plate.paddingFront,
    back: plate.paddingBack,
  };
  return onePieceOuterSlots(plate).filter(({ side }) => marginMm[side] === 0);
}

export function onePieceCutsOuterSlots(plate: ResolvedBaseplateParams): boolean {
  return onePieceOuterSlots(plate).length > 0;
}
