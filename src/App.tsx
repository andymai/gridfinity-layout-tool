import { useCallback, useEffect, useLayoutEffect, useState, Suspense } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { GlobalSettingsModal } from '@/shell/Modals/SettingsModal/GlobalSettingsModal';
import { useProposalReviewRoute } from '@/shell/AskAi/useProposalReviewRoute';
import { HalfGridModeBlockedHost, LayoutConflictHost, PreviewLeaveDialog } from '@/shell/Modals';
import {
  queueLibraryWrite,
  withOpenEntry,
  useLayoutStore,
  useSelectionStore,
  useViewStore,
} from '@/core/store';
import { setLibraryWithoutLost, useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import { useCommunityPublishStore } from '@/core/store/communityPublish';
import { initLayoutAnalytics } from '@/core/store/layoutAnalytics';
import {
  useAutoSave,
  usePreviewEditsGuard,
  useResponsive,
  useCrossTabSync,
  usePWAUpdate,
  useAnalytics,
  useStorageMigration,
  useSnapshotAutoSave,
  useLocalStorageCleanup,
  useTabletPanels,
  useCollabMode,
} from '@/shared/hooks';
import { useKeyboard } from '@/shell/keyboard';
import { useDrawerLinkImport, useLayoutRouting } from '@/features/layout-library';
import { useOwnedShareSync } from '@/features/cloud-share/hooks/useOwnedShareSync';
import {
  closeOpenLayoutLink,
  closeOwnLinkAtStart,
  returnToLink,
} from '@/features/cloud-share/utils/linkAtStart';
import { reconcileLibraryAsync, isShareURL } from '@/core/storage';
import {
  LazySyncSessionMount,
  CommandPalette,
  DesignLinkingDialogs,
  SharedLayoutImporter,
  SharedLayoutBanner,
  BaseplateLibraryInitMount,
  CommunityPage,
  DevThumbnailRoute,
  HelpModal,
  MobileLayout,
  CollabProvider,
  WhatsNewModal,
  DesignGalleryModal,
  LabelsDialog,
  routePage,
  CommunityPublishDialog,
} from './App.lazyComponents';
import { routeTitleKey, useRouteMeta } from '@/shared/hooks/useRouteMeta';
import { useAppWindowEvents } from '@/shared/hooks/useAppWindowEvents';
import { Sidebar } from '@/shell/Sidebar';
import { Header } from '@/shell/Header';
import { LayoutStrip } from '@/shell/layouts/LayoutStrip';
import { RightPanel } from '@/shell/RightPanel';
import { DragPreview } from '@/shell/DragPreview';
import { ToastContainer } from '@/shared/components/Toast';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import {
  BackgroundMountBoundary,
  DialogMountBoundary,
} from '@/shared/components/BackgroundMountBoundary';
import { BinContextMenuWrapper } from '@/shell/Mobile/BinContextMenuWrapper';
import { TabletPanelOverlay, TabletPanelTriggers } from '@/shell/Tablet';
import { MutationsRelay, useAskAiShell } from '@/shell/AskAi';
import { LiveRegion } from '@/shell/LiveRegion';
import { ShellGrid } from '@/shell/layouts/ShellGrid';
import { LocalMutationsProvider } from '@/shared/contexts';
import { DesignStoreRegistration } from '@/shell/registrations/DesignStoreRegistration';
import { LinkedRiseRegistration } from '@/shell/registrations/LinkedRiseRegistration';
import { useTranslation } from '@/i18n';
import { useCommandPalette } from '@/features/command-palette/hooks/useCommandPalette';
import { useOnboarding } from '@/features/onboarding';
import { useWhatsNewAutoOpen } from '@/features/whats-new';
import { useThemeEffect } from '@/shared/hooks/useThemeEffect';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useSupportersRouting } from '@/shared/hooks/useSupportersRouting';
import { useYour2026Routing } from '@/shared/hooks/useYour2026Routing';
import { useLabelsRouting } from '@/shared/hooks/useLabelsRouting';
import { useConnectRouting } from '@/shared/hooks/useConnectRouting';
import { useCommunityRouting } from '@/shared/hooks/useCommunityRouting';
import { useRecordLastTool } from '@/shell/hooks/useRecordLastTool';
import {
  clearLocalPublishedId,
  editOriginalCommunityDesign,
  openPublishForActiveDesign,
  remixCommunityDesign,
} from '@/shell/Modals/DesignGalleryModal/communityDesignerBridge';
import { usePlaceBinFromURL } from '@/features/bin-designer/hooks/usePlaceBinInLayout';
import { useBackgroundThumbnailRegen } from '@/features/bin-designer/hooks/useBackgroundThumbnailRegen';
import { useMeshFileMaintenance } from '@/features/bin-designer/hooks/useMeshFileMaintenance';
import { useSpaceMouseDevice } from '@/shared/spacemouse/useSpaceMouseDevice';
import { useKofiThanks } from '@/shared/supporter/kofiThanks';
import { useCommunityPublishReturn } from '@/shared/hooks/useCommunityPublishReturn';
import { useCommunityLikeReturn } from '@/shell/hooks/useCommunityLikeReturn';
import { usePrefetchChunks } from '@/shell/hooks/usePrefetchChunks';
import { useCommunityDigestCheck } from '@/shell/hooks/useCommunityDigestCheck';
import { usePlacesFindResults } from '@/shell/hooks/usePlacesFindResults';
import { useBinDeepLink } from '@/features/places/hooks/useBinDeepLink';
import { useDesignMargins } from '@/features/design-linking/hooks/useDesignMargins';
import { DesignLinkingFallback } from '@/features/design-linking/components/DesignLinkingFallback';
import { DesignLinkingLoading } from '@/features/design-linking/components/DesignLinkingLoading';
import { SharedLayoutBannerFallback } from '@/features/cloud-share/components/SharedLayoutBannerFallback';

