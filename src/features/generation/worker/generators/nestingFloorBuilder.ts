/** Close a lid-compatible base at the bed instead of bridging its whole mouth.
 * All coordinates are lid-local: the bin body begins at Z=0. */
import { cut, fuse, isOk, simplify, translate, unwrap } from 'brepjs';
import type { DisposalScope, Shape3D, Sketch, ValidSolid } from 'brepjs';
import type { PipelineContext } from './pipeline/types';
import type { LidInputs } from '@/shared/utils/lidInputs';
import { buildOutlineDrawing } from './lidProfile';
import { LIP_BIG_TAPER } from './generatorConstants';
import { plugProfile } from './lidConstants';
import { dividerFootings, footingClip } from './dividerFootings';

// Overlap the old floor just enough to avoid coincident Boolean faces.
const FLOOR_OVERLAP_MM = 0.01;

function buildPlugFill(inputs: LidInputs, bottom: number): Shape3D {
  const { wallBottomZ, mateRelief } = inputs;
  const plugInset = LIP_BIG_TAPER + mateRelief;
  const sectionAt = (z: number, inset: number): Sketch =>
    buildOutlineDrawing(inputs, inset).sketchOnPlane('XY', z) as Sketch;
  if (bottom > wallBottomZ - FLOOR_OVERLAP_MM) {
    return sectionAt(bottom, plugInset).extrude(FLOOR_OVERLAP_MM - bottom);
  }
  const [first, ...rest] = [
    ...plugProfile(wallBottomZ, mateRelief, bottom),
    [FLOOR_OVERLAP_MM, plugInset] as const,
  ].map(([z, inset]) => sectionAt(z, inset));
  return first.loftWith(rest, { ruled: true });
}

export function addNestingFloor(
  scope: DisposalScope,
  skirt: Shape3D,
  body: Shape3D,
  inputs: LidInputs,
  ctx: PipelineContext
): Shape3D {
  const { dimensions: dim } = ctx;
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
    const footings = dividerFootings(ctx, start + depth);
    const tool = footings
      ? scope.register(footingClip(scope, footings, start, depth)(mouth))
      : mouth;
    local = scope.register(unwrap(cut(local, tool as ValidSolid)));
  }
  return local;
}
