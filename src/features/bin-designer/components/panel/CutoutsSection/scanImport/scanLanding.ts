/**
 * Where a scan lands in the bin: its cutouts, the size the bin grows to first,
 * and whether they have the room they need. Pure, so the preview and the
 * commit read one plan.
 */

import { defaultEntryChamfer } from '@/features/bin-designer/types';
import type { BinParams, Cutout, CutoutTarget } from '@/features/bin-designer/types';
import { SCAN_CLEARANCE_MM } from '@/shared/scanReview/traceExport';
import { generateLayoutId, generateUUID } from '@/shared/utils/uuid';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { isPartialMask } from '@/shared/utils/cellMask';
import { autoArrangeCutouts } from '../autoArrange';
import { applyCutoutPreview, translateCutout } from '../cutoutHelpers';
import { getRotatedBounds, type Bounds } from '../geometryCore';
import { computeGrowToFit, type GrowTarget } from '../growBinToFit';
import { byDescendingArea } from '../importStackOrder';
import { centerOffBoardCutouts, getOffBoardCutoutIds, type CutoutBoard } from '../offBoardCutouts';
import { binBoard, maskNotches } from '../packIntoBin';
import { DEFAULT_CUT_DEPTH, specToCutout } from '../svgImport/specToCutout';
import type { ParsedCutoutSpec } from '../svgImport/types';
import { packGap } from '../packIntoBin';
import { prepareScanCutouts } from './scanOutline';

export interface ScanLanding {
  /** The cutouts where they land, in the frame of the floor after any growth. */
  readonly cutouts: readonly Cutout[];
  /** The size the bin grows to first, in grid units, or null to keep its size. */
  readonly size: GrowTarget | null;
  readonly board: CutoutBoard;
  /** Every cutout is on the floor and clear of the cutouts that were there before. */
  readonly fits: boolean;
}

interface LandingOptions {
  readonly cutDepth?: number;
  readonly grow: boolean;
  /** The cutouts the scan joins, which it must not land on. The bin's own when left out. */
  readonly beside?: readonly Cutout[];
  readonly halfGridMode: boolean;
}

/**
 * The fit a scanned outline starts with: a clearance and a self-centering
 * entry chamfer, both applied at generation time and open to the Fit controls.
 * The traced outline itself stays the tool's exact silhouette.
 */
export function withScanFit(cutout: Cutout, cutDepth: number): Cutout {
  if (cutout.shape !== 'path') return cutout;
  return {
    ...cutout,
    clearance: SCAN_CLEARANCE_MM,
    chamferWidth: defaultEntryChamfer(Math.min(cutout.width, cutout.depth), cutDepth),
  };
}

/**
 * The batch moved so its far corner is its size. A trace's frame can sit a
 * hair before the origin, which `computeGrowToFit` refuses to size; the batch
 * is centred on the board right after, so where it starts doesn't matter.
 */
function atOrigin(cutouts: readonly Cutout[]): Cutout[] {
  let minX = 0;
  let minY = 0;
  for (const cutout of cutouts) {
    const b = getRotatedBounds(cutout);
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
  }
  return cutouts.map((c) => translateCutout(c, -minX, -minY));
}

const MAX_GROWS = 4;

const boundsOf = (cutouts: readonly Cutout[]): Bounds[] =>
  cutouts.flatMap((cutout) => expandCutoutArray(cutout).map((one) => getRotatedBounds(one)));

/** Two pockets nearer than `gap` leave too little plastic between their cuts. */
const crowds = (a: Bounds, b: Bounds, gap: number): boolean =>
  a.minX < b.maxX + gap && a.maxX + gap > b.minX && a.minY < b.maxY + gap && a.maxY + gap > b.minY;

type Placed = Pick<ScanLanding, 'cutouts' | 'size' | 'board'>;

/**
 * The scan packed into the floor that `taken` leaves free, with the bin grown
 * until it fits, or null when it cannot fit. The packer fills rows as wide as
 * the floor, so it grows a bin in depth; `firstWidth` gives the first pass
 * another row width, and an endless one grows the bin in width.
 */
function besideTaken(
  params: BinParams,
  cutouts: readonly Cutout[],
  taken: readonly Bounds[],
  gap: number,
  firstWidth: number | null,
  { grow, halfGridMode }: Pick<LandingOptions, 'grow' | 'halfGridMode'>
): Placed | null {
  let size: GrowTarget | null = null;
  for (let attempt = 0; ; attempt++) {
    const sized: BinParams = size ? { ...params, ...size } : params;
    const board = binBoard(sized);
    const notches = isPartialMask(params.cellMask)
      ? maskNotches(params.cellMask, board.width, board.depth)
      : [];
    const placements = autoArrangeCutouts(cutouts, {
      binWidth: attempt === 0 && firstWidth !== null ? firstWidth : board.width,
      binDepth: board.depth,
      gap,
      keepOut: [...taken, ...notches],
    });
    const placed = cutouts.map((cutout) =>
      cutout.id in placements ? applyCutoutPreview(cutout, placements[cutout.id]) : cutout
    );
    const grown =
      grow && attempt < MAX_GROWS
        ? computeGrowToFit(sized, [...params.cutouts, ...placed], halfGridMode)
        : null;
    if (!grown) {
      const onFloor = getOffBoardCutoutIds(placed, board).size === 0;
      return onFloor ? { cutouts: placed, size, board } : null;
    }
    size = grown;
  }
}

