import type { BinParams, WallPatternSides } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { computeAuthoredDividers } from './authoredDividerMath';
import { deriveWallSegments } from './compartmentGeometry';
import {
  MIN_WALL_FOR_SLOTS,
  calculateSlotPositions,
  dividerInterior,
  getEffectiveSlotDimensions,
} from './slotMath';

const LIP_TAPER_WIDTH = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;

/** Middles of the evenly spaced slots along the wall on `side`, from the middle of the wall. */
export function evenWallSlots(
  { style, slotConfig, base, wallThickness }: BinParams,
  side: keyof WallPatternSides,
  { innerW, innerD }: { readonly innerW: number; readonly innerD: number }
): readonly number[] {
  if (style !== 'slotted' || wallThickness < MIN_WALL_FOR_SLOTS) return [];
  const [axis, along] =
    side === 'left' || side === 'right' ? (['x', innerD] as const) : (['y', innerW] as const);
  if (!slotConfig[axis].enabled) return [];
  // The slot builder holds slots clear of the lip's taper the same way.
  const inset = base.stackingLip ? Math.max(0, LIP_TAPER_WIDTH - wallThickness) : 0;
  return calculateSlotPositions(along, slotConfig[axis].pitch, inset);
}

/**
 * Whether the bin cuts at least one divider slot into a wall. An enabled axis
 * is not enough: a 1×1 bin at 40 mm spacing places no divider. A custom grid
 * needs a piece with an end at a wall. A custom layout without its grid falls
 * back to even spacing, as the slot builder does.
 */
export function binHasWallSlots(params: BinParams): boolean {
  if (params.style !== 'slotted' || params.wallThickness < MIN_WALL_FOR_SLOTS) return false;
  const { slotConfig, dividerPieces } = params;
  const { innerW, innerD } = dividerInterior(params);
  if (slotConfig.layout === 'custom' && slotConfig.customGrid) {
    const { slotDepth } = getEffectiveSlotDimensions(
      params.wallThickness,
      dividerPieces.thickness,
      dividerPieces.clearance
    );
    const pieces = computeAuthoredDividers(
      deriveWallSegments(slotConfig.customGrid, innerW, innerD),
      innerW,
      innerD,
      dividerPieces.thickness,
      slotDepth,
      dividerPieces.clearance
    );
    return pieces.some((piece) => piece.retention === 'wall');
  }
  const inner = { innerW, innerD };
  return (['left', 'front'] as const).some((side) => evenWallSlots(params, side, inner).length > 0);
}
