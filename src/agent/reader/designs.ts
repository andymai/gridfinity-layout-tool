import { err, isOk, ok, validationImportFailed } from '@/core/result';
import type { Result, StorageError, ValidationImportError } from '@/core/result';
import type { DesignSummary } from '@/core/storage/designStorePort';
import type { Layout } from '@/core/types';
import {
  DESIGN_READER_LIMITS,
  SAVED_BASEPLATES_BYTES,
  SAVED_BASEPLATES_MAX,
  listMyDesignsInput,
  readMyBaseplateInput,
  readMyDesignInput,
} from '@/agent/contract';
import { readMyCutoutsInput } from '@/agent/contract/cutoutReader';
import type { BaseplateScreen } from '@/agent/contract/baseplateScreen';
import type { CutoutScreen } from '@/agent/contract/cutoutScreen';
import type { FindBuildCauseData } from '@/agent/contract/buildCause';
import type { PreviewShot, PreviewView } from '@/agent/contract/previewPicture';
import type { DesignScreen } from '@/agent/contract/designScreen';
import type { ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { summarizeBaseplate } from '../changes/baseplateSummary';
import {
  clip,
  day,
  footprint,
  otherItemOf,
  settingsOf,
  withinBudget,
} from '../changes/designSummary';
import { readCutouts } from './cutouts';
import { measuredSizesOf } from './sizes';
import type { NamedItem } from './renameItem';
import type {
  AppDesignsData,
  AppReadMyDesignData,
  DesignReaderToolName,
  MyBaseplateData,
  MyDesignData,
  PlateSplit,
  ReadMyBaseplateData,
} from '@/agent/contract';

/** The design that the bin designer shows, with edits that autosave has not stored yet. */
export interface OpenDesign {
  /** Null while the design is not saved yet. */
  readonly id: string | null;
  readonly name: string;
  /** Absent for a design that is not a parametric bin, such as a tool rack. */
  readonly params?: unknown;
  /** For a design that is not a parametric bin: its kind, envelope and structure, as stored. */
  readonly kind?: unknown;
  readonly envelope?: unknown;
  readonly structure?: unknown;
  /** The floor inside the walls that the pockets sit on, in mm, for a parametric bin. */
  readonly board?: {
    readonly width: number;
    readonly depth: number;
    readonly shaped: boolean;
    /** Only a solid bin cuts its pockets. */
    readonly solid: boolean;
  };
  readonly screen?: DesignScreen;
  /** The ids of all pockets that are selected on the 3D model. */
  readonly selectedPockets?: readonly string[];
  /** Only while the cutout editor shows the floor. */
  readonly pocketScreen?: CutoutScreen;
  /** The Find the cause search on this design, for find_build_cause; absent where nothing builds. */
  readonly findCause?: (signal: AbortSignal) => Promise<FindBuildCauseData>;
  /** A picture of the 3D preview as the reader sees it, for see_preview; absent where no preview shows. */
  readonly seePreview?: (view?: PreviewView) => Promise<PreviewShot>;
}

/** One saved design, as the design store loads it. */
export interface SavedDesignRead {
  readonly id: string;
  readonly name: string;
  /** After migration; absent for a design that is not a parametric bin. */
  readonly params?: unknown;
  readonly kind?: unknown;
  readonly envelope?: unknown;
  readonly structure?: unknown;
  readonly updatedAt?: string;
  /** The id of the design that sets this one's settings. */
  readonly variantOf?: string;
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
  /** True while the open layout is a plan that the reader did not save. */
  openPlan(): boolean;
  /** The pieces that the baseplate page prints for this layout, or null where the app cannot plan them. */
  plateSplit?(layout: Layout): Promise<PlateSplit | null>;
  /** What the baseplate tool shows for the open layout, or null outside that tool. */
  baseplateScreen?(): BaseplateScreen | null;
  /** The saved baseplates of this device, or null where the app cannot list them. */
  savedBaseplates?(): Promise<readonly NamedItem[] | null>;
}

async function readBaseplate(source: DesignReaderSource, layout: Layout): Promise<MyBaseplateData> {
  const plate = summarizeBaseplate(layout);
  // With the settings, before the wait, so an edit meanwhile cannot pair them with newer warnings.
  const screen = source.baseplateScreen?.() ?? null;
  let split: PlateSplit | null = null;
  try {
    split = (await source.plateSplit?.(layout)) ?? null;
  } catch {
    // A split that fails leaves the rest of the read.
  }
  return {
    ...plate,
    ...(split === null ? {} : { split }),
    ...(screen === null ? {} : { screen }),
  };
}

const linkedTo = (layout: Layout | null, id: string | null): number =>
  layout === null || id === null
    ? 0
    : layout.bins.filter((bin) => bin.linkedDesignId === id).length;

/** A variant's panel locks its settings, so the read gives the parent in place of the single locks. */
function screenOf(design: OpenDesign, variantOf: string | undefined): DesignScreen | undefined {
  if (variantOf === undefined || design.screen === undefined) return design.screen;
  const { locked: _single, ...screen } = design.screen;
  return { ...screen, variantOf: clip(variantOf, 64) };
}

export function summarizeDesign(
  design: OpenDesign,
  options: { open: boolean; modified?: string; layout: Layout | null; variantOf?: string }
): MyDesignData {
  const { settings, cut } = settingsOf(design.params);
  const screen = screenOf(design, options.variantOf);
  const sizes = measuredSizesOf(design.params);
  return withinBudget({
    id: design.id === null ? null : clip(design.id, 64),
    name: clip(design.name, 64),
    open: options.open,
    modified: day(options.modified),
    linkedBins: linkedTo(options.layout, design.id),
    settings,
    cut,
    omitted: [],
    ...(options.open && screen ? { screen } : {}),
    ...(sizes ? { sizes } : {}),
  });
}

export function summarizeDesigns(
  designs: readonly DesignSummary[],
  open: OpenDesign | null,
  layout: Layout | null
): AppDesignsData {
  const recent = [...designs]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, DESIGN_READER_LIMITS.DESIGNS);
  return {
    total: designs.length,
    designs: recent.map((design) => {
      const item =
        design.params === undefined
          ? otherItemOf(design.kind, design.envelope, design.structure)
          : undefined;
      return {
        id: clip(design.id, 64),
        name: clip(design.name, 64),
        open: open !== null && open.id === design.id,
        size: design.params === undefined ? null : footprint(design.params),
        ...(item
          ? {
              item: {
                kind: item.kind,
                width: item.width,
                depth: item.depth,
                ...(item.height === undefined ? {} : { height: item.height }),
              },
            }
          : {}),
        linkedBins: linkedTo(layout, design.id),
        modified: day(design.updatedAt),
      };
    }),
  };
}

