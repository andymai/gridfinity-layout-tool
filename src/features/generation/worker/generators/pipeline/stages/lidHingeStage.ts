/**
 * Lid-hinge stage — the bin's half of the barrel.
 *
 * Notches the stacking lip wherever the LID owns a knuckle, then fuses on the
 * knuckles the BIN owns. Both come from `buildBinHingeParts`, which cuts them
 * out of one modelled barrel, so the two halves of the joint cannot drift.
 *
 * Runs LAST of the solid stages, after `lidGripDipStage`, and the order is
 * load-bearing rather than incidental. Everything before it that touches the
 * rim — the interior relief, a magnetic lid's corner pads, a sliding lid's
 * channel, a grip relief's bin dip — is free to reshape the lip without
 * knowing a hinge exists, and the knuckles are welded onto whatever survives.
 * Put this earlier and any one of them could quietly eat a knuckle root, which
 * is a defect no mesh statistic would show: the bin stays watertight, the
 * knuckle is simply thinner than it was drawn, and the hinge snaps in use.
 * It is the same argument that puts `lid.relieveInterior` last (CLAUDE.md
 * gotcha #18) — tree order enforcing a rule so nobody has to remember it.
 *
 * The bin needs its knuckles whether or not the lid is EXPORTED in the same
 * action, so the gate is the design's configuration and never the current
 * export. It is two conditions, not one: the plan has to produce a hinge, and
 * `shouldGenerateLid` has to agree the lid will be built at all — a lid a
 * compatibility blocker rejects is never generated, and without the second
 * gate the bin would keep a barrel and a notched lip for a part that does not
 * exist. `lidRetentionStage` takes exactly the same pair.
 */

import {
  cutAll,
  drawRoundedRectangle,
  fuseAll,
  intersect,
  translate,
  unwrap,
  withScope,
} from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import type { BinDimensions, PipelineContext, PipelineStage } from '../types';
import { checkCancelled } from '../../utils/abort';
import { buildBinHingeParts } from '../../hingeBarrel';
import { BOX_CORNER_RADIUS, LIP_HEIGHT, safeSectionRect } from '../../generatorConstants';
import { hasOverhang, overhangExpansion } from '../../overhang';
import { buildTaperedOuter } from '../../taperedOuter';
import { collectOrigins } from '../collectOrigins';
import { FeatureTag } from '../../featureTags';
import { planHingeLid } from '@/shared/utils/hingeLidPlan';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';

