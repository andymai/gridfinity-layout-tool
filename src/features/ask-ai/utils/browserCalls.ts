import {
  DESIGN_READER_TOOL_NAMES,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  READER_TOOL_NAMES,
  READ_PHOTO_OUTLINES,
  RENAME_ITEM,
  formatMyDesigns,
  formatMyLayouts,
  formatMySettings,
  formatReadMyBaseplate,
  formatReadMyCutouts,
  formatReadMyDesign,
  formatReadMyLayout,
  proposeChangesInput,
  readPhotoOutlinesInput,
} from '@/agent/contract';
import type {
  ChangeChecks,
  DesignReaderToolName,
  MyDesignsData,
  MyLayoutsData,
  MySettingsData,
  ProposeAppearanceChangesData,
  ProposeBaseplateChangesData,
  ProposeChangesData,
  ProposeCutoutChangesData,
  ProposeDesignChangesData,
  ReadMyBaseplateData,
  ReadMyCutoutsData,
  ReadMyDesignData,
  AppReadMyLayoutData,
  ReaderToolName,
  RenameItemData,
} from '@/agent/contract';
import type { AskPhoto, BrowserCall, Exchange, PreparedCall } from '@/agent/client/session';
import { SEVERAL_SETS, appliedChanges, prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { runDesignReaderTool } from '@/agent/reader/designs';
import { SEVERAL_BASEPLATE_SETS, prepareBaseplateCall } from './baseplateCalls';
import type { BaseplateCheck } from './baseplateCalls';
import { prepareAppearanceCall } from './appearanceCalls';
import { prepareRenameCall } from './renameCalls';
import type { DesignCallData } from './designCalls';
import type { BaseplateScreen } from '@/agent/contract/baseplateScreen';
import type { LayoutScreen } from '@/agent/contract/layoutScreen';
import type { DesignReaderSource, OpenDesign } from '@/agent/reader/designs';
import { runReaderTool } from '@/agent/reader/readers';
import type { ReaderSource } from '@/agent/reader/readers';
import { SHARED_PREVIEW_ID, isRealLayoutId } from '@/core/constants';
import { designId } from '@/core/types';
import type { Layout } from '@/core/types';
import { err, getUserMessage, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result } from '@/core/result';
import { readLayout, readPrinterSettings } from '@/core/storage';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { isPlanPreview, useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutRevision } from '@/core/cqrs/changeSet';
import type { Mutations } from '@/shared/contexts';
import type { TFunction } from '@/i18n';
import { loadPlateSplit } from '../adapter';
import type { LayoutChangeCheck } from '../adapter';
import type { AskAiMode } from './askAiMode';
import type { DesignNames } from './changePreview';

/** The layout that the editor shows, which a change set must name. */
export function openLayout(): OpenLayout | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (activeLayoutId === null) return null;
  return isPlanPreview(activeLayoutId)
    ? { id: activeLayoutId, layout, plan: true }
    : { id: activeLayoutId, layout };
}

// Every plan and shared layout shares one id, so the plan as it opened tells them apart.
function openPlan(): string | null {
  if (!isPlanPreview(useLayoutStore.getState().activeLayoutId)) return null;
  const plan = useSharedPreviewStore.getState().sharedPreview?.layout;
  return plan === undefined ? null : layoutRevision(plan);
}

export function cardLayout(data: ChangeCallData | null): OpenLayout | null {
  const open = openLayout();
  if (open === null || data === null || open.id !== data.layoutId) return null;
  return (data.plan ?? null) === openPlan() ? open : null;
}

// The app's own stores, so a read sees an edit that autosave has not stored yet.
const source: ReaderSource = {
  library: () => Promise.resolve(ok(useLibraryStore.getState().library)),
  layout: (id) => {
    const open = openLayout();
    return open && open.id === id ? Promise.resolve(ok(open.layout)) : readLayout(id);
  },
  settings: () => Promise.resolve(readPrinterSettings()),
  // While a plan or a shared layout is open, the library's active layout is not.
  openId: () => {
    const id = useLayoutStore.getState().activeLayoutId;
    return isRealLayoutId(id) ? id : null;
  },
  preview: () => {
    const { activeLayoutId, layout } = useLayoutStore.getState();
    return activeLayoutId === SHARED_PREVIEW_ID ? layout : null;
  },
  plan: () => isPlanPreview(useLayoutStore.getState().activeLayoutId),
  selected: () => useSelectionStore.getState().selectedBinIds,
};

