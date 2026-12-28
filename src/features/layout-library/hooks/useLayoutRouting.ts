import { useEffect, useRef, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
} from '@/core/store';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { leaveWithinWrite } from '@/core/store/openLayoutSaves';
import { isErr, isOk, OK } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import { catchUpOpenLayout } from '@/shared/hooks/openLayoutCatchUp';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSelectionStore } from '@/core/store/selection';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import {
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getShareLinkFromURL,
  loadLayoutAsync,
  loadLibraryAsync,
  saveLibraryOverStored,
} from '@/core/storage';
import { changeLinkInAddressBar } from '@/shared/changes/changeLinkFragment';
import { validateLayoutIntegrity } from '@/shared/utils/validation';
import {
  parseLayoutFromURL,
  setLayoutURL,
  clearLayoutURL,
  getLayoutIdFromHistoryState,
  getCanonicalRedirect,
} from '@/shared/utils/url';
import { useTranslation } from '@/i18n';
import {
  layoutId as toLayoutId,
  layerId as toLayerId,
  categoryId as toCategoryId,
} from '@/core/types';
import type { LayoutId, LayoutLibrary } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';

type UrlOpen = 'opened' | 'missing' | 'not-saved';

const hasNothingToSave = (library: LayoutLibrary): boolean => {
  const { activeLayoutId } = useLayoutStore.getState();
  return (
    useLayoutConflictStore.getState().layoutId === activeLayoutId ||
    !library.entries.some((entry) => entry.id === activeLayoutId)
  );
};

async function leaveFromUrl(
  library: LayoutLibrary,
  leave: () => void
): Promise<Result<Unit, StorageError>> {
  if (hasNothingToSave(library)) {
    leave();
    return OK;
  }
  const left = await leaveWithinWrite(library, leave);
  if (isOk(left) || left.error.code !== 'STORAGE_NEWER_COPY') return left;
  await catchUpOpenLayout(await loadLibraryAsync());
  const caughtUp = useLibraryStore.getState().library;
  if (hasNothingToSave(caughtUp)) {
    leave();
    return OK;
  }
  return leaveWithinWrite(caughtUp, leave);
}

/**
 * Hook that synchronizes the URL with the active layout.
 *
 * URL format: /l/{layoutId}/{slug}
 * Example: /l/abc123xyz789/my-workshop-layout
 *
 * Features:
 * - Bookmarkable URLs with human-readable slugs
 * - Slug redirects: wrong/missing slugs redirect to canonical URL
 * - Browser history: back/forward navigates between layouts
 * - Legacy support: handles old #local/{id} URLs
 *
 * Edge cases handled:
 * - Share links (#share=) take precedence over layout routing
 * - Invalid/missing layout IDs show friendly error
 * - Shared preview mode skips URL updates
 */
