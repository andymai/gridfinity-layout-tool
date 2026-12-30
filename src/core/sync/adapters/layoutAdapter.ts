import { isErr } from '@/core/result';
import {
  isStoredCopyDeleted,
  notePulledCopy,
  noteReloadedCopy,
  queueLibraryWrite,
  storedCopyOf,
  useLayoutStore,
  useLibraryStore,
  useSelectionStore,
  withOpenEntry,
} from '@/core/store';
import { isStoredSave } from '@/core/store/library';
import { deleteChange } from '@/core/sync/adapters/deleteChange';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { Bin, Layout, LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { keepPulledOverEdit, sameLayout } from '@/shared/hooks/openLayoutCatchUp';
import { normalizeDrawerOutline } from '@/shared/utils/drawerOutline';
import { isFoundStamp, stampForAccount } from '@/shared/utils/editStamp';
import { parseLayoutFromURL, setLayoutURL } from '@/shared/utils/url';
import {
  computePreview,
  forgetUnmadeDelete,
  isUnmadeDelete,
  isUntouchedStartingLayout,
  loadLayoutAsync,
  loadLibraryAsync,
  noteUnmadeDelete,
  savePulledLayout,
} from '@/core/storage';
import type { AdapterChange, AdapterChangeListener, LayoutAdapter, SyncableItem } from './types';
import { keepLibrary } from './keepLibrary';
import { syncPersistError } from './persistError';
import { LAYOUT_SCHEMA_VERSION } from '../payloadKey';

export const OPEN_LAYOUT_DELETED_EVENT = 'gflt:open-layout-deleted';

export interface OpenLayoutDeleted {
  nowOpen: string;
}

// Wider than `Bin` because legacy cloud blobs (pre-validator-fix) literally
// omit `notes`/`label`. Without this the runtime guard below reads as
// unreachable to TypeScript.
type IncomingBin = Omit<Bin, 'notes' | 'label'> & { notes?: unknown; label?: unknown };
type IncomingLayout = Omit<Layout, 'bins'> & { bins: IncomingBin[] };

/**
 * Before schema 2 the server rebuilt layouts without `drawer.measuredMm`,
 * `baseplateParams` and `activeBaseplateId`, before schema 3 it rebuilt bins
 * without their drawer-fit fields, before schema 4 without their items, and
 * before schema 5 without their slant, so their absence in an older copy says
 * nothing about the other device. This
 * device's values stand in for them.
 */
function restoreStrippedFields(remote: Layout, local: Layout, schemaVersion: number): Layout {
  const withDrawer = schemaVersion < 2 ? restoreDrawerFields(remote, local) : remote;
  return schemaVersion < 5 ? restoreBinFields(withDrawer, local, schemaVersion) : withDrawer;
}

function keepLocal<K extends keyof Bin>(remote: Bin, local: Bin, key: K): Partial<Pick<Bin, K>> {
  return remote[key] === undefined && local[key] !== undefined
    ? ({ [key]: local[key] } as Pick<Bin, K>)
    : {};
}

function samePlacement(a: Bin, b: Bin): boolean {
  return (
    a.layerId === b.layerId &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.depth === b.depth
  );
}

function restoredFitFields(remote: Bin, local: Bin): Partial<Bin> {
  return {
    ...keepLocal(remote, local, 'clearanceHeight'),
    ...keepLocal(remote, local, 'extendToMargin'),
    ...keepLocal(remote, local, 'marginTaper'),
    // An overhang holds only where it was computed, so a bin moved elsewhere goes without.
    ...(samePlacement(remote, local) ? keepLocal(remote, local, 'overhang') : {}),
  };
}

function restoreBinFields(remote: Layout, local: Layout, schemaVersion: number): Layout {
  const localBins = new Map(local.bins.map((bin) => [bin.id, bin]));
  return {
    ...remote,
    bins: remote.bins.map((bin) => {
      const mine = localBins.get(bin.id);
      if (!mine) return bin;
      return {
        ...bin,
        ...(schemaVersion < 3 ? restoredFitFields(bin, mine) : {}),
        ...(schemaVersion < 4 ? keepLocal(bin, mine, 'items') : {}),
        ...keepLocal(bin, mine, 'slant'),
      };
    }),
  };
}

function restoreDrawerFields(remote: Layout, local: Layout): Layout {
  const measuredMm = remote.drawer.measuredMm ?? local.drawer.measuredMm;
  return {
    ...remote,
    drawer: measuredMm === undefined ? remote.drawer : { ...remote.drawer, measuredMm },
    ...(remote.baseplateParams === undefined && local.baseplateParams !== undefined
      ? { baseplateParams: local.baseplateParams }
      : {}),
    ...(remote.activeBaseplateId === undefined && local.activeBaseplateId !== undefined
      ? { activeBaseplateId: local.activeBaseplateId }
      : {}),
  };
}

/**
 * Default missing `notes`/`label` to '' so the 3D view's `bin.notes.trim()`
 * doesn't crash on legacy cloud blobs written before `api/_lib/validation.ts`
 * began emitting both as required strings.
 */
export function normalizeIncomingLayout(layout: Layout): Layout {
  const bins = (layout as IncomingLayout).bins;
  const needsHealing = bins.some((b) => typeof b.notes !== 'string' || typeof b.label !== 'string');
  const healed = needsHealing
    ? {
        ...layout,
        bins: bins.map((b): Bin => ({
          ...b,
          notes: typeof b.notes === 'string' ? b.notes : '',
          label: typeof b.label === 'string' ? b.label : '',
        })),
      }
    : layout;
  // A remote device may have resized the drawer without adapting the outline
  // (older client); crop/drop it before it reaches local storage.
  return normalizeDrawerOutline(healed);
}

/**
 * `LayoutAdapter` implementation backed by `useLibraryStore` (entry
 * metadata) and `useLayoutStore` (currently-loaded layout) plus the
 * `saveLayoutAsync` / `loadLayoutAsync` storage helpers.
 *
 * Lives in `core/` because both `useLibraryStore` and `LayoutManager`
 * are in `core/` — no module-boundary concern. The corresponding
 * `DesignAdapter` lives in `src/features/bin-designer/sync/` and is
 * registered with the engine at app-shell boot.
 *
 * Echo suppression: `suppress(id)` must run immediately before the
 * synchronous `setLibrary` call that fires subscribers — zustand
 * notifies listeners synchronously, so the microtask-scheduled cleanup
 * runs after the listener has already observed and skipped.
 */
const suppressed = new Set<string>();

function suppress(id: string): void {
  suppressed.add(id);
  queueMicrotask(() => suppressed.delete(id));
}

export const layoutAdapter: LayoutAdapter = {
  async list(): Promise<SyncableItem<Layout>[]> {
    const { library } = useLibraryStore.getState();
    const items: SyncableItem<Layout>[] = [];
    for (const entry of library.entries) {
      const payload = await loadLayoutAsync(entry.id);
      if (!payload) continue;
      items.push({
        id: entry.id,
        payload: withPlacement(payload, entry),
        modifiedAt: entry.modifiedAt,
      });
    }
    return items;
  },

  // The entry is read before the payload. A save between the two reads then
  // goes out with too early a time, and the push of that save corrects it.
  async get(id: string): Promise<SyncableItem<Layout> | null> {
    const entry = await latestEntry(useLibraryStore.getState().library, id);
    if (!entry) return null;
    const payload = await loadLayoutAsync(id);
    if (!payload) return null;
    const modifiedAt = stampForAccount(entry.modifiedAt);
    return { id, payload: withPlacement(payload, entry), modifiedAt };
  },

  isUntouched: (item) => isUntouchedStartingLayout(item.payload),

  // One queue turn covers the read of the local copy through the store
  // refresh. A local write in between could delete or overwrite the remote
  // data that the entry describes.
  applyRemote(item: SyncableItem<Layout>, onKeptLocal?: () => void): Promise<void> {
    return queueLibraryWrite(async (library) => {
      const held = await latestEntry(library, item.id);
      if (held && held.modifiedAt > item.modifiedAt && (await hasDocument(item.id))) {
        onKeptLocal?.();
        return;
      }
      const found = held && isFoundStamp(held.modifiedAt) ? await loadLayoutAsync(item.id) : null;
      // Restored before normalizing: the outline is clipped to an extent the
      // measured drawer widens, so clipping first would cut it to the grid.
      let incoming = item.payload;
      const schemaVersion = item.schemaVersion ?? 1;
      if (schemaVersion < LAYOUT_SCHEMA_VERSION) {
        const local = await loadLayoutAsync(item.id);
        if (local) incoming = restoreStrippedFields(incoming, local, schemaVersion);
      }
      // The folder rides on the wire only; locally the entry holds it.
      const { folderId, ...document } = normalizeIncomingLayout(incoming);
      const layout: Layout = document;
      if (found && sameLayout(found, layout) && isOpenWithEdit(item.id as LayoutId, found)) {
        onKeptLocal?.();
        return;
      }

      // Upsert the library entry so the user sees the updated metadata.
      // For new entries we compute a fresh preview from the remote layout —
      // `LayoutEntry.preview` is required and the UI dereferences
      // `entry.preview.binCount` so leaving it undefined would crash.
      const preview = computePreview(layout);
      const existingIndex = library.entries.findIndex((e) => e.id === item.id);
      const nextEntries: LayoutEntry[] =
        existingIndex >= 0
          ? library.entries.map((e, i) =>
              i === existingIndex
                ? {
                    ...e,
                    modifiedAt: item.modifiedAt,
                    name: layout.name || e.name,
                    preview,
                    folderId: folderId ?? null,
                  }
                : e
            )
          : [
              ...library.entries,
              {
                id: item.id as LayoutEntry['id'],
                name: layout.name || 'Untitled',
                createdAt: isFoundStamp(item.modifiedAt) ? Date.now() : item.modifiedAt,
                modifiedAt: item.modifiedAt,
                preview,
                folderId: folderId ?? null,
              } satisfies LayoutEntry,
            ];
      // Another tab can save the layout after the check above, so the write
      // compares again. An entry with no document is not a copy to keep.
      const saved = await savePulledLayout(
        item.id,
        layout,
        { ...library, entries: nextEntries },
        Math.max(item.modifiedAt, held?.modifiedAt ?? 0)
      );
      if (isErr(saved)) {
        if (saved.error.code !== 'STORAGE_NEWER_COPY') {
          throw syncPersistError('savePulledLayout', item.id, saved.error);
        }
        onKeptLocal?.();
        return;
      }
      forgetUnmadeDelete(item.id, item.modifiedAt);

      // If the user is viewing this layout right now, replace what the
      // store has so the UI re-renders. `source: 'remote'` flags the
      // store's `lastEditSource` so other subscribers can distinguish
      // remote-applied changes from user edits.
      const { activeLayoutId, importLayout, layout: shown } = useLayoutStore.getState();
      const open = activeLayoutId === item.id;
      const base = storedCopyOf(item.id);
      suppress(item.id);
      useLibraryStore.getState().setLibrary(open ? saved.value : withOpenEntry(saved.value));
      if (open) {
        importLayout(layout, item.id as LayoutId, 'remote');
        if (!sameLayout(shown, layout)) useHistoryStore.getState().clear();
      }
      notePulledCopy(item.id, item.modifiedAt, open ? useLayoutStore.getState().layout : null);
      if (open) await keepPulledOverEdit(item.id as LayoutId, shown, base, layout);
      if (found) await keepPulledOverEdit(item.id as LayoutId, found, layout, layout);
    });
  },

  // The stored layout stays: only the entry goes, so the library shows no
  // layout that the account no longer has.
  applyRemoteDelete(id: string, deletedAt = Infinity): Promise<void> {
    return queueLibraryWrite(async (library) => {
      if (!findEntry(library, id)) return;
      const entries = library.entries.filter((e) => e.id !== id);
      const open = useLayoutStore.getState();
      const replaces = open.activeLayoutId === id;
      // An edit that is not saved is newer than the delete. Its save gives the
      // entry a later `modifiedAt`, and from then on the delete does not apply.
      if (replaces && storedCopyOf(id) !== undefined && storedCopyOf(id) !== open.layout) return;
      if (replaces && isStoredCopyDeleted(id as LayoutId)) return;
      const next = replaces ? await firstThatLoads(entries) : null;
      // With nothing to open instead, the layout stays on screen, and it needs
      // its entry for an edit to be saved.
      if (replaces && !next) return;
      const latest = await latestEntry(library, id);
      if (latest && latest.modifiedAt > deletedAt) return;
      // The queue holds saves, not edits. An edit during the load is such an
      // edit also, so the entry goes and the next layout opens in one tick.
      if (replaces && useLayoutStore.getState().layout !== open.layout) return;
      const opened: LayoutLibrary = next ? { ...library, activeLayoutId: next.entry.id } : library;
      const shown: LayoutLibrary = { ...opened, entries };
      noteUnmadeDelete(id, latest?.modifiedAt ?? 0);
      suppress(id);
      useLibraryStore.getState().setLibrary(shown);
      if (next) openInPlaceOf(id, next);
      await keepLibrary(
        shown,
        {
          from: opened,
          change: (current) => ({
            ...withDeleteNoted(current, id, deletedAt),
            // A save that landed since the check above keeps the layout.
            entries: current.entries.filter((e) => e.id !== id || e.modifiedAt > deletedAt),
          }),
          suppress: () => suppress(id),
        },
        `${id} (remote-delete)`
      );
    });
  },

  subscribe(listener: AdapterChangeListener): () => void {
    let prev = snapshot(useLibraryStore.getState().library);
    return useLibraryStore.subscribe((state, previous) => {
      const next = snapshot(state.library);
      const isNewList = previous.library.listId !== state.library.listId;
      for (const change of diffSnapshots(prev, next)) {
        if (suppressed.has(change.id) || isStoredSave(change)) continue;
        if (
          change.kind === 'delete' &&
          (isNewList || isUnmadeDelete(change.id, prev.get(change.id)?.modifiedAt))
        )
          continue;
        listener(change);
      }
      prev = next;
    });
  },
};

/** The entry's folder is authoritative; the stored document may carry a stale one. */
function withPlacement(payload: Layout, entry: LayoutEntry): Layout {
  return { ...payload, folderId: entry.folderId ?? null };
}

function withDeleteNoted(library: LayoutLibrary, id: string, deletedAt: number): LayoutLibrary {
  const gone = findEntry(library, id);
  if (gone && gone.modifiedAt <= deletedAt) noteUnmadeDelete(id, gone.modifiedAt);
  return library;
}

function findEntry(library: LayoutLibrary, id: string): LayoutEntry | null {
  return library.entries.find((e) => e.id === id) ?? null;
}

/**
 * The later of the entry in `library` and the stored one: another tab can have
 * stored a save that this tab has not read yet.
 */
async function latestEntry(library: LayoutLibrary, id: string): Promise<LayoutEntry | null> {
  const own = findEntry(library, id);
  const stored = findEntry((await loadLibraryAsync()) ?? library, id);
  return stored && stored.modifiedAt > (own?.modifiedAt ?? 0) ? stored : own;
}

/**
 * Whether this device has a copy to keep. An entry can outlive its document,
 * and `list` leaves such a layout out so that a pull restores it.
 */
async function hasDocument(id: string): Promise<boolean> {
  if (useLayoutStore.getState().activeLayoutId === id) return true;
  return (await loadLayoutAsync(id)) !== null;
}

function isOpenWithEdit(id: LayoutId, stored: Layout): boolean {
  const { activeLayoutId, layout } = useLayoutStore.getState();
  return activeLayoutId === id && !sameLayout(layout, stored);
}

interface EntrySnapshot {
  modifiedAt: number;
}

interface StoredLayout {
  entry: LayoutEntry;
  layout: Layout;
}

async function firstThatLoads(entries: readonly LayoutEntry[]): Promise<StoredLayout | null> {
  for (const entry of entries) {
    const layout = await loadLayoutAsync(entry.id);
    if (layout) return { entry, layout };
  }
  return null;
}

/**
 * The auto-save writes nothing for a layout with no library entry, so each
 * edit of a deleted layout that stays on screen is lost.
 */
function openInPlaceOf(deletedId: string, { entry, layout }: StoredLayout): void {
  useLayoutStore.getState().importLayout(layout, entry.id, 'remote');
  noteReloadedCopy(entry.id, useLayoutStore.getState().layout);
  const selection = useSelectionStore.getState();
  selection.clearSelection();
  if (layout.layers[0]) selection.setActiveLayer(layout.layers[0].id);
  if (layout.categories[0]) selection.setActiveCategory(layout.categories[0].id);
  useHistoryStore.getState().clear();
  if (typeof window === 'undefined') return;
  // Routing leaves an address that names a layout with no entry, so that a
  // link to a layout that is not here stays in the address bar.
  if (parseLayoutFromURL()?.layoutId === deletedId) setLayoutURL(entry.id, entry.name);
  window.dispatchEvent(
    new CustomEvent<OpenLayoutDeleted>(OPEN_LAYOUT_DELETED_EVENT, {
      detail: { nowOpen: entry.name },
    })
  );
}

function snapshot(library: LayoutLibrary): Map<string, EntrySnapshot> {
  const out = new Map<string, EntrySnapshot>();
  for (const e of library.entries) out.set(e.id, { modifiedAt: e.modifiedAt });
  return out;
}

function diffSnapshots(
  prev: Map<string, EntrySnapshot>,
  next: Map<string, EntrySnapshot>
): AdapterChange[] {
  const changes: AdapterChange[] = [];
  for (const [id, entry] of next) {
    const prior = prev.get(id);
    if (!prior) {
      changes.push({ kind: 'put', id, modifiedAt: entry.modifiedAt });
    } else if (prior.modifiedAt !== entry.modifiedAt) {
      changes.push({ kind: 'put', id, modifiedAt: entry.modifiedAt });
    }
  }
  for (const [id, { modifiedAt }] of prev) {
    if (!next.has(id)) changes.push(deleteChange(id, modifiedAt));
  }
  return changes;
}
