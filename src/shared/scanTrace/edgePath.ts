import { signedArea } from '@/shared/utils/polygon';
import { toLab } from './colorSegment';
import type { ImageDataLike, Point } from './types';

export interface EdgePathOptions {
  /** How far either side of the ring the edge is looked for, in pixels. */
  readonly reach: number;
  /** The ring is a hole: the tool is outside it and the surface inside. */
  readonly hole?: boolean;
}

export interface EdgePath {
  /** The ring as points about a pixel apart. */
  readonly points: readonly Point[];
  /** From the tool to the surface, one for each point. */
  readonly normals: readonly Point[];
  /** How far along its normal each point's edge is, in pixels. */
  readonly offsets: Float64Array;
  /** How clear the edge is at each point, from 0 to 1 of the ring's usual edge. */
  readonly clear: Float64Array;
}

const STEP = 0.5;
/** In pixels. The colours this far either side of a place are compared, so a blurred edge still reads as one step. */
const SIDE = 2;
const TANGENT_SPAN = 6;
/** In steps for each pixel along the ring: the path turns at most 45° from the ring. */
const MAX_TURN = 2;
/** What a turn of one step costs, against 1 for leaving the ring's usual edge. */
const TURN_COST = 0.2;
/** What the end of reach costs, so a path with nothing to follow stays on the ring. */
const AWAY_COST = 0.03;
/** A step smaller than this, in Lab units, is noise or a tool the colour of its surface. */
const MIN_STEP = 5;
/** What a step is worth when its outer side is no nearer the colour past reach than its inner side. */
const AGAINST = 0.5;
const TOWARD_SHARE = 0.3;
/** Lightness against 1 for colour: a cast shadow changes the lightness only, and must count less than the tool's edge beside it. */
const LIGHTNESS = 0.25;
const WEIGHT = [LIGHTNESS, 1, 1];
/** In pixels. The edge is placed this far either side of the path, at most. */
const PLACE = 1.5;
const FINE = 0.25;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function resample(ring: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k < count; k++) {
      out.push({ x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count });
    }
  }
  return out;
}

/**
 * The edge beside a rough ring, as one path round it.
 *
 * `findEdgeSteps` scores a place by how far its colour is from the surface's,
 * which holds for a mask on one plain surface. A ring that a model drew lies
 * on any surface, and a reflection beside the tool is then no surface at all.
 * Here a place is scored by the step in colour across it, whatever the two
 * colours are, and the places are chosen together: the path that crosses the
 * most step for the least turning. A clear stretch carries a faint one, and a
 * glint beside one point does not move it.
 *
 * Where on the path's step the edge lies is read in linear light, as
 * `findEdgeSteps` reads it: the steepest change in encoded colour lies beside
 * the edge, by a share of the blur, on the darker side.
 *
 * Null: the ring is too small to look from.
 */
