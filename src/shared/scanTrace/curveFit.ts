import { fitCubics, type Cubic, type Vec } from '@/shared/scanTrace/cubicFit';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { simplifyRdp } from './simplify';
import type { Point } from './types';

function cubicAt(b: Cubic, t: number): Point {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const c1 = 3 * mt * mt * t;
  const c2 = 3 * mt * t * t;
  const c3 = t * t * t;
  return {
    x: a * b[0][0] + c1 * b[1][0] + c2 * b[2][0] + c3 * b[3][0],
    y: a * b[0][1] + c1 * b[1][1] + c2 * b[2][1] + c3 * b[3][1],
  };
}

const segLen = (b: Cubic, i: number, j: number): number =>
  Math.hypot(b[i][0] - b[j][0], b[i][1] - b[j][1]);

/**
 * Arc-length estimate: the average of the chord (lower bound) and the control
 * polygon (upper bound). The bare chord underestimates a strongly-curved
 * segment, so a chord-only step count would leave the very curves we're trying
 * to smooth looking faceted.
 */
const curveLength = (b: Cubic): number =>
  (segLen(b, 0, 3) + segLen(b, 0, 1) + segLen(b, 1, 2) + segLen(b, 2, 3)) / 2;

/**
 * @param maxError squared-distance tolerance (px²): how far the fitted curve may
 *   stray from the contour before it's split into another segment.
 */
export function fitSmoothPolygon(pts: readonly Point[], maxError: number): Point[] {
  if (pts.length < 4) return pts.slice();

  const arr: Vec[] = [];
  for (const p of pts) {
    if (arr.length === 0) {
      arr.push([p.x, p.y]);
      continue;
    }
    const last = arr[arr.length - 1];
    if (last[0] !== p.x || last[1] !== p.y) arr.push([p.x, p.y]);
  }
  const first = arr[0];
  const end = arr[arr.length - 1];
  if (first[0] !== end[0] || first[1] !== end[1]) arr.push([first[0], first[1]]);
  if (arr.length < 4) return pts.slice();

  const out: Point[] = [];
  for (const b of fitCubics(arr, maxError)) {
    // Sample each segment by length; t=1 is the next segment's t=0, so skip it.
    const steps = Math.max(2, Math.min(24, Math.ceil(curveLength(b) / 3)));
    for (let i = 0; i < steps; i++) out.push(cubicAt(b, i / steps));
  }
  return out.length >= 3 ? out : pts.slice();
}

/**
 * A traced contour smoothed (or, with `smooth` off, only simplified) without
 * crossing itself. A fit can fold a thin tip or a one-pixel spur over itself,
 * and the builder cuts an outline that crosses itself as its bounding box, so
 * the pocket comes out a rectangle. Each step down follows the contour more
 * closely; the contour, traced along pixel edges, never crosses.
 *
 * @param tolerance the trace's simplification tolerance (px)
 */
export function smoothRing(contour: readonly Point[], tolerance: number, smooth = true): Point[] {
  const steps = smooth
    ? [0.5, 0.25, 0.125].map((share) => () => fitSmoothPolygon(contour, (tolerance * share) ** 2))
    : [() => simplifyRdp(contour, tolerance)];
  steps.push(() => simplifyRdp(contour, tolerance / 4));
  for (const step of steps) {
    const ring = step();
    if (!polylineCrosses(ring)) return ring;
  }
  return contour.slice();
}