const isReaderTool = (name: string): name is ReaderToolName =>
  (READER_TOOL_NAMES as readonly string[]).includes(name);
const isDesignReaderTool = (name: string): name is DesignReaderToolName =>
  (DESIGN_READER_TOOL_NAMES as readonly string[]).includes(name);

function designSource(
  openDesign: () => OpenDesign | null,
  baseplateScreen?: () => BaseplateScreen | null
): DesignReaderSource {
  return {
    designs: async () => {
      const port = getDesignStorePort();
      if (port === null) return err(storageUnavailable('indexedDB'));
      return port.listDesignSummaries({ thumbnails: false });
    },
    design: async (id) => {
      const port = getDesignStorePort();
      if (port === null) return err(storageUnavailable('indexedDB'));
      const loaded = await port.loadDesign(designId(id), { meshRefs: true });
      if (isOk(loaded)) return loaded;
      return loaded.error.code === 'STORAGE_NOT_FOUND' ? ok(null) : loaded;
    },
    openDesign,
    openLayout: () => {
      const { activeLayoutId, layout } = useLayoutStore.getState();
      return isRealLayoutId(activeLayoutId) ? layout : null;
    },
    openPlan: () => isPlanPreview(useLayoutStore.getState().activeLayoutId),
    plateSplit: async (layout) => {
      const splitOf = await loadPlateSplit();
      return splitOf === null ? null : splitOf(layout);
    },
    baseplateScreen,
  };
}

function readTitle(
  name: ReaderToolName | DesignReaderToolName,
  data: unknown,
  t: TFunction
): string {
  if (name === 'list_my_designs') {
    return t('askAi.read.designs', { count: (data as MyDesignsData).total });
  }
  if (name === 'read_my_design') {
    const design = (data as ReadMyDesignData).design;
    return design ? t('askAi.read.design', { name: design.name }) : t('askAi.read.noDesign');
  }
  if (name === 'read_my_baseplate') {
    const plate = (data as ReadMyBaseplateData).baseplate;
    return plate ? t('askAi.read.baseplate', { name: plate.layout }) : t('askAi.read.noBaseplate');
  }
  if (name === 'read_my_cutouts') {
    const cut = (data as ReadMyCutoutsData).cutouts;
    return cut ? t('askAi.read.cutouts', { name: cut.design }) : t('askAi.read.noCutouts');
  }
  if (name === 'list_my_layouts') {
    return t('askAi.read.layouts', { count: (data as MyLayoutsData).total });
  }
  if (name === 'read_my_layout') {
    const { layout, preview } = data as AppReadMyLayoutData;
    if (layout === null) return t('askAi.read.noLayout');
    return t(preview ? 'askAi.read.preview' : 'askAi.read.layout', { name: layout.name });
  }
  return t('askAi.read.settings');
}

// The panel shows exactly the text that the model would read.
function readPreview(name: ReaderToolName | DesignReaderToolName, data: unknown): string {
  if (name === 'list_my_designs') return formatMyDesigns(data as MyDesignsData);
  if (name === 'read_my_design') return formatReadMyDesign(data as ReadMyDesignData);
  if (name === 'read_my_baseplate') return formatReadMyBaseplate(data as ReadMyBaseplateData);
  if (name === 'read_my_cutouts') return formatReadMyCutouts(data as ReadMyCutoutsData);
  if (name === 'list_my_layouts') return formatMyLayouts(data as MyLayoutsData);
  if (name === 'read_my_layout') return formatReadMyLayout(data as AppReadMyLayoutData);
  return formatMySettings(data as MySettingsData);
}

/** What a change call carries to the card: the model's own input, and the layout that it is for. */
export interface ChangeCallData extends ChangeChecks {
  readonly input: unknown;
  readonly layoutId: string | null;
  readonly plan?: string;
  /** The name of each design that the set links a bin to, as the card shows it. */
  readonly designs?: DesignNames;
  readonly check?: LayoutChangeCheck;
}

export function runChangeCheck(
  check: LayoutChangeCheck,
  proposed: Layout,
  live: Layout
): ChangeChecks {
  try {
    return check(proposed, live);
  } catch {
    return { checksFailed: true };
  }
}

