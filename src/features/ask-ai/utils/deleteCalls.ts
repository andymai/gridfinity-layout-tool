import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { otherItemOf } from '@/agent/changes/designSummary';
import type { DeletedItem, ManageItemData } from '@/agent/contract';
import { prepareDelete } from '@/agent/reader/deleteItems';
import type { DeletableItem, DeletableKind, PlannedDelete } from '@/agent/reader/deleteItems';
import { err, isErr, isOk, ok, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import {
  deleteLayoutToRestore,
  loadLayoutResult,
  loadLibraryAsync,
  restoreLayout,
} from '@/core/storage';
import type { LayoutCopy } from '@/core/storage';
import { useLayoutStore, useLibraryStore, writeLibrary } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import type { Layout, LayoutLibrary } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { currentLayoutName } from '@/shared/hooks/renameLayout';
import { sameJson } from '@/shared/utils/stableJson';
import { loadItemManager, registerChangeOwner } from '../adapter';
import type { DeletableDesign, ItemManager } from '../adapter';
import { useAskAiDecisions } from '../store/askAiDecisions';
import type { Decision } from '../store/askAiDecisions';
import {
  reportChangeError,
  reportUnread,
  reportUnsaved,
} from '@/features/ask-ai/utils/changeErrors';
import type { ChangeErrorSource } from '@/features/ask-ai/utils/changeErrors';

export interface DeleteCallData {
  readonly tool: 'delete';
  readonly input: unknown;
  readonly deletes: readonly PlannedDelete[] | null;
}

type Items = Readonly<Record<DeletableKind, readonly DeletableItem[]>>;

export const asksDelete = (input: unknown): boolean =>
  (input as { action?: unknown } | null)?.action === 'delete';

export const deleteData = (call: PreparedCall): DeleteCallData | null => {
  const data = call.data as { tool?: unknown } | null;
  return data?.tool === 'delete' ? (call.data as DeleteCallData) : null;
};

export const isDeleteCall = (call: PreparedCall): boolean => deleteData(call) !== null;

const namesDesign = (input: unknown): boolean => {
  const { kind, more } = (input ?? {}) as { kind?: unknown; more?: unknown };
  const others = Array.isArray(more) ? (more as unknown[]) : [];
  return (
    kind === 'design' || others.some((one) => (one as { kind?: unknown } | null)?.kind === 'design')
  );
};

const isOpenLayout = (id: string): boolean =>
  useLayoutStore.getState().activeLayoutId === id ||
  // A plan or a shared layout can be on screen, and closing it goes back to this one.
  useLibraryStore.getState().library.activeLayoutId === id;

const liveUses = (id: string): boolean =>
  useLayoutStore.getState().layout.bins.some((bin) => bin.linkedDesignId === id);

async function designUses(): Promise<Result<ReadonlyMap<string, readonly string[]>, StorageError>> {
  const uses = new Map<string, Set<string>>();
  const add = (layout: Layout, name: string): void => {
    for (const { linkedDesignId } of layout.bins) {
      if (linkedDesignId === undefined) continue;
      uses.set(linkedDesignId, (uses.get(linkedDesignId) ?? new Set()).add(name));
    }
  };
  const { entries } = useLibraryStore.getState().library;
  // Another tab can have saved a layout that this tab does not list yet.
  const stored = (await loadLibraryAsync())?.entries ?? [];
  const names = new Map([...stored, ...entries].map(({ id, name }) => [id, name]));
  // The saved copy of the open layout counts too: closing it can drop the edit that took a bin off.
  for (const [id, name] of names) {
    const saved = await loadLayoutResult(id);
    if (isOk(saved)) add(saved.value, name);
    // An entry with no layout behind it has no bins; any other failure could hide some.
    else if (saved.error.code !== 'STORAGE_NOT_FOUND') return saved;
  }
  const { layout } = useLayoutStore.getState();
  add(layout, layout.name);
  return ok(new Map([...uses].map(([id, names]) => [id, [...names]])));
}

// The shell does not word the size: its import of the summary code would split two more files off.
function sizeOf({ kind, params, envelope, structure }: DeletableDesign): string | null {
  if (kind === undefined || kind === 'bin') {
    return params === undefined ? null : [params.width, params.depth, params.height].join('×');
  }
  const item = otherItemOf(kind, envelope, structure);
  if (item === undefined) return null;
  const { width, depth, height } = item;
  return [width, depth, ...(height === undefined ? [] : [height])].join('×');
}

async function readDesigns(
  manager: ItemManager
): Promise<Result<readonly DeletableItem[], StorageError>> {
  const [designs, uses] = await Promise.all([manager.deletableDesigns(), designUses()]);
  if (isErr(designs)) return designs;
  if (isErr(uses)) return uses;
  const held = manager.heldDesign();
  const items = designs.value.map((design) => ({
    id: design.id,
    name: design.name,
    size: sizeOf(design),
    modified: design.modified,
    open: design.id === held,
    usedIn: uses.value.get(design.id) ?? [],
    variants: designs.value.flatMap((one) => (one.variantOf === design.id ? [one.name] : [])),
  }));
  return ok(items);
}

const readItems = (input: unknown, source: ChangeErrorSource): Promise<Items | null> =>
  itemsFor(input, source).catch((error: unknown) => {
    reportChangeError(source, 'delete', error);
    return null;
  });

async function itemsFor(input: unknown, source: ChangeErrorSource): Promise<Items | null> {
  const manager = namesDesign(input) ? await loadItemManager() : null;
  if (manager === null && namesDesign(input)) return null;
  const designs = manager === null ? ok([]) : await readDesigns(manager);
  if (isErr(designs)) {
    reportUnread(source, 'delete', designs.error);
    return null;
  }
  const layout = useLibraryStore
    .getState()
    .library.entries.map(({ id, name, modifiedAt, preview }) => ({
      id,
      name: currentLayoutName(id) ?? name,
      size: [preview.drawerWidth, preview.drawerDepth, preview.drawerHeight].join('×'),
      modified: modifiedAt,
      open: isOpenLayout(id),
      usedIn: [],
      variants: [],
    }));
  return { layout, design: designs.value };
}

export async function prepareDeleteCall(call: BrowserCall, t: TFunction): Promise<PreparedCall> {
  const data: DeleteCallData = { tool: 'delete', input: call.input, deletes: null };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('askAi.change.title'),
    preview: null,
    data,
    unavailable: false,
  };
  const items = await readItems(call.input, 'ask_ai_prepare_change');
  if (items === null) return { ...base, unavailable: true };
  const prepared = prepareDelete(items, call.input);
  if (prepared.kind === 'refused') return { ...base, settled: prepared.data };
  const { deletes } = prepared;
  return {
    ...base,
    title:
      deletes.length === 1
        ? t('askAi.delete.title', { name: deletes[0].name })
        : t('askAi.delete.titleSeveral', { count: deletes.length }),
    data: { ...data, deletes },
  };
}

