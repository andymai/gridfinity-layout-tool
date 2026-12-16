/**
 * Hook for managing cloud share state and operations.
 */

import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLibraryStore } from '@/core/store/library';
import { useLayoutStore } from '@/core/store/layout';
import { useInteractionStore } from '@/core/store/interaction';
import type { SharePermission, CloudShareInfo, LayoutId } from '@/core/types';
import { layoutId as toLayoutId } from '@/core/types';
import {
  createShare,
  updatePermission as updateSharePermission,
  deleteShare,
  type ShareResponse,
} from '@/core/api/share';
import { isOk, ok, getUserMessage } from '@/core/result';
import type { ApiError, StorageError } from '@/core/result';
import { copyToClipboard, loadLayoutResult } from '@/core/storage';
import { trackEvent } from '@/shared/analytics/posthog';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { slugify } from '@/shared/utils/slug';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { useTranslation } from '@/i18n';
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

interface CloudShareState {
  status: CloudShareStatus;
  result: CloudShareResult | null;
  error: CloudShareError | null;
  existingShare: CloudShareInfo | null;
  hasActiveShare: boolean;
}

interface CloudShareActions {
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

/**
 * Hook for managing cloud share operations for a specific layout.
 * @param layoutId - Optional layout ID (defaults to active layout)
 */
export function useCloudShare(layoutId?: string): CloudShareState & CloudShareActions {
  const t = useTranslation();
  const [status, setStatus] = useState<CloudShareStatus>('idle');
  const [result, setResult] = useState<CloudShareResult | null>(null);
  const [error, setError] = useState<CloudShareError | null>(null);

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

  const openLayoutName = useLayoutStore((state) => state.layout.name);
  const announceToScreenReader = useInteractionStore((state) => state.announceToScreenReader);

  const targetLayoutId: LayoutId = layoutId ? toLayoutId(layoutId) : activeLayoutId;
  const isTargetOpen = targetLayoutId === activeLayoutId;

  const targetEntry = useMemo(
    () => entries.find((e) => e.id === targetLayoutId),
    [entries, targetLayoutId]
  );
  const existingShare = targetEntry?.cloudShare ?? null;
  const targetName = isTargetOpen ? openLayoutName : (targetEntry?.name ?? '');

  // Shares are now permanent, so active share is simply whether one exists
  const hasActiveShare = !!existingShare;

  const handleSuccess = useCallback(
    (response: ShareResponse) => {
      const shareInfo: CloudShareInfo = {
        id: response.id,
        deleteToken: response.deleteToken,
        sharedAt: Date.now(),
        permission: response.permission,
      };

      // Save to library
      setCloudShare(targetLayoutId, shareInfo);

      setResult({
        id: response.id,
        url: response.url,
        deleteToken: response.deleteToken,
        permission: response.permission,
      });

      setStatus('success');
      announceToScreenReader(t('cloudShare.announce.sharedSuccess'));

      // Both describe the open layout.
      if (isTargetOpen) {
        mlTracking.trackSnapshot('share');
        mlTracking.trackQuality('shared');
      }

      // Auto-copy URL
      void copyToClipboard(response.url);
    },
    [targetLayoutId, isTargetOpen, setCloudShare, announceToScreenReader, t]
  );

  // The popover and the mobile panel render the error outside any live region,
  // so every error must go through here to reach a screen reader.
  const showError = useCallback(
    (message: string, code: string, retryAfter?: number) => {
      setError({ message, code, retryAfter });
      setStatus('error');
      announceToScreenReader(t('cloudShare.announce.shareFailed', { message }));
    },
    [announceToScreenReader, t]
  );

  const handleError = useCallback(
    (err: ApiError | StorageError) => {
      const message = shareErrorMessage(err, t);
      trackEvent('ui.shareFailed', { layoutId: '', error: `${err.code}: ${message}` });
      showError(message, err.code, 'retryAfter' in err ? err.retryAfter : undefined);
    },
    [showError, t]
  );

  const share = useCallback(
    async (permission: SharePermission = 'view'): Promise<boolean> => {
      if (!navigator.onLine) {
        showError(t('cloudShare.error.offlineShare'), 'NETWORK_ERROR');
        return false;
      }

      setStatus('sharing');
      setError(null);

      // The store holds only the open layout.
      const source = isTargetOpen
        ? ok(useLayoutStore.getState().layout)
        : await loadLayoutResult(targetLayoutId);
      if (!mountedRef.current) return false;
      if (!isOk(source)) {
        handleError(source.error);
        return false;
      }

      const result = await createShare(targetLayoutId, source.value, permission, authorName);

      // Prevent state updates if component unmounted during async operation
      if (!mountedRef.current) return false;

      if (isOk(result)) {
        handleSuccess(result.value);
        trackEvent('ui.featureUsed', { feature: 'cloud_share' });
        return true;
      } else {
        handleError(result.error);
        return false;
      }
    },
    [targetLayoutId, isTargetOpen, authorName, handleSuccess, handleError, showError, t]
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

      setStatus('updating');
      setError(null);

      const result = await updateSharePermission(
        existingShare.id,
        existingShare.deleteToken,
        permission
      );

      // Prevent state updates if component unmounted during async operation
      if (!mountedRef.current) return false;

      if (isOk(result)) {
        // Update local share info with new permission
        const shareInfo: CloudShareInfo = {
          ...existingShare,
          permission: result.value.permission,
          lastUpdatedAt: Date.now(),
        };
        setCloudShare(targetLayoutId, shareInfo);

        setResult({
          id: result.value.id,
          url: result.value.url,
          deleteToken: existingShare.deleteToken,
          permission: result.value.permission,
        });

        setStatus('success');
        announceToScreenReader(
          permission === 'edit'
            ? t('cloudShare.announce.shareUpdatedEdit')
            : t('cloudShare.announce.shareUpdatedView')
        );
        return true;
      } else {
        // Handle specific errors
        if (result.error.code === 'API_NOT_FOUND') {
          clearCloudShare(targetLayoutId);
          showError(t('cloudShare.error.shareWasDeleted'), result.error.code);
        } else if (result.error.code === 'API_UNAUTHORIZED') {
          clearCloudShare(targetLayoutId);
          showError(t('cloudShare.error.unableToUpdate'), result.error.code);
        } else {
          handleError(result.error);
        }
        return false;
      }
    },
    [
      existingShare,
      targetLayoutId,
      setCloudShare,
      clearCloudShare,
      handleError,
      showError,
      announceToScreenReader,
      t,
    ]
  );

