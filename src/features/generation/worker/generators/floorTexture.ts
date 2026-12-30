/**
 * The raised texture on the floor of a bin, as a solid of its own.
 *
 * The texture never enters the feature pipeline: thousands of small faces would
 * slow each boolean after it. It joins the finished bin instead. The mesh engine
 * does that for the preview, STL and 3MF, and the CAD kernel does it for STEP
 * and wherever the mesh engine is missing.
 *
 * The foot of the pad lies inside the floor. A preview needs no boolean for
 * that, because the floor hides it. An export needs one closed surface.
 *
 * In a mesh, the drainage holes come from a section of the bin just below its
 * floor. That covers each hole pattern without a second description of it.
 */

import {
  cutAll,
  fuseAll,
  getSolids,
  isErr,
  polyhedron,
  setShapeOrigin,
  simplify,
  translate,
  unwrap,
} from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { BinParams } from '@/shared/types/bin';
import type { RegionBounds } from '@/shared/utils/convexRegion';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { hasDividerLean } from '@/shared/utils/dividerOverrides';
import {
  floorTextureRegions,
  maskedFloorRects,
  TEXTURE_BORDER_MM,
} from '@/shared/utils/floorTexturePlan';
import { resolveFloorTexture, TEXTURE_PAD_MM, textureShape } from '@/shared/utils/textureShape';
import { raisedBuildList } from '@/shared/utils/raisedBuildPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { planRelief, reliefSolid } from '@/shared/utils/textureRelief';
import type { ReliefObstacle, ReliefSolid } from '@/shared/utils/textureRelief';
import type { FaceGroupData, MeshData } from '../../bridge/types';
import { getLoadedManifoldModule, getManifoldModule } from '../manifoldRuntime';
import { FeatureTag } from './featureTags';
import { buildFloorPattern } from './floorPatternBuilder';
import { floorPatternApplies, rampKeepOuts, standingFeatureKeepOuts } from './floorPatterns';
import { computeFloorTextLayout, floorFixtureRects, toRect } from './floorTextLayout';
import {
  arraysFromManifold,
  manifoldFromArrays,
  taggedArrays,
  type TaggedArrays,
} from './manifoldArrays';
import { taperInsetAt } from './overhang';
import type { BinDimensions } from './pipeline/types';

/** How deep the pad reaches into the floor, on a floor that is thick enough (mm). */
const ROOT_MM = 0.4;
/** The section that finds the holes lies this far below the floor (mm). */
const SECTION_DROP_MM = 0.05;
/** The texture stops this far from the edge of a hole, so the two never share a wall (mm). */
const HOLE_MARGIN_MM = 0.1;

/** The texture at one floor height, in bin coordinates: Z=0 at the underside of the bin. */
interface TextureLevel {
  readonly solid: ReliefSolid;
  readonly floorZ: number;
  readonly topZ: number;
}

export interface TextureSource {
  readonly params: BinParams;
  readonly dim: BinDimensions;
  /** Limits the texture to one piece of a split bin, in bin coordinates. */
  readonly within?: RegionBounds;
  /** Middle of a mesh that no longer stands in bin coordinates. */
  readonly origin?: { readonly x: number; readonly y: number };
}

export const hasFloorTexture = (params: BinParams): boolean => resolveFloorTexture(params) !== null;

/**
 * Loads the mesh engine before a synchronous build. An export goes on without
 * it, through the CAD kernel. A preview needs it only where the floor has holes.
 */
export async function prepareFloorTexture(params: BinParams, forExport: boolean): Promise<void> {
  if (!hasFloorTexture(params)) return;
  if (!forExport && params.floorPattern?.enabled !== true) return;
  try {
    await getManifoldModule();
  } catch (e) {
    console.warn('[BinGen] floor texture: the mesh engine did not load:', e);
  }
}

function floorObstacles(params: BinParams, dim: BinDimensions, heightMm: number): ReliefObstacle[] {
  const floorZ = dim.floorThickness;
  const standing = hasDividerLean(params.compartments)
    ? standingFeatureKeepOuts(params, dim, { z0: floorZ, z1: floorZ + heightMm })
    : rampKeepOuts(params, dim);
  const caption = computeFloorTextLayout(params, dim)?.ink;
  const rects = [...standing.map((k) => toRect(k, dim)), ...floorFixtureRects(params, dim)].map(
    ({ minU, maxU, minZ, maxZ }): RegionBounds => ({ x0: minU, x1: maxU, y0: minZ, y1: maxZ })
  );
  if (caption) {
    rects.push({ x0: caption.minX, x1: caption.maxX, y0: caption.minY, y1: caption.maxY });
  }
  const shapes = raisedBuildList(params.raisedShapes, { floorZ, ceilingZ: dim.interiorHeight })
    .flatMap(expandCutoutArray)
    .flatMap((shape): ReliefObstacle[] => {
      const ring = cutoutOutlineRing(shape);
      return ring
        ? [{ kind: 'ring', points: ring.map(([x, y]) => [x - dim.innerW / 2, y - dim.innerD / 2]) }]
        : [];
    });
  return [
    ...[...rects, ...maskedFloorRects(params)].map((r): ReliefObstacle => ({ kind: 'rect', ...r })),
    ...shapes,
  ];
}

