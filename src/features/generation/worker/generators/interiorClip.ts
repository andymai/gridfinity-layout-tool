import {
  box,
  cut,
  drawRoundedRectangle,
  getFaceOrigins,
  intersect,
  setShapeOrigin,
  unwrap,
} from 'brepjs';
import type { Shape3D } from 'brepjs';
import { FeatureTag } from './featureTags';
import { BOX_CORNER_RADIUS, capSectionRadius } from './generatorTypes';
import type { InteriorTaper } from './interiorTaper';
import { sketch } from './meshUtils';
import { buildTaperedInnerEnvelope } from './taperedOuter';

/** The cavity that a pocket must stay inside, in the frame centered on the interior. */
export interface InteriorClip {
  readonly innerW: number;
  readonly innerD: number;
  /** The hollow shell rounds the cavity's corners, so a sharp clip lets a pocket cut into a thin corner. */
  readonly cornerRadius: number;
  readonly taper?: InteriorTaper;
}

export function roundedInterior(
  innerW: number,
  innerD: number,
  wallThickness: number,
  taper: InteriorTaper | undefined
): InteriorClip {
  return { innerW, innerD, cornerRadius: Math.max(BOX_CORNER_RADIUS - wallThickness, 0), taper };
}

/**
 * Sharp corners, for cutouts and the raised shapes built from them: where a chamfer flare and a
 * scoop fillet both meet a round clip corner, the export mesh opens along the seam.
 */
export function sharpInterior(
  innerW: number,
  innerD: number,
  taper: InteriorTaper | undefined
): InteriorClip {
  return { innerW, innerD, cornerRadius: 0, taper };
}

function straightInterior(interior: InteriorClip, floorZ: number, topZ: number): Shape3D {
  const { innerW, innerD } = interior;
  const radius = capSectionRadius(innerW, innerD, interior.cornerRadius);
  if (radius <= 0) return box(innerW, innerD, topZ - floorZ, { at: [0, 0, (topZ + floorZ) / 2] });
  return sketch(drawRoundedRectangle(innerW, innerD, radius), 'XY', floorZ).extrude(topZ - floorZ);
}

/** Stamps `tag` on every face except the glyph faces a flat label imprinted. */
function tagKeepingText(shape: Shape3D, tag: number): void {
  const before = getFaceOrigins(shape);
  const text = before ? [...before].filter(([, o]) => o === FeatureTag.TEXT).map(([h]) => h) : [];
  setShapeOrigin(shape, tag);
  const after = getFaceOrigins(shape);
  if (!after) return;
  for (const hash of text) if (after.has(hash)) after.set(hash, FeatureTag.TEXT);
}

/**
 * Intersect each shape with the interior from `floorZ` up to `boxHeight`, consuming the inputs. A
 * tool that fails to clip is dropped, so it cannot fail the whole set. `tags` (one for each shape)
 * stamp the results here, after the intersect: the boolean makes new faces, so an origin set on an
 * input is lost.
 */
export function clipToInterior(
  shapes: Shape3D[],
  interior: InteriorClip,
  boxHeight: number,
  tags?: readonly number[],
  floorZ = 0
): Shape3D[] {
  const { taper } = interior;
  if (shapes.length === 0) return [];
  // A fill thinner than the floor every pocket keeps has no room for one.
  if (boxHeight - floorZ <= 1e-6) {
    for (const s of shapes) s.delete();
    return [];
  }
  let clipBoundary: Shape3D;
  try {
    // A tapered wall leans in toward the floor, so a rim-sized prism lets a pocket cut through it.
    // The loft is built at the origin, because the caller shifts the finished tools by the overhang.
    clipBoundary = taper
      ? buildTaperedInnerEnvelope(
          taper.outerW,
          taper.outerD,
          taper.wallHeight,
          taper.wallThickness,
          taper.taper,
          boxHeight,
          0,
          0
        )
      : straightInterior(interior, floorZ, boxHeight);
    if (taper && floorZ > 0) {
      const span = Math.max(taper.outerW, taper.outerD) * 2;
      const below = box(span, span, floorZ + 1, { at: [0, 0, (floorZ - 1) / 2] });
      const trimmed = unwrap(cut(clipBoundary, below));
      clipBoundary.delete();
      below.delete();
      clipBoundary = trimmed;
    }
  } catch (e) {
    for (const s of shapes) s.delete();
    throw e;
  }

  const clipped: Shape3D[] = [];
  try {
    for (let i = 0; i < shapes.length; i++) {
      const shape = shapes[i];
      try {
        const result = unwrap(intersect(shape, clipBoundary));
        const tag = tags?.[i];
        if (tag !== undefined) tagKeepingText(result, tag);
        clipped.push(result);
      } catch {
        // Individual clip failure: drop this tool but keep the rest.
      } finally {
        shape.delete();
      }
    }
  } finally {
    clipBoundary.delete();
  }
  return clipped;
}
