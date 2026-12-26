/** Measures the meshes of a `geometrySnapshot` run, one row per mesh. */
import { createHash } from 'node:crypto';
import type { MeshData } from '@/features/generation/bridge/types';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { FeatureTag } from '../featureTags';
import { boundingBox, hasNoNaNOrInfinity, meshTopologyStats, meshVolume } from './meshAssertions';

interface Measurements {
  readonly volume: number;
  readonly bbox: readonly number[];
  readonly triangles: number;
  /** Triangles per feature tag. */
  readonly tags?: Record<string, number>;
  /** Separate closed surfaces in the mesh. */
  readonly shells: number;
  readonly boundaryEdges: number;
  readonly vertexHash: string;
  readonly triangleHash: string;
}

export interface GeometryRow extends Partial<Measurements> {
  readonly name: string;
  readonly ok: boolean;
  /** Build time. The pieces of one set share the time of the set. */
  readonly ms: number;
  readonly error?: string;
  /** Shells of the solid before an export drops all but the outer one. */
  readonly solidShells?: number | null;
}

/** A mesh, a set of pieces, or null when the design has no such part. */
export type BuiltPart = MeshData | readonly MeshData[] | null;

// ─── Columns ─────────────────────────────────────────────────────────────────

const TAG_NAMES = new Map<number, string>(
  Object.entries(FeatureTag).map(([name, tag]) => [tag, name])
);

function tagTriangles(groups: NonNullable<MeshData['faceGroups']>): Record<string, number> {
  const totals = new Map<string, number>();
  for (const { tag, count } of groups) {
    const name = TAG_NAMES.get(tag) ?? String(tag);
    totals.set(name, (totals.get(name) ?? 0) + count / 3);
  }
  return Object.fromEntries([...totals].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Each vertex, rounded to 1e-4 mm. */
function roundedPoints({ vertices }: MeshData): string[] {
  const points: string[] = [];
  for (let i = 0; i < vertices.length; i += 3) {
    points.push(
      `${Math.round(vertices[i] * 1e4)},${Math.round(vertices[i + 1] * 1e4)},${Math.round(vertices[i + 2] * 1e4)}`
    );
  }
  return points;
}

/** The three points of each triangle, in an order that ignores the winding. */
function pointTriples({ indices }: MeshData, points: readonly string[]): string[] {
  const triples: string[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    triples.push(
      [points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]].sort().join(' ')
    );
  }
  return triples;
}

function hashUnordered(items: readonly string[]): string {
  return createHash('sha256')
    .update([...items].sort().join('\n'))
    .digest('hex')
    .slice(0, 16);
}

/** Groups of triangles that share no point with another group. */
function countShells({ indices }: MeshData, points: readonly string[]): number {
  const firstWithPoint = new Map<string, number>();
  const parent = points.map((point, i) => {
    const first = firstWithPoint.get(point) ?? i;
    firstWithPoint.set(point, first);
    return first;
  });
  const root = (i: number): number => {
    let at = i;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i]);
    parent[root(indices[i + 1])] = a;
    parent[root(indices[i + 2])] = a;
  }
  return new Set(Array.from(indices, root)).size;
}

export function measure(mesh: MeshData): Measurements {
  if (mesh.triangleCount === 0) throw new Error('the mesh is empty');
  if (!hasNoNaNOrInfinity(mesh.vertices)) throw new Error('the mesh has a NaN or infinite vertex');
  const box = boundingBox(mesh.vertices);
  const points = roundedPoints(mesh);
  return {
    volume: meshVolume(mesh),
    bbox: [box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ],
    triangles: mesh.triangleCount,
    ...(mesh.faceGroups ? { tags: tagTriangles(mesh.faceGroups) } : {}),
    shells: countShells(mesh, points),
    boundaryEdges: meshTopologyStats(mesh).boundaryEdges,
    vertexHash: hashUnordered(points),
    triangleHash: hashUnordered(pointTriples(mesh, points)),
  };
}

// ─── Recorder ────────────────────────────────────────────────────────────────

export interface RowRecorder {
  /**
   * Adds the rows of one part, or the error of its build. Throws when the rows
   * after it could not be trusted: after a kernel trap or a failed reset.
   */
  record(name: string, build: () => BuiltPart, extra?: () => Partial<GeometryRow>): void;
  /**
   * Null once `record` has thrown. Both sides of a comparison would lose the
   * same rows, so a file without them would compare as equal.
   */
  rows(): readonly GeometryRow[] | null;
}

/**
 * Returns the first trap that a call into this kernel throws from now on, if any.
 * A builder that falls back on every error hides a trap from its caller.
 */
export function watchTraps(kernel: object): () => Error | undefined {
  let trap: Error | undefined;
  const names = new Set<string>();
  for (let at: object | null = kernel; at && at !== Object.prototype;) {
    for (const name of Object.getOwnPropertyNames(at)) names.add(name);
    at = Reflect.getPrototypeOf(at);
  }
  names.delete('constructor');
  for (const name of names) {
    const method: unknown = Reflect.get(kernel, name);
    if (typeof method !== 'function') continue;
    const value = function (this: unknown, ...args: unknown[]): unknown {
      try {
        return Reflect.apply(method, this, args);
      } catch (e) {
        if (isWasmTrap(e)) trap ??= new Error('a builder hid a kernel trap', { cause: e });
        throw e;
      }
    };
    Object.defineProperty(kernel, name, { value, configurable: true, writable: true });
  }
  return () => trap;
}

/**
 * `reset` runs before each part, so that no row reuses the shapes of another.
 * `hiddenTrap` gives a trap that a builder caught and did not throw again.
 */
export function createRowRecorder(
  reset: () => void,
  hiddenTrap: () => Error | undefined = () => undefined
): RowRecorder {
  const rows: GeometryRow[] = [];
  let intact = true;

  function addRows(name: string, build: () => BuiltPart, extra?: () => Partial<GeometryRow>): void {
    reset();
    const start = performance.now();
    const elapsed = (): number => Math.round(performance.now() - start);
    let ms: number | undefined;
    try {
      const built = build();
      ms = elapsed();
      if (!built) return;
      const single = 'triangleCount' in built;
      const meshes = single ? [built] : built;
      const share = Math.round(ms / meshes.length);
      rows.push(
        ...meshes.map((mesh, i) => ({
          name: single ? name : `${name}-${i + 1}`,
          ok: true,
          ms: share,
          ...measure(mesh),
          ...extra?.(),
        }))
      );
    } catch (e) {
      if (isWasmTrap(e)) throw e;
      const error = e instanceof Error ? e.message : String(e);
      rows.push({ name, ok: false, ms: ms ?? elapsed(), error });
    }
  }

  return {
    record(name, build, extra) {
      try {
        addRows(name, build, extra);
        const trap = hiddenTrap();
        if (trap) throw trap;
      } catch (e) {
        intact = false;
        throw e;
      }
    },
    rows: () => (intact ? rows : null),
  };
}