function textureLevels({ params, dim, within, origin }: TextureSource): readonly TextureLevel[] {
  const texture = resolveFloorTexture(params);
  if (!texture || dim.innerW <= 0 || dim.innerD <= 0) return [];
  const { sizeMm, heightMm } = textureShape(texture);
  const obstacles = floorObstacles(params, dim, heightMm);
  const slant = resolveSlant(params);
  const taper = dim.overhang.taper;
  const rootMm = Math.min(ROOT_MM, dim.floorThickness / 2);

  const byRaise = new Map<number, ReturnType<typeof floorTextureRegions>>();
  for (const region of floorTextureRegions(params, dim, dim.floorThickness)) {
    byRaise.set(region.raiseMm, [...(byRaise.get(region.raiseMm) ?? []), region]);
  }
  return [...byRaise].flatMap(([raiseMm, regions]): TextureLevel[] => {
    const floorZ = dim.floorThickness + raiseMm;
    const heights = {
      bottomZ: floorZ - rootMm,
      padZ: floorZ + TEXTURE_PAD_MM,
      topZ: floorZ + heightMm,
    };
    // A slanted bin leans with its height, and the level of the floor stays level.
    const lean = (z: number): readonly [number, number] => {
      if (!slant) return [0, 0];
      const shift = slant.k * slant.sign * z;
      return slant.axis === 'x' ? [shift, 0] : [0, shift];
    };
    const [low, high] = [lean(heights.bottomZ), lean(heights.topZ)];
    const [dx, dy] = [dim.innerOffsetX, dim.innerOffsetY];
    const piece = within && {
      x0: within.x0 - dx - Math.min(low[0], high[0]),
      x1: within.x1 - dx - Math.max(low[0], high[0]),
      y0: within.y0 - dy - Math.min(low[1], high[1]),
      y1: within.y1 - dy - Math.max(low[1], high[1]),
    };
    const inset = (side: number): number =>
      taper ? taperInsetAt(taper, side, floorZ, dim.wallHeight + dim.collarHeight) : 0;
    const walls: ReliefObstacle[] = taper
      ? [
          {
            x0: -dim.innerW,
            x1: -dim.innerW / 2 + inset(taper.left),
            y0: -dim.innerD,
            y1: dim.innerD,
          },
          {
            x0: dim.innerW / 2 - inset(taper.right),
            x1: dim.innerW,
            y0: -dim.innerD,
            y1: dim.innerD,
          },
          {
            x0: -dim.innerW,
            x1: dim.innerW,
            y0: -dim.innerD,
            y1: -dim.innerD / 2 + inset(taper.front),
          },
          {
            x0: -dim.innerW,
            x1: dim.innerW,
            y0: dim.innerD / 2 - inset(taper.back),
            y1: dim.innerD,
          },
        ].map((r) => ({ kind: 'rect', ...r }))
      : [];
    const plans = regions.flatMap(({ outline }) => {
      const plan = planRelief({
        outline,
        obstacles: [...obstacles, ...walls],
        pattern: texture.pattern,
        sizeMm,
        gapMm: TEXTURE_BORDER_MM,
        ...(piece ? { within: piece } : {}),
      });
      return plan ? [{ plan, heights }] : [];
    });
    if (plans.length === 0) return [];
    const relief = reliefSolid(plans);
    const solid: ReliefSolid = {
      ...relief,
      points: relief.points.map(([x, y, z]) => {
        const [sx, sy] = lean(z);
        return [
          x + dx + sx - (origin?.x ?? 0),
          y + dy + sy - (origin?.y ?? 0),
          z + dim.baseOffsetZ,
        ];
      }),
    };
    const lift = dim.baseOffsetZ;
    return [{ solid, floorZ: floorZ + lift, topZ: floorZ + heightMm + lift }];
  });
}

const fan = (face: readonly number[]): number[] =>
  face.slice(1, -1).flatMap((b, i) => [face[face.length - 1], face[i], b]);

function levelManifold(module: ManifoldToplevel, { solid }: TextureLevel): Manifold {
  return new module.Manifold(
    new module.Mesh({
      numProp: 3,
      vertProperties: Float32Array.from(solid.points.flat()),
      triVerts: Uint32Array.from([...solid.faces, ...solid.underside].flatMap(fan)),
    })
  );
}

