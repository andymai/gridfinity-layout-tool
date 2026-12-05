import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

// Route-, modal- and mount-level components App loads lazily so their chunks
// stay off the first-paint path.
export const LazySyncSessionMount = lazyWithRetry(() =>
  import('@/shell/sync/SyncSessionMount').then(namedExport('SyncSessionMount'))
);

export const CommandPalette = lazyWithRetry(() =>
  import('@/features/command-palette/components/CommandPalette').then(namedExport('CommandPalette'))
);
export const DesignLinkingDialogs = lazyWithRetry(() =>
  import('@/features/design-linking/components/DesignLinkingDialogs').then(
    namedExport('DesignLinkingDialogs')
  )
);
export const SharedLayoutImporter = lazyWithRetry(() =>
  import('@/features/cloud-share/components/SharedLayoutImporter').then(
    namedExport('SharedLayoutImporter')
  )
);
export const SharedLayoutBanner = lazyWithRetry(() =>
  import('@/features/cloud-share/components/SharedLayoutBanner').then(
    namedExport('SharedLayoutBanner')
  )
);
export const DesignerRoute = lazyWithRetry(() =>
  import('@/shell/DesignerRoute/DesignerRoute').then(namedExport('DesignerRoute'))
);
export const BaseplateRoute = lazyWithRetry(() =>
  import('@/shell/BaseplateRoute/BaseplateRoute').then(namedExport('BaseplateRoute'))
);
export const BaseplateLibraryInitMount = lazyWithRetry(() =>
  import('@/features/baseplate/components/BaseplateLibraryInitMount').then(
    namedExport('BaseplateLibraryInitMount')
  )
);
export const SupportersPage = lazyWithRetry(() =>
  import('@/features/supporters').then(namedExport('SupportersPage'))
);
export const Your2026Page = lazyWithRetry(() =>
  import('@/features/supporters/year').then(namedExport('Your2026Page'))
);
export const CommunityPage = lazyWithRetry(() =>
  import('@/features/community').then(namedExport('CommunityPage'))
);
// Dev-only: pre-renders one gallery example for the thumbnail generator.
// Inert in production via the `import.meta.env.DEV` gate at the route below.
export const DevThumbnailRoute = lazyWithRetry(() =>
  import('@/features/bin-designer/components/DevThumbnailRoute').then(
    namedExport('DevThumbnailRoute')
  )
);
export const HelpModal = lazyWithRetry(() =>
  import('@/shell/Modals/HelpModal').then(namedExport('HelpModal'))
);
export const MobileLayout = lazyWithRetry(() =>
  import('@/shell/layouts/MobileLayout').then(namedExport('MobileLayout'))
);
export const CollabProvider = lazyWithRetry(() =>
  import('@/shell/Collab/CollabProvider').then(namedExport('CollabProvider'))
);
export const WhatsNewModal = lazyWithRetry(() =>
  import('@/shell/Modals/WhatsNewModal').then(namedExport('WhatsNewModal'))
);
export const DesignGalleryModal = lazyWithRetry(() =>
  import('@/shell/Modals/DesignGalleryModal').then(namedExport('DesignGalleryModal'))
);
export const LabelsDialog = lazyWithRetry(() =>
  import('@/features/labels/components/LabelsDialog').then(namedExport('LabelsDialog'))
);
export const LabelsPage = lazyWithRetry(() =>
  import('@/features/labels/components/LabelsPage').then(namedExport('LabelsPage'))
);
export const ConnectPage = lazyWithRetry(() =>
  import('@/features/connect').then(namedExport('ConnectPage'))
);
export const CommunityPublishDialog = lazyWithRetry(() =>
  import('@/features/community/components/PublishDialog').then(namedExport('PublishDialog'))
);

interface PageFlags {
  readonly isDesignerRoute: boolean;
  readonly isBaseplateRoute: boolean;
  readonly isLabelsRoute: boolean;
  readonly isSupportersRoute: boolean;
  readonly isYour2026Route: boolean;
  readonly isConnectRoute: boolean;
}

export function routePage(flags: PageFlags, t: (key: string) => string) {
  if (flags.isDesignerRoute) return { Page: DesignerRoute, loading: t('loading.designer') };
  if (flags.isBaseplateRoute) return { Page: BaseplateRoute, loading: t('loading.baseplate') };
  if (flags.isLabelsRoute) return { Page: LabelsPage, loading: t('loading.labels') };
  if (flags.isSupportersRoute) return { Page: SupportersPage, loading: t('loading.supporters') };
  if (flags.isYour2026Route) return { Page: Your2026Page, loading: t('loading.your2026') };
  if (flags.isConnectRoute) return { Page: ConnectPage, loading: t('loading.connect') };
  return null;
}
