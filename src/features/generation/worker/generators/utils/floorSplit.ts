import {
  getBounds,
  getFaceOrigins,
  getFaces,
  getHashCode,
  getSolids,
  line,
  setShapeOrigin,
  split,
  unwrap,
} from 'brepjs';
import type { Shape3D } from 'brepjs';
import { isWasmTrap } from '@/shared/generation/wasmTrap';

/** Loose enough for the bounds of a face that only touches the floor plane. */
const FLOOR_PLANE_SLACK_MM = 0.01;
/** How far a cut runs past the body, so it crosses the whole floor face. */
const CUT_OVERRUN_MM = 1;

/** The midpoints of the gaps that no interval covers. */
function gapCenters(intervals: Array<readonly [number, number]>): number[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const centers: number[] = [];
  let reach = sorted[0][1];
  for (const [lo, hi] of sorted.slice(1)) {
    if (lo > reach) centers.push((reach + lo) / 2);
    reach = Math.max(reach, hi);
  }
  return centers;
}

/**
 * The one origin the faces on the floor plane share, or null when they carry
 * several. A split face takes it, since a split has no history to say which
 * face a piece came from.
 */
function floorOrigin(body: Shape3D, z: number): number | null {
  const origins = getFaceOrigins(body);
  let shared: number | null = null;
  for (const face of getFaces(body)) {
    if (getBounds(face).zMin > z + FLOOR_PLANE_SLACK_MM) continue;
    const origin = origins?.get(getHashCode(face)) ?? 0;
    if (shared === null) shared = origin;
    else if (origin !== shared) return null;
  }
  return shared;
}

/**
 * The body with its floor face cut into pieces along the gaps between the
 * socket's feet, or null when there is nothing to cut or the cut fails.
 *
 * After the socket fuse, the floor face wraps around every foot, and the OCCT
 * mesher's time on one planar face grows much faster than its boundary. Cut
 * first, each piece wraps around about one foot.
 *
 * The cuts lie in the floor plane and miss every foot by its bounds, so the
 * socket still meets the body only where it did, and the glued fuse stays
 * valid. Leaves `body` alive.
 */
export function splitFloorBetweenFeet(body: Shape3D, socket: Shape3D): Shape3D | null {
  const feet = getSolids(socket).map((foot) => getBounds(foot));
  if (feet.length < 2) return null;
  const bounds = getBounds(body);
  const z = bounds.zMin;
  const xs = gapCenters(feet.map((b) => [b.xMin, b.xMax] as const));
  const ys = gapCenters(feet.map((b) => [b.yMin, b.yMax] as const));
  if (xs.length === 0 && ys.length === 0) return null;
  const origin = floorOrigin(body, z);
  if (origin === null) return null;

  const [x0, x1] = [bounds.xMin - CUT_OVERRUN_MM, bounds.xMax + CUT_OVERRUN_MM];
  const [y0, y1] = [bounds.yMin - CUT_OVERRUN_MM, bounds.yMax + CUT_OVERRUN_MM];
  const cuts = [
    ...xs.map((x) => line([x, y0, z], [x, y1, z])),
    ...ys.map((y) => line([x0, y, z], [x1, y, z])),
  ];
  let parts: Shape3D | null = null;
  try {
    parts = unwrap(split(body, cuts)) as Shape3D;
    // The split returns a compound. A solid taken out of it dies with it, so
    // the compound itself stands in for the body.
    if (getSolids(parts).length !== getSolids(body).length) {
      parts.delete();
      return null;
    }
    const known = getFaceOrigins(body);
    if (known) {
      setShapeOrigin(parts, origin);
      const own = getFaceOrigins(parts);
      for (const hash of own?.keys() ?? []) {
        const tag = known.get(hash);
        if (tag !== undefined) own?.set(hash, tag);
      }
    }
    return parts;
  } catch (e) {
    if (isWasmTrap(e)) throw e;
    try {
      parts?.delete();
    } catch {
      // Already unusable; the unsplit body is still whole.
    }
    return null;
  } finally {
    for (const cut of cuts) cut.delete();
  }
}
