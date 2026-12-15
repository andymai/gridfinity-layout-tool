/**
 * How much text a host holds, and how deep a label tab must be to hold more.
 *
 * Both answers come from the same fit that renders the caption, so the panel
 * can offer a deeper tab or limit the stroke fix without its own text metrics.
 */

import { resolveTextStyle, splitTextLines, TEXT_MAX_LINES } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { hostMarginMm } from '@/shared/utils/typePlan';
import { planLabelTabLayout } from '@/shared/utils/labelTabPlan';
import { tabDepthPatch } from '@/shared/utils/labelTabDepth';
import type { PlannedTabRow, TabLayout, TabSlot } from '@/shared/utils/labelTabPlan';
import { LABEL_TAB_DEPTH_MAX_MM } from '@/shared/constants/labelPlates';
import { fitTextSize, planTextForHost } from './textBuilder';
import type { TextHostOptions } from './textBuilder';

const ROOM_FLOOR_MM = 0.5;
const ROOM_PRECISION_MM = 0.01;
const UNBOUNDED_WIDTH_MM = 1e4;

/** Whether a caption fits its host at exactly this size, wrapping as the build would. */
export function fitsAtMm(host: TextHostOptions, sizeMm: number): boolean {
  const { sharedSizeMm: _shared, style, ...rest } = host;
  const { fontSizeOverride: _override, ...own } = style;
  return (
    planTextForHost({
      ...rest,
      style: {
        ...own,
        sizeMode: 'fixed',
        fixedSize: sizeMm,
        minFontSize: sizeMm,
        snapToScale: false,
      },
    }) !== null
  );
}

/**
 * The largest size at which a caption fits its host, in mm; 0 when none does.
 * The style's own sizing and any group size are set aside: this is the ceiling
 * the host puts on the caption, which no size setting can pass. A search on
 * the fit itself, because a lower smallest size changes how a fit wraps.
 */
export function textRoomMm(host: TextHostOptions): number {
  if (!fitsAtMm(host, ROOM_FLOOR_MM)) return 0;
  let lo = ROOM_FLOOR_MM;
  let hi = 2 * Math.max(host.availD, ROOM_FLOOR_MM);
  while (hi - lo > ROOM_PRECISION_MM) {
    const mid = (lo + hi) / 2;
    if (fitsAtMm(host, mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Whether a host is too short for the caption's lines at the style's smallest
 * size, however short they are. A fit reserves the font's whole ascent and
 * descent whatever the letters, so one letter a line, on an unbounded width
 * with the host's own margin, tests the height alone.
 */
export function tooShortForLine(host: TextHostOptions): boolean {
  const { sharedSizeMm: _shared, style, ...rest } = host;
  const lines = Math.max(1, Math.min(TEXT_MAX_LINES, splitTextLines(host.text.trim()).length));
  return (
    planTextForHost({
      ...rest,
      style: { ...style, margin: hostMarginMm(style.margin, host.availW, host.availD) },
      text: Array.from({ length: lines }, () => 'M').join('\n'),
      availW: UNBOUNDED_WIDTH_MM,
      allowWrap: false,
    }) === null
  );
}

export interface TabHostDims {
  readonly innerW: number;
  readonly innerD: number;
  readonly wallHeight: number;
  readonly wallThickness: number;
}

const slotCount = (layout: TabLayout): number =>
  layout.plannedRows.reduce((sum, row) => sum + row.slots.length, 0);

/** A tab depth to offer, and the compartments (or rows) it serves. */
export interface DeeperTabs {
  readonly depthMm: number;
  readonly cells: ReadonlySet<number>;
}

interface Shelf {
  readonly slot: TabSlot;
  readonly row: PlannedTabRow;
  readonly availD: number;
}

const shelvesOf = (layout: TabLayout, cellId: number): Shelf[] =>
  layout.plannedRows.flatMap((row) =>
    row.slots
      .filter((slot) => slot.cellId === cellId)
      .map((slot) => ({ slot, row, availD: layout.dims.tabDepth - row.textInset }))
  );

/**
 * The one whole-mm tab depth, deeper than the current one, that serves the
 * most compartments (or rows) in `cellIds`, the shallowest on a tie. A cell is
 * served when every shelf it has passes `holds`. Undefined when no depth
 * serves one.
 *
 * A depth that drops a tab, or a caption that prints now, is never offered: a
 * deeper tab can take a larger margin, which leaves a long word less width.
 * Each guard that drops a tab drops it at every deeper depth too, so the
 * search ends at the first such depth.
 */
export function deeperTabDepth(
  params: BinParams,
  dims: TabHostDims,
  cellIds: readonly number[],
  holds: (slot: TabSlot, availD: number, row: PlannedTabRow) => boolean
): DeeperTabs | undefined {
  const plan = (depth: number): TabLayout | null =>
    planLabelTabLayout(
      { ...params, label: { ...params.label, ...tabDepthPatch(params, dims.wallHeight, depth) } },
      dims.innerW,
      dims.innerD,
      dims.wallHeight,
      dims.wallThickness
    );
  const current = plan(params.label.depth);
  if (!current) return undefined;
  const style = resolveTextStyle(params.textDefaults, params.label.textStyle);
  const prints = (shelf: Shelf): boolean =>
    fitTextSize({
      text: shelf.slot.text,
      style,
      availW: shelf.slot.tabWidth,
      availD: shelf.availD,
    }) !== null;
  const wanted = new Set(cellIds);
  const printing = [
    ...new Set(current.plannedRows.flatMap((row) => row.slots.map((slot) => slot.cellId))),
  ].filter((cellId) => {
    if (wanted.has(cellId)) return false;
    const shelves = shelvesOf(current, cellId).filter((shelf) => shelf.slot.text.trim());
    return shelves.length > 0 && shelves.every(prints);
  });

  const slots = slotCount(current);
  const ceiling = Math.min(LABEL_TAB_DEPTH_MAX_MM, Math.floor(dims.innerD - 1));
  let best: DeeperTabs | undefined;
  for (let depth = Math.floor(params.label.depth) + 1; depth <= ceiling; depth++) {
    const layout = plan(depth);
    if (!layout || slotCount(layout) < slots) break;
    const served = new Set(
      cellIds.filter((cellId) => {
        const shelves = shelvesOf(layout, cellId);
        return (
          shelves.length > 0 && shelves.every(({ slot, availD, row }) => holds(slot, availD, row))
        );
      })
    );
    if (served.size <= (best?.cells.size ?? 0)) continue;
    if (!printing.every((cellId) => shelvesOf(layout, cellId).every(prints))) continue;
    best = { depthMm: depth, cells: served };
    if (served.size === wanted.size) break;
  }
  return best;
}
