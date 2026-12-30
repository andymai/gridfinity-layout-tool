import { err, ok, validationImportFailed } from '@/core/result';
import { isOk } from '@/core/result';
import type { Result, StorageError, ValidationImportError } from '@/core/result';
import type { PrinterSettings } from '@/core/storage';
import type { Bin, Layout, LayoutLibrary } from '@/core/types';
import { shownEditTime } from '@/shared/utils/editStamp';
import { clip, day, summarizeLayout } from '../changes/layoutSummary';
import {
  READER_LIMITS,
  appReadMyLayoutInput,
  listMyLayoutsInput,
  readMySettingsInput,
} from '@/agent/contract';
import type {
  AppReadMyLayoutData,
  MyLayoutsData,
  MySettingsData,
  ReaderToolName,
} from '@/agent/contract';
import type { LayoutMerge } from '@/agent/contract/layoutMerge';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import { readMerge } from '@/agent/reader/mergeRead';

/**
 * Where a browser read gets the reader's data: the stores in the app, or the
 * app's saved data on the docs pages.
 */
export interface ReaderSource {
  library(): Promise<Result<LayoutLibrary | null, StorageError>>;
  layout(id: string): Promise<Result<Layout | null, StorageError>>;
  settings(): Promise<Result<PrinterSettings, StorageError>>;
  /**
   * The id of the layout that the editor shows, for a source in the app: null
   * when the editor shows a layout that is not the reader's, as a shared
   * preview. Without it, the library's active layout is the open one.
   */
  openId?(): string | null;
  /** The layout that the editor shows while it is not one of the reader's own. */
  preview?(): Layout | null;
  plan?(): boolean;
  /** The ids of the bins that the editor selects, for a source in the app. */
  selected?(): readonly string[];
  /** What the layout editor shows of the open layout, for a source in the app; null in other tools. */
  screen?(): LayoutScreen | null;
  mergeCheck?(bins: readonly Bin[], layout: Layout): Promise<LayoutMerge | null>;
}

// The app opens the first entry when the stored active id matches none.
function activeId(library: LayoutLibrary): string | undefined {
  return library.entries.some((entry) => entry.id === library.activeLayoutId)
    ? library.activeLayoutId
    : library.entries[0]?.id;
}

function openId(source: ReaderSource, library: LayoutLibrary | null): string | null {
  if (source.openId) return source.openId();
  return (library === null ? undefined : activeId(library)) ?? null;
}

export function summarizeLibrary(
  library: LayoutLibrary | null,
  active: string | null = library === null ? null : (activeId(library) ?? null)
): MyLayoutsData {
  if (library === null) return { total: 0, layouts: [] };
  const recent = [...library.entries]
    .sort((a, b) => shownEditTime(b) - shownEditTime(a))
    .slice(0, READER_LIMITS.LAYOUTS);
  return {
    total: library.entries.length,
    layouts: recent.map((entry) => ({
      id: clip(entry.id, 64),
      name: clip(entry.name, 64),
      active: entry.id === active,
      grid: {
        width: entry.preview.drawerWidth,
        depth: entry.preview.drawerDepth,
        height: entry.preview.drawerHeight,
      },
      bins: entry.preview.binCount,
      layers: entry.preview.layerCount,
      modified: day(shownEditTime(entry)),
    })),
  };
}

export function summarizeSettings(settings: PrinterSettings): MySettingsData {
  return {
    measureUnit: settings.measureUnit,
    printBedMm: settings.printBedMm,
    gridUnitMm: settings.gridUnitMm,
    heightUnitMm: settings.heightUnitMm,
    nozzleMm: settings.print.nozzleSizeMm,
    layerHeightMm: settings.print.layerHeightMm,
    maxPrintHeightMm: settings.print.maxPrintHeightMm,
  };
}

export type ReaderData = MyLayoutsData | AppReadMyLayoutData | MySettingsData;

const encoder = new TextEncoder();

type ReadExtras = Pick<AppReadMyLayoutData, 'screen' | 'merge'>;

const bytesOf = (extras: ReadExtras): number =>
  Object.keys(extras).length === 0 ? 0 : encoder.encode(JSON.stringify(extras)).length;

async function mergeOf(
  source: ReaderSource,
  layout: Layout,
  ids: readonly string[] | undefined
): Promise<Pick<ReadExtras, 'merge'>> {
  if (ids === undefined) return {};
  const merge = await readMerge(
    layout,
    ids,
    async (bins, from) => (await source.mergeCheck?.(bins, from)) ?? null
  );
  return { merge };
}

/** Runs one browser read on the reader's data, for the panel to show and then send once allowed. */
export async function runReaderTool(
  source: ReaderSource,
  name: ReaderToolName,
  input: unknown
): Promise<Result<ReaderData, ValidationImportError | StorageError>> {
  if (name === 'list_my_layouts') {
    if (!listMyLayoutsInput.safeParse(input).success)
      return err(validationImportFailed(['No input.']));
    const library = await source.library();
    return isOk(library)
      ? ok(summarizeLibrary(library.value, openId(source, library.value)))
      : library;
  }
  if (name === 'read_my_layout') {
    const parsed = appReadMyLayoutInput.safeParse(input);
    if (!parsed.success) {
      return err(validationImportFailed(['Give a layoutId, mergeBins, both or nothing.']));
    }
    const { mergeBins } = parsed.data;
    const read = await source.library();
    if (!isOk(read)) return read;
    const library = read.value;
    const id = parsed.data.layoutId ?? openId(source, library);
    const shown = parsed.data.layoutId === undefined && id === null ? source.preview?.() : null;
    if (shown) {
      const selected = source.selected?.();
      const plan = source.plan?.() === true ? { plan: true as const } : {};
      const merge = await mergeOf(source, shown, mergeBins);
      const layout = summarizeLayout(shown, undefined, selected, bytesOf(merge));
      return ok({ layout, preview: true, ...plan, ...merge });
    }
    const entry = library?.entries.find((candidate) => candidate.id === id);
    if (id === null || entry === undefined) return ok({ layout: null });
    // A stored layout loads over an await, in which the reader can open and edit
    // it, so the screen and the selection come from the tick that asks for the layout.
    const onScreen = id === openId(source, library);
    const screen = onScreen ? (source.screen?.() ?? null) : null;
    const selected = onScreen ? source.selected?.() : undefined;
    const layout = await source.layout(id);
    if (!isOk(layout)) return layout;
    if (layout.value === null) return ok({ layout: null });
    const extras: ReadExtras = {
      ...(screen === null ? {} : { screen }),
      ...(await mergeOf(source, layout.value, mergeBins)),
    };
    return ok({
      layout: summarizeLayout(layout.value, shownEditTime(entry), selected, bytesOf(extras)),
      ...extras,
    });
  }
  if (!readMySettingsInput.safeParse(input).success)
    return err(validationImportFailed(['No input.']));
  const settings = await source.settings();
  return isOk(settings) ? ok(summarizeSettings(settings.value)) : settings;
}

export { summarizeLayout };
