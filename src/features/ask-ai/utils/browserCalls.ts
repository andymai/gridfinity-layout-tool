import {
  DESIGN_READER_TOOL_NAMES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CHANGES,
  READER_TOOL_NAMES,
  formatMyDesigns,
  formatMyLayouts,
  formatMySettings,
  formatReadMyBaseplate,
  formatReadMyDesign,
  formatReadMyLayout,
} from '@/agent/contract';
import type {
  DesignReaderToolName,
  MyDesignsData,
  MyLayoutsData,
  MySettingsData,
  ProposeBaseplateChangesData,
  ProposeChangesData,
  ReadMyBaseplateData,
  ReadMyDesignData,
  ReadMyLayoutData,
  ReaderToolName,
} from '@/agent/contract';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { SEVERAL_SETS, appliedChanges, prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { runDesignReaderTool } from '@/agent/reader/designs';
import { SEVERAL_BASEPLATE_SETS, prepareBaseplateCall } from './baseplateCalls';
import type { DesignReaderSource, OpenDesign } from '@/agent/reader/designs';
import { runReaderTool } from '@/agent/reader/readers';
import type { ReaderSource } from '@/agent/reader/readers';
import { isRealLayoutId } from '@/core/constants';
import { designId } from '@/core/types';
import { err, getUserMessage, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result } from '@/core/result';
import { readLayout, readPrinterSettings } from '@/core/storage';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import type { Mutations } from '@/shared/contexts';
import type { TFunction } from '@/i18n';

/** The layout that the editor shows, which a change set must name. */
export function openLayout(): OpenLayout | null {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return activeLayoutId === null ? null : { id: activeLayoutId, layout };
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
};

const isReaderTool = (name: string): name is ReaderToolName =>
  (READER_TOOL_NAMES as readonly string[]).includes(name);
const isDesignReaderTool = (name: string): name is DesignReaderToolName =>
  (DESIGN_READER_TOOL_NAMES as readonly string[]).includes(name);

function designSource(openDesign: () => OpenDesign | null): DesignReaderSource {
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
  if (name === 'list_my_layouts') {
    return t('askAi.read.layouts', { count: (data as MyLayoutsData).total });
  }
  if (name === 'read_my_layout') {
    const layout = (data as ReadMyLayoutData).layout;
    return layout ? t('askAi.read.layout', { name: layout.name }) : t('askAi.read.noLayout');
  }
  return t('askAi.read.settings');
}

// The panel shows exactly the text that the model would read.
function readPreview(name: ReaderToolName | DesignReaderToolName, data: unknown): string {
  if (name === 'list_my_designs') return formatMyDesigns(data as MyDesignsData);
  if (name === 'read_my_design') return formatReadMyDesign(data as ReadMyDesignData);
  if (name === 'read_my_baseplate') return formatReadMyBaseplate(data as ReadMyBaseplateData);
  if (name === 'list_my_layouts') return formatMyLayouts(data as MyLayoutsData);
  if (name === 'read_my_layout') return formatReadMyLayout(data as ReadMyLayoutData);
  return formatMySettings(data as MySettingsData);
}

/** What a change call carries to the card: the model's own input, and the layout that it is for. */
export interface ChangeCallData {
  readonly input: unknown;
  readonly layoutId: string | null;
}

const summaryOf = (input: unknown): string => {
  const summary = (input as { summary?: unknown } | null)?.summary;
  return typeof summary === 'string' ? summary : '';
};

async function prepareCall(
  call: BrowserCall,
  t: TFunction,
  openDesign: () => OpenDesign | null
): Promise<PreparedCall> {
  const unavailable: PreparedCall = {
    id: call.id,
    title: t('askAi.read.unknown'),
    preview: null,
    data: null,
    unavailable: true,
  };
  if (call.name === PROPOSE_BASEPLATE_CHANGES) return prepareBaseplateCall(call);
  if (call.name === PROPOSE_CHANGES) {
    const open = openLayout();
    const data: ChangeCallData = { input: call.input, layoutId: open?.id ?? null };
    const change = { ...unavailable, kind: 'change' as const, title: summaryOf(call.input), data };
    const prepared = prepareChanges(open, call.input);
    if (prepared.kind === 'unavailable') return change;
    // The app refused the set, so the reader has nothing to decide: it goes back at once.
    if (prepared.kind === 'refused')
      return { ...change, unavailable: false, settled: prepared.data };
    return { ...change, unavailable: false };
  }
  const name = call.name;
  if (!isReaderTool(name) && !isDesignReaderTool(name)) return unavailable;
  try {
    const run: Result<unknown, unknown> = isReaderTool(name)
      ? await runReaderTool(source, name, call.input)
      : await runDesignReaderTool(designSource(openDesign), name, call.input);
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
  openDesign: () => OpenDesign | null = () => null
): Promise<PreparedCall[]> {
  // One card applies one set, in one tool, with one Apply; anything more goes back to the model at once.
  const count = (name: string): number => calls.filter((call) => call.name === name).length;
  const mixed = count(PROPOSE_CHANGES) > 0 && count(PROPOSE_BASEPLATE_CHANGES) > 0;
  const several: Readonly<Record<string, unknown>> = {
    ...(mixed || count(PROPOSE_CHANGES) > 1
      ? { [PROPOSE_CHANGES]: mixed ? MIXED_LAYOUT_SETS : SEVERAL_SETS }
      : {}),
    ...(mixed || count(PROPOSE_BASEPLATE_CHANGES) > 1
      ? { [PROPOSE_BASEPLATE_CHANGES]: mixed ? MIXED_BASEPLATE_SETS : SEVERAL_BASEPLATE_SETS }
      : {}),
  };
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
        : prepareCall(call, t, openDesign)
    )
  );
}

const OTHER_LAYOUT = 'Nothing changed: the reader opened another layout before applying.';

const MIXED =
  'The layout and the baseplate take their changes in separate cards, each in its own tool. Propose one of them now, and the other in a later answer.';
const MIXED_LAYOUT_SETS: ProposeChangesData = { outcome: 'refused', change: null, reason: MIXED };
const MIXED_BASEPLATE_SETS: ProposeBaseplateChangesData = {
  outcome: 'refused',
  path: null,
  reason: MIXED,
};

/**
 * Applies a change that the reader approved, on the layout as it is now: the
 * set runs again first, so an edit since the preview cannot slip past it.
 */
export function applyChange(call: PreparedCall, mutations: Mutations): Promise<ProposeChangesData> {
  const data = call.data as ChangeCallData | null;
  const open = openLayout();
  if (open !== null && data !== null && open.id !== data.layoutId) {
    return Promise.resolve({ outcome: 'refused', change: null, reason: OTHER_LAYOUT });
  }
  const prepared = prepareChanges(open, data?.input);
  if (prepared.kind === 'unavailable') {
    return Promise.reject(new Error('No layout of the reader is open.'));
  }
  if (prepared.kind === 'refused') return Promise.resolve(prepared.data);
  const result = mutations.applyChangeSet(prepared.changeSet);
  if (isOk(result)) return Promise.resolve(appliedChanges(result.value.refs));
  return Promise.resolve({
    outcome: 'refused',
    change: null,
    reason: getUserMessage(result.error).slice(0, 400),
  });
}
