import { Suspense } from 'react';
import { useMobileStore, type MobilePanel } from '@/core/store/mobile';
import { useViewStore } from '@/core/store/view';
import { useTranslation } from '@/i18n';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { ShellGrid } from './ShellGrid';
import { Staging } from '@/features/staging/components/Staging';
import { DragPreview } from '@/shell/DragPreview';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { SharedLayoutBanner } from '@/features/cloud-share/components/SharedLayoutBanner';
import { SharedLayoutImporter } from '@/features/cloud-share/components/SharedLayoutImporter';
import {
  MobileHeader,
  BottomNavBar,
  BottomSheet,
  getPanelTitle,
  MobileLayersPanel,
  MobileCategoriesPanel,
  MobileInspector,
  MobilePrintList,
  MobileSettingsPanel,
  MobileLayoutsFind,
  BinContextMenuWrapper,
  MobileAboutStrip,
} from '@/shell/Mobile';
import { useMobileHelpJump } from '@/shell/Mobile/useMobileHelpJump';
import { LayoutExportMount } from '@/shell/layoutExport/LayoutExportMount';
import type { SaveStatus } from '@/shared/hooks';
import { useOnboarding } from '@/features/onboarding';
import type { AskAiSlots } from '@/shared/types/askAiSlots';

// Participants panel pulls the Liveblocks client (usePresence); collab is opt-in.
const ParticipantsPanel = lazyWithRetry(() =>
  import('@/shell/Collab/ParticipantsPanel').then(namedExport('ParticipantsPanel'))
);
// Lazy load mobile help modal (with retry for chunk load failures)
const MobileHelpModal = lazyWithRetry(() =>
  import('@/shell/Mobile/MobileHelpModal').then(namedExport('MobileHelpModal'))
);

export interface MobileLayoutProps {
  isMobileHelpOpen: boolean;
  setIsMobileHelpOpen: (open: boolean) => void;
  saveStatus: SaveStatus;
  AskAiButton?: AskAiSlots['AskAiButton'];
}

export function MobileLayout({
  isMobileHelpOpen,
  setIsMobileHelpOpen,
  saveStatus,
  AskAiButton,
}: MobileLayoutProps) {
  const t = useTranslation();
  const activeMobilePanel = useMobileStore((state) => state.activeMobilePanel);
  const setActiveMobilePanel = useMobileStore((state) => state.setActiveMobilePanel);
  const contextMenu = useViewStore((state) => state.contextMenu);
  const hideContextMenu = useViewStore((state) => state.hideContextMenu);
  const { shouldShowDrawTutorial } = useOnboarding();
  useMobileHelpJump();

  return (
    <div className="h-screen-safe flex flex-col overflow-hidden bg-surface text-content">
      {/* Shared layout banner (shown when viewing unsaved shared layout) */}
      <SharedLayoutBanner />

      <MobileHeader
        onMenuClick={() => setActiveMobilePanel('settings')}
        saveStatus={saveStatus}
        AskAiButton={AskAiButton}
      />

      {/* Main content area - Grid takes full width */}
      <main className="flex-1 flex flex-col overflow-hidden bg-surface">
        <ShellGrid shouldShowDrawTutorial={shouldShowDrawTutorial} />
        <Staging />
      </main>

      <MobileAboutStrip />

      {/* Bottom Navigation */}
      <BottomNavBar />

      {/* Bottom Sheet for panels */}
      {activeMobilePanel && (
        <BottomSheet title={getPanelTitle(activeMobilePanel, t)}>
          <MobilePanelContent panel={activeMobilePanel} />
        </BottomSheet>
      )}

      <LayoutExportMount />

      {/* Floating drag preview */}
      <DragPreview />

      {/* Context menu (long-press on bin) */}
      {contextMenu && (
        <BinContextMenuWrapper
          binIds={contextMenu.binIds}
          position={contextMenu.position}
          onClose={hideContextMenu}
          source={contextMenu.source}
        />
      )}

      {/* Mobile help modal (touch gestures guide) */}
      {isMobileHelpOpen && (
        <DialogMountBoundary
          mountName="MobileHelpModal"
          loading={<LoadingFallback variant="overlay" label={t('loading.help')} />}
          onClose={() => setIsMobileHelpOpen(false)}
        >
          <MobileHelpModal isOpen={isMobileHelpOpen} onClose={() => setIsMobileHelpOpen(false)} />
        </DialogMountBoundary>
      )}

      {/* Shared layout URL importer */}
      <SharedLayoutImporter />
    </div>
  );
}

/**
 * Mobile panel content based on active panel type.
 */
function MobilePanelContent({ panel }: { panel: NonNullable<MobilePanel> }) {
  const content = (() => {
    switch (panel) {
      case 'layers':
        return <MobileLayersPanel />;
      case 'inspector':
        return <MobileInspector />;
      case 'categories':
        return <MobileCategoriesPanel />;
      case 'print':
        return <MobilePrintList />;
      case 'settings':
        return <MobileSettingsPanel />;
      case 'layouts':
        return <MobileLayoutsFind />;
      case 'participants':
        return (
          <Suspense fallback={null}>
            <ParticipantsPanel />
          </Suspense>
        );
    }
  })();

  const panelNames: Record<NonNullable<MobilePanel>, string> = {
    layers: 'Layers',
    inspector: 'Inspector',
    categories: 'Categories',
    print: 'Print list',
    settings: 'Settings',
    layouts: 'Layouts',
    participants: 'Collaborators',
  };

  return <PanelErrorBoundary panelName={panelNames[panel]}>{content}</PanelErrorBoundary>;
}
