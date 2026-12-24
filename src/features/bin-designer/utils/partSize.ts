import type { BinParams } from '@/features/bin-designer/types';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import type { ResizeAxis, ResizeWall } from './compartmentResize';
import { getEligibleDividers } from './compartments';
import type { DividerEnvelopeParams } from './dividerAngle';
import { getDividerGeometry } from './dividerAngle';
import { binParts } from './partRegions';

export interface PartSize {
  readonly compartmentId: number;
  readonly axes: readonly ResizeAxis[];
  /** The only walls that a new size can move. */
  readonly walls: readonly ResizeWall[];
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
  if (part.kind === 'compartment') {
    return { compartmentId: part.id, axes: ['width', 'depth'], walls };
  }
  const [a, b] = [Math.min(...part.between), Math.max(...part.between)];
  const own = walls.filter((wall) => wall.compartmentA === a && wall.compartmentB === b);
  return {
    compartmentId: part.between[0],
    axes: [part.key.startsWith('divider:y') ? 'width' : 'depth'],
    walls: own,
  };
}
