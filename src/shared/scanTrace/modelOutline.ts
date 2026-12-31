import { TRACE_GRID } from '@/shared/photo/modelTrace';
import type { ModelTrace, TracePoint } from '@/shared/photo/modelTrace';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { signedArea } from '@/shared/utils/polygon';
import { fitSmoothPolygon } from './curveFit';
import { followEdge, type EdgePath } from './edgePath';
import type { FinishedOutline } from './traceOutlines';
import type { ImageDataLike, Point } from './types';

/** The long edge of the photo that a model outlines, where its hand is a few pixels off. */
const SKETCH_EDGE_PX = 1568;
/** In pixels of that photo. The snap looks this far either side of the sketch. */
const REACH = 8;
/** In pixels of that photo. How far along the edge a place is settled from its neighbours. */
const SETTLE = 6;
/** In pixels of that photo. A place keeps its edge only when a third of the places this far either side show one. */
const LONE = 30;
/** In pixels of that photo. The sketch is averaged this far either way. */
const SOFTEN = 4;
/** The weight of a place with no edge, against 1 for a place on the ring's usual edge. */
const FAINT = 0.01;
const FINAL_FIT = 2;
/** The fit of an outline that lies on its edge: closer, since its points are measured and not drawn. */
const EDGE_FIT = 0.3;
/** In strides. A loop this short is a corner that the move folded, and is cut. */
const SMALL_LOOP = 12;
/** A sketch with more outline than this, in perimeters of the photo, is not searched for edges. */
const MAX_PERIMETERS = 2;

const perimeterOf = (ring: readonly Point[]): number =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);

const turn = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

const cross = (a: Point, b: Point, c: Point, d: Point): boolean =>
  turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

/**
 * `ring` with each short loop cut out. A move into a sharp corner folds the
 * ring there and nowhere else, so the corner loses its tip and the rest of
 * the ring keeps its move.
 */
function withoutSmallLoops(ring: readonly Point[]): Point[] {
  let points = ring.slice();
  for (let round = 0; round < 64; round++) {
    const n = points.length;
    let cut: [number, number] | null = null;
    for (let i = 0; i < n && cut === null; i++) {
      for (let length = 2; length <= SMALL_LOOP && length < n - 2; length++) {
        const j = (i + length) % n;
        if (cross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) {
          cut = [i, j];
          break;
        }
      }
    }
    if (cut === null) break;
    const [i, j] = cut;
    points = points.filter((_, k) => (i < j ? k <= i || k > j : k > j && k <= i));
  }
  return points;
}

export interface ModelOutlineOptions {
  /** The ring is a hole: the tool is outside it and the surface inside. */
  readonly hole?: boolean;
}

function ringMean(values: readonly number[], half: number): number[] {
  const n = values.length;
  const span = Math.min(half, (n - 1) >> 1);
  let sum = 0;
  for (let k = -span; k <= span; k++) sum += values[(k + n) % n];
  return values.map((_, i) => {
    const mean = sum / (2 * span + 1);
    sum += values[(i + span + 1) % n] - values[(i - span + n) % n];
    return mean;
  });
}

function resample(ring: readonly Point[], spacing: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / spacing));
    for (let k = 0; k < count; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count });
    }
  }
  return out;
}

/**
 * The sketch as points a pixel apart, each the average of the stretch around
 * it, a few pixels either way. A curve
 * fitted to the sketch itself can overshoot into a fold where the hand
 * wavered, and an average cannot.
 */
function softened(sketch: readonly Point[], scale: number): Point[] {
  const dense = resample(sketch, 1);
  const n = dense.length;
  const span = Math.min(Math.max(2, Math.round(SOFTEN * scale)), (n - 1) >> 1);
  const xs = ringMean(
    dense.map((p) => p.x),
    span
  );
  const ys = ringMean(
    dense.map((p) => p.y),
    span
  );
  return dense.map((_, i) => ({ x: xs[i], y: ys[i] }));
}

const thinned = (ring: readonly Point[], stride: number): Point[] =>
  ring.filter((_, i) => i % stride === 0);

