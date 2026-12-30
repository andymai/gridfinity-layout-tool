import { CONSTRAINTS } from '@/core/constants';
import { loadLayoutAsync } from '@/core/storage';
import { useLayoutStore } from '@/core/store/layout';
import { asImported } from '@/core/store/layout/coreActions';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import type { CloudShareInfo, Layout, LayoutId } from '@/core/types';
import { shareErrorMessage } from '@/features/cloud-share/hooks/useCloudShare';
import type { ShareUpload, UploadError } from '@/features/cloud-share/utils';
import { getStaticTranslation as t } from '@/i18n';
import { sharedLayoutFingerprint } from '@/shared/utils/roomLinkStamp';
import { salvageImport } from '@/shared/utils/validation';

function refusalReason(layout: Layout, error: UploadError): string {
  const max = CONSTRAINTS.GRID_MAX;
  switch (error.code) {
    case 'API_NOT_FOUND':
    case 'API_EXPIRED':
      return t('cloudShare.error.shareWasDeleted');
    case 'API_UNAUTHORIZED':
      return t('cloudShare.error.unableToUpdate');
    case 'API_VALIDATION_ERROR':
      return layout.bins.some((bin) => bin.width > max || bin.depth > max)
        ? t('toast.binTooLarge', { max })
        : shareErrorMessage(error, t);
    default:
      return shareErrorMessage(error, t);
  }
}

function editorFingerprint(layout: Layout): string {
  return sharedLayoutFingerprint(asImported(layout));
}

function matchesStored(layout: Layout, stored: Layout): boolean {
  const loaded = salvageImport(layout);
  return editorFingerprint(loaded.valid ? loaded.layout : layout) === editorFingerprint(stored);
}

export function refusalOf(
  layout: Layout,
  { id, deleteToken }: Pick<CloudShareInfo, 'id' | 'deleteToken'>
): Pick<ShareUpload, 'content' | 'refusalStands' | 'refused'> {
  const holderId = (): LayoutId | undefined =>
    useLibraryStore
      .getState()
      .library.entries.find(
        ({ cloudShare }) => cloudShare?.id === id && cloudShare.deleteToken === deleteToken
      )?.id;
  const matchesOpen = (holder: LayoutId): boolean | null => {
    const open = useLayoutStore.getState();
    return open.activeLayoutId === holder
      ? editorFingerprint(open.layout) === editorFingerprint(layout)
      : null;
  };
  return {
    content: () => `${deleteToken}:${editorFingerprint(layout)}`,
    refusalStands: async () => {
      const holder = holderId();
      if (!holder) return false;
      const before = matchesOpen(holder);
      if (before !== null) return before;
      const stored = await loadLayoutAsync(holder).catch(() => {
        // An unreadable copy does not show that the owner corrected the layout.
        return null;
      });
      if (holderId() !== holder) return false;
      return matchesOpen(holder) ?? (stored === null || matchesStored(layout, stored));
    },
    refused: (error) => {
      useToastStore.getState().addToast({
        message: t('cloudShare.error.linkNotUpdated', {
          name: layout.name,
          reason: refusalReason(layout, error),
        }),
        type: 'error',
        key: `share-link-refused:${id}`,
      });
    },
  };
}
