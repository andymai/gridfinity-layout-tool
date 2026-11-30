import {
  CATEGORY_COLOR_PALETTE,
  CONSTRAINTS,
  DEFAULT_CATEGORIES,
  STAGING_ID,
} from '@/core/constants';
import { err, isOk, ok, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
import { binId, categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Category, Layer, LayerId, Layout } from '@/core/types';
import { buildDrawerLinkLayout } from '@/shared/utils/drawerLink';
import { findFirstFit } from '@/shared/utils/findFirstFit';
import type { FitRect } from '@/shared/utils/findFirstFit';
import { findUnevenlySupported, resolveRestingStack } from '@/shared/utils/restingStack';
import { canPlaceBin, insideDrawer } from '@/shared/utils/validationPlacement';
import type { PlanBin, PlanInput } from './planInput';
import { ZoneBudgetSpent, packZones } from './zonePack';
import type { CellRect, ZoneBudget, ZonePack, ZonePlacement } from './zonePack';

const GRID_UNIT_MM = 42;
const HEIGHT_UNIT_MM = 7;
const DEFAULT_DRAWER_HEIGHT = 12;
const DEFAULT_LAYER_HEIGHT = 3;
const DEFAULT_TITLE = 'Drawer plan';
const MM_PER_UNIT = { mm: 1, cm: 10, in: 25.4 } as const;
const USE_RANK = { everyday: 0, occasional: 2 } as const;
/**
 * The work units that the zone search of one plan may spend, across every
 * layer. A plan past it places its bins largest first instead.
 */
export const PLAN_WORK_BUDGET = 40_000_000;

export type StashReason = 'too-tall' | 'no-room' | 'no-support';

/**
 * `zones` gives each category one block of rows, with everyday and short bins
 * at the front. `largest-first` is how plan links before v3 placed bins, so an
 * old link still opens the layout that its answer drew.
 */
export type PlanArrangement = 'zones' | 'largest-first';

export interface PlannedBin {
  readonly label: string;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly category: string;
  readonly color: string;
}

export interface StashedBin {
  readonly label: string;
  readonly layer: number;
  readonly reason: StashReason;
}

export interface PlanSplit {
  readonly category: string;
  readonly layer: number;
  readonly blocks: number;
}

export interface PlanResult {
  readonly layout: Layout;
  readonly placed: readonly PlannedBin[];
  readonly stashed: readonly StashedBin[];
  readonly half: boolean;
  /** How the bins went down: `largest-first` also when the zone search spent its budget. */
  readonly arrangement: PlanArrangement;
  /** Categories that no single block held, with the number of blocks that each one took. */
  readonly splits: readonly PlanSplit[];
}

function planCategories(input: PlanInput): Category[] {
  if (input.categories === undefined)
    return DEFAULT_CATEGORIES.map((category) => ({ ...category }));
  return input.categories.map((name, index) => ({
    id: categoryId(`plan-category-${index + 1}`),
    name,
    color: CATEGORY_COLOR_PALETTE[index % CATEGORY_COLOR_PALETTE.length].color,
  }));
}

function planLayers(bins: readonly PlanBin[]): Layer[] {
  const count = Math.max(1, ...bins.map((bin) => bin.layer ?? 1));
  return Array.from({ length: count }, (_, index) => {
    const heights = bins.filter((bin) => (bin.layer ?? 1) === index + 1).map((bin) => bin.height);
    return {
      id: layerId(`plan-layer-${index + 1}`),
      name: `Layer ${index + 1}`,
      height: heightUnits(
        heights.length === 0
          ? DEFAULT_LAYER_HEIGHT
          : Math.max(CONSTRAINTS.MIN_LAYER_HEIGHT, Math.min(...heights))
      ),
    };
  });
}

const toMm = (value: number, unit: keyof typeof MM_PER_UNIT): number =>
  Math.round(value * MM_PER_UNIT[unit] * 10) / 10;

function baseLayout(input: PlanInput, categories: Category[], layers: Layer[], half: boolean) {
  const name = input.title ?? DEFAULT_TITLE;
  const base: Layout = {
    version: '1.0',
    name,
    drawer: {
      width: gridUnits(input.grid?.width ?? 1),
      depth: gridUnits(input.grid?.depth ?? 1),
      height: heightUnits(input.grid?.height ?? DEFAULT_DRAWER_HEIGHT),
    },
    printBedSize: mm(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
    gridUnitMm: mm(GRID_UNIT_MM),
    heightUnitMm: mm(HEIGHT_UNIT_MM),
    categories,
    layers: layers.slice(0, 1),
    bins: [],
  };
  if (input.drawer === undefined) return ok({ ...base, layers });
  const { width, depth, height, unit } = input.drawer;
  const heightMm = height === undefined ? undefined : toMm(height, unit);
  if (
    heightMm !== undefined &&
    !(heightMm >= CONSTRAINTS.MEASURED_MM_MIN && heightMm <= CONSTRAINTS.MEASURED_MM_MAX)
  ) {
    return err(
      validationImportFailed([
        `A drawer height must be from ${CONSTRAINTS.MEASURED_MM_MIN} to ${CONSTRAINTS.MEASURED_MM_MAX} mm.`,
      ])
    );
  }
  const built = buildDrawerLinkLayout(
    base,
    {
      widthMm: toMm(width, unit),
      depthMm: toMm(depth, unit),
      ...(heightMm === undefined ? {} : { heightMm }),
    },
    name,
    { allowHalf: half }
  );
  if (!isOk(built)) return built;
  const cap = built.value.drawer.height;
  return ok({
    ...built.value,
    layers: layers.map((layer) => ({
      ...layer,
      height: heightUnits(Math.max(CONSTRAINTS.MIN_LAYER_HEIGHT, Math.min(layer.height, cap))),
    })),
  });
}

/**
 * Whether bins on lower layers cover every half-unit cell under a rectangle,
 * answered from a summed-area table, so a search can drop unsupported
 * positions before the full resting-stack check.
 */
function coveredBelow(layout: Layout, layer: number): (rect: FitRect) => boolean {
  const cols = Math.round(layout.drawer.width * 2);
  const rows = Math.round(layout.drawer.depth * 2);
  const lower = new Set(layout.layers.slice(0, layer - 1).map((l) => l.id));
  const sums = new Uint32Array((cols + 1) * (rows + 1));
  const covered = new Uint8Array(cols * rows);
  for (const bin of layout.bins) {
    if (!lower.has(bin.layerId)) continue;
    for (let y = bin.y * 2; y < (bin.y + bin.depth) * 2; y++) {
      for (let x = bin.x * 2; x < (bin.x + bin.width) * 2; x++) covered[y * cols + x] = 1;
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      sums[(y + 1) * (cols + 1) + x + 1] =
        covered[y * cols + x] +
        sums[y * (cols + 1) + x + 1] +
        sums[(y + 1) * (cols + 1) + x] -
        sums[y * (cols + 1) + x];
    }
  }
  return (rect) => {
    const [x0, y0] = [rect.x * 2, rect.y * 2];
    const [x1, y1] = [x0 + rect.width * 2, y0 + rect.depth * 2];
    const total =
      sums[y1 * (cols + 1) + x1] -
      sums[y0 * (cols + 1) + x1] -
      sums[y1 * (cols + 1) + x0] +
      sums[y0 * (cols + 1) + x0];
    return total === (x1 - x0) * (y1 - y0);
  };
}

/** For each cell, front-left first: -1 outside the drawer's shape, else 0. */
function drawerCells(layout: Layout, step: number): Float64Array {
  const cols = Math.round(layout.drawer.width / step);
  const rows = Math.round(layout.drawer.depth / step);
  const cells = new Float64Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const cell = { x: gridUnits(x * step), y: gridUnits(y * step), width: gridUnits(step) };
      if (!insideDrawer({ ...cell, depth: gridUnits(step) }, layout).valid)
        cells[y * cols + x] = -1;
    }
  }
  return cells;
}

