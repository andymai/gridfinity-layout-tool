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
  CREATE_BIN_DESIGNS,
  SEND_REPORT,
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
  ReadMyBaseplateData,
  ReadMyCutoutsData,
  AppReadMyDesignData,
  AppReadMyLayoutData,
  ReaderToolName,
} from '@/agent/contract';
import type { AskPhoto, BrowserCall, PreparedCall } from '@/agent/client/session';
import { appliedChanges, prepareChanges } from '@/agent/reader/changes';
import { runDesignReaderTool } from '@/agent/reader/designs';
import { prepareBaseplateCall } from './baseplateCalls';
import type { BaseplateCheck } from './baseplateCalls';
import { prepareAppearanceCall } from './appearanceCalls';
import { prepareRenameCall } from './renameCalls';
import { prepareBinDesignsCall } from './binDesignCalls';
import { prepareReportCall } from './reportCalls';
import { prepareManageCall } from './manageCalls';
import { exportTitle, exportUnavailable } from './exportCalls';
import { copySettingsTitle, copySettingsUnavailable } from './copySettingsCalls';
import { CHANGE_REFUSALS, CHANGE_TOOLS, isChangeTool, prepareFailure } from './changeRefusals';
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
import { isPlanPreview } from '@/core/store/sharedPreview';
import type { Mutations } from '@/shared/contexts';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import type { TFunction } from '@/i18n';
import { loadItemManager, loadMergeCheck, loadPlateSplit } from '@/features/ask-ai/adapter';
import type { LayoutChangeCheck } from '../adapter';
import type { AskAiMode } from './askAiMode';
import { cardLayout, layoutOnCard, openLayout } from './cardLayout';
import type { LayoutOnCard } from './cardLayout';
import type { DesignNames } from './changePreview';

export { cardLayout, openLayout };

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
  mergeCheck: async (bins, layout) => (await loadMergeCheck())?.(bins, layout) ?? null,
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
export interface ChangeCallData extends ChangeChecks, LayoutOnCard {
  /** The name of each design that the set links a bin to, as the card shows it. */
  readonly designs?: DesignNames;
  readonly check?: LayoutChangeCheck;
}

type Report = (error: unknown) => void;

/** The card gives no `report`: it runs the check in its render, again after each edit. */
export function runChangeCheck(
  check: LayoutChangeCheck,
  proposed: Layout,
  live: Layout,
  report?: Report
): ChangeChecks {
  try {
    return check(proposed, live);
  } catch (error) {
    report?.(error);
    return { checksFailed: true };
  }
}

