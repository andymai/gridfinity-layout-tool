import { MAX_ARRAY_COUNT } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { ringBounds } from '@/shared/utils/cutoutOutline';
import type { RoundSizeEntry } from './catalog';
import type { LaidOutSet, LaidOutTool } from './generateToolSet';

/** What a bin takes around a set: its walls, its fit gap and the margin on each side. */
const AROUND_SET_MM = 9;
/** Keeps an exact fit from reading as too close after rounding. */
const SPARE_MM = 0.05;
/** Sets a label nearer to its own hole than to the hole in front of it. */
const ROW_EXTRA_MM = 3;

/** More than the cells of any bin. */
const OFF_BED_COST = 1e6;

export type Size = { readonly width: number; readonly depth: number };

/** What a set of a size costs the bin that it goes in: 0 when the bin holds it as it is. */
export type BinCost = (set: Size) => number;

const STANDARD_CELL: Size = {
  width: GRIDFINITY_SPEC.GRID_SIZE,
  depth: GRIDFINITY_SPEC.GRID_SIZE,
};

/**
 * For a set with no bin yet: the cells of the bin around it, and a square one
 * before a long one. A set wider than the bed only when every layout is.
 */
const newBinCost =
  (maxWidthMm: number, cellMm: Size): BinCost =>
  ({ width, depth }) => {
    const cols = Math.ceil((width + AROUND_SET_MM) / cellMm.width);
    const rows = Math.ceil((depth + AROUND_SET_MM) / cellMm.depth);
    const offBed = width > maxWidthMm ? OFF_BED_COST : 0;
    return offBed + cols * rows + Math.abs(cols - rows) / 2;
  };

export interface UprightContext {
  /** Kept between two holes: the wall and both holes' flare. */
  readonly gap: number;
  /** Kept between an engraved size and a hole. */
  readonly labelGap: number;
  readonly clearanceMm: number;
  readonly maxWidthMm: number;
  readonly binCost?: BinCost;
  /** The grid cell to count by when there is no `binCost`. */
  readonly cellMm?: Size;
  /** The engraved size of a key, or null when the sizes are not engraved. */
  readonly labelSize: ((key: string) => Size) | null;
  readonly cutDepth: number;
  readonly rowsAlignBy: 'centre' | 'front';
}

interface Layout {
  readonly tools: readonly LaidOutTool[];
  /** Places that the last, short rows leave open. */
  readonly spare: number;
}

/** The widest hole and the widest engraved size of one column. */
type Column = { readonly holeMm: number; readonly labelMm: number };

const boxRing = (x: number, y: number, w: number, d: number): LaidOutTool['ring'] => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];

/** The set as the generator measures it: its holes with their clearance, and its engraved sizes. */
function sizeOf({ tools }: Layout, ctx: UprightContext): Size {
  const pad = ctx.clearanceMm;
  const b = ringBounds(
    tools.flatMap(({ key, ring: [[x0, y0], , [x1, y1]], labelSpots }) => {
      const text = ctx.labelSize?.(key);
      const spot = text && labelSpots?.(text).at(0);
      return [
        ...boxRing(x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad),
        ...(spot
          ? boxRing(spot[0] - text.width / 2, spot[1] - text.depth / 2, text.width, text.depth)
          : []),
      ];
    })
  );
  return { width: b.maxX - b.minX, depth: b.maxY - b.minY };
}

/**
 * The layout that the open bin holds as it is, else the one that grows it the
 * least: of equals, the one with the fullest rows, then the squarest.
 */
function best(layouts: readonly Layout[], ctx: UprightContext): LaidOutSet | null {
  const binCost = ctx.binCost ?? newBinCost(ctx.maxWidthMm, ctx.cellMm ?? STANDARD_CELL);
  const first = layouts
    .map((layout) => {
      const size = sizeOf(layout, ctx);
      return { layout, cost: binCost(size), skew: Math.abs(size.width - size.depth) };
    })
    .sort((a, b) =>
      a.cost === b.cost ? a.layout.spare - b.layout.spare || a.skew - b.skew : a.cost - b.cost
    )
    .at(0);
  return first ? { tools: first.layout.tools, channel: null } : null;
}

const upTo = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

/**
 * Cells in a block of rows for each size, the smallest in front, with the size
 * engraved at the left end of its block. A repeat cuts whole rows only, so a
 * last short row is a part of its own.
 */
