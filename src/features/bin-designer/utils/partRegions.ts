/**
 * The parts of a bin that have settings of their own, each as the space it takes
 * up. One list decides what a click lands on and what lights up for it.
 *
 * Faces carry a tag for some features only: a full-height divider is what is left
 * between carved compartments, and a draft has no tags at all. So each part has a
 * place, worked out from the design, and a part with tagged faces has one for them.
 */

import { plateThicknessMm } from '@/features/bin-designer/types/base';
import type { BinParams, HideablePart } from '@/features/bin-designer/types';
import { labelShelfKeepoutMm } from '@/shared/utils/lidInteriorRelief';
import { labelShelfCeilingMm, resolveLabelShelfTopMm } from '@/shared/constants/labelPlates';
import {
  cutoutColorTag,
  cutoutUnitKey,
  enumerateCutoutColorUnits,
} from '@/shared/generation/cutoutColorUnits';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { CompartmentConfig, WallSide } from '@/shared/types/bin';
import { FeatureTag } from '@/shared/types/generation';
import { binDimensions, collarHeightMm, cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  compartmentInterior,
  compartmentsBakeIntoShell,
  dividerConstruction,
  dividersRiseIntoLip,
} from '@/shared/utils/compartmentCavities';
import { hasSolidBody, planCutoutSocketsForParams } from '@/shared/utils/cutoutLabelSocketPlan';
import type { DividerRun } from '@/shared/utils/dividerRuns';
import { dividerJogs, dividerRuns } from '@/shared/utils/dividerRuns';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { getSlotFreeWalls, isSlottedBody } from '@/shared/utils/slotFreeWalls';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import {
  cutoutOpens,
  MIN_LOWERING_MM,
  resolveCutoutDrop,
  wallCutterDepthMm,
} from '@/shared/utils/wallCutoutPosition';
import { activePullTab } from '@/shared/utils/pullTabPlan';
import type { Place } from '@/shared/components/preview/parts/clippedSurface';
import { looseParts } from './looseParts';
import type { BinSide, Rect, Storey } from './partGround';
import {
  above,
  below,
  dividerPiece,
  EDGE_MM,
  jogPiece,
  labelSlotGround,
  maskedGround,
  moved,
  openingsOf,
  roomWithin,
  SIDES,
  storeysOf,
  turned,
  wallPlace,
  wallsOf,
} from './partGround';

type PartName =
  | {
      readonly kind: 'labelTab' | 'labelSlot' | 'scoop' | 'pullTab' | 'handle';
    }
  /** A cutout that was drawn, or those that a group makes one. `ids` has no hidden ones. */
  | { readonly kind: 'cutout'; readonly ids: readonly string[] }
  /** `side` is null where the walls of a custom shape have no sides. */
  | { readonly kind: 'wallCutout'; readonly side: WallSide | null }
  | { readonly kind: 'lip' | 'base' | 'body' | 'inside' }
  /** Has a mesh of its own, so it has no place in that of the bin. */
  | { readonly kind: HideablePart }
  | { readonly kind: 'divider'; readonly between: readonly [number, number] }
  | { readonly kind: 'wall'; readonly side: BinSide }
  | { readonly kind: 'compartment'; readonly id: number };

export type BinPart = PartName & {
  /** Names the part for as long as the design has it. */
  readonly key: string;
  /** Empty where its place alone does not tell it from the parts around it. */
  readonly place: Place;
  /** Its place where faces have no tags, if some of `place` then belongs to the lip. */
  readonly untagged?: Place;
  /** Its own faces by their tag, and where a face with that tag belongs to it. */
  readonly tagged?: ReadonlyMap<number, Place>;
};

const WALL_SIDES: readonly WallSide[] = [...SIDES, 'interior'];

const inset = ({ x0, x1, y0, y1 }: Rect, by: number): Rect => ({
  x0: x0 + by,
  x1: x1 - by,
  y0: y0 + by,
  y1: y1 - by,
});

/** The solid beside the walls of a label socket is its own by this much. */
const SOCKET_ROOM_MM = 0.2;
/** The solid under a clicked face is looked up this far below it. */
const INTO_SOLID_MM = 0.02;

const dividerKey = ({ axis, boundary, start }: DividerRun): string =>
  `divider:${axis}:${boundary}:${start}`;
export const compartmentKey = (id: number): string => `compartment:${id}`;

/** Whether the same number or place means the same compartment or divider in both. */
export const isSameGrid = (
  a: Pick<CompartmentConfig, 'cols' | 'cells'>,
  b: Pick<CompartmentConfig, 'cols' | 'cells'>
): boolean => a.cols === b.cols && a.cells.join() === b.cells.join();

