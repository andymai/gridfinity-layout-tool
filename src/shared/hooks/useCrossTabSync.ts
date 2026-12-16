import { useEffect } from 'react';
import {
  noteStoredCopy,
  storedCopyOf,
  useLayoutConflictStore,
  useLayoutStore,
  useLabsStore,
  LABS_STORAGE_KEY,
} from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSelectionStore } from '@/core/store/selection';
import { loadLayoutAsync } from '@/core/storage';
import { followClearsInOtherTabs } from '@/core/storage/dataCleared';
import { listenForLibraryChanges } from '@/core/storage/librarySync';
import { isRealLayoutId } from '@/core/constants';
import { layoutId as toLayoutId } from '@/core/types';
import { validateLayoutIntegrity } from '@/shared/utils/validation';
import { createDefaultLabsPreferences } from '@/core/labs';
import type { LabsPreferences } from '@/core/labs';
import type { Layout } from '@/core/types';
import { keepClosedCopyAside, queueCatchUp } from './openLayoutCatchUp';

function catchUp(): void {
  queueCatchUp().catch((error: unknown) => {
    console.error('[CrossTabSync] Failed to reload library:', error);
  });
}

// Browser Back and Forward switch layouts under the open conflict dialog. The
// edits that waited on it go to a snapshot, since no save writes them now.
function leaveConflict(id: string, layout: Layout): void {
  const conflict = useLayoutConflictStore.getState();
  if (conflict.layoutId !== id) return;
  conflict.clear();
  void keepClosedCopyAside(id, layout);
}

/**
 * Syncs layout data modified in another browser tab. Every library save
 * reaches the other tabs, and a tab whose open layout another tab saved
 * catches up to that save (`catchUpOpenLayout`).
 */
export function useCrossTabSync() {
  useEffect(() => {
    // A layout that was just opened is its stored copy until it is edited.
    const { activeLayoutId, layout } = useLayoutStore.getState();
    if (isRealLayoutId(activeLayoutId) && !storedCopyOf(activeLayoutId)) {
      noteStoredCopy(activeLayoutId, layout);
    }
    const stopNotingOpens = useLayoutStore.subscribe((state, previous) => {
      if (state.activeLayoutId === previous.activeLayoutId) return;
      if (previous.activeLayoutId !== null) leaveConflict(previous.activeLayoutId, previous.layout);
      if (isRealLayoutId(state.activeLayoutId)) {
        noteStoredCopy(state.activeLayoutId, state.layout);
      }
    });

    // Another tab can save while this one boots, before it listens.
    catchUp();
    const cleanupLibraryChannel = listenForLibraryChanges(catchUp);
    const stopFollowingClears = followClearsInOtherTabs();

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === LABS_STORAGE_KEY) {
        try {
          const newPrefs: unknown = e.newValue
            ? JSON.parse(e.newValue)
            : createDefaultLabsPreferences();
          useLabsStore.getState().syncFromStorage({
            ...createDefaultLabsPreferences(),
            ...(newPrefs as Partial<LabsPreferences>),
          });
        } catch {
          // Ignore parse errors
        }
        return;
      }

      // Legacy backwards compatibility: IndexedDB has no cross-tab events
      if (e.key?.startsWith('gridfinity-layout-')) {
        const layoutId = e.key.replace('gridfinity-layout-', '');
        const activeLayoutId = useLayoutStore.getState().activeLayoutId;

        if (layoutId === activeLayoutId) {
          loadLayoutAsync(layoutId)
            .then((newLayout) => {
              if (newLayout) {
                if (useLayoutStore.getState().activeLayoutId !== layoutId) return;

                const validation = validateLayoutIntegrity(newLayout);
                if (validation.valid) {
                  useLayoutStore.getState().importLayout(newLayout, toLayoutId(layoutId), 'remote');
                  useHistoryStore.getState().clear();

                  const selectionState = useSelectionStore.getState();
                  const activeLayer = selectionState.activeLayerId;
                  const activeCategory = selectionState.activeCategoryId;

                  if (activeLayer && !newLayout.layers.find((l) => l.id === activeLayer)) {
                    selectionState.setActiveLayer(newLayout.layers[0]?.id ?? '');
                  }
                  if (
                    activeCategory &&
                    !newLayout.categories.find((c) => c.id === activeCategory)
                  ) {
                    selectionState.setActiveCategory(newLayout.categories[0]?.id ?? '');
                  }

                  selectionState.clearSelection();
                }
              }
            })
            .catch((error: unknown) => {
              console.error(`[CrossTabSync] Failed to load layout ${layoutId}:`, error);
            });
        }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      cleanupLibraryChannel();
      stopFollowingClears();
      stopNotingOpens();
    };
  }, []);
}
