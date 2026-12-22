import { isFractional } from '@/core/constants';
import { isErr } from '@/core/result';
import type { TFunction } from '@/i18n';
import { isRaisedShapeKind } from '@/shared/types/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  cutoutDepthFrame,
  cutoutDepthMode,
  cutoutDropMm,
  maxPocketDepthMm,
} from '@/shared/utils/cutoutDepth';
import { splitBlockedReason, splitSides } from '@/shared/utils/cutoutSplit';
import { resolveLipNotches } from '@/shared/utils/lipNotchPlan';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import type { BinParams } from '../types';
import { hasMountingMagnets, isEffectiveTile, isScrewStyle } from '../types/base';
import { rectStraddlesTiltedDivider } from '../utils/compartments';
import { showsColors } from '../utils/multiColorDesign';
import { paramsAfterSet, withStoreSyncs } from '../utils/paramWrite';
import { brokenSettings } from '../utils/settingsSync';
import type { SyncContext } from '../utils/settingsSyncParts';
import { SYNC_SETTING_LIST } from '../utils/settingsSyncList';
import type { SyncSettingId } from '../utils/settingsSyncList';
import { pocketReach, reachesFurther } from '../utils/settingsSyncPockets';
import type { PocketReach } from '../utils/settingsSyncPockets';
import { placedBuildProblem, validateBinParams } from '../utils/validation';

export interface SizeRange {
  readonly from: number;
  readonly to: number;
  readonly step: number;
}

export interface SizeRanges {
  readonly width: SizeRange;
  readonly depth: SizeRange;
  readonly height: SizeRange;
}

export interface Footprint {
  /** Names the footprint in `flipped`. */
  readonly key: string;
  readonly width: number;
  readonly depth: number;
  readonly state: 'on' | 'off' | 'blocked';
  /** The same bin as another footprint of the set after a quarter turn, so it starts off. */
  readonly turned: boolean;
}

export interface SizeSet {
  readonly widths: readonly number[];
  readonly depths: readonly number[];
  readonly heights: readonly number[];
  /** Row by row: every width of the first depth, then of the next. */
  readonly footprints: readonly Footprint[];
  /** The design at each size that is on. */
  readonly sizes: readonly BinParams[];
  /** The sizes that the design cannot be built at, in the order of the footprints. */
  readonly unbuildable: readonly Unbuilt[];
}

/** `size` stands for a size past the designer's limits, or one that the designer refuses. */
export type UnbuiltReason = 'size' | 'room' | 'setting';

export interface Unbuilt {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly reason: UnbuiltReason;
}

/** Sizes land on 0.01 units, so a smaller step only repeats them. */
const STEP_MIN = 0.01;

const countOf = ({ from, to, step }: SizeRange): number =>
  Number.isFinite(from) && Number.isFinite(to) && step > 0 && to >= from
    ? Math.floor((to - from) / Math.max(step, STEP_MIN) + 1e-6) + 1
    : 1;

const values = (range: SizeRange): number[] => {
  const step = Math.max(range.step, STEP_MIN);
  // A repeated sum would miss the 0.01 units.
  const all = Array.from(
    { length: countOf(range) },
    (_, i) => Math.round((range.from + i * step) * 100) / 100
  );
  return [...new Set(all)];
};

export const footprintKey = (width: number, depth: number): string => `${width}x${depth}`;

/** Counts without the lists, so a caller can refuse a huge set before it plans one. */
export function sizeCount(params: BinParams, { width, depth, height }: SizeRanges): number {
  return countOf(width) * countOf(depth) * (isEffectiveTile(params.base) ? 1 : countOf(height));
}

/** Whether a quarter turn can show in the setting while a bin uses it. In doubt, yes: a spare bin beats a missing one. */
const SHOWS_TURN: Readonly<Record<SyncSettingId, boolean>> = {
  footprint: true,
  height: false,
  wallThickness: false,
  extraWallHeight: false,
  wallCutouts: true,
  handles: true,
  pullTab: true,
  slant: true,
  overhang: true,
  printFit: false,
  topRim: false,
  lid: true,
  interiorStyle: true,
  compartments: true,
  removableDividers: true,
  scoop: true,
  interiorFillet: false,
  labelTabs: true,
  labelSlots: true,
  slidingTray: true,
  cutouts: true,
  bodyType: true,
  magnets: false,
  screws: false,
  cornerHoles: false,
  halfSockets: false,
  footLattice: true,
  lightweight: false,
  detachableFeet: true,
  floorPattern: true,
  textStyle: false,
  words: true,
  wallPattern: true,
  colors: true,
};

