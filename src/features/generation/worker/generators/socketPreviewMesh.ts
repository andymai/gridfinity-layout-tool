/**
 * The base socket built from one holed foot per kind, for preview (a mesh) and
 * export (a compound of solids).
 *
 * The feet stop `CLEARANCE` short of each other, so the fused socket is just
 * its feet side by side: building one foot of each kind and copying it to every
 * cell gives the same shape without a fuse or cut over the whole grid.
 */

import {
  compound,
  cutAll,
  getBounds,
  getKernelCapabilities,
  locate,
  mesh,
  meshEdges,
  translate,
  unwrap,
  withScope,
} from 'brepjs';
import type { DisposalScope, Shape3D, ValidSolid } from 'brepjs';
import { CLEARANCE } from './generatorTypes';
import { quantize } from './cacheKeyUtils';
import { resolvePitch, type GridUnitInput } from './gridPitch';
import {
  baseSocketShapeKey,
  buildBaseSocket,
  filledSocketCells,
  getCellSocketTemplate,
  type FractionalEdge,
  type SocketCellPlan,
} from './socketBuilder';
import { socketHoleCutters } from './socketHoles';
import { socketHoleSites, type SocketHoleSite } from '@/shared/generation/socketHoleSites';
import { FeatureTag } from './featureTags';
import { collectOrigins } from './pipeline/collectOrigins';
import { creaseEdges } from './utils';
import type { ShapeMesh } from './utils/mesh';
import type { CachedSocketMesh } from './socketMeshCache';
import { EDGE_ANGULAR_TOLERANCE_RAD } from '@/shared/constants/tessellation';
import type { BinDimensions } from './pipeline/types';
import { magnetHoleStyleFrom, type MagnetHoleStyle } from '@/shared/generation/magnetHoleStyle';
import type { BinParams } from '@/shared/types/bin';
import { DEFAULT_MAGNET_ANCHOR, type MagnetAnchor } from '@/core/types';
import type { CellMask } from '@/shared/utils/cellMask';

/** The inputs of `buildBaseSocket`, minus `forExport`: the preview foot is the full profile. */
export interface BaseSocketSpec {
  readonly gridW: number;
  readonly gridD: number;
  readonly withMagnet: boolean;
  readonly withScrew: boolean;
  readonly magnetRadius: number;
  readonly magnetDepth: number;
  readonly screwRadius: number;
  readonly plan: SocketCellPlan;
  readonly gridUnitMm: GridUnitInput;
  readonly cellMask: CellMask | undefined;
  readonly fractionalEdge: FractionalEdge;
  readonly anchor: MagnetAnchor;
  readonly holeStyle: MagnetHoleStyle;
  readonly socketHeight: number;
  readonly cornersOnly: boolean;
}

export function baseSocketSpecFor(params: BinParams, dim: BinDimensions): BaseSocketSpec {
  return {
    gridW: params.width,
    gridD: params.depth,
    withMagnet: dim.withMagnet,
    withScrew: dim.withScrew,
    magnetRadius: params.base.magnetDiameter / 2,
    magnetDepth: params.base.magnetDepth,
    screwRadius: params.base.screwDiameter / 2,
    plan: dim.socketCellPlan,
    gridUnitMm: { x: dim.gridUnitMmX, y: dim.gridUnitMmY },
    cellMask: params.cellMask,
    fractionalEdge: { x: params.fractionalEdgeX, y: params.fractionalEdgeY },
    anchor: params.magnetAnchor ?? DEFAULT_MAGNET_ANCHOR,
    holeStyle: magnetHoleStyleFrom(params.base),
    socketHeight: dim.socketHeight,
    cornersOnly: dim.cornerHolesOnly,
  };
}

/** The fused socket of the full foot profile, as both pipeline paths build it. */
export function buildBaseSocketFromSpec(spec: BaseSocketSpec): Shape3D {
  return buildBaseSocket(
    spec.gridW,
    spec.gridD,
    spec.withMagnet,
    spec.withScrew,
    spec.magnetRadius,
    spec.magnetDepth,
    spec.screwRadius,
    true,
    spec.plan,
    spec.gridUnitMm,
    spec.cellMask,
    spec.fractionalEdge,
    spec.anchor,
    spec.holeStyle,
    spec.socketHeight,
    spec.cornersOnly
  );
}

export function baseSocketSpecKey(spec: BaseSocketSpec): string {
  return baseSocketShapeKey(
    spec.gridW,
    spec.gridD,
    spec.withMagnet,
    spec.withScrew,
    spec.magnetRadius,
    spec.magnetDepth,
    spec.screwRadius,
    true,
    spec.plan,
    spec.gridUnitMm,
    spec.cellMask,
    spec.fractionalEdge,
    spec.anchor,
    spec.holeStyle,
    spec.socketHeight,
    spec.cornersOnly
  );
}

