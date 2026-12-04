import type { TrapezoidCorner } from '@/shared/utils/cutoutTrapezoid';
import { counterClockwise } from '@/shared/utils/sweptOutline';
import type { OutlinePiece, OutlinePoint } from '@/shared/utils/sweptOutline';

const LENGTH_MM = 1e-9;

const apart = (a: OutlinePoint, b: OutlinePoint): boolean =>
  Math.hypot(b.x - a.x, b.y - a.y) > LENGTH_MM;

/** A closed polyline as straight pieces, counter-clockwise. */
export function polylineContour(points: readonly OutlinePoint[]): OutlinePiece[] {
  const ring = counterClockwise(points);
  return ring.map((from, i) => ({ from, to: ring[(i + 1) % ring.length] }));
}

/**
 * The arc about `centre` from `from` counter-clockwise to `to`, split where it
 * turns through vertical, so each piece faces one way along Y.
 */
function arcPieces(centre: OutlinePoint, from: OutlinePoint, to: OutlinePoint): OutlinePiece[] {
  const radius = Math.hypot(from.x - centre.x, from.y - centre.y);
  const start = Math.atan2(from.y - centre.y, from.x - centre.x);
  let end = Math.atan2(to.y - centre.y, to.x - centre.x);
  while (end <= start) end += 2 * Math.PI;
  const at = (angle: number): OutlinePoint => ({
    x: centre.x + radius * Math.cos(angle),
    y: centre.y + radius * Math.sin(angle),
  });
  // A split this close to an end would leave a piece too short to loft.
  const margin = LENGTH_MM / radius;
  const turns: number[] = [];
  for (let k = Math.ceil(start / Math.PI); k * Math.PI < end; k++) {
    if (k * Math.PI > start + margin && k * Math.PI < end - margin) turns.push(k * Math.PI);
  }
  const stops = [start, ...turns, end];
  return stops.slice(1).map((stop, i) => ({
    from: i === 0 ? from : at(stops[i]),
    via: at((stops[i] + stop) / 2),
    to: i === stops.length - 2 ? to : at(stop),
  }));
}

/**
 * A rectangle with quarter-round corners, centred on the origin,
 * counter-clockwise from the left end of its bottom side. A sharp one starts at
 * that corner too, so a loft from a sharp wall to a rounded rim pairs them.
 */
export function roundedRectContour(width: number, depth: number, radius: number): OutlinePiece[] {
  const x = width / 2;
  const y = depth / 2;
  if (radius <= 0) {
    return polylineContour([
      { x: -x, y: -y },
      { x, y: -y },
      { x, y },
      { x: -x, y },
    ]);
  }
  const r = radius;
  const corners = [
    { centre: { x: x - r, y: -y + r }, from: { x: x - r, y: -y }, to: { x, y: -y + r } },
    { centre: { x: x - r, y: y - r }, from: { x, y: y - r }, to: { x: x - r, y } },
    { centre: { x: -x + r, y: y - r }, from: { x: -x + r, y }, to: { x: -x, y: y - r } },
    { centre: { x: -x + r, y: -y + r }, from: { x: -x, y: -y + r }, to: { x: -x + r, y: -y } },
  ];
  const pieces: OutlinePiece[] = [];
  corners.forEach((corner, i) => {
    const before = corners[(i + 3) % 4].to;
    if (apart(before, corner.from)) pieces.push({ from: before, to: corner.from });
    pieces.push(...arcPieces(corner.centre, corner.from, corner.to));
  });
  return pieces;
}

/**
 * A trapezoid's outline from its corners, counter-clockwise. Each rounded
 * corner is the arc that leaves the edge before it at a tangent and ends at the
 * corner's `to`, as `tangentArcTo` draws it. Corners with growth scaled along Y
 * are no longer true fillets, so the arc is found from that tangent.
 */
export function trapezoidContour(corners: readonly TrapezoidCorner[]): OutlinePiece[] {
  if (corners.every((c) => c.radius <= 0)) return polylineContour(corners.map((c) => c.from));
  const pieces: OutlinePiece[] = [];
  corners.forEach((corner, i) => {
    const before = corners[(i + corners.length - 1) % corners.length].to;
    if (apart(before, corner.from)) pieces.push({ from: before, to: corner.from });
    if (corner.radius <= 0 || !apart(corner.from, corner.to)) return;
    const length = Math.hypot(corner.from.x - before.x, corner.from.y - before.y);
    const ux = (corner.from.x - before.x) / length;
    const uy = (corner.from.y - before.y) / length;
    const dx = corner.to.x - corner.from.x;
    const dy = corner.to.y - corner.from.y;
    const lean = dx * -uy + dy * ux;
    const reach = (dx * dx + dy * dy) / (2 * lean);
    const centre = { x: corner.from.x - uy * reach, y: corner.from.y + ux * reach };
    pieces.push(...arcPieces(centre, corner.from, corner.to));
  });
  return pieces;
}