/** A tray bottom with click rails on some sides only has other sides at 2x3 and at 3x2. */
const railsOnSomeSides = ({ base }: BinParams): boolean => {
  if (base.style !== 'lid' || base.trayBottom?.attachment !== 'clickRails') return false;
  const { front, back, left, right } = base.trayBottom.clickRails;
  return !(front === back && back === left && left === right);
};

/** Settings with no switch of their own, or a switch that does not decide the turn. */
const USES: Partial<Record<SyncSettingId, (params: BinParams) => boolean>> = {
  footprint: (params) => isPartialMask(params.cellMask),
  colors: showsColors,
  bodyType: railsOnSomeSides,
};

/** Whether the design has the same shape at 2x3 and at 3x2, after a quarter turn. */
export function looksSameTurned(params: BinParams): boolean {
  // The layout owns the grid units, so they are not in the settings list.
  const squareGrid = (params.gridUnitMmY ?? params.gridUnitMm) === params.gridUnitMm;
  return (
    squareGrid &&
    SYNC_SETTING_LIST.every(({ id, on }) => !SHOWS_TURN[id] || !(USES[id] ?? on)?.(params))
  );
}

/**
 * With a half unit on both axes, the half cell sits in one corner, and a turn moves it to the
 * next one. Half sockets put the feet on a half grid, but holes and lip notches stay on the whole one.
 */
const turnsItsFeet = (params: BinParams, width: number, depth: number): boolean => {
  if (!isFractional(width) || !isFractional(depth)) return false;
  const { base } = params;
  return (
    !base.halfSockets ||
    hasMountingMagnets(base) ||
    isScrewStyle(base.style) ||
    resolveLipNotches({ ...params, width, depth })
  );
};

const { DIMENSION_STEP, MAX_DIMENSION, MAX_HEIGHT } = DESIGNER_CONSTRAINTS;

/** Sizes that the designer refuses outright, checked before a custom shape is resized to them. */
const inLimits = ({ width, depth, height }: Pick<BinParams, 'width' | 'depth' | 'height'>) =>
  [width, depth].every((side) => side >= DIMENSION_STEP && side <= MAX_DIMENSION) &&
  height > 0 &&
  height <= MAX_HEIGHT;

/**
 * How deep the worker cuts each side of each pocket that the maker set a depth for, and how tall
 * it builds each post: a lower wall can cut either short. A pocket takes two entries and a post
 * one, so the lists of two sizes line up.
 */
function heldDepths(params: BinParams): number[] {
  const solid = params.style === 'solid';
  const room = maxPocketDepthMm(params);
  const { solidTopMm } = cutoutDepthFrame(params);
  const pockets = params.cutouts.flatMap((cutout) => {
    if (!solid || cutout.hidden === true || cutout.shape === 'text') return [0, 0];
    // An imprint can reach down to the bed, so only the fill surface caps it.
    if (cutout.shape === 'mesh') return [Math.min(cutout.cutDepth, solidTopMm), 0];
    const { split } = cutout;
    // A lean, a group, a through cut or a shape pauses a split, and the worker then cuts no side B.
    // Sides that reach one depth make one pocket, which still cuts side B to its own depth.
    const live =
      split !== undefined &&
      split.depthMode === undefined &&
      splitBlockedReason(cutout) === null &&
      typeof splitSides(cutout, split) !== 'string';
    return [
      cutoutDepthMode(cutout) === 'fixed'
        ? Math.min(cutoutDropMm(cutout, cutout.cutDepth), room)
        : 0,
      live ? Math.min(split.cutDepth, room) : 0,
    ];
  });
  const tallest = raisedShapeMaxHeightMm(params);
  const posts = (params.raisedShapes ?? []).map(({ hidden, shape, cutDepth }) =>
    params.style === 'standard' && hidden !== true && isRaisedShapeKind(shape)
      ? Math.min(cutDepth, tallest)
      : 0
  );
  return [...pockets, ...posts];
}

/** Whether the worker leaves out each insert, as it does one that a tilted divider crosses. */
function skipsInserts(params: BinParams): boolean[] {
  if ((params.compartments.dividerOverrides?.length ?? 0) === 0) {
    return params.inserts.map(() => false);
  }
  const { innerW, innerD } = cutoutInterior(params);
  return params.inserts.map(({ x, y, width, depth }) =>
    rectStraddlesTiltedDivider(params.compartments, innerW, innerD, {
      x: x - width / 2,
      y: y - depth / 2,
      width,
      depth,
    })
  );
}