export function followEdge(
  image: ImageDataLike,
  ring: readonly Point[],
  options: EdgePathOptions
): EdgePath | null {
  const points = resample(ring);
  const n = points.length;
  if (ring.length < 3 || n < 8) return null;
  const turn = (signedArea(points) >= 0 ? 1 : -1) * (options.hole ? -1 : 1);
  const normals = points.map((_, i) => {
    const a = points[(i - TANGENT_SPAN + n) % n];
    const b = points[(i + TANGENT_SPAN) % n];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (turn * (b.y - a.y)) / length, y: (-turn * (b.x - a.x)) / length };
  });

  const half = Math.max(1, Math.round(options.reach / STEP));
  const side = Math.round(SIDE / STEP);
  const states = 2 * half + 1;
  const margin = Math.ceil(options.reach + SIDE) + 2;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const x0 = Math.max(0, Math.floor(minX) - margin);
  const y0 = Math.max(0, Math.floor(minY) - margin);
  const width = Math.min(image.width - 1, Math.ceil(maxX) + margin) - x0 + 1;
  const height = Math.min(image.height - 1, Math.ceil(maxY) + margin) - y0 + 1;
  if (width < 2 || height < 2) return null;
  const crop = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((y + y0) * image.width + x0) * 4;
    crop.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  const lab = toLab({ width, height, data: crop });
  const fields = [lab.L, lab.a, lab.b];
  const light = [0, 1, 2].map((channel) => {
    const field = new Float32Array(width * height);
    for (let i = 0; i < field.length; i++) field[i] = LINEAR[crop[i * 4 + channel]];
    return field;
  });
  const sampled = (field: Float32Array, x: number, y: number): number => {
    const fx = Math.min(width - 1.001, Math.max(0, x - x0));
    const fy = Math.min(height - 1.001, Math.max(0, y - y0));
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const i = iy * width + ix;
    return (
      field[i] * (1 - tx) * (1 - ty) +
      field[i + 1] * tx * (1 - ty) +
      field[i + width] * (1 - tx) * ty +
      field[i + width + 1] * tx * ty
    );
  };

  const step = new Float32Array(n * states);
  // A step from the tool to the surface ends nearer the colour that lies past reach. The step at
  // the far side of a thin wall runs the other way, and is worth less: only less, since a
  // reflection brighter than the tool turns a true edge round as well.
  const toward = new Uint8Array(n * states);
  const past = [0, 0, 0];
  const samples = 2 * (half + side) + 1;
  const profile = [0, 1, 2].map(() => new Float64Array(samples + 1));
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      profile[c][0] = 0;
      for (let s = 0; s < samples; s++) {
        const d = (s - half - side) * STEP;
        sum += sampled(fields[c], points[i].x + normals[i].x * d, points[i].y + normals[i].y * d);
        profile[c][s + 1] = sum;
      }
    }
    for (let c = 0; c < 3; c++) {
      past[c] = (profile[c][samples] - profile[c][samples - side]) / side;
    }
    for (let k = 0; k < states; k++) {
      const middle = k + side;
      let squared = 0;
      let plain = 0;
      let innerFar = 0;
      let outerFar = 0;
      for (let c = 0; c < 3; c++) {
        const inside = (profile[c][middle] - profile[c][middle - side]) / side;
        const outside = (profile[c][middle + side + 1] - profile[c][middle + 1]) / side;
        plain += (outside - inside) ** 2;
        squared += WEIGHT[c] * (outside - inside) ** 2;
        innerFar += WEIGHT[c] * (inside - past[c]) ** 2;
        outerFar += WEIGHT[c] * (outside - past[c]) ** 2;
      }
      // The floor is on the whole step: a tool that differs from its surface in lightness alone is still seen.
      const size = plain < MIN_STEP * MIN_STEP ? 0 : Math.sqrt(squared);
      step[i * states + k] = size;
      toward[i * states + k] =
        Math.sqrt(innerFar) - Math.sqrt(outerFar) > TOWARD_SHARE * size ? 1 : 0;
    }
  }
  const strongest = Array.from({ length: n }, (_, i) => {
    let best = 0;
    for (let k = 0; k < states; k++) best = Math.max(best, step[i * states + k]);
    return best;
  }).sort((p, q) => p - q);
  const usual = Math.max(MIN_STEP / 2, strongest[Math.floor(n * 0.75)]);
  // A step under the floor is noise: it pays nothing, so a path with no edge to follow does not wander.
  const gain = (i: number, k: number): number => {
    const value = step[(i % n) * states + k];
    if (value === 0) return 0;
    return Math.min(1, value / usual) * (toward[(i % n) * states + k] === 1 ? 1 : AGAINST);
  };

  // Twice round, and the middle ring's length of it is read: each place there has half a ring
  // before it and half a ring after, so the path closes and does not depend on where the ring starts.
  const laps = 2 * n;
  const from = new Int8Array(laps * states);
  let cost = new Float64Array(states);
  let next = new Float64Array(states);
  for (let i = 0; i < laps; i++) {
    for (let k = 0; k < states; k++) {
      let best = Infinity;
      let move = 0;
      for (let m = -MAX_TURN; m <= MAX_TURN; m++) {
        const j = k + m;
        if (j < 0 || j >= states) continue;
        const value = cost[j] + TURN_COST * m * m;
        if (value < best) {
          best = value;
          move = m;
        }
      }
      const away = (k - half) / half;
      next[k] = (i === 0 ? 0 : best) - gain(i, k) + AWAY_COST * away * away;
      from[i * states + k] = move;
    }
    [cost, next] = [next, cost];
  }
  let k = 0;
  for (let j = 1; j < states; j++) if (cost[j] < cost[k]) k = j;
  const offsets = new Float64Array(n);
  const clear = new Float64Array(n);
  const fineSide = Math.round(SIDE / FINE);
  const places = 2 * Math.round(PLACE / FINE) + 1;
  const run = new Float64Array(places + 2 * fineSide + 1);
  const change = new Float64Array(places);
  const first = n >> 1;
  for (let i = laps - 1; i >= first + n; i--) k += from[i * states + k];
  for (let i = first + n - 1; i >= first; i--) {
    const at = i % n;
    const coarse = (k - half) * STEP;
    clear[at] = gain(i, k);
    offsets[at] = coarse;
    k += from[i * states + k];
    if (clear[at] === 0) continue;
    change.fill(0);
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      run[0] = 0;
      for (let s = 0; s < places + 2 * fineSide; s++) {
        const d = coarse + (s - fineSide - (places >> 1)) * FINE;
        sum += sampled(
          light[c],
          points[at].x + normals[at].x * d,
          points[at].y + normals[at].y * d
        );
        run[s + 1] = sum;
      }
      for (let j = 0; j < places; j++) {
        const middle = j + fineSide;
        const inside = run[middle] - run[middle - fineSide];
        const outside = run[middle + fineSide + 1] - run[middle + 1];
        change[j] += (outside - inside) ** 2;
      }
    }
    let best = places >> 1;
    for (let j = 0; j < places; j++) if (change[j] > change[best]) best = j;
    const [below, here, above] = [
      Math.sqrt(change[Math.max(0, best - 1)]),
      Math.sqrt(change[best]),
      Math.sqrt(change[Math.min(places - 1, best + 1)]),
    ];
    const bend = below - 2 * here + above;
    const fine = bend < 0 ? Math.max(-0.5, Math.min(0.5, (below - above) / (2 * bend))) : 0;
    offsets[at] = coarse + (best - (places >> 1) + fine) * FINE;
  }
  return { points, normals, offsets, clear };
}
