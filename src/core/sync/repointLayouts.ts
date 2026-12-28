import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { HistoryEntry } from '@/core/cqrs/undo/historyStore';
import { isErr } from '@/core/result';
import {
  notePulledCopy,
  queueLibraryWrite,
  saveOpenLayout,
  useLayoutStore,
  useLibraryStore,
  useSharedPreviewStore,
  withOpenEntry,
} from '@/core/store';
import { loadLayoutAsync, loadLibraryAsync, saveLayoutWithMetadata } from '@/core/storage';
import type { DesignId, Layout, LayoutId } from '@/core/types';
import { syncPersistError } from '@/core/sync/adapters/persistError';

const SAVE_TRIES = 3;

type Repoint = (layout: Layout) => Layout;

function repointPreview(from: DesignId, to: DesignId, repoint: Repoint): void {
  const { sharedPreview } = useSharedPreviewStore.getState();
  if (!sharedPreview) return;
  const { layout, designIds } = sharedPreview;
  const ids = Object.entries(designIds ?? {});
  if (repoint(layout) === layout && !ids.some(([, id]) => id === from)) return;
  useSharedPreviewStore.setState({
    sharedPreview: {
      ...sharedPreview,
      layout: repoint(layout),
      ...(designIds && {
        designIds: Object.fromEntries(ids.map(([key, id]) => [key, id === from ? to : id])),
      }),
    },
  });
}

function repointHistory(repoint: Repoint): void {
  const amended = (entry: HistoryEntry): HistoryEntry => ({
    ...entry,
    layout: repoint(entry.layout),
  });
  useHistoryStore.setState(({ past, future }) => ({
    past: past.map(amended),
    future: future.map(amended),
  }));
}

async function repointStored(id: LayoutId, repoint: Repoint): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    const stored = await loadLibraryAsync();
    const layout = await loadLayoutAsync(id);
    if (!layout || repoint(layout) === layout) return;
    const { library } = useLibraryStore.getState();
    const saved = await saveLayoutWithMetadata(id, repoint(layout), library, {
      skipPreview: true,
      baseModifiedAt: stored?.entries.find((entry) => entry.id === id)?.modifiedAt,
    });
    if (!isErr(saved)) {
      notePulledCopy(id, saved.value.entry.modifiedAt);
      useLibraryStore.getState().setLibrary(withOpenEntry(saved.value.library));
      return;
    }
    if (saved.error.code !== 'STORAGE_NEWER_COPY' || tries >= SAVE_TRIES) {
      throw syncPersistError('saveLayoutWithMetadata', id, saved.error);
    }
  }
}

export async function repointLayouts(
  from: DesignId,
  to: DesignId,
  isOfAccount: (layoutId: string) => boolean
): Promise<void> {
  const repoint: Repoint = (layout) =>
    layout.bins.some((bin) => bin.linkedDesignId === from)
      ? {
          ...layout,
          bins: layout.bins.map((bin) =>
            bin.linkedDesignId === from ? { ...bin, linkedDesignId: to } : bin
          ),
        }
      : layout;

  const isOpenToSave = await queueLibraryWrite(async ({ entries }) => {
    repointPreview(from, to, repoint);
    const { activeLayoutId: openId, layout, importLayout } = useLayoutStore.getState();
    const repointed = repoint(layout);
    const isRepointed = openId !== null && repointed !== layout && !isOfAccount(openId);
    if (openId !== null && !isOfAccount(openId)) repointHistory(repoint);
    if (isRepointed) importLayout(repointed, openId, 'remote');
    for (const { id } of entries) {
      if (id !== openId && !isOfAccount(id)) await repointStored(id, repoint);
    }
    return isRepointed && openId !== SHARED_PREVIEW_ID && entries.some(({ id }) => id === openId);
  });
  if (!isOpenToSave) return;
  const saved = await saveOpenLayout();
  if (isErr(saved)) throw syncPersistError('saveOpenLayout', from, saved.error);
}
