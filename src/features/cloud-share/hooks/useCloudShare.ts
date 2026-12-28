/**
 * Hook for managing cloud share state and operations.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '@/core/store/library';
import { useLayoutStore } from '@/core/store/layout';
import { useInteractionStore } from '@/core/store/interaction';
import type { SharePermission, CloudShareInfo, LayoutId, LayoutEntry } from '@/core/types';
import { layoutId as toLayoutId } from '@/core/types';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { linksOf } from '@/core/shareLinks';
import {
  createShare,
  updatePermission as updateSharePermission,
  deleteShare,
  type ShareResponse,
} from '@/core/api/share';
import { isOk, ok, getUserMessage } from '@/core/result';
import type { ApiError, Result, StorageError } from '@/core/result';
import { copyToClipboard, loadLayoutResult } from '@/core/storage';
import { trackEvent } from '@/shared/analytics/posthog';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { slugify } from '@/shared/utils/slug';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { useTranslation } from '@/i18n';
import { queueShareRequest } from '@/features/cloud-share/utils/shareRequests';
import type { TFunction } from '@/i18n';

export type CloudShareStatus = 'idle' | 'sharing' | 'updating' | 'deleting' | 'success' | 'error';

interface CloudShareResult {
  id: string;
  url: string;
  deleteToken: string;
  permission: SharePermission;
}

interface CloudShareError {
  message: string;
  code: string;
  retryAfter?: number;
}

interface ShareRequestState {
  status: CloudShareStatus;
  result: CloudShareResult | null;
  error: CloudShareError | null;
}

const IDLE: ShareRequestState = { status: 'idle', result: null, error: null };

interface CloudShareState extends ShareRequestState {
  existingShare: CloudShareInfo | null;
  hasActiveShare: boolean;
}

interface CloudShareActions {
  /** Resolves to true only when the layout is shared and its link is in the clipboard. */
  share: (permission?: SharePermission) => Promise<boolean>;
  updatePermission: (permission: SharePermission) => Promise<boolean>;
  remove: () => Promise<boolean>;
  copyUrl: () => Promise<boolean>;
  reset: () => void;
}

// MIRROR: `ContentField` in `api/_lib/contentFilter.ts`.
const BLOCKED_FIELD_KEYS = new Map<string, string>([
  ['layoutName', 'cloudShare.error.blockedLayoutName'],
  ['category', 'cloudShare.error.blockedCategory'],
  ['binLabel', 'cloudShare.error.blockedBinLabel'],
  ['binNotes', 'cloudShare.error.blockedBinNotes'],
  ['binItem', 'cloudShare.error.blockedBinItem'],
  ['binProperty', 'cloudShare.error.blockedBinProperty'],
  ['linkedDesign', 'cloudShare.error.blockedLinkedDesign'],
  ['authorName', 'cloudShare.error.blockedAuthorName'],
]);

function shareErrorMessage(err: ApiError | StorageError, t: TFunction): string {
  if (err.code === 'STORAGE_MESH_MISSING') return t('toast.meshFileMissing');
  if (err.code === 'API_CONTENT_BLOCKED') {
    const field = err.blockedFields?.[0];
    const key = field === undefined ? undefined : BLOCKED_FIELD_KEYS.get(field);
    return t(key ?? 'cloudShare.error.blocked');
  }
  return getUserMessage(err);
}

/** The entry as it is now. A request before this one may have changed it since the last render. */
function currentEntry(id: LayoutId): LayoutEntry | undefined {
  return useLibraryStore.getState().library.entries.find((e) => e.id === id);
}

/**
 * Hook for managing cloud share operations for a specific layout.
 * @param layoutId - Optional layout ID (defaults to the open layout)
 */