/**
 * A model's by-eye outline as a smooth ring, for a caller with no photo to
 * check it against. `scale` is the photo's long edge over SKETCH_EDGE_PX.
 */
export function smoothModelOutline(sketch: readonly Point[], scale = 1): Point[] {
  if (sketch.length < 3) return sketch.slice();
  const stride = Math.max(2, Math.round(4 * scale));
  return fitSmoothPolygon(thinned(softened(sketch, scale), stride), FINAL_FIT * scale * scale);
}

/**
 * The path's offsets, each read from a line fitted through those near it,
 * weighted by how clear the edge is there. A place on a faint stretch reads
 * noise, and takes its offset from the clear edge either side of it.
 *
 * A line and not a mean: the offsets are measured from a sketch that wavers,
 * so along a straight edge they rise and fall, and a mean with more weight on
 * one side would carry that waver into the outline.
 */
function settled(path: EdgePath, sigma: number, lone: number): number[] {
  const n = path.offsets.length;
  const reach = Math.min(Math.round(lone), (n - 1) >> 1);
  const seen = new Int32Array(2 * n + 1);
  for (let i = 0; i < 2 * n; i++) seen[i + 1] = seen[i] + (path.clear[i % n] > 0 ? 1 : 0);
  const span = Math.min(Math.ceil(3 * sigma), (n - 1) >> 1);
  const near = Array.from({ length: 2 * span + 1 }, (_, j) =>
    Math.exp(-((j - span) ** 2) / (2 * sigma * sigma))
  );
  // A short mark with no edge round it is a scratch or a glint, not the tool's edge. Past the
  // end of an edge that shows, the offset falls away with the distance and not at one place,
  // which would leave a notch.
  const fall = 2 * reach;
  const away = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const from = (i - reach + n) % n;
    if ((seen[from + 2 * reach + 1] - seen[from]) * 3 >= 2 * reach + 1) away[i] = 0;
  }
  // Twice round each way, so a distance carries across the ring's start.
  for (let i = 1; i < 2 * n; i++) away[i % n] = Math.min(away[i % n], away[(i - 1) % n] + 1);
  for (let i = 2 * n - 2; i >= 0; i--) away[i % n] = Math.min(away[i % n], away[(i + 1) % n] + 1);
  const shown = Array.from(away, (distance) => Math.max(0, 1 - distance / fall));
  return Array.from(path.offsets, (_, i) => {
    if (shown[i] === 0) return 0;
    let [w, x, xx, y, xy] = [0, 0, 0, 0, 0];
    let [low, high] = [Infinity, -Infinity];
    for (let j = -span; j <= span; j++) {
      const at = (i + j + n) % n;
      const weight = near[j + span] * (path.clear[at] ** 2 + FAINT);
      const offset = path.offsets[at];
      low = Math.min(low, offset);
      high = Math.max(high, offset);
      w += weight;
      x += weight * j;
      xx += weight * j * j;
      y += weight * offset;
      xy += weight * j * offset;
    }
    const spread = w * xx - x * x;
    // With the weight all on one place there is no line to fit, and the mean stands.
    const fitted = spread > 1e-9 * w * w ? (xx * y - x * xy) / spread : y / w;
    return Math.min(high, Math.max(low, fitted)) * shown[i];
  });
}

/**
 * `ring` moved onto the path of the tool's edge beside it, as one point every
 * few pixels. Null: the photo shows no edge to move to, or the move folds the
 * ring, also at half its length.
 */
