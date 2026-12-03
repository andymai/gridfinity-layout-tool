import { box, intersect, rotate, unwrap } from 'brepjs';
import type { Drawing, Shape3D, Sketch } from 'brepjs';
import type { CutoutEntryProfile } from '@/shared/types/bin';
import { entryEdgeStations } from '@/shared/utils/cutoutFit';

/**
 * The outlines of a pocket's entry edge, in the tool's own frame (before it
 * leans): the wall at fraction 0, the rim at 1. `yScale` scales how far the
 * outline grows along local Y, so a leaned tool can grow by the same distance
 * on every side of its opening once that opening is stretched by 1/cos.
 */
export interface LeanedEntrySections {
  readonly outline: (fraction: number, yScale?: number) => Drawing;
  /** How far the rim reaches along local Y from the centre. */
  readonly rimReach: number;
}

export interface LeanedEntryTool {
  readonly sections: LeanedEntrySections;
  readonly leanDeg: number;
  /** Depth of the mouth along the tool's axis, which is its height above the floor. */
  readonly cutDepth: number;
  readonly flare: number;
  /** Vertical depth below the mouth of the plane the edge opens in: 0 at the surface, a tray floor's depth under it. */
  readonly openingDepth?: number;
  /** How far the rim stands straight up from that plane. */
  readonly carry?: number;
  /** Build the flaring band alone, without the wall under it. */
  readonly bandOnly?: boolean;
  readonly profile: CutoutEntryProfile;
  /** Half the width of the widest outline, rim included. */
  readonly halfWidth: number;
}

/** The straight run the rim carries above the surface; the interior clip trims it. */
const ABOVE_SURFACE_MM = 1;

/** Room past the pocket on every side, so the floor box never touches a wall. */
const BOX_MARGIN_MM = 10;

/**
 * A leaned pocket's tool with its entry edge on the surface it opens on.
 *
 * The edge is built where the surface is: every station is a horizontal slice
 * of the leaned wall, grown by the flare, so the edge follows the whole rim of
 * the opening. A flare square to the tool's axis would meet the surface along
 * one band only.
 *
 * A horizontal slice of the leaned wall is the tool's outline stretched by
 * 1/cos across the lean and moved `depth * tan(lean)` along it, so the slices
 * stack into a loft in the frame the lean lands in. That loft is turned back
 * into the tool frame and trimmed at the floor, which is what a leaned pocket
 * ends at; the caller then leans it like any other tool.
 *
 * Returns the tool in the tool frame, its mouth at `cutDepth`, its floor at 0.
 */
export function buildLeanedEntryTool(tool: LeanedEntryTool): Shape3D {
  const tilt = (tool.leanDeg * Math.PI) / 180;
  const cos = Math.cos(tilt);
  const tan = Math.tan(tilt);
  const reach = tool.sections.rimReach;
  const opening = tool.openingDepth ?? 0;
  const carry = Math.max(tool.carry ?? 0, ABOVE_SURFACE_MM);

  // `depth` is measured down from the mouth; the rim above the opening stays upright.
  const slice = (fraction: number, depth: number): Sketch => {
    const shift = Math.max(depth, opening) * tan;
    return tool.sections
      .outline(fraction, cos)
      .stretch(1 / cos, [0, 1], [0, 0])
      .translate(0, shift)
      .sketchOnPlane('XY', tool.cutDepth - depth) as Sketch;
  };

  // Below the lowest point the tilted floor reaches, so the floor box trims it.
  const bottomDepth = Math.max(
    reach * Math.abs(Math.sin(tilt)) + tool.cutDepth * cos + 1,
    opening + tool.flare + 1
  );
  const stations = entryEdgeStations(tool.profile).map(({ grow, rise }) =>
    slice(grow, opening + tool.flare * (1 - rise))
  );
  const [first, ...rest] = [
    ...(tool.bandOnly ? [] : [slice(0, bottomDepth)]),
    ...stations,
    slice(1, opening - carry),
  ];
  const upright = first.loftWith(rest, { ruled: true });

  const leaned = rotate(upright, -tool.leanDeg, { at: [0, 0, tool.cutDepth], axis: [1, 0, 0] });
  upright.delete();

  const top = tool.cutDepth + (carry + reach * Math.abs(Math.sin(tilt))) / cos + BOX_MARGIN_MM;
  const floor = box(2 * (tool.halfWidth + BOX_MARGIN_MM), 2 * (reach + BOX_MARGIN_MM), top, {
    at: [0, 0, top / 2],
  });
  try {
    return unwrap(intersect(leaned, floor));
  } finally {
    leaned.delete();
    floor.delete();
  }
}
