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
/** Pieces are larger on a print that would have more than about this many. */
const MOST_PIECES = 50_000;
const EDGE_PIECE_MM = 0.4;
const LEVEL_MM = 1e-3;
/** How far one end of a bridge can be above the other or above the bridge, or else it hangs from it. */
const BRIDGE_RISE_MM = 1;

export interface PrintedMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

type Point = readonly [x: number, y: number, z: number];
type Triangle = readonly [Point, Point, Point];

/** An edge of a hanging face, seen from above. */
interface Rim {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  /** A wall goes down from it. */
  readonly held: boolean;
}

interface Face {
  readonly triangles: number[];
  readonly rims: Rim[];
  /** Its level parts, by the height they are at. */
  readonly level: Map<number, Triangle[]>;
}

/** The flat tops at one height. The preview sets a body on its feet without joining the two. */
interface Tops {
  readonly triangles: Triangle[];
  readonly rims: Rim[];
}

const TILE_MM = 8;
const tileKey = (x: number, y: number): number =>
  (Math.floor(x / TILE_MM) + 4096) * 8192 + Math.floor(y / TILE_MM) + 4096;

function isInside([a, b, c]: Triangle, x: number, y: number): boolean {
  const side = (p: Point, q: Point): number =>
    (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
  const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
  return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

/** Tells whether a point lies on one of the triangles. */
function isOn(triangles: readonly Triangle[]): (x: number, y: number) => boolean {
  const tiles = new Map<number, Triangle[]>();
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

/** Too thin to have three corners. Its neighbors are each other's, since two of its sides are one. */
const isSliver = (a: unknown, b: unknown, c: unknown): boolean => a === b || b === c || c === a;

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

/** How far along a rim it comes closest to a point, from 0 to 1. */
function closestOn(rim: Rim, x: number, y: number): number {
  const ex = rim.bx - rim.ax;
  const ey = rim.by - rim.ay;
  const length = ex * ex + ey * ey;
  const t = length === 0 ? 0 : ((x - rim.ax) * ex + (y - rim.ay) * ey) / length;
  return Math.min(1, Math.max(0, t));
}

function isLedge(rim: Rim, x: number, y: number, z: number): boolean {
  const at = closestOn(rim, x, y);
  const [dx, dy] = [rim.ax + (rim.bx - rim.ax) * at - x, rim.ay + (rim.by - rim.ay) * at - y];
  if (dx * dx + dy * dy > LONGEST_LEDGE_MM * LONGEST_LEDGE_MM) return false;
  return Math.abs(rim.az + (rim.bz - rim.az) * at - z) <= LONGEST_LEDGE_MM;
}

const heightOn = (rim: Rim, x: number, y: number): number =>
  rim.az + (rim.bz - rim.az) * closestOn(rim, x, y);

type Way = readonly [dx: number, dy: number];
const HALF = Math.SQRT1_2;
/** Enough for curves and corners, where one of them is always close to the shortest way. */
const WAYS: readonly Way[] = [
  [1, 0],
  [0, 1],
  [HALF, HALF],
  [HALF, -HALF],
];
/** A wall shorter than this is taken to be a piece of a curve. */
const STRAIGHT_MM = 2;
/** Walls that face the same way within this share one. */
const WAY_STEP_DEG = 5;

/** The fixed ways, and the one square to each straight wall: the shortest across from it. */
function waysAcross(walls: readonly Rim[]): readonly Way[] {
  const steps = 180 / WAY_STEP_DEG;
  const stepOf = ([dx, dy]: Way): number =>
    (Math.round((Math.atan2(dy, dx) / Math.PI) * steps) + steps) % steps;
  const ways = new Map(WAYS.map((way) => [stepOf(way), way]));
  for (const { ax, ay, bx, by } of walls) {
    const length = Math.hypot(bx - ax, by - ay);
    if (length < STRAIGHT_MM) continue;
    const way: Way = [(ay - by) / length, (bx - ax) / length];
    const step = stepOf(way);
    if (!ways.has(step)) ways.set(step, way);
  }
  return [...ways.values()];
}

interface NearRims {
  readonly ways: readonly Way[];
  readonly held: readonly Rim[];
  readonly free: readonly Rim[];
}

/** Finds the rims that are close enough to a point to matter to it. */
function rimsNear(rims: readonly Rim[]): (x: number, y: number) => NearRims {
  const tiles = new Map<number, NearRims>();
  return (x, y) => {
    const key = tileKey(x, y);
    const known = tiles.get(key);
    if (known) return known;
    const west = Math.floor(x / TILE_MM) * TILE_MM - LONGEST_BRIDGE_MM;
    const south = Math.floor(y / TILE_MM) * TILE_MM - LONGEST_BRIDGE_MM;
    const across = TILE_MM + 2 * LONGEST_BRIDGE_MM;
    const all = rims.filter(
      ({ ax, ay, bx, by }) =>
        Math.max(ax, bx) >= west &&
        Math.min(ax, bx) <= west + across &&
        Math.max(ay, by) >= south &&
        Math.min(ay, by) <= south + across
    );
    const held = all.filter((rim) => rim.held);
    const near = { held, free: all.filter((rim) => !rim.held), ways: waysAcross(held) };
    tiles.set(key, near);
    return near;
  };
}

/** Whether what prints before it holds up a point of a face. `up` is -1 for a print upside down. */
function isHeld({ held, free, ways }: NearRims, [x, y, z]: Point, up: number): boolean {
  if (held.some((rim) => isLedge(rim, x, y, z))) return true;
  return ways.some(([dx, dy]) => {
    let ahead = Infinity;
    let behind = Infinity;
    let aheadRim: Rim | null = null;
    let behindRim: Rim | null = null;
    for (const rim of held) {
      const at = crossing(rim, x, y, dx, dy);
      if (at === null) continue;
      if (at >= 0 && at < ahead) [ahead, aheadRim] = [at, rim];
      if (at <= 0 && -at < behind) [behind, behindRim] = [-at, rim];
    }
    if (!aheadRim || !behindRim || ahead + behind > LONGEST_BRIDGE_MM) return false;
    const ends = [
      up * heightOn(aheadRim, x + dx * ahead, y + dy * ahead),
      up * heightOn(behindRim, x - dx * behind, y - dy * behind),
    ];
    const low = Math.min(...ends);
    if (Math.max(...ends) - low > BRIDGE_RISE_MM || low - up * z > BRIDGE_RISE_MM) return false;
    return !free.some((rim) => {
      const at = crossing(rim, x, y, dx, dy);
      return at !== null && at < ahead && -at < behind;
    });
  });
}

const middleOf = ([a, b, c]: Triangle): Point => [
  (a[0] + b[0] + c[0]) / 3,
  (a[1] + b[1] + c[1]) / 3,
  (a[2] + b[2] + c[2]) / 3,
];

/** Seen from above. */
const areaOf = ([a, b, c]: Triangle): number =>
  Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

/** The parts of a rim that lie on a surface. */
function partsOn(rim: Rim, surface: (x: number, y: number) => boolean): readonly Rim[] {
  const pointAt = (t: number): Point => [
    rim.ax + (rim.bx - rim.ax) * t,
    rim.ay + (rim.by - rim.ay) * t,
    rim.az + (rim.bz - rim.az) * t,
  ];
  const isOnIt = (t: number): boolean => {
    const [x, y] = pointAt(t);
    return surface(x, y);
  };
  const endBetween = (on: number, off: number): number => {
    for (let i = 0; i < 6; i++) {
      const half = (on + off) / 2;
      if (isOnIt(half)) on = half;
      else off = half;
    }
    return on;
  };
  const steps = Math.ceil(Math.hypot(rim.bx - rim.ax, rim.by - rim.ay) / PIECE_MM) + 1;
  const parts: Rim[] = [];
  let start: number | null = null;
  for (let i = 0; i <= steps + 1; i++) {
    const [last, t] = [(i - 1) / steps, i / steps];
    if (i <= steps && isOnIt(t)) {
      start ??= i === 0 ? 0 : endBetween(t, last);
    } else if (start !== null) {
      const [ax, ay, az] = pointAt(start);
      const [bx, by, bz] = pointAt(i > steps ? 1 : endBetween(last, t));
      parts.push({ ax, ay, az, bx, by, bz, held: rim.held });
      start = null;
    }
  }
  return parts;
}

/** Sorts pieces into patches that hang together. */
function patchesOf(pieces: readonly Triangle[]): Iterable<Triangle[]> {
  const parents = pieces.map((_, i) => i);
  const owners = new Map<number, number>();
  pieces.forEach((piece, i) => {
    for (const corner of piece) {
      const key = placeKey(...corner);
      const owner = owners.get(key);
      if (owner === undefined) owners.set(key, i);
      else parents[find(parents, i)] = find(parents, owner);
    }
  });
  const patches = new Map<number, Triangle[]>();
  pieces.forEach((piece, i) => {
    const root = find(parents, i);
    const patch = patches.get(root);
    if (patch) patch.push(piece);
    else patches.set(root, [piece]);
  });
  return patches.values();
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
  for (let i = 2; i < v.length; i += 3) if (up * v[i] < bed) bed = up * v[i];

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
    // Written so that a corner that is no number leaves its triangle out.
    if (!((up * nz) / size <= HANGING_NZ)) continue;
    if (Math.max(up * v[a + 2], up * v[b + 2], up * v[c + 2]) <= bed + NEAR_BED_MM) continue;
    const keys = [a, b, c].map((at) => placeKey(v[at], v[at + 1], v[at + 2]));
    if (isSliver(keys[0], keys[1], keys[2])) continue;
    isHanging[t / 3] = 1;
    hanging.push(t);
    for (const key of keys) if (!ids.has(key)) ids.set(key, ids.size);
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
    if (isSliver(corners[0], corners[1], corners[2])) continue;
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

  const pointAt = (corner: number): Point => [v[corner * 3], v[corner * 3 + 1], v[corner * 3 + 2]];
  const triangleAt = (t: number): Triangle => [
    pointAt(indices[t]),
    pointAt(indices[t + 1]),
    pointAt(indices[t + 2]),
  ];
  const isLevel = ([a, b, c]: Triangle): boolean =>
    Math.abs(a[2] - b[2]) <= LEVEL_MM && Math.abs(a[2] - c[2]) <= LEVEL_MM;
  const heightOf = (z: number): number => Math.round(z * 100 + 0.137);

  const faces = new Map<number, Face>();
  const faceOf = (i: number): Face => {
    const root = find(parents, i);
    const face = faces.get(root) ?? { triangles: [], rims: [], level: new Map() };
    faces.set(root, face);
    return face;
  };
  const levels = new Map<number, Tops>();
  hanging.forEach((t, i) => {
    const face = faceOf(i);
    face.triangles.push(t);
    const triangle = triangleAt(t);
    if (!isLevel(triangle)) return;
    const height = heightOf(triangle[0][2]);
    if (!levels.has(height)) levels.set(height, { triangles: [], rims: [] });
    const part = face.level.get(height);
    if (part) part.push(triangle);
    else face.level.set(height, [triangle]);
  });
  for (const { triangle, from, to, shared, held } of edges.values()) {
    if (shared) continue;
    const [a, b] = [from * 3, to * 3];
    faceOf(triangle).rims.push({
      ax: v[a],
      ay: v[a + 1],
      az: v[a + 2],
      bx: v[b],
      by: v[b + 1],
      bz: v[b + 2],
      held,
    });
  }

  const topEdges = new Map<Tops, Map<string, readonly [Point, Point] | null>>();
  for (let t = 0; t < indices.length; t += 3) {
    const triangle = triangleAt(t);
    if (!isLevel(triangle)) continue;
    const [a, b, c] = triangle;
    const tops = levels.get(heightOf(a[2]));
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (!tops || !Number.isFinite(turn) || up * turn <= 0) continue;
    tops.triangles.push(triangle);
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
      const [[ax, ay, az], [bx, by, bz]] = edge;
      tops.rims.push({ ax, ay, az, bx, by, bz, held: true });
    }
  }

  const standsAt = new Map([...levels].map(([height, tops]) => [height, isOn(tops.triangles)]));
  const stands = (x: number, y: number, z: number): boolean =>
    standsAt.get(heightOf(z))?.(x, y) === true;

  const total = hanging.reduce((sum, t) => sum + areaOf(triangleAt(t)), 0);
  const pieceMm = Math.max(PIECE_MM, Math.sqrt((2 * total) / MOST_PIECES));

  const out: number[] = [];
  let pieces: Triangle[] = [];
  const middle = (p: Point, q: Point): Point => [
    (p[0] + q[0]) / 2,
    (p[1] + q[1]) / 2,
    (p[2] + q[2]) / 2,
  ];
  const span = (p: Point, q: Point): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
  type Holds = (point: Point) => boolean;
  const sort = (holds: Holds, piece: Triangle): void => {
    const [a, b, c] = piece;
    const longest = Math.max(span(a, b), span(b, c), span(c, a));
    if (longest <= pieceMm) {
      const held = holds(middleOf(piece));
      if (longest <= EDGE_PIECE_MM || piece.every((corner) => holds(corner) === held)) {
        if (!held) pieces.push(piece);
        return;
      }
    }
    // Across the longest side, so that a sliver does not turn into thinner ones.
    const [p, q, far] =
      longest === span(a, b) ? [a, b, c] : longest === span(b, c) ? [b, c, a] : [c, a, b];
    const m = middle(p, q);
    sort(holds, [p, m, far]);
    sort(holds, [m, q, far]);
  };
  for (const { triangles, rims, level } of faces.values()) {
    const all = [...rims];
    for (const [height, part] of level) {
      const touches = isOn(part);
      for (const rim of levels.get(height)?.rims ?? []) all.push(...partsOn(rim, touches));
    }
    const near = rimsNear(all);
    // Pieces share their corners.
    const known = new Map<number, boolean>();
    const holds: Holds = ([x, y, z]) => {
      const key = placeKey(x, y, z);
      const answer = known.get(key) ?? (stands(x, y, z) || isHeld(near(x, y), [x, y, z], up));
      known.set(key, answer);
      return answer;
    };
    for (const t of triangles) sort(holds, triangleAt(t));
    for (const patch of patchesOf(pieces)) {
      if (patch.reduce((sum, piece) => sum + areaOf(piece), 0) < SMALLEST_MM2) continue;
      for (const [a, b, c] of patch) out.push(...a, ...b, ...c);
    }
    pieces = [];
  }
  return new Float32Array(out);
}
