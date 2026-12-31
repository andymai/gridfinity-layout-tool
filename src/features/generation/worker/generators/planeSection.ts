/**
 * Sections of a triangle mesh with planes of constant depth, as loose edges.
 *
 * The edges need no order, because their readers only count crossings and
 * measure distances. That keeps this free of the mesh engine.
 */

type Point = readonly [number, number, number];

/**
 * For each depth, the edges where the mesh meets that plane, as `u, v` pairs.
 * `toFrame` maps a corner of the mesh to `u`, `v` and its depth.
 */
export function planeSection(
  { positions, indices }: { readonly positions: Float32Array; readonly indices: Uint32Array },
  toFrame: (x: number, y: number, z: number) => Point,
  depths: readonly number[]
): readonly (readonly number[])[] {
  const count = positions.length / 3;
  const local = new Float64Array(positions.length);
  for (let i = 0; i < count; i++) {
    local.set(toFrame(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]), 3 * i);
  }
  const sections = depths.map((): number[] => []);
  /** Always from the shallow corner, so both triangles at an edge get the same point. */
  const cross = (out: number[], a: number, b: number, depth: number): void => {
    const [low, high] = local[a + 2] < local[b + 2] ? [a, b] : [b, a];
    const t = (depth - local[low + 2]) / (local[high + 2] - local[low + 2]);
    out.push(
      local[low] + (local[high] - local[low]) * t,
      local[low + 1] + (local[high + 1] - local[low + 1]) * t
    );
  };
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]] as const;
    const [da, db, dc] = corners.map((c) => local[c + 2]);
    const [least, most] = [Math.min(da, db, dc), Math.max(da, db, dc)];
    depths.forEach((depth, k) => {
      if (least > depth || most <= depth) return;
      corners.forEach((a, n) => {
        const b = corners[(n + 1) % 3];
        if (local[a + 2] > depth !== local[b + 2] > depth) cross(sections[k], a, b, depth);
      });
    });
  }
  return sections;
}