/** The cells without the grid lines that divide no compartments. */
function compartmentPlan({ cols, cells }: Pick<CompartmentConfig, 'cols' | 'cells'>): string {
  const rows = Array.from({ length: cells.length / cols }, (_, row) =>
    cells.slice(row * cols, (row + 1) * cols)
  );
  const isNew = (line: readonly number[], i: number, all: readonly (readonly number[])[]) =>
    i === 0 || line.join() !== all[i - 1].join();
  const columns = Array.from({ length: cols }, (_, col) => rows.map((row) => row[col]));
  const kept = columns.flatMap((line, i) => (isNew(line, i, columns) ? [i] : []));
  return rows
    .filter(isNew)
    .map((row) => kept.map((col) => row[col]).join())
    .join(';');
}

/** Whether both have the same compartments beside each other. A new size can need a finer grid. */
export const isSamePlan = (
  a: Pick<CompartmentConfig, 'cols' | 'cells'>,
  b: Pick<CompartmentConfig, 'cols' | 'cells'>
): boolean => compartmentPlan(a) === compartmentPlan(b);

export const isCompartmentKey = (key: string): boolean => key.startsWith('compartment:');

/** Whether the key names a part by where it is in the grid of compartments. */
export const isNamedByGrid = (key: string): boolean => /^(divider|compartment):/.test(key);

function compartmentsBeside(
  { axis, boundary, start }: DividerRun,
  { cols, cells }: CompartmentConfig
): readonly [number, number] {
  return axis === 'y'
    ? [cells[start * cols + boundary - 1], cells[start * cols + boundary]]
    : [cells[(boundary - 1) * cols + start], cells[boundary * cols + start]];
}

/** Whether it is built with dividers between its compartments. */
export function isDivided(params: BinParams): boolean {
  return (
    !hasSolidBody(params) && dividerConstruction(params, compartmentInterior(params)) !== 'none'
  );
}