async function loadChangeCheck(
  load: (() => Promise<LayoutChangeCheck | undefined>) | undefined,
  report: Report
): Promise<{ readonly check?: LayoutChangeCheck; readonly checksFailed?: true }> {
  if (load === undefined) return {};
  try {
    const check = await load();
    return check === undefined ? { checksFailed: true } : { check };
  } catch (error) {
    report(error);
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

function unpreparedDesign(call: BrowserCall, inDesigner: boolean): PreparedCall {
  const data: DesignCallData = {
    tool: 'design',
    ...(call.name === PROPOSE_CUTOUT_CHANGES ? { pockets: true } : {}),
    input: call.input,
    target: 'open',
    designId: null,
    name: null,
    changes: [],
    plan: null,
    ...(inDesigner ? { prepareFailed: true } : {}),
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

const prepareFailed = (tool: string, error: unknown): void =>
  captureException(error instanceof Error ? error : new Error(String(error)), {
    source: 'ask_ai_prepare_change',
    tool,
  });

/** A change that the app answers itself, with no card: the reader has nothing to decide. */
const settledChange = (call: BrowserCall, settled: unknown): PreparedCall => ({
  id: call.id,
  kind: 'change',
  title: summaryOf(call.input),
  preview: null,
  data: null,
  unavailable: false,
  settled,
});

const READ_NAMES: ReadonlyMap<string, string> = new Map([
  ['list_my_layouts', 'askAi.step.listLayouts'],
  ['read_my_layout', 'askAi.step.readLayout'],
  ['read_my_settings', 'askAi.step.readSettings'],
  ['list_my_designs', 'askAi.step.listDesigns'],
  ['read_my_design', 'askAi.step.readDesign'],
  ['read_my_baseplate', 'askAi.step.readBaseplate'],
  ['read_my_cutouts', 'askAi.step.readCutouts'],
  [FIND_BUILD_CAUSE, 'askAi.step.findBuildCause'],
  [READ_PHOTO_OUTLINES, 'askAi.step.readPhotoOutlines'],
  [SEE_PREVIEW, 'askAi.step.seePreview'],
  [SEE_LAYOUT, 'askAi.step.seeLayout'],
  [SEE_PHOTO, 'askAi.step.seePhoto'],
]);

const unavailableRead = (call: BrowserCall, t: TFunction): PreparedCall => ({
  id: call.id,
  title: t(READ_NAMES.get(call.name) ?? 'askAi.read.unknown'),
  preview: null,
  data: null,
  unavailable: true,
});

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

/**
 * The tool that the app opens to show the change of a request. Null for a
 * request with no change, and for one with several: the app refuses those, so
 * it has no card to show. Null also for a change to the open design, which
 * names no design: the reader opens it, so the change is for the design they
 * mean.
 */
export function toolToOpen(calls: readonly BrowserCall[]): AskAiMode | null {
  const changes = calls.filter((call) => isChangeTool(call.name));
  return changes.length === 1 ? toolOfChange(changes[0]) : null;
}

/** What a call can take from the screen and the chat. Each input is optional, because no tool gives them all. */
interface PrepareHost {
  readonly openDesign?: () => OpenDesign | null;
  readonly prepareChange?: (call: BrowserCall) => Promise<PreparedCall | null>;
  readonly inDesigner?: boolean;
  readonly photo?: () => AskPhoto | null;
  /** Aborts when the photo leaves the chat. */
  readonly gone?: (photo: AskPhoto) => AbortSignal;
  readonly loadLayoutCheck?: () => Promise<LayoutChangeCheck | undefined>;
  readonly checkBaseplate?: BaseplateCheck;
  readonly baseplateScreen?: () => BaseplateScreen | null;
  readonly layoutScreen?: () => LayoutScreen | null;
  readonly signal?: AbortSignal;
  readonly seeLayout?: (signal?: AbortSignal) => Promise<LayoutShot>;
}

async function prepareCall(
  call: BrowserCall,
  t: TFunction,
  report: Report,
  {
    openDesign = () => null,
    prepareChange,
    inDesigner = false,
    photo = () => null,
    gone,
    loadLayoutCheck,
    checkBaseplate,
    baseplateScreen,
    layoutScreen = () => null,
    signal = new AbortController().signal,
    seeLayout,
  }: PrepareHost
): Promise<PreparedCall> {
  const unavailable = unavailableRead(call, t);
  // For work whose card still shows without it. An export and a copy say on their own card that it failed.
  const goWithout = (error: unknown): undefined => {
    report(error);
    return undefined;
  };
  if (call.name === PROPOSE_BASEPLATE_CHANGES) return prepareBaseplateCall(call, checkBaseplate);
  if (call.name === PROPOSE_APPEARANCE_CHANGES) return prepareAppearanceCall(call);
  if (call.name === RENAME_ITEM) return prepareRenameCall(call, t);
  if (call.name === MANAGE_ITEM) return prepareManageCall(call, t);
  if (call.name === CREATE_BIN_DESIGNS) return prepareBinDesignsCall(call, t);
  if (call.name === SEND_REPORT) return prepareReportCall(call, t);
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
    const prepared = (await prepareChange(call).catch(goWithout)) ?? exportUnavailable(call);
    return { ...prepared, title: exportTitle(prepared, t) };
  }
  if (call.name === OPEN_COPY_SETTINGS) {
    const prepared =
      (await prepareChange?.(call).catch(goWithout)) ?? copySettingsUnavailable(call);
    return { ...prepared, title: copySettingsTitle(prepared, t) };
  }
  if (call.name === PROPOSE_DESIGN_CHANGES || call.name === PROPOSE_CUTOUT_CHANGES) {
    return (await prepareChange?.(call)) ?? unpreparedDesign(call, inDesigner);
  }
  if (call.name === PROPOSE_CHANGES) {
    const [designs, loaded] = await Promise.all([
      linkedNames(call.input).catch(goWithout),
      loadChangeCheck(loadLayoutCheck, report),
    ]);
    const open = openLayout();
    const data: ChangeCallData = {
      ...layoutOnCard(call.input, open),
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
        : {
            ...loaded,
            ...runChangeCheck(loaded.check, prepared.result.layout, open.layout, report),
          };
    return { ...change, data: { ...data, ...checks }, unavailable: false };
  }
  if (call.name === READ_PHOTO_OUTLINES) {
    return (await preparePhotoRead(call, photo(), gone, signal)) ?? unavailable;
  }
  if (call.name === SEE_PHOTO) return preparePhotoLook(call, photo());
  if (call.name === FIND_BUILD_CAUSE) {
    const { prepareCauseRead } = await import('./causeRead');
    return (await prepareCauseRead(call, t, openDesign, signal)) ?? unavailable;
  }
  if (call.name === SEE_PREVIEW) {
    const { preparePreviewRead } = await import('./previewRead');
    return (await preparePreviewRead(call, t, openDesign)) ?? unavailable;
  }
  if (call.name === SEE_LAYOUT) {
    const { prepareLayoutPictureRead } = await import('./previewRead');
    return (await prepareLayoutPictureRead(call, t, seeLayout, signal)) ?? unavailable;
  }
  const name = call.name;
  if (!isReaderTool(name) && !isDesignReaderTool(name)) return { ...unavailable, outdated: true };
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
}

/** Prepares each call for its card. A call that throws answers for itself, so the others still show. */
export function prepareCalls(
  calls: readonly BrowserCall[],
  t: TFunction,
  host: PrepareHost = {}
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
    calls.map(async (call) => {
      const { name } = call;
      if (Object.hasOwn(several, name)) return settledChange(call, several[name]);
      const report: Report = (error) => {
        // Stop and a new question also end the work with a throw, which is not an error.
        if (host.signal?.aborted !== true) prepareFailed(name, error);
      };
      try {
        return await prepareCall(call, t, report, host);
      } catch (error) {
        report(error);
        if (!isChangeTool(name)) return unavailableRead(call, t);
        const settled = prepareFailure(name);
        const isDesign = name === PROPOSE_DESIGN_CHANGES || name === PROPOSE_CUTOUT_CHANGES;
        return isDesign && host.inDesigner === true
          ? { ...unpreparedDesign(call, true), settled }
          : settledChange(call, settled);
      }
    })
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
        ? runChangeCheck(data.check, prepared.result.layout, open.layout, (error) =>
            prepareFailed(PROPOSE_CHANGES, error)
          )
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
