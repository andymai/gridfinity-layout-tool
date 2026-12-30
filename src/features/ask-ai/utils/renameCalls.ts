import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { RENAME_NAME_MAX } from '@/agent/contract';
import type { RenameItemData, RenameKind, Renamed } from '@/agent/contract';
import { prepareRename } from '@/agent/reader/renameItem';
import type { NamedItem, NamedItems, PlannedRename } from '@/agent/reader/renameItem';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { err, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { layoutId } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import { currentLayoutName, renameLibraryLayout } from '@/shared/hooks/renameLayout';
import { loadDesignRenamer, registerChangeOwner } from '../adapter';
import {
  reportChangeError,
  reportUnread,
  reportUnsaved,
} from '@/features/ask-ai/utils/changeErrors';
import type { ChangeErrorSource } from '@/features/ask-ai/utils/changeErrors';
import { renameSummary } from './renameSummary';
import type { RenameSummary } from './renameSummary';
import type { DesignRenamer } from '../adapter';
import { stepUndone } from '@/features/ask-ai/utils/stepUndone';

export interface RenameCallData {
  readonly tool: 'rename';
  readonly input: unknown;
  readonly renames: readonly PlannedRename[] | null;
}

type NameWriter = Pick<Mutations, 'setName'>;

export const isRenameCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'rename';

const layoutNames = (): NamedItem[] =>
  useLibraryStore
    .getState()
    .library.entries.map(({ id, name }) => ({ id, name: currentLayoutName(id) ?? name }));

const namesDesign = (input: unknown): boolean => {
  const first = input as { kind?: unknown; more?: unknown } | null;
  const more = Array.isArray(first?.more) ? (first.more as unknown[]) : [];
  return [first, ...more].some((one) => (one as { kind?: unknown } | null)?.kind === 'design');
};

async function namedItems(input: unknown, source: ChangeErrorSource): Promise<NamedItems | null> {
  if (!namesDesign(input)) return { layouts: layoutNames(), designs: [] };
  const listed = await getDesignStorePort()?.listDesignSummaries({ thumbnails: false });
  if (listed === undefined) return null;
  if (!isOk(listed)) {
    reportUnread(source, 'rename', listed.error);
    return null;
  }
  return {
    layouts: layoutNames(),
    designs: listed.value.map(({ id, name }) => ({ id, name })),
  };
}

export async function prepareRenameCall(call: BrowserCall, t: TFunction): Promise<PreparedCall> {
  const data: RenameCallData = { tool: 'rename', input: call.input, renames: null };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('askAi.change.title'),
    preview: null,
    data,
    unavailable: false,
  };
  const items = await namedItems(call.input, 'ask_ai_prepare_change').catch((error: unknown) => {
    reportChangeError('ask_ai_prepare_change', 'rename', error);
    return null;
  });
  if (items === null) return { ...base, unavailable: true };
  const prepared = prepareRename(items, call.input);
  if (prepared.kind === 'refused') return { ...base, settled: prepared.data };
  const { renames } = prepared;
  const [first] = renames;
  return {
    ...base,
    title:
      renames.length === 1
        ? t('askAi.rename.title', { name: first.to })
        : t('askAi.rename.titleSeveral', { count: renames.length }),
    data: { ...data, renames },
  };
}

let renamer: DesignRenamer | null = null;

async function write(
  { kind, id }: PlannedRename,
  from: string,
  name: string,
  mutations: NameWriter
): Promise<Result<boolean, StorageError>> {
  if (kind === 'layout') return renameLibraryLayout(layoutId(id), name, mutations, from);
  if (renamer === null) return err(storageUnavailable('indexedDB'));
  return renamer.rename(id, name, from);
}

const failedWrite = (error: unknown): Result<boolean, StorageError> =>
  err(storageUnavailable('indexedDB', error));

function currentName(kind: RenameKind, id: string): string | null {
  if (kind === 'design') return renamer?.nameOf(id) ?? null;
  return currentLayoutName(layoutId(id));
}

interface Step {
  readonly renames: readonly PlannedRename[];
  readonly mutations: NameWriter;
  readonly alone: boolean;
  readonly made?: number;
  readonly back?: number;
}

const newestStep = (): number | undefined => useHistoryStore.getState().past.at(-1)?.step;

function watchedWriter(mutations: NameWriter): NameWriter & { step: () => number | undefined } {
  let step: number | undefined;
  return {
    setName: (name) => {
      const before = newestStep();
      mutations.setName(name);
      const after = newestStep();
      if (after !== before) step = after;
    },
    step: () => step,
  };
}

const steps = new Map<string, Step>();
// A failed write changes no store, so a step that comes back must say so itself.
const stepListeners = new Set<() => void>();

function setStep(callId: string, step: Step | null): void {
  if (step === null) steps.delete(callId);
  else steps.set(callId, step);
  for (const listener of stepListeners) listener();
}

