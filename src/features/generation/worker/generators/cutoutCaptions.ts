/**
 * The caption of a cutout: the surface its text lands on, and the solid that
 * engraves or raises it there. `buildCutoutCuts` applies that solid to the bin.
 */

import {
  clone,
  fuse,
  getBounds,
  getSolids,
  intersect,
  isOk,
  rotate,
  translate,
  unwrap,
  withScope,
} from 'brepjs';
import type { Bounds3D, cut, DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { DEFAULT_POLYGON_SIDES } from '@/shared/types/bin';
import type { Cutout } from '@/shared/types/bin';
import { clearedProfile } from '@/shared/utils/cutoutFit';
import {
  clampPolygonSides,
  regularPolygonPoints,
  slotCornerRadius,
} from '@/shared/utils/cutoutPolygon';
import { effectiveSplit, onSideB } from '@/shared/utils/cutoutSplit';
import { trapezoidOutline } from '@/shared/utils/cutoutTrapezoid';
import { pathCutoutOutline, pathHoleCuts } from '@/shared/utils/pathCutoutOutline';
import { pointInPolygon } from '@/shared/utils/polygon';
import type { PlacedCaption } from './captionHosts';
import { splitSidePrism } from './cutoutSplitTool';
import { buildTextSolid, flatTextPrismDepth } from './textBuilder';

/** How far above the fill a split caption's clip reaches, past any raised glyph (mm). */
const LABEL_CLIP_HEADROOM_MM = 20;

/** A cutout label solid plus how it must be applied to the bin. */
interface CutoutLabelShape {
  readonly solid: Shape3D;
  /**
   * `cut` engraves (bin top or recess floor), `fuse` embosses or lays flat
   * text on the bin top,
   * `carve` embosses on a recess floor: the solid must be subtracted from the
   * owning cavity tool instead of fused (see {@link carveLabelFromCavities}).
   * `imprint` lays flat text on a recess floor: the solid is fused into the
   * owning cavity tool, splitting the floor the tool leaves behind.
   */
  readonly op: 'cut' | 'fuse' | 'carve' | 'imprint';
}

/** Point-in-rounded-rect for a `2·hw × 2·hd` rect with corner radius `r`,
 *  centered at the origin. */
function roundedRectContains(lx: number, ly: number, hw: number, hd: number, r: number): boolean {
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  if (ax > hw || ay > hd) return false;
  if (r <= 0) return true;
  const ex = ax - (hw - r);
  const ey = ay - (hd - r);
  if (ex <= 0 || ey <= 0) return true;
  return ex * ex + ey * ey <= r * r;
}

/**
 * Whether a point (in the cutout's local, unrotated frame, origin at its
 * center) lies inside the actual cavity footprint. Shape-aware so a label near
 * a bounding-box corner of a circle/polygon/path isn't mistaken for "over the
 * recess" and engraved at floor depth under solid fill. Degenerate polygons and
 * paths extrude as their bounding box (see the shape builders), so their
 * containment tests fall back to the same box.
 */
export function labelCenterInFootprint(cutout: Cutout, lx: number, ly: number): boolean {
  const hw = cutout.width / 2;
  const hd = cutout.depth / 2;
  switch (cutout.shape) {
    case 'circle':
      return hw > 0 && hd > 0 && (lx / hw) ** 2 + (ly / hd) ** 2 <= 1;
    case 'polygon': {
      const pts = regularPolygonPoints(
        clampPolygonSides(cutout.sides ?? DEFAULT_POLYGON_SIDES),
        cutout.width,
        cutout.depth
      );
      if (pts.length < 3) return Math.abs(lx) <= hw && Math.abs(ly) <= hd;
      return pointInPolygon({ x: lx, y: ly }, pts);
    }
    case 'trapezoid': {
      const outline = trapezoidOutline(cutout);
      return outline !== null && pointInPolygon({ x: lx, y: ly }, outline);
    }
    case 'slot':
    case 'knifeSlot':
      return roundedRectContains(lx, ly, hw, hd, slotCornerRadius(cutout.width, cutout.depth));
    case 'path': {
      const outline = pathCutoutOutline(cutout);
      if (!outline) return Math.abs(lx) <= hw && Math.abs(ly) <= hd;
      // A caption over an island lands on the surface the island keeps, measured
      // on the island as cut: the clearance strip round it is pocket floor.
      const islands = pathHoleCuts(cutout, clearedProfile(cutout).clearance, 0);
      return (
        pointInPolygon({ x: lx, y: ly }, outline) &&
        !islands.some((island) => pointInPolygon({ x: lx, y: ly }, island.base))
      );
    }
    case 'mesh':
      // The imported pocket floor is an arbitrary surface with no flat plane to
      // engrave into, so a mesh cutout's label always lands on the bin top.
      return false;
    case 'text':
      // A text element has no cavity, so its caption always lands on the
      // fill top — never on a recess floor.
      return false;
    case 'rectangle':
      return roundedRectContains(lx, ly, hw, hd, Math.min(cutout.cornerRadius, hw, hd));
  }
}

export type LabelFloor = 'recess' | 'top' | 'open';

/**
 * True when a label's placed center sits inside the cutout's rotated footprint
 * (the `center` anchor, or an offset drag ending over the cavity). Such a label
 * lands on the recess floor: labels used to engrave at the fill top
 * unconditionally, so a center-anchored label's shallow cut sat entirely inside
 * the volume the cavity removes and vanished from the model.
 */
function labelOverCavity(
  cutout: Cutout,
  centerX: number,
  centerY: number,
  originX: number,
  originY: number
): boolean {
  const [lx, ly] = labelLocal(cutout, centerX, centerY, originX, originY);
  return labelCenterInFootprint(cutout, lx, ly);
}

/** A label centre in its cutout's own frame, the frame the tool is built in. */
function labelLocal(
  cutout: Cutout,
  centerX: number,
  centerY: number,
  originX: number,
  originY: number
): [number, number] {
  const dx = centerX - (originX + cutout.x + cutout.width / 2);
  const dy = centerY - (originY + cutout.y + cutout.depth / 2);
  // Localize with the inverse of the shape's world rotation —
  // buildUngroupedCutout rotates by -cutout.rotation, so invert with +rotation.
  const theta = (cutout.rotation * Math.PI) / 180;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [dx * c - dy * s, dx * s + dy * c];
}

function boundsOverlap(a: Bounds3D, b: Bounds3D): boolean {
  return (
    a.xMin <= b.xMax &&
    a.xMax >= b.xMin &&
    a.yMin <= b.yMax &&
    a.yMax >= b.yMin &&
    a.zMin <= b.zMax &&
    a.zMax >= b.zMin
  );
}

/**
 * Subtract a floor-embossed label from its cutout's cavity tools, leaving the
 * glyphs standing on the recess floor once the cavity is cut from the bin.
 * Raised text inside a recess cannot go through the fuse pile: the boolean
 * stage fuses BEFORE it cuts, so fused glyphs would sit inside still-solid
 * fill and the cavity cut would shear them away. Consumes `text`; a failed
 * carve keeps the uncarved cavity and silently drops the label (matching
 * {@link buildCutoutLabel}'s silent-skip contract). A flat label passes `fuse`
 * instead: its prism stands on the tool's floor and splits it, so the floor the
 * cavity leaves is split along the glyph outlines.
 */
export function carveLabelFromCavities(
  text: Shape3D,
  indices: readonly number[] | undefined,
  rawShapes: Shape3D[],
  op: typeof cut | typeof fuse
): void {
  try {
    const textBounds = getBounds(text);
    for (const i of indices ?? []) {
      // Array instances all register under the master's id, but the glyphs
      // occupy a single world location — skip tools the text can't touch so
      // spaced instances don't pay (or risk) a pointless boolean. Every
      // OVERLAPPING tool must be carved, though: an uncarved overlapping
      // cavity would erase the standing text when it is subtracted.
      if (!boundsOverlap(textBounds, getBounds(rawShapes[i]))) continue;
      try {
        // brepjs `cut` never consumes its operands (callers delete inputs
        // themselves — see lightweightBaseBuilder), so reusing `text` across
        // iterations is safe.
        const carved = unwrap(op(rawShapes[i] as ValidSolid, text as ValidSolid));
        if (carved !== rawShapes[i]) {
          rawShapes[i].delete();
          rawShapes[i] = carved;
        }
      } catch {
        // Keep the uncarved cavity; this label is silently skipped.
      }
    }
  } finally {
    text.delete();
  }
}

/**
 * Label text for a cutout: on the bin top beside it (outer anchors) or on the
 * recess floor inside it (`center` anchor, see {@link labelOverCavity}).
 * `floor` decides what a label over the cavity lands on: the recess floor, the
 * fill top (members of non-union groups, whose final cavity may not contain
 * the member's footprint, and leaning pockets), or nothing at all over a
 * through cut, which has neither.
 *
 * The side picker is interpreted in WORLD coordinates (top = +Y, etc.); text
 * reads left-to-right in world XY regardless of cutout rotation. The cutout
 * AABB used for placement IS rotation-aware so labels never overlap a rotated
 * cutout's footprint — `cutoutWorldAabb()` projects the four rotated corners
 * and takes their min/max.
 *
 * The design-level mode selects `engrave` (recessed, returned with `op: 'cut'`),
 * `emboss` (raised, returned with `op: 'fuse'` on the bin top, `op: 'carve'`
 * on a recess floor) or `flat` (`op: 'fuse'`, bin top only). See
 * {@link cutoutLabelMode} for the fallbacks.
 *
 * The caption's box comes from {@link pocketCaption}, through
 * `cutoutLabelPlacement`, so the 2D editor preview tracks this engraving.
 * Returns `null` when the minimum font size won't fit — better a silent skip
 * than a visually broken engraving.
 */
export function buildCutoutLabel(
  cutout: Cutout,
  caption: PlacedCaption,
  solidSurfaceZ: number,
  originX: number,
  originY: number,
  floor: LabelFloor,
  pocketFloorZ: number
): CutoutLabelShape | null {
  const { host, mode, centerX, centerY } = caption;
  const overCavity = labelOverCavity(cutout, centerX, centerY, originX, originY);
  if (floor === 'open' && overCavity) return null;
  const labelAt = (surfaceZ: number): CutoutLabelShape | null => {
    const onRecessFloor = surfaceZ < solidSurfaceZ;
    // A recess down to the pocket floor leaves only the plastic that protects
    // the base, which engraved or flat text would cut through: skip the label.
    if ((mode === 'engrave' || mode === 'flat') && surfaceZ <= pocketFloorZ + 1e-6) return null;

    return withScope((scope: DisposalScope): CutoutLabelShape | null => {
      const result = buildTextSolid(scope, {
        text: host.text,
        style: host.style,
        availW: host.availW,
        availD: host.availD,
        centerX,
        centerY,
        // A flat label on a recess floor rides the cavity tool rather than the
        // body, so its prism stands on the floor inside the tool: lifted by its
        // own depth, its bottom face is the one that meets the floor.
        topZ: mode === 'flat' && onRecessFloor ? surfaceZ + flatTextPrismDepth(surfaceZ) : surfaceZ,
        depth: host.style.depth,
        hostThickness: surfaceZ,
        // A text element IS its text, so the element's rotation turns the
        // glyphs; other shapes rotate their cavity and carry a separate angle.
        angleDeg: cutout.shape === 'text' ? cutout.rotation : (cutout.textAngle ?? 0),
      });
      if (!result) return null;
      // Emboss below the fill top means "inside a recess" — reroute from the
      // fuse pile to the cavity carve so the raised text survives the cut pass.
      // Flat there imprints the cavity instead: fuses run before the cut that
      // opens the floor, so in the fuse pile the prism would sit inside solid
      // material and leave no outline.
      const op =
        result.op !== 'fuse' || !onRecessFloor ? result.op : mode === 'flat' ? 'imprint' : 'carve';
      return { solid: unwrap(clone(result.solid)), op };
    });
  };

  const floorZ = (depth: number): number =>
    solidSurfaceZ - Math.min(depth, Math.max(0, solidSurfaceZ - pocketFloorZ));
  const recess = floor === 'recess' && overCavity;
  const split = recess ? effectiveSplit(cutout) : null;
  if (!split) return labelAt(recess ? floorZ(cutout.cutDepth) : solidSurfaceZ);

  // On a split floor the caption sits on the floor under its centre, and where
  // it crosses the line each side's glyphs move to that side's floor: one plane
  // would bury them under the shallow floor or leave them hanging over the deep
  // one.
  const local = (x: number, y: number) => {
    const [px, py] = labelLocal(cutout, x, y, originX, originY);
    return { x: px, y: py };
  };
  const centreOnB = onSideB(split, local(centerX, centerY));
  const depthOn = (sideB: boolean): number => (sideB ? split.cutDepth : cutout.cutDepth);
  const clipToSide = (solid: Shape3D, sideB: boolean): Shape3D | null => {
    const prism = splitSidePrism(cutout, split, sideB, -1, solidSurfaceZ + LABEL_CLIP_HEADROOM_MM);
    const turned = rotate(prism, -cutout.rotation, { axis: [0, 0, 1] });
    prism.delete();
    const placed = translate(turned, [
      originX + cutout.x + cutout.width / 2,
      originY + cutout.y + cutout.depth / 2,
      0,
    ]);
    turned.delete();
    try {
      const clipped = intersect(solid, placed);
      if (!isOk(clipped)) return null;
      if (getSolids(clipped.value).length > 0) return clipped.value;
      clipped.value.delete();
      return null;
    } finally {
      solid.delete();
      placed.delete();
    }
  };
  const first = labelAt(floorZ(depthOn(centreOnB)));
  if (!first) {
    // The centre's side has no floor to carry text; the glyphs over the other
    // side's floor still print there.
    const other = labelAt(floorZ(depthOn(!centreOnB)));
    const kept = other ? clipToSide(other.solid, !centreOnB) : null;
    return kept && other ? { solid: kept, op: other.op } : null;
  }
  const box = getBounds(first.solid);
  const corners = [
    local(box.xMin, box.yMin),
    local(box.xMax, box.yMin),
    local(box.xMax, box.yMax),
    local(box.xMin, box.yMax),
  ];
  if (corners.every((p) => onSideB(split, p) === centreOnB)) return first;

  const second = labelAt(floorZ(depthOn(!centreOnB)));
  const near = clipToSide(first.solid, centreOnB);
  const far = second ? clipToSide(second.solid, !centreOnB) : null;
  if (!near || !far) {
    const only = near ?? far;
    return only ? { solid: only, op: first.op } : null;
  }
  const joined = fuse(near, far);
  near.delete();
  far.delete();
  return isOk(joined) ? { solid: joined.value, op: first.op } : null;
}
