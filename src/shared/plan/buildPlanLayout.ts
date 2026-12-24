import {
  CATEGORY_COLOR_PALETTE,
  CONSTRAINTS,
  DEFAULT_CATEGORIES,
  STAGING_ID,
  wholeLayerHeight,
} from '@/core/constants';
import { err, isOk, ok, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
import { categoryId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Category, Layer, LayerId, Layout } from '@/core/types';
import { buildDrawerLinkLayout } from '@/shared/utils/drawerLink';
import { findFirstFit } from '@/shared/utils/findFirstFit';
import type { FitRect } from '@/shared/utils/findFirstFit';
import { findUnevenlySupported, resolveRestingStack } from '@/shared/utils/restingStack';
import { canPlaceBin } from '@/shared/utils/validationPlacement';
import type { PlanBin, PlanInput } from './planInput';
import { planBinId } from './planDesignLinks';
import { drawerCells, flatBelow, restingLevels, roomFor } from './planCells';
import { ZoneSearchStopped, packZones } from './zonePack';
import type { CellRect, ZoneBudget, ZonePack } from './zonePack';

const GRID_UNIT_MM = 42;
const HEIGHT_UNIT_MM = 7;
const DEFAULT_DRAWER_HEIGHT = 12;
const DEFAULT_LAYER_HEIGHT = 3;
const DEFAULT_TITLE = 'Drawer plan';
const MM_PER_UNIT = { mm: 1, cm: 10, in: 25.4 } as const;
const USE_RANK = { everyday: 0, occasional: 2 } as const;
/**
 * The work units that a v3 zone search of one plan may spend, across every
 * layer. A gathering search may spend a quarter of it, then falls back to a v3
 * search, and a v3 search that runs out places the bins largest first.
 */
export const PLAN_WORK_BUDGET = 40_000_000;

export type StashReason = 'too-tall' | 'stack-too-tall' | 'no-room' | 'no-support';

/**
 * `zones` gives each category one block of rows, never puts an occasional bin
 * in front of an everyday one, and gathers the free space. `zones-v3` puts
 * occasional bins in rows behind everyday ones and does not gather, and
 * `largest-first` is how links before v3 placed bins, so an old link still
 * opens the layout that its answer drew.
 */
export type PlanArrangement = 'zones' | 'zones-v3' | 'largest-first';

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
  /**
   * How the bins went down. A `zones` plan can end as `zones-v3` or `largest-first`, and a
   * `zones-v3` one as `largest-first`, when the search stops or the other fits more bins.
   */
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
  const bed =
    input.bed === undefined
      ? undefined
      : {
          width: toMm(input.bed.width, input.bed.unit),
          depth: toMm(input.bed.depth ?? input.bed.width, input.bed.unit),
        };
  const base: Layout = {
    version: '1.0',
    name,
    drawer: {
      width: gridUnits(input.grid?.width ?? 1),
      depth: gridUnits(input.grid?.depth ?? 1),
      height: heightUnits(input.grid?.height ?? DEFAULT_DRAWER_HEIGHT),
    },
    printBedSize: mm(bed?.width ?? CONSTRAINTS.PRINT_BED_MM_DEFAULT),
    ...(bed !== undefined && bed.depth !== bed.width ? { printBedDepth: mm(bed.depth) } : {}),
    gridUnitMm: mm(GRID_UNIT_MM),
    heightUnitMm: mm(HEIGHT_UNIT_MM),
    categories,
    layers: layers.slice(0, 1),
    bins: [],
  };
  const fitLayers = (drawerHeight: number): Layer[] =>
    layers.map((layer) => ({
      ...layer,
      height: heightUnits(wholeLayerHeight(layer.height, drawerHeight)),
    }));
  if (input.drawer === undefined) return ok({ ...base, layers: fitLayers(base.drawer.height) });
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
  return ok({ ...built.value, layers: fitLayers(built.value.drawer.height) });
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
    id: planBinId(unit.index),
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
  const reasonFor = (
    layout: Layout,
    unit: Unit,
    prefilter?: (rect: FitRect) => boolean
  ): StashReason => {
    if (unit.bin.height > layout.drawer.height) return 'too-tall';
    const on = layout.layers[unit.layer - 1].id;
    const { width, depth, height, turn } = unit.bin;
    const fits = (d: Layout, f = prefilter): boolean =>
      findFirstFit(d, on, width, depth, heightUnits(height), { step, prefilter: f, turn }) !== null;
    if (unit.layer === 1) return 'no-room';
    if (fits(layout)) return 'no-support';
    // The prefilter holds the real drawer height, so the open drawer goes without it.
    const open = { ...layout.drawer, height: heightUnits(Number.MAX_SAFE_INTEGER) };
    return fits({ ...layout, drawer: open }, () => true) ? 'stack-too-tall' : 'no-room';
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

  const stashFor = () => {
    const stashed: StashedBin[] = [];
    const stash: Bin[] = [];
    const add = (unit: Unit, reason: StashReason): void => {
      stashed.push({ label: unit.bin.label, layer: unit.layer, reason });
      const { width, depth } = unit.bin;
      const rect = { width: gridUnits(width), depth: gridUnits(depth) };
      stash.push(binAt(unit, { x: gridUnits(0), y: gridUnits(0), ...rect }, STAGING_ID));
    };
    return { stashed, stash, add };
  };

  const inside = drawerCells(base, step);
  const largestFirst = (): PlanResult => {
    const { stashed, stash, add: toStash } = stashFor();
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
      const sizeKey = `${layer}:${bin.width}x${bin.depth}x${bin.height}:${bin.turn !== false}`;
      const current = layout;
      const search = bin.height <= layout.drawer.height && !failed.has(sizeKey);
      // Both tables refuse only spots that canPlaceBin or the support check
      // refuse anyway, so they change no placement, only the time.
      const level = search && layer > 1 ? restingLevels(layout, layer, step, inside) : undefined;
      const room = level && roomFor(layout, layer, bin.height, step, level);
      const flat = level && flatBelow(layout, step, level);
      const fit = !search
        ? null
        : findFirstFit(layout, on, bin.width, bin.depth, heightUnits(bin.height), {
            step,
            turn: bin.turn,
            ...(room && flat
              ? {
                  prefilter: (rect: FitRect) => room(rect) && flat(rect),
                  accept: (rect: FitRect) => supported(current, binAt(unit, rect, on)),
                }
              : {}),
          });
      if (fit === null) {
        const reason = failed.get(sizeKey) ?? reasonFor(layout, unit, room);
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
  // A gathering search may spend a quarter of the budget. Its v3 fallback
  // gets the whole budget, as a v3 plan does, so it never stashes more than
  // v3 did.
  const budget: ZoneBudget = {
    left: arrangement === 'zones' ? Math.floor(workBudget / 4) : workBudget,
  };
  const packLayer = (below: Layout, layer: number): ZonePack[] => {
    const items = units
      .filter((unit) => unit.layer === layer && !tooTall(layer).includes(unit))
      .map((unit) => ({
        id: unit.index,
        group: unit.group,
        width: unit.bin.width / step,
        depth: unit.bin.depth / step,
        height: unit.bin.height,
        use: unit.bin.use === undefined ? 1 : USE_RANK[unit.bin.use],
        ...(unit.bin.turn === false ? { fixed: true as const } : {}),
      }));
    return packZones(items, {
      cols: Math.round(below.drawer.width / step),
      rows: Math.round(below.drawer.depth / step),
      level: restingLevels(below, layer, step, inside),
      onBins: layer > 1,
      ceiling: below.drawer.height,
      budget,
      compact: arrangement === 'zones',
    });
  };
  interface Outcome {
    readonly layout: Layout;
    readonly placed: readonly PlannedBin[];
    readonly left: readonly Unit[];
    readonly splits: readonly PlanSplit[];
  }
  // The cell grid holds every rule that a plan bin meets. The app's own
  // checks run once on each pack that a plan uses, and a refusal means the
  // grid is wrong, so the plan falls back as a spent budget does. The
  // stack checks height itself: canPlaceBin passes a problem that the bin,
  // already in the layout, has.
  const withLayer = (from: Outcome, layer: number, pack: ZonePack): Outcome => {
    const on = from.layout.layers[layer - 1].id;
    const added = pack.placed.map((p) => binAt(units[p.item.id], toRect(p.rect), on));
    const layout = { ...from.layout, bins: [...from.layout.bins, ...added] };
    const stack = resolveRestingStack(layout.bins, layout.layers);
    const uneven = findUnevenlySupported(layout.bins, stack);
    for (const bin of added) {
      const rest = stack.bins.get(bin.id);
      const fits =
        canPlaceBin(bin, on, layout, bin.id).valid &&
        rest !== undefined &&
        rest.stackTop <= layout.drawer.height + 1e-9;
      const rests =
        layer === 1 || (rest !== undefined && rest.restsOn.length > 0 && !uneven.has(bin.id));
      if (!fits || !rests) throw new ZoneSearchStopped('A placement check refused a zone spot.');
    }
    return {
      layout,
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
    if (!(error instanceof ZoneSearchStopped)) throw error;
    return arrangement === 'zones'
      ? placePlanBins(base, bins, half, 'zones-v3', workBudget)
      : largestFirst();
  }
  const left = [...best.left].sort((a, b) => a.layer - b.layer || a.index - b.index);
  const { stashed, stash, add: toStash } = stashFor();
  // The layout no longer changes, so a size gets one search for its reason,
  // and the cell grid drops each spot that canPlaceBin would refuse anyway.
  const reasons = new Map<string, StashReason>();
  for (const unit of left) {
    const { width, depth, height, turn } = unit.bin;
    const key = `${unit.layer}:${width}x${depth}x${height}:${turn !== false}`;
    const reason =
      reasons.get(key) ??
      reasonFor(
        best.layout,
        unit,
        unit.layer > 1
          ? roomFor(
              best.layout,
              unit.layer,
              height,
              step,
              restingLevels(best.layout, unit.layer, step, inside)
            )
          : undefined
      );
    reasons.set(key, reason);
    toStash(unit, reason);
  }
  const zoned: PlanResult = {
    layout: { ...best.layout, bins: [...best.layout.bins, ...stash] },
    placed: [...best.placed],
    stashed,
    half,
    arrangement,
    splits: [...best.splits],
  };
  // Rows can leave a bin out that the first free spot takes, and gathering
  // the free space can too, so a plan never stashes more than the placement
  // before it, which gets a budget of its own.
  if (!stashed.some((s) => s.reason !== 'too-tall')) return zoned;
  const before =
    arrangement === 'zones'
      ? placePlanBins(base, bins, half, 'zones-v3', workBudget)
      : largestFirst();
  return before.stashed.length < stashed.length ? before : zoned;
}