/**
 * For each cell of a layer: -1 outside the drawer, else the height that a bin
 * there would rest at, on the plate or on the lower bins.
 */
function restingLevels(
  layout: Layout,
  layer: number,
  step: number,
  inside: Float64Array
): Float64Array {
  const cols = Math.round(layout.drawer.width / step);
  const level = inside.slice();
  if (layer === 1) return level;
  const lower = new Set(layout.layers.slice(0, layer - 1).map((l) => l.id));
  const stack = resolveRestingStack(layout.bins, layout.layers);
  for (const bin of layout.bins) {
    if (!lower.has(bin.layerId)) continue;
    const top = stack.bins.get(bin.id)?.stackTop ?? 0;
    for (let y = Math.round(bin.y / step); y < Math.round((bin.y + bin.depth) / step); y++) {
      for (let x = Math.round(bin.x / step); x < Math.round((bin.x + bin.width) / step); x++) {
        if (level[y * cols + x] >= 0) level[y * cols + x] = Math.max(level[y * cols + x], top);
      }
    }
  }
  return level;
}

/**
 * The layout that a plan describes: the grid for the drawer, and the bins
 * placed as `arrangement` says. A bin above layer 1 must rest on bins below
 * it, which is stricter than the app, where such a bin may rest on the plate.
 * Bins that do not fit go to the stash. The same input always gives the same
 * layout, so the server and the app that opens a `#plan=` link build the
 * same thing.
 */
