import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { TracedOutline } from '@/agent/reader/cutoutNew';
import { minAreaRect } from '@/shared/scanTrace/minAreaRect';
import { simplifyRdp } from '@/shared/scanTrace/simplify';
import type { Point } from '@/shared/scanTrace/types';

// How far the outline may stray at first, as a part of its long side: 0.2 mm on a 200 mm tool.
const FIRST_TOLERANCE = 0.001;
const MOST_STEPS = 16;

const hundredth = (value: number): number => Math.round(value * 100) / 100;

export function alignedOutline(points: readonly Point[], units: 'mm' | 'px'): TracedOutline | null {
  const box = minAreaRect(points);
  if (box === null || !(box.height > 0) || !Number.isFinite(box.width)) return null;
  const [origin, across, , down] = box.corners;
  const top = Math.hypot(across.x - origin.x, across.y - origin.y);
  const side = Math.hypot(down.x - origin.x, down.y - origin.y);
  const end = top >= side ? across : down;
  const ux = (end.x - origin.x) / Math.max(top, side);
  const uy = (end.y - origin.y) / Math.max(top, side);
  // The photo has y down and the floor has y up. The flip of y with the turn keeps the hand of the tool, as seen from above.
  const turned = points.map((point) => ({
    x: (point.x - origin.x) * ux + (point.y - origin.y) * uy,
    y: (point.x - origin.x) * uy - (point.y - origin.y) * ux,
  }));
  let tolerance = box.width * FIRST_TOLERANCE;
  let ring = simplifyRdp(turned, tolerance);
  for (let step = 0; ring.length > CUTOUT_CHANGE_LIMITS.PATH_POINTS && step < MOST_STEPS; step++) {
    tolerance *= 2;
    ring = simplifyRdp(turned, tolerance);
  }
  if (ring.length < 3 || ring.length > CUTOUT_CHANGE_LIMITS.PATH_POINTS) return null;
  const xs = ring.map((point) => point.x);
  const left = Math.min(...xs);
  const bottom = Math.min(...ring.map((point) => point.y));
  return {
    units,
    // The length of the ring as kept, so a length that the model gives is the width of the pocket.
    long: Math.max(...xs) - left,
    points: ring.map((point) => [hundredth(point.x - left), hundredth(point.y - bottom)]),
  };
}