/** The texture of each level, without the parts that lie over a hole in the floor. */
function levelsOverFloor(
  module: ManifoldToplevel,
  levels: readonly TextureLevel[],
  bin: Manifold | null
): Manifold[] {
  return levels.map((level) => {
    const whole = levelManifold(module, level);
    if (!bin) return whole;
    const section = bin.slice(level.floorZ - SECTION_DROP_MM);
    const floor = section.offset(-HOLE_MARGIN_MM, 'Miter');
    const column = floor.extrude(level.topZ - level.floorZ + 4 * ROOT_MM);
    const placed = column.translate([0, 0, level.floorZ - 2 * ROOT_MM]);
    const kept = whole.intersect(placed);
    for (const made of [whole, section, floor, column, placed]) made.delete();
    return kept;
  });
}

/** Triangles with a normal of their own, because each face of the texture is flat. */
function flatTriangles(
  corner: (i: number) => readonly [number, number, number],
  count: number
): Pick<TaggedArrays, 'positions' | 'normals' | 'indices'> {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let t = 0; t < count; t += 3) {
    const [a, b, c] = [corner(t), corner(t + 1), corner(t + 2)];
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...normal) || 1;
    [a, b, c].forEach((p, i) => {
      positions.set(p, (t + i) * 3);
      normals.set([normal[0] / length, normal[1] / length, normal[2] / length], (t + i) * 3);
    });
  }
  return { positions, normals, indices: Uint32Array.from({ length: count }, (_, i) => i) };
}

function append(
  mesh: TaggedArrays,
  part: Pick<TaggedArrays, 'positions' | 'normals' | 'indices'>
): TaggedArrays {
  const join = (a: Float32Array, b: Float32Array): Float32Array => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const indices = new Uint32Array(mesh.indices.length + part.indices.length);
  indices.set(mesh.indices);
  indices.set(
    part.indices.map((i) => i + mesh.positions.length / 3),
    mesh.indices.length
  );
  const added: FaceGroupData = {
    start: mesh.indices.length,
    count: part.indices.length,
    tag: FeatureTag.UNKNOWN,
  };
  return {
    positions: join(mesh.positions, part.positions),
    normals: join(mesh.normals, part.normals),
    indices,
    faceGroups: mesh.faceGroups && [...mesh.faceGroups, added],
  };
}

function appendManifold(mesh: TaggedArrays, part: Manifold): TaggedArrays {
  const { vertProperties, numProp, triVerts } = part.getMesh();
  const corner = (i: number): readonly [number, number, number] => {
    const at = triVerts[i] * numProp;
    return [vertProperties[at], vertProperties[at + 1], vertProperties[at + 2]];
  };
  return append(mesh, flatTriangles(corner, triVerts.length));
}

function binManifold(module: ManifoldToplevel, mesh: TaggedArrays) {
  const { positions, indices, faceGroups } = mesh;
  return manifoldFromArrays(module, positions, indices, faceGroups);
}

/**
 * A preview mesh with the texture laid on it. Where the floor has holes and
 * they cannot be found, the texture stays off: it would cover them.
 */
function layFloorTexture(mesh: TaggedArrays, source: TextureSource): TaggedArrays {
  const levels = textureLevels(source);
  if (levels.length === 0) return mesh;
  if (!floorPatternApplies(source.params, source.dim)) {
    return levels.reduce((out, { solid: { points, faces } }) => {
      const corners = faces.flatMap(fan);
      return append(
        out,
        flatTriangles((i) => points[corners[i]], corners.length)
      );
    }, mesh);
  }
  const module = getLoadedManifoldModule();
  const bin = module && binManifold(module, mesh);
  if (!module || !bin) return mesh;
  const parts = levelsOverFloor(module, levels, bin.manifold);
  try {
    return parts.reduce(appendManifold, mesh);
  } finally {
    for (const made of [...parts, bin.manifold]) made.delete();
  }
}

/**
 * An export mesh with the texture joined to it as one closed surface, or null
 * where the mesh engine is missing or refuses the mesh of the bin.
 */
function joinFloorTexture(mesh: TaggedArrays, source: TextureSource): TaggedArrays | null {
  const levels = textureLevels(source);
  if (levels.length === 0) return mesh;
  const module = getLoadedManifoldModule();
  const bin = module && binManifold(module, mesh);
  if (!module || !bin) return null;
  const holes = floorPatternApplies(source.params, source.dim);
  const parts = levelsOverFloor(module, levels, holes ? bin.manifold : null);
  const made = [...parts, bin.manifold];
  try {
    const joined = module.Manifold.union([bin.manifold, ...parts]);
    made.push(joined);
    const { idToTag } = bin;
    return arraysFromManifold(joined, idToTag && ((id) => idToTag.get(id)));
  } finally {
    for (const m of made) m.delete();
  }
}