async function loadChangeCheck(
  load: (() => Promise<LayoutChangeCheck>) | undefined
): Promise<{ readonly check?: LayoutChangeCheck; readonly checksFailed?: true }> {
  if (load === undefined) return {};
  try {
    return { check: await load() };
  } catch {
    return { checksFailed: true };
  }
}

/** The names of the designs that a set links bins to. A set with no link reads no design. */
async function linkedNames(input: unknown): Promise<DesignNames | undefined> {
  const parsed = proposeChangesInput.safeParse(input);
  if (!parsed.success) return undefined;
  const ids = new Set(
    parsed.data.ops.flatMap((op) =>
      op.op === 'updateBin' && typeof op.set.design === 'string' ? [op.set.design] : []
    )
  );
  if (ids.size === 0) return undefined;
  const listed = await getDesignStorePort()?.listDesignSummaries({ thumbnails: false });
  if (listed === undefined || !isOk(listed)) return undefined;
  return Object.fromEntries(
    listed.value.filter((design) => ids.has(design.id)).map((design) => [design.id, design.name])
  );
}

const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

/** A design change that the tool on screen cannot prepare: the card asks to open Bins. */
function designElsewhere(call: BrowserCall): PreparedCall {
  const data: DesignCallData = {
    tool: 'design',
    ...(call.name === PROPOSE_CUTOUT_CHANGES ? { pockets: true } : {}),
    input: call.input,
    target: 'open',
    designId: null,
    name: null,
    changes: [],
    plan: null,
  };
  return {
    id: call.id,
    kind: 'change',
    title: summaryOf(call.input),
    preview: null,
    data,
    unavailable: true,
  };
}

/** The tool of a change that needs nothing open there: a layout or a baseplate change, and a new design. */
function toolOfChange(call: BrowserCall): AskAiMode | null {
  if (call.name === PROPOSE_CHANGES) return 'layout';
  if (call.name === PROPOSE_BASEPLATE_CHANGES) return 'baseplate';
  const target = (call.input as { target?: unknown } | null)?.target;
  return call.name === PROPOSE_DESIGN_CHANGES && (target === 'new' || target === 'copy')
    ? 'designer'
    : null;
}

const CHANGES: ReadonlySet<string> = new Set([
  PROPOSE_CHANGES,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  RENAME_ITEM,
]);

/**
 * The tool that the app opens to show the change of a request. Null for a
 * request with no change, and for one with several: the app refuses those, so
 * it has no card to show. Null also for a change to the open design, which
 * names no design: the reader opens it, so the change is for the design they
 * mean.
 */
export function toolToOpen(calls: readonly BrowserCall[]): AskAiMode | null {
  const changes = calls.filter((call) => CHANGES.has(call.name));
  return changes.length === 1 ? toolOfChange(changes[0]) : null;
}

export const newestPhoto = (exchanges: readonly Exchange[]): AskPhoto | null =>
  exchanges.findLast((exchange) => exchange.photo !== undefined)?.photo ?? null;

async function preparePhotoRead(
  call: BrowserCall,
  photo: AskPhoto | null,
  gone?: (photo: AskPhoto) => AbortSignal
): Promise<PreparedCall | null> {
  const input = readPhotoOutlinesInput.safeParse(call.input);
  if (!input.success) return null;
  const { readPhotoOutlines } = await import('./photoTrace');
  const { known } = input.data;
  const signal = photo === null ? undefined : gone?.(photo);
  const data = await (known === undefined
    ? readPhotoOutlines(photo, signal)
    : readPhotoOutlines(photo, signal, known));
  // The reader sent the photo to Ask AI, so its trace goes with no second question and no card.
  return { id: call.id, title: '', preview: null, data, unavailable: false, settled: data };
}