export const lidHingeStage: PipelineStage = {
  name: 'merge',
  progressValue: 0.87,

  shouldRun(ctx: PipelineContext): boolean {
    // BOTH gates, exactly as `lidRetentionStage` takes both. The plan says the
    // hinge is buildable; `shouldGenerateLid` says the lid will actually be
    // emitted. A lid blocked by a compatibility issue is never generated or
    // exported, and without the second gate the bin would keep a barrel and a
    // notched lip for a part that does not exist — orphan geometry that prints
    // and looks deliberate.
    //
    // Safe from the recursion CLAUDE.md gotcha #18 documents: `shouldGenerateLid`
    // reaches `checkLidCompatibility`, so `planHingeLid` must never call it back.
    // It does not, and must not start.
    return (
      ctx.solid !== null &&
      planHingeLid(ctx.params).geometry !== null &&
      shouldGenerateLid(ctx.params)
    );
  },

  execute(ctx: PipelineContext): PipelineContext {
    if (!ctx.solid) return ctx;
    checkCancelled(ctx.signal);

    const { geometry } = planHingeLid(ctx.params);
    if (!geometry) return ctx;

    const { dimensions: dim } = ctx;
    // The barrel is tangent to the OUTER face, which is the cavity's half-span
    // plus one wall. Under asymmetric overhang the cavity is not centred on the
    // bin, and `innerOffsetX/Y` is what carries that — the plan states the axis
    // as an inset from the face rather than as a coordinate precisely so this
    // is the only place the offset has to be applied.
    const alongX = geometry.alongX;
    const crossSpan = alongX ? dim.innerD : dim.innerW;
    const offset = alongX ? dim.innerOffsetY : dim.innerOffsetX;
    const outward = geometry.side === 'back' || geometry.side === 'right' ? 1 : -1;

    const raw = buildBinHingeParts(
      geometry,
      {
        outerFaceCrossMm: crossSpan / 2 + ctx.params.wallThickness + outward * offset,
        axisZ: dim.lipTopZ + geometry.axisAboveLipTopMm,
        rotationDeg: geometry.rotationDeg,
        printUpZ: 1,
      },
      ctx.params.wallThickness
    );
    const { notches, additions, bores } = raw;

    // This stage runs outside a DisposalScope, so every intermediate has to be
    // freed by hand or it leaks on each regeneration — and the designer
    // regenerates on every parameter change.
    let solid: Shape3D = ctx.solid;
    let walls: Shape3D[] = [];
    const scratch: Shape3D[] = [];
    try {
      walls = raw.walls.length > 0 ? clipToFootprint(raw.walls, dim, ctx.params.wallThickness) : [];

      // Tag the PARTS, never the result: `setShapeOrigin` replaces a shape's
      // whole face-origin map, so tagging the post-boolean solid would stamp the
      // entire bin — the same trap `slideLidChannelStage` documents.
      for (const part of [...walls, ...notches, ...additions, ...bores]) {
        collectOrigins(part, FeatureTag.LID_HINGE, ctx.originToTag);
      }

      // Wall, pockets, knuckles, bores — see `BinHingeSolids`. Boring before
      // the fuse drills through air and leaves the knuckles solid.
      if (walls.length > 0) {
        const raised = unwrap(fuseAll([solid, ...walls] as ValidSolid[]));
        scratch.push(raised);
        solid = raised;
      }
      if (notches.length > 0) {
        const pocketed = unwrap(cutAll(solid as ValidSolid, notches as ValidSolid[]));
        scratch.push(pocketed);
        solid = pocketed;
      }
      if (additions.length > 0) {
        const welded = unwrap(fuseAll([solid, ...additions] as ValidSolid[]));
        scratch.push(welded);
        solid = welded;
      }
      if (bores.length > 0) {
        const drilled = unwrap(cutAll(solid as ValidSolid, bores as ValidSolid[]));
        scratch.push(drilled);
        solid = drilled;
      }
    } finally {
      for (const part of [...raw.walls, ...walls, ...notches, ...additions, ...bores]) {
        part.delete();
      }
      for (const s of scratch) {
        if (s !== solid) s.delete();
      }
    }

    if (solid !== ctx.solid) ctx.solid.delete();
    return { ...ctx, solid };
  },
};

/**
 * Trim each raised wall to the bin's outer outline, the same rounded rectangle
 * the stacking lip is built on, so its ends follow the corners. A tapered body
 * leans in below the rim, so there the clip is the body's own loft instead, or
 * the wall's foot would stand proud of it and print over air. The caller keeps
 * ownership of the walls it passes in.
 */
function clipToFootprint(
  walls: readonly Shape3D[],
  dim: BinDimensions,
  wallThickness: number
): Shape3D[] {
  const exp = hasOverhang(dim.overhang) ? overhangExpansion(dim.overhang) : null;
  const outerW = dim.outerW + (exp?.addW ?? 0);
  const outerD = dim.outerD + (exp?.addD ?? 0);
  const offX = exp?.offsetX ?? 0;
  const offY = exp?.offsetY ?? 0;
  const zLo = dim.wallTopZ - 2 * LIP_HEIGHT;
  const zHi = dim.lipTopZ + 1000;
  const { taper } = dim.overhang;

  return withScope((scope: DisposalScope) => {
    let footprint: Shape3D;
    if (taper) {
      const loft = buildTaperedOuter(
        scope,
        outerW,
        outerD,
        dim.wallTopZ - dim.baseOffsetZ,
        wallThickness,
        taper,
        offX,
        offY,
        zHi - dim.baseOffsetZ
      );
      footprint = scope.register(translate(loft, [0, 0, dim.baseOffsetZ]));
    } else {
      const { width, depth, radius } = safeSectionRect(outerW, outerD, BOX_CORNER_RADIUS);
      footprint = scope.register(
        drawRoundedRectangle(width, depth, radius)
          .translate(offX, offY)
          .sketchOnPlane('XY', zLo)
          .extrude(zHi - zLo)
      );
    }
    const clipped: Shape3D[] = [];
    try {
      for (const wall of walls) {
        clipped.push(unwrap(intersect(wall as ValidSolid, footprint as ValidSolid)));
      }
      return clipped;
    } catch (error) {
      for (const piece of clipped) piece.delete();
      throw error;
    }
  });
}