// Twenty old names of any length must fit in one browser result; the Undo step keeps them whole.
function clip(name: string): string {
  const max = RENAME_NAME_MAX.design;
  if (name.length <= max) return name;
  const end = /[\uD800-\uDBFF]/.test(name.charAt(max - 2)) ? max - 2 : max - 1;
  return `${name.slice(0, end)}…`;
}

const renamedOf = ({ kind, from, to }: PlannedRename): Renamed => ({ kind, from: clip(from), to });

export const renameDecision = (
  title: string,
  { more = [], unsaved = [] }: Extract<RenameItemData, { outcome: 'applied' }>,
  t: TFunction
): RenameSummary =>
  renameSummary(
    title,
    { items: 1 + more.length + unsaved.length, unsaved: unsaved.map(({ from }) => from) },
    t
  );
const undoing = new Set<string>();

const NOTHING_RENAMED = {
  stopped: 'The reader stopped Apply before the app renamed an item.',
  moved: 'The item has another name on this device now, so the app did not rename it.',
  failed: 'The app could not save the new name on this device.',
} as const;

export async function applyRenameCall(
  call: PreparedCall,
  mutations: NameWriter,
  signal?: AbortSignal
): Promise<RenameItemData> {
  const data = call.data as RenameCallData | null;
  if (namesDesign(data?.input)) {
    renamer = (await loadDesignRenamer()) ?? renamer;
  }
  const items = await namedItems(data?.input, 'ask_ai_apply_change');
  if (data === null || items === null) {
    return { outcome: 'refused', reason: 'The app could not read the saved items on this device.' };
  }
  const prepared = prepareRename(items, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  // The reader approved the old names on the card: a name that moved since then is a hand edit, which stops the batch.
  const planned = data.renames ?? prepared.renames;
  // In order, and no further after a name that does not save: the result names the rest.
  const saved: PlannedRename[] = [];
  const writer = watchedWriter(mutations);
  let stop: keyof typeof NOTHING_RENAMED = 'failed';
  for (const rename of planned) {
    if (signal?.aborted === true) {
      stop = 'stopped';
      break;
    }
    const now = currentName(rename.kind, rename.id);
    const written =
      now !== null && now !== rename.from
        ? ok(false)
        : await write(rename, rename.from, rename.to, writer).catch(failedWrite);
    if (!isOk(written)) reportUnsaved('rename', written.error);
    if (!isOk(written) || !written.value) {
      stop = isOk(written) ? 'moved' : 'failed';
      break;
    }
    saved.push(rename);
  }
  const [first, ...rest] = saved;
  if (saved.length === 0) return { outcome: 'refused', reason: NOTHING_RENAMED[stop] };
  setStep(call.id, {
    renames: saved,
    mutations,
    alone: saved.length === 1,
    made: writer.step(),
  });
  const unsaved = planned.slice(saved.length);
  return {
    outcome: 'applied',
    ...renamedOf(first),
    ...(rest.length > 0 ? { more: rest.map(renamedOf) } : {}),
    ...(unsaved.length > 0 ? { unsaved: unsaved.map(renamedOf) } : {}),
  };
}

const isCurrent = (rename: PlannedRename): boolean =>
  currentName(rename.kind, rename.id) === rename.to;

registerChangeOwner('rename', {
  subscribe: (listener) => {
    const stopLibrary = useLibraryStore.subscribe(listener);
    const stopLayout = useLayoutStore.subscribe(listener);
    const stopDesigns = renamer?.subscribe(listener);
    stepListeners.add(listener);
    return () => {
      stopLibrary();
      stopLayout();
      stopDesigns?.();
      stepListeners.delete(listener);
    };
  },
  build: () => null,
  buildError: () => null,
  canUndo: (callId) => {
    const step = steps.get(callId);
    return step !== undefined && step.renames.every(isCurrent);
  },
  undone: (callId) => {
    const step = steps.get(callId);
    if (step?.alone !== true) return null;
    const history = useHistoryStore.getState();
    const made = stepUndone(step.made, history);
    const back = stepUndone(step.back, history);
    return made === true || back === null ? made : !back;
  },
  undo: async (callId) => {
    const step = steps.get(callId);
    if (step === undefined || undoing.has(callId)) return false;
    if (!step.renames.every(isCurrent)) return false;
    undoing.add(callId);
    // A name that does not restore stays in the step, so Undo again tries only those.
    // A name changed by hand during an earlier restore keeps the hand edit.
    const left: PlannedRename[] = [];
    const writer = watchedWriter(step.mutations);
    for (const rename of [...step.renames].reverse()) {
      if (!isCurrent(rename)) continue;
      const written = await write(rename, rename.to, rename.from, writer).catch(failedWrite);
      if (isOk(written)) continue;
      reportUnsaved('rename', written.error);
      left.unshift(rename);
    }
    undoing.delete(callId);
    if (left.length === 0) {
      const back = writer.step();
      setStep(callId, step.alone && back !== undefined ? { ...step, back } : null);
      return true;
    }
    setStep(callId, { ...step, renames: left });
    useToastStore.getState().addToast(getStaticTranslation('askAi.rename.undoFailed'), 'error');
    return false;
  },
});