async function prepareCall(
  call: BrowserCall,
  t: TFunction,
  openDesign: () => OpenDesign | null,
  prepareChange?: (call: BrowserCall) => Promise<PreparedCall | null>,
  photo: () => AskPhoto | null = () => null,
  gone?: (photo: AskPhoto) => AbortSignal,
  loadLayoutCheck?: () => Promise<LayoutChangeCheck>,
  checkBaseplate?: BaseplateCheck,
  baseplateScreen?: () => BaseplateScreen | null,
  layoutScreen: () => LayoutScreen | null = () => null
): Promise<PreparedCall> {
  const unavailable: PreparedCall = {
    id: call.id,
    title: t('askAi.read.unknown'),
    preview: null,
    data: null,
    unavailable: true,
  };
  if (call.name === PROPOSE_BASEPLATE_CHANGES) return prepareBaseplateCall(call, checkBaseplate);
  if (call.name === PROPOSE_APPEARANCE_CHANGES) return prepareAppearanceCall(call);
  if (call.name === RENAME_ITEM) return prepareRenameCall(call, t).catch(() => unavailable);
  if (call.name === PROPOSE_DESIGN_CHANGES || call.name === PROPOSE_CUTOUT_CHANGES) {
    try {
      return (await prepareChange?.(call)) ?? designElsewhere(call);
    } catch {
      return designElsewhere(call);
    }
  }
  if (call.name === PROPOSE_CHANGES) {
    const [designs, loaded] = await Promise.all([
      linkedNames(call.input).catch(() => undefined),
      loadChangeCheck(loadLayoutCheck),
    ]);
    const open = openLayout();
    const plan = openPlan();
    const data: ChangeCallData = {
      input: call.input,
      layoutId: open?.id ?? null,
      ...(plan === null ? {} : { plan }),
      ...(designs === undefined ? {} : { designs }),
    };
    const change = { ...unavailable, kind: 'change' as const, title: summaryOf(call.input), data };
    const prepared = prepareChanges(open, call.input);
    if (prepared.kind === 'unavailable' || open === null) return change;
    // The app refused the set, so the reader has nothing to decide: it goes back at once.
    if (prepared.kind === 'refused')
      return { ...change, unavailable: false, settled: prepared.data };
    const checks =
      loaded.check === undefined
        ? loaded
        : { ...loaded, ...runChangeCheck(loaded.check, prepared.result.layout, open.layout) };
    return { ...change, data: { ...data, ...checks }, unavailable: false };
  }
  if (call.name === READ_PHOTO_OUTLINES) {
    return (await preparePhotoRead(call, photo(), gone).catch(() => null)) ?? unavailable;
  }
  const name = call.name;
  if (!isReaderTool(name) && !isDesignReaderTool(name)) return unavailable;
  try {
    const run: Result<unknown, unknown> = isReaderTool(name)
      ? await runReaderTool({ ...source, screen: layoutScreen }, name, call.input)
      : await runDesignReaderTool(designSource(openDesign, baseplateScreen), name, call.input);
    if (!isOk(run)) return unavailable;
    return {
      id: call.id,
      title: readTitle(name, run.value, t),
      preview: readPreview(name, run.value),
      data: run.value,
      unavailable: false,
    };
  } catch {
    return unavailable;
  }
}

export function prepareCalls(
  calls: readonly BrowserCall[],
  t: TFunction,
  openDesign: () => OpenDesign | null = () => null,
  prepareChange?: (call: BrowserCall) => Promise<PreparedCall | null>,
  photo?: () => AskPhoto | null,
  gone?: (photo: AskPhoto) => AbortSignal,
  loadLayoutCheck?: () => Promise<LayoutChangeCheck>,
  checkBaseplate?: BaseplateCheck,
  baseplateScreen?: () => BaseplateScreen | null,
  layoutScreen: () => LayoutScreen | null = () => null
): Promise<PreparedCall[]> {
  // One card applies one set, in one tool, with one Apply; anything more goes back to the model at once.
  const count = (name: string): number => calls.filter((call) => call.name === name).length;
  const kinds = [
    PROPOSE_CHANGES,
    PROPOSE_APPEARANCE_CHANGES,
    PROPOSE_BASEPLATE_CHANGES,
    PROPOSE_DESIGN_CHANGES,
    PROPOSE_CUTOUT_CHANGES,
    RENAME_ITEM,
  ].filter((name) => count(name) > 0);
  const mixed = kinds.length > 1;
  const refusals: Readonly<Record<string, readonly [unknown, unknown]>> = {
    [PROPOSE_CHANGES]: [MIXED_LAYOUT_SETS, SEVERAL_SETS],
    [PROPOSE_APPEARANCE_CHANGES]: [MIXED_APPEARANCE_SETS, SEVERAL_APPEARANCE_SETS],
    [PROPOSE_BASEPLATE_CHANGES]: [MIXED_BASEPLATE_SETS, SEVERAL_BASEPLATE_SETS],
    [PROPOSE_DESIGN_CHANGES]: [MIXED_DESIGN_SETS, SEVERAL_DESIGN_SETS],
    [PROPOSE_CUTOUT_CHANGES]: [MIXED_CUTOUT_SETS, SEVERAL_CUTOUT_SETS],
    [RENAME_ITEM]: [MIXED_RENAMES, SEVERAL_RENAMES],
  };
  const several: Readonly<Record<string, unknown>> = Object.fromEntries(
    kinds
      .filter((name) => mixed || count(name) > 1)
      .map((name) => [name, mixed ? refusals[name][0] : refusals[name][1]])
  );
  return Promise.all(
    calls.map((call) =>
      Object.hasOwn(several, call.name)
        ? Promise.resolve<PreparedCall>({
            id: call.id,
            kind: 'change',
            title: summaryOf(call.input),
            preview: null,
            data: null,
            unavailable: false,
            settled: several[call.name],
          })
        : prepareCall(
            call,
            t,
            openDesign,
            prepareChange,
            photo,
            gone,
            loadLayoutCheck,
            checkBaseplate,
            baseplateScreen,
            layoutScreen
          )
    )
  );
}

