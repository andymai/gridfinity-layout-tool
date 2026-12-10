/** A bin to pack, sized in cells of the plan's step. `use` is 0 everyday, 1 unset, 2 occasional. */
export interface ZoneItem {
  readonly id: number;
  readonly group: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly use: number;
  /** The plan keeps it as given, and never turns it. */
  readonly fixed?: true;
}

export interface CellRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

export interface ZonePlacement {
  readonly item: ZoneItem;
  readonly rect: CellRect;
}

/**
 * Work units that a search may still spend, counted as cells scanned, bins
 * rowed and checks run. A count, not a clock, so a plan that runs out does so
 * the same way on every machine.
 */
export interface ZoneBudget {
  left: number;
}

/**
 * Thrown when a search spends its whole budget, or when the app's own check
 * refuses a spot that the cell grid allowed. The caller places the bins
 * another way.
 */
export class ZoneSearchStopped extends Error {}

/**
 * Roughly what one bin of a row-up costs, in cells scanned. A plan link
 * stores only its input, so a change that moves a placement with `compact`
 * off breaks v3 links, and any other one needs a new PLAN_LINK_VERSION.
 */
const ROW_COST = 20;

function spend(budget: ZoneBudget, units: number): void {
  budget.left -= units;
  if (budget.left < 0) throw new ZoneSearchStopped('The zone search ran out of work budget.');
}

export interface ZoneSpace {
  readonly cols: number;
  readonly rows: number;
  /** Row-major from the front-left cell: -1 where no bin may stand, else the height a bin rests at there. */
  readonly level: Float64Array;
  /** On an upper layer a bin must rest on bins, so the plate (level 0) carries none. */
  readonly onBins: boolean;
  readonly ceiling: number;
  readonly budget: ZoneBudget;
  /**
   * Gather the free space: the score counts its exposure, front groups go
   * largest first, and a back group rests on what is in front of it instead
   * of on the back edge. Off for v3 plan links, which keep their layout.
   */
  readonly compact: boolean;
}

export interface ZonePack {
  readonly placed: readonly ZonePlacement[];
  readonly unplaced: readonly ZoneItem[];
  /** The number of blocks for each group that did not fit as one. */
  readonly split: ReadonlyMap<number, number>;
}

interface Spot extends CellRect {
  readonly item: ZoneItem;
}

interface Arrangement {
  readonly width: number;
  readonly depth: number;
  readonly spots: readonly Spot[];
}

interface State {
  readonly occ: Uint8Array;
  readonly placed: ZonePlacement[];
  readonly unplaced: ZoneItem[];
  readonly blocks: Map<number, number>;
  held: number;
  /**
   * How much free space touches bins: the edges between a bin and an open
   * cell, a hole held inside a block included. Free space against the
   * drawer's walls adds nothing, so the least exposure is one compact area at
   * an edge.
   */
  exposure: number;
  sats: Map<string, Uint32Array>;
}

const FREE = 0;
const BIN = 1;
const HELD = 2;
const BEAM = 8;

const byRank = (a: ZoneItem, b: ZoneItem): number =>
  a.use - b.use || a.height - b.height || a.id - b.id;

/**
 * Rows of one depth each, filled left to right and stacked from the front.
 * With `tiered`, everyday rows come before unset rows and those before
 * occasional rows. A row group starts at its shortest, most-used bin.
 */
