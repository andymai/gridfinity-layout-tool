import { box, fuse, intersect, rotate, unwrap } from 'brepjs';
import type { Drawing, Shape3D, Sketch } from 'brepjs';
import type { CutoutEntryProfile } from '@/shared/types/bin';
import { entryEdgeStations } from '@/shared/utils/cutoutFit';

/**
 * The outlines of a pocket's entry edge, in the tool's own frame (before it
 * leans): the wall at fraction 0, the rim at 1. `yScale` scales how far the
 * outline grows along local Y, so a leaned tool can grow by the same distance
 * on every side of its opening once that opening is stretched by 1/cos.
 *
 * On a curved wall that holds on the two axes only. Between them the edge is
 * narrower than its width, and the more so the steeper the lean.
 */
export interface LeanedEntrySections {
  readonly outline: (fraction: number, yScale?: number) => Drawing;
  readonly rimReach: number;
  readonly rimHalfWidth: number;
}

export interface LeanedEntryTool {
  readonly sections: LeanedEntrySections;
  readonly leanDeg: number;
  readonly cutDepth: number;
  readonly flare: number;
  /** Vertical depth below the mouth of the plane the edge opens in: 0 at the surface, a tray floor's depth under it. */
  readonly openingDepth?: number;
  /** How far the rim stands straight up from that plane. */
  readonly carry?: number;
  readonly bandOnly?: boolean;
  readonly profile: CutoutEntryProfile;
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
 * On the side the pocket leans toward, the wall overhangs the opening at 90°
 * less the lean, and an edge there could only round a knife edge. So that wall
 * stands upright for the edge's own depth, as the same band built where it
 * meets the wall. The edge then cuts a square corner there, as on a straight
 * pocket, and the opening is `flare * tan(lean)` wider on that side.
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

  // `depth` is measured down from the mouth; above `upright` the wall stays upright.
  const slice = (fraction: number, depth: number, upright = opening): Sketch => {
    const shift = Math.max(depth, upright) * tan;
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
  const band = (upright: number): Sketch[] => [
    ...entryEdgeStations(tool.profile).map(({ grow, rise }) =>
      slice(grow, opening + tool.flare * (1 - rise), upright)
    ),
    slice(1, opening - carry, upright),
  ];
  const [first, ...rest] = [...(tool.bandOnly ? [] : [slice(0, bottomDepth)]), ...band(opening)];
  const [standFirst, ...standRest] = band(opening + tool.flare);
  const sloped = first.loftWith(rest, { ruled: true });
  const standing = standFirst.loftWith(standRest, { ruled: true });
  const joined = fuse(sloped, standing);
  standing.delete();
  // Without the upright band the tool still cuts its edge, as a knife edge on that side.
  const upright = joined.ok ? joined.value : sloped;
  if (joined.ok) sloped.delete();

  const leaned = rotate(upright, -tool.leanDeg, { at: [0, 0, tool.cutDepth], axis: [1, 0, 0] });
  upright.delete();

  const top = tool.cutDepth + (carry + reach * Math.abs(Math.sin(tilt))) / cos + BOX_MARGIN_MM;
  const floor = box(
    2 * (tool.sections.rimHalfWidth + BOX_MARGIN_MM),
    2 * (reach + BOX_MARGIN_MM),
    top,
    {
      at: [0, 0, top / 2],
    }
  );
  try {
    return unwrap(intersect(leaned, floor));
  } finally {
    leaned.delete();
    floor.delete();
  }
}
