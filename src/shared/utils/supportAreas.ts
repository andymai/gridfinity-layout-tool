/** A face that leans further than this from upright. A chamfer of 45° holds itself. */
const STEEPEST_DEG = 55;
const HANGING_NZ = -Math.sin((STEEPEST_DEG * Math.PI) / 180);
/** From wall to wall. Printers span this far through the air without help. */
const LONGEST_BRIDGE_MM = 20;
/** Past a wall, with nothing on the other side. */
const LONGEST_LEDGE_MM = 1.5;
/** A hanging patch smaller than this sags a little, and prints. */
const SMALLEST_MM2 = 10;
/** The bed holds what is this close to it. */
const NEAR_BED_MM = 0.4;
/** The size of the pieces that are found to hang or not, and of those on the edge between. */
const PIECE_MM = 3;
const EDGE_PIECE_MM = 0.4;
const LEVEL_MM = 1e-3;

export interface PrintedMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

/** An edge of a hanging face, seen from above. */
interface Rim {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  /** A wall goes down from it. */
  readonly held: boolean;
}

interface Face {
  readonly triangles: number[];
  readonly rims: Rim[];
}

type Point = readonly [x: number, y: number, z: number];

/** The flat tops at one height. The preview sets a body on its feet without joining the two. */
interface Tops {
  readonly triangles: (readonly [Point, Point, Point])[];
  readonly rims: Rim[];
}

const TILE_MM = 8;
const tileKey = (x: number, y: number): number =>
  (Math.floor(x / TILE_MM) + 4096) * 8192 + Math.floor(y / TILE_MM) + 4096;

