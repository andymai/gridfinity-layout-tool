import type {
  Bound,
  Corner,
  Piece,
  SurfaceMesh,
} from '@/shared/components/preview/parts/clippedSurface';
import { clipInto } from '@/shared/components/preview/parts/clippedSurface';
import type { MarginPiece, ResolvedBaseplateParams } from '@/shared/types/bin';
import { BOUNDARY_EPS } from '@/shared/utils/drawerOutlineGeometry';
import type { BaseplatePiece } from '../types/tiling';
import { plateFootprint } from './plateFootprint';
import { printedSizeMm } from './printedSize';
import { bodyParamsForDetach, pieceToBaseplateParams } from './splitPlanner';

export type PlateSide = MarginPiece['side'];
/** The grid of a plate in one piece, or the padding along one side of any plate. */
export type PlateZoneKey = 'grid' | `padding:${PlateSide}`;
export type PlatePartKey = PlateZoneKey | `piece:${string}`;

export type PlatePart =
  | { readonly key: 'grid'; readonly kind: 'grid'; readonly sizeMm: readonly [number, number] }
  | {
      readonly key: `padding:${PlateSide}`;
      readonly kind: 'padding';
      readonly side: PlateSide;
      readonly sizeMm: readonly [number];
    }
  | {
      readonly key: `piece:${string}`;
      readonly kind: 'piece';
      readonly label: string;
      readonly sizeMm: readonly [number, number];
    };

const PIECE = 'piece:';
export const pieceKey = (label: string): PlatePartKey => `${PIECE}${label}`;
const isPiece = (key: PlatePartKey): key is `piece:${string}` => key.startsWith(PIECE);
export const pieceLabelOf = (key: PlatePartKey): string | null =>
  isPiece(key) ? key.slice(PIECE.length) : null;
export const zoneOf = (key: PlatePartKey): PlateZoneKey | null => (isPiece(key) ? null : key);

export const PADDING = {
  front: 'paddingFront',
  back: 'paddingBack',
  left: 'paddingLeft',
  right: 'paddingRight',
} as const satisfies Record<PlateSide, keyof ResolvedBaseplateParams>;
/** The front and the back take the corners, as the rails of a detached margin do. */
export const SIDES: readonly PlateSide[] = ['front', 'back', 'left', 'right'];

/** `pieces` is empty for a plate that prints whole. */
export function plateParts(
  params: ResolvedBaseplateParams,
  pieces: readonly BaseplatePiece[]
): readonly PlatePart[] {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const cells: readonly PlatePart[] =
    pieces.length > 0
      ? pieces.map((p) => ({
          key: `piece:${p.label}`,
          kind: 'piece',
          label: p.label,
          sizeMm: printedSizeMm(pieceToBaseplateParams(p, params), params),
        }))
      : [{ key: 'grid', kind: 'grid', sizeMm: [width * gridUnitMm, depth * gridUnitMmY] }];
  const padding = SIDES.flatMap((side): readonly PlatePart[] => {
    const size = params[PADDING[side]];
    return size > 0 ? [{ key: `padding:${side}`, kind: 'padding', side, sizeMm: [size] }] : [];
  });
  return [...cells, ...padding];
}

interface Placed {
  readonly x: number;
  readonly y: number;
  readonly turned?: boolean;
}

export interface PlateMesh extends SurfaceMesh {
  /** Pairs of points, along the edges of the mesh. */
  readonly edgeVertices: Float32Array | null;
}

interface Zone {
  readonly key: PlatePartKey;
  /** Where a pick finds the part. */
  readonly bounds: Piece;
  /** Where the part is. A piece has the padding that prints with it, which a pick finds as padding. */
  readonly shape: Piece;
}

/** A mesh on screen, with the parts of the plate that are on it. */
export interface PlateBody {
  readonly mesh: PlateMesh;
  readonly at: Placed;
  readonly zones: readonly Zone[];
  /** All of it, with its open pockets. */
  readonly box: Piece;
  /** How far it is from its place on the plate. */
  readonly apart: { readonly x: number; readonly y: number };
  /** It stands beside the plate, so the shape of the plate says nothing about it. */
  readonly isRail: boolean;
}

