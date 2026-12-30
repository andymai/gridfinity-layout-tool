import { useEffect, useState, useCallback, useRef } from 'react';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedWithMeStore } from '@/core/store/sharedWithMe';
import {
  clearSharedLayoutFromURL,
  computePreview,
  getCloudShareIdFromURL,
  clearCloudShareFromURL,
  getPlanLinkFromURL,
  getLayoutLinkFromURL,
} from '@/core/storage';
import type { LayoutImport, LinkProblem } from '@/core/storage';
import { canStoreDesigns } from '@/core/storage/designStorePort';
import { fetchShare } from '@/core/api/share';
import { err, isErr, isOk, getUserMessage, storageUnavailable } from '@/core/result';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import type { BinId, Layout, SharePermission, LayoutPreview } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useTranslation } from '@/i18n';
import { leaveAfterCatchUp } from '@/shared/hooks/openLayoutCatchUp';
import { useLayoutActivation } from '@/shared/hooks/useLayoutActivation';
import { namesLeftOut, sayDesignsLeftOut } from '@/shared/utils/designsLeftOut';
import { mayLeavePreview, previewEdited, withEditsDropped } from '@/shared/utils/previewEdits';
import { setLayoutURL } from '@/shared/utils/url';
import { isOwnedShare } from '@/features/cloud-share/utils';
import {
  isEntryRead,
  isLinkClosed,
  linkAtStart,
  previewHash,
  readLink,
  readRequestedLink,
  rememberPreviewHash,
} from '@/features/cloud-share/utils/linkAtStart';
import type { LinkInURL } from '@/features/cloud-share/utils/linkAtStart';

let processedLink: LinkInURL | null = null;
let latestLink: LinkInURL | null = null;
let openedLink: LinkInURL | null = null;
let linkQuestion: ((leave: boolean) => void) | null = null;
let answeredLink: LinkInURL | null = null;