function isInside([a, b, c]: readonly [Point, Point, Point], x: number, y: number): boolean {
  const side = (p: Point, q: Point): number =>
    (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
  return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

/** Tells whether a point lies on one of the triangles. */
function standsOn({ triangles }: Tops): (x: number, y: number) => boolean {
  const tiles = new Map<number, Tops['triangles']>();
  for (const triangle of triangles) {
    const xs = triangle.map(([x]) => x);
    const ys = triangle.map(([, y]) => y);
    for (let x = Math.min(...xs); x < Math.max(...xs) + TILE_MM; x += TILE_MM) {
      for (let y = Math.min(...ys); y < Math.max(...ys) + TILE_MM; y += TILE_MM) {
        const key = tileKey(x, y);
        const tile = tiles.get(key);
        if (tile) tile.push(triangle);
        else tiles.set(key, [triangle]);
      }
    }
  }
  return (x, y) => tiles.get(tileKey(x, y))?.some((t) => isInside(t, x, y)) === true;
}

/** Joins corners that the faces of a mesh each have for themselves. Odd, to keep round sizes off the seams. */
const cell = (mm: number): number => Math.round(mm * 100 + 0.137) + 65536;
const placeKey = (x: number, y: number, z: number): number =>
  (cell(x) * 131072 + cell(y)) * 131072 + cell(z);

function find(parents: number[], i: number): number {
  let root = i;
  while (parents[root] !== root) root = parents[root];
  while (parents[i] !== root) [parents[i], i] = [root, parents[i]];
  return root;
}

/** How far a rim is along a ray, or null where the ray misses it. */
function crossing(rim: Rim, x: number, y: number, dx: number, dy: number): number | null {
  const ex = rim.bx - rim.ax;
  const ey = rim.by - rim.ay;
  const across = dx * ey - dy * ex;
  if (Math.abs(across) < 1e-12) return null;
  const ox = rim.ax - x;
  const oy = rim.ay - y;
  const along = (ox * dy - oy * dx) / across;
  if (along < 0 || along > 1) return null;
  return (ox * ey - oy * ex) / across;
}

function distanceTo(rim: Rim, x: number, y: number): number {
  const ex = rim.bx - rim.ax;
  const ey = rim.by - rim.ay;
  const length = ex * ex + ey * ey;
  const t = length === 0 ? 0 : ((x - rim.ax) * ex + (y - rim.ay) * ey) / length;
  const at = Math.min(1, Math.max(0, t));
  return Math.hypot(rim.ax + ex * at - x, rim.ay + ey * at - y);
}

const HALF = Math.SQRT1_2;
const WAYS = [
  [1, 0],
  [0, 1],
  [HALF, HALF],
  [HALF, -HALF],
] as const;

/** Finds the rims that are close enough to a point to hold it up. */
function rimsNear(rims: readonly Rim[]): (x: number, y: number) => readonly Rim[] {
  const tiles = new Map<number, readonly Rim[]>();
  return (x, y) => {
    const key = tileKey(x, y);
    const known = tiles.get(key);
    if (known) return known;
    const west = Math.floor(x / TILE_MM) * TILE_MM - LONGEST_BRIDGE_MM;
    const south = Math.floor(y / TILE_MM) * TILE_MM - LONGEST_BRIDGE_MM;
    const across = TILE_MM + 2 * LONGEST_BRIDGE_MM;
    const near = rims.filter(
      ({ ax, ay, bx, by }) =>
        Math.max(ax, bx) >= west &&
        Math.min(ax, bx) <= west + across &&
        Math.max(ay, by) >= south &&
        Math.min(ay, by) <= south + across
    );
    tiles.set(key, near);
    return near;
  };
}

/** Whether what prints before it holds up a point of a face. */
function isHeld(rims: readonly Rim[], x: number, y: number): boolean {
  if (rims.some((rim) => rim.held && distanceTo(rim, x, y) <= LONGEST_LEDGE_MM)) return true;
  return WAYS.some(([dx, dy]) => {
    let ahead = Infinity;
    let behind = Infinity;
    let heldAhead = false;
    let heldBehind = false;
    for (const rim of rims) {
      const at = crossing(rim, x, y, dx, dy);
      if (at === null) continue;
      if (at >= 0 && at < ahead) [ahead, heldAhead] = [at, rim.held];
      if (at <= 0 && -at < behind) [behind, heldBehind] = [-at, rim.held];
    }
    return heldAhead && heldBehind && ahead + behind <= LONGEST_BRIDGE_MM;
  });
}

/**
 * The surface of a print that hangs in the air as it prints, nine numbers a triangle.
 * Leaves out what a printer spans by itself: short bridges and narrow ledges.
 */
export function supportAreas(
  { vertices: v, indices }: PrintedMesh,
  { upsideDown = false }: { readonly upsideDown?: boolean } = {}
): Float32Array {
  const up = upsideDown ? -1 : 1;
  let bed = Infinity;
  for (let i = 2; i < v.length; i += 3) bed = Math.min(bed, up * v[i]);

  const ids = new Map<number, number>();
  const idAt = (corner: number): number | undefined =>
    ids.get(placeKey(v[corner * 3], v[corner * 3 + 1], v[corner * 3 + 2]));
  const hanging: number[] = [];
  const isHanging = new Uint8Array(indices.length / 3);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const [abx, aby, abz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]];
    const [acx, acy, acz] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
    const nz = abx * acy - aby * acx;
    const size = Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, nz);
    if (size === 0 || (up * nz) / size > HANGING_NZ) continue;
    if (Math.max(up * v[a + 2], up * v[b + 2], up * v[c + 2]) <= bed + NEAR_BED_MM) continue;
    isHanging[t / 3] = 1;
    hanging.push(t);
    for (const at of [a, b, c]) {
      const key = placeKey(v[at], v[at + 1], v[at + 2]);
      if (!ids.has(key)) ids.set(key, ids.size);
    }
  }
  if (hanging.length === 0) return new Float32Array(0);

  // Each edge of a hanging triangle: who has it, and whether a wall goes down from it.
  interface Edge {
    readonly triangle: number;
    readonly from: number;
    readonly to: number;
    readonly tip: number;
    shared: boolean;
    held: boolean;
  }
  const edges = new Map<number, Edge>();
  const parents = hanging.map((_, i) => i);
  const edgeKey = (i: number, j: number): number => Math.min(i, j) * ids.size + Math.max(i, j);
  hanging.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      const [from, to] = [indices[t + k], indices[t + ((k + 1) % 3)]];
      const key = edgeKey(idAt(from) ?? 0, idAt(to) ?? 0);
      const other = edges.get(key);
      if (other) {
        other.shared = true;
        parents[find(parents, i)] = find(parents, other.triangle);
      } else {
        const tip = indices[t + ((k + 2) % 3)];
        edges.set(key, { triangle: i, from, to, tip, shared: false, held: true });
      }
    }
  });
  /** Where a corner lies from an edge, square to it. */
  const awayFrom = (
    from: number,
    to: number,
    corner: number
  ): { readonly across: number; readonly rise: number } => {
    const [a, b, c] = [from * 3, to * 3, corner * 3];
    const [ex, ey, ez] = [v[b] - v[a], v[b + 1] - v[a + 1], up * (v[b + 2] - v[a + 2])];
    const [cx, cy, cz] = [v[c] - v[a], v[c + 1] - v[a + 1], up * (v[c + 2] - v[a + 2])];
    const share = (ex * cx + ey * cy + ez * cz) / (ex * ex + ey * ey + ez * ez);
    return {
      across: (ex * (cy - share * ey) - ey * (cx - share * ex)) / Math.hypot(ex, ey),
      rise: cz - share * ez,
    };
  };
  for (let t = 0; t < indices.length; t += 3) {
    if (isHanging[t / 3]) continue;
    const corners = [idAt(indices[t]), idAt(indices[t + 1]), idAt(indices[t + 2])];
    for (let k = 0; k < 3; k++) {
      const [i, j] = [corners[k], corners[(k + 1) % 3]];
      if (i === undefined || j === undefined) continue;
      const edge = edges.get(edgeKey(i, j));
      if (!edge || edge.shared) continue;
      const next = awayFrom(edge.from, edge.to, indices[t + ((k + 2) % 3)]);
      const own = awayFrom(edge.from, edge.to, edge.tip);
      // The two can also close in on each other, in the corner of a triangular hole.
      const side = Math.sign(own.across) * next.across;
      edge.held =
        next.rise < -LEVEL_MM ||
        (side > LEVEL_MM && next.rise / side < own.rise / Math.abs(own.across) - LEVEL_MM);
    }
  }

  const levels = new Map<number, Tops>();
  const level = (z: number): number => Math.round(z * 100 + 0.137);
  const pointAt = (corner: number): Point => [v[corner * 3], v[corner * 3 + 1], v[corner * 3 + 2]];
  for (const t of hanging) {
    const z = v[indices[t] * 3 + 2];
    if (!levels.has(level(z))) levels.set(level(z), { triangles: [], rims: [] });
  }
  const topEdges = new Map<Tops, Map<string, readonly [Point, Point] | null>>();
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [pointAt(indices[t]), pointAt(indices[t + 1]), pointAt(indices[t + 2])];
    if (Math.abs(a[2] - b[2]) > LEVEL_MM || Math.abs(a[2] - c[2]) > LEVEL_MM) continue;
    const tops = levels.get(level(a[2]));
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!tops || up * turn <= 0) continue;
    tops.triangles.push([a, b, c]);
    const seen = topEdges.get(tops) ?? new Map<string, readonly [Point, Point] | null>();
    topEdges.set(tops, seen);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const [i, j] = [placeKey(...p), placeKey(...q)];
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      seen.set(key, seen.has(key) ? null : [p, q]);
    }
  }
  for (const [tops, seen] of topEdges) {
    for (const edge of seen.values()) {
      if (!edge) continue;
      const [[ax, ay], [bx, by]] = edge;
      tops.rims.push({ ax, ay, bx, by, held: true });
    }
  }

  const faces = new Map<number, Face>();
  const faceOf = (i: number): Face => {
    const root = find(parents, i);
    const face = faces.get(root) ?? { triangles: [], rims: [] };
    faces.set(root, face);
    return face;
  };
  hanging.forEach((t, i) => faceOf(i).triangles.push(t));
  for (const { triangle, from, to, shared, held } of edges.values()) {
    if (shared) continue;
    const [a, b] = [from * 3, to * 3];
    faceOf(triangle).rims.push({ ax: v[a], ay: v[a + 1], bx: v[b], by: v[b + 1], held });
  }

  const out: number[] = [];
  let patch: number[] = [];
  let patchArea = 0;
  const middle = (p: Point, q: Point): Point => [
    (p[0] + q[0]) / 2,
    (p[1] + q[1]) / 2,
    (p[2] + q[2]) / 2,
  ];
  const span = (p: Point, q: Point): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
  type Holds = (x: number, y: number) => boolean;
  const sort = (holds: Holds, a: Point, b: Point, c: Point): void => {
    const longest = Math.max(span(a, b), span(b, c), span(c, a));
    if (longest <= PIECE_MM) {
      const held = holds((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3);
      if (longest <= EDGE_PIECE_MM || [a, b, c].every(([x, y]) => holds(x, y) === held)) {
        if (held) return;
        patch.push(...a, ...b, ...c);
        patchArea += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
        return;
      }
    }
    // Across the longest side, so that a sliver does not turn into thinner ones.
    const [p, q, far] =
      longest === span(a, b) ? [a, b, c] : longest === span(b, c) ? [b, c, a] : [c, a, b];
    const m = middle(p, q);
    sort(holds, p, m, far);
    sort(holds, m, q, far);
  };
  for (const { triangles, rims } of faces.values()) {
    const tops = levels.get(level(v[indices[triangles[0]] * 3 + 2]));
    const all = tops ? [...rims, ...tops.rims] : rims;
    const stands = tops ? standsOn(tops) : () => false;
    const near = rimsNear(all);
    // Pieces share their corners.
    const known = new Map<number, boolean>();
    const holds: Holds = (x, y) => {
      const key = placeKey(x, y, 0);
      const answer = known.get(key) ?? (stands(x, y) || isHeld(near(x, y), x, y));
      known.set(key, answer);
      return answer;
    };
    for (const t of triangles) {
      sort(holds, pointAt(indices[t]), pointAt(indices[t + 1]), pointAt(indices[t + 2]));
    }
    if (patchArea >= SMALLEST_MM2) for (const value of patch) out.push(value);
    [patch, patchArea] = [[], 0];
  }
  return new Float32Array(out);
}
