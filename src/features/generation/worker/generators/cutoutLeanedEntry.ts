import {
  box,
  draw,
  getBounds,
  getFaces,
  intersect,
  isValid,
  loft,
  polygon,
  rotate,
  solid,
  unwrap,
} from 'brepjs';
import type { DrawingPen, Face, Shape3D, Sketch, Vec3, Wire } from 'brepjs';
import type { CutoutEntryProfile } from '@/shared/types/bin';
import { entryEdgeStations } from '@/shared/utils/cutoutFit';
import { pairedRuns, sweepRuns, sweptOutline } from '@/shared/utils/sweptOutline';
import type { OutlinePiece, OutlinePoint, SweepRun } from '@/shared/utils/sweptOutline';

/**
 * The outlines of a pocket's entry edge, in the tool's own frame (before it
 * leans): the wall at fraction 0, the rim at 1, counter-clockwise. `yScale`
 * scales how far the outline grows along local Y, so a leaned tool can grow by
 * the same distance on every side of its opening once that opening is
 * stretched by 1/cos.
 *
 * On a curved wall that holds on the two axes only. Between them the edge is
 * narrower than its width, and the more so the steeper the lean.
 */
export interface LeanedEntrySections {
  readonly contour: (fraction: number, yScale: number) => readonly OutlinePiece[];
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

/** Closer than this, two corners of a section are one (mm). */
const SAME_POINT_MM = 1e-9;

/** A horizontal slice of the tool, `depth` below the mouth. */
interface Level {
  readonly fraction: number;
  readonly depth: number;
}

interface Frame {
  readonly cos: number;
  readonly tan: number;
  readonly cutDepth: number;
  /** Where the wall stands for a slice at `depth`. */
  readonly wallShift: (depth: number) => number;
  /** Where the upright wall under the edge stands for that slice. */
  readonly standShift: (depth: number) => number;
}

/** Where a pen stands after it traces a run: the run's end, moved `dy`. */
interface Traced {
  readonly pen: DrawingPen;
  readonly x: number;
  readonly y: number;
}

function trace(pieces: readonly OutlinePiece[], dy: number, after: Traced | null): Traced {
  const start = pieces[0].from;
  let p = after === null ? draw([start.x, start.y + dy]) : after.pen;
  if (after !== null && Math.hypot(after.x - start.x, after.y - start.y - dy) > SAME_POINT_MM) {
    p = p.lineTo([start.x, start.y + dy]);
  }
  for (const piece of pieces) {
    const to: [number, number] = [piece.to.x, piece.to.y + dy];
    p = piece.via ? p.threePointsArcTo(to, [piece.via.x, piece.via.y + dy]) : p.lineTo(to);
  }
  const end = pieces[pieces.length - 1].to;
  return { pen: p, x: end.x, y: end.y + dy };
}

/** A pen's outline placed as the slice at `level`: stretched across the lean and moved along it. */
function placed(traced: Traced, close: boolean, level: Level, frame: Frame): Sketch {
  return (close ? traced.pen.close() : traced.pen.done())
    .stretch(1 / frame.cos, [0, 1], [0, 0])
    .translate(0, frame.wallShift(level.depth))
    .sketchOnPlane('XY', frame.cutDepth - level.depth) as Sketch;
}

/** The leaned wall with its edge, every slice where the wall stands: a knife edge on the side it leans toward. */
function slopedBody(
  sections: LeanedEntrySections,
  levels: readonly Level[],
  frame: Frame
): Shape3D {
  const [first, ...rest] = levels.map((level) =>
    placed(trace(sections.contour(level.fraction, frame.cos), 0, null), true, level, frame)
  );
  return first.loftWith(rest, { ruled: true });
}

/** A piece's length, an arc's taken through its middle point. */
function pieceLength({ from, to, via }: OutlinePiece): number {
  if (via === undefined) return Math.hypot(to.x - from.x, to.y - from.y);
  return Math.hypot(via.x - from.x, via.y - from.y) + Math.hypot(to.x - via.x, to.y - via.y);
}

/**
 * Every slice's runs with as many pieces as the slice that holds the most. A
 * sharp wall under a rounded rim is the one case where they differ: there a run
 * is one straight piece, and each round corner above it grows from a point. A
 * loft cannot reach a point without an edge of no length, so the straight piece
 * is split in the proportions of the nearest slice that has rounded, and the
 * loft pairs the pieces one to one. Left to pair them itself, the loft cuts
 * every slice at every other slice's joints, and the slivers that leaves turn
 * into triangles with no area on export.
 *
 * Null when a run differs in some other way.
 */
function matchedPieces(
  runsAt: readonly SweepRun<OutlinePiece>[][]
): SweepRun<OutlinePiece>[][] | null {
  const out = runsAt.map((runs) => [...runs]);
  for (let r = 0; r < runsAt[0].length; r++) {
    const counts = runsAt.map((runs) => runs[r].pieces.length);
    const most = Math.max(...counts);
    for (let i = 0; i < runsAt.length; i++) {
      if (counts[i] === most) continue;
      const [line] = runsAt[i][r].pieces;
      if (counts[i] !== 1 || line.via !== undefined) return null;
      let j = -1;
      for (let k = 0; k < runsAt.length; k++) {
        if (counts[k] === most && (j < 0 || Math.abs(k - i) < Math.abs(j - i))) j = k;
      }
      const lengths = runsAt[j][r].pieces.map(pieceLength);
      const total = lengths.reduce((sum, length) => sum + length, 0);
      const { from, to } = line;
      const stops: OutlinePoint[] = [from];
      let along = 0;
      for (const length of lengths.slice(0, -1)) {
        along += length / total;
        stops.push({ x: from.x + along * (to.x - from.x), y: from.y + along * (to.y - from.y) });
      }
      stops.push(to);
      out[i][r] = {
        moves: runsAt[i][r].moves,
        pieces: stops.slice(1).map((stop, q) => ({ from: stops[q], to: stop })),
      };
    }
  }
  return out;
}

/**
 * The leaned wall with its edge, where the wall on the side it leans toward
 * stands upright under the edge. Each slice is the outline swept along the
 * lean, from where the wall stands to where the upright wall does: the runs
 * that face the lean move, the others stay, and a straight side joins each pair.
 * That side shrinks to a point where the edge ends on the wall, which no loft
 * of whole slices can reach, so the runs are lofted on their own, the sides are
 * flat faces, and they are sewn shut with the end slices.
 *
 * Null when the outline cannot be swept that way: when its slices do not split
 * into runs that pair up, or the rim swept across the lean crosses itself (see
 * {@link sweptOutline}), or the faces do not close into a solid.
 */
function standingBody(
  sections: LeanedEntrySections,
  levels: readonly Level[],
  frame: Frame
): Shape3D | null {
  const toward = frame.tan > 0 ? 1 : -1;
  const contours = levels.map((level) => sections.contour(level.fraction, frame.cos));
  const paired: SweepRun<OutlinePiece>[][] = [];
  for (const contour of contours) {
    const split = sweepRuns(contour, toward);
    const runs = split && paired.length > 0 ? pairedRuns(split, paired[0]) : split;
    if (!runs) return null;
    paired.push(runs);
  }
  const runsAt = matchedPieces(paired);
  if (!runsAt) return null;
  const top = levels[levels.length - 1];
  const rim = contours[contours.length - 1];
  if (rim.every((piece) => piece.via === undefined)) {
    const stretched = rim.map((piece) => ({ x: piece.from.x, y: piece.from.y / frame.cos }));
    const stand = frame.standShift(top.depth) - frame.wallShift(top.depth);
    if (!sweptOutline(stretched, stand)) return null;
  }

  const lift = (level: Level, run: SweepRun<OutlinePiece>): number =>
    run.moves ? (frame.standShift(level.depth) - frame.wallShift(level.depth)) * frame.cos : 0;
  const point = (level: Level, p: OutlinePoint, dy: number): Vec3 => [
    p.x,
    (p.y + dy) / frame.cos + frame.wallShift(level.depth),
    frame.cutDepth - level.depth,
  ];

  const sketches: Sketch[] = [];
  const lofts: Shape3D[] = [];
  const faces: Face[] = [];
  try {
    const runCount = runsAt[0].length;
    for (let r = 0; r < runCount; r++) {
      const wires: Wire[] = levels.map((level, i) => {
        const run = runsAt[i][r];
        const sketch = placed(trace(run.pieces, lift(level, run), null), false, level, frame);
        sketches.push(sketch);
        return sketch.wire;
      });
      const lofted = loft(wires, { ruled: true });
      if (!lofted.ok) return null;
      lofts.push(lofted.value);
      // The loft closes each end of an open run with a flat face of its own;
      // the end slices close the body instead.
      for (const face of getFaces(lofted.value)) {
        const b = getBounds(face);
        if (b.zMax - b.zMin > SAME_POINT_MM) faces.push(face);
      }
    }

    for (let r = 0; r < runCount; r++) {
      const corners = levels.map((level, i): [Vec3, Vec3] => {
        const run = runsAt[i][r];
        const next = runsAt[i][(r + 1) % runCount];
        const end = run.pieces[run.pieces.length - 1].to;
        return [
          point(level, end, lift(level, run)),
          point(level, next.pieces[0].from, lift(level, next)),
        ];
      });
      for (let i = 0; i + 1 < levels.length; i++) {
        const ring = [corners[i][0], corners[i][1], corners[i + 1][1], corners[i + 1][0]].filter(
          (p, k, all) => {
            const q = all[(k + 1) % all.length];
            return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > SAME_POINT_MM;
          }
        );
        if (ring.length < 3) continue;
        const side = polygon(ring);
        if (!side.ok) return null;
        faces.push(side.value);
      }
    }

    for (const i of [0, levels.length - 1]) {
      let traced: Traced | null = null;
      for (const run of runsAt[i]) traced = trace(run.pieces, lift(levels[i], run), traced);
      if (!traced) return null;
      const cap = placed(traced, true, levels[i], frame);
      sketches.push(cap);
      faces.push(cap.face());
    }
    const body = solid(faces);
    if (!body.ok) return null;
    if (isValid(body.value)) return body.value;
    body.value.delete();
    return null;
  } finally {
    for (const sketch of sketches) sketch.delete();
    for (const face of faces) face.delete();
    for (const lofted of lofts) lofted.delete();
  }
}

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
 * stands upright for the edge's own depth, where the wall is at the foot of the
 * edge. The edge then cuts a square corner there, as on a straight pocket, and
 * the opening is `flare * tan(lean)` longer that way. An outline that cannot
 * stand (see {@link standingBody}) keeps the knife edge.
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
  const frame: Frame = {
    cos,
    tan,
    cutDepth: tool.cutDepth,
    wallShift: (depth) => Math.max(depth, opening) * tan,
    standShift: (depth) => Math.max(depth, opening + tool.flare) * tan,
  };

