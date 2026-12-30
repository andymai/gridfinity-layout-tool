import { MAX_ARRAY_COUNT } from '@/shared/types/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { RoundSizeEntry } from './catalog';
import type { LaidOutSet, LaidOutTool } from './generateToolSet';

/** What a bin takes around a set: its walls, its fit gap and the margin on each side. */
const AROUND_SET_MM = 9;
/** Keeps an exact fit from reading as too close after rounding. */
const SPARE_MM = 0.05;
/** Sets a label nearer to its own hole than to the hole in front of it. */
const ROW_EXTRA_MM = 3;

type Size = { readonly width: number; readonly depth: number };

/** The bin that a set goes in, for a set that can take more than one layout. */
export interface OpenBin {
  readonly cellMm: Size;
  /** Null when something else is in the bin. */
  readonly room: Size | null;
}

const STANDARD_BIN: OpenBin = {
  cellMm: { width: GRIDFINITY_SPEC.GRID_SIZE, depth: GRIDFINITY_SPEC.GRID_SIZE },
  room: null,
};

export interface UprightContext {
  /** Kept between two holes: the wall and both holes' flare. */
  readonly gap: number;
  /** Kept between an engraved size and a hole. */
  readonly labelGap: number;
  /** The holes' clearance on both sides, which the set's own size counts. */
  readonly padMm: number;
  readonly maxWidthMm: number;
  readonly bin?: OpenBin;
  /** The engraved size of a key, or null when the sizes are not engraved. */
  readonly labelSize: ((key: string) => Size) | null;
  readonly cutDepth: number;
}

interface Layout extends Size {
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

const cellsFor = (mm: number, cellMm: number): number => Math.ceil((mm + AROUND_SET_MM) / cellMm);
/** Read off a whole bin, so rounding must not add a cell. */
const cellsOf = (roomMm: number, cellMm: number): number =>
  Math.round((roomMm + AROUND_SET_MM) / cellMm);

/**
 * The layout that the open bin holds as it is, else the one that grows it the
 * least: of equals, the one with the fullest rows, then the squarest. A set
 * wider than the bed only when every layout is. The placement measures the real
 * bin, so counting cells here only ranks the layouts.
 */
function best(layouts: readonly Layout[], ctx: UprightContext): LaidOutSet | null {
  const onBed = layouts.filter((l) => l.width + ctx.padMm <= ctx.maxWidthMm);
  const pool = onBed.length > 0 ? onBed : layouts;
  const { cellMm, room } = ctx.bin ?? STANDARD_BIN;
  const cost = (l: Layout): number => {
    const w = l.width + ctx.padMm;
    const d = l.depth + ctx.padMm;
    if (room && w <= room.width && d <= room.depth) return 0;
    const cols = Math.max(cellsFor(w, cellMm.width), cellsOf(room?.width ?? 0, cellMm.width));
    const rows = Math.max(cellsFor(d, cellMm.depth), cellsOf(room?.depth ?? 0, cellMm.depth));
    return cols * rows + Math.abs(cols - rows) / 2;
  };
  const first = pool
    .map((l) => ({ l, cost: cost(l), skew: Math.abs(l.width - l.depth) }))
    .sort((a, b) => a.cost - b.cost || a.l.spare - b.l.spare || a.skew - b.skew)
    .at(0);
  return first ? { tools: first.l.tools, channel: null } : null;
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
    let right = 0;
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
      right = Math.max(right, left + cols * pitch - ctx.gap);
      y += band + ctx.gap;
      spare += rows * cols - count;
    }
    return { tools, width: right, depth: y - ctx.gap, spare };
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
        const [x, at] = [centres[i] - d / 2, holeY - d / 2];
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
    const spare = Math.ceil(bits.length / cols) * cols - bits.length;
    return { tools, width: centres[cols - 1] + half(columns[cols - 1]), depth: y, spare };
  };

  return best(upTo(bits.length).map(inColumns), ctx);
}
