/**
 * How much text a host holds, and how deep a label tab must be to hold more.
 *
 * Both answers come from the same fit that renders the caption, so the panel
 * can offer a deeper tab or limit the stroke fix without its own text metrics.
 */

import type { BinParams } from '@/shared/types/bin';
import { planLabelTabLayout, tabDepthPatch } from '@/shared/utils/labelTabPlan';
import type { PlannedTabRow, TabLayout, TabSlot } from '@/shared/utils/labelTabPlan';
import { LABEL_TAB_DEPTH_MAX_MM } from '@/shared/constants/labelPlates';
import { planTextForHost } from './textBuilder';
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
 * Whether a host is too short for one line at the style's smallest size,
 * however short the caption. A fit reserves the font's whole ascent and
 * descent whatever the letters, so one letter on an unbounded width tests the
 * height alone.
 */
export function tooShortForLine(host: TextHostOptions): boolean {
  const { sharedSizeMm: _shared, ...rest } = host;
  return (
    planTextForHost({ ...rest, text: 'M', availW: UNBOUNDED_WIDTH_MM, allowWrap: false }) === null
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

/**
 * For each compartment (or row) in `cellIds`, the shallowest whole-mm tab
 * depth deeper than the current one at which every shelf it has passes
 * `holds`. A cell no accepted depth serves is absent from the result.
 *
 * A depth that drops any tab the current depth builds is never offered. Each
 * guard that drops one drops it at every deeper depth too, so the search ends
 * at the first such depth.
 */
export function deeperTabDepthsMm(
  params: BinParams,
  dims: TabHostDims,
  cellIds: readonly number[],
  holds: (slot: TabSlot, availD: number, row: PlannedTabRow) => boolean
): Map<number, number> {
  const found = new Map<number, number>();
  const plan = (depth: number): TabLayout | null =>
    planLabelTabLayout(
      { ...params, label: { ...params.label, ...tabDepthPatch(params.label, depth) } },
      dims.innerW,
      dims.innerD,
      dims.wallHeight,
      dims.wallThickness
    );
  const current = plan(params.label.depth);
  if (!current) return found;
  const slots = slotCount(current);
  const ceiling = Math.min(LABEL_TAB_DEPTH_MAX_MM, Math.floor(dims.innerD - 1));
  for (let depth = Math.floor(params.label.depth) + 1; depth <= ceiling; depth++) {
    if (found.size === cellIds.length) break;
    const layout = plan(depth);
    if (!layout || slotCount(layout) < slots) break;
    for (const cellId of cellIds) {
      if (found.has(cellId)) continue;
      const shelves = layout.plannedRows.flatMap((row) =>
        row.slots
          .filter((slot) => slot.cellId === cellId)
          .map((slot) => ({ slot, row, availD: layout.dims.tabDepth - row.textInset }))
      );
      if (
        shelves.length > 0 &&
        shelves.every(({ slot, availD, row }) => holds(slot, availD, row))
      ) {
        found.set(cellId, depth);
      }
    }
  }
  return found;
}
