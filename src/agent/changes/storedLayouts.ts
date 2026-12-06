import { STAGING_ID } from '@/core/constants';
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
  if (stored !== null && layout !== null) {
    try {
      const summary = summarizeLayout(migrateLayoutFields(layout) as Layout, stored.modifiedAt);
      const checked = readMyLayoutData.safeParse({ layout: summary });
      if (checked.success) data = checked.data;
    } catch {
      data = none;
    }
  }
  return { isError: false, content: formatReadMyLayout(data), data };
}
