import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import type { Layout } from '@/core/types';
import { migrateLayoutFields } from '@/shared/utils/layoutMigration';
import {
  READER_LIMITS,
  formatMyLayouts,
  formatReadMyLayout,
  myLayoutsData,
  readMyLayoutData,
} from '../contract/reader';
import type { MyLayoutsData, ReadMyLayoutData } from '../contract/reader';
import type { ToolOutput } from '../contract/tool';
import { day, summarizeLayout } from './layoutSummary';

/** A layout as the sync store holds it. The server checked it when the app saved it. */
export interface StoredLayout {
  readonly id: string;
  readonly modifiedAt: number;
  readonly layout: unknown;
}

type Listed = MyLayoutsData['layouts'][number];

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function listed(stored: StoredLayout): Listed | null {
  const layout = record(stored.layout);
  const drawer = record(layout?.drawer);
  const bins: unknown[] = Array.isArray(layout?.bins) ? layout.bins : [];
  const entry = myLayoutsData.shape.layouts.element.safeParse({
    id: stored.id,
    name: typeof layout?.name === 'string' ? layout.name.slice(0, 64) : '',
    // The server does not know which layout is open on a device.
    active: false,
    grid: { width: drawer?.width, depth: drawer?.depth, height: drawer?.height },
    bins: bins.filter((bin) => record(bin)?.layerId !== STAGING_ID).length,
    layers: Array.isArray(layout?.layers) ? layout.layers.length : 0,
    modified: day(stored.modifiedAt),
  });
  return entry.success ? entry.data : null;
}

const within = (value: unknown, least: number, most: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;

// The sync server keeps any finite number, so a layout outside the app's own
// limits gets no summary.
const BINS_MAX = 10_000;
const AREA_FACTOR_MAX = 4;

function workable(layout: Record<string, unknown>): boolean {
  const drawer = record(layout.drawer);
  const { bins, layers, categories } = layout;
  if (
    drawer === null ||
    !within(drawer.width, CONSTRAINTS.GRID_MIN, CONSTRAINTS.GRID_MAX) ||
    !within(drawer.depth, CONSTRAINTS.GRID_MIN, CONSTRAINTS.GRID_MAX) ||
    !Array.isArray(layers) ||
    layers.length < CONSTRAINTS.LAYERS_MIN ||
    layers.length > CONSTRAINTS.LAYERS_MAX ||
    !Array.isArray(categories) ||
    !Array.isArray(bins) ||
    bins.length > BINS_MAX
  ) {
    return false;
  }
  let area = 0;
  for (const value of bins) {
    const bin = record(value);
    if (
      bin === null ||
      !within(bin.x, 0, CONSTRAINTS.GRID_MAX) ||
      !within(bin.y, 0, CONSTRAINTS.GRID_MAX) ||
      !within(bin.width, CONSTRAINTS.GRID_MIN, CONSTRAINTS.GRID_MAX) ||
      !within(bin.depth, CONSTRAINTS.GRID_MIN, CONSTRAINTS.GRID_MAX)
    ) {
      return false;
    }
    area += bin.width * bin.depth;
  }
  return area <= drawer.width * drawer.depth * layers.length * AREA_FACTOR_MAX;
}

// The app's count walks cells from each bin, its slant supports and the
// drawer outline, with no bound of its own. On the server the count stays in a
// grid of the drawer's size: a cell is free when no bin of the first layer
// covers it. It leaves out the outline of a shaped drawer and slant supports.
function freeCellsInBounds(layout: Layout): number {
  const across = Math.round(layout.drawer.width * 2);
  const deep = Math.round(layout.drawer.depth * 2);
  const taken = new Uint8Array(across * deep);
  const first = layout.layers[0].id;
  const cell = (value: number, most: number): number => Math.min(Math.max(value, 0), most);
  for (const bin of layout.bins) {
    if (bin.layerId !== first) continue;
    const x1 = cell(Math.ceil((bin.x + bin.width) * 2), across);
    const y1 = cell(Math.ceil((bin.y + bin.depth) * 2), deep);
    for (let x = cell(Math.floor(bin.x * 2), across); x < x1; x++) {
      for (let y = cell(Math.floor(bin.y * 2), deep); y < y1; y++) taken[y * across + x] = 1;
    }
  }
  return taken.reduce((free, one) => free + (one === 0 ? 1 : 0), 0) / 4;
}

/** The list for `list_my_layouts`. `total` counts each saved layout, also one that is not in `stored`. */
export function listStoredLayouts(
  total: number,
  stored: readonly StoredLayout[]
): ToolOutput<MyLayoutsData> {
  const layouts = [...stored]
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .slice(0, READER_LIMITS.LAYOUTS)
    .flatMap((one) => listed(one) ?? []);
  const data = { total: Math.min(Math.max(total, layouts.length), READER_LIMITS.COUNT), layouts };
  return { isError: false, content: formatMyLayouts(data), data };
}

/** The result for `read_my_layout`: the layout, or null for one that is not there or that no reader can show. */
export function readStoredLayout(stored: StoredLayout | null): ToolOutput<ReadMyLayoutData> {
  const none: ReadMyLayoutData = { layout: null };
  const layout = record(stored?.layout);
  let data = none;
  if (stored !== null && layout !== null && workable(layout)) {
    try {
      const summary = summarizeLayout(
        migrateLayoutFields(layout) as Layout,
        stored.modifiedAt,
        freeCellsInBounds
      );
      const checked = readMyLayoutData.safeParse({ layout: summary });
      if (checked.success) data = checked.data;
    } catch {
      data = none;
    }
  }
  return { isError: false, content: formatReadMyLayout(data), data };
}
