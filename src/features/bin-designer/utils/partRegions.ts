/**
 * The parts of a bin that have settings of their own, each as the space it takes
 * up. One list decides what a click lands on and what lights up for it.
 *
 * Faces carry a tag for some features only: a full-height divider is what is left
 * between carved compartments, and a draft has no tags at all. So each part has a
 * place, worked out from the design, and a tag only narrows it.
 */

import type { BinParams } from '@/features/bin-designer/types';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import { isRectangularCompartment } from '@/shared/utils/compartmentGrid';
import { cutoutOrdinalFromTag } from '@/shared/generation/cutoutColorUnits';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { FeatureTag } from '@/shared/types/generation';
import { binDimensions, collarHeightMm, cutoutInterior } from '@/shared/utils/binDimensions';
import { cavityOutline } from '@/shared/utils/cavityCorners';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import { dividedInterior, dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import type { ConvexRegion } from '@/shared/utils/convexRegion';
import type { DividerRun } from '@/shared/utils/dividerRuns';
import { dividerRuns, runSlope } from '@/shared/utils/dividerRuns';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/** Inside where `nx·x + ny·y + nz·z + d >= 0`, in mm in the frame of the bin's mesh. */
export type Bound = readonly [nx: number, ny: number, nz: number, d: number];

export type BinSide = 'front' | 'back' | 'left' | 'right';

type PartName =
  | { readonly kind: 'labelTab' | 'scoop' | 'pullTab' | 'handle' | 'wallCutout' | 'cutout' }
  | { readonly kind: 'lip' | 'base' | 'divider' | 'body' | 'inside' }
  | { readonly kind: 'wall'; readonly side: BinSide }
  | { readonly kind: 'compartment'; readonly id: number };

export type BinPart = PartName & {
  /** Names the part for as long as the design has it. */
  readonly key: string;
  /** Convex pieces, each within all of its bounds. */
  readonly pieces: readonly (readonly Bound[])[];
  /** The faces that belong to it, where the mesh says so. */
  readonly tags?: readonly number[];
  /** Its place alone does not tell it from the parts around it. */
  readonly needsTag?: boolean;
};

/** Surfaces that meet at a bound belong to one side of it by this much. */
const EDGE_MM = 0.05;
/** The solid under a clicked face is looked up this far below it. */
const INTO_SOLID_MM = 0.02;

const above = (z: number): Bound => [0, 0, 1, -z];
const below = (z: number): Bound => [0, 0, -1, z];

interface Rect {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const shrunk = ({ x0, x1, y0, y1 }: Rect, by: number): Rect => ({
  x0: x0 + by,
  x1: x1 - by,
  y0: y0 + by,
  y1: y1 - by,
});

/** The ground between a wall's inner face and the outside, mitred at the corners. */
function wallBounds({ x0, x1, y0, y1 }: Rect): Record<BinSide, readonly Bound[]> {
  const front: Bound = [0, -1, 0, y0 + EDGE_MM];
  const back: Bound = [0, 1, 0, -y1 + EDGE_MM];
  const left: Bound = [-1, 0, 0, x0 + EDGE_MM];
  const right: Bound = [1, 0, 0, -x1 + EDGE_MM];
  /** Further beyond `a` than beyond `b`. */
  const more = (a: Bound, b: Bound): Bound => [a[0] - b[0], a[1] - b[1], 0, a[3] - b[3]];
  return {
    front: [front, more(front, left), more(front, right)],
    back: [back, more(back, left), more(back, right)],
    left: [left, more(left, front), more(left, back)],
    right: [right, more(right, front), more(right, back)],
  };
}

/** Upright bounds round an outline that runs counter-clockwise, drawn in by `inset`. */
function outlineBounds(outline: ConvexRegion, dx: number, dy: number, inset: number): Bound[] {
  return outline.map(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    const length = Math.hypot(bx - ax, by - ay);
    const nx = (ay - by) / length;
    const ny = (bx - ax) / length;
    return [nx, ny, 0, -(nx * (ax + dx) + ny * (ay + dy)) - inset];
  });
}

const turned = ([nx, ny, nz, d]: Bound): Bound => [-nx, -ny, -nz, -d];

/**
 * What a rounded corner takes from the inside, up to the chord of its arc: the
 * two walls that share it, and the ground beyond the chord.
 */
function roundedCorners(
  { x0, x1, y0, y1 }: Rect,
  radius: number
): readonly { readonly sides: readonly [BinSide, BinSide]; readonly beyond: Bound }[] {
  if (radius <= 0) return [];
  const reach = radius + EDGE_MM;
  return [
    { sides: ['front', 'left'], beyond: [-1, -1, 0, x0 + y0 + reach] },
    { sides: ['front', 'right'], beyond: [1, -1, 0, -x1 + y0 + reach] },
    { sides: ['back', 'left'], beyond: [-1, 1, 0, x0 - y1 + reach] },
    { sides: ['back', 'right'], beyond: [1, 1, 0, -x1 - y1 + reach] },
  ];
}

const rectOutline = ({ x0, x1, y0, y1 }: Rect): ConvexRegion => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** An L, S or U takes one opening for each cell, so that each is convex. */
function openings(params: BinParams, interior: DividedInterior, id: number): ConvexRegion[] {
  const { compartments } = params;
  const corners = interior.cavities?.get(id);
  if (corners) return [cavityOutline(corners)];
  if (isRectangularCompartment(compartments, id)) {
    const cavity = compartmentCavityExact(compartments, id, interior);
    if (!cavity || cavity.width <= 0 || cavity.depth <= 0) return [];
    const { xMin: x0, xMax: x1, yMin: y0, yMax: y1 } = cavity;
    return [rectOutline({ x0, x1, y0, y1 })];
  }
  const { cols, rows, cells, thickness } = compartments;
  const { innerW, innerD } = interior;
  const at = (col: number, row: number): number | null =>
    col < 0 || col >= cols || row < 0 || row >= rows ? null : cells[row * cols + col];
  const gap = (col: number, row: number): number => {
    const beside = at(col, row);
    return beside === null || beside === id ? 0 : thickness / 2;
  };
  return cells.flatMap((cell, i) => {
    if (cell !== id) return [];
    const col = i % cols;
    const row = Math.floor(i / cols);
    return [
      rectOutline({
        x0: -innerW / 2 + (col * innerW) / cols + gap(col - 1, row),
        x1: -innerW / 2 + ((col + 1) * innerW) / cols - gap(col + 1, row),
        y0: -innerD / 2 + (row * innerD) / rows + gap(col, row - 1),
        y1: -innerD / 2 + ((row + 1) * innerD) / rows - gap(col, row + 1),
      }),
    ];
  });
}

interface DividerFrame {
  readonly thickness: number;
  readonly top: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly innerW: number;
  readonly innerD: number;
}

function dividerBounds(run: DividerRun, frame: DividerFrame): Bound[] {
  const { axis, line, from, to, offsetStart, rakeDeg } = run;
  const { thickness, top, offsetX, offsetY, innerW, innerD } = frame;
  const slope = runSlope(run);
  const lean = Math.tan((rakeDeg * Math.PI) / 180);
  // How far a point stands off the middle of the divider, square to it in plan.
  const square = Math.hypot(1, slope);
  const half = (thickness / 2) * Math.hypot(1, lean) + EDGE_MM;
  const [ox, oy] = axis === 'y' ? [offsetX, offsetY] : [offsetY, offsetX];
  const across = 1 / square;
  const along = -slope / square;
  const up = lean / square;
  const d = -across * (line + offsetStart + ox) - along * (from + oy) - up * top;
  const bound = (sign: 1 | -1): Bound => {
    const [a, b] = [sign * across, sign * along];
    return axis === 'y' ? [a, b, sign * up, sign * d + half] : [b, a, sign * up, sign * d + half];
  };
  // At a junction it reaches the far side of the divider it meets, so a corner is whole.
  const length = axis === 'y' ? innerD : innerW;
  const start = from <= -length / 2 + EDGE_MM ? from : from - thickness / 2;
  const end = to >= length / 2 - EDGE_MM ? to : to + thickness / 2;
  const ends: Bound[] =
    axis === 'y'
      ? [
          [0, 1, 0, -(start + oy)],
          [0, -1, 0, end + oy],
        ]
      : [
          [1, 0, 0, -(start + oy)],
          [-1, 0, 0, end + oy],
        ];
  return [bound(1), bound(-1), ...ends];
}

const dividerKey = ({ axis, boundary, start }: DividerRun): string =>
  `divider:${axis}:${boundary}:${start}`;

/** In the order in which they win a click. Empty for a slanted bin. */
export function binParts(params: BinParams): readonly BinPart[] {
  // Its walls lean, so nothing worked out here would be where the mesh is.
  if (resolveSlant(params)) return [];
  const { floorZ, wallHeight } = binDimensions(params);
  const { innerW, innerD, offsetX, offsetY } = cutoutInterior(params);
  if (innerW <= 0 || innerD <= 0) return [];
  const interior = dividedInterior(params);
  const { compartments, base } = params;
  const bottom = floorZ + EDGE_MM;
  const rim = floorZ + wallHeight + collarHeightMm(params);
  const rect: Rect = {
    x0: offsetX - innerW / 2,
    x1: offsetX + innerW / 2,
    y0: offsetY - innerD / 2,
    y1: offsetY + innerD / 2,
  };
  const inPlan = outlineBounds(rectOutline(rect), 0, 0, 0);
  const walls = wallBounds(rect);
  const corners = roundedCorners(rect, GRIDFINITY_SPEC.BOX_CORNER_RADIUS - params.wallThickness);
  const masked = isPartialMask(params.cellMask);
  const ids = [...new Set(compartments.cells)];
  const divided = ids.length > 1;

  const parts: BinPart[] = [];
  if (params.label.enabled) {
    parts.push({
      kind: 'labelTab',
      key: 'labelTab',
      pieces: [[...inPlan, above(floorZ + wallHeight / 2)]],
      tags: [FeatureTag.LABEL_TAB, FeatureTag.LABEL_SUPPORT, FeatureTag.TEXT],
      needsTag: true,
    });
  }
  if (params.scoop.enabled) {
    const pieces = [[...inPlan, above(bottom)]];
    parts.push({ kind: 'scoop', key: 'scoop', pieces, tags: [FeatureTag.SCOOP], needsTag: true });
  }
  const tagged = (kind: 'handle' | 'wallCutout' | 'cutout', tag: number): BinPart => ({
    kind,
    key: kind,
    pieces: [[above(bottom)]],
    tags: [tag],
    needsTag: true,
  });
  if (params.handles.enabled) parts.push(tagged('handle', FeatureTag.HANDLE));
  if (params.walls.enabled) parts.push(tagged('wallCutout', FeatureTag.WALL_CUTOUT));
  if (params.cutouts.length > 0) parts.push(tagged('cutout', FeatureTag.CUTOUT));
  if (base.stackingLip) {
    // It hangs over the inside, and the tops of the dividers end between its sides.
    const { LIP_HEIGHT, LIP_SMALL_TAPER, LIP_BIG_TAPER } = GRIDFINITY_SPEC;
    const over = Math.max(0, LIP_SMALL_TAPER + LIP_BIG_TAPER - params.wallThickness);
    const ring = masked ? [[]] : Object.values(wallBounds(shrunk(rect, over)));
    const pieces = ring.map((bounds) => [...bounds, above(rim - LIP_HEIGHT)]);
    parts.push({ kind: 'lip', key: 'lip', pieces, tags: [FeatureTag.LIP] });
  }
  // Its face runs on into the wall or the divider that it stands on.
  if (params.pullTab?.enabled) {
    parts.push({ kind: 'pullTab', key: 'pullTab', pieces: [[above(rim + EDGE_MM)]] });
  }

  if (divided) {
    const top =
      floorZ +
      resolveCompartmentDividerHeight(
        compartments.dividerHeight,
        calculateDividerHeight({ height: 'auto' }, wallHeight, base.stackingLip),
        dividersRiseIntoLip(params, interior)
      );
    const { thickness } = compartments;
    const frame = { thickness, top, offsetX, offsetY, innerW, innerD };
    for (const run of dividerRuns(compartments, innerW, innerD)) {
      const pieces = [[...dividerBounds(run, frame), above(bottom)]];
      parts.push({ kind: 'divider', key: dividerKey(run), pieces });
    }
  }
  if (!masked) {
    for (const side of ['front', 'back', 'left', 'right'] as const) {
      const [face, ...mitres] = walls[side];
      const own = corners.filter(({ sides }) => sides.includes(side));
      const pieces = [walls[side], ...own.map(({ beyond }) => [beyond, turned(face), ...mitres])];
      parts.push({
        kind: 'wall',
        side,
        key: `wall:${side}`,
        pieces: pieces.map((bounds) => [...bounds, above(bottom)]),
      });
    }
  }
  for (const id of ids) {
    const pieces = openings(params, interior, id).map((outline) => [
      ...outlineBounds(outline, offsetX, offsetY, INTO_SOLID_MM / 2),
      ...(masked ? [] : corners.map(({ beyond }) => turned(beyond))),
      above(bottom),
    ]);
    if (pieces.length === 0) continue;
    parts.push(
      divided
        ? { kind: 'compartment', id, key: `compartment:${id}`, pieces }
        : { kind: 'inside', key: 'inside', pieces }
    );
  }
  parts.push({ kind: 'base', key: 'base', pieces: [[below(bottom)]] });
  if (masked) parts.push({ kind: 'body', key: 'body', pieces: [[above(bottom)]] });
  return parts;
}

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const holds = ({ pieces }: BinPart, { x, y, z }: Point): boolean =>
  pieces.some((bounds) => bounds.every(([nx, ny, nz, d]) => nx * x + ny * y + nz * z + d >= 0));

/** `faceTag` is null in a mesh without tags. */
export function takesTag(
  part: BinPart,
  faceTag: number | null,
  parts: readonly BinPart[]
): boolean {
  if (faceTag === null) return part.needsTag !== true;
  // Each pocket has a tag of its own, for its color.
  const tag = cutoutOrdinalFromTag(faceTag) === null ? faceTag : FeatureTag.CUTOUT;
  if (part.tags) return part.tags.includes(tag);
  // Text is printed on whatever carries it.
  if (tag === FeatureTag.TEXT) return true;
  return !parts.some((other) => other.tags?.includes(tag));
}

/** `normal` points out of the solid. */
export function partAt(
  parts: readonly BinPart[],
  hit: { readonly point: Point; readonly normal: Point },
  tag: number | null
): BinPart | null {
  const { point, normal } = hit;
  const inside = {
    x: point.x - normal.x * INTO_SOLID_MM,
    y: point.y - normal.y * INTO_SOLID_MM,
    z: point.z - normal.z * INTO_SOLID_MM,
  };
  return parts.find((part) => takesTag(part, tag, parts) && holds(part, inside)) ?? null;
}