function movedToEdge(
  image: ImageDataLike,
  ring: readonly Point[],
  scale: number,
  hole: boolean | undefined
): Point[] | null {
  const path = followEdge(image, ring, { reach: REACH * scale, hole });
  if (path === null) return null;
  const { points, normals } = path;
  const agreed = settled(path, SETTLE * scale, LONE * scale);
  if (agreed.every((offset) => offset === 0)) return null;
  const stride = Math.max(2, Math.round(4 * scale));
  for (const share of [1, 0.5]) {
    const moved: Point[] = [];
    let kept = -1;
    for (let i = 0; i < points.length; i += stride) {
      const next = {
        x: points[i].x + normals[i].x * agreed[i] * share,
        y: points[i].y + normals[i].y * agreed[i] * share,
      };
      const last = moved.at(-1);
      // A point that moved into a corner can land behind the one before it. It is left out.
      const forward =
        last === undefined ||
        (next.x - last.x) * (points[i].x - points[kept].x) +
          (next.y - last.y) * (points[i].y - points[kept].y) >
          0;
      if (!forward) continue;
      moved.push(next);
      kept = i;
    }
    const whole = withoutSmallLoops(moved);
    if (whole.length >= 3 && !polylineCrosses(whole)) return whole;
  }
  return null;
}

/**
 * A model's by-eye outline of a tool, moved onto the tool's edge in the photo
 * and smoothed. The model finds the tool and its shape, but its hand is a few
 * pixels off and wavers along a straight edge. The edge is followed as one
 * path round the tool, so glare beside a point does not move it and a faint
 * stretch is carried by the clear ones. Where the photo shows no edge, the
 * smooth sketch stands.
 */
export function finishModelOutline(
  image: ImageDataLike,
  sketch: readonly Point[],
  options: ModelOutlineOptions = {}
): Point[] {
  if (sketch.length < 3) return sketch.slice();
  const scale = Math.max(image.width, image.height) / SKETCH_EDGE_PX;
  const smooth = smoothModelOutline(sketch, scale);
  if (perimeterOf(sketch) > MAX_PERIMETERS * 2 * (image.width + image.height)) return smooth;
  const moved = movedToEdge(image, softened(sketch, scale), scale, options.hole);
  if (moved === null) return smooth;
  const finished = fitSmoothPolygon(moved, EDGE_FIT * scale * scale);
  // Every point moves about the reach at most, so the area changes by little more than the reach
  // along the whole outline. A fixed share of the area would refuse the right outline of a thin tool.
  const change = Math.abs(Math.abs(signedArea(finished)) - Math.abs(signedArea(smooth)));
  const sound =
    finished.length >= 3 &&
    change <= perimeterOf(smooth) * REACH * scale * 1.25 &&
    !polylineCrosses(finished);
  return sound ? finished : smooth;
}

/** A tool of a model's trace, finished, in the pixels of the photo. */
export interface ModelOutline extends FinishedOutline {
  /** The model's name for the tool, or empty. */
  readonly name: string;
}

/** Without `image`, as for a caller that never saw the photo, the outlines are only smoothed. */
export function outlinesOfModelTrace(
  trace: Pick<ModelTrace, 'tools'>,
  size: { readonly width: number; readonly height: number },
  image?: ImageDataLike
): ModelOutline[] {
  const scale = Math.max(size.width, size.height) / SKETCH_EDGE_PX;
  const inPixels = (ring: readonly TracePoint[]): Point[] =>
    ring.map(([x, y]) => ({ x: (x / TRACE_GRID) * size.width, y: (y / TRACE_GRID) * size.height }));
  const finished = (ring: readonly TracePoint[], hole: boolean): Point[] =>
    image
      ? finishModelOutline(image, inPixels(ring), { hole })
      : smoothModelOutline(inPixels(ring), scale);
  // A ring that crosses itself is cut as its bounding box, so it goes. Smoothing can fold a
  // thin tip that the model drew right, and then the ring stands as the model drew it.
  const sound = (ring: readonly Point[]): boolean => ring.length >= 3 && !polylineCrosses(ring);
  const kept = (ring: readonly TracePoint[], hole: boolean): Point[] => {
    const done = finished(ring, hole);
    return sound(done) ? done : inPixels(ring);
  };
  return trace.tools
    .map((tool) => ({
      name: tool.name,
      contour: kept(tool.outline, false),
      holes: tool.holes.map((hole) => kept(hole, true)).filter(sound),
    }))
    .filter((tool) => sound(tool.contour));
}