export function planScanLanding(
  params: BinParams,
  specs: readonly ParsedCutoutSpec[],
  { cutDepth = DEFAULT_CUT_DEPTH, grow, halfGridMode, beside = params.cutouts }: LandingOptions
): ScanLanding {
  // Same stacking rule as the SVG path: a scan can trace an outer silhouette
  // around smaller detail.
  const traced = byDescendingArea(specs).map((spec) =>
    specToCutout(spec, { cutDepth, idFactory: generateUUID })
  );
  // Several tools from one photo arrive packed in rows the bin's width, since
  // each was turned in place, and in one arrange-only container, so the batch
  // moves as a block. A container leaves every cut as it was.
  const batch = traced.length > 1;
  const finish = (cutout: Cutout): Cutout => withScanFit(cutout, cutDepth);
  const hydrated = prepareScanCutouts(
    traced,
    batch ? { packWidth: binBoard(params).width, finish } : { finish }
  );
  const containerId = batch ? generateLayoutId() : null;
  const cutouts = containerId
    ? hydrated.map((c) => ({ ...c, parentGroups: [containerId] }))
    : hydrated;

  // Grown before placing, so the scan centers on the floor it will have.
  const size = grow
    ? computeGrowToFit(params, [...params.cutouts, ...atOrigin(cutouts)], halfGridMode)
    : null;
  const board = binBoard(size ? { ...params, ...size } : params);
  // Unlike an SVG, a scan has no layout to keep: its coordinates are the
  // outline's own frame, corner at the origin, which sits flush in the bin's
  // corner and a rounding hair past it. One scan moves to the middle as a
  // block; a scan the bin cannot hold stays put and keeps its warning.
  const moves = centerOffBoardCutouts(cutouts, board, new Set(cutouts.map((c) => c.id)));
  const landed = cutouts.map((cutout) => ({ ...cutout, ...moves.get(cutout.id) }));
  const onFloor = getOffBoardCutoutIds(landed, board).size === 0;

  const old = beside.filter((cutout) => cutout.hidden !== true);
  const taken = boundsOf(old);
  // An old pocket's own clearance and entry edge reach toward the scan too.
  const gap = packGap([...cutouts, ...old], board);
  const lands = boundsOf(landed);
  if (!taken.some((before) => lands.some((fresh) => crowds(before, fresh, gap)))) {
    return { cutouts: landed, size, board, fits: onFloor };
  }
  const area = (placed: Placed): number =>
    (placed.size?.width ?? params.width) * (placed.size?.depth ?? params.depth);
  const best = [null, Number.POSITIVE_INFINITY]
    .map((firstWidth) =>
      besideTaken(params, cutouts, taken, gap, firstWidth, { grow, halfGridMode })
    )
    .filter((placed) => placed !== null)
    .sort((a, b) => area(a) - area(b))
    .at(0);
  // With no free floor and no way to grow, the scan lands in the middle, as it does in an empty bin.
  return best ? { ...best, fits: true } : { cutouts: landed, size, board, fits: false };
}

const NONE: readonly Cutout[] = [];

/** The cutouts a scan joins: the lid plate's for a lid, else the bin's. */
export function landingNeighbours(params: BinParams, target: CutoutTarget): readonly Cutout[] {
  if (target === 'raised') return params.raisedShapes ?? NONE;
  return target === 'lid' ? (params.lid.cutouts ?? NONE) : params.cutouts;
}

/**
 * The tools of a landing, largest first: the cutouts that lie inside no other
 * one. A scan can trace an outer silhouette around smaller detail, and a
 * reader counts tools, not their parts.
 */
export function landingTools(cutouts: readonly Cutout[]): Cutout[] {
  const bounds = cutouts.map((cutout) => getRotatedBounds(cutout));
  return cutouts.filter((_, index) => {
    const own = bounds[index];
    return !bounds.some(
      (other, at) =>
        at !== index &&
        other.minX <= own.minX &&
        other.minY <= own.minY &&
        other.maxX >= own.maxX &&
        other.maxY >= own.maxY &&
        // Of two equal boxes, the first one is the tool.
        (other.maxX - other.minX > own.maxX - own.minX ||
          other.maxY - other.minY > own.maxY - own.minY ||
          at < index)
    );
  });
}
