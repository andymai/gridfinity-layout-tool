import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { drawerOutlineSchema } from '@/core/cqrs/validation/outlineSchema';
import { normalizeDrawerOutline } from '@/shared/utils/drawerOutline';
import { flattenOutline } from '@/shared/utils/drawerOutlineGeometry';
import type { Layout } from '@/core/types';
import { migrateLayoutFields } from '@/shared/utils/layoutMigration';
import {
  READER_LIMITS,
  formatMyLayouts,
  formatReadMyLayout,
  myLayoutsData,
  readMyLayoutData,
} from '../contract/reader';
import type { FolderRef } from '../contract/folders';
import type { MyLayoutData, MyLayoutsData, ReadMyLayoutData } from '@/agent/contract/reader';
import type { ToolOutput } from '../contract/tool';
import { day, summarizeLayout } from './layoutSummary';

/** A layout as the sync store holds it. The server checked it when the app saved it. */
export interface StoredLayout {
  readonly id: string;
  readonly modifiedAt: number;
  readonly layout: unknown;
}

type Listed = MyLayoutsData['layouts'][number];
/** The folders of the account by id, from `folderRefs`. Absent when the caller read none. */
type Folders = ReadonlyMap<string, FolderRef>;

export const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function listed(stored: StoredLayout, folders: Folders | undefined): Listed | null {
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
    ...(folders === undefined
      ? {}
      : {
          // A folder that the account does not have reads as the top level, as it does in the app.
          folder: (typeof layout?.folderId === 'string' && folders.get(layout.folderId)) || null,
        }),
  });
  return entry.success ? entry.data : null;
}

const within = (value: unknown, least: number, most: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;

// The summary walks the cells of each placed bin and tests each cell against
// the drawer outline. The sync server keeps any finite number, so a layout
// whose walk the app's own limits do not bound gets no summary.
const BINS_MAX = 10_000;
const AREA_FACTOR_MAX = 4;
const OUTLINE_POINTS_MAX = 4096;

function outlineWorkable(outline: unknown): boolean {
  if (outline === undefined) return true;
  const checked = drawerOutlineSchema.safeParse(outline);
  return checked.success && flattenOutline(checked.data).length <= OUTLINE_POINTS_MAX;
}

export function workable(layout: Record<string, unknown>): boolean {
  const drawer = record(layout.drawer);
  const { bins, layers, categories } = layout;
  if (
    drawer === null ||
    !outlineWorkable(drawer.outline) ||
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
    if (bin === null) return false;
    if (bin.layerId === STAGING_ID) continue;
    if (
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

// The app clips or drops an outline past the drawer when it loads a layout,
// and the sync store keeps the outline as an older app saved it.
export const asLoaded = (layout: Record<string, unknown>): Layout =>
  normalizeDrawerOutline(migrateLayoutFields(layout) as Layout);

/** The list for `list_my_layouts`. `total` counts each saved layout, also one that is not in `stored`. */
export function listStoredLayouts(
  total: number,
  stored: readonly StoredLayout[],
  folders?: Folders
): ToolOutput<MyLayoutsData> {
  const layouts = [...stored]
    .sort((a, b) => b.modifiedAt - a.modifiedAt)
    .slice(0, READER_LIMITS.LAYOUTS)
    .flatMap((one) => listed(one, folders) ?? []);
  const data = { total: Math.min(Math.max(total, layouts.length), READER_LIMITS.COUNT), layouts };
  return { isError: false, content: formatMyLayouts(data), data };
}

type ReadBin = MyLayoutData['bins'][number];

function withoutUnknownSize(bin: ReadBin): ReadBin {
  if (bin.design === undefined) return bin;
  const { outsideMm: _needsDesignFacts, ...rest } = bin;
  return rest;
}

/** The result for `read_my_layout`: the layout, or null for one that is not there or that no reader can show. */
export function readStoredLayout(stored: StoredLayout | null): ToolOutput<ReadMyLayoutData> {
  const none: ReadMyLayoutData = { layout: null };
  const layout = record(stored?.layout);
  let data = none;
  if (stored !== null && layout !== null && workable(layout)) {
    try {
      const summary = summarizeLayout(asLoaded(layout), stored.modifiedAt);
      const bins = summary.bins.map(withoutUnknownSize);
      const checked = readMyLayoutData.safeParse({ layout: { ...summary, bins } });
      if (checked.success) data = checked.data;
    } catch {
      data = none;
    }
  }
  return { isError: false, content: formatReadMyLayout(data), data };
}