function rowsOf(sized: readonly Spot[], width: number, tiered: boolean): Arrangement {
  const tier = (s: Spot): number => (tiered ? s.item.use : 0);
  const groups = new Map<string, Spot[]>();
  for (const s of [...sized].sort((a, b) => tier(a) - tier(b) || byRank(a.item, b.item))) {
    const key = `${tier(s)}:${s.depth}`;
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  const spots: Spot[] = [];
  let y = 0;
  let wide = 0;
  for (const row of groups.values()) {
    const depth = row[0].depth;
    let x = 0;
    for (const s of row) {
      if (x > 0 && x + s.width > width) {
        y += depth;
        x = 0;
      }
      spots.push({ ...s, x, y });
      x += s.width;
      wide = Math.max(wide, x);
    }
    y += depth;
  }
  return { width: wide, depth: y, spots };
}

/**
 * Every way to row up the items: as given, all turned, all lying flat, all
 * standing, and turned so that as many as can share each depth; at each
 * block width that changes a row.
 */
function arrangements(
  items: readonly ZoneItem[],
  space: ZoneSpace,
  tiered: boolean
): Arrangement[] {
  const fits = (w: number, d: number): boolean => w <= space.cols && d <= space.rows;
  const sizedAs = (w: number, d: number, item: ZoneItem): Spot =>
    item.fixed
      ? { item, x: 0, y: 0, width: item.width, depth: item.depth }
      : fits(w, d)
        ? { item, x: 0, y: 0, width: w, depth: d }
        : { item, x: 0, y: 0, width: d, depth: w };
  const dims = [...new Set(items.flatMap((i) => [i.width, i.depth]))].sort((a, b) => a - b);
  const turns: ((item: ZoneItem) => Spot)[] = [
    (i) => sizedAs(i.width, i.depth, i),
    (i) => sizedAs(i.depth, i.width, i),
    (i) => sizedAs(Math.max(i.width, i.depth), Math.min(i.width, i.depth), i),
    (i) => sizedAs(Math.min(i.width, i.depth), Math.max(i.width, i.depth), i),
    ...dims.map(
      (t) => (i: ZoneItem) =>
        i.width === t && i.depth !== t ? sizedAs(i.depth, i.width, i) : sizedAs(i.width, i.depth, i)
    ),
  ];
  const turned = new Set<string>();
  const out: Arrangement[] = [];
  for (const turn of turns) {
    const sized = items.map(turn);
    const key = sized.map((s) => s.width).join(',');
    if (turned.has(key)) continue;
    turned.add(key);
    const widest = Math.max(...sized.map((s) => s.width));
    const total = sized.reduce((sum, s) => sum + s.width, 0);
    // Every width from a row-up's own width to the width asked for gives the
    // same row-up, so the next width that can differ is one narrower.
    for (let w = Math.min(space.cols, total); w >= widest;) {
      spend(space.budget, sized.length * ROW_COST);
      const arrangement = rowsOf(sized, w, tiered);
      out.push(arrangement);
      w = arrangement.width - 1;
    }
  }
  return out;
}

/** Smaller blocks first; a block as wide and as deep as another one adds nothing. */
function frontier(all: readonly Arrangement[], rows: number): Arrangement[] {
  const sorted = all
    .filter((a) => a.depth <= rows)
    .map((a, order) => ({ a, order }))
    .sort((p, q) => p.a.width - q.a.width || p.a.depth - q.a.depth || p.order - q.order);
  const kept: Arrangement[] = [];
  let shallowest = Infinity;
  for (const { a } of sorted) {
    if (a.depth >= shallowest) continue;
    shallowest = a.depth;
    kept.push(a);
  }
  return kept;
}

function sat(state: State, space: ZoneSpace, level: number, relaxed: boolean): Uint32Array {
  const key = `${level}:${relaxed}`;
  const cached = state.sats.get(key);
  if (cached) return cached;
  const { cols, rows } = space;
  spend(space.budget, cols * rows);
  const sums = new Uint32Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const at = y * cols + x;
      const open =
        space.level[at] === level && (relaxed ? state.occ[at] !== BIN : state.occ[at] === FREE);
      sums[(y + 1) * (cols + 1) + x + 1] =
        (open ? 1 : 0) +
        sums[y * (cols + 1) + x + 1] +
        sums[(y + 1) * (cols + 1) + x] -
        sums[y * (cols + 1) + x];
    }
  }
  state.sats.set(key, sums);
  return sums;
}

