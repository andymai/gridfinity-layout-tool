import { isFractional } from '@/core/constants';
import { isErr } from '@/core/result';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { BinParams } from '../types';
import { isEffectiveTile } from '../types/base';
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

const values = ({ from, to, step }: SizeRange): number[] => {
  const count = step > 0 && to >= from ? Math.floor((to - from) / step + 1e-6) + 1 : 1;
  // Heights land on 0.01 units, which a repeated sum would miss.
  return Array.from({ length: count }, (_, i) => Math.round((from + i * step) * 100) / 100);
};

export const footprintKey = (width: number, depth: number): string => `${width}x${depth}`;

export function sizeCount({ width, depth, height }: SizeRanges): number {
  return values(width).length * values(depth).length * values(height).length;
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
  bodyType: false,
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

/** Settings with no switch of their own. */
const USES: Partial<Record<SyncSettingId, (params: BinParams) => boolean>> = {
  footprint: (params) => isPartialMask(params.cellMask),
  colors: showsColors,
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

/** With whole feet, a half foot on both axes sits in one corner, and a turn moves it to the next one. */
const turnsItsFeet = ({ base }: BinParams, width: number, depth: number): boolean =>
  !base.halfSockets && isFractional(width) && isFractional(depth);

/** The design as the designer stores it after a change of its size. */
export const atSize = (
  params: BinParams,
  size: Pick<BinParams, 'width' | 'depth' | 'height'>
): BinParams => withStoreSyncs(paramsAfterSet(params, size));

/** Whether the size still holds the design: its custom shape, its pockets and its compartments. */
function canBuild(params: BinParams, design: BinParams, drawn: PocketReach): boolean {
  return (
    isPartialMask(params.cellMask) === isPartialMask(design.cellMask) &&
    !isErr(validateBinParams(params)) &&
    placedBuildProblem(params) === null &&
    !reachesFurther(pocketReach(params), drawn)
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
  const drawn = pocketReach(params);
  const sameTurned = looksSameTurned(params);
  const inSet = (width: number, depth: number): boolean =>
    widths.includes(width) && depths.includes(depth);
  const sizes: BinParams[] = [];
  let unbuildable = 0;
  const footprints = depths.flatMap((depth) =>
    widths.map((width): Footprint => {
      const key = footprintKey(width, depth);
      const turned =
        sameTurned && width > depth && inSet(depth, width) && !turnsItsFeet(params, width, depth);
      const built = heights
        .map((height) => atSize(params, { width, depth, height }))
        .filter((size) => canBuild(size, params, drawn));
      if (!turned) unbuildable += heights.length - built.length;
      if (built.length === 0) return { key, width, depth, turned, state: 'blocked' };
      const on = turned === flipped.has(key);
      if (on) sizes.push(...built);
      return { key, width, depth, turned, state: on ? 'on' : 'off' };
    })
  );
  return { widths, depths, heights, footprints, sizes, unbuildable };
}