/** The mesh that STL and 3MF get. The caller still owns `solid`. */
export function texturedExportMesh(
  solid: Shape3D,
  source: TextureSource,
  meshOf: (solid: Shape3D) => TaggedArrays
): TaggedArrays {
  const joined = joinFloorTexture(meshOf(solid), source);
  if (joined) return joined;
  const exact = textureSolid(solid, source);
  try {
    return meshOf(exact);
  } finally {
    if (exact !== solid) exact.delete();
  }
}

/** The preview of a bin or of one piece, which keeps the feature edges that it has. */
export function textureBinPreview(mesh: MeshData, source: TextureSource): MeshData {
  const { positions, normals, indices, faceGroups } = layFloorTexture(taggedArrays(mesh), source);
  return {
    ...mesh,
    vertices: positions,
    normals,
    indices,
    triangleCount: indices.length / 3,
    ...(faceGroups ? { faceGroups } : {}),
  };
}

type Point = [number, number, number];

interface Body {
  readonly points: Point[];
  readonly faces: number[][];
}

/** One body for each connected part, because the kernel makes one solid at a time. */
function separateBodies(
  points: ReliefSolid['points'],
  faces: readonly (readonly number[])[]
): readonly Body[] {
  const parent = points.map((_, i) => i);
  const rootOf = (i: number): number => {
    let at = i;
    while (parent[at] !== at) at = parent[at] = parent[parent[at]];
    return at;
  };
  for (const face of faces) for (const i of face) parent[rootOf(i)] = rootOf(face[0]);
  type Growing = Body & { readonly placed: Map<number, number> };
  const bodies = new Map<number, Growing>();
  for (const face of faces) {
    const root = rootOf(face[0]);
    const body: Growing = bodies.get(root) ?? { points: [], faces: [], placed: new Map() };
    bodies.set(root, body);
    const own = face.map((i) => {
      const known = body.placed.get(i);
      if (known !== undefined) return known;
      const [x, y, z] = points[i];
      const made = body.points.push([x, y, z]) - 1;
      body.placed.set(i, made);
      return made;
    });
    // The kernel fans a face from its first corner, and only the last one sees every other.
    body.faces.push([own[own.length - 1], ...own.slice(0, -1)]);
  }
  return [...bodies.values()];
}

/** The bin's own drainage holes, tall enough to pass through the texture. */
function holeTools({ params, dim }: TextureSource, heightMm: number): Shape3D[] {
  const { cuts } = buildFloorPattern({ params, dimensions: dim, originToTag: new Map() }, heightMm);
  return cuts.map(({ tool }) => {
    const placed = translate(tool, [0, 0, dim.baseOffsetZ]);
    tool.delete();
    return placed;
  });
}

/**
 * The exact solid with the texture joined to it. The caller owns the result, and
 * still owns `solid`. It is `solid` itself when no part of the floor has texture.
 *
 * The holes go through the texture before the join, so the cut never reaches the
 * solid: in a split bin, a floor joint can stand where the floor had a hole.
 */
export function textureSolid(solid: Shape3D, source: TextureSource): Shape3D {
  const levels = textureLevels(source);
  if (levels.length === 0) return solid;
  const made: Shape3D[] = [];
  const keep = <S extends Shape3D>(shape: S): S => {
    made.push(shape);
    return shape;
  };
  try {
    const parts = levels
      .flatMap(({ solid: s }) => separateBodies(s.points, [...s.faces, ...s.underside]))
      .map(({ points, faces }) => keep(unwrap(polyhedron(points, faces))));
    const height = Math.max(...levels.map(({ floorZ, topZ }) => topZ - floorZ));
    const tools = holeTools(source, height).map(keep);
    const open =
      tools.length === 0
        ? parts
        : parts
            .map((part) => keep(unwrap(cutAll(part, tools as ValidSolid[]))))
            .filter((part) => getSolids(part).length > 0);
    // A face without a tag would take the colour of a neighbour.
    for (const part of open) setShapeOrigin(part, FeatureTag.UNKNOWN);
    return open.length === 0 ? solid : unwrap(fuseAll([solid as ValidSolid, ...open]));
  } finally {
    for (const shape of made) shape.delete();
  }
}

/**
 * The textured solid for a STEP file. The join leaves each wall of a drainage
 * hole in three pieces, which more than doubles the file, so they merge here.
 */
export function texturedStepSolid(solid: Shape3D, source: TextureSource): Shape3D {
  const joined = textureSolid(solid, source);
  if (joined === solid) return solid;
  const merged = simplify(joined);
  if (isErr(merged)) return joined;
  joined.delete();
  return merged.value;
}
