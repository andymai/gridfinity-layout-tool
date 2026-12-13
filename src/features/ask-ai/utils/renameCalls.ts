import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import type { RenameItemData, RenameKind } from '@/agent/contract';
import { prepareRename } from '@/agent/reader/renameItem';
import type { NamedItem, NamedItems, PlannedRename } from '@/agent/reader/renameItem';
import { err, isOk, storageUnavailable } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import { getDesignStorePort } from '@/core/storage/designStorePort';
import { useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { layoutId } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import type { Mutations } from '@/shared/contexts';
import { renameLibraryLayout } from '@/shared/hooks/renameLayout';
import { loadDesignRenamer, registerChangeOwner } from '../adapter';
import type { DesignRenamer } from '../adapter';

export interface RenameCallData {
  readonly tool: 'rename';
  readonly input: unknown;
  readonly rename: PlannedRename | null;
}

type NameWriter = Pick<Mutations, 'setName'>;

export const isRenameCall = (call: PreparedCall): boolean =>
  (call.data as { tool?: unknown } | null)?.tool === 'rename';

const layoutNames = (): NamedItem[] =>
  useLibraryStore.getState().library.entries.map(({ id, name }) => ({ id, name }));

async function namedItems(input: unknown): Promise<NamedItems | null> {
  if ((input as { kind?: unknown } | null)?.kind !== 'design') {
    return { layouts: layoutNames(), designs: [] };
  }
  const listed = await getDesignStorePort()?.listDesignSummaries({ thumbnails: false });
  if (listed === undefined || !isOk(listed)) return null;
  return {
    layouts: layoutNames(),
    designs: listed.value.map(({ id, name }) => ({ id, name })),
  };
}

export async function prepareRenameCall(call: BrowserCall, t: TFunction): Promise<PreparedCall> {
  const data: RenameCallData = { tool: 'rename', input: call.input, rename: null };
  const base = {
    id: call.id,
    kind: 'change' as const,
    title: t('askAi.change.title'),
    preview: null,
    data,
    unavailable: false,
  };
  const items = await namedItems(call.input).catch(() => null);
  if (items === null) return { ...base, unavailable: true };
  const prepared = prepareRename(items, call.input);
  if (prepared.kind === 'refused') return { ...base, settled: prepared.data };
  return {
    ...base,
    title: t('askAi.rename.title', { name: prepared.rename.to }),
    data: { ...data, rename: prepared.rename },
  };
}

let renamer: DesignRenamer | null = null;

async function write(
  kind: RenameKind,
  id: string,
  name: string,
  mutations: NameWriter
): Promise<Result<Unit, StorageError>> {
  if (kind === 'layout') return renameLibraryLayout(layoutId(id), name, mutations);
  if (renamer === null) return err(storageUnavailable('indexedDB'));
  return renamer.rename(id, name);
}

function currentName(kind: RenameKind, id: string): string | null {
  if (kind === 'design') return renamer?.nameOf(id) ?? null;
  return layoutNames().find((one) => one.id === id)?.name ?? null;
}

const steps = new Map<string, PlannedRename & { readonly mutations: NameWriter }>();
const undoing = new Set<string>();

export async function applyRenameCall(
  call: PreparedCall,
  mutations: NameWriter
): Promise<RenameItemData> {
  const data = call.data as RenameCallData | null;
  if ((data?.input as { kind?: unknown } | null)?.kind === 'design') {
    renamer = (await loadDesignRenamer()) ?? renamer;
  }
  const items = await namedItems(data?.input);
  if (data === null || items === null) {
    return { outcome: 'refused', reason: 'The app could not read the saved items on this device.' };
  }
  const prepared = prepareRename(items, data.input);
  if (prepared.kind === 'refused') return prepared.data;
  const { kind, id, from, to } = prepared.rename;
  const written = await write(kind, id, to, mutations);
  if (!isOk(written)) {
    return { outcome: 'refused', reason: 'The app could not save the new name on this device.' };
  }
  steps.set(call.id, { ...prepared.rename, mutations });
  return { outcome: 'applied', kind, from, to };
}

registerChangeOwner('rename', {
  subscribe: (listener) => {
    const stopLibrary = useLibraryStore.subscribe(listener);
    const stopDesigns = renamer?.subscribe(listener);
    return () => {
      stopLibrary();
      stopDesigns?.();
    };
  },
  build: () => null,
  buildError: () => null,
  canUndo: (callId) => {
    const step = steps.get(callId);
    return step !== undefined && currentName(step.kind, step.id) === step.to;
  },
  undo: (callId) => {
    const step = steps.get(callId);
    if (step === undefined || undoing.has(callId)) return;
    if (currentName(step.kind, step.id) !== step.to) return;
    undoing.add(callId);
    void write(step.kind, step.id, step.from, step.mutations)
      .catch((): Result<Unit, StorageError> => err(storageUnavailable('indexedDB')))
      .then((written) => {
        undoing.delete(callId);
        if (isOk(written)) {
          steps.delete(callId);
          return;
        }
        useToastStore.getState().addToast(getStaticTranslation('askAi.rename.undoFailed'), 'error');
      });
  },
});