const OTHER_LAYOUT = 'Nothing changed: the reader opened another layout before applying.';

const MIXED =
  'The layout, the baseplate and the bin design each take their changes in a card of their own, in their own tool. Propose one of them now, and the others in later answers.';
const MIXED_LAYOUT_SETS: ProposeChangesData = { outcome: 'refused', change: null, reason: MIXED };
const MIXED_BASEPLATE_SETS: ProposeBaseplateChangesData = {
  outcome: 'refused',
  path: null,
  reason: MIXED,
};
const MIXED_DESIGN_SETS: ProposeDesignChangesData = {
  outcome: 'refused',
  path: null,
  reason: MIXED,
};
const MIXED_APPEARANCE_SETS: ProposeAppearanceChangesData = {
  outcome: 'refused',
  path: null,
  reason:
    'Appearance changes take a card of their own, with no layout, baseplate or design change in the same request. Propose one of them now, and the other in a later answer.',
};
const SEVERAL_APPEARANCE_SETS: ProposeAppearanceChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of appearance changes at a time. Put every change in one call.',
};
const SEVERAL_DESIGN_SETS: ProposeDesignChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of design changes at a time. Put every change in one call.',
};
const SEVERAL_CUTOUT_SETS: ProposeCutoutChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of pocket changes at a time. Put every change in one call.',
};
const MIXED_CUTOUT_SETS: ProposeCutoutChangesData = {
  outcome: 'refused',
  path: null,
  reason:
    'Pocket changes go alone, with no layout, baseplate or other design change in the same request: each tool takes its own card. Send the pocket changes in a later request.',
};

const MIXED_RENAMES: RenameItemData = {
  outcome: 'refused',
  reason:
    'A rename takes a card of its own, with no other change in the same request. Propose one of them now, and the other in a later answer.',
};
const SEVERAL_RENAMES: RenameItemData = {
  outcome: 'refused',
  reason:
    'The app takes one rename at a time. Rename one item now, and the next in a later answer.',
};

/**
 * Applies a change that the reader approved, on the layout as it is now: the
 * set runs again first, so an edit since the preview cannot slip past it.
 */
export function applyChange(call: PreparedCall, mutations: Mutations): Promise<ProposeChangesData> {
  const data = call.data as ChangeCallData | null;
  const open = openLayout();
  if (open !== null && data !== null && cardLayout(data) === null) {
    return Promise.resolve({ outcome: 'refused', change: null, reason: OTHER_LAYOUT });
  }
  const prepared = prepareChanges(open, data?.input);
  if (prepared.kind === 'unavailable' || open === null) {
    return Promise.reject(new Error('No layout of the reader is open.'));
  }
  if (prepared.kind === 'refused') return Promise.resolve(prepared.data);
  const result = mutations.applyChangeSet(prepared.changeSet);
  if (isOk(result)) {
    const checks: ChangeChecks =
      data?.check !== undefined
        ? runChangeCheck(data.check, prepared.result.layout, open.layout)
        : (data ?? {});
    const applied = appliedChanges(result.value.refs);
    if (checks.checksFailed === true) return Promise.resolve({ ...applied, checksFailed: true });
    return Promise.resolve(
      checks.findings === undefined ? applied : { ...applied, findings: [...checks.findings] }
    );
  }
  return Promise.resolve({
    outcome: 'refused',
    change: null,
    reason: getUserMessage(result.error).slice(0, 400),
  });
}
