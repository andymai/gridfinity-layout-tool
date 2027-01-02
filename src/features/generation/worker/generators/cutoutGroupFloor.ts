import {
  curvePointAt,
  getBounds,
  getEdges,
  getFaces,
  measureDistance,
  sharedEdges,
  unwrap,
  vertex,
} from 'brepjs';
import type { Bounds3D, Dimension, Face, Shape3D, Vec3 } from 'brepjs';

const HALF_PRINT_LAYER_MM = 0.1;
const SAME_LEVEL_MM = 0.01;
const SAMPLES_PER_EDGE = 9;

export function hasFlatFloor(
  rounded: Shape3D,
  square: Shape3D,
  members: readonly Bounds3D[],
  radius: number
): boolean {
  const sharedLevels = members
    .map((m) => m.zMin)
    .filter((z) => members.filter((m) => Math.abs(m.zMin - z) < SAME_LEVEL_MM).length > 1);
  if (sharedLevels.some((z) => countFloors(rounded, z) > countFloors(square, z))) return false;

  const walls = getFaces(square)
    .map((face) => ({ face, ...getBounds(face) }))
    .filter(({ zMin, zMax }) => zMax - zMin > HALF_PRINT_LAYER_MM);

  const levels = members.map((m) => m.zMin);
  const depthsDiffer = Math.max(...levels) - Math.min(...levels) > SAME_LEVEL_MM;
  const mouthZ = Math.max(...members.map((m) => m.zMax));

  const isOnRidge = (point: Vec3): boolean => {
    const [x, y, z] = point;
    if (depthsDiffer && mouthZ - z < SAME_LEVEL_MM) return false;
    const floorsBelow = members
      .filter((m) => x >= m.xMin && x <= m.xMax && y >= m.yMin && y <= m.yMax)
      .map((m) => m.zMin)
      .filter((floor) => floor <= z + HALF_PRINT_LAYER_MM);
    if (floorsBelow.length < 2) return false;
    const rise = z - Math.max(...floorsBelow) - HALF_PRINT_LAYER_MM;
    if (rise <= 0 || rise > radius) return false;
    const reach = squareCornerReach(rise, radius) + HALF_PRINT_LAYER_MM;
    return !walls.some(
      (wall) =>
        wall.zMax >= z &&
        wall.zMin <= z &&
        wall.xMax >= x - reach &&
        wall.xMin <= x + reach &&
        wall.yMax >= y - reach &&
        wall.yMin <= y + reach &&
        isWithin(point, wall.face, reach)
    );
  };

  return !getEdges(rounded).some((edge) => {
    for (let i = 1; i <= SAMPLES_PER_EDGE; i++) {
      if (isOnRidge(curvePointAt(edge, i / (SAMPLES_PER_EDGE + 1)))) return true;
    }
    return false;
  });
}

function countFloors(shape: Shape3D, z: number): number {
  const left = getFaces(shape).filter((face) => {
    const { zMin, zMax } = getBounds(face);
    return Math.abs(zMin - z) < SAME_LEVEL_MM && Math.abs(zMax - z) < SAME_LEVEL_MM;
  });
  let count = 0;
  for (let first = left.pop(); first; first = left.pop()) {
    count++;
    const joined = [first];
    for (const face of joined) {
      const next = left.filter((other) => shareAnEdge(face, other));
      for (const other of next) left.splice(left.indexOf(other), 1);
      joined.push(...next);
    }
  }
  return count;
}

function shareAnEdge(a: Face<Dimension>, b: Face<Dimension>): boolean {
  const shared = sharedEdges(a, b);
  for (const edge of shared) edge.delete();
  return shared.length > 0;
}

function squareCornerReach(rise: number, radius: number): number {
  const fromWall = radius - Math.sqrt(radius ** 2 - (radius - rise) ** 2);
  return Math.SQRT2 * fromWall;
}

function isWithin(point: Vec3, face: Face<Dimension>, reach: number): boolean {
  const probe = vertex([...point]);
  try {
    return unwrap(measureDistance(probe, face)) <= reach;
  } finally {
    probe.delete();
  }
}
