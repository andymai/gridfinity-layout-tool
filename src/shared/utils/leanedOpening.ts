import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from 'polygon-clipping';
import type { Cutout } from '@/shared/types/bin';
import { resolveCutoutLeanDeg } from '@/shared/types/bin';
import { clearedProfile, entryChamferWidth, MIN_LOFTED_CHAMFER } from './cutoutFit';
import { cutoutOutlineRing, rotateAbout } from './cutoutOutline';
import { pathCutoutCut, pathHoleCuts } from './pathCutoutOutline';
import { trapezoidOutline } from './cutoutTrapezoid';
import { counterClockwise, runsPair, sweptOutline } from './sweptOutline';
import type { OutlinePoint } from './sweptOutline';
import { spendCrossings, spendWork } from './workBudget';

const OPENING_POINT_WORK = 1500;
/** Far enough past any bin to stand in for an unbounded half-plane (mm). */
const FAR_MM = 1e5;

/** polygon-clipping fails on near-coincident edges; see `booleanGeometry`. */
const SNAP_PER_MM = 1e6;

export interface CutterSections {
  readonly wall: Ring;
  readonly rim: Ring;
  readonly islands: readonly Ring[];
  readonly chamfer: number;
}

const snap = (ring: Ring): Ring =>
  ring.map(([x, y]): [number, number] => [
    Math.round(x * SNAP_PER_MM) / SNAP_PER_MM,
    Math.round(y * SNAP_PER_MM) / SNAP_PER_MM,
  ]);

/**
 * The rim, with its growth along local Y scaled by `yScale` from the wall
 * outward, as the worker grows the outlines it stretches by 1/cos across a lean.
 * Rims that do not pair vertex for vertex with the wall keep their growth.
 */
const scaleGrowthY = (wall: Ring, rim: Ring, yScale: number): Ring =>
  yScale === 1 || wall.length !== rim.length
    ? rim
    : rim.map(([x, y], i): [number, number] => [x, wall[i][1] + (y - wall[i][1]) * yScale]);

/**
 * The cutter's cross-sections in its own frame, centred on the box centre and
 * unturned: the cleared wall, the rim it flares to at an entry edge, and a
 * path's islands. The same sections the worker lofts (see `cutRing`).
 */
export function cutterSections(cutout: Cutout, depth: number, yScale = 1): CutterSections | null {
  const { clearance, w, d } = clearedProfile(cutout);
  const flare = entryChamferWidth({ ...cutout, cutDepth: depth });
  const chamfer = flare > MIN_LOFTED_CHAMFER ? flare : 0;

  if (cutout.shape === 'path') {
    const cut = pathCutoutCut(cutout, clearance, chamfer);
    if (cut) {
      const ring = (pts: readonly { x: number; y: number }[]): Ring => pts.map((p) => [p.x, p.y]);
      const wall = ring(cut.base);
      return {
        wall,
        rim: scaleGrowthY(wall, ring(cut.rim), yScale),
        islands: pathHoleCuts(cutout, clearance, chamfer).map((hole) => ring(hole.base)),
        chamfer,
      };
    }
  }

  if (cutout.shape === 'trapezoid') {
    const ring = (grow: number): Ring | null =>
      trapezoidOutline(cutout, clearance / 2 + grow)?.map((p): [number, number] => [p.x, p.y]) ??
      null;
    const wall = ring(0);
    const rim = ring(chamfer);
    return wall && rim
      ? { wall, rim: scaleGrowthY(wall, rim, yScale), islands: [], chamfer }
      : null;
  }

  const box = (grow: number): Ring | null =>
    cutoutOutlineRing({
      ...cutout,
      shape: cutout.shape === 'path' ? 'rectangle' : cutout.shape,
      x: -w / 2 - grow,
      y: -d / 2 - grow * yScale,
      width: w + 2 * grow,
      depth: d + 2 * grow * yScale,
      cornerRadius: cutout.cornerRadius + grow,
      rotation: 0,
    });
  const wall = box(0);
  const rim = box(chamfer);
  return wall && rim ? { wall, rim, islands: [], chamfer } : null;
}