export function buildPlanLayout(
  input: PlanInput,
  arrangement: PlanArrangement = 'zones'
): Result<PlanResult, ValidationError> {
  const categories = planCategories(input);
  const layers = planLayers(input.bins);
  const halfBins =
    input.bins.some((bin) => !Number.isInteger(bin.width) || !Number.isInteger(bin.depth)) ||
    (input.grid !== undefined &&
      (!Number.isInteger(input.grid.width) || !Number.isInteger(input.grid.depth)));
  const base = baseLayout(input, categories, layers, halfBins || input.halfGrid === true);
  if (!isOk(base)) return base;
  // halfGrid takes a half unit only where it fits tighter, so a drawer that a
  // half unit does not fill keeps whole units, and its bins keep whole steps.
  const { width: gridWidth, depth: gridDepth } = base.value.drawer;
  const half = halfBins || !Number.isInteger(gridWidth) || !Number.isInteger(gridDepth);
  return ok(placePlanBins(base.value, input.bins, half, arrangement));
}

interface Unit {
  readonly bin: PlanBin;
  readonly index: number;
  readonly layer: number;
  readonly group: number;
}

/**
 * Places a plan's bins on an empty drawer layout whose categories and layers
 * the plan made. Apart from `buildPlanLayout`, only tests call it, with a
 * drawer that a plan cannot describe, such as a shaped one.
 */