/** A preview socket not yet built: its recipe, mesh-cache key, and lift. */
export interface DeferredSocketPreview {
  readonly spec: BaseSocketSpec;
  readonly key: string;
  readonly zOffset: number;
}

/** The fused, SOCKET-tagged solid a {@link DeferredSocketPreview} stands for. */
export function materializeSocketPreview(preview: DeferredSocketPreview): Shape3D {
  const socket = buildBaseSocketFromSpec(preview.spec);
  collectOrigins(socket, FeatureTag.SOCKET, new Map());
  if (preview.zOffset === 0) return socket;
  const lifted = translate(socket, [0, 0, preview.zOffset]);
  socket.delete();
  return lifted;
}

export interface SocketFootKind {
  readonly widthMm: number;
  readonly depthMm: number;
  /** Relative to the foot's center. */
  readonly holes: readonly SocketHoleSite[];
  readonly centers: ReadonlyArray<readonly [number, number]>;
}

export interface SocketMeshTolerances {
  readonly tolerance: number;
  readonly angularToleranceRad: number;
}

/**
 * Group the socket's feet by kind: size, holes relative to the center, and
 * each hole's mouth. `holeReach` maps a mouth to the cutter's XY radius; a hole
 * goes to every foot its cutter can touch, which is what the cut over the
 * fused socket did.
 */
export function planSocketFootKinds(
  spec: BaseSocketSpec,
  holeReach: (chamfer: boolean) => number
): SocketFootKind[] {
  const { x: unitX, y: unitY } = resolvePitch(spec.gridUnitMm);
  const sites = socketHoleSites(
    spec.gridW,
    spec.gridD,
    spec.withMagnet,
    spec.withScrew,
    spec.magnetRadius,
    spec.screwRadius,
    spec.gridUnitMm,
    spec.cellMask,
    spec.fractionalEdge,
    spec.anchor,
    spec.holeStyle,
    spec.cornersOnly
  );
  const kinds = new Map<
    string,
    { widthMm: number; depthMm: number; holes: SocketHoleSite[]; centers: [number, number][] }
  >();
  const cells = filledSocketCells(
    spec.gridW,
    spec.gridD,
    spec.cellMask,
    spec.gridUnitMm,
    spec.plan,
    spec.fractionalEdge
  );
  for (const cell of cells) {
    const widthMm = cell.widthUnits * unitX - CLEARANCE;
    const depthMm = cell.depthUnits * unitY - CLEARANCE;
    const holes = sites
      .filter((s) => {
        const reach = holeReach(s.chamfer);
        return (
          Math.abs(s.x - cell.centerX) < widthMm / 2 + reach &&
          Math.abs(s.y - cell.centerY) < depthMm / 2 + reach
        );
      })
      .map((s) => ({ x: s.x - cell.centerX, y: s.y - cell.centerY, chamfer: s.chamfer }));
    const key = [
      quantize(widthMm),
      quantize(depthMm),
      ...holes.map((h) => `${quantize(h.x)},${quantize(h.y)},${h.chamfer ? 'c' : 'p'}`).sort(),
    ].join('|');
    const kind = kinds.get(key);
    if (kind) kind.centers.push([cell.centerX, cell.centerY]);
    else kinds.set(key, { widthMm, depthMm, holes, centers: [[cell.centerX, cell.centerY]] });
  }
  return [...kinds.values()];
}

function buildFoot(
  scope: DisposalScope,
  kind: SocketFootKind,
  socketHeight: number,
  cutterFor: (chamfer: boolean) => Shape3D
): Shape3D {
  const foot = scope.register(
    getCellSocketTemplate(kind.widthMm, kind.depthMm, true, socketHeight)
  );
  if (kind.holes.length === 0) return foot;
  const tools = kind.holes.map((h) =>
    scope.register(translate(cutterFor(h.chamfer), [h.x, h.y, -socketHeight]))
  );
  const cut = unwrap(cutAll(foot as ValidSolid, tools as ValidSolid[]));
  return cut === foot ? foot : scope.register(cut);
}

interface MeshParts {
  readonly mesh: ShapeMesh;
  readonly edgeLines: ArrayLike<number>;
}

