import type { BinShear, BoxOverhang } from '@/shared/hooks/useBinGeometry';

const MARKER_SIZE = 0.12;
const NO_REACH = { left: 0, right: 0, front: 0, back: 0 };

export interface CornerMarkerBin {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  opacity: number;
  shear?: BinShear;
  overhang?: BoxOverhang;
}

export function cornerMarkerPositions(bins: readonly CornerMarkerBin[]): number[] {
  const positions: number[] = [];
  for (const bin of bins) {
    const { x, y, z, width, depth, height, shear, overhang } = bin;
    const floor = overhang?.reaches[0] ?? NO_REACH;
    const rim = overhang?.reaches.at(-1) ?? NO_REACH;
    const rise = shear ? Math.max(0, height - shear.pivot) : 0;
    const topX = shear ? shear.x * rise : 0;
    const topY = shear ? shear.y * rise : 0;
    // The arm's lower end shears only by its own rise above the pivot.
    const armRise = shear ? Math.max(0, height - MARKER_SIZE - shear.pivot) : 0;
    const back = shear ? (armRise - rise) / MARKER_SIZE : 0;
    const down = [(shear?.x ?? 0) * back, (shear?.y ?? 0) * back, -1];
    // A flat base pivots at the bed, so even a bottom arm's upper end leans.
    const lift = shear ? Math.max(0, Math.min(height, MARKER_SIZE) - shear.pivot) / MARKER_SIZE : 0;
    const up = [(shear?.x ?? 0) * lift, (shear?.y ?? 0) * lift, 1];

    // Corner definitions: position relative to bin origin, and 3 direction vectors
    const corners = [
      // Bottom corners (z = 0)
      {
        pos: [-floor.left, -floor.front, 0],
        dirs: [[1, 0, 0], [0, 1, 0], up],
      },
      {
        pos: [width + floor.right, -floor.front, 0],
        dirs: [[-1, 0, 0], [0, 1, 0], up],
      },
      {
        pos: [width + floor.right, depth + floor.back, 0],
        dirs: [[-1, 0, 0], [0, -1, 0], up],
      },
      {
        pos: [-floor.left, depth + floor.back, 0],
        dirs: [[1, 0, 0], [0, -1, 0], up],
      },
      // Top corners (z = height)
      {
        pos: [topX - rim.left, topY - rim.front, height],
        dirs: [[1, 0, 0], [0, 1, 0], down],
      },
      {
        pos: [width + topX + rim.right, topY - rim.front, height],
        dirs: [[-1, 0, 0], [0, 1, 0], down],
      },
      {
        pos: [width + topX + rim.right, depth + topY + rim.back, height],
        dirs: [[-1, 0, 0], [0, -1, 0], down],
      },
      {
        pos: [topX - rim.left, depth + topY + rim.back, height],
        dirs: [[1, 0, 0], [0, -1, 0], down],
      },
    ];

    for (const corner of corners) {
      const [cx, cy, cz] = corner.pos;

      for (const dir of corner.dirs) {
        const [dx, dy, dz] = dir;
        // Line from corner point along direction
        positions.push(
          x + cx,
          y + cy,
          z + cz,
          x + cx + dx * MARKER_SIZE,
          y + cy + dy * MARKER_SIZE,
          z + cz + dz * MARKER_SIZE
        );
      }
    }
  }
  return positions;
}
