/**
 * Hook for managing "Shared with me" layouts.
 * Provides access to shared layouts and operations to open/remove them.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import { useInteractionStore } from '@/core/store/interaction';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { SharedWithMeEntry } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { fetchShare } from '@/core/api/share';
import { computePreview } from '@/core/storage';
import { canStoreDesigns } from '@/core/storage/designStorePort';
import { isErr, isOk, getUserMessage } from '@/core/result';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { leaveAfterCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { useLayoutActivation } from '@/shared/hooks/useLayoutActivation';
import { leavingPreview, previewEdited } from '@/shared/utils/previewEdits';
import { useTranslation } from '@/i18n';

export type SharedWithMeStatus = 'idle' | 'loading' | 'error';

interface SharedWithMeState {
  sharedWithMe: SharedWithMeEntry[];
  isLoaded: boolean;
  status: SharedWithMeStatus;
  error: string | null;
}

interface SharedWithMeActions {
  openSharedLayout: (entry: SharedWithMeEntry) => Promise<boolean>;
  removeSharedLayout: (id: string) => void;
}

/**
 * Hook for accessing and managing "Shared with me" layouts.
 */
export function useSharedWithMe(): SharedWithMeState & SharedWithMeActions {
  const t = useTranslation();
  const [status, setStatus] = useState<SharedWithMeStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  // Track mount state to prevent state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const {
    sharedWithMe,
    isLoaded,
    update: updateSharedWithMe,
    remove: removeSharedWithMe,
  } = useSharedWithMeStore(
    useShallow((state) => ({
      sharedWithMe: state.entries,
      isLoaded: state.isLoaded,
      update: state.update,
      remove: state.remove,
    }))
  );

  // Layout activation hook (importLayout + UI reset + history clear)
  const { activateLayout } = useLayoutActivation();

  // Interaction store (still needed for removeLayout announcement)
  const announceToScreenReader = useInteractionStore((state) => state.announceToScreenReader);

  const setSharedLayoutPreview = useSharedPreviewStore((state) => state.setSharedLayoutPreview);

  const addToast = useToastStore((state) => state.addToast);

  /**
   * Open a shared layout by fetching from the server and loading into preview.
   */
  const openSharedLayout = useCallback(
    async (entry: SharedWithMeEntry): Promise<boolean> => {
      if (!navigator.onLine) {
        setError(t('share.error.offline'));
        setStatus('error');
        return false;
      }

      setStatus('loading');
      setError(null);

      const result = await fetchShare(entry.sourceShareId);
      const incoming = isOk(result) ? result.value.linkedDesigns?.length : 0;
      const canStore = await canStoreDesigns(incoming);

      // Prevent state updates if component unmounted during async operation
      if (!mountedRef.current) return false;

      if (!isOk(result)) {
        const message = getUserMessage(result.error);

        // If not found, mark entry as deleted
        if (result.error.code === 'API_NOT_FOUND') {
          updateSharedWithMe(entry.id, { status: 'deleted' });
          setError(t('share.error.deletedByOwner'));
        } else {
          setError(message);
        }

        setStatus('error');
        addToast(t('share.toast.openFailed', { message }), 'error');
        return false;
      }

      const { metadata, linkedDesigns, meshFiles } = result.value;
      if (isErr(canStore)) {
        setStatus('error');
        addToast(t('layouts.openSharedFailed'), 'error');
        return false;
      }
      const permission = metadata.permission;
      if (meshFiles) {
        void import('@/shared/generation/meshCloud').then(({ fetchSharedMeshFiles }) =>
          fetchSharedMeshFiles(meshFiles)
        );
      }

      // It asks before the restore, which stores designs in the library.
      const opened = await leavingPreview(async () => {
        // The same restore as opening the link, or custom bins show no model.
        let layout = result.value.layout;
        let designIds: Record<string, string> | undefined;
        if (linkedDesigns && linkedDesigns.length > 0) {
          try {
            const { restoreSharedDesigns } = await import('@/core/storage');
            const restored = await restoreSharedDesigns(entry.sourceShareId, layout, linkedDesigns);
            layout = restored.layout;
            designIds = restored.designIds;
          } catch (e) {
            console.error('Failed to restore shared bin designs:', e);
          }
          if (!mountedRef.current) return false;
        }
        let shown = false;
        const show = (): void => {
          if (!mountedRef.current || previewEdited()) return;
          updateSharedWithMe(entry.id, {
            name: layout.name,
            authorName: metadata.authorName,
            permission,
            preview: computePreview(layout),
            lastAccessedAt: Date.now(),
            status: 'available',
          });
          activateLayout(
            layout,
            SHARED_PREVIEW_ID,
            t('share.history.opened', { name: layout.name })
          );
          setSharedLayoutPreview(
            layout,
            layout.name,
            metadata.authorName,
            entry.sourceShareId,
            permission,
            metadata.lastUpdatedAt,
            designIds
          );
          shown = true;
        };
        const left = await queueLibraryWrite((library) => leaveAfterCatchUp(library, show));
        if (isErr(left)) {
          addToast(t('share.toast.openFailed', { message: getUserMessage(left.error) }), 'error');
        }
        return shown;
      }, false);

      setStatus('idle');
      return opened;
    },
    [updateSharedWithMe, activateLayout, setSharedLayoutPreview, addToast, t]
  );

  /**
   * Remove a shared layout from the list.
   */
  const removeLayout = useCallback(
    (id: string) => {
      removeSharedWithMe(id);
      announceToScreenReader(t('share.announce.removedFromList'));
    },
    [removeSharedWithMe, announceToScreenReader, t]
  );

  return {
    sharedWithMe,
    isLoaded,
    status,
    error,
    openSharedLayout,
    removeSharedLayout: removeLayout,
  };
}
