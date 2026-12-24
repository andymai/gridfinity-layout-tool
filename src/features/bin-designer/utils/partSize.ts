import type { BinParams } from '@/features/bin-designer/types';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { isRectangularCompartment } from '@/shared/utils/compartmentGrid';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import type { ResizeAxis, ResizeWall } from './compartmentResize';
import { hasOwnWall } from './compartmentResize';
import { getEligibleDividers } from './compartments';
import type { DividerEnvelopeParams } from './dividerAngle';
import { getDividerGeometry } from './dividerAngle';
import { binParts } from './partRegions';

/** Why a size can't change, where it can't. */
export type SizeLock = 'noNeighbor' | 'labelTabs' | 'dividers';

export interface PartSize {
  readonly compartmentId: number;
  readonly axes: readonly ResizeAxis[];
  /** The only walls that a new size can move. */
  readonly walls: readonly ResizeWall[];
  readonly locks: Readonly<Record<ResizeAxis, SizeLock>>;
}

/** A leaning divider pivots on its top, so how far it can go depends on its height. */
export function dividerEnvelope(params: BinParams): DividerEnvelopeParams {
  const interior = labelTabInteriorDims(params);
  const dividerHeightMm = interior
    ? resolveCompartmentDividerHeight(
        params.compartments.dividerHeight,
        interior.interiorHeight,
        dividersRiseIntoLip(params, interior)
      )
    : 0;
  return { ...params, dividerHeightMm };
}

/** What can be typed for a selected part. A divider stands for the size before it. */
export function partSize(params: BinParams, partKey: string | null): PartSize | null {
  if (partKey === null) return null;
  const part = binParts(params).find(({ key }) => key === partKey);
  if (part?.kind !== 'divider' && part?.kind !== 'compartment') return null;
  const { compartments } = params;
  const envelope = dividerEnvelope(params);
  const walls = getEligibleDividers(compartments).map((divider) => ({
    ...divider,
    geometry: getDividerGeometry(envelope, compartments, divider),
  }));
  const compartmentId = part.kind === 'compartment' ? part.id : part.between[0];
  if (!isRectangularCompartment(compartments, compartmentId)) return null;
  const own =
    part.kind === 'compartment'
      ? walls
      : walls.filter((wall) =>
          part.between.every((id) => id === wall.compartmentA || id === wall.compartmentB)
        );
  // A label tab can't hang on a divider that stands off the grid.
  const tabbed = params.label.enabled;
  const lockOf = (axis: ResizeAxis): SizeLock => {
    if (!hasOwnWall(compartments, compartmentId, axis, own)) return 'noNeighbor';
    return tabbed && axis === 'depth' ? 'labelTabs' : 'dividers';
  };
  return {
    compartmentId,
    axes:
      part.kind === 'compartment'
        ? ['width', 'depth']
        : [part.key.startsWith('divider:y') ? 'width' : 'depth'],
    walls: tabbed ? own.filter(({ axis }) => axis === 'vertical') : own,
    locks: { width: lockOf('width'), depth: lockOf('depth') },
  };
}
