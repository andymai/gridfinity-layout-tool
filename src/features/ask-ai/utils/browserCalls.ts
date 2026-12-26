import {
  DESIGN_READER_TOOL_NAMES,
  OPEN_COPY_SETTINGS,
  OPEN_EXPORT,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  READER_TOOL_NAMES,
  READ_PHOTO_OUTLINES,
  RENAME_ITEM,
  MANAGE_ITEM,
  formatMyDesigns,
  formatMyLayouts,
  formatMySettings,
  formatReadMyBaseplate,
  formatReadMyCutouts,
  formatReadMyDesign,
  formatReadMyLayout,
  proposeChangesInput,
} from '@/agent/contract';
import type {
  ChangeChecks,
  DesignReaderToolName,
  MyDesignsData,
  MyLayoutsData,
  MySettingsData,
  ProposeChangesData,
  ProposeDesignChangesData,
  ReadMyBaseplateData,
  ReadMyCutoutsData,
  AppReadMyDesignData,
  AppReadMyLayoutData,
  ReaderToolName,
} from '@/agent/contract';
import type { AskPhoto, BrowserCall, Exchange, PreparedCall } from '@/agent/client/session';
import { appliedChanges, prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { runDesignReaderTool } from '@/agent/reader/designs';
import { prepareBaseplateCall } from './baseplateCalls';
import type { BaseplateCheck } from './baseplateCalls';
import { prepareAppearanceCall } from './appearanceCalls';
import { prepareRenameCall } from './renameCalls';
import { prepareManageCall } from './manageCalls';
import { exportTitle, exportUnavailable } from './exportCalls';
import { copySettingsTitle, copySettingsUnavailable } from './copySettingsCalls';
import { CHANGE_REFUSALS, CHANGE_TOOLS, PREPARE_FAILED } from './changeRefusals';
import { exportElsewhere } from '@/agent/reader/openExport';
import { preparePhotoLook, preparePhotoRead } from './photoRead';
import { FIND_BUILD_CAUSE } from '@/agent/contract/buildCause';
import { SEE_PREVIEW } from '@/agent/contract/previewPicture';
import { SEE_LAYOUT } from '@/agent/contract/layoutPicture';
import { SEE_PHOTO } from '@/agent/contract/photoPicture';
import type { LayoutShot } from '@/agent/contract/layoutPicture';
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
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import type { TFunction } from '@/i18n';
import { loadItemManager, loadPlateSplit } from '../adapter';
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
    savedBaseplates: async () => (await loadItemManager())?.baseplates() ?? null,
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
    const read = data as AppReadMyDesignData;
    const shown = read.design?.name ?? read.name;
    return shown === undefined ? t('askAi.read.noDesign') : t('askAi.read.design', { name: shown });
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
  if (name === 'read_my_design') return formatReadMyDesign(data as AppReadMyDesignData);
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

const prepareFailed = (call: BrowserCall, error: unknown): void =>
  captureException(error instanceof Error ? error : new Error(String(error)), {
    source: 'ask_ai_prepare_change',
    tool: call.name,
  });

/**
 * A design change that the bin designer threw on. Only the designer's adapter
 * prepares design calls, so "open Bins" would send the reader to the screen they
 * are on; and the catch is the only place that sees the error.
 */
function designFailed(call: BrowserCall, error: unknown): PreparedCall {
  prepareFailed(call, error);
  const settled: ProposeDesignChangesData = {
    outcome: 'refused',
    path: null,
    reason: PREPARE_FAILED,
  };
  return {
    id: call.id,
    kind: 'change',
    title: summaryOf(call.input),
    preview: null,
    data: null,
    unavailable: false,
    settled,
  };
}

/** The tool of a change that needs nothing open there: a layout or a baseplate change, and a new design. */
function toolOfChange(call: BrowserCall): AskAiMode | null {
  if (call.name === PROPOSE_CHANGES) return 'layout';
  if (call.name === PROPOSE_BASEPLATE_CHANGES) return 'baseplate';
  if (call.name === OPEN_COPY_SETTINGS) return 'designer';
  if (call.name === OPEN_EXPORT) {
    // A design's export needs that design open, which the reader chooses.
    const kind = (call.input as { kind?: unknown } | null)?.kind;
    if (kind === 'designs') return 'designer';
    return kind === 'layout' || kind === 'baseplate' ? kind : null;
  }
  const target = (call.input as { target?: unknown } | null)?.target;
  return call.name === PROPOSE_DESIGN_CHANGES && (target === 'new' || target === 'copy')
    ? 'designer'
    : null;
}

const CHANGES: ReadonlySet<string> = new Set(CHANGE_TOOLS);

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
  layoutScreen: () => LayoutScreen | null = () => null,
  signal: AbortSignal = new AbortController().signal,
  seeLayout?: (signal?: AbortSignal) => Promise<LayoutShot>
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
  const broken = (error: unknown): PreparedCall => {
    prepareFailed(call, error);
    return unavailable;
  };
  if (call.name === RENAME_ITEM) return prepareRenameCall(call, t).catch(broken);
  if (call.name === MANAGE_ITEM) return prepareManageCall(call, t).catch(broken);
  if (call.name === OPEN_EXPORT) {
    // A tool with no export code answers at once.
    if (prepareChange === undefined) {
      return {
        ...exportUnavailable(call),
        data: null,
        unavailable: false,
        settled: exportElsewhere(call.input),
      };
    }
    const prepared = (await prepareChange(call).catch(() => null)) ?? exportUnavailable(call);
    return { ...prepared, title: exportTitle(prepared, t) };
  }
  if (call.name === OPEN_COPY_SETTINGS) {
    const prepared =
      (await prepareChange?.(call).catch(() => null)) ?? copySettingsUnavailable(call);
    return { ...prepared, title: copySettingsTitle(prepared, t) };
  }
  if (call.name === PROPOSE_DESIGN_CHANGES || call.name === PROPOSE_CUTOUT_CHANGES) {
    try {
      return (await prepareChange?.(call)) ?? designElsewhere(call);
    } catch (error) {
      return designFailed(call, error);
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
    return (await preparePhotoRead(call, photo(), gone, signal).catch(() => null)) ?? unavailable;
  }
  if (call.name === SEE_PHOTO) {
    return (await preparePhotoLook(call, photo()).catch(() => null)) ?? unavailable;
  }
  if (call.name === FIND_BUILD_CAUSE) {
    // A chunk that does not load makes this one call unavailable, not its batch.
    const read = import('./causeRead').then(({ prepareCauseRead }) =>
      prepareCauseRead(call, t, openDesign, signal)
    );
    return (await read.catch(() => null)) ?? unavailable;
  }
  if (call.name === SEE_PREVIEW) {
    const read = import('./previewRead').then(({ preparePreviewRead }) =>
      preparePreviewRead(call, t, openDesign)
    );
    return (await read.catch(() => null)) ?? unavailable;
  }
  if (call.name === SEE_LAYOUT) {
    const read = import('./previewRead').then(({ prepareLayoutPictureRead }) =>
      prepareLayoutPictureRead(call, t, seeLayout, signal)
    );
    return (await read.catch(() => null)) ?? unavailable;
  }
  const name = call.name;
  if (!isReaderTool(name) && !isDesignReaderTool(name)) return { ...unavailable, outdated: true };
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
  layoutScreen: () => LayoutScreen | null = () => null,
  signal?: AbortSignal,
  seeLayout?: (signal?: AbortSignal) => Promise<LayoutShot>
): Promise<PreparedCall[]> {
  // One card applies one set, in one tool, with one Apply; anything more goes back to the model at once.
  const count = (name: string): number => calls.filter((call) => call.name === name).length;
  const kinds = CHANGE_TOOLS.filter((name) => count(name) > 0);
  const mixed = kinds.length > 1;
  const several: Readonly<Record<string, unknown>> = Object.fromEntries(
    kinds
      .filter((name) => mixed || count(name) > 1)
      .map((name) => [name, CHANGE_REFUSALS[name][mixed ? 0 : 1]])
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
            layoutScreen,
            signal,
            seeLayout
          )
    )
  );
}

const OTHER_LAYOUT = 'Nothing changed: the reader opened another layout before applying.';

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
