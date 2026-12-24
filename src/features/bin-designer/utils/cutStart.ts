import type { BinParams } from '@/features/bin-designer/types';
import type { CutStart } from '@/shared/components/preview/cutView/cutPlacement';
import { filledSocketCells, resolveSocketCellPlan } from '@/shared/generation/socketCellPlan';
import { expandInteriorForOverhang } from '@/shared/utils/binDimensions';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import {
  buildOverrideLookup,
  dividerFootDrift,
  findPairAwareRuns,
  overrideKey,
} from '@/shared/utils/dividerOverrides';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';

/** A cut nearer to a divider than this runs along it and shows a slab. */
const DIVIDER_REACH_MM = 3;

/** The stretch that a divider takes up across the cut; an angled or leaning one takes more than a line. */
interface WallSpan {
  readonly from: number;
  readonly to: number;
}

function dividerHeight(params: BinParams): number {
  const interior = labelTabInteriorDims(params);
  if (!interior) return 0;
  return resolveCompartmentDividerHeight(
    params.compartments.dividerHeight,
    interior.interiorHeight,
    dividersRiseIntoLip(params, interior)
  );
}

function wallSpans(params: BinParams, axis: 'x' | 'y', inside: WallSpan): WallSpan[] {
  const { cols, rows, cells, dividerOverrides } = params.compartments;
  const heightMm = dividerHeight(params);
  const slant = resolveSlant(params);
  const lean = slant?.axis === axis ? slant.k * slant.sign * heightMm : 0;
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
      const at = inside.from + (line * (inside.to - inside.from)) / parts;
      const top = [at + (shift?.offsetStart ?? 0), at + (shift?.offsetEnd ?? 0)];
      const drift = dividerFootDrift(shift, heightMm);
      const edges = top.flatMap((mm) => [mm + lean, mm + drift]);
      return { from: Math.min(...edges), to: Math.max(...edges) };
    })
  );
}

/** The middle of each pocket wider than `leastMm`. */
function pocketCenters(walls: readonly WallSpan[], inside: WallSpan, leastMm: number): number[] {
  const centers: number[] = [];
  let open = inside.from;
  const end: WallSpan = { from: inside.to, to: inside.to };
  for (const { from, to } of [...walls].sort((a, b) => a.from - b.from).concat(end)) {
    if (from - open > leastMm) centers.push((open + from) / 2);
    open = Math.max(open, to);
  }
  return centers;
}

function startAlong(
  lengthMm: number,
  inside: WallSpan,
  feet: readonly number[],
  walls: readonly WallSpan[],
  prefer: 'near' | 'far'
): number {
  const middle = lengthMm / 2;
  const clearOfDividers = (mm: number): boolean =>
    walls.every(({ from, to }) => mm < from - DIVIDER_REACH_MM || mm > to + DIVIDER_REACH_MM);
  const nearestToMiddle = (a: number, b: number): number =>
    Math.abs(a - middle) - Math.abs(b - middle) || (prefer === 'near' ? a - b : b - a);
  const nearest = (places: number[]): number | undefined => places.sort(nearestToMiddle).at(0);
  const pocketOver = (leastMm: number): number | undefined =>
    nearest(pocketCenters(walls, inside, leastMm));
  return (
    nearest(feet.filter(clearOfDividers)) ??
    pocketOver(2 * DIVIDER_REACH_MM) ??
    pocketOver(0) ??
    middle
  );
}

/** The middle of each foot under the bin, from its front left corner. */
function footCenters(params: BinParams): { readonly x: number[]; readonly y: number[] } {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm, base, cellMask } = params;
  const { halfSockets, footLatticeX, footLatticeY } = base;
  const feet = filledSocketCells(
    width,
    depth,
    cellMask,
    { x: gridUnitMm, y: gridUnitMmY },
    resolveSocketCellPlan(halfSockets, footLatticeX, footLatticeY, cellMask, width, depth),
    { x: params.fractionalEdgeX, y: params.fractionalEdgeY }
  );
  return {
    x: feet.map((foot) => foot.centerX + (width * gridUnitMm) / 2),
    y: feet.map((foot) => foot.centerY + (depth * gridUnitMmY) / 2),
  };
}

/**
 * Where a bin's cut starts: through the middle of a foot and of the pockets
 * above it, as near to the bin's own middle as that allows. Of two equal
 * places it takes the one that leaves more of the bin.
 */
export function cutStart(params: BinParams): CutStart {
  const { width, depth, gridUnitMm, gridUnitMmY = gridUnitMm } = params;
  const widthMm = width * gridUnitMm;
  const depthMm = depth * gridUnitMmY;
  const feet = footCenters(params);
  const inside = expandInteriorForOverhang(widthMm, depthMm, params.overhang, params.cellMask);
  const span = (lengthMm: number, insideMm: number, shiftMm: number): WallSpan => {
    const from = (lengthMm - insideMm) / 2 + shiftMm;
    return { from, to: from + insideMm };
  };
  const across = span(widthMm, inside.innerW, inside.offsetX);
  const along = span(depthMm, inside.innerD, inside.offsetY);
  return {
    x: startAlong(widthMm, across, feet.x, wallSpans(params, 'x', across), 'far'),
    y: startAlong(depthMm, along, feet.y, wallSpans(params, 'y', along), 'near'),
  };
}