export function placePlanBins(
  base: Layout,
  bins: readonly PlanBin[],
  half: boolean,
  arrangement: PlanArrangement,
  workBudget = PLAN_WORK_BUDGET
): PlanResult {
  const { categories } = base;
  const groupOf = (bin: PlanBin): number =>
    Math.max(
      0,
      categories.findIndex((c) => c.name.toLowerCase() === bin.category?.toLowerCase())
    );
  const units: Unit[] = bins
    .flatMap((bin) => Array.from({ length: bin.count ?? 1 }, () => bin))
    .map((bin, index) => ({ bin, index, layer: bin.layer ?? 1, group: groupOf(bin) }));
  const step = half ? 0.5 : 1;

  const binAt = (unit: Unit, rect: FitRect, on: LayerId): Bin => ({
    id: binId(`plan-bin-${unit.index + 1}`),
    layerId: on,
    ...rect,
    height: heightUnits(unit.bin.height),
    category: categories[unit.group].id,
    label: unit.bin.label,
    notes: '',
    ...(unit.bin.items?.length
      ? { items: unit.bin.items.map((name, k) => ({ id: `item-${k + 1}`, name })) }
      : {}),
  });
  const supported = (layout: Layout, candidate: Bin): boolean => {
    const all = [...layout.bins, candidate];
    const stack = resolveRestingStack(all, layout.layers);
    const rest = stack.bins.get(candidate.id);
    return (
      rest !== undefined &&
      rest.restsOn.length > 0 &&
      !findUnevenlySupported(all, stack).has(candidate.id)
    );
  };
  const reasonFor = (layout: Layout, unit: Unit): StashReason => {
    if (unit.bin.height > layout.drawer.height) return 'too-tall';
    const on = layout.layers[unit.layer - 1].id;
    const { width, depth, height } = unit.bin;
    return unit.layer > 1 &&
      findFirstFit(layout, on, width, depth, heightUnits(height), { step }) !== null
      ? 'no-support'
      : 'no-room';
  };
  const planned = (unit: Unit, rect: FitRect): PlannedBin => ({
    label: unit.bin.label,
    layer: unit.layer,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    depth: rect.depth,
    height: unit.bin.height,
    category: categories[unit.group].name,
    color: categories[unit.group].color,
  });

  const stashed: StashedBin[] = [];
  const stash: Bin[] = [];
  const toStash = (unit: Unit, reason: StashReason): void => {
    stashed.push({ label: unit.bin.label, layer: unit.layer, reason });
    const { width, depth } = unit.bin;
    stash.push(
      binAt(
        unit,
        { x: gridUnits(0), y: gridUnits(0), width: gridUnits(width), depth: gridUnits(depth) },
        STAGING_ID
      )
    );
  };

  const largestFirst = (): PlanResult => {
    let layout = base;
    const placed: PlannedBin[] = [];
    const order = [...units].sort(
      (a, b) =>
        a.layer - b.layer ||
        b.bin.width * b.bin.depth - a.bin.width * a.bin.depth ||
        a.index - b.index
    );
    // A size that found no place keeps failing until another bin is placed, so
    // identical bins do not repeat the same search.
    const failed = new Map<string, StashReason>();
    for (const unit of order) {
      const { bin, layer } = unit;
      const on = layout.layers[layer - 1].id;
      const sizeKey = `${layer}:${bin.width}x${bin.depth}x${bin.height}`;
      const current = layout;
      const fit =
        bin.height > layout.drawer.height || failed.has(sizeKey)
          ? null
          : findFirstFit(layout, on, bin.width, bin.depth, heightUnits(bin.height), {
              step,
              ...(layer > 1
                ? {
                    prefilter: coveredBelow(layout, layer),
                    accept: (rect: FitRect) => supported(current, binAt(unit, rect, on)),
                  }
                : {}),
            });
      if (fit === null) {
        const reason = failed.get(sizeKey) ?? reasonFor(layout, unit);
        failed.set(sizeKey, reason);
        toStash(unit, reason);
        continue;
      }
      layout = { ...layout, bins: [...layout.bins, binAt(unit, fit, on)] };
      failed.clear();
      placed.push(planned(unit, fit));
    }
    return {
      layout: { ...layout, bins: [...layout.bins, ...stash] },
      placed,
      stashed,
      half,
      arrangement: 'largest-first',
      splits: [],
    };
  };
  if (arrangement === 'largest-first') return largestFirst();

  const toRect = (rect: CellRect): FitRect => ({
    x: gridUnits(rect.x * step),
    y: gridUnits(rect.y * step),
    width: gridUnits(rect.width * step),
    depth: gridUnits(rect.depth * step),
  });
  const tooTall = (layer: number): Unit[] =>
    units.filter((unit) => unit.layer === layer && unit.bin.height > base.drawer.height);
  const inside = drawerCells(base, step);
  const budget: ZoneBudget = { left: workBudget };
  const packLayer = (below: Layout, layer: number): ZonePack[] => {
    const on = below.layers[layer - 1].id;
    const items = units
      .filter((unit) => unit.layer === layer && !tooTall(layer).includes(unit))
      .map((unit) => ({
        id: unit.index,
        group: unit.group,
        width: unit.bin.width / step,
        depth: unit.bin.depth / step,
        height: unit.bin.height,
        use: unit.bin.use === undefined ? 1 : USE_RANK[unit.bin.use],
      }));
    // Bins only ever join a search's list, so its length names what it holds,
    // and canPlaceBin keeps its resting stack for the same bins array.
    let memo: { sofar: readonly ZonePlacement[]; count: number; layout: Layout } | null = null;
    return packZones(items, {
      cols: Math.round(below.drawer.width / step),
      rows: Math.round(below.drawer.depth / step),
      level: restingLevels(below, layer, step, inside),
      onBins: layer > 1,
      ceiling: below.drawer.height,
      budget,
      accepts: (item, rect, sofar) => {
        if (memo === null || memo.sofar !== sofar || memo.count !== sofar.length) {
          const bins = sofar.map((p) => binAt(units[p.item.id], toRect(p.rect), on));
          memo = {
            sofar,
            count: sofar.length,
            layout: { ...below, bins: [...below.bins, ...bins] },
          };
        }
        const candidate = binAt(units[item.id], toRect(rect), on);
        // Only lower layers carry a bin, so the support check needs no bins of its own layer.
        return (
          canPlaceBin({ ...toRect(rect), height: candidate.height }, on, memo.layout).valid &&
          (layer === 1 || supported(below, candidate))
        );
      },
    });
  };
  interface Outcome {
    readonly layout: Layout;
    readonly placed: readonly PlannedBin[];
    readonly left: readonly Unit[];
    readonly splits: readonly PlanSplit[];
  }
  const withLayer = (from: Outcome, layer: number, pack: ZonePack): Outcome => {
    const on = from.layout.layers[layer - 1].id;
    return {
      layout: {
        ...from.layout,
        bins: [
          ...from.layout.bins,
          ...pack.placed.map((p) => binAt(units[p.item.id], toRect(p.rect), on)),
        ],
      },
      placed: [
        ...from.placed,
        ...pack.placed.map((p) => planned(units[p.item.id], toRect(p.rect))),
      ],
      left: [...from.left, ...tooTall(layer), ...pack.unplaced.map((item) => units[item.id])],
      splits: [
        ...from.splits,
        ...[...pack.split].map(([group, blocks]) => ({
          category: categories[group].name,
          layer,
          blocks,
        })),
      ],
    };
  };
  const upward = (from: Outcome, layer: number): Outcome =>
    layer > base.layers.length
      ? from
      : upward(withLayer(from, layer, packLayer(from.layout, layer)[0]), layer + 1);
  const empty: Outcome = { layout: base, placed: [], left: [], splits: [] };
  let best: Outcome;
  try {
    // The best floor can leave a bin on layer 2 with nothing flat to rest on,
    // so the floors that the beam kept are tried under layer 2, best first,
    // until one leaves out no more than the best floor must.
    const floors = packLayer(base, 1);
    const withTwo = (floor: ZonePack): Outcome => {
      const one = withLayer(empty, 1, floor);
      return base.layers.length > 1 ? withLayer(one, 2, packLayer(one.layout, 2)[0]) : one;
    };
    const least = floors[0].unplaced.length + tooTall(1).length + tooTall(2).length;
    let chosen = withTwo(floors[0]);
    for (const floor of base.layers.length > 1 ? floors.slice(1) : []) {
      if (chosen.left.length === least) break;
      const outcome = withTwo(floor);
      if (outcome.left.length < chosen.left.length) chosen = outcome;
    }
    best = upward(chosen, 3);
  } catch (error) {
    if (error instanceof ZoneBudgetSpent) return largestFirst();
    throw error;
  }
  const left = [...best.left].sort((a, b) => a.layer - b.layer || a.index - b.index);
  for (const unit of left) toStash(unit, reasonFor(best.layout, unit));
  return {
    layout: { ...best.layout, bins: [...best.layout.bins, ...stash] },
    placed: [...best.placed],
    stashed,
    half,
    arrangement: 'zones',
    splits: [...best.splits],
  };
}