/** The rectangle of the cells of a body, in the scene, and the sides where the plate goes on past it. */
export interface BodyCells {
  readonly key: PlatePartKey;
  readonly x: number;
  readonly y: number;
  readonly widthMm: number;
  readonly depthMm: number;
  readonly padded: readonly PlateSide[];
  /** Where another piece lies against it, and has the tongue that reaches over there. */
  readonly seams?: readonly PlateSide[];
}

const pastCells = ({ x, y, widthMm, depthMm }: BodyCells): Record<PlateSide, Bound> => ({
  left: [-1, 0, 0, x - widthMm / 2],
  right: [1, 0, 0, -x - widthMm / 2],
  front: [0, -1, 0, y - depthMm / 2],
  back: [0, 1, 0, -y - depthMm / 2],
});
const short = ([nx, ny, nz, d]: Bound): Bound => [-nx, -ny, -nz, -d];

function zonesOf(body: BodyCells): PlateBody['zones'] {
  const { key, padded } = body;
  const past = pastCells(body);
  const sides = SIDES.filter((side) => padded.includes(side));
  // Each one ends where the ones before it begin.
  const cells = sides.map((side) => short(past[side]));
  return [
    ...sides.map((side, i): Zone => {
      const bounds = [past[side], ...cells.slice(0, i)];
      return { key: `padding:${side}`, bounds, shape: bounds };
    }),
    { key, bounds: cells, shape: isPiece(key) ? [] : cells },
  ];
}

function boxOf({ vertices }: SurfaceMesh, { x, y, turned }: Placed): Piece {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i++) {
    min[i % 3] = Math.min(min[i % 3], vertices[i]);
    max[i % 3] = Math.max(max[i % 3], vertices[i]);
  }
  const [x0, x1] = turned ? [-max[0], -min[0]] : [min[0], max[0]];
  const [y0, y1] = turned ? [-max[1], -min[1]] : [min[1], max[1]];
  return [
    [1, 0, 0, -(x + x0)],
    [-1, 0, 0, x + x1],
    [0, 1, 0, -(y + y0)],
    [0, -1, 0, y + y1],
    [0, 0, 1, -min[2]],
    [0, 0, -1, max[2]],
  ];
}

const HOME = { x: 0, y: 0 };

export function cellsBody(
  mesh: PlateMesh,
  at: Placed,
  cells: BodyCells,
  apart: PlateBody['apart'] = HOME
): PlateBody {
  const past = pastCells(cells);
  const box = [...boxOf(mesh, at), ...(cells.seams ?? []).map((side) => short(past[side]))];
  return { mesh, at, zones: zonesOf(cells), box, apart, isRail: false };
}

export function railBody(mesh: PlateMesh, at: Placed, side: PlateSide): PlateBody {
  return {
    ...{ mesh, at, apart: HOME, isRail: true },
    zones: [{ key: `padding:${side}`, bounds: [], shape: [] }],
    box: boxOf(mesh, at),
  };
}

export interface PlateRay {
  readonly origin: { readonly x: number; readonly y: number; readonly z: number };
  readonly direction: { readonly x: number; readonly y: number; readonly z: number };
}

const inside = (bounds: Piece, [x, y, z]: Corner): boolean =>
  bounds.every(([nx, ny, nz, d]) => nx * x + ny * y + nz * z + d >= 0);

function within({ origin, direction }: PlateRay, bounds: Piece): readonly [number, number] | null {
  let near = 0;
  let far = Infinity;
  for (const [nx, ny, nz, d] of bounds) {
    const from = nx * origin.x + ny * origin.y + nz * origin.z + d;
    const slope = nx * direction.x + ny * direction.y + nz * direction.z;
    if (slope === 0) {
      if (from < 0) return null;
    } else if (slope > 0) near = Math.max(near, -from / slope);
    else far = Math.min(far, -from / slope);
  }
  return near <= far ? [near, far] : null;
}

/** A stretch this short that is partly on the plate counts as plate. */
const SHORT_MM = 0.2;
/** A ray along an axis covers no area, and an outline is judged that much inside of a rectangle. */
const RAY_MM = 2 * BOUNDARY_EPS;

