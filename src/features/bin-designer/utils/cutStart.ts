import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import type { CutStart } from '@/shared/components/preview/cutView/cutPlacement';
import {
  buildOverrideLookup,
  findPairAwareRuns,
  overrideKey,
} from '@/shared/utils/dividerOverrides';

/** A cut nearer to a divider than this runs along it and shows a slab. */
const DIVIDER_REACH_MM = 3;

/** The stretch that a divider takes up across the cut; an angled one takes more than a line. */
interface WallSpan {
  readonly from: number;
  readonly to: number;
}

function wallSpans(config: CompartmentConfig, axis: 'x' | 'y', lengthMm: number): WallSpan[] {
  const { cols, rows, cells, dividerOverrides } = config;
  const moved = buildOverrideLookup(dividerOverrides);
  const [parts, along] = axis === 'x' ? [cols, rows] : [rows, cols];
  const cellAt = (part: number, i: number): number =>
    axis === 'x' ? cells[i * cols + part] : cells[part * cols + i];
  return Array.from({ length: parts - 1 }, (_, i) => i + 1).flatMap((line) =>
    findPairAwareRuns(along, (i) => {
      const [before, after] = [cellAt(line - 1, i), cellAt(line, i)];
      return before === after ? null : overrideKey(before, after);
    }).map(({ pairKey }) => {
      const shift = moved.get(pairKey);
      const at = (line * lengthMm) / parts;
      const ends = [at + (shift?.offsetStart ?? 0), at + (shift?.offsetEnd ?? 0)];
      return { from: Math.min(...ends), to: Math.max(...ends) };
    })
  );
}

/** The middle of each pocket wider than `leastMm`. */
function pocketCenters(walls: readonly WallSpan[], lengthMm: number, leastMm: number): number[] {
  const centers: number[] = [];
  let open = 0;
  const end: WallSpan = { from: lengthMm, to: lengthMm };
  for (const { from, to } of [...walls].sort((a, b) => a.from - b.from).concat(end)) {
    if (from - open > leastMm) centers.push((open + from) / 2);
    open = Math.max(open, to);
  }
  return centers;
}

function startAlong(
  lengthMm: number,
  unitMm: number,
  walls: readonly WallSpan[],
  prefer: 'near' | 'far'
): number {
  const middle = lengthMm / 2;
  const clearOfDividers = (mm: number): boolean =>
    walls.every(({ from, to }) => mm < from - DIVIDER_REACH_MM || mm > to + DIVIDER_REACH_MM);
  const feet = Array.from({ length: Math.floor(lengthMm / unitMm) }, (_, i) => (i + 0.5) * unitMm);
  const nearestToMiddle = (a: number, b: number): number =>
    Math.abs(a - middle) - Math.abs(b - middle) || (prefer === 'near' ? a - b : b - a);
  const nearest = (places: number[]): number | undefined => places.sort(nearestToMiddle).at(0);
  const pocketOver = (leastMm: number): number | undefined =>
    nearest(pocketCenters(walls, lengthMm, leastMm));
  return (
    nearest(feet.filter(clearOfDividers)) ??
    pocketOver(2 * DIVIDER_REACH_MM) ??
    pocketOver(0) ??
    middle
  );
}

/**
 * Where a bin's cut starts: through the middle of a foot and of the pockets
 * above it, as near to the bin's own middle as that allows. Of two equal
 * places it takes the one that leaves more of the bin.
 */
export function cutStart({
  width,
  depth,
  gridUnitMm,
  gridUnitMmY = gridUnitMm,
  compartments,
}: Pick<BinParams, 'width' | 'depth' | 'gridUnitMm' | 'gridUnitMmY' | 'compartments'>): CutStart {
  const widthMm = width * gridUnitMm;
  const depthMm = depth * gridUnitMmY;
  return {
    x: startAlong(widthMm, gridUnitMm, wallSpans(compartments, 'x', widthMm), 'far'),
    y: startAlong(depthMm, gridUnitMmY, wallSpans(compartments, 'y', depthMm), 'near'),
  };
}
