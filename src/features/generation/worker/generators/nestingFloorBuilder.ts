/** Close a lid-compatible base at the bed instead of bridging its whole mouth.
 * All coordinates are lid-local: the bin body begins at Z=0. */
import { cut, fuse, intersect, isOk, simplify, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, Sketch, ValidSolid } from 'brepjs';
import type { PipelineContext } from './pipeline/types';
import type { LidInputs } from '@/shared/utils/lidInputs';
import { buildOutlineDrawing } from './lidProfile';
import { LIP_BIG_TAPER, LIP_TAPER_WIDTH } from './generatorConstants';
import { plugInsetAtWallBottom } from './lidConstants';
import { compartmentsAreRectangular } from '@/shared/utils/compartmentCavities';
import { buildCompartmentCavityDrawings, buildCompartmentWalls } from './compartmentBuilder';

// Overlap the old floor just enough to avoid coincident Boolean faces.
const FLOOR_OVERLAP_MM = 0.01;

/**
 * The tapered plug, filled. Magnets can push the bed below the skirt, where the
 * lip of the bin below stands further in: there the plug follows the lip's inner
 * edge, as the skirt does above it.
 */
function buildPlugFill(inputs: LidInputs, bottom: number): Shape3D {
  const { wallBottomZ, mateRelief } = inputs;
  const plugInset = LIP_BIG_TAPER + mateRelief;
  const sectionAt = (z: number, inset: number): Sketch =>
    buildOutlineDrawing(inputs, inset).sketchOnPlane('XY', z) as Sketch;
  if (bottom > wallBottomZ - FLOOR_OVERLAP_MM) {
    return sectionAt(bottom, plugInset).extrude(FLOOR_OVERLAP_MM - bottom);
  }
  const narrowInset = LIP_TAPER_WIDTH + mateRelief;
  const bendZ = wallBottomZ + plugInsetAtWallBottom(mateRelief) - plugInset;
  const narrowZ = bendZ - (narrowInset - plugInset);
  const lowest =
    bottom < narrowZ - FLOOR_OVERLAP_MM
      ? [sectionAt(bottom, narrowInset), sectionAt(narrowZ, narrowInset)]
      : [sectionAt(bottom, Math.min(narrowInset, plugInset + bendZ - bottom))];
  const [first, ...rest] = [
    ...lowest,
    sectionAt(bendZ, plugInset),
    sectionAt(FLOOR_OVERLAP_MM, plugInset),
  ];
  return first.loftWith(rest, { ruled: true });
}

export function addNestingFloor(
  scope: DisposalScope,
  skirt: Shape3D,
  body: Shape3D,
  inputs: LidInputs,
  ctx: PipelineContext
): Shape3D {
  const { dimensions: dim, params } = ctx;
  const bottom = -dim.baseOffsetZ;
  // Fill the tapered plug before hollowing it. This also leaves material under
  // divider walls, so no part of their floor has to bridge the box's width.
  const fill = scope.register(buildPlugFill(inputs, bottom));
  let local = scope.register(unwrap(fuse(skirt as ValidSolid, fill as ValidSolid)));
  // The skirt and the fill share the bed plane and the plug's lowest band, so
  // the fuse leaves a seam in each. Merge them here, before the body joins:
  // `simplify` keeps no face history, and the body's faces carry the colour
  // tags (lip, label tab) that a merge after this point would erase. The merge
  // only removes seam edges, so a failed one keeps the unmerged solid.
  const merged = simplify(local);
  if (isOk(merged)) local = scope.register(merged.value);
  const localBody = scope.register(translate(body, [0, 0, -dim.baseOffsetZ]));
  local = scope.register(unwrap(fuse(local, localBody as ValidSolid)));

  if (!dim.solid) {
    const start = bottom + dim.floorThickness;
    const depth = dim.baseOffsetZ + 2 * FLOOR_OVERLAP_MM;
    const mouth = scope.register(
      buildOutlineDrawing(inputs, inputs.cavityInset).sketchOnPlane('XY', start).extrude(depth)
    );
    // Rectangular compartment cavities leave their dividers supported to the bed.
    if (compartmentsAreRectangular(params)) {
      for (const drawing of buildCompartmentCavityDrawings(params, dim.innerW, dim.innerD)) {
        const cavity = scope.register(
          drawing
            .translate(dim.innerOffsetX, dim.innerOffsetY)
            .sketchOnPlane('XY', start)
            .extrude(depth)
        );
        const tool = scope.register(unwrap(intersect(mouth, cavity)));
        local = scope.register(unwrap(cut(local, tool as ValidSolid)));
      }
    } else {
      // Merged compartments use wall segments instead of rectangular cavities.
      // Subtract their supports from the opening tool, not from the floor.
      const walls = buildCompartmentWalls(params, dim.innerW, dim.innerD, depth);
      let tool: Shape3D = mouth;
      if (walls) {
        scope.register(walls);
        const supports = scope.register(
          translate(walls, [dim.innerOffsetX, dim.innerOffsetY, start])
        );
        tool = scope.register(unwrap(cut(mouth as ValidSolid, supports as ValidSolid)));
      }
      local = scope.register(unwrap(cut(local, tool as ValidSolid)));
    }
  }
  return local;
}
