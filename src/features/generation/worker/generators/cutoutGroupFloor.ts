import {
  curvePointAt,
  getBounds,
  getEdges,
  getFaces,
  measureDistance,
  unwrap,
  vertex,
} from 'brepjs';
import type { Bounds3D, Dimension, Face, Shape3D, Vec3 } from 'brepjs';

const HALF_PRINT_LAYER_MM = 0.1;
const SAMPLES_PER_EDGE = 9;

export function hasFlatFloor(
  rounded: Shape3D,
  square: Shape3D,
  members: readonly Bounds3D[],
  radius: number
): boolean {
  const walls = getFaces(square)
    .map((face) => ({ face, ...getBounds(face) }))
    .filter(({ zMin, zMax }) => zMax - zMin > HALF_PRINT_LAYER_MM);

  const isOnRidge = (point: Vec3): boolean => {
    const [x, y, z] = point;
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
