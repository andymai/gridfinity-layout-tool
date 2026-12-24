import { TONGUE_PROTRUSION } from '@/shared/constants/connectors';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';

/** The width and depth of a piece on the print bed, with the tongues that reach past its cells. */
export function printedSizeMm(
  piece: ResolvedBaseplateParams,
  plate: ResolvedBaseplateParams
): readonly [widthMm: number, depthMm: number] {
  // Keys and clips are flush with the seam. A puzzle tab reaches as far as a dovetail.
  const isIntegralTongue =
    plate.connectorStyle === undefined ||
    plate.connectorStyle === 'dovetail' ||
    plate.connectorStyle === 'puzzle';
  const tongue = plate.connectorNubs && isIntegralTongue ? TONGUE_PROTRUSION : 0;
  // Identical pieces have a tongue on every seam.
  const isPaired = !!plate.preferIdenticalPieces && !!plate.connectorNubs;
  const startMale = !plate.invertDovetails;
  // The outermost pieces of a shaped plate print wider than their cells.
  const { edges, outlineOverhang: over } = piece;
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = piece;
  return [
    piece.width * gridUnitMm +
      piece.paddingLeft +
      piece.paddingRight +
      (over?.left ?? 0) +
      (over?.right ?? 0) +
      (edges?.left === 'join' && (isPaired || startMale) ? tongue : 0) +
      (edges?.right === 'join' && (isPaired || !startMale) ? tongue : 0),
    piece.depth * gridUnitMmY +
      piece.paddingFront +
      piece.paddingBack +
      (over?.front ?? 0) +
      (over?.back ?? 0) +
      (edges?.front === 'join' && (isPaired || startMale) ? tongue : 0) +
      (edges?.back === 'join' && (isPaired || !startMale) ? tongue : 0),
  ];
}