export function useLayoutRouting(options: { skip?: boolean } = {}) {
  const t = useTranslation();
  const hasInitialized = useRef(false);

  const { layout, activeLayoutId, importLayout } = useLayoutStore(
    useShallow((state) => ({
      layout: state.layout,
      activeLayoutId: state.activeLayoutId,
      importLayout: state.importLayout,
    }))
  );

  const { isLoaded, setActiveLayoutId, getEntry } = useLibraryStore(
    useShallow((state) => ({
      isLoaded: state.isLoaded,
      setActiveLayoutId: state.setActiveLayoutId,
      getEntry: state.getEntry,
    }))
  );

  const sharedLayoutPreview = useSharedPreviewStore((state) => state.sharedPreview?.layout ?? null);

  // A URL id is a layout id, or the share id of a layout that re-shared under
  // a fresh id because another share already held its own.
  const findEntry = useCallback(
    (urlId: string) =>
      getEntry(toLayoutId(urlId)) ??
      useLibraryStore.getState().library.entries.find((e) => e.cloudShare?.id === urlId),
    [getEntry]
  );

  const { setActiveLayer, setActiveCategory, clearSelection } = useSelectionStore(
    useShallow((state) => ({
      setActiveLayer: state.setActiveLayer,
      setActiveCategory: state.setActiveCategory,
      clearSelection: state.clearSelection,
    }))
  );

  const clearHistory = useHistoryStore((state) => state.clear);
  const addToast = useToastStore((state) => state.addToast);

  /**
   * Check if URL routing should be skipped.
   * Returns true when in shared preview mode, skip option is set,
   * or URL points to an unrecognized layout (possibly a cloud share being loaded).
   */
  const shouldSkipRouting = useCallback(
    (checkUrl = false): boolean => {
      if (options.skip || sharedLayoutPreview) return true;
      // Its opener reads a share, plan, layout or changes link after an async load. Until it
      // clears it, routing must not replace the URL, or a stale-bundle reload loses it.
      if (
        getShareLinkFromURL() !== null ||
        getPlanLinkFromURL() !== null ||
        getLayoutLinkFromURL() !== null ||
        changeLinkInAddressBar()
      )
        return true;
      if (checkUrl) {
        const urlInfo = parseLayoutFromURL();
        if (urlInfo && !findEntry(urlInfo.layoutId)) return true;
      }
      return false;
    },
    [options.skip, sharedLayoutPreview, findEntry]
  );

  /**
   * Check if layout ID is valid for URL operations.
   */
  const isValidLayoutId = (id: string | null): id is string => {
    return id !== null && id !== SHARED_PREVIEW_ID;
  };

  /**
   * Switch to a layout by ID (used for URL navigation).
   * Returns true if successful, false if layout not found.
   * Runs in the library queue: a library write that read the library before
   * this switch would otherwise store its active layout over this one.
   */
  const openFromUrl = useCallback(
    (rawId: string, addToHistory = false): Promise<UrlOpen> =>
      queueLibraryWrite(async (library): Promise<UrlOpen> => {
        const entry = findEntry(rawId);
        if (!entry) {
          return 'missing';
        }
        const layoutId: LayoutId = entry.id;

        // Load layout data from IndexedDB (with localStorage fallback)
        const loadedLayout = await loadLayoutAsync(layoutId);
        if (!loadedLayout) {
          return 'missing';
        }

        const validation = validateLayoutIntegrity(loadedLayout);
        if (!validation.valid) {
          return 'missing';
        }

        const left = await leaveFromUrl(library, () => {
          importLayout(loadedLayout, layoutId, 'init');
          setActiveLayoutId(layoutId);
          clearSelection();
          setActiveLayer(loadedLayout.layers[0]?.id ?? toLayerId(''));
          setActiveCategory(loadedLayout.categories[0]?.id ?? toCategoryId(''));
          clearHistory();
          setLayoutURL(layoutId, loadedLayout.name, addToHistory);
        });
        if (isErr(left)) {
          return 'not-saved';
        }

        // A failure only means that the next start opens the layout before this one.
        await saveLibraryOverStored(useLibraryStore.getState().library);

        return 'opened';
      }),
    [
      findEntry,
      importLayout,
      setActiveLayoutId,
      clearSelection,
      setActiveLayer,
      setActiveCategory,
      clearHistory,
    ]
  );

  const navigateToLayout = useCallback(
    async (rawId: string, addToHistory = false): Promise<boolean> =>
      (await openFromUrl(rawId, addToHistory)) === 'opened',
    [openFromUrl]
  );

  /**
   * Update URL to reflect current active layout, or clear if invalid.
   */
  const syncUrlToActiveLayout = useCallback(
    (replaceState = false) => {
      if (isValidLayoutId(activeLayoutId)) {
        const entry = getEntry(activeLayoutId);
        if (entry) {
          setLayoutURL(activeLayoutId, entry.name, replaceState);
          return;
        }
      }
      clearLayoutURL();
    },
    [activeLayoutId, getEntry]
  );

  // Handle initial URL on mount (after library is loaded)
  useEffect(() => {
    if (!isLoaded || hasInitialized.current) return;
    hasInitialized.current = true;

    if (shouldSkipRouting()) return;

    const urlInfo = parseLayoutFromURL();
    if (!urlInfo) {
      // No layout in URL - set URL to current active layout
      if (isValidLayoutId(activeLayoutId)) {
        syncUrlToActiveLayout(false);
      }
      return;
    }

    const localEntry = findEntry(urlInfo.layoutId);
    const layoutId = localEntry?.id ?? toLayoutId(urlInfo.layoutId);

    if (layoutId === activeLayoutId) {
      // Already on this layout - check if slug needs redirect
      if (localEntry) {
        const redirect = getCanonicalRedirect(layoutId, localEntry.name);
        if (redirect) {
          window.history.replaceState({ layoutId, slug: localEntry.name }, '', redirect);
        }
      }
      return;
    }

    if (!localEntry) {
      // Layout not found locally - it might be a cloud share from another user
      // Let SharedLayoutImporter handle it (don't redirect)
      return;
    }

    // Navigate asynchronously to the requested layout
    navigateToLayout(layoutId, false)
      .then((success) => {
        if (!success) {
          // Layout not found - silently redirect to current layout.
          // No toast needed: this commonly happens when users bookmark a layout
          // and later delete it. The URL redirect is sufficient feedback.
          syncUrlToActiveLayout(false);
        }
      })
      .catch(() => {
        // Handle unexpected navigation errors gracefully
        syncUrlToActiveLayout(false);
      });
  }, [
    isLoaded,
    activeLayoutId,
    navigateToLayout,
    findEntry,
    shouldSkipRouting,
    syncUrlToActiveLayout,
  ]);

  // Handle browser back/forward navigation
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (shouldSkipRouting()) return;

      // Try to get layout ID from history state first, then fall back to URL
      let layoutId = getLayoutIdFromHistoryState(event.state);
      if (!layoutId) {
        const urlInfo = parseLayoutFromURL();
        layoutId = urlInfo?.layoutId ?? null;
      }

      if (!layoutId || layoutId === activeLayoutId) return;

      // Navigate asynchronously
      openFromUrl(layoutId, false)
        .then((opened) => {
          if (opened !== 'opened') {
            addToast(
              t(opened === 'not-saved' ? 'toast.layoutSwitchFailed' : 'toast.layoutNotFound'),
              'error'
            );
            syncUrlToActiveLayout(opened === 'not-saved');
          }
        })
        .catch(() => {
          // Handle unexpected navigation errors on popstate
          addToast(t('toast.layoutNotFound'), 'error');
          syncUrlToActiveLayout(false);
        });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeLayoutId, shouldSkipRouting, openFromUrl, addToast, syncUrlToActiveLayout, t]);

  // Update URL when active layout changes (from UI interactions)
  useEffect(() => {
    if (shouldSkipRouting(true)) return;
    if (!isValidLayoutId(activeLayoutId) || !isLoaded) return;

    const entry = getEntry(activeLayoutId);
    if (!entry) return;

    setLayoutURL(activeLayoutId, entry.name, false);
  }, [activeLayoutId, layout.name, isLoaded, getEntry, shouldSkipRouting]);

  // Handle layout name changes (update slug in URL)
  useEffect(() => {
    if (shouldSkipRouting(true)) return;
    if (!isValidLayoutId(activeLayoutId)) return;

    const entry = getEntry(activeLayoutId);
    if (!entry) return;

    const redirect = getCanonicalRedirect(activeLayoutId, entry.name);
    if (redirect) {
      window.history.replaceState({ layoutId: activeLayoutId }, '', redirect);
    }
  }, [activeLayoutId, getEntry, shouldSkipRouting]);

  return {
    navigateToLayout,
  };
}