const band = (y0: number, y1: number): Polygon => [
  [
    [-FAR_MM, y0],
    [FAR_MM, y0],
    [FAR_MM, y1],
    [-FAR_MM, y1],
  ],
];

/**
 * The hole a cutout leaves in the surface it opens on, in the interior frame:
 * one polygon per separate hole, or null when nothing reaches the surface.
 *
 * The worker turns the cutter about its mouth by the lean. Seen from above, the
 * wall's outline stretches by 1/cos across the lean, and the tilted floor ends
 * the opening `depth / sin(lean)` from the axis. An entry edge grows that
 * outline by its own width along both axes, as the worker cuts it on the
 * surface itself. Its slope between wall and rim is left out, which misplaces
 * the outline by less than the edge's width.
 *
 * On the side the floor travels toward, the wall stands upright under the edge,
 * so the rim is swept a further `edge * tan(lean)` that way. A path whose rim
 * cannot be swept keeps a knife edge there, by the same test the worker runs
 * (see `buildLeanedEntryTool`).
 *
 * A path with islands still has its entry edge cut square to the axis, so on
 * the side the floor tips away from, the surface meets the cutter above the
 * mouth, where the rim carries on straight up, and the rim widens that half.
 *
 * `depth` is the depth the worker cuts, measured along the lean.
 */
export function surfaceOpening(cutout: Cutout, depth: number): MultiPolygon | null {
  const s = cutterSections(cutout, depth);
  if (!s) return null;

  const lean = (resolveCutoutLeanDeg(cutout) * Math.PI) / 180;
  if (lean !== 0) spendWork([s.rim, ...s.islands].flat().length * OPENING_POINT_WORK);
  if (s.islands.length > 0) spendCrossings([s.rim, ...s.islands]);
  if (lean !== 0 && s.islands.length === 0) return surfaceEdgeOpening(cutout, depth, lean);
  let region: MultiPolygon;
  if (lean === 0) {
    region = [[snap(s.rim)]];
  } else {
    const reach = depth / Math.tan(Math.abs(lean));
    const hood = lean > 0 ? band(-FAR_MM, 0) : band(0, FAR_MM);
    const floor = lean > 0 ? band(0, reach) : band(-reach, 0);
    region = polygonClipping.union(
      polygonClipping.intersection([snap(s.rim)], hood),
      polygonClipping.intersection([snap(s.wall)], floor)
    );
  }
  if (s.islands.length > 0) {
    region = polygonClipping.difference(region, ...s.islands.map((ring) => [snap(ring)]));
  }
  if (region.length === 0) return null;

  const stretch = 1 / Math.cos(lean);
  const cx = cutout.x + cutout.width / 2;
  const cy = cutout.y + cutout.depth / 2;
  return region.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([x, y]) => rotateAbout(cx + x, cy + y * stretch, cx, cy, cutout.rotation))
    )
  );
}

function surfaceEdgeOpening(cutout: Cutout, depth: number, lean: number): MultiPolygon | null {
  const s = cutterSections(cutout, depth, Math.cos(lean));
  if (!s) return null;

  const stretched = (ring: Ring): OutlinePoint[] =>
    ring.map(([x, y]) => ({ x, y: y / Math.cos(lean) }));
  const outline = stretched(s.rim);
  const stands = cutout.shape !== 'path' || runsPair(stretched(s.wall), outline, lean > 0 ? 1 : -1);
  const swept =
    (stands ? sweptOutline(outline, s.chamfer * Math.tan(lean)) : null) ??
    counterClockwise(outline);
  const rim: MultiPolygon = [[snap(swept.map((p): [number, number] => [p.x, p.y]))]];
  const reach = depth / Math.sin(Math.abs(lean));
  const open = lean > 0 ? band(-FAR_MM, reach) : band(-reach, FAR_MM);
  const region = polygonClipping.intersection(rim, open);
  if (region.length === 0) return null;

  const cx = cutout.x + cutout.width / 2;
  const cy = cutout.y + cutout.depth / 2;
  return region.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([x, y]) => rotateAbout(cx + x, cy + y, cx, cy, cutout.rotation))
    )
  );
}