const DEPTH_MM = 0.05;

/** The design as the designer stores it after a change of its size. */
export const atSize = (
  params: BinParams,
  size: Pick<BinParams, 'width' | 'depth' | 'height'>
): BinParams => withStoreSyncs(paramsAfterSet(params, size));

interface Drawn {
  readonly reach: PocketReach;
  readonly depths: readonly number[];
  readonly skipped: readonly boolean[];
  readonly broken: ReadonlySet<string>;
}

/** The planner reads only whether a setting has a reason, never its words. */
const keyOnly: TFunction = (key) => key;

/**
 * Why the size does not hold the design: its custom shape, its pockets, its compartments or a
 * setting that it builds. Null where it holds all of them.
 */
function unbuiltReason(
  params: BinParams,
  design: BinParams,
  drawn: Drawn,
  ctx: SyncContext
): UnbuiltReason | null {
  if (
    isPartialMask(params.cellMask) !== isPartialMask(design.cellMask) ||
    isErr(validateBinParams(params)) ||
    placedBuildProblem(params) !== null
  ) {
    return 'size';
  }
  if (
    reachesFurther(pocketReach(params), drawn.reach) ||
    heldDepths(params).some((depth, i) => depth < (drawn.depths[i] ?? 0) - DEPTH_MM) ||
    skipsInserts(params).some((skips, i) => skips && !drawn.skipped[i])
  ) {
    return 'room';
  }
  return brokenSettings(params, ctx).every((id) => drawn.broken.has(id)) ? null : 'setting';
}

/**
 * Every size in the ranges, less the ones that the maker turned off. `flipped` holds the footprints
 * they clicked. The nozzle sizes the label slots, as it does in the designer.
 */
export function planSizeSet(
  params: BinParams,
  ranges: SizeRanges,
  flipped: ReadonlySet<string>,
  nozzleSizeMm: number
): SizeSet {
  const widths = values(ranges.width);
  const depths = values(ranges.depth);
  // A base-only bin has no wall, so its height changes nothing.
  const heights = values(ranges.height).slice(0, isEffectiveTile(params.base) ? 1 : undefined);
  const ctx: SyncContext = { t: keyOnly, nozzleSizeMm };
  const drawn: Drawn = {
    reach: pocketReach(params),
    depths: heldDepths(params),
    skipped: skipsInserts(params),
    broken: new Set(brokenSettings(params, ctx)),
  };
  const sameTurned = looksSameTurned(params);
  const sized = (size: Pick<BinParams, 'width' | 'depth' | 'height'>): BinParams | Unbuilt => {
    if (!inLimits(size)) return { ...size, reason: 'size' };
    const at = atSize(params, size);
    const reason = unbuiltReason(at, params, drawn, ctx);
    return reason === null ? at : { ...size, reason };
  };
  const triedAt = new Map(
    depths.flatMap((depth) =>
      widths.map((width): [string, (BinParams | Unbuilt)[]] => [
        footprintKey(width, depth),
        heights.map((height) => sized({ width, depth, height })),
      ])
    )
  );
  const builtAt = (key: string): BinParams[] =>
    (triedAt.get(key) ?? []).filter((size): size is BinParams => !('reason' in size));
  // A footprint starts off only where its twin builds each height that it builds.
  const twinBuilds = (built: readonly BinParams[], width: number, depth: number): boolean => {
    const twin = builtAt(footprintKey(depth, width));
    return built.every(({ height }) => twin.some((t) => t.height === height));
  };
  const sizes: BinParams[] = [];
  const unbuildable: Unbuilt[] = [];
  const footprints = depths.flatMap((depth) =>
    widths.map((width): Footprint => {
      const key = footprintKey(width, depth);
      const built = builtAt(key);
      const turned =
        sameTurned &&
        triedAt.has(footprintKey(depth, width)) &&
        width > depth &&
        twinBuilds(built, width, depth) &&
        !turnsItsFeet(params, width, depth);
      if (!turned) {
        unbuildable.push(
          ...(triedAt.get(key) ?? []).filter((size): size is Unbuilt => 'reason' in size)
        );
      }
      if (built.length === 0) return { key, width, depth, turned, state: 'blocked' };
      const on = turned === flipped.has(key);
      if (on) sizes.push(...built);
      return { key, width, depth, turned, state: on ? 'on' : 'off' };
    })
  );
  return { widths, depths, heights, footprints, sizes, unbuildable };
}