type Restore = () => Promise<Result<unknown, unknown>>;

/** Read through a call: an await can flip it, which narrowing cannot see. */
const isStopped = (signal?: AbortSignal): boolean => signal?.aborted === true;

/** Null when the item moved on after the card showed it, or after Stop. */
async function deleteLayout(
  { id, modified }: PlannedDelete,
  signal?: AbortSignal
): Promise<Result<Restore | null, unknown>> {
  const deleted = await writeLibrary<{ library: LayoutLibrary; copy: LayoutCopy | null }, unknown>(
    async (library) => {
      const gone = await deleteLayoutToRestore(
        id,
        library,
        (stored) => !isStopped(signal) && stored.modifiedAt === modified && !isOpenLayout(id)
      );
      return isErr(gone) ? gone : ok(gone.value ?? { library, copy: null });
    }
  );
  if (isErr(deleted)) return deleted;
  const { copy } = deleted.value;
  if (copy === null) return ok(null);
  const deletedAt = Date.now();
  return ok(() =>
    writeLibrary(async (library) => {
      const back = await restoreLayout(copy, library, deletedAt);
      return isErr(back) ? back : ok({ library: back.value });
    })
  );
}

async function deleteOne(
  item: PlannedDelete,
  signal?: AbortSignal
): Promise<Result<Restore | null, unknown>> {
  if (item.kind === 'layout') return deleteLayout(item, signal);
  const manager = await loadItemManager();
  if (manager === null) return err(storageUnavailable('indexedDB'));
  return manager.deleteDesign(
    item.id,
    item.modified,
    () => !isStopped(signal) && !liveUses(item.id)
  );
}

