/** The drawings that the pocket cut consumes, one per compartment cavity. */

import { draw } from 'brepjs';
import type { Drawing } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { buildOverrideLookup } from '@/shared/types/bin';
import { cavityCorners, cavitySpan, hasExteriorCorner } from '@/shared/utils/compartmentCavities';
import type { CavityCorners } from '@/shared/utils/compartmentCavities';
import { BOX_CORNER_RADIUS } from './generatorConstants';

/**
 * Build per-compartment cavity drawings (rectangular footprints in the XY
 * plane) used to subtract cavities from the bin's outer extrusion, producing
 * the divider walls as natural cut residue between compartments.
 *
 * Each cavity rectangle spans the compartment's cell bounding box, inset by
 * `thickness/2` on every shared internal boundary (so adjacent compartments
 * leave `thickness` of wall between them) and aligned flush with the bin's
 * inner wall surface on each exterior boundary.
 *
 * Corners that sit on the bin perimeter are rounded with the same radius the
 * single-compartment hollow shell uses (`BOX_CORNER_RADIUS − wallThickness`)
 * so the cavity follows the rounded inner wall contour. Without this, a sharp
 * cavity corner pokes past the outer rounded arc on thin-walled bins
 * (`wallThickness < BOX_CORNER_RADIUS·(1 − 1/√2) ≈ 1.1mm`) and the cut eats
 * through the outer skin, leaving a gap in the bin's corners.
 *
 * Non-rectangular compartments (cells with the same ID forming an L-shape,
 * etc.) are approximated by their bounding box; multi-cavity cut is therefore
 * only safe for compartments that fill their bounding box. Callers should
 * verify via `compartmentsAreRectangular` before using this path.
 */
export function buildCompartmentCavityDrawings(
  params: BinParams,
  innerW: number,
  innerD: number
): readonly Drawing[] {
  const lookup = buildOverrideLookup(params.compartments.dividerOverrides);
  const cornerRadius = Math.max(BOX_CORNER_RADIUS - params.wallThickness, 0);
  const drawings: Drawing[] = [];
  for (const id of new Set(params.compartments.cells)) {
    const corners = cavityCorners(params, innerW, innerD, id, lookup);
    if (!corners) continue;
    drawings.push(cavityDrawing(corners, cornerRadius));
  }
  return drawings;
}

/**
 * Build a cavity drawing, rounding each corner that lies on the bin
 * perimeter with `cornerRadius` (clamped to the cavity's own dimensions so
 * the fillet always fits). Interior corners — divider junctions — stay sharp.
 */
function cavityDrawing(corners: CavityCorners, cornerRadius: number): Drawing {
  const { bl, br, tr, tl, exterior } = corners;
  // Cap the radius at half the smaller span so opposing fillets can't overrun.
  const { cavW, cavD } = cavitySpan(corners);
  const r = Math.max(0, Math.min(cornerRadius, cavW / 2 - 0.05, cavD / 2 - 0.05));
  const rBL = exterior.bl ? r : 0;
  const rBR = exterior.br ? r : 0;
  const rTR = exterior.tr ? r : 0;
  const rTL = exterior.tl ? r : 0;

  if (r <= 0.1 || !hasExteriorCorner(exterior)) {
    return draw(bl).lineTo(br).lineTo(tr).lineTo(tl).close();
  }

  // Start at the midpoint of BL→BR so close() forms a real edge through BL,
  // letting customCorner(rBL) apply to it (mirrors buildSlabProfile in
  // baseplateSlab.ts). Starting at a corner would make close() degenerate.
  // Use the true midpoint (not [mid_x, bl[1]]): an override can tilt the
  // bottom edge (bl[1] !== br[1]), and the start point must stay on it.
  let pen = draw([(bl[0] + br[0]) / 2, (bl[1] + br[1]) / 2]);
  pen = pen.lineTo(br);
  if (rBR > 0) pen = pen.customCorner(rBR);
  pen = pen.lineTo(tr);
  if (rTR > 0) pen = pen.customCorner(rTR);
  pen = pen.lineTo(tl);
  if (rTL > 0) pen = pen.customCorner(rTL);
  pen = pen.lineTo(bl);
  if (rBL > 0) pen = pen.customCorner(rBL);
  return pen.close();
}
