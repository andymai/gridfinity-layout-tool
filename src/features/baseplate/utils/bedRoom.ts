import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { printedSizeMm } from '@/features/baseplate/utils/printedSize';
import { pieceToBaseplateParams } from '@/features/baseplate/utils/splitPlanner';
import { TOLERANCE_MM } from '@/features/baseplate/utils/splitTiling';

export const MIN_BED_ROOM_MM = 1;

export interface TightPiece {
  readonly label: string;
  readonly roomMm: number;
}

export function tightPieces(
  tiling: BaseplateTiling,
  params: ResolvedBaseplateParams,
  bedWidthMm: number,
  bedDepthMm: number
): readonly TightPiece[] {
  const overBed = new Set(tiling.bedOverages.map((o) => o.label));
  return tiling.pieces.flatMap((piece) => {
    if (overBed.has(piece.label)) return [];
    const [widthMm, depthMm] = printedSizeMm(pieceToBaseplateParams(piece, params), params);
    const spareMm = Math.min(bedWidthMm - widthMm, bedDepthMm - depthMm);
    const roomMm = Math.max(0, spareMm / 2);
    const isTight = spareMm >= -TOLERANCE_MM && roomMm < MIN_BED_ROOM_MM - TOLERANCE_MM;
    return isTight ? [{ label: piece.label, roomMm }] : [];
  });
}

export function smallestBedRoomMm(pieces: readonly TightPiece[]): number {
  const roomMm = Math.min(...pieces.map((p) => p.roomMm));
  return Math.floor((roomMm + TOLERANCE_MM) * 10) / 10;
}
