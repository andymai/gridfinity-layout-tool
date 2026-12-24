import type { Bin, BinId, GridUnits, Layout, LayerId, CategoryId } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { generateBinId, CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { footprintRects, isShapedFootprint, type FootprintRect } from './binShape';
import { footprintsOverlap } from './collision';
import { slantZone } from './placedSlant';
import type { RestingBin } from './restingStack';
import { getRestingStack, newViolations, resolveRestingStack } from './restingStack';
import { getOutsideCellSet } from './drawerOutlineCells';
import { drawerFrameOutline } from './outlineFrame';

const HEIGHT_EPSILON = 1e-9;

/**
 * Cells a bin on `layerId` cannot cover: outside a non-rectangular drawer,
 * taken by a bin or an end support on the same layer, or held by a slanted
 * bin on another. Key format: "x,y".
 * @param step - Iteration step size (0.5 for half-bin mode, 1 for normal)
 */
export function createFootprintCellSet(
  bins: Bin[],
  layerId: LayerId,
  layout: Layout,
  step: 0.5 | 1 = 1
): Set<string> {
  const occupied = new Set<string>();

  // Cells outside a non-rectangular drawer are unplaceable — mark them
  // occupied so fill tools skip them (same predicate as canPlaceBin, frame
  // included:).
  const frameOutline = drawerFrameOutline(
    layout.drawer,
    layout.baseplateParams,
    layout.gridUnitMm,
    effectiveGridUnitMmY(layout)
  );
  if (frameOutline !== undefined) {
    const outside = getOutsideCellSet(
      frameOutline,
      layout.drawer,
      layout.gridUnitMm,
      step,
      effectiveGridUnitMmY(layout)
    );
    for (const key of outside) occupied.add(key);
  }

  // Add cells from existing bins on this layer
  for (const bin of bins) {
    if (bin.layerId !== layerId) continue;
    for (const key of binCells(bin, step, layout.drawer)) occupied.add(key);
  }

  // An end support holds its cells on its own layer; a slanted bin and its
  // support hold theirs on every other layer too, since nothing stacks on them.
  for (const bin of bins) {
    if (bin.layerId === STAGING_ID) continue;
    const zone = slantZone(bin, layout);
    const held = bin.layerId === layerId ? zone.rects.slice(1) : zone.slanted ? zone.rects : [];
    for (const rect of held) addCoveredCells(rect, step, layout.drawer, occupied);
  }

  return occupied;
}

// A support's length comes from stored heights and unit sizes, which nothing
// bounds, so the walk stays inside the drawer.
function addCoveredCells(
  rect: FootprintRect,
  step: number,
  drawer: Pick<Layout['drawer'], 'width' | 'depth'>,
  into: Set<string>
): void {
  const x0 = Math.max(0, Math.floor(rect.x / step) * step);
  const y0 = Math.max(0, Math.floor(rect.y / step) * step);
  const x1 = Math.min(rect.x + rect.width, drawer.width);
  const y1 = Math.min(rect.y + rect.depth, drawer.depth);
  for (let bx = x0; bx < x1; bx += step) {
    for (let by = y0; by < y1; by += step) into.add(`${bx},${by}`);
  }
}

/**
 * The cells a bin takes. A custom shape takes every cell that one of its own
 * cells reaches into, and leaves the rest free.
 */
function binCells(
  bin: Bin,
  step: number,
  drawer: Pick<Layout['drawer'], 'width' | 'depth'>
): Iterable<string> {
  const cells = new Set<string>();
  if (isShapedFootprint(bin)) {
    for (const rect of footprintRects(bin)) addCoveredCells(rect, step, drawer, cells);
    return cells;
  }
  for (let bx: number = bin.x; bx < bin.x + bin.width; bx += step) {
    for (let by: number = bin.y; by < bin.y + bin.depth; by += step) cells.add(`${bx},${by}`);
  }
  return cells;
}

/**
 * The footprint cells plus those where a new bin of the layer's height could
 * not rest.
 */
export function createOccupiedCellSet(
  bins: Bin[],
  layerId: LayerId,
  layout: Layout,
  step: 0.5 | 1 = 1
): Set<string> {
  const occupied = createFootprintCellSet(bins, layerId, layout, step);
  for (const key of unrestableCells(bins, layerId, layout, step)) occupied.add(key);
  return occupied;
}

interface CellTop {
  height: number;
  /** A bin's material, not only its reserved clearance, reaches `height`. */
  solid: boolean;
}

/** The highest stack top under each cell from the layers below `layerIndex`. */
function lowerTops(
  bins: readonly Bin[],
  layout: Layout,
  layerIndex: number,
  step: number
): Map<string, CellTop> {
  const lowerLayers = new Set(layout.layers.slice(0, layerIndex).map((l) => l.id));
  const stack = getRestingStack(bins, layout.layers);
  const tops = new Map<string, CellTop>();
  for (const bin of bins) {
    if (!lowerLayers.has(bin.layerId)) continue;
    const rest = stack.bins.get(bin.id);
    if (!rest) continue;
    const solid = rest.stackTop <= rest.materialTop + HEIGHT_EPSILON;
    for (const key of binCells(bin, step, layout.drawer)) {
      const prev = tops.get(key);
      if (!prev || rest.stackTop > prev.height + HEIGHT_EPSILON) {
        tops.set(key, { height: rest.stackTop, solid });
      } else if (Math.abs(rest.stackTop - prev.height) <= HEIGHT_EPSILON && solid) {
        prev.solid = true;
      }
    }
  }
  return tops;
}

/**
 * Cells where a new bin could not rest: the top of what is below plus the
 * bin would pass the drawer, or the highest thing below is only clearance a
 * lower bin reserves. Judged cell by cell, which is conservative for a
 * multi-cell bin, since it rests on the highest of its cells.
 */
function unrestableCells(bins: Bin[], layerId: LayerId, layout: Layout, step: number): string[] {
  const layerIndex = layout.layers.findIndex((l) => l.id === layerId);
  if (layerIndex === -1) return [];
  const binHeight = layout.layers[layerIndex].height;
  const ceiling = layout.drawer.height;
  const keys: string[] = [];

  if (binHeight > ceiling + HEIGHT_EPSILON) {
    for (let x = 0; x < layout.drawer.width; x += step) {
      for (let y = 0; y < layout.drawer.depth; y += step) keys.push(`${x},${y}`);
    }
    return keys;
  }

  for (const [key, cell] of lowerTops(bins, layout, layerIndex, step)) {
    if (!cell.solid || cell.height + binHeight > ceiling + HEIGHT_EPSILON) keys.push(key);
  }
  return keys;
}

/**
 * Whether a fill bin over a rect would lift any bin from a higher layer, and
 * everything resting on it, past the drawer top. Each higher bin gets a
 * budget, how far it can rise: up to the drawer, and no further than the gap
 * to each bin above it plus that bin's own budget, since a lift only reaches
 * a bin above once it closes the gap. Lifts from several fill bins do not add
 * up, since a bin rests on the highest of them.
 */
function liftGuard(
  bins: readonly Bin[],
  layerId: LayerId,
  layout: Layout,
  step: number
): (x: number, y: number, width: number, depth: number) => boolean {
  const layerIndex = layout.layers.findIndex((l) => l.id === layerId);
  const height = layout.layers[layerIndex]?.height ?? 0;
  const stack = getRestingStack(bins, layout.layers);
  const indexOf = new Map(layout.layers.map((l, i) => [l.id, i]));
  const higher = bins
    .filter((b) => (indexOf.get(b.layerId) ?? -1) > layerIndex && stack.bins.has(b.id))
    .sort((a, b) => (indexOf.get(b.layerId) ?? 0) - (indexOf.get(a.layerId) ?? 0));
  const budget = new Map<BinId, number>();
  for (const bin of higher) {
    const top = (stack.bins.get(bin.id) as RestingBin).stackTop;
    let room = layout.drawer.height - top;
    for (const above of higher) {
      const aboveIndex = indexOf.get(above.layerId) ?? 0;
      if (aboveIndex <= (indexOf.get(bin.layerId) ?? 0) || !footprintsOverlap(bin, above)) continue;
      const gap = (stack.bins.get(above.id) as RestingBin).zStart - top;
      room = Math.min(room, gap + (budget.get(above.id) ?? 0));
    }
    // A stack already over the drawer must only not rise; the final check
    // refuses anything that makes it worse.
    budget.set(bin.id, Math.max(0, room));
  }
  const tops = lowerTops(bins, layout, layerIndex, step);

  return (x, y, width, depth) => {
    let base = 0;
    for (let bx = x; bx < x + width; bx += step) {
      for (let by = y; by < y + depth; by += step) {
        base = Math.max(base, tops.get(`${bx},${by}`)?.height ?? 0);
      }
    }
    const rect = { x, y, width, depth };
    return higher.every((bin) => {
      if (!footprintsOverlap(bin, rect)) return true;
      const lift = base + height - (stack.bins.get(bin.id) as RestingBin).zStart;
      return lift <= (budget.get(bin.id) ?? 0) + HEIGHT_EPSILON;
    });
  };
}

/**
 * The final word on a packed fill: resolves the filled layout once and drops
 * the fill bins carrying any stack that ends up past the drawer or on
 * clearance, repeating until nothing new breaks. The packing's cell and lift
 * checks are estimates for a multi-cell bin, which rests on its highest cell.
 */
function withoutLifts(layout: Layout, fill: Bin[]): Bin[] {
  const before = getRestingStack(layout.bins, layout.layers);
  let kept = fill;
  for (;;) {
    const after = resolveRestingStack([...layout.bins, ...kept], layout.layers);
    const broken = newViolations(before, after, layout.drawer.height);
    if (broken.length === 0) return kept;
    const fillIds = new Set(kept.map((b) => b.id));
    const carriers = new Set<BinId>();
    const seen = new Set<BinId>();
    const pending = broken.map((v) => v.binId);
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (fillIds.has(id)) carriers.add(id);
      pending.push(...(after.bins.get(id)?.restsOn ?? []));
    }
    if (carriers.size === 0) return kept;
    kept = kept.filter((b) => !carriers.has(b.id));
  }
}