/**
 * The front-most (or, `fromBack`, the back-most), then left-most, spot where
 * the whole block rests on one flat level. With `compact`, a back-most spot
 * must also rest on what is in front of it. The cell grid holds every rule
 * that a plan bin meets; the caller runs the app's own check on the result.
 */
function firstFit(
  state: State,
  space: ZoneSpace,
  block: Arrangement,
  { relaxed = false, fromBack = false } = {}
): { x: number; y: number } | null {
  const { cols, rows } = space;
  // A cell in front holds the block when it is a bin, or not open at the
  // block's level: the edge of the drawer, or what stands on the layer below.
  const rests = (x: number, y: number): boolean => {
    if (!fromBack || !space.compact || y === 0) return true;
    spend(space.budget, block.width);
    const level = space.level[y * cols + x];
    for (let i = (y - 1) * cols + x; i < (y - 1) * cols + x + block.width; i++) {
      if (state.occ[i] === BIN || space.level[i] !== level) return true;
    }
    return false;
  };
  const tallest = Math.max(...block.spots.map((s) => s.item.height));
  const last = rows - block.depth;
  for (let row = 0; row <= last; row++) {
    const y = fromBack ? last - row : row;
    spend(space.budget, cols - block.width + 1);
    for (let x = 0; x + block.width <= cols; x++) {
      const at = y * cols + x;
      const level = space.level[at];
      if (level < 0 || (space.onBins && level === 0)) continue;
      if (state.occ[at] === BIN || (!relaxed && state.occ[at] === HELD)) continue;
      if (level + tallest > space.ceiling + 1e-9) continue;
      const sums = sat(state, space, level, relaxed);
      const [x1, y1] = [x + block.width, y + block.depth];
      const open =
        sums[y1 * (cols + 1) + x1] -
        sums[y * (cols + 1) + x1] -
        sums[y1 * (cols + 1) + x] +
        sums[y * (cols + 1) + x];
      if (open === block.width * block.depth && rests(x, y)) return { x, y };
    }
  }
  return null;
}

function cloneState(state: State, space: ZoneSpace): State {
  spend(space.budget, state.occ.length / 8 + state.placed.length);
  return {
    occ: state.occ.slice(),
    placed: [...state.placed],
    unplaced: [...state.unplaced],
    blocks: new Map(state.blocks),
    held: state.held,
    exposure: state.exposure,
    sats: new Map(),
  };
}

/** Puts a block down and holds the gaps inside it, so no other group takes them. */
function placeBlock(
  state: State,
  space: ZoneSpace,
  block: Arrangement,
  at: { x: number; y: number },
  group: number
): void {
  const { cols, rows } = space;
  for (let y = at.y; y < at.y + block.depth; y++) {
    for (let x = at.x; x < at.x + block.width; x++) {
      if (state.occ[y * cols + x] === FREE) {
        state.occ[y * cols + x] = HELD;
        state.held++;
      }
    }
  }
  const open = (x: number, y: number): boolean => {
    const at = y * cols + x;
    const level = space.level[at];
    return level >= 0 && !(space.onBins && level === 0) && state.occ[at] !== BIN;
  };
  for (const s of block.spots) {
    const rect = { x: at.x + s.x, y: at.y + s.y, width: s.width, depth: s.depth };
    for (let y = rect.y; y < rect.y + rect.depth; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        if (state.occ[y * cols + x] === HELD) state.held--;
        state.occ[y * cols + x] = BIN;
        // The cell turns from open to a bin: its open neighbours now touch a
        // bin, and its bin neighbours no longer touch an open cell.
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ]) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
          if (open(nx, ny)) state.exposure++;
          else if (state.occ[ny * cols + nx] === BIN) state.exposure--;
        }
      }
    }
    state.placed.push({ item: s.item, rect });
  }
  state.blocks.set(group, (state.blocks.get(group) ?? 0) + 1);
  state.sats = new Map();
}

