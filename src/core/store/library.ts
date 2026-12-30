import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  LayoutLibrary,
  LayoutEntry,
  LayoutPreview,
  CloudShareInfo,
  LayoutId,
} from '@/core/types';
import { gridUnits, heightUnits } from '@/core/types';
import { CONSTRAINTS, getDefaultDrawerSize } from '@/core/constants';
import type { Result, Unit, LayoutError } from '@/core/result';
import { err, layoutLastEntity, OK } from '@/core/result';
import { layoutCopyName } from '@/core/layoutNames';
import { shownEditTime } from '@/shared/utils/editStamp';

/**
 * Create a default empty library with one default layout entry.
 */
export function createDefaultLibrary(
  initialLayoutId: LayoutId,
  initialLayoutName: string
): LayoutLibrary {
  const drawer = getDefaultDrawerSize();
  return {
    version: '1.0',
    activeLayoutId: initialLayoutId,
    settings: {},
    entries: [
      {
        id: initialLayoutId,
        name: initialLayoutName,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        preview: {
          drawerWidth: gridUnits(drawer.width),
          drawerDepth: gridUnits(drawer.depth),
          drawerHeight: heightUnits(drawer.height),
          binCount: 0,
          layerCount: 1,
        },
      },
    ],
  };
}

interface LibraryState {
  library: LayoutLibrary;
  isLoaded: boolean;

  initLibrary: (library: LayoutLibrary) => void;
  setLibrary: (library: LayoutLibrary) => void;

  createEntry: (
    name: string,
    layoutId: LayoutId,
    preview: LayoutPreview,
    author?: string
  ) => LayoutEntry;
  deleteEntry: (id: LayoutId) => Result<Unit, LayoutError>;
  updateEntry: (id: LayoutId, updates: Partial<Omit<LayoutEntry, 'id'>>) => void;
  duplicateEntry: (sourceEntry: LayoutEntry, newLayoutId: LayoutId) => LayoutEntry;

  getEntry: (id: LayoutId) => LayoutEntry | undefined;
  getRecentEntries: (count: number) => LayoutEntry[];

  setActiveLayoutId: (id: LayoutId) => void;

  setAuthorName: (name: string) => void;

  setCloudShare: (layoutId: LayoutId, share: CloudShareInfo) => void;
  clearCloudShare: (layoutId: LayoutId) => void;
}

/**
 * Empty placeholder library used as the initial state.
 *
 * Pure literal — calls no imported functions. This matters because Zustand
 * runs the store creator eagerly at module-init, and any cross-module
 * function call there can hit undefined imported bindings under chunk-level
 * static-import cycles (see). The real library is loaded via
 * `initLibrary` during app bootstrap (main.tsx).
 */
const PLACEHOLDER_LIBRARY: LayoutLibrary = {
  version: '1.0',
  activeLayoutId: '' as LayoutId,
  settings: {},
  entries: [],
};

/**
 * Library store — manages the multi-layout library index.
 * Tracks `activeLayoutId`, layout entries (metadata + thumbnails), and sorting.
 * Persisted to IndexedDB via {@link saveLibrary}. A small breadcrumb
 * (active layout ID) is kept in localStorage (`gridfinity-library-v1`).
 */
