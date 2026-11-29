import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { err, isOk, ok, validationImportFailed } from '@/core/result';
import type { Result, StorageError, ValidationImportError } from '@/core/result';
import type { DesignSummary } from '@/core/storage/designStorePort';
import type { Layout } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { drawerFrameExtent } from '@/shared/utils/outlineFrame';
import {
  DESIGN_READER_LIMITS,
  listMyDesignsInput,
  readMyBaseplateInput,
  readMyDesignInput,
} from '@/agent/contract';
import { readMyCutoutsInput } from '@/agent/contract/cutoutReader';
import type { ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { readCutouts } from './cutouts';
import type {
  DesignReaderToolName,
  MyBaseplateData,
  MyDesignData,
  MyDesignsData,
  ReadMyBaseplateData,
  ReadMyDesignData,
} from '@/agent/contract';

/** The design that the bin designer shows, with edits that autosave has not stored yet. */
export interface OpenDesign {
  /** Null while the design is not saved yet. */
  readonly id: string | null;
  readonly name: string;
  /** Absent for a design that is not a parametric bin, such as a tool rack. */
  readonly params?: unknown;
  /** The floor inside the walls that the pockets sit on, in mm, for a parametric bin. */
  readonly board?: {
    readonly width: number;
    readonly depth: number;
    readonly shaped: boolean;
    /** Only a solid bin cuts its pockets. */
    readonly solid: boolean;
    /** The print has a lid. */
    readonly lid: boolean;
  };
}

/** One saved design, as the design store loads it. */
export interface SavedDesignRead {
  readonly id: string;
  readonly name: string;
  /** After migration; absent for a design that is not a parametric bin. */
  readonly params?: unknown;
  readonly updatedAt?: string;
}

/** Where the design and baseplate reads get the reader's data. */
export interface DesignReaderSource {
  /** Every saved design, with its params after migration. */
  designs(): Promise<Result<readonly DesignSummary[], StorageError>>;
  /** One saved design by id, or null when there is none. */
  design(id: string): Promise<Result<SavedDesignRead | null, StorageError>>;
  /** The design open in the bin designer, or null outside it. */
  openDesign(): OpenDesign | null;
  /** The reader's own layout open in the layout editor, or null for a plan or a shared one. */
  openLayout(): Layout | null;
}

const LEFT_OUT = new Set(['meshAssets']);
const encoder = new TextEncoder();
const bytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;
const clip = (text: string, max: number): string => text.slice(0, max);

function day(iso: string | undefined): string | null {
  if (iso === undefined) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const text = date.toISOString();
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

interface Settings {
  readonly settings: Record<string, unknown>;
  readonly cut: { path: string; total: number }[];
}

// Plain JSON within the contract's bounds: a long list keeps its first items
// and is named in `cut`, so the model knows that it sees part of it.
function plain(value: unknown, path: string, depth: number, cut: Settings['cut']): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return clip(value, DESIGN_READER_LIMITS.STRING);
  if (depth >= DESIGN_READER_LIMITS.DEPTH - 1) return null;
  if (Array.isArray(value)) {
    if (value.length > DESIGN_READER_LIMITS.LIST_ITEMS && cut.length < DESIGN_READER_LIMITS.CUT) {
      cut.push({
        path: clip(path, DESIGN_READER_LIMITS.CUT_PATH),
        total: Math.min(value.length, 100_000),
      });
    }
    return value
      .slice(0, DESIGN_READER_LIMITS.LIST_ITEMS)
      .map((item, i) => plain(item, `${path}.${i}`, depth + 1, cut));
  }
  if (typeof value !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value).slice(0, DESIGN_READER_LIMITS.KEYS)) {
    if (item === undefined || typeof item === 'function') continue;
    out[clip(key, DESIGN_READER_LIMITS.KEY)] = plain(
      item,
      path === '' ? key : `${path}.${key}`,
      depth + 1,
      cut
    );
  }
  return out;
}

function settingsOf(params: unknown): Settings {
  const cut: Settings['cut'] = [];
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    return { settings: {}, cut };
  }
  const kept = Object.fromEntries(Object.entries(params).filter(([key]) => !LEFT_OUT.has(key)));
  return { settings: plain(kept, '', 0, cut) as Record<string, unknown>, cut };
}

// Over the byte budget, the largest settings go first, and each one that
// goes is named, so the model can say what it did not see.
function withinBudget(data: MyDesignData): MyDesignData {
  let fitted = data;
  const over = (): boolean => bytes({ design: fitted, missing: null }) > DESIGN_READER_LIMITS.BYTES;
  while (over()) {
    const entries = Object.entries(fitted.settings);
    if (entries.length === 0) break;
    const [largest] = entries.reduce((a, b) => (bytes(b[1]) > bytes(a[1]) ? b : a));
    fitted = {
      ...fitted,
      settings: Object.fromEntries(entries.filter(([key]) => key !== largest)),
      cut: fitted.cut.filter(
        (entry) => entry.path !== largest && !entry.path.startsWith(`${largest}.`)
      ),
      omitted: [...fitted.omitted, largest],
    };
  }
  return fitted;
}

const linkedTo = (layout: Layout | null, id: string | null): number =>
  layout === null || id === null
    ? 0
    : layout.bins.filter((bin) => bin.linkedDesignId === id).length;