let hasRenderedInitialLayout = false;

export default function App() {
  const t = useTranslation();
  useThemeEffect();
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isMobileHelpOpen, setIsMobileHelpOpen] = useState(false);

  const { isDesignerRoute, navigateToDesigner } = useDesignerRouting();
  const { isBaseplateRoute } = useBaseplateRouting();
  const { isSupportersRoute, navigateToSupporters } = useSupportersRouting();
  const { isYour2026Route } = useYour2026Routing();
  const { isCommunityRoute, communityDesignIdFromUrl } = useCommunityRouting();
  const { isLabelsRoute } = useLabelsRouting();
  const { isConnectRoute } = useConnectRouting();
  // Dev-only thumbnail capture route. Suppresses layout/designer routing so
  // those hooks don't rewrite the URL and strip the query params we depend on.
  const isDevThumbnailRoute =
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('devThumbnails') === '1';
  // Every route tree except the layout editor. Hooks that act on the layout
  // (its shortcuts, its URL slug) stand down here; add new routes to this one
  // expression rather than to each call site.
  const isNonLayoutRoute =
    isDesignerRoute ||
    isBaseplateRoute ||
    isSupportersRoute ||
    isYour2026Route ||
    isCommunityRoute ||
    isLabelsRoute ||
    isConnectRoute ||
    isDevThumbnailRoute;
  useRecordLastTool({ isDesignerRoute, isBaseplateRoute, isNonLayoutRoute });
  useProposalReviewRoute(isNonLayoutRoute);
  const { open: commandPaletteOpen, setOpen: setCommandPaletteOpen } = useCommandPalette({
    disabled: isNonLayoutRoute && !isDesignerRoute,
  });
  const binExampleGalleryOpen = useBinExampleGalleryStore((s) => s.isOpen);
  const closeBinExampleGallery = useBinExampleGalleryStore((s) => s.close);
  const communityPublishOpen = useCommunityPublishStore((s) => s.isOpen);
  const placesFindResults = usePlacesFindResults(!isNonLayoutRoute);
  useBinDeepLink(!isNonLayoutRoute);
  const [commandPaletteInitialQuery, setCommandPaletteInitialQuery] = useState('');

  const routeFlags = {
    isDesignerRoute,
    isBaseplateRoute,
    isSupportersRoute,
    isYour2026Route,
    isCommunityRoute,
    isLabelsRoute,
    isConnectRoute,
  };
  useRouteMeta({ ...routeFlags, communityDesignIdFromUrl });
  const { isMobile, isTablet } = useResponsive();

  const { shouldShowDrawTutorial } = useOnboarding();

  const whatsNewOpen = useViewStore((state) => state.whatsNewOpen);
  const labelsOpen = useViewStore((state) => state.labelsOpen);
  const contextMenu = useViewStore((state) => state.contextMenu);
  const hideContextMenu = useViewStore((state) => state.hideContextMenu);

  const { isCollaborative, shareId } = useCollabMode();
  const hasSharedLayoutPreview = useSharedPreviewStore((state) => state.sharedPreview !== null);

  const [hasShareUrl, setHasShareUrl] = useState(() => {
    closeOwnLinkAtStart(useLibraryStore.getState().library.entries);
    return isShareURL();
  });
  const [wasNonLayoutRoute, setWasNonLayoutRoute] = useState(isNonLayoutRoute);
  if (wasNonLayoutRoute !== isNonLayoutRoute) {
    setWasNonLayoutRoute(isNonLayoutRoute);
    if (isNonLayoutRoute) closeOpenLayoutLink();
    else if (returnToLink()) setHasShareUrl(true);
  }
  const hasDrawerLink = useDrawerLinkImport({
    disabled: hasShareUrl || isCollaborative || (isNonLayoutRoute && !isBaseplateRoute),
    syncLayoutUrl: !isNonLayoutRoute,
  });

  usePlaceBinFromURL();
  useOwnedShareSync();
  useBackgroundThumbnailRegen(!isYour2026Route);
  useCommunityPublishReturn();
  useCommunityLikeReturn();
  useCommunityDigestCheck();

  useEffect(() => {
    return initLayoutAnalytics();
  }, []);

  useEffect(() => {
    void queueLibraryWrite(async (library) => {
      const cleaned = await reconcileLibraryAsync(library);
      if (cleaned) setLibraryWithoutLost(withOpenEntry(cleaned));
    }).catch(() => {});
  }, []);

  const {
    leftPanelOpen: tabletLeftPanelOpen,
    rightPanelOpen: tabletRightPanelOpen,
    openLeftPanel,
    closeLeftPanel,
    openRightPanel,
    closeRightPanel,
  } = useTabletPanels(isTablet);

  const askAi = useAskAiShell({ ...routeFlags, isNonLayoutRoute, openLeftPanel, closeRightPanel });

  const { layers, categories } = useLayoutStore(
    useShallow((state) => ({
      layers: state.layout.layers,
      categories: state.layout.categories,
    }))
  );
  const activeLayerId = useSelectionStore((state) => state.activeLayerId);
  const activeCategoryId = useSelectionStore((state) => state.activeCategoryId);
  const setActiveLayer = useSelectionStore((state) => state.setActiveLayer);
  const setActiveCategory = useSelectionStore((state) => state.setActiveCategory);

  useLayoutEffect(() => {
    const layerExists = layers.some((l) => l.id === activeLayerId);
    if ((!activeLayerId || !layerExists) && layers.length > 0) {
      setActiveLayer(layers[0].id);
    }
    const categoryExists = categories.some((c) => c.id === activeCategoryId);
    if (!categoryExists && categories.length > 0) {
      setActiveCategory(categories[0].id);
    }
  }, [activeLayerId, activeCategoryId, layers, categories, setActiveLayer, setActiveCategory]);

  useKeyboard({ disabled: isNonLayoutRoute });
  useSpaceMouseDevice();
  useKofiThanks();
  const saveStatus = useAutoSave();
  usePreviewEditsGuard();
  useCrossTabSync();
  useLayoutRouting({ skip: isNonLayoutRoute });
  usePWAUpdate();
  useAnalytics();

  // Suppressed on arrivals that came for something specific and while the
  // first-run tutorial is still up: the digest is for someone returning to
  // their own drawer, not for someone opening a shared link.
  useWhatsNewAutoOpen({
    allowed:
      !hasShareUrl &&
      !hasDrawerLink &&
      !isCollaborative &&
      !isCommunityRoute &&
      !isSupportersRoute &&
      !isYour2026Route &&
      !isConnectRoute &&
      !hasSharedLayoutPreview &&
      !shouldShowDrawTutorial,
  });
  useStorageMigration();
  useDesignMargins();
  useSnapshotAutoSave();
  useLocalStorageCleanup();
  useMeshFileMaintenance();
  usePrefetchChunks(!isYour2026Route && !isSupportersRoute);

  const entranceClass = hasRenderedInitialLayout ? '' : 'animate-fade-in';
  useEffect(() => {
    hasRenderedInitialLayout = true;
  }, []);

  const showsMobileLayout = isMobile && !isNonLayoutRoute;
  if (isMobileHelpOpen && !showsMobileLayout) setIsMobileHelpOpen(false);
  const openHelp = useCallback(() => {
    if (showsMobileLayout) setIsMobileHelpOpen(true);
    else setIsHelpOpen(true);
  }, [showsMobileLayout]);

  useAppWindowEvents({
    setIsHelpOpen,
    openHelp,
    setCommandPaletteOpen,
    setCommandPaletteInitialQuery,
    navigateToSupporters,
    navigateToDesigner,
  });

  const closeLabels = () => useViewStore.getState().setLabelsOpen(false);
  const onCommandPaletteOpenChange = (open: boolean) => {
    setCommandPaletteOpen(open);
    // Clear the initial query on close so the next ⌘K open
    // (which bypasses the event listener) doesn't see a stale value.
    if (!open) setCommandPaletteInitialQuery('');
  };

  const wrapWithMutations = (content: React.ReactNode) => {
    const dialogs = (
      <>
        <MutationsRelay />
        <HalfGridModeBlockedHost />
        <BackgroundMountBoundary
          mountName="DesignLinkingDialogs"
          loading={<DesignLinkingLoading />}
          fallback={<DesignLinkingFallback />}
        >
          <DesignLinkingDialogs />
        </BackgroundMountBoundary>
        {/* Own Suspense so planner baseplate resolution isn't gated on the
            unrelated design-linking chunk loading, and its own boundary so a
            chunk that never arrives costs the margin resolution rather than
            the app. */}
        <BackgroundMountBoundary mountName="BaseplateLibraryInitMount">
          <BaseplateLibraryInitMount />
        </BackgroundMountBoundary>
      </>
    );
    if (isCollaborative && shareId) {
      return (
        <Suspense fallback={<LoadingFallback label={t('loading.collaboration')} />}>
          <CollabProvider shareId={shareId}>
            {content}
            {dialogs}
          </CollabProvider>
        </Suspense>
      );
    }
    return (
      <LocalMutationsProvider>
        {content}
        {dialogs}
      </LocalMutationsProvider>
    );
  };

  const sharedLayoutBanner = hasSharedLayoutPreview && (
    <BackgroundMountBoundary
      mountName="SharedLayoutBanner"
      fallback={<SharedLayoutBannerFallback />}
    >
      <SharedLayoutBanner />
    </BackgroundMountBoundary>
  );

  const routeContent = (() => {
    if (isDevThumbnailRoute) {
      return (
        <Suspense fallback={null}>
          <DevThumbnailRoute />
        </Suspense>
      );
    }

    const page = routePage(routeFlags, t);
    if (page) {
      return (
        <Suspense fallback={<LoadingFallback label={page.loading} />}>
          <page.Page {...askAi.slots} />
        </Suspense>
      );
    }

    if (isCommunityRoute) {
      return (
        <Suspense fallback={<LoadingFallback label={t('loading.community')} />}>
          <CommunityPage
            onRequestPublish={openPublishForActiveDesign}
            onRemixDesign={remixCommunityDesign}
            onEditOriginal={editOriginalCommunityDesign}
            onEditOwnDesign={editOriginalCommunityDesign}
            onOwnDesignUnpublished={clearLocalPublishedId}
          />
        </Suspense>
      );
    }

    if (isMobile) {
      return wrapWithMutations(
        <div className={`h-screen ${entranceClass}`}>
          <Suspense fallback={<LoadingFallback label={t('loading.mobileLayout')} />}>
            <MobileLayout
              isMobileHelpOpen={isMobileHelpOpen}
              setIsMobileHelpOpen={setIsMobileHelpOpen}
              saveStatus={saveStatus}
              AskAiButton={askAi.slots.AskAiButton}
            />
          </Suspense>
        </div>
      );
    }

    if (isTablet) {
      return wrapWithMutations(
        <div
          className={`h-screen flex flex-col overflow-hidden bg-surface text-content ${entranceClass}`}
        >
          {sharedLayoutBanner}

          <Header saveStatus={saveStatus} AskAiButton={askAi.slots.AskAiButton} />

          <div className="flex-1 flex overflow-hidden">
            <main className="flex-1 flex flex-col overflow-hidden bg-surface">
              <ShellGrid shouldShowDrawTutorial={shouldShowDrawTutorial} />
              <LayoutStrip />
            </main>
          </div>

          {/* Left sidebar as overlay */}
          <TabletPanelOverlay isOpen={tabletLeftPanelOpen} onClose={closeLeftPanel} side="left">
            <PanelErrorBoundary panelName="Sidebar">
              <Sidebar />
            </PanelErrorBoundary>
          </TabletPanelOverlay>

          <TabletPanelOverlay isOpen={tabletRightPanelOpen} onClose={closeRightPanel} side="right">
            <PanelErrorBoundary panelName="Inspector">
              <RightPanel />
            </PanelErrorBoundary>
          </TabletPanelOverlay>

          <DragPreview />

          {/* Panel trigger buttons (FABs) - shown when panels are closed */}
          <TabletPanelTriggers
            leftPanelOpen={tabletLeftPanelOpen}
            rightPanelOpen={tabletRightPanelOpen}
            onOpenLeftPanel={openLeftPanel}
            onOpenRightPanel={openRightPanel}
          />

          {/* Context menu (long-press on bin) */}
          {contextMenu && (
            <BinContextMenuWrapper
              binIds={contextMenu.binIds}
              position={contextMenu.position}
              onClose={hideContextMenu}
              source={contextMenu.source}
            />
          )}

          {hasShareUrl && (
            <BackgroundMountBoundary mountName="SharedLayoutImporter">
              <SharedLayoutImporter />
            </BackgroundMountBoundary>
          )}
        </div>
      );
    }

    return wrapWithMutations(
      <div
        className={`h-screen flex flex-col overflow-hidden bg-surface text-content ${entranceClass}`}
      >
        {/* Skip to content link for keyboard navigation */}
        <a href="#main-grid" className="skip-to-content">
          {t('app.skipToGridEditor')}
        </a>

        {sharedLayoutBanner}

        <Header saveStatus={saveStatus} AskAiButton={askAi.slots.AskAiButton} />

        {/* Main content area */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left sidebar */}
          <PanelErrorBoundary panelName="Sidebar">
            <Sidebar />
          </PanelErrorBoundary>

          {/* Grid area */}
          <main
            id="main-grid"
            className="flex-1 flex flex-col overflow-hidden bg-surface"
            tabIndex={-1}
          >
            <ShellGrid shouldShowDrawTutorial={shouldShowDrawTutorial} />
            <LayoutStrip />
          </main>

          {/* Right panel - Selection & Actions */}
          <PanelErrorBoundary panelName="Inspector">
            <RightPanel />
          </PanelErrorBoundary>
          {askAi.slots.askAiDock}
        </div>

        {/* Floating drag preview */}
        <DragPreview />

        {/* Context menu (right-click on bin) */}
        {contextMenu && (
          <BinContextMenuWrapper
            binIds={contextMenu.binIds}
            position={contextMenu.position}
            onClose={hideContextMenu}
            source={contextMenu.source}
          />
        )}

        {/* Shared layout URL importer - only load when URL has share params */}
        {hasShareUrl && (
          <BackgroundMountBoundary mountName="SharedLayoutImporter">
            <SharedLayoutImporter />
          </BackgroundMountBoundary>
        )}
      </div>
    );
  })();

  return (
    <>
      {/* Visually hidden H1 so JS-rendered DOM has a top-level heading for
          crawlers and screen readers. The visible app shell doesn't carry an H1;
          the noscript fallback's H1 only renders when JS is disabled. The
          heading shares the route-aware title so Googlebot sees consistent
          <title> + <h1> signals and screen readers announce the right page. */}
      <h1 className="sr-only">{t(routeTitleKey(routeFlags) ?? 'seo.h1')}</h1>
      <DesignStoreRegistration />
      <LinkedRiseRegistration />
      <BackgroundMountBoundary mountName="SyncSessionMount">
        <LazySyncSessionMount />
      </BackgroundMountBoundary>
      {routeContent}
      {askAi.mount}
      {/* Outside routeContent: a conflict can start on any route, and the autosave waits for this dialog. */}
      <LayoutConflictHost />
      {/* A switch can start on any route, also from the designer. */}
      <PreviewLeaveDialog />
      {/* The only reader of liveMessage. It stays outside routeContent so that
          every shell tree and route has exactly one. */}
      <LiveRegion />
      <ToastContainer />
      {binExampleGalleryOpen && (
        <DialogMountBoundary mountName="DesignGalleryModal" onClose={closeBinExampleGallery}>
          <DesignGalleryModal onClose={closeBinExampleGallery} />
        </DialogMountBoundary>
      )}
      {whatsNewOpen && (
        <DialogMountBoundary
          mountName="WhatsNewModal"
          onClose={() => useViewStore.getState().setWhatsNewOpen(false)}
        >
          <WhatsNewModal />
        </DialogMountBoundary>
      )}
      {labelsOpen && (
        <DialogMountBoundary mountName="LabelsDialog" onClose={closeLabels}>
          <LabelsDialog open={labelsOpen} onClose={closeLabels} />
        </DialogMountBoundary>
      )}
      {communityPublishOpen && (
        <DialogMountBoundary
          mountName="CommunityPublishDialog"
          onClose={() => useCommunityPublishStore.getState().close()}
        >
          <CommunityPublishDialog />
        </DialogMountBoundary>
      )}
      {!isMobile && commandPaletteOpen && (
        <DialogMountBoundary
          mountName="CommandPalette"
          onClose={() => onCommandPaletteOpenChange(false)}
        >
          <CommandPalette
            open={commandPaletteOpen}
            onOpenChange={onCommandPaletteOpenChange}
            initialQuery={commandPaletteInitialQuery}
            extraResults={placesFindResults}
          />
        </DialogMountBoundary>
      )}
      {isHelpOpen && (
        <DialogMountBoundary
          mountName="HelpModal"
          loading={<LoadingFallback variant="overlay" label={t('loading.help')} />}
          onClose={() => setIsHelpOpen(false)}
        >
          <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} isTablet={isTablet} />
        </DialogMountBoundary>
      )}
      <GlobalSettingsModal />
    </>
  );
}
