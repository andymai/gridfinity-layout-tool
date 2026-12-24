import { Suspense } from 'react';
import { Dialog } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useCommunityDetailStore } from '@/core/store/communityDetail';
import { useCommunityDigestStore } from '@/core/store/communityDigest';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import {
  clearLocalPublishedId,
  editOriginalCommunityDesign,
  openPublishForActiveDesign,
  remixCommunityDesign,
} from './communityDesignerBridge';
import { GalleryTabBar } from './GalleryTabBar';
import { useGalleryTab } from './useGalleryTab';

// Per-tab lazy chunks: a static import here would pull both features'
// component trees (three.js included) into the shell chunk on first paint.
const ExamplesTabContent = lazyWithRetry(() =>
  import('@/features/bin-designer/components/ExampleGallery').then(
    namedExport('ExampleGalleryContent')
  )
);
const CommunityTabContent = lazyWithRetry(() =>
  import('@/features/community/components/CommunityGalleryTab').then(
    namedExport('CommunityGalleryTab')
  )
);
const CommunityDetail = lazyWithRetry(() =>
  import('@/features/community/components/CommunityDetail').then(namedExport('CommunityDetail'))
);

interface DesignGalleryModalProps {
  onClose: () => void;
}

export function DesignGalleryModal({ onClose }: DesignGalleryModalProps) {
  const t = useTranslation();
  const { activeTab, setActiveTab, showNewDot } = useGalleryTab();
  const detailOpen = useCommunityDetailStore((s) => s.request !== null);
  // The one-shot "never opened" dot and the unseen-digest dot share the tab
  // bar's single indicator; either signal lights it.
  const hasUnseenDigest = useCommunityDigestStore((s) => s.hasUnseenDeltas);

  return (
    <>
      <Dialog.Root
        open
        onClose={onClose}
        size="5xl"
        height="fixed"
        fullScreen="mobile"
        closeOnOverlayClick
      >
        {/* Title and tabs share one row. As two rows they spent ~110px on
            chrome before the first card, and this dialog has a fixed height,
            so that came straight out of the gallery body. */}
        <Dialog.Header
          title={t('binExamples.gallery.title')}
          bordered
          density="compact"
          closeAriaLabel={t('common.close')}
        >
          <GalleryTabBar
            activeTab={activeTab}
            onTabChange={setActiveTab}
            showNewDot={showNewDot || hasUnseenDigest}
          />
        </Dialog.Header>
        <Dialog.Body padding="none" scroll={false}>
          <div
            key={activeTab}
            className="flex min-h-0 flex-1 flex-col"
            role="tabpanel"
            // Focusable per APG: during the loading skeleton the panel has no
            // focusable child, so Tab from the active tab needs a landing spot.
            tabIndex={0}
            id={`gallery-tabpanel-${activeTab}`}
            aria-labelledby={`gallery-tab-${activeTab}`}
          >
            <Suspense fallback={<LoadingFallback variant="panel" label={t('loading.gallery')} />}>
              {activeTab === 'community' ? (
                <CommunityTabContent
                  onRequestClose={onClose}
                  onRequestPublish={openPublishForActiveDesign}
                  onEditOwnDesign={editOriginalCommunityDesign}
                  onOwnDesignUnpublished={clearLocalPublishedId}
                  surface="tab"
                />
              ) : (
                <ExamplesTabContent onRequestClose={onClose} />
              )}
            </Suspense>
          </div>
        </Dialog.Body>
      </Dialog.Root>

      {detailOpen && (
        <Suspense fallback={null}>
          <CommunityDetail
            onRequestCloseGallery={onClose}
            onRemixDesign={remixCommunityDesign}
            onEditOriginal={editOriginalCommunityDesign}
            surface="tab"
          />
        </Suspense>
      )}
    </>
  );
}