export function summarizeDesign(
  design: OpenDesign,
  options: { open: boolean; modified?: string; layout: Layout | null }
): MyDesignData {
  const { settings, cut } = settingsOf(design.params);
  return withinBudget({
    id: design.id === null ? null : clip(design.id, 64),
    name: clip(design.name, 64),
    open: options.open,
    modified: day(options.modified),
    linkedBins: linkedTo(options.layout, design.id),
    settings,
    cut,
    omitted: [],
  });
}

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000;

function footprint(params: unknown): MyDesignsData['designs'][number]['size'] {
  if (params === null || typeof params !== 'object') return null;
  const { width, depth, height } = params as Record<string, unknown>;
  return isSize(width) && isSize(depth) && isSize(height) ? { width, depth, height } : null;
}

export function summarizeDesigns(
  designs: readonly DesignSummary[],
  open: OpenDesign | null,
  layout: Layout | null
): MyDesignsData {
  const recent = [...designs]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, DESIGN_READER_LIMITS.DESIGNS);
  return {
    total: designs.length,
    designs: recent.map((design) => ({
      id: clip(design.id, 64),
      name: clip(design.name, 64),
      open: open !== null && open.id === design.id,
      size: design.params === undefined ? null : footprint(design.params),
      linkedBins: linkedTo(layout, design.id),
      modified: day(design.updatedAt),
    })),
  };
}

export function summarizeBaseplate(layout: Layout): MyBaseplateData {
  const measured = layout.drawer.measuredMm;
  const stored = migrateBaseplateParams(layout.baseplateParams);
  const { settings, cut } = settingsOf(stored);
  // As the generator sizes it: a plate apart from its layout keeps its own grid.
  const synced = stored.syncWithLayout !== false;
  const width = synced ? layout.drawer.width : (stored.baseplateWidth ?? layout.drawer.width);
  const depth = synced ? layout.drawer.depth : (stored.baseplateDepth ?? layout.drawer.depth);
  const pitchY = effectiveGridUnitMmY(layout);
  // A drawer's shape, not the padded grid, sets the plate where it reaches it.
  const shaped = drawerFrameExtent(layout.drawer, stored, layout.gridUnitMm, pitchY);
  return {
    layout: clip(layout.name, 64),
    grid: { width, depth },
    pitchMm: { x: layout.gridUnitMm, y: pitchY },
    ...(measured ? { drawerMm: { width: measured.width, depth: measured.depth } } : {}),
    printBedMm: { width: layout.printBedSize, depth: layout.printBedDepth ?? layout.printBedSize },
    plateMm: {
      width:
        shaped?.widthMm ?? width * layout.gridUnitMm + stored.paddingLeft + stored.paddingRight,
      depth: shaped?.depthMm ?? depth * pitchY + stored.paddingFront + stored.paddingBack,
    },
    settings,
    cut,
  };
}

export type DesignReaderData =
  MyDesignsData | ReadMyDesignData | ReadMyBaseplateData | ReadMyCutoutsData;

async function readDesign(
  source: DesignReaderSource,
  designId: string | undefined
): Promise<Result<ReadMyDesignData, StorageError>> {
  const open = source.openDesign();
  const layout = source.openLayout();
  if (open !== null && (designId === undefined || designId === open.id)) {
    if (open.params === undefined) return ok({ design: null, missing: 'notBin' });
    // Only the saved date comes from storage; the open design's edits are newer.
    const stored = open.id === null ? null : await source.design(open.id);
    const modified = stored !== null && isOk(stored) ? stored.value?.updatedAt : undefined;
    return ok({
      design: summarizeDesign(open, { open: true, modified, layout }),
      missing: null,
    });
  }
  if (designId === undefined) return ok({ design: null, missing: 'notOpen' });
  const loaded = await source.design(designId);
  if (!isOk(loaded)) return loaded;
  const saved = loaded.value;
  if (saved === null) return ok({ design: null, missing: 'notFound' });
  if (saved.params === undefined) return ok({ design: null, missing: 'notBin' });
  return ok({
    design: summarizeDesign(
      { id: saved.id, name: saved.name, params: saved.params },
      { open: false, modified: saved.updatedAt, layout }
    ),
    missing: null,
  });
}

/** Runs one design or baseplate read on the reader's data, for the panel to show and then send once allowed. */
export async function runDesignReaderTool(
  source: DesignReaderSource,
  name: DesignReaderToolName,
  input: unknown
): Promise<Result<DesignReaderData, ValidationImportError | StorageError>> {
  if (name === 'list_my_designs') {
    if (!listMyDesignsInput.safeParse(input).success)
      return err(validationImportFailed(['No input.']));
    const listed = await source.designs();
    return isOk(listed)
      ? ok(summarizeDesigns(listed.value, source.openDesign(), source.openLayout()))
      : listed;
  }
  if (name === 'read_my_design') {
    const parsed = readMyDesignInput.safeParse(input);
    if (!parsed.success) return err(validationImportFailed(['Give a designId or nothing.']));
    return readDesign(source, parsed.data.designId);
  }
  if (name === 'read_my_cutouts') {
    if (!readMyCutoutsInput.safeParse(input).success)
      return err(validationImportFailed(['No input.']));
    return ok(readCutouts(source.openDesign()));
  }
  if (!readMyBaseplateInput.safeParse(input).success)
    return err(validationImportFailed(['No input.']));
  const layout = source.openLayout();
  return ok({ baseplate: layout === null ? null : summarizeBaseplate(layout) });
}