function bodyParts(params: BinParams): readonly BinPart[] {
  // Its walls lean, so nothing worked out here would be where the mesh is.
  if (resolveSlant(params)) return [];
  const { floorZ, wallHeight } = binDimensions(params);
  const { innerW, innerD, offsetX, offsetY } = cutoutInterior(params);
  if (innerW <= 0 || innerD <= 0) return [];
  const { compartments, base, label, cellMask } = params;
  const overFloor = above(floorZ + EDGE_MM);
  const collar = collarHeightMm(params);
  const rim = floorZ + wallHeight + collar;
  const rect: Rect = {
    x0: offsetX - innerW / 2,
    x1: offsetX + innerW / 2,
    y0: offsetY - innerD / 2,
    y1: offsetY + innerD / 2,
  };
  const radius = Math.max(GRIDFINITY_SPEC.BOX_CORNER_RADIUS - params.wallThickness, 0);
  const masked = isPartialMask(cellMask);
  const pulled = activePullTab(params) !== null;
  const storeys = storeysOf(params, rect);
  const interior = compartmentInterior(params);
  const hollow = !hasSolidBody(params);
  const divided = isDivided(params);

  const parts: BinPart[] = [];
  const addTagged = (
    kind: 'labelTab' | 'labelSlot' | 'scoop' | 'handle',
    tagged: readonly (readonly [number, Place])[]
  ): void => {
    parts.push({ kind, key: kind, place: [], tagged: new Map(tagged) });
  };
  // Tabs, slots and the sockets of a shadow board share a tag. A bin without room for tabs
  // can still have them turned on from before.
  const tabbed = label.enabled && hollow && !masked && !isSlottedBody(params);
  const slots = labelSlotGround(params, rect);
  if (slots) {
    const own = slots.own.map((piece) => [...piece, overFloor]);
    addTagged('labelSlot', [[FeatureTag.LABEL_TAB, own]]);
  }
  const besideSlots: Place = (slots?.rest ?? [[]]).map((piece) => [...piece, overFloor]);
  if (tabbed) {
    const { stackingLip } = base;
    const shelfTop = resolveLabelShelfTopMm(
      labelShelfCeilingMm(wallHeight, stackingLip),
      stackingLip,
      label,
      labelShelfKeepoutMm(params)
    );
    // Text can also lie on the floor, or stand on the walls.
    const onShelf = Object.values(wallsOf(rect)).map(turned);
    addTagged('labelTab', [
      [FeatureTag.LABEL_TAB, besideSlots],
      [FeatureTag.LABEL_SUPPORT, [[overFloor]]],
      [FeatureTag.TEXT, [[...onShelf, above(floorZ + shelfTop / 2)]]],
    ]);
  }
  if (params.scoop.enabled) addTagged('scoop', [[FeatureTag.SCOOP, [[overFloor]]]]);
  const { handles } = params;
  const free = isSlottedBody(params) ? getSlotFreeWalls(params) : null;
  const holds = (side: BinSide): boolean =>
    handles[side].enabled && !(side === 'back' && label.enabled) && free?.[side] !== false;
  const gripped = SIDES.some(holds) || (handles.interior && divided && !masked);
  if (handles.enabled && gripped) addTagged('handle', [[FeatureTag.HANDLE, [[overFloor]]]]);
  if (!hollow) {
    const { sockets } = planCutoutSocketsForParams(params, innerW, innerD, wallHeight);
    const shown = params.cutouts.filter(({ hidden }) => hidden !== true);
    enumerateCutoutColorUnits(params.cutouts).forEach(({ key }, ordinal) => {
      const ids = shown.filter((cutout) => cutoutUnitKey(cutout) === key).map(({ id }) => id);
      if (ids.length === 0) return;
      // All sockets share a tag, so each is told by where it is.
      const own = sockets.filter(({ cutoutId }) => ids.includes(cutoutId));
      const socketed = own.flatMap(({ box }) => {
        const { minX, maxX, minY, maxY } = box;
        const [x0, x1] = [minX + offsetX, maxX + offsetX];
        const [y0, y1] = [minY + offsetY, maxY + offsetY];
        const within = Object.values(wallsOf(inset({ x0, x1, y0, y1 }, -SOCKET_ROOM_MM)));
        return besideSlots.map((piece) => [...piece, ...within.map(turned)]);
      });
      const tagged = new Map<number, Place>([
        // Nothing else has the tag, and a cutout can go down through the floor.
        [cutoutColorTag(ordinal), [[]]],
        [FeatureTag.LABEL_TAB, socketed],
      ]);
      parts.push({ kind: 'cutout', key: `cutout:${key}`, ids, place: [], tagged });
    });
  }
  // The lip hangs over the inside, and the tops of the dividers end between its sides.
  const { LIP_HEIGHT, LIP_SMALL_TAPER, LIP_BIG_TAPER } = GRIDFINITY_SPEC;
  const [lipFrom, lipTo] = [rim - LIP_HEIGHT, rim + LIP_HEIGHT + EDGE_MM];
  const over = Math.max(0, LIP_SMALL_TAPER + LIP_BIG_TAPER - params.wallThickness);
  const lipInner = wallsOf(inset(rect, over));
  if (base.stackingLip) {
    const ring = masked ? [[]] : SIDES.flatMap((side) => wallPlace(lipInner, side, 0));
    parts.push({
      kind: 'lip',
      key: 'lip',
      place: ring.map((piece) => [...piece, above(lipFrom), below(lipTo)]),
      // Its notch ridges reach further in than the ring.
      tagged: new Map([[FeatureTag.LIP, [[overFloor]]]]),
    });
  }
  /** Under the lip and between its sides, and over it. */
  const besideLip: Place = [
    [below(lipFrom)],
    ...(masked ? [] : [[above(lipFrom), below(lipTo), ...Object.values(lipInner).map(turned)]]),
    [above(lipTo)],
  ];
  const placed = (place: Place): Pick<BinPart, 'place' | 'untagged'> =>
    base.stackingLip
      ? { place, untagged: place.flatMap((own) => besideLip.map((free) => [...own, ...free])) }
      : { place };
  // Its face runs on into the wall or the divider that it stands on.
  if (pulled) {
    parts.push({ kind: 'pullTab', key: 'pullTab', ...placed([[above(rim + EDGE_MM)]]) });
  }

  const roof = pulled ? [below(rim + EDGE_MM)] : [];
  const eachStorey = (within: (storey: Storey) => Place): Place =>
    storeys.flatMap((storey) =>
      within(storey).map((piece) => [...piece, ...storey.span, ...roof, overFloor])
    );
  const { gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const shaped = masked
    ? maskedGround(cellMask, rect, [gridUnitMm / 2, gridUnitMmY / 2], radius)
    : null;

  // Compartments cut from a solid block leave their dividers as high as the walls.
  const dividerHeight = compartmentsBakeIntoShell(params, interior)
    ? wallHeight
    : resolveCompartmentDividerHeight(
        compartments.dividerHeight,
        calculateDividerHeight({ height: 'auto' }, wallHeight, base.stackingLip),
        dividersRiseIntoLip(params, interior)
      );
  const dividerTop = floorZ + dividerHeight;

  const { walls: cutouts } = params;
  const addWallCutout = (side: WallSide | null, own: Place): void => {
    const key = side ? `wallCutout:${side}` : 'wallCutout';
    const tagged = new Map([[FeatureTag.WALL_CUTOUT, own]]);
    parts.push({ kind: 'wallCutout', side, key, place: [], tagged });
  };
  const wallRun = wallHeight - plateThicknessMm(params.wallThickness);
  const opens = (side: WallSide): boolean => {
    const span = side === 'left' || side === 'right' ? innerD : innerW;
    return cutouts[side].enabled && cutoutOpens(cutouts[side], span, wallRun);
  };
  const reachesDividers = (side: BinSide): boolean =>
    floorZ + wallHeight - resolveCutoutDrop(cutouts[side], wallRun) < dividerTop - MIN_LOWERING_MM;
  if (cutouts.enabled && masked) {
    if (WALL_SIDES.some(opens)) addWallCutout(null, [[overFloor]]);
  } else if (cutouts.enabled) {
    // The cutter goes on into the inside, and trims the ends of the dividers there.
    const reach = wallCutterDepthMm(params, base.stackingLip) / 2;
    const reached = wallsOf(inset(rect, reach));
    const cut = SIDES.filter(opens);
    for (const side of cut) addWallCutout(side, wallPlace(reached, side, 0, cut));
    // The openings of the walls carry on through the dividers, whatever size those have.
    const cutsDividers = cut.length > 0 ? cut.some(reachesDividers) : opens('interior');
    if (cutouts.interior.enabled && divided && cutsDividers) {
      addWallCutout('interior', [cut.map((side) => turned(reached[side]))]);
    }
  }

  let openings: ReadonlyMap<number, Place> | null = null;
  if (divided) {
    const { thickness } = compartments;
    const frame = { thickness, top: dividerTop, offsetX, offsetY, innerW, innerD };
    const runs = dividerRuns(compartments, innerW, innerD);
    const jogs = dividerJogs(compartments, innerW, innerD, runs);
    openings = openingsOf(compartments, runs, jogs, frame);
    for (const run of runs) {
      const own = [
        dividerPiece(run, frame),
        ...jogs.flatMap((jog) => {
          const piece = jogPiece(jog, run, frame);
          return piece ? [piece] : [];
        }),
      ];
      const place = eachStorey(({ walls }) => {
        const between = Object.values(walls).map((wall) => moved(turned(wall), EDGE_MM));
        return own.map((piece) => [...piece, ...between]);
      });
      const between = compartmentsBeside(run, compartments);
      parts.push({ kind: 'divider', between, key: dividerKey(run), ...placed(place) });
    }
  }
  if (!masked) {
    for (const side of SIDES) {
      const place = eachStorey(({ walls }) => wallPlace(walls, side, radius));
      parts.push({ kind: 'wall', side, key: `wall:${side}`, ...placed(place) });
    }
  }
  if (openings) {
    for (const [id, own] of openings) {
      const place = eachStorey(({ walls }) => {
        const room = roomWithin(walls, radius);
        return own.map((piece) => [...room, ...piece]);
      });
      parts.push({ kind: 'compartment', id, key: compartmentKey(id), ...placed(place) });
    }
  } else {
    const place = eachStorey(({ walls }) => shaped?.inside ?? [roomWithin(walls, radius)]);
    parts.push({ kind: 'inside', key: 'inside', ...placed(place) });
  }
  parts.push({ kind: 'base', key: 'base', place: [[turned(overFloor)]] });
  if (shaped) {
    parts.push({ kind: 'body', key: 'body', ...placed(eachStorey(() => shaped.walls)) });
  }
  return parts;
}

/** In the order in which they win a click. Empty for a slanted bin, which can have no loose parts. */
export const binParts = (params: BinParams): readonly BinPart[] => [
  ...bodyParts(params),
  ...looseParts(params).map((kind): BinPart => ({ kind, key: kind, place: [] })),
];

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const holds = (place: Place, { x, y, z }: Point): boolean =>
  place.some((piece) => piece.every(([nx, ny, nz, d]) => nx * x + ny * y + nz * z + d >= 0));

export const hasSocketAt = ({ tagged }: BinPart, at: Point): boolean =>
  holds(tagged?.get(FeatureTag.LABEL_TAB) ?? [], at);

/** Where a face with this tag belongs to the part. `faceTag` is null in a mesh without tags. */
export function placeFor(part: BinPart, faceTag: number | null, parts: readonly BinPart[]): Place {
  if (faceTag === null) return part.untagged ?? part.place;
  if (part.tagged) return part.tagged.get(faceTag) ?? [];
  // Text is printed on whatever carries it.
  if (faceTag === FeatureTag.TEXT) return part.place;
  return parts.some((other) => other.tagged?.has(faceTag)) ? [] : part.place;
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
  return parts.find((part) => holds(placeFor(part, tag, parts), inside)) ?? null;
}