export type DesignReaderData =
  | AppDesignsData
  | AppReadMyDesignData
  | ReadMyBaseplateData
  | ReadMyCutoutsData;

/**
 * The parent's name while the designer locks a variant. As the designer has it,
 * a variant whose parent is gone or is not a bin is an ordinary design.
 */
async function variantParent(
  source: DesignReaderSource,
  saved: SavedDesignRead | null
): Promise<string | undefined> {
  if (!saved?.variantOf) return undefined;
  const parent = await source.design(saved.variantOf);
  return isOk(parent) && parent.value?.params !== undefined ? parent.value.name : undefined;
}

function notBin(
  design: Pick<OpenDesign, 'name' | 'kind' | 'envelope' | 'structure'>
): AppReadMyDesignData {
  const item = otherItemOf(design.kind, design.envelope, design.structure);
  return {
    design: null,
    missing: 'notBin',
    name: clip(design.name, 64),
    ...(item ? { item } : {}),
  };
}

async function readDesign(
  source: DesignReaderSource,
  designId: string | undefined
): Promise<Result<AppReadMyDesignData, StorageError>> {
  const open = source.openDesign();
  const layout = source.openLayout();
  if (open !== null && (designId === undefined || designId === open.id)) {
    if (open.params === undefined) return ok(notBin(open));
    // Only the saved date comes from storage; the open design's edits are newer.
    const stored = open.id === null ? null : await source.design(open.id);
    const saved = stored !== null && isOk(stored) ? stored.value : null;
    const variantOf = await variantParent(source, saved);
    return ok({
      design: summarizeDesign(open, { open: true, modified: saved?.updatedAt, layout, variantOf }),
      missing: null,
    });
  }
  if (designId === undefined) return ok({ design: null, missing: 'notOpen' });
  const loaded = await source.design(designId);
  if (!isOk(loaded)) return loaded;
  const saved = loaded.value;
  if (saved === null) return ok({ design: null, missing: 'notFound' });
  if (saved.params === undefined) return ok(notBin(saved));
  return ok({
    design: summarizeDesign(
      { id: saved.id, name: saved.name, params: saved.params },
      { open: false, modified: saved.updatedAt, layout }
    ),
    missing: null,
  });
}

async function savedBaseplates(
  source: DesignReaderSource,
  used: string | null
): Promise<Pick<ReadMyBaseplateData, 'saved' | 'savedMore'>> {
  const listed = (await source.savedBaseplates?.().catch(() => null)) ?? [];
  // The one in use goes first, so a long list never cuts it.
  const sorted = [...listed].sort((a, b) => Number(b.id === used) - Number(a.id === used));
  const saved: NonNullable<ReadMyBaseplateData['saved']> = [];
  let bytes = 0;
  for (const { id, name } of sorted.slice(0, SAVED_BASEPLATES_MAX)) {
    const one = {
      id,
      name: name.slice(0, 64),
      ...(id === used ? { inUse: true as const } : {}),
    };
    bytes += new TextEncoder().encode(JSON.stringify(one)).length;
    if (bytes > SAVED_BASEPLATES_BYTES) break;
    saved.push(one);
  }
  if (saved.length === 0) return {};
  const savedMore = listed.length - saved.length;
  return { saved, ...(savedMore > 0 ? { savedMore } : {}) };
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
  const plan = source.openPlan();
  const read = layout === null ? null : await readBaseplate(source, layout);
  const saved = await savedBaseplates(source, layout?.activeBaseplateId ?? null);
  return ok({
    baseplate: read,
    ...(layout === null && plan ? { plan: true as const } : {}),
    ...saved,
  });
}

export { summarizeBaseplate };