/**
 * Check if a rectangle can be placed without hitting occupied cells.
 * @param step - Iteration step size (0.5 for half-bin mode, 1 for normal)
 */
function canPlaceRect(
  x: number,
  y: number,
  width: number,
  depth: number,
  occupied: Set<string>,
  step: number = 1
): boolean {
  for (let bx = x; bx < x + width; bx += step) {
    for (let by = y; by < y + depth; by += step) {
      if (occupied.has(`${bx},${by}`)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Mark cells as occupied after placing a bin.
 * @param step - Iteration step size (0.5 for half-bin mode, 1 for normal)
 */
function markOccupied(
  x: number,
  y: number,
  width: number,
  depth: number,
  occupied: Set<string>,
  step: number = 1
): void {
  for (let bx = x; bx < x + width; bx += step) {
    for (let by = y; by < y + depth; by += step) {
      occupied.add(`${bx},${by}`);
    }
  }
}

/**
 * Fill empty cells with bins of specified size.
 * Skips occupied cells and cells where a bin of the layer's height cannot rest.
 * @param halfGridMode - When true, uses 0.5 step for iteration and collision detection
 */
export function fillAllWithSize(
  layout: Layout,
  layerId: LayerId,
  binWidth: number,
  binDepth: number,
  categoryId: CategoryId,
  halfGridMode: boolean = false
): { bins: Bin[]; skippedCells: number } {
  const layer = layout.layers.find((l) => l.id === layerId);
  if (!layer || binWidth <= 0 || binDepth <= 0) {
    return { bins: [], skippedCells: 0 };
  }

  // Step size for collision detection (0.5 in half-bin mode, 1 in normal)
  const step: 0.5 | 1 = halfGridMode ? 0.5 : 1;

  const occupied = createOccupiedCellSet(layout.bins, layerId, layout, step);
  const liftsSafely = liftGuard(layout.bins, layerId, layout, step);

  const newBins: Bin[] = [];
  let skippedCells = 0;

  for (let y = 0; y < layout.drawer.depth; y += binDepth) {
    for (let x = 0; x < layout.drawer.width; x += binWidth) {
      if (newBins.length >= CONSTRAINTS.QUICK_FILL_MAX_BINS) {
        break;
      }

      // Skip if the full bin size doesn't fit within drawer bounds
      if (x + binWidth > layout.drawer.width || y + binDepth > layout.drawer.depth) {
        skippedCells++;
        continue;
      }

      // O(1) check for each cell in the bin footprint
      if (
        canPlaceRect(x, y, binWidth, binDepth, occupied, step) &&
        liftsSafely(x, y, binWidth, binDepth)
      ) {
        const newBin: Bin = {
          id: generateBinId(),
          layerId,
          x: x as GridUnits,
          y: y as GridUnits,
          width: binWidth as GridUnits,
          depth: binDepth as GridUnits,
          height: layer.height,
          category: categoryId,
          label: '',
          notes: '',
        };
        newBins.push(newBin);
        // Mark these cells as occupied for subsequent iterations
        markOccupied(x, y, binWidth, binDepth, occupied, step);
      } else {
        skippedCells++;
      }
    }
  }

  const kept = withoutLifts(layout, newBins);
  return { bins: kept, skippedCells: skippedCells + newBins.length - kept.length };
}

/**
 * Fill gaps with optimally-sized bins.
 * Tries to use bins that don't require splitting.
 * @param halfGridMode - When true, uses 0.5 step for iteration and collision detection
 */
/**
 * Whole grid cells where `fillGaps` can still place a bin: a cell counts when
 * any part of it at the fill's step is free and inside the drawer. It skips
 * what the fill skips (the drawer shape, end supports, cells a bin can't rest
 * on), so the gap count on the fill button never offers space the fill leaves.
 */
export function countFillableCells(
  layout: Layout,
  layerId: LayerId,
  halfGridMode: boolean
): number {
  const step: 0.5 | 1 = halfGridMode ? 0.5 : 1;
  const occupied = createOccupiedCellSet(layout.bins, layerId, layout, step);
  const cells = new Set<string>();
  for (let y = 0; y + step <= layout.drawer.depth; y += step) {
    for (let x = 0; x + step <= layout.drawer.width; x += step) {
      if (!occupied.has(`${x},${y}`)) cells.add(`${Math.floor(x)},${Math.floor(y)}`);
    }
  }
  return cells.size;
}

export function fillGaps(
  layout: Layout,
  layerId: LayerId,
  categoryId: CategoryId,
  maxPrintSize: number,
  halfGridMode: boolean = false
): { bins: Bin[]; addedCount: number } {
  const layer = layout.layers.find((l) => l.id === layerId);
  if (!layer) {
    return { bins: [], addedCount: 0 };
  }

  // Step size for iteration and collision detection (0.5 in half-bin mode, 1 in normal)
  const step: 0.5 | 1 = halfGridMode ? 0.5 : 1;
  const minSize = halfGridMode ? 0.5 : 1;

  const occupied = createOccupiedCellSet(layout.bins, layerId, layout, step);
  const liftsSafely = liftGuard(layout.bins, layerId, layout, step);

  const newBins: Bin[] = [];

  // Generate sizes sorted by area (largest first)
  // Clamp to drawer dimensions since bins can't exceed the drawer.
  // Floor to step so we never generate fractional sizes in integer-only mode
  // (maxPrintSize may be a 0.5-increment from calcMaxGridUnits).
  const effectiveMaxW = Math.floor(Math.min(maxPrintSize, layout.drawer.width) / step) * step;
  const effectiveMaxD = Math.floor(Math.min(maxPrintSize, layout.drawer.depth) / step) * step;
  const sizes: Array<{ w: number; d: number }> = [];
  for (let w = effectiveMaxW; w >= minSize; w -= step) {
    for (let d = effectiveMaxD; d >= minSize; d -= step) {
      sizes.push({ w, d });
    }
  }
  sizes.sort((a, b) => b.w * b.d - a.w * a.d);

  let changed = true;
  while (changed && newBins.length < CONSTRAINTS.QUICK_FILL_MAX_BINS) {
    changed = false;

    for (
      let y = 0;
      y < layout.drawer.depth && newBins.length < CONSTRAINTS.QUICK_FILL_MAX_BINS;
      y += step
    ) {
      for (
        let x = 0;
        x < layout.drawer.width && newBins.length < CONSTRAINTS.QUICK_FILL_MAX_BINS;
        x += step
      ) {
        for (const size of sizes) {
          // Bounds check
          if (x + size.w > layout.drawer.width || y + size.d > layout.drawer.depth) {
            continue;
          }

          // O(1) check for each cell in the bin footprint
          if (
            canPlaceRect(x, y, size.w, size.d, occupied, step) &&
            liftsSafely(x, y, size.w, size.d)
          ) {
            newBins.push({
              id: generateBinId(),
              layerId,
              x: x as GridUnits,
              y: y as GridUnits,
              width: size.w as GridUnits,
              depth: size.d as GridUnits,
              height: layer.height,
              category: categoryId,
              label: '',
              notes: '',
            });
            // Mark these cells as occupied
            markOccupied(x, y, size.w, size.d, occupied, step);
            changed = true;
            break; // Move to next position
          }
        }
      }
    }
  }

  const kept = withoutLifts(layout, newBins);
  return { bins: kept, addedCount: kept.length };
}