const cameFromAnotherPage = ({ oldURL }: HashChangeEvent): boolean =>
  /^\w+:\/\/[^/]+\/(?!l\/|[?#]|$)/.test(oldURL);

const hasNewerLinkInURL = ({ hash }: LinkInURL): boolean =>
  window.location.hash !== (hash ?? '') && readLink().hash !== null;

function leaveLink(): void {
  latestLink = null;
  const { leaveQuestion } = useSharedPreviewStore.getState();
  if (leaveQuestion !== null && leaveQuestion === linkQuestion) leaveQuestion(false);
}

function clearLinkFromURL(): void {
  const shareId = useSharedPreviewStore.getState().sharedPreview?.cloudShareId ?? null;
  if (shareId === null || shareId !== getCloudShareIdFromURL()) {
    clearSharedLayoutFromURL();
    return;
  }
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, '', pathname + search);
}

/** A link that did not open leaves the visitor on their own layout, which the routing does not name again. */
function dropLinkFromURL(): void {
  clearLinkFromURL();
  // The person can be on another page now, and its address stays.
  if (window.location.pathname === '/') nameOwnLayoutInURL();
}

function nameOwnLayoutInURL(): void {
  const id = useLayoutStore.getState().activeLayoutId;
  const own = id === null ? undefined : useLibraryStore.getState().getEntry(id);
  if (own) setLayoutURL(own.id, own.name);
}

/**
 * Component that detects shared layouts in URL and loads them for preview.
 * The layout is displayed immediately without saving to the library.
 * A banner in the header allows the user to save or discard.
 *
 * Handles two share formats:
 * - URL-encoded (legacy): /#share={base64-encoded-layout}
 * - Cloud share: /l/{shareId} (fetches from server for any non-local layout)
 */
export function SharedLayoutImporter() {
  const t = useTranslation();
  const [initialLink] = useState(linkAtStart);
  const { cloudShareId: initialCloudShareId } = initialLink;
  // Loading state is only set to true when we confirm we need to cloud fetch
  // (not when there's just a URL ID - it might be a local layout)
  const [isLoading, setIsLoading] = useState(false);

  const { activateLayout } = useLayoutActivation();
  const setSharedLayoutPreview = useSharedPreviewStore((state) => state.setSharedLayoutPreview);
  const addToast = useToastStore((state) => state.addToast);

  const libraryIsLoaded = useLibraryStore((state) => state.isLoaded);
  const libraryEntries = useLibraryStore((state) => state.library.entries);

  const sharedWithMeLoaded = useSharedWithMeStore((state) => state.isLoaded);
  const getSharedWithMeByShareId = useSharedWithMeStore((state) => state.getByShareId);
  const addSharedWithMe = useSharedWithMeStore((state) => state.add);
  const markShareAccessed = useSharedWithMeStore((state) => state.markAccessed);
  const updateSharedWithMe = useSharedWithMeStore((state) => state.update);

  // Check if we already loaded this share (to skip re-fetching)
  const sharedLayoutCloudShareId = useSharedPreviewStore(
    (state) => state.sharedPreview?.cloudShareId ?? null
  );

  /** Owners shouldn't see their own layouts in "Shared with me". */
  const isOwnShare = useCallback(
    (shareId: string) => isOwnedShare(libraryEntries, shareId),
    [libraryEntries]
  );

  /**
   * Auto-track a cloud share in the "Shared with me" list.
   * Skips if the user is the owner of the share.
   */
  const trackSharedLayout = useCallback(
    (
      shareId: string,
      layout: Layout,
      authorName: string | undefined,
      permission: SharePermission,
      preview: LayoutPreview
    ) => {
      // Don't track if this is the owner's own share
      if (isOwnShare(shareId)) return;

      const existingEntry = getSharedWithMeByShareId(shareId);

      if (existingEntry) {
        // Update existing entry with latest info
        markShareAccessed(shareId);
        // Update permission and name if they've changed
        if (existingEntry.permission !== permission || existingEntry.name !== layout.name) {
          updateSharedWithMe(existingEntry.id, {
            permission,
            name: layout.name,
            authorName,
            preview,
          });
        }
      } else {
        // Add new entry
        addSharedWithMe({
          sourceShareId: shareId,
          name: layout.name,
          authorName,
          permission,
          preview,
        });
      }
    },
    [isOwnShare, getSharedWithMeByShareId, markShareAccessed, updateSharedWithMe, addSharedWithMe]
  );

  const loadLayoutPreview = useCallback(
    (
      layout: Layout,
      authorName?: string,
      cloudShareId?: string,
      permission?: 'view' | 'edit',
      linkUpdatedAt?: string,
      designIds?: Readonly<Record<string, string>>,
      source?: 'plan',
      noLipBins?: readonly BinId[]
    ) => {
      activateLayout(layout, SHARED_PREVIEW_ID, `Viewing shared layout: ${layout.name}`);
      setSharedLayoutPreview(
        layout,
        layout.name,
        authorName,
        cloudShareId,
        permission,
        linkUpdatedAt,
        designIds,
        source,
        noLipBins
      );
    },
    [activateLayout, setSharedLayoutPreview]
  );

  const openAfterSave = useCallback(
    async (show: () => void, isWanted: () => boolean): Promise<void> => {
      const left = await withEditsDropped(
        () =>
          queueLibraryWrite((library) =>
            leaveAfterCatchUp(library, () => {
              if (isWanted() && !previewEdited()) show();
            })
          ),
        undefined,
        isWanted
      ).catch((error: unknown) => err(storageUnavailable('indexedDB', error)));
      if (isErr(left)) {
        addToast(t('toast.sharedLayoutFailed', { error: getUserMessage(left.error) }), 'error');
      }
    },
    [addToast, t]
  );

  const openLink = useCallback(
    (link: LinkInURL): void => {
      const { shareResult, planLink, layoutLink } = link;
      if (!shareResult && planLink === null && layoutLink === null) return;
      latestLink = link;
      const isLatest = (): boolean => latestLink === link && !hasNewerLinkInURL(link);
      useSharedPreviewStore.getState().leaveQuestion?.(false);

      const fail = (problem: LinkProblem, detail?: string): void => {
        if (!isLatest()) return;
        dropLinkFromURL();
        const error = detail ?? t(`share.problem.${problem}`);
        addToast(t('toast.sharedLayoutFailed', { error }), 'error');
      };

      const opener = (
        {
          layout,
          errors,
          problem,
          noLipBins,
          leftOut,
        }: LayoutImport & { readonly noLipBins?: readonly BinId[] },
        source?: 'plan'
      ): (() => void) | null => {
        if (errors.length > 0 || !layout) {
          const reloadKeepsLink = getPlanLinkFromURL() !== null || getLayoutLinkFromURL() !== null;
          if (problem === 'newer-version' && reloadKeepsLink) {
            void import('@/shared/pwa/staleRecovery')
              .then(({ recoverStaleBundle }) =>
                recoverStaleBundle('plan_link_version', { offerRetry: true, isWanted: isLatest })
              )
              .catch(() => false)
              .then((started) => {
                if (!started) fail(problem);
              });
            return null;
          }
          if (problem === undefined) fail('malformed', errors.at(0));
          else fail(problem);
          return null;
        }
        return () => {
          openedLink = link;
          answeredLink = linkAtStart();
          if (link.hash !== null) rememberPreviewHash(layout, link.hash);
          setIsLoading(false);
          loadLayoutPreview(
            layout,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            source,
            noLipBins
          );
          sayDesignsLeftOut(leftOut, t);
          clearSharedLayoutFromURL();
        };
      };

      const openImport = async (
        imported: Parameters<typeof opener>[0],
        source?: 'plan'
      ): Promise<void> => {
        if (!isLatest()) return;
        const show = opener(imported, source);
        if (show === null) return;
        if (previewEdited()) {
          const answer = mayLeavePreview();
          linkQuestion = useSharedPreviewStore.getState().leaveQuestion;
          const mayLeave = await answer;
          if (!isLatest()) return;
          if (!mayLeave) {
            if (window.location.hash !== '') clearLinkFromURL();
            return;
          }
        }
        await openAfterSave(show, isLatest);
      };

      if (shareResult) {
        void openImport(shareResult);
        return;
      }
      if (planLink === null) {
        if (layoutLink === null) return;
        void import('@/core/storage/layoutLinkImport')
          .then(async ({ importLayoutLink }) =>
            openImport(await importLayoutLink(layoutLink, isLatest))
          )
          .catch(() => fail('not-loaded'));
        return;
      }
      void import('@/core/storage/planLinkImport')
        .then(async ({ importPlanLink }) => openImport(await importPlanLink(planLink), 'plan'))
        .catch(() => fail('not-loaded'));
    },
    [loadLayoutPreview, openAfterSave, addToast, t]
  );

  useEffect(() => {
    if (initialCloudShareId || processedLink === initialLink) return;
    processedLink = initialLink;
    const { hash } = initialLink;
    const { sharedPreview } = useSharedPreviewStore.getState();
    if (hash !== null && (isLinkClosed(hash) || previewHash(sharedPreview?.layout) === hash)) {
      dropLinkFromURL();
    } else {
      openLink(initialLink);
    }
  }, [initialCloudShareId, initialLink, openLink]);

  useEffect(() => {
    const openPastedLink = (event: HashChangeEvent): void => {
      if (cameFromAnotherPage(event)) return;
      leaveLink();
      const link = isEntryRead() ? readLink() : readRequestedLink();
      if (link.hash !== null && isLinkClosed(link.hash)) dropLinkFromURL();
      else openLink(link);
    };
    window.addEventListener('hashchange', openPastedLink);
    return () => window.removeEventListener('hashchange', openPastedLink);
  }, [openLink]);

  // Track whether we've started processing a cloud share (persists through Strict Mode remounts)
  const hasStartedCloudFetch = useRef(false);
  // Track mounted state across effect re-runs (not just a local variable that resets on cleanup)
  const isMountedRef = useRef(true);
  // Read behind a function boundary so checks after an await see the current
  // value rather than the `true` the effect assigned before it.
  const isMounted = (): boolean => isMountedRef.current;

  // Set mounted ref on mount/unmount (not on effect re-runs)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Handle cloud shares — fetch any non-local layout referenced in the URL.
  // First-time recipients of a share link land here; auto-tracking into
  // "Shared with me" happens after a successful fetch.
  useEffect(() => {
    if (!initialCloudShareId) {
      return;
    }

    // Wait for library and shared-with-me list to load before checking
    if (!libraryIsLoaded || !sharedWithMeLoaded) {
      return;
    }

    // Check if this layout exists locally - if so, let useLayoutRouting handle it
    const isLocalLayout = libraryEntries.some(
      (entry) => entry.id === initialCloudShareId || entry.cloudShare?.id === initialCloudShareId
    );
    if (isLocalLayout) {
      answeredLink = initialLink;
      return;
    }

    // Check if we already loaded this share (prevents re-fetching on effect re-runs)
    if (sharedLayoutCloudShareId === initialCloudShareId) {
      answeredLink = initialLink;
      return;
    }

    if (answeredLink === initialLink && getCloudShareIdFromURL() !== initialCloudShareId) {
      return;
    }

    if (isLinkClosed(initialCloudShareId)) {
      answeredLink = initialLink;
      nameOwnLayoutInURL();
      return;
    }

    // Prevent double-fetch in Strict Mode (first mount starts fetch, second mount should skip)
    if (hasStartedCloudFetch.current) {
      return;
    }
    hasStartedCloudFetch.current = true;

    const openedBefore = openedLink;
    const isWanted = (): boolean => isMounted() && openedLink === openedBefore;

    const loadCloudShare = async () => {
      setIsLoading(true);

      const result = await fetchShare(initialCloudShareId);

      if (!isWanted()) return;

      // Don't clear URL - keep the share URL visible for better UX
      // The sharedLayoutCloudShareId check above prevents re-fetching

      setIsLoading(false);

      if (!isOk(result)) {
        const message = getUserMessage(result.error);
        addToast(t('toast.sharedLayoutFailed', { error: message }), 'error');
        // On 404, clear the stale share URL so the address bar reflects the
        // user's actual layout (e.g. owner returning to a bookmark after the
        // share was deleted, or anyone opening a deleted/expired link).
        if (
          result.error.code === 'API_NOT_FOUND' &&
          getCloudShareIdFromURL() === initialCloudShareId
        ) {
          clearCloudShareFromURL();
        }
        return;
      }

      const { metadata, linkedDesigns, meshFiles } = result.value;
      const canStore = await canStoreDesigns(linkedDesigns);
      if (!isWanted()) return;
      if (isErr(canStore)) {
        const error = t('share.problem.not-loaded');
        addToast(t('toast.sharedLayoutFailed', { error }), 'error');
        return;
      }
      // Before the restore, which stores designs.
      if (previewEdited() && !(await mayLeavePreview())) return;
      if (!isWanted()) return;
      const asked = useLayoutStore.getState().layout;
      const permission = metadata.permission;
      // The designs name their meshes by file; each pocket shows as pending
      // until its file arrives.
      if (meshFiles) {
        void import('@/shared/generation/meshCloud').then(({ fetchSharedMeshFiles }) =>
          fetchSharedMeshFiles(meshFiles)
        );
      }

      // Materialize the sharer's bin designs locally and repoint the bins at
      // them, so the recipient sees real geometry and can export each bin
      //. A storage failure degrades to the plain layout rather than
      // dropping the share.
      let layout = result.value.layout;
      let designIds: Record<string, string> | undefined;
      if (linkedDesigns && linkedDesigns.length > 0) {
        try {
          const { restoreSharedDesigns } = await import('@/core/storage');
          const restored = await restoreSharedDesigns(initialCloudShareId, layout, linkedDesigns);
          layout = restored.layout;
          designIds = restored.designIds;
        } catch (e) {
          console.error('Failed to restore shared bin designs:', e);
        }
      }

      if (!isWanted()) return;

      // The open preview takes edits during the restore, and the answer was not about those.
      const isEditedAgain = previewEdited() && useLayoutStore.getState().layout !== asked;
      if (isEditedAgain && !(await mayLeavePreview())) return;
      if (!isWanted()) return;

      const nameShareInURL = (): void => {
        if (getCloudShareIdFromURL() !== initialCloudShareId) {
          setLayoutURL(initialCloudShareId, layout.name);
        }
      };
      // Before the save, so that a failed save leaves a link to try again.
      nameShareInURL();
      await openAfterSave(() => {
        answeredLink = initialLink;
        // A layout switch ahead in the queue can change the address.
        nameShareInURL();
        // Auto-track this share in "Shared with me" (unless it's the owner's own)
        try {
          const preview = computePreview(layout);
          trackSharedLayout(initialCloudShareId, layout, metadata.authorName, permission, preview);
        } catch (e) {
          console.error('Failed to track shared layout:', e);
        }
        loadLayoutPreview(
          layout,
          metadata.authorName,
          initialCloudShareId,
          permission,
          metadata.lastUpdatedAt,
          designIds
        );
        sayDesignsLeftOut(namesLeftOut(linkedDesigns, new Set(Object.keys(designIds ?? {}))), t);
      }, isWanted);
    };

    void loadCloudShare().then(() => {
      if (isMounted()) answeredLink = initialLink;
    });
    // No cleanup needed - isMountedRef is managed by the separate mount/unmount effect
  }, [
    initialLink,
    initialCloudShareId,
    loadLayoutPreview,
    openAfterSave,
    addToast,
    trackSharedLayout,
    libraryIsLoaded,
    sharedWithMeLoaded,
    libraryEntries,
    sharedLayoutCloudShareId,
    t,
  ]);

  // Show loading state for cloud shares
  if (isLoading) {
    return (
      <div className="fixed inset-0 bg-overlay-dark flex items-center justify-center z-50">
        <div className="bg-surface-elevated rounded-lg p-6 flex items-center gap-3">
          <svg
            className="w-5 h-5 animate-spin motion-reduce:animate-none text-accent"
            viewBox="0 0 24 24"
            fill="none"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          <span className="text-content">{t('share.loadingShared')}</span>
        </div>
      </div>
    );
  }

  // The banner for URL shares is in Header
  return null;
}