export const useLibraryStore = create<LibraryState>()(
  immer((set, get) => ({
    library: PLACEHOLDER_LIBRARY,
    isLoaded: false,

    initLibrary: (library) => {
      set({ library, isLoaded: true });
    },

    setLibrary: (library) => {
      set({ library });
    },

    createEntry: (name, layoutId, preview, author) => {
      const entry: LayoutEntry = {
        id: layoutId,
        name: name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH),
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        author: author || get().library.settings.authorName,
        preview,
      };

      set((state) => {
        state.library.entries.push(entry);
      });

      return entry;
    },

    deleteEntry: (id) => {
      const { library } = get();

      if (library.entries.length <= 1) {
        return err(layoutLastEntity('layout'));
      }

      set((state) => {
        state.library.entries = state.library.entries.filter((e) => e.id !== id);

        // If deleting active layout, switch to first remaining
        if (state.library.activeLayoutId === id) {
          state.library.activeLayoutId = state.library.entries[0].id;
        }
      });

      return OK;
    },

    updateEntry: (id, updates) => {
      set((state) => {
        const entry = state.library.entries.find((e) => e.id === id);
        if (entry) {
          if (updates.name !== undefined) {
            entry.name = updates.name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
          }
          if (updates.modifiedAt !== undefined) {
            entry.modifiedAt = updates.modifiedAt;
          }
          if (updates.preview !== undefined) {
            entry.preview = updates.preview;
          }
          if (updates.author !== undefined) {
            entry.author = updates.author;
          }
          if (updates.forkedFrom !== undefined) {
            entry.forkedFrom = updates.forkedFrom;
          }
        }
      });
    },

    duplicateEntry: (sourceEntry, newLayoutId) => {
      const newEntry: LayoutEntry = {
        id: newLayoutId,
        name: layoutCopyName(sourceEntry.name),
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        author: get().library.settings.authorName,
        preview: { ...sourceEntry.preview },
      };

      set((state) => {
        state.library.entries.push(newEntry);
      });

      return newEntry;
    },

    getEntry: (id) => {
      return get().library.entries.find((e) => e.id === id);
    },

    getRecentEntries: (count) => {
      const { entries } = get().library;
      return [...entries].sort((a, b) => shownEditTime(b) - shownEditTime(a)).slice(0, count);
    },

    setActiveLayoutId: (id) => {
      set((state) => {
        state.library.activeLayoutId = id;
      });
    },

    setAuthorName: (name) => {
      set((state) => {
        state.library.settings.authorName = name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
      });
    },

    setCloudShare: (layoutId, share) => {
      set((state) => {
        const entry = state.library.entries.find((e) => e.id === layoutId);
        if (entry) {
          entry.cloudShare = share;
        }
      });
    },

    clearCloudShare: (layoutId) => {
      set((state) => {
        const entry = state.library.entries.find((e) => e.id === layoutId);
        if (entry) {
          entry.cloudShare = undefined;
        }
      });
    },
  }))
);

type OwnChange = (id: string) => boolean;

let ownInStored: OwnChange | null = null;
let dropsLost = false;

/**
 * Puts a library that storage returned in the store. It can hold changes of
 * other tabs, and each tab sends its own changes to the account, so sync must
 * not report those from here again. `isOwn` names the layouts and folders that
 * this tab changed.
 */
export function setStoredLibrary(library: LayoutLibrary, isOwn: OwnChange = () => false): void {
  ownInStored = isOwn;
  try {
    useLibraryStore.getState().setLibrary(library);
  } finally {
    ownInStored = null;
  }
}

/**
 * Puts a library in the store without the entries whose layout is lost here.
 * Nobody deleted those, so sync must not take them out of the account, which
 * can bring them back.
 */
export function setLibraryWithoutLost(library: LayoutLibrary): void {
  dropsLost = true;
  try {
    useLibraryStore.getState().setLibrary(library);
  } finally {
    dropsLost = false;
  }
}

/**
 * For a subscriber of the library store: whether the change it hears of is one that
 * sync leaves out. It is for a save that came from storage, and for an entry whose
 * layout is lost. It is not for a deletion that came from storage, which each tab
 * sends: one that got lost with its tab would bring the item back from the account.
 */
export function isStoredSave({ kind, id }: { kind: 'put' | 'delete'; id: string }): boolean {
  if (kind === 'delete') return dropsLost;
  return isOfOtherTab(id);
}

/** For a subscriber of the library store: whether another tab made the change it hears of. */
export function isOfOtherTab(id: string): boolean {
  return ownInStored !== null && !ownInStored(id);
}