/** A bin or a variant can have taken the design up while the items before it were deleted. */
async function isFree({ kind, id }: PlannedDelete): Promise<boolean> {
  if (kind === 'layout') return true;
  const input = { action: 'delete', kind, id };
  const items = await readItems(input, 'ask_ai_apply_change');
  return items !== null && prepareDelete(items, input).kind === 'preview';
}

const failed = (error: unknown): Result<never, unknown> =>
  err(storageUnavailable('indexedDB', error));

const steps = new Map<string, readonly Restore[]>();
const undoing = new Set<string>();
const listeners = new Set<() => void>();

let releasing: (() => void) | null = null;

/** Each copy holds a whole item with its history, so it goes with the row that has its Undo. */
const releaseWithRows = (): (() => void) =>
  useAskAiDecisions.subscribe(({ decisions }, before) => {
    for (const id of steps.keys()) {
      if (id in before.decisions && !(id in decisions)) setStep(id, []);
    }
  });

function setStep(callId: string, restores: readonly Restore[]): void {
  releasing ??= releaseWithRows();
  if (restores.length === 0) steps.delete(callId);
  else steps.set(callId, restores);
  for (const listener of listeners) listener();
}

const refused = (reason: string): ManageItemData => ({ outcome: 'refused', reason });

const NOTHING_DELETED = {
  stopped: 'The reader stopped Apply before the app deleted an item.',
  moved:
    'The saved item changed since the card showed it, so the app deleted nothing. Propose it again.',
  failed: 'The app could not delete the item on this device.',
} as const;

const itemOf = ({ kind, name }: PlannedDelete): DeletedItem => ({ kind, name: name.slice(0, 100) });

export async function applyDeleteCall(
  call: PreparedCall,
  signal?: AbortSignal
): Promise<ManageItemData> {
  const data = deleteData(call);
  const items = await readItems(data?.input, 'ask_ai_apply_change');
  if (data === null || data.deletes === null || items === null) {
    return refused('The app could not read the saved items on this device.');
  }
  const prepared = prepareDelete(items, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const { deletes } = prepared;
  if (!sameJson(deletes, data.deletes)) return refused(NOTHING_DELETED.moved);
  const restores: Restore[] = [];
  let stop: keyof typeof NOTHING_DELETED = 'failed';
  for (const item of deletes) {
    const free = restores.length === 0 || (await isFree(item));
    const deleted = free ? await deleteOne(item, signal).catch(failed) : ok(null);
    if (isErr(deleted)) reportUnsaved('delete', deleted.error);
    if (isErr(deleted) || deleted.value === null) {
      stop = isErr(deleted) ? 'failed' : isStopped(signal) ? 'stopped' : 'moved';
      break;
    }
    restores.push(deleted.value);
  }
  if (restores.length === 0) return refused(NOTHING_DELETED[stop]);
  setStep(call.id, restores);
  const [first, ...more] = deletes.slice(0, restores.length);
  const kept = deletes.slice(restores.length);
  return {
    outcome: 'applied',
    action: 'delete',
    id: first.id,
    ...itemOf(first),
    ...(more.length > 0 ? { more: more.map(itemOf) } : {}),
    ...(kept.length > 0 ? { kept: kept.map(itemOf) } : {}),
  };
}

export function deleteDecision(
  title: string,
  { more = [], kept = [] }: Extract<ManageItemData, { outcome: 'applied' }>,
  t: TFunction
): Pick<Decision, 'summary' | 'unsaved'> {
  if (kept.length === 0) return { summary: title };
  const done = 1 + more.length;
  return {
    summary: t('askAi.delete.partial', { done, count: done + kept.length }),
    unsaved: kept.map(({ name }) => name),
  };
}

registerChangeOwner('delete', {
  subscribe: (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  build: () => null,
  buildError: () => null,
  canUndo: (callId) => steps.has(callId),
  undo: async (callId) => {
    const restores = steps.get(callId);
    if (restores === undefined || undoing.has(callId)) return false;
    undoing.add(callId);
    const left: Restore[] = [];
    for (const restore of [...restores].reverse()) {
      const restored = await restore().catch(failed);
      if (!isErr(restored)) continue;
      reportUnsaved('delete', restored.error);
      left.unshift(restore);
    }
    undoing.delete(callId);
    setStep(callId, left);
    if (left.length === 0) return true;
    useToastStore.getState().addToast(getStaticTranslation('askAi.delete.undoFailed'), 'error');
    return false;
  },
});