export function useCloudShare(layoutId?: string): CloudShareState & CloudShareActions {
  const t = useTranslation();
  const [request, setRequest] = useState<(ShareRequestState & { layoutId: LayoutId }) | null>(null);

  // Track mount state to prevent state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { activeLayoutId, entries, authorName } = useLibraryStore(
    useShallow((state) => ({
      activeLayoutId: state.library.activeLayoutId,
      entries: state.library.entries,
      authorName: state.library.settings.authorName,
    }))
  );

  const { setCloudShare, clearCloudShare } = useMutations();

  const { openLayoutId, openLayoutName } = useLayoutStore(
    useShallow((state) => ({
      openLayoutId: state.activeLayoutId,
      openLayoutName: state.layout.name,
    }))
  );
  const announceToScreenReader = useInteractionStore((state) => state.announceToScreenReader);

  // A preview covers the active layout of the library without being in it.
  const implicitId = openLayoutId === SHARED_PREVIEW_ID ? SHARED_PREVIEW_ID : activeLayoutId;
  const targetLayoutId: LayoutId = layoutId ? toLayoutId(layoutId) : implicitId;
  // The header button keeps one hook while the open layout changes.
  const { status, result, error } = request?.layoutId === targetLayoutId ? request : IDLE;

  const targetEntry = useMemo(
    () => entries.find((e) => e.id === targetLayoutId),
    [entries, targetLayoutId]
  );
  const existingShare = useMemo(() => {
    const shown = targetEntry?.cloudShare;
    if (!shown) return null;
    const canEdit = shown.others?.some(({ permission }) => permission === 'edit');
    return canEdit ? { ...shown, permission: 'edit' as const } : shown;
  }, [targetEntry]);
  const targetName = openLayoutId === targetLayoutId ? openLayoutName : (targetEntry?.name ?? '');

  // Shares are now permanent, so active share is simply whether one exists
  const hasActiveShare = !!existingShare;

  const start = useCallback(
    (status: 'sharing' | 'updating' | 'deleting') => {
      setRequest({ ...IDLE, layoutId: targetLayoutId, status });
    },
    [targetLayoutId]
  );

  const finish = useCallback(
    (state: Partial<ShareRequestState>) => {
      setRequest((current) =>
        current === null || current.layoutId === targetLayoutId
          ? { ...IDLE, ...state, layoutId: targetLayoutId }
          : current
      );
    },
    [targetLayoutId]
  );

  const handleSuccess = useCallback(
    async (response: ShareResponse): Promise<boolean> => {
      finish({
        status: 'success',
        result: {
          id: response.id,
          url: response.url,
          deleteToken: response.deleteToken,
          permission: response.permission,
        },
      });

      // Both describe the open layout.
      if (useLayoutStore.getState().activeLayoutId === targetLayoutId) {
        mlTracking.trackSnapshot('share');
        mlTracking.trackQuality('shared');
      }

      const linkCopied = await copyToClipboard(response.url);
      announceToScreenReader(
        t(linkCopied ? 'cloudShare.announce.sharedSuccess' : 'share.sharedSuccessfully')
      );
      return linkCopied;
    },
    [targetLayoutId, finish, announceToScreenReader, t]
  );

  // The popover and the mobile panel render the error outside any live region,
  // so every error must go through here to reach a screen reader.
  const showError = useCallback(
    (message: string, code: string, retryAfter?: number) => {
      finish({ status: 'error', error: { message, code, retryAfter } });
      announceToScreenReader(t('cloudShare.announce.shareFailed', { message }));
    },
    [finish, announceToScreenReader, t]
  );

  const handleError = useCallback(
    (err: ApiError | StorageError) => {
      const message = shareErrorMessage(err, t);
      trackEvent('ui.shareFailed', { error: `${err.code}: ${message}` });
      showError(message, err.code, 'retryAfter' in err ? err.retryAfter : undefined);
    },
    [showError, t]
  );

  const shareUrl = useCallback(
    (shareId: string) => `${window.location.origin}/l/${shareId}/${slugify(targetName)}`,
    [targetName]
  );

  // Each request reports its result before it waits for the library write. The
  // write of an edit share puts the app under another mutations provider, which
  // ends this hook.
  const changePermission = useCallback(
    async (held: CloudShareInfo, permission: SharePermission): Promise<boolean> => {
      const writes: Promise<void>[] = [];
      let changed: CloudShareResult | null = null;
      let lost: ApiError | null = null;
      let refused: ApiError | null = null;
      const shownLast = linksOf(held).reverse();
      for (const link of shownLast) {
        const { id, deleteToken } = link;
        const result = await updateSharePermission(id, deleteToken, permission);
        if (isOk(result)) {
          changed = { ...result.value, deleteToken };
          writes.push(
            setCloudShare(targetLayoutId, {
              ...link,
              permission: result.value.permission,
              lastUpdatedAt: Date.now(),
            })
          );
          continue;
        }
        if (['API_NOT_FOUND', 'API_UNAUTHORIZED'].includes(result.error.code)) {
          lost = result.error;
          writes.push(clearCloudShare(targetLayoutId, [deleteToken]));
        } else {
          refused = result.error;
        }
      }
      const failure = refused ?? (changed ? null : lost);
      const saved = Promise.all(writes);
      if (!mountedRef.current) {
        await saved;
        return false;
      }

      if (!failure) {
        finish({ status: 'success', result: changed });
        announceToScreenReader(
          permission === 'edit'
            ? t('cloudShare.announce.shareUpdatedEdit')
            : t('cloudShare.announce.shareUpdatedView')
        );
        await saved;
        return true;
      }

      if (failure.code === 'API_NOT_FOUND') {
        showError(t('cloudShare.error.shareWasDeleted'), failure.code);
      } else if (failure.code === 'API_UNAUTHORIZED') {
        showError(t('cloudShare.error.unableToUpdate'), failure.code);
      } else {
        handleError(failure);
      }
      await saved;
      return false;
    },
    [
      targetLayoutId,
      setCloudShare,
      clearCloudShare,
      finish,
      handleError,
      showError,
      announceToScreenReader,
      t,
    ]
  );

  const share = useCallback(
    async (permission: SharePermission = 'view'): Promise<boolean> => {
      if (!navigator.onLine) {
        showError(t('cloudShare.error.offlineShare'), 'NETWORK_ERROR');
        return false;
      }

      if (targetLayoutId === SHARED_PREVIEW_ID) {
        showError(t('cloudShare.error.unsavedPreview'), 'UNSAVED_PREVIEW');
        return false;
      }

      start('sharing');

      return queueShareRequest(targetLayoutId, async () => {
        // A panel that closed during its upload made the share already.
        const held = currentEntry(targetLayoutId)?.cloudShare;
        if (held && linksOf(held).some((link) => link.permission !== permission)) {
          const changed = await changePermission(held, permission);
          const shown = currentEntry(targetLayoutId)?.cloudShare ?? held;
          return changed && (await copyToClipboard(shareUrl(shown.id)));
        }
        if (held) {
          return mountedRef.current && (await handleSuccess({ ...held, url: shareUrl(held.id) }));
        }

        // The store holds only the open layout.
        const open = useLayoutStore.getState();
        const source =
          open.activeLayoutId === targetLayoutId
            ? ok(open.layout)
            : await loadLayoutResult(targetLayoutId);
        const result: Result<ShareResponse, ApiError | StorageError> = isOk(source)
          ? await createShare(targetLayoutId, source.value, permission, authorName)
          : source;

        if (!isOk(result)) {
          if (mountedRef.current) handleError(result.error);
          return false;
        }

        // Before the mounted check: the delete token exists nowhere else, so a
        // panel closed during the upload would leave a share nobody can remove.
        const { id, deleteToken } = result.value;
        const saved = setCloudShare(targetLayoutId, {
          id,
          deleteToken,
          sharedAt: Date.now(),
          permission: result.value.permission,
        });
        const isShown = mountedRef.current;
        const linkCopied = isShown ? handleSuccess(result.value) : false;
        if (isShown) trackEvent('ui.featureUsed', { feature: 'cloud_share' });
        await saved;
        // The layout, and with it the only place for the token, was deleted during the upload.
        if (!currentEntry(targetLayoutId)) await deleteShare(id, deleteToken);
        return linkCopied;
      });
    },
    [
      targetLayoutId,
      authorName,
      setCloudShare,
      changePermission,
      shareUrl,
      start,
      handleSuccess,
      handleError,
      showError,
      t,
    ]
  );

  const updatePermissionAction = useCallback(
    async (permission: SharePermission): Promise<boolean> => {
      if (!existingShare) {
        showError(t('cloudShare.error.noExistingShare'), 'NOT_FOUND');
        return false;
      }

      if (!navigator.onLine) {
        showError(t('cloudShare.error.offlineUpdate'), 'NETWORK_ERROR');
        return false;
      }

      start('updating');

      return queueShareRequest(targetLayoutId, async () => {
        const held = currentEntry(targetLayoutId)?.cloudShare;
        if (held) return changePermission(held, permission);
        if (mountedRef.current) showError(t('cloudShare.error.noExistingShare'), 'NOT_FOUND');
        return false;
      });
    },
    [existingShare, targetLayoutId, changePermission, start, showError, t]
  );

  const remove = useCallback(async (): Promise<boolean> => {
    if (!existingShare) {
      return false;
    }

    if (!navigator.onLine) {
      showError(t('cloudShare.error.offlineDelete'), 'NETWORK_ERROR');
      return false;
    }

    start('deleting');

    return queueShareRequest(targetLayoutId, async () => {
      const links = linksOf(currentEntry(targetLayoutId)?.cloudShare);
      const results = await Promise.all(
        links.map((link) => deleteShare(link.id, link.deleteToken))
      );
      const errors = results.map((result) =>
        isOk(result) || result.error.code === 'API_NOT_FOUND' ? null : result.error
      );
      const gone = links.filter((_, i) => errors[i] === null).map((link) => link.deleteToken);
      const failure = errors.find((error) => error !== null);
      const isShown = mountedRef.current;
      const saved = gone.length > 0 ? clearCloudShare(targetLayoutId, gone) : undefined;
      if (failure) {
        if (isShown) handleError(failure);
        await saved;
        return false;
      }
      if (isShown) {
        finish(IDLE);
        if (results.some(isOk)) announceToScreenReader(t('cloudShare.announce.deleted'));
      }
      await saved;
      return isShown;
    });
  }, [
    existingShare,
    targetLayoutId,
    clearCloudShare,
    start,
    finish,
    handleError,
    showError,
    announceToScreenReader,
    t,
  ]);

  const copyUrl = useCallback(async (): Promise<boolean> => {
    const shareId = result?.id || existingShare?.id;
    if (!shareId) return false;

    const success = await copyToClipboard(shareUrl(shareId));
    if (success) {
      announceToScreenReader(t('cloudShare.announce.linkCopied'));
    }
    return success;
  }, [result, existingShare, shareUrl, announceToScreenReader, t]);

  const reset = useCallback(() => {
    setRequest(null);
  }, []);

  return {
    status,
    result,
    error,
    existingShare,
    hasActiveShare,
    share,
    updatePermission: updatePermissionAction,
    remove,
    copyUrl,
    reset,
  };
}
