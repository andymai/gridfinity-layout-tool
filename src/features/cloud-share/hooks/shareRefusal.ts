import { CONSTRAINTS } from '@/core/constants';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import { shareErrorMessage } from '@/features/cloud-share/hooks/useCloudShare';
import type { ShareUpload, UploadError } from '@/features/cloud-share/utils';
import { getStaticTranslation as t } from '@/i18n';
import { hashDesignContent } from '@/shared/utils/binParamsHash';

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

export function refusalOf(
  layout: Layout,
  shareId: string,
  openLayout: () => Layout | null
): Pick<ShareUpload, 'content' | 'refusalStands' | 'refused'> {
  return {
    content: () => hashDesignContent(layout),
    refusalStands: () => {
      const { entries } = useLibraryStore.getState().library;
      const isHeld = entries.some(({ cloudShare }) => cloudShare?.id === shareId);
      const open = openLayout();
      return isHeld && (!open || hashDesignContent(open) === hashDesignContent(layout));
    },
    refused: (error) => {
      useToastStore.getState().addToast({
        message: t('cloudShare.error.linkNotUpdated', {
          name: layout.name,
          reason: refusalReason(layout, error),
        }),
        type: 'error',
        key: 'share-link-refused',
      });
    },
  };
}
