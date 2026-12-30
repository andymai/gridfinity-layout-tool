import { useCallback, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import {
  baseOf,
  isStoredCopy,
  leaveWithinWrite,
  noteOpenLayoutSaved,
  noteOpenLayoutWrite,
  queueLibraryWrite,
  readOpenLayout,
  saveOpenLayout,
  useLibraryStore,
  useToastStore,
  useSettingsStore,
  withDeletedOpenEntry,
  writeLibrary,
} from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import type { Layout, LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import { layoutId } from '@/core/types';
import { isBaseplatePath } from '@/shared/hooks/useBaseplateRouting';
import { isDesignerPath } from '@/shared/hooks/useDesignerRouting';
import { useLayoutActivation } from '@/shared/hooks/useLayoutActivation';
import { isErr } from '@/core/result';
import {
  createLayoutEntry,
  deleteLayoutToRestore,
  deleteLayoutWithEntry,
  duplicateLayoutEntry as duplicateLayoutStorage,
  loadLayoutResult,
  restoreLayout,
  saveLibraryOverStored,
  switchActiveLayout,
} from '@/core/storage';
import type { DeleteResult, LayoutCopy } from '@/core/storage';
import { offerRestore } from '@/shared/utils/offerRestore';
import { leavingPreview, PREVIEW_KEPT, previewEdited } from '@/shared/utils/previewEdits';
import { setLayoutURL } from '@/shared/utils/url';
import { createLayoutWithSettings, DEFAULT_LAYOUT_NAME, isRealLayoutId } from '@/core/constants';
import { trackLayoutAction } from '@/shared/analytics/posthog';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type {
  Err,
  Result,
  Unit,
  LayoutError,
  StorageError,
  UnknownError,
  LayoutLibraryLimitError,
} from '@/core/result';
import {
  ok,
  err,
  map,
  OK,
  layoutLastEntity,
  layoutInvalidOperation,
  fromUnknown,
  storageNotSaved,
} from '@/core/result';
import { useTranslation } from '@/i18n';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { queueCatchUp } from './openLayoutCatchUp';
import { currentLayoutName, renameLibraryLayout } from '@/shared/hooks/renameLayout';

type OpenResult = Result<Unit, LayoutError | StorageError | UnknownError>;

type CreateLayoutResult = Result<
  string,
  LayoutError | StorageError | UnknownError | LayoutLibraryLimitError
>;

const kept = (): Err<LayoutError | StorageError | LayoutLibraryLimitError> => err(PREVIEW_KEPT);

// A layout that changes through each round of a switch stays open.
const SWITCH_ROUNDS = 3;

const hasEntry = (library: LayoutLibrary, id: LayoutId | null): boolean =>
  library.entries.some((entry) => entry.id === id);

/** `library` with `base`, the entry that the editor's copy of a layout starts from. */
const withEntry = (library: LayoutLibrary, base: LayoutEntry | undefined): LayoutLibrary => ({
  ...library,
  entries: library.entries.map((entry) => (entry.id === base?.id ? base : entry)),
});

/**
 * Names the layout that stays open as the active one in storage again, after a
 * switch or a creation wrote the other. A failure here only changes what a
 * reload opens, and the caller reports the first one.
 */
const keepActive = (library: LayoutLibrary): Promise<unknown> => saveLibraryOverStored(library);

/** The copy is null when storage holds no layout that Undo could bring back. */
async function deleteWithCopy(
  id: LayoutId,
  library: LayoutLibrary
): Promise<Result<DeleteResult & { copy: LayoutCopy | null; name: string }, StorageError>> {
  const name = currentLayoutName(id, library) ?? '';
  const open = readOpenLayout();
  const unsaved =
    open.id === id && !isStoredCopy(open) ? { layout: open.layout, base: baseOf(open) } : undefined;
  const kept = await deleteLayoutToRestore(id, library, () => true, unsaved);
  if (isErr(kept)) return kept;
  if (kept.value === null) {
    return map(await deleteLayoutWithEntry(id, library), (gone) => ({ ...gone, copy: null, name }));
  }
  const isActive = library.activeLayoutId === id;
  const newActiveId = isActive ? kept.value.library.activeLayoutId : undefined;
  return ok({ ...kept.value, newActiveId, name: kept.value.copy.entry.name });
}

// Module scope, not a ref: the keyboard, the header, the layout manager and the
// mobile panel each own a hook instance, and a second request from any of them
// while a creation is pending opens that same new layout.
let pendingCreate: Promise<CreateLayoutResult> | null = null;

/**
 * Orchestration hook for layout switching and management.
 * Coordinates mutations across multiple stores without cross-store dependencies.
 */
export function useLayoutSwitcher() {
  const t = useTranslation();
  const pendingSaveRef = useRef<number | null>(null);
  const mutations = useMutations();

  // Layout activation hook (importLayout + UI reset + history clear)
  const { activateLayout } = useLayoutActivation();

  // Layout store (activeLayoutId for return value; getState() used in callbacks)
  const activeLayoutId = useLayoutStore((state) => state.activeLayoutId);

  const { library, getEntry, setLibrary } = useLibraryStore(
    useShallow((state) => ({
      library: state.library,
      getEntry: state.getEntry,
      setLibrary: state.setLibrary,
    }))
  );

  const clearSharedLayoutPreview = useSharedPreviewStore((state) => state.clearSharedLayoutPreview);

  const addToast = useToastStore((state) => state.addToast);

  const failureMessage = useCallback(
    (error: StorageError | LayoutError, fallbackKey: string): string =>
      error.code === 'LAYOUT_LIBRARY_LIMIT'
        ? t('toast.layoutLimitReached', { max: error.maxCount })
        : t(fallbackKey),
    [t]
  );

  /**
   * Save the current layout to storage and update library entry. When another
   * tab saved the open layout first, it catches up and saves once more. It
   * fails without a toast when the conflict dialog must settle edits first.
   */
  const saveCurrentLayout = useCallback(async (): Promise<Result<Unit, StorageError>> => {
    let saved = await saveOpenLayout();
    if (isErr(saved) && saved.error.code === 'STORAGE_NEWER_COPY') {
      const caught = await queueCatchUp().catch(() => null);
      if (caught === 'conflict') return saved;
      if (caught !== null) saved = await saveOpenLayout();
    }
    if (isErr(saved)) addToast(t('toast.layoutSaveFailed'), 'error');
    return saved;
  }, [addToast, t]);

  const openStored = useCallback(
    async (targetId: LayoutId, isAfterDelete = false): Promise<OpenResult> => {
      if (pendingSaveRef.current) {
        clearTimeout(pendingSaveRef.current);
        pendingSaveRef.current = null;
      }

      const show = (next: LayoutLibrary, target: Layout): void => {
        clearSharedLayoutPreview();
        setLibrary(next);
        activateLayout(target, targetId);
        setLayoutURL(targetId, target.name, true);
      };

      try {
        const result = await queueLibraryWrite(async (library) => {
          let current = library;
          for (let round = 0; round < SWITCH_ROUNDS; round++) {
            const open = readOpenLayout();
            const unsaved =
              isRealLayoutId(open.id) && !isStoredCopy(open)
                ? { id: open.id, layout: open.layout }
                : null;
            if (unsaved) noteOpenLayoutWrite(open);
            current = withDeletedOpenEntry(current);
            const switched = await switchActiveLayout(unsaved, targetId, current);
            if (isErr(switched)) {
              if (round > 0) await keepActive(current);
              const isOpenGone = isAfterDelete && !hasEntry(current, open.id);
              if (!isOpenGone || !hasEntry(current, targetId)) return switched;
              const target = await loadLayoutResult(targetId);
              if (isErr(target)) return switched;
              if (previewEdited()) return kept();
              const { library: latest } = useLibraryStore.getState();
              show({ ...latest, activeLayoutId: targetId }, target.value);
              return OK;
            }
            if (unsaved) noteOpenLayoutSaved(open);
            const { targetLayout, savedEntry } = switched.value;
            const next = withDeletedOpenEntry(switched.value.library);
            const now = useLayoutStore.getState();
            if (
              open.id === null ||
              !hasEntry(next, open.id) ||
              now.activeLayoutId !== open.id ||
              now.layout === open.layout
            ) {
              if (previewEdited()) {
                await keepActive(current);
                return kept();
              }
              show(next, targetLayout);
              return OK;
            }
            // An edit landed while storage worked. Its save starts from the entry
            // that the editor's copy has, so a save from another tab still stops it.
            const base = savedEntry ?? current.entries.find((entry) => entry.id === open.id);
            current = { ...withEntry(next, base), activeLayoutId: open.id };
            setLibrary(current);
          }
          await keepActive(current);
          return err(storageNotSaved());
        });

        if (isErr(result)) {
          if (result.error !== PREVIEW_KEPT) addToast(t('toast.layoutSwitchFailed'), 'error');
          return result;
        }

        trackLayoutAction('switched');

        // Captures session workflow metrics (bins placed, edit ratio, etc.)
        mlTracking.trackSession('layout_switch');

        // The old layout was just saved in step 4, so this captures the "finished" state
        mlTracking.trackSnapshot('layout_switch');

        return OK;
      } catch (error) {
        addToast(t('toast.layoutSwitchFailed'), 'error');
        return err(fromUnknown(error));
      }
    },
    [
      // Note: activeLayoutId, layout, library removed - we use fresh state via getState()
      setLibrary,
      activateLayout,
      clearSharedLayoutPreview,
      addToast,
      t,
    ]
  );

  /**
   * Switch to a different layout.
   */
  const switchLayout = useCallback(
    async (targetId: LayoutId): Promise<OpenResult> =>
      getEntry(targetId)
        ? leavingPreview(() => openStored(targetId), kept())
        : err(layoutInvalidOperation('switchLayout', 'Layout not found')),
    [getEntry, openStored]
  );

  const settings = useSettingsStore((state) => state.settings);

  const createLayout = useCallback(
    async (name?: string): Promise<CreateLayoutResult> => {
      const saved = await saveCurrentLayout();
      if (isErr(saved)) return saved;

      // Create new layout with user's default settings
      const newLayout = createLayoutWithSettings(settings);
      newLayout.name = name || DEFAULT_LAYOUT_NAME;

      try {
        const result = await queueLibraryWrite(async (library) => {
          if (previewEdited()) return kept();
          const created = await createLayoutEntry(newLayout, library, {
            name: newLayout.name,
            author: library.settings.authorName,
            activate: true,
          });
          if (isErr(created)) return created;
          const { layout: opened, layoutId: openedId } = created.value;
          const openId = useLayoutStore.getState().activeLayoutId;
          // A late edit saves from the entry that the editor's copy has, so a save
          // from another tab still stops it.
          const base = library.entries.find((entry) => entry.id === openId);
          const start = withEntry(created.value.library, base);
          const preview = { isKept: false };
          const saved = await leaveWithinWrite(start, (written) => {
            // Asked here, as a preview can open during the save of a late edit.
            preview.isKept = previewEdited();
            if (preview.isKept) return;
            clearSharedLayoutPreview();
            // `opened` is the copy that this tab wrote. A late save can merge a newer
            // entry for it from another tab, which would hide that tab's edits.
            const own = created.value.library.entries.find((entry) => entry.id === openedId);
            setLibrary(written === start ? created.value.library : withEntry(written, own));
            activateLayout(opened, layoutId(openedId));
            setLayoutURL(openedId, opened.name, true);
          });
          const left = preview.isKept ? kept() : saved;
          if (!isErr(left)) return created;
          // Storage holds the new layout, so the list shows it although it did not open.
          const { library: shown } = useLibraryStore.getState();
          if (!shown.entries.some((entry) => entry.id === openedId)) {
            setLibrary({ ...start, activeLayoutId: library.activeLayoutId });
          }
          await keepActive(useLibraryStore.getState().library);
          return left;
        });

        if (isErr(result)) {
          if (result.error !== PREVIEW_KEPT)
            addToast(failureMessage(result.error, 'toast.layoutCreateFailed'), 'error');
          return result;
        }

        const newLayoutId = layoutId(result.value.layoutId);

        trackLayoutAction('created');

        addToast(t('toast.layoutCreated'), 'success');
        return ok(newLayoutId);
      } catch (error) {
        addToast(t('toast.layoutCreateFailed'), 'error');
        return err(fromUnknown(error));
      }
    },
    [
      saveCurrentLayout,
      setLibrary,
      clearSharedLayoutPreview,
      activateLayout,
      addToast,
      failureMessage,
      settings,
      t,
    ]
  );

  /**
   * Create a new layout and switch to it. A call while a creation is pending
   * gets that creation's result instead of starting another.
   */
  const createNewLayout = useCallback(
    (name?: string): Promise<CreateLayoutResult> => {
      pendingCreate ??= leavingPreview(() => createLayout(name), kept()).finally(() => {
        pendingCreate = null;
      });
      return pendingCreate;
    },
    [createLayout]
  );

  const deleteLayout = useCallback(
    async (id: LayoutId): Promise<Result<Unit, LayoutError | StorageError | UnknownError>> => {
      if (useLibraryStore.getState().library.entries.length <= 1) {
        return err(layoutLastEntity('layout'));
      }

      try {
        const wasOpen = useLayoutStore.getState().activeLayoutId === id;
        const result = await writeLibrary((library) => deleteWithCopy(id, library));

        if (isErr(result)) {
          addToast(t('toast.layoutDeleteFailed'), 'error');
          return result;
        }

        const { copy } = result.value;
        const name = result.value.name.trim() || DEFAULT_LAYOUT_NAME;
        if (copy === null) {
          addToast(t('toast.layoutDeleted', { name }), 'success');
        } else {
          const deletedAt = Date.now();
          const restore = async (): Promise<
            Result<unknown, StorageError | LayoutLibraryLimitError>
          > => {
            const back = await writeLibrary(async (library) =>
              map(await restoreLayout(copy, library, deletedAt), (restored) => ({
                library: restored,
              }))
            );
            const isElsewhere = isDesignerPath() || isBaseplatePath();
            if (!isErr(back) && wasOpen && !isElsewhere) await switchLayout(id);
            return back;
          };
          offerRestore(t('toast.layoutDeleted', { name }), [restore]);
        }

        // An edited preview stays open: the deleted layout is only the one behind it.
        if (result.value.newActiveId && !previewEdited()) {
          const nextId = layoutId(result.value.newActiveId);
          const switchResult = await leavingPreview(() => openStored(nextId, true), kept());
          if (isErr(switchResult)) {
            return switchResult;
          }
        }

        trackLayoutAction('deleted');
        // Track quality signal (deleted = negative signal for ML)
        mlTracking.trackQuality('deleted');

        return OK;
      } catch (error) {
        addToast(t('toast.layoutDeleteFailed'), 'error');
        return err(fromUnknown(error));
      }
    },
    [openStored, switchLayout, addToast, t]
  );

  const duplicateLayout = useCallback(
    async (
      id: LayoutId,
      name?: string
    ): Promise<Result<string, LayoutError | StorageError | UnknownError>> => {
      const sourceEntry = getEntry(id);
      if (!sourceEntry) {
        return err(layoutInvalidOperation('duplicateLayout', 'Layout not found'));
      }

      try {
        const result = await writeLibrary((library) => duplicateLayoutStorage(id, library, name));

        if (isErr(result)) {
          addToast(failureMessage(result.error, 'toast.layoutDuplicateFailed'), 'error');
          return result;
        }

        trackLayoutAction('duplicated');
        // Track quality signal (duplicated = positive signal for ML)
        mlTracking.trackQuality('duplicated');

        addToast(t('toast.layoutDuplicated'), 'success');
        return ok(result.value.layoutId);
      } catch (error) {
        addToast(t('toast.layoutDuplicateFailed'), 'error');
        return err(fromUnknown(error));
      }
    },
    [getEntry, addToast, failureMessage, t]
  );

  const renameLayout = useCallback(
    (id: LayoutId, newName: string): void => {
      const failed = (): void => addToast(t('toast.layoutRenameFailed'), 'error');
      void renameLibraryLayout(id, newName, mutations).then((result) => {
        if (isErr(result)) failed();
      }, failed);
    },
    [addToast, t, mutations]
  );

  /**
   * Import a layout from JSON and add to library.
   */
  const importLayoutFromJSON = useCallback(
    async (
      importedLayout: Layout,
      forkedFrom?: { name: string; author?: string }
    ): Promise<Result<string, StorageError | UnknownError | LayoutLibraryLimitError>> => {
      try {
        const result = await writeLibrary((library) =>
          createLayoutEntry(importedLayout, library, {
            name: importedLayout.name,
            author: library.settings.authorName,
            forkedFrom,
          })
        );

        if (isErr(result)) {
          addToast(failureMessage(result.error, 'toast.layoutImportFailed'), 'error');
          return result;
        }

        trackLayoutAction('imported', forkedFrom ? 'url' : 'json');

        addToast(t('toast.layoutImported', { name: importedLayout.name }), 'success');
        return ok(result.value.layoutId);
      } catch (error) {
        addToast(t('toast.layoutImportFailed'), 'error');
        return err(fromUnknown(error));
      }
    },
    [addToast, failureMessage, t]
  );

  return {
    activeLayoutId,
    library,

    switchLayout,
    createNewLayout,
    deleteLayout,
    duplicateLayout,
    renameLayout,
    saveCurrentLayout,
    importLayoutFromJSON,

    pendingSaveRef,
  };
}