const area = (block: Arrangement): number =>
  block.spots.reduce((sum, s) => sum + s.width * s.depth, 0);

function prefix(block: Arrangement, count: number): Arrangement {
  const spots = block.spots.slice(0, count);
  return {
    width: Math.max(...spots.map((s) => s.x + s.width)),
    depth: Math.max(...spots.map((s) => s.y + s.depth)),
    spots,
  };
}

/**
 * Places a group that no single block holds: each time the largest front part
 * of a row-up that fits, and a bin alone, in a gap of another block if it must,
 * when no part fits. A bin that fits nowhere stays unplaced.
 */
function placeInParts(
  state: State,
  space: ZoneSpace,
  items: readonly ZoneItem[],
  group: number,
  fromBack: boolean
): void {
  let rest = [...items];
  while (rest.length > 0) {
    let best: { block: Arrangement; at: { x: number; y: number } } | null = null;
    for (const block of arrangements(rest, space, true)) {
      let [lo, hi] = [0, block.spots.length];
      let found: { x: number; y: number } | null = null;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        const at = firstFit(state, space, prefix(block, mid), { fromBack });
        if (at) [lo, found] = [mid, at];
        else hi = mid - 1;
      }
      const part = prefix(block, lo);
      if (found && (best === null || area(part) > area(best.block)))
        best = { block: part, at: found };
    }
    if (best) {
      placeBlock(state, space, best.block, best.at, group);
      const done = new Set(best.block.spots.map((s) => s.item));
      rest = rest.filter((item) => !done.has(item));
      continue;
    }
    // The first bin of every row-up is this one, so it fits no free spot.
    const [item, ...others] = [...rest].sort(byRank);
    rest = others;
    const fit = arrangements([item], space, true)
      .map((block) => ({ block, at: firstFit(state, space, block, { relaxed: true, fromBack }) }))
      .find((candidate) => candidate.at !== null);
    if (fit?.at) placeBlock(state, space, fit.block, fit.at, group);
    else state.unplaced.push(item);
  }
}

const xOverlap = (a: CellRect, b: CellRect): boolean => a.x < b.x + b.width && b.x < a.x + a.width;

/**
 * Lower is better, compared in order: bins left out, extra blocks, a group's
 * less-used bin not wholly behind its more-used one, gaps held inside
 * blocks, a taller or less-used bin in front of another, then how far each
 * bin sits from its own edge of the drawer (the back for a `back` group, else
 * the front), and how far right. With `compact`, a less-used bin wholly in
 * front of a more-used one and then the exposure come right after the extra
 * blocks, and exposure takes the place of the held gaps.
 */
function score(state: State, space: ZoneSpace, back: ReadonlySet<number>): number[] {
  const { placed } = state;
  spend(space.budget, placed.length * placed.length);
  let useOrder = 0;
  let wrongWay = 0;
  let inversions = 0;
  let reach = 0;
  let right = 0;
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i];
    const area = a.rect.width * a.rect.depth;
    const fromEdge = back.has(a.item.group) ? space.rows - a.rect.y - a.rect.depth : a.rect.y;
    reach += area * (2 * fromEdge + a.rect.depth);
    right += area * (2 * a.rect.x + a.rect.width);
    for (let j = i + 1; j < placed.length; j++) {
      const b = placed[j];
      if (a.item.group === b.item.group && a.item.use !== b.item.use) {
        const [more, less] = a.item.use < b.item.use ? [a, b] : [b, a];
        if (less.rect.y < more.rect.y + more.rect.depth) useOrder++;
        if (less.rect.y + less.rect.depth <= more.rect.y) wrongWay++;
      }
      if (!xOverlap(a.rect, b.rect)) continue;
      const [front, rear] =
        a.rect.y + a.rect.depth <= b.rect.y
          ? [a, b]
          : b.rect.y + b.rect.depth <= a.rect.y
            ? [b, a]
            : [];
      if (front && rear) {
        const order = front.item.use - rear.item.use || front.item.height - rear.item.height;
        if (order > 0) inversions++;
      }
    }
  }
  const extra = [...state.blocks.values()].reduce((sum, n) => sum + n - 1, 0);
  const rest = [useOrder, state.held, inversions, reach, right];
  return space.compact
    ? [state.unplaced.length, extra, wrongWay, state.exposure, useOrder, inversions, reach, right]
    : [state.unplaced.length, extra, ...rest];
}