export function layOutCells(
  entries: readonly RoundSizeEntry[],
  sizes: readonly string[],
  ctx: UprightContext
): LaidOutSet | null {
  const blocks = entries.map((entry) => ({
    ...entry,
    count: sizes.filter((key) => key === entry.key).length,
    pitch: entry.diameterMm + ctx.gap,
    label: ctx.labelSize?.(entry.key) ?? null,
  }));
  const left = Math.max(
    0,
    ...blocks.map((b) => (b.label ? b.label.width + ctx.labelGap + SPARE_MM : 0))
  );

  const within = (width: number): Layout | null => {
    const tools: LaidOutTool[] = [];
    let y = 0;
    let spare = 0;
    for (const { key, count, pitch, label, diameterMm: d } of blocks) {
      const fit = Math.floor((width - left + ctx.gap + SPARE_MM) / pitch);
      const cols = Math.min(count, MAX_ARRAY_COUNT, fit);
      const full = Math.floor(count / Math.max(1, cols));
      const rest = count - full * cols;
      const rows = full + (rest > 0 ? 1 : 0);
      if (cols < 1 || rows > MAX_ARRAY_COUNT) return null;
      const depth = rows * pitch - ctx.gap;
      const band = Math.max(depth, label?.depth ?? 0);
      const y0 = y + (band - depth) / 2;
      const rowsAt = (part: string, n: number, m: number, at: number): LaidOutTool => ({
        key,
        part,
        ring: boxRing(left, at, n * pitch - ctx.gap, m * pitch - ctx.gap),
        cutDepth: ctx.cutDepth,
        hole: { x: left, y: at, diameterMm: d, cols: n, rows: m, pitch },
        labelSpots:
          label && part === key
            ? () => [[left - ctx.labelGap - SPARE_MM - label.width / 2, y0 + depth / 2]]
            : null,
      });
      tools.push(rowsAt(key, cols, full, y0));
      if (rest > 0) tools.push(rowsAt(`${key}+`, rest, 1, y0 + full * pitch));
      y += band + ctx.gap;
      spare += rows * cols - count;
    }
    return { tools, spare };
  };

  const widths = new Set(
    blocks.flatMap((b) => upTo(b.count).map((cols) => left + cols * b.pitch - ctx.gap))
  );
  return best(
    [...widths].flatMap((width) => within(width) ?? []),
    ctx
  );
}

/**
 * Drill bits in rows, the smallest at the front left, on shared columns so the
 * rows line up. Each size is engraved in front of its hole, on one line per row.
 */
export function layOutDrillBits(
  entries: readonly RoundSizeEntry[],
  ctx: UprightContext
): LaidOutSet | null {
  const bits = entries.map((entry) => ({ ...entry, label: ctx.labelSize?.(entry.key) ?? null }));
  const widest = (list: typeof bits): Column => ({
    holeMm: Math.max(...list.map((b) => b.diameterMm)),
    labelMm: Math.max(...list.map((b) => b.label?.width ?? 0)),
  });

  const inColumns = (cols: number): Layout => {
    const columns = upTo(cols).map((col) => widest(bits.filter((_, i) => i % cols === col - 1)));
    const half = ({ holeMm, labelMm }: Column): number => Math.max(holeMm, labelMm) / 2;
    const centres: number[] = [];
    columns.forEach((column, i) => {
      if (i === 0) return void centres.push(half(column));
      const before = columns[i - 1];
      const holes = (before.holeMm + column.holeMm) / 2 + ctx.gap;
      const labels = (before.labelMm + column.labelMm) / 2 + ctx.labelGap;
      centres.push(centres[i - 1] + Math.max(holes, ctx.labelSize ? labels : 0) + SPARE_MM);
    });

    const tools: LaidOutTool[] = [];
    let y = 0;
    for (let start = 0; start < bits.length; start += cols) {
      const row = bits.slice(start, start + cols);
      const holeMm = Math.max(...row.map((b) => b.diameterMm));
      const labelMm = Math.max(0, ...row.map((b) => b.label?.depth ?? 0));
      if (start > 0) y += ctx.labelSize ? ctx.labelGap + ROW_EXTRA_MM : ctx.gap;
      const labelY = y + labelMm / 2;
      const holeY = y + holeMm / 2 + (labelMm > 0 ? labelMm + ctx.labelGap + SPARE_MM : 0);
      row.forEach(({ key, diameterMm: d }, i) => {
        const at = holeY - (ctx.rowsAlignBy === 'front' ? holeMm : d) / 2;
        const x = centres[i] - d / 2;
        tools.push({
          key,
          part: key,
          ring: boxRing(x, at, d, d),
          cutDepth: ctx.cutDepth,
          hole: { x, y: at, diameterMm: d, cols: 1, rows: 1, pitch: d + ctx.gap },
          labelSpots: () => [[centres[i], labelY]],
        });
      });
      y = holeY + holeMm / 2;
    }
    return { tools, spare: Math.ceil(bits.length / cols) * cols - bits.length };
  };

  return best(upTo(bits.length).map(inColumns), ctx);
}