/** Joins meshes into one, each part once per center. */
export function placeCopies(
  parts: ReadonlyArray<{ part: MeshParts; centers: ReadonlyArray<readonly [number, number]> }>,
  zOffset: number
): CachedSocketMesh {
  let vertexFloats = 0;
  let indexCount = 0;
  let edgeFloats = 0;
  let groupCount = 0;
  for (const { part, centers } of parts) {
    vertexFloats += part.mesh.vertices.length * centers.length;
    indexCount += part.mesh.triangles.length * centers.length;
    edgeFloats += part.edgeLines.length * centers.length;
    groupCount += part.mesh.faceGroups.length * centers.length;
  }
  const vertices = new Float32Array(vertexFloats);
  const normals = new Float32Array(vertexFloats);
  const triangles = new Uint32Array(indexCount);
  const edgeLines = new Float32Array(edgeFloats);
  const faceGroups: ShapeMesh['faceGroups'] = new Array<ShapeMesh['faceGroups'][number]>(
    groupCount
  );

  let v = 0;
  let t = 0;
  let e = 0;
  let g = 0;
  for (const { part, centers } of parts) {
    const src = part.mesh;
    for (const [cx, cy] of centers) {
      const firstVertex = v / 3;
      const firstIndex = t;
      for (let i = 0; i < src.vertices.length; i += 3) {
        vertices[v + i] = src.vertices[i] + cx;
        vertices[v + i + 1] = src.vertices[i + 1] + cy;
        vertices[v + i + 2] = src.vertices[i + 2] + zOffset;
      }
      normals.set(src.normals, v);
      v += src.vertices.length;
      for (let i = 0; i < src.triangles.length; i++) {
        triangles[t + i] = src.triangles[i] + firstVertex;
      }
      t += src.triangles.length;
      for (let i = 0; i < part.edgeLines.length; i += 3) {
        edgeLines[e + i] = part.edgeLines[i] + cx;
        edgeLines[e + i + 1] = part.edgeLines[i + 1] + cy;
        edgeLines[e + i + 2] = part.edgeLines[i + 2] + zOffset;
      }
      e += part.edgeLines.length;
      for (const group of src.faceGroups) {
        faceGroups[g++] = { ...group, start: group.start + firstIndex };
      }
    }
  }
  return {
    mesh: { vertices, normals, uvs: new Float32Array(0), triangles, faceGroups },
    edgeLines,
  };
}

function planFeet(
  scope: DisposalScope,
  spec: BaseSocketSpec
): { kinds: SocketFootKind[]; cutterFor: (chamfer: boolean) => Shape3D } {
  const cutterFor = socketHoleCutters(scope, spec);
  const reach = new Map<boolean, number>();
  const holeReach = (chamfer: boolean): number => {
    const known = reach.get(chamfer);
    if (known !== undefined) return known;
    const b = getBounds(cutterFor(chamfer));
    const r = Math.max(Math.abs(b.xMin), Math.abs(b.xMax), Math.abs(b.yMin), Math.abs(b.yMax));
    reach.set(chamfer, r);
    return r;
  };
  const kinds = planSocketFootKinds(spec, holeReach);
  if (kinds.length === 0) {
    throw new Error('Invalid grid dimensions: at least one cell required');
  }
  return { kinds, cutterFor };
}

/**
 * The export socket: one holed foot of each kind, copied to every cell and
 * gathered into a compound. The copies never touch, so the compound has the
 * shape of the fused `buildBaseSocket(spec)`; the export fuse into the body
 * joins them. Not cached: the fused `socket` cache holds only the fused build.
 */
export function buildSocketExportSolid(spec: BaseSocketSpec): Shape3D {
  return withScope((scope: DisposalScope) => {
    const { kinds, cutterFor } = planFeet(scope, spec);
    const copies: Shape3D[] = [];
    for (const kind of kinds) {
      const foot = buildFoot(scope, kind, spec.socketHeight, cutterFor);
      // A located copy shares the foot's geometry, and the fuse keeps that on
      // every face it leaves unchanged, so the export mesh triangulates each
      // of those faces once per kind instead of once per cell. `translate`
      // deep-copies. Do not mesh the foot ahead of the fuse: the faces the
      // fuse rebuilds then mesh to points that miss the kept triangles along
      // their shared edges, and the STL gets open seams.
      for (const [cx, cy] of kind.centers) {
        copies.push(locate(foot, { type: 'translate', v: [cx, cy, 0] }));
      }
    }
    if (copies.length === 1) return copies[0];
    try {
      return compound(copies);
    } finally {
      // The compound holds its own references to the copies.
      for (const c of copies) c.delete();
    }
  });
}

/**
 * The socket `buildBaseSocket(spec)` would build, lifted by `zOffset`, as a
 * tagged mesh with its edge lines.
 */
export function buildSocketPreviewMesh(
  spec: BaseSocketSpec,
  zOffset: number,
  { tolerance, angularToleranceRad }: SocketMeshTolerances
): CachedSocketMesh {
  const buildTime = getKernelCapabilities().tessellationModel === 'build-time';
  return withScope((scope: DisposalScope) => {
    const { kinds, cutterFor } = planFeet(scope, spec);
    const parts = kinds.map((kind) => {
      const foot = buildFoot(scope, kind, spec.socketHeight, cutterFor);
      collectOrigins(foot, FeatureTag.SOCKET, new Map());
      const footMesh = mesh(foot, { tolerance, angularTolerance: angularToleranceRad });
      const edges = buildTime
        ? creaseEdges(footMesh)
        : meshEdges(foot, { tolerance, angularTolerance: EDGE_ANGULAR_TOLERANCE_RAD }).lines;
      return { part: { mesh: footMesh, edgeLines: edges }, centers: kind.centers };
    });
    return placeCopies(parts, zOffset);
  });
}
