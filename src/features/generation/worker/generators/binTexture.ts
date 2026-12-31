/**
 * Puts the textures of a bin on its finished body: the floor texture is joined
 * to it, and the wall texture is cut from it.
 *
 * A texture never enters the feature pipeline, because thousands of small faces
 * would slow each boolean after it. The mesh engine does the work for the
 * preview, STL and 3MF, and the CAD kernel does it for STEP and wherever the
 * mesh engine is missing.
 */

import { cutAll, fuseAll, getSolids, isErr, setShapeOrigin, simplify, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { BinParams } from '@/shared/types/bin';
import { resolveFloorTexture } from '@/shared/utils/textureShape';
import { resolveWallTexture } from '@/shared/utils/wallTexturePlan';
import type { ReliefSolid } from '@/shared/utils/textureRelief';
import type { FaceGroupData, MeshData } from '../../bridge/types';
import { getLoadedManifoldModule, getManifoldModule } from '../manifoldRuntime';
import { FeatureTag } from './featureTags';
import { floorPatternApplies } from './floorPatterns';
import { holeTools, levelsOverFloor, textureLevels, type TextureSource } from './floorTexture';
import {
  arraysFromManifold,
  manifoldFromArrays,
  taggedArrays,
  type TaggedArrays,
  type TaggedManifold,
} from './manifoldArrays';
import { fan, reliefKernelSolids, reliefManifold } from './reliefSolids';
import { wallTextureCutters } from './wallTexture';

export const hasBinTexture = (params: BinParams): boolean =>
  resolveFloorTexture(params) !== null || resolveWallTexture(params) !== null;

/**
 * Loads the mesh engine before a synchronous build. An export goes on without
 * it, through the CAD kernel. A preview needs it for the walls, and for the
 * floor only where that has holes.
 */
export async function prepareBinTexture(params: BinParams, forExport: boolean): Promise<void> {
  if (!hasBinTexture(params)) return;
  const needed =
    forExport || resolveWallTexture(params) !== null || params.floorPattern?.enabled === true;
  if (!needed) return;
  try {
    await getManifoldModule();
  } catch (e) {
    console.warn('[BinGen] texture: the mesh engine did not load:', e);
  }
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

/** A preview mesh with the wall texture cut from it, or as it is where that cannot be done. */
function carveWalls(mesh: TaggedArrays, cutters: readonly ReliefSolid[]): TaggedArrays {
  if (cutters.length === 0) return mesh;
  const module = getLoadedManifoldModule();
  const bin = module && binManifold(module, mesh);
  if (!module || !bin) return mesh;
  const made = [bin.manifold];
  try {
    return carved(module, bin, bin.manifold, cutters, (m) => made.push(m));
  } finally {
    for (const m of made) m.delete();
  }
}

function carved(
  module: ManifoldToplevel,
  { idToTag }: Pick<TaggedManifold, 'idToTag'>,
  body: Manifold,
  cutters: readonly ReliefSolid[],
  keep: (made: Manifold) => void
): TaggedArrays {
  const tools = cutters.map((cutter) => {
    const tool = reliefManifold(module, cutter);
    keep(tool);
    return tool;
  });
  const cut = module.Manifold.difference([body, ...tools]);
  keep(cut);
  return arraysFromManifold(cut, idToTag && ((id) => idToTag.get(id)));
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
 * An export mesh with its textures as one closed surface, or null where the
 * mesh engine is missing or refuses the mesh of the bin.
 */
export function joinTextures(mesh: TaggedArrays, source: TextureSource): TaggedArrays | null {
  const levels = textureLevels(source);
  const cutters = wallTextureCutters(mesh, source);
  if (levels.length === 0 && cutters.length === 0) return mesh;
  const module = getLoadedManifoldModule();
  const bin = module && binManifold(module, mesh);
  if (!module || !bin) return null;
  const holes = floorPatternApplies(source.params, source.dim);
  const parts = levelsOverFloor(module, levels, holes ? bin.manifold : null);
  const made = [...parts, bin.manifold];
  try {
    const joined = module.Manifold.union([bin.manifold, ...parts]);
    made.push(joined);
    return carved(module, bin, joined, cutters, (m) => made.push(m));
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
  const smooth = meshOf(solid);
  const joined = joinTextures(smooth, source);
  if (joined) return joined;
  const exact = texturedSolid(solid, source, () => smooth);
  try {
    return meshOf(exact);
  } finally {
    if (exact !== solid) exact.delete();
  }
}

/** The preview of a bin or of one piece, which keeps the feature edges that it has. */
export function textureBinPreview(mesh: MeshData, source: TextureSource): MeshData {
  const smooth = taggedArrays(mesh);
  const { positions, normals, indices, faceGroups } = layFloorTexture(
    carveWalls(smooth, wallTextureCutters(smooth, source)),
    source
  );
  return {
    ...mesh,
    vertices: positions,
    normals,
    indices,
    triangleCount: indices.length / 3,
    ...(faceGroups ? { faceGroups } : {}),
  };
}

/**
 * The exact solid with its textures. The caller owns the result, and still owns
 * `solid`. It is `solid` itself when no surface has a texture.
 *
 * The holes go through the floor texture before the join, so the cut never
 * reaches the solid: in a split bin, a floor joint can stand where the floor
 * had a hole.
 */
export function texturedSolid(
  solid: Shape3D,
  source: TextureSource,
  meshOf: (solid: Shape3D) => TaggedArrays
): Shape3D {
  const levels = textureLevels(source);
  const cutters =
    resolveWallTexture(source.params) === null ? [] : wallTextureCutters(meshOf(solid), source);
  const made: Shape3D[] = [];
  const keep = <S extends Shape3D>(shape: S): S => {
    made.push(shape);
    return shape;
  };
  try {
    const parts = levels.flatMap(({ solid: s }) => reliefKernelSolids(s, keep));
    const height = Math.max(0, ...levels.map(({ floorZ, topZ }) => topZ - floorZ));
    const tools = levels.length > 0 ? holeTools(source, height).map(keep) : [];
    const open =
      tools.length === 0
        ? parts
        : parts
            .map((part) => keep(unwrap(cutAll(part, tools as ValidSolid[]))))
            .filter((part) => getSolids(part).length > 0);
    for (const part of open) setShapeOrigin(part, FeatureTag.UNKNOWN);
    const joined = open.length === 0 ? solid : unwrap(fuseAll([solid as ValidSolid, ...open]));
    const walls = cutters.flatMap((cutter) => reliefKernelSolids(cutter, keep));
    if (walls.length === 0) return joined;
    if (joined !== solid) keep(joined);
    return unwrap(cutAll(joined, [...walls]));
  } finally {
    for (const shape of made) shape.delete();
  }
}

/**
 * The textured solid for a STEP file. The join leaves each wall of a drainage
 * hole in three pieces, which more than doubles the file, so they merge here.
 */
export function texturedStepSolid(
  solid: Shape3D,
  source: TextureSource,
  meshOf: (solid: Shape3D) => TaggedArrays
): Shape3D {
  const joined = texturedSolid(solid, source, meshOf);
  if (joined === solid) return solid;
  const merged = simplify(joined);
  if (isErr(merged)) return joined;
  joined.delete();
  return merged.value;
}