/** Finds the part of the plate that a ray meets, at an open pocket too. `cut` takes one side of the plate away. */
export function platePicker(
  bodies: readonly PlateBody[],
  params: ResolvedBaseplateParams
): (ray: PlateRay, cut: Bound | null) => PlatePartKey | null {
  const footprint = plateFootprint(bodyParamsForDetach(params));

  return ({ origin, direction }, cut) => {
    const at = (distance: number): Corner => [
      origin.x + direction.x * distance,
      origin.y + direction.y * distance,
      origin.z + direction.z * distance,
    ];
    const meets = (body: PlateBody, near: number, far: number): number | null => {
      const { apart } = body;
      const [[ax, ay], [bx, by]] = [at(near), at(far)];
      const has = footprint(
        Math.min(ax, bx) - apart.x - RAY_MM,
        Math.min(ay, by) - apart.y - RAY_MM,
        Math.max(ax, bx) - apart.x + RAY_MM,
        Math.max(ay, by) - apart.y + RAY_MM
      );
      if (has === 'outside') return null;
      if (has === 'inside' || far - near < SHORT_MM) return near;
      const middle = (near + far) / 2;
      return meets(body, near, middle) ?? meets(body, middle, far);
    };

    let best: { readonly key: PlatePartKey; readonly distance: number } | null = null;
    for (const body of bodies) {
      const span = within({ origin, direction }, cut ? [...body.box, cut] : body.box);
      if (!span) continue;
      const distance = body.isRail ? span[0] : meets(body, ...span);
      if (distance === null || (best && distance >= best.distance)) continue;
      const spot = at(distance);
      const zone = body.zones.find(({ bounds }) => inside(bounds, spot));
      if (zone) best = { key: zone.key, distance };
    }
    return best?.key ?? null;
  };
}

function inFrame([nx, ny, nz, d]: Bound, { x, y, turned }: Placed): Bound {
  const sign = turned ? -1 : 1;
  return [sign * nx, sign * ny, nz, d + nx * x + ny * y];
}

function clipLinesInto(out: number[], lines: Float32Array, bounds: Piece): void {
  for (let i = 0; i + 5 < lines.length; i += 6) {
    const from: Corner = [lines[i], lines[i + 1], lines[i + 2]];
    const step: Corner = [lines[i + 3] - from[0], lines[i + 4] - from[1], lines[i + 5] - from[2]];
    const span = within(
      {
        origin: { x: from[0], y: from[1], z: from[2] },
        direction: { x: step[0], y: step[1], z: step[2] },
      },
      bounds
    );
    if (!span || span[0] >= 1) continue;
    for (const t of [span[0], Math.min(1, span[1])]) {
      out.push(from[0] + step[0] * t, from[1] + step[1] * t, from[2] + step[2] * t);
    }
  }
}

export interface PartShape {
  /** Three corners a triangle, nine numbers each. */
  readonly surface: Float32Array;
  /** Pairs of points. */
  readonly edges: Float32Array;
}

/** Of a plate in pieces, the grid is all cells of all pieces. */
const shapeOn = ({ zones }: PlateBody, part: PlatePartKey): readonly Piece[] =>
  zones.flatMap(({ key, shape, bounds }) => {
    if (key === part) return [shape];
    return part === 'grid' && isPiece(key) ? [bounds] : [];
  });

export function plateShape(
  bodies: readonly PlateBody[],
  parts: readonly PlatePartKey[],
  cut: Bound | null = null
): PartShape {
  const surface: number[] = [];
  const edges: number[] = [];
  for (const body of bodies) {
    const { mesh, at } = body;
    const shapes = parts
      .flatMap((part) => shapeOn(body, part))
      .map((shape) => [...shape, ...(cut ? [cut] : [])].map((bound) => inFrame(bound, at)));
    if (shapes.length === 0) continue;
    const starts = [surface.length, edges.length] as const;
    clipInto(surface, mesh, shapes);
    for (const shape of shapes) {
      if (mesh.edgeVertices) clipLinesInto(edges, mesh.edgeVertices, shape);
    }
    const sign = at.turned ? -1 : 1;
    [surface, edges].forEach((points, which) => {
      for (let i = starts[which]; i < points.length; i += 3) {
        points[i] = at.x + sign * points[i];
        points[i + 1] = at.y + sign * points[i + 1];
      }
    });
  }
  return { surface: Float32Array.from(surface), edges: Float32Array.from(edges) };
}