const compareScores = (a: readonly number[], b: readonly number[]): number => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

/**
 * Packs each group into one block of straight rows where it can. Groups go
 * in order of use, then height, or with `compact`, front groups before back
 * groups and the largest first. A group with more occasional than everyday
 * bins fills from the back, the others from the front. A beam keeps the best
 * few drawers after each group, by `score`, and all of them come back, best
 * first, so a layer above can choose.
 */
export function packZones(items: readonly ZoneItem[], space: ZoneSpace): ZonePack[] {
  const start: State = {
    occ: new Uint8Array(space.cols * space.rows),
    placed: [],
    unplaced: [],
    blocks: new Map(),
    held: 0,
    exposure: 0,
    sats: new Map(),
  };
  const groups = new Map<number, ZoneItem[]>();
  for (const item of items) {
    const fitsAtAll =
      (item.width <= space.cols && item.depth <= space.rows) ||
      (!item.fixed && item.depth <= space.cols && item.width <= space.rows);
    if (!fitsAtAll) start.unplaced.push(item);
    else groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  }
  const weigh = (group: readonly ZoneItem[], of: (i: ZoneItem) => number): number => {
    const area = group.reduce((sum, i) => sum + i.width * i.depth, 0);
    return group.reduce((sum, i) => sum + of(i) * i.width * i.depth, 0) / area;
  };
  const count = (group: readonly ZoneItem[], use: number): number =>
    group.filter((i) => i.use === use).length;
  const leansBack = (group: readonly ZoneItem[]): number =>
    count(group, 2) > count(group, 0) ? 1 : 0;
  const area = (group: readonly ZoneItem[]): number =>
    group.reduce((sum, i) => sum + i.width * i.depth, 0);
  const order = [...groups].sort(([g, a], [h, b]) =>
    space.compact
      ? leansBack(a) - leansBack(b) || area(b) - area(a) || g - h
      : weigh(a, (i) => i.use) - weigh(b, (i) => i.use) ||
        weigh(a, (i) => i.height) - weigh(b, (i) => i.height) ||
        g - h
  );
  const back = new Set(order.filter(([, m]) => leansBack(m) === 1).map(([g]) => g));
  let beam: State[] = [start];
  for (const [group, members] of order) {
    const fromBack = back.has(group);
    const whole = [
      ...frontier(arrangements(members, space, true), space.rows),
      ...(new Set(members.map((m) => m.use)).size > 1
        ? frontier(arrangements(members, space, false), space.rows)
        : []),
    ];
    const next: { state: State; score: number[] }[] = [];
    for (const state of beam) {
      let any = false;
      for (const block of whole) {
        const at = firstFit(state, space, block, { fromBack });
        if (at === null) continue;
        const child = cloneState(state, space);
        placeBlock(child, space, block, at, group);
        next.push({ state: child, score: score(child, space, back) });
        any = true;
      }
      if (!any) {
        const child = cloneState(state, space);
        placeInParts(child, space, members, group, fromBack);
        next.push({ state: child, score: score(child, space, back) });
      }
    }
    beam = next
      .map((entry, index) => ({ ...entry, index }))
      .sort((a, b) => compareScores(a.score, b.score) || a.index - b.index)
      .slice(0, BEAM)
      .map((entry) => entry.state);
  }

  return beam.map((state) => ({
    placed: state.placed,
    unplaced: state.unplaced,
    split: new Map([...state.blocks].filter(([, blocks]) => blocks > 1)),
  }));
}
