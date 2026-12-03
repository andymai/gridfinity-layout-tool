import polygonClipping, { type MultiPolygon, type Ring } from 'polygon-clipping';

interface Pt {
  readonly x: number;
  readonly y: number;
}

/** Arc steps in a full turn: 15° each, under 0.01 mm from a 1 mm arc. */
const ARC_STEPS = 24;

/**
 * Grids to snap to before the union, finest first. polygon-clipping can throw
 * on near-coincident edges, and a coarser grid makes them coincide.
 */
const SNAPS_PER_MM = [1e6, 1e4];

function signedArea(ring: readonly Pt[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/**
 * The raw offset: an arc about every convex corner, and a detour through the
 * corner itself at every reflex one. It crosses itself wherever the true
 * offset closes up, and the non-zero rule fills exactly the grown area.
 */
function rawOffset(ring: readonly Pt[], by: number): [number, number][] {
  const turn = signedArea(ring) >= 0 ? 1 : -1;
  const n = ring.length;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const o = ring[(i - 1 + n) % n];
    const p = ring[i];
    const q = ring[(i + 1) % n];
    const e1x = p.x - o.x;
    const e1y = p.y - o.y;
    const e2x = q.x - p.x;
    const e2y = q.y - p.y;
    const l1 = Math.hypot(e1x, e1y);
    const l2 = Math.hypot(e2x, e2y);
    const a1 = Math.atan2((-turn * e1x) / l1, (turn * e1y) / l1);
    const a2 = Math.atan2((-turn * e2x) / l2, (turn * e2y) / l2);
    if ((e1x * e2y - e1y * e2x) * turn >= 0) {
      let sweep = a2 - a1;
      while (sweep * turn < 0) sweep += turn * 2 * Math.PI;
      // A convex corner turns at most half a turn (a spike's tip); more is a
      // straight run whose angles rounded the wrong way.
      if (Math.abs(sweep) > Math.PI + 1e-9) sweep = 0;
      const steps = Math.max(1, Math.ceil(Math.abs(sweep) / ((2 * Math.PI) / ARC_STEPS)));
      for (let j = 0; j <= steps; j++) {
        const a = a1 + (sweep * j) / steps;
        out.push([p.x + by * Math.cos(a), p.y + by * Math.sin(a)]);
      }
    } else {
      out.push(
        [p.x + by * Math.cos(a1), p.y + by * Math.sin(a1)],
        [p.x, p.y],
        [p.x + by * Math.cos(a2), p.y + by * Math.sin(a2)]
      );
    }
  }
  return out;
}

/** A ring without a point that repeats the one before it, the last against the first included. */
function distinctPoints(ring: readonly Pt[]): Pt[] {
  const kept = ring.filter((p, i) => i === 0 || p.x !== ring[i - 1].x || p.y !== ring[i - 1].y);
  while (
    kept.length > 1 &&
    kept[0].x === kept[kept.length - 1].x &&
    kept[0].y === kept[kept.length - 1].y
  ) {
    kept.pop();
  }
  return kept;
}

const snapRing = (ring: readonly [number, number][], perMm: number): Ring =>
  ring.map(([x, y]): [number, number] => [
    Math.round(x * perMm) / perMm,
    Math.round(y * perMm) / perMm,
  ]);

function unionSnapped(rings: readonly [number, number][][]): MultiPolygon | null {
  if (rings.length === 0) return [];
  for (const perMm of SNAPS_PER_MM) {
    const [first, ...rest] = rings.map((ring) => [snapRing(ring, perMm)]);
    try {
      return polygonClipping.union(first, ...rest);
    } catch {
      // A coarser grid may line up the edges this one could not.
    }
  }
  return null;
}

/**
 * The area within `by` of any of the rings, each read as a solid outline:
 * every corner grown round. Null when polygon-clipping cannot build it.
 */
export function dilateRings(rings: readonly (readonly Pt[])[], by: number): MultiPolygon | null {
  return unionSnapped(
    rings
      .map(distinctPoints)
      .filter((ring) => ring.length >= 3)
      .map((ring) => rawOffset(ring, by))
  );
}

/**
 * The outer ring of each piece of the area the rings cover, each read as a
 * solid outline. Null when polygon-clipping cannot build it.
 */
export function unionRings(rings: readonly (readonly Pt[])[]): Pt[][] | null {
  const union = unionSnapped(
    rings
      .map(distinctPoints)
      .filter((ring) => ring.length >= 3)
      .map((ring) => ring.map((p): [number, number] => [p.x, p.y]))
  );
  return union?.map(([outer]) => outer.slice(0, -1).map(([x, y]) => ({ x, y }))) ?? null;
}