  const remove = useCallback(async (): Promise<boolean> => {
    if (!existingShare) {
      return false;
    }

    if (!navigator.onLine) {
      showError(t('cloudShare.error.offlineDelete'), 'NETWORK_ERROR');
      return false;
    }

    setStatus('deleting');
    setError(null);

    const result = await deleteShare(existingShare.id, existingShare.deleteToken);

    // Prevent state updates if component unmounted during async operation
    if (!mountedRef.current) return false;

    if (isOk(result)) {
      clearCloudShare(targetLayoutId);
      setStatus('idle');
      setResult(null);
      announceToScreenReader(t('cloudShare.announce.deleted'));
      return true;
    } else {
      // If not found, it's already deleted - clear local state
      if (result.error.code === 'API_NOT_FOUND') {
        clearCloudShare(targetLayoutId);
        setStatus('idle');
        setResult(null);
        return true;
      }
      handleError(result.error);
      return false;
    }
  }, [
    existingShare,
    targetLayoutId,
    clearCloudShare,
    handleError,
    showError,
    announceToScreenReader,
    t,
  ]);

  const copyUrl = useCallback(async (): Promise<boolean> => {
    // Construct URL using unified /l/{shareId}/{slug} format
    const shareId = result?.id || existingShare?.id;
    if (!shareId) return false;

    const url = `${window.location.origin}/l/${shareId}/${slugify(targetName)}`;
    const success = await copyToClipboard(url);
    if (success) {
      announceToScreenReader(t('cloudShare.announce.linkCopied'));
    }
    return success;
  }, [result, existingShare, targetName, announceToScreenReader, t]);

  const reset = useCallback(() => {
    setStatus('idle');
    setResult(null);
    setError(null);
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
