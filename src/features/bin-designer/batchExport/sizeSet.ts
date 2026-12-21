import { isFractional } from '@/core/constants';
import { isErr } from '@/core/result';
import { isPartialMask } from '@/shared/utils/cellMask';
import { cutoutDepthMode, maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { splitBlockedReason, splitSides } from '@/shared/utils/cutoutSplit';
import { resolveLipNotches } from '@/shared/utils/lipNotchPlan';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import type { BinParams } from '../types';
import { hasMountingMagnets, isEffectiveTile, isScrewStyle } from '../types/base';
import { showsColors } from '../utils/multiColorDesign';
import { paramsAfterSet, withStoreSyncs } from '../utils/paramWrite';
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
  /** The sizes that the design cannot be built at. */
  readonly unbuildable: number;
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
export function sizeCount({ width, depth, height }: SizeRanges): number {
  return countOf(width) * countOf(depth) * countOf(height);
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
 * The depth that the worker cuts for each side of each pocket of a fixed depth, which a lower
 * wall can cut short. Two entries a pocket, so the lists of two sizes line up.
 */
function fixedDepths(params: BinParams): number[] {
  if (params.style !== 'solid') return [];
  const room = maxPocketDepthMm(params);
  return params.cutouts.flatMap((cutout) => {
    if (cutout.hidden === true || cutout.shape === 'text' || cutout.shape === 'mesh') return [0, 0];
    const { split } = cutout;
    // A lean, a group, a through cut or a shape pauses a split, and the worker then cuts no side B.
    // Sides that reach one depth make one pocket, which still cuts side B to its own depth.
    const live =
      split !== undefined &&
      split.depthMode === undefined &&
      splitBlockedReason(cutout) === null &&
      typeof splitSides(cutout, split) !== 'string';
    return [
      cutoutDepthMode(cutout) === 'fixed' ? Math.min(cutout.cutDepth, room) : 0,
      live ? Math.min(split.cutDepth, room) : 0,
    ];
  });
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
}

/** Whether the size still holds the design: its custom shape, its pockets and its compartments. */
function canBuild(params: BinParams, design: BinParams, drawn: Drawn): boolean {
  return (
    isPartialMask(params.cellMask) === isPartialMask(design.cellMask) &&
    !isErr(validateBinParams(params)) &&
    placedBuildProblem(params) === null &&
    !reachesFurther(pocketReach(params), drawn.reach) &&
    fixedDepths(params).every((depth, i) => depth >= (drawn.depths[i] ?? 0) - DEPTH_MM)
  );
}

/** Every size in the ranges, less the ones that the maker turned off. `flipped` holds the footprints they clicked. */
export function planSizeSet(
  params: BinParams,
  ranges: SizeRanges,
  flipped: ReadonlySet<string>
): SizeSet {
  const widths = values(ranges.width);
  const depths = values(ranges.depth);
  // A base-only bin has no wall, so its height changes nothing.
  const heights = values(ranges.height).slice(0, isEffectiveTile(params.base) ? 1 : undefined);
  const drawn: Drawn = { reach: pocketReach(params), depths: fixedDepths(params) };
  const sameTurned = looksSameTurned(params);
  const builtAt = new Map(
    depths.flatMap((depth) =>
      widths.map((width): [string, BinParams[]] => [
        footprintKey(width, depth),
        heights.flatMap((height) => {
          const size = { width, depth, height };
          if (!inLimits(size)) return [];
          const sized = atSize(params, size);
          return canBuild(sized, params, drawn) ? [sized] : [];
        }),
      ])
    )
  );
  // A footprint starts off only where its twin builds each height that it builds.
  const twinBuilds = (built: readonly BinParams[], width: number, depth: number): boolean => {
    const twin = builtAt.get(footprintKey(depth, width));
    return twin !== undefined && built.every(({ height }) => twin.some((t) => t.height === height));
  };
  const sizes: BinParams[] = [];
  let unbuildable = 0;
  const footprints = depths.flatMap((depth) =>
    widths.map((width): Footprint => {
      const key = footprintKey(width, depth);
      const built = builtAt.get(key) ?? [];
      const turned =
        sameTurned &&
        width > depth &&
        twinBuilds(built, width, depth) &&
        !turnsItsFeet(params, width, depth);
      if (!turned) unbuildable += heights.length - built.length;
      if (built.length === 0) return { key, width, depth, turned, state: 'blocked' };
      const on = turned === flipped.has(key);
      if (on) sizes.push(...built);
      return { key, width, depth, turned, state: on ? 'on' : 'off' };
    })
  );
  return { widths, depths, heights, footprints, sizes, unbuildable };
}