  // Below the lowest point the tilted floor reaches, so the floor box trims it.
  const bottomDepth = Math.max(
    reach * Math.abs(Math.sin(tilt)) + tool.cutDepth * cos + 1,
    opening + tool.flare + 1
  );
  const levels: Level[] = [
    ...(tool.bandOnly ? [] : [{ fraction: 0, depth: bottomDepth }]),
    ...entryEdgeStations(tool.profile).map(({ grow, rise }) => ({
      fraction: grow,
      depth: opening + tool.flare * (1 - rise),
    })),
    { fraction: 1, depth: opening - carry },
  ];
  let body: Shape3D | null = null;
  if (tan !== 0 && tool.flare > 0) {
    try {
      body = standingBody(tool.sections, levels, frame);
    } catch {
      body = null;
    }
  }
  body ??= slopedBody(tool.sections, levels, frame);

  const leaned = rotate(body, -tool.leanDeg, { at: [0, 0, tool.cutDepth], axis: [1, 0, 0] });
  body.delete();

  const topZ = tool.cutDepth + (carry + reach * Math.abs(Math.sin(tilt))) / cos + BOX_MARGIN_MM;
  const floor = box(
    2 * (tool.sections.rimHalfWidth + BOX_MARGIN_MM),
    2 * (reach + BOX_MARGIN_MM),
    topZ,
    {
      at: [0, 0, topZ / 2],
    }
  );
  try {
    return unwrap(intersect(leaned, floor));
  } finally {
    leaned.delete();
    floor.delete();
  }
}
