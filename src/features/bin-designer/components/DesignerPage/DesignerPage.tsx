/**
 * Bin Designer page layout.
 *
 * Three responsive layouts:
 * - Desktop (>=900px): resizable rail-shell panel + full 3D preview
 * - Tablet (768-899px): stacked — 3D preview (50vh) + panel below
 * - Mobile (<768px): stacked — 3D preview (about a third) + panel below
 *
 * The useGeneration hook auto-generates mesh when parameters change.
 */

import { PhoneExportBar } from '@/shared/components/PhoneExportBar';
import { ExportDialog } from '@/features/bin-designer/components/ExportDialog';
import { BatchExportDialog } from '@/features/bin-designer/components/BatchExportDialog';
import { VersionHistory } from '@/features/bin-designer/components/VersionHistory';
import { DesignListDialog } from '@/features/bin-designer/components/DesignListDialog';
import { useCopySettingsCommandBridge } from '@/features/bin-designer/hooks/useCopySettings';
import { SettingsSyncDialog } from '@/features/bin-designer/components/SettingsSyncDialog';
import { PhoneScanDialog } from '@/features/bin-designer/components/PhoneScanDialog';
import { useGeneration } from '@/features/bin-designer/hooks/useGeneration';
import { useSyncPhysicalUnits } from '@/features/bin-designer/hooks/useSyncPhysicalUnits';
import { useDesignerInit } from '@/features/bin-designer/hooks/useDesignerInit';
import { useCreateFromBin } from '@/features/bin-designer/hooks/useCreateFromBin';
import { useDesignLink } from '@/features/bin-designer/hooks/useDesignLink';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import { useImportedDesignAutoSave } from '@/features/bin-designer/hooks/useImportedDesignAutoSave';
import { useWorkshopAutoSave } from '@/features/bin-designer/hooks/useWorkshopAutoSave';
import { useToolRackMigration } from '@/features/bin-designer/hooks/useToolRackMigration';
import { useThumbnailCapture } from '@/features/bin-designer/hooks/useThumbnailCapture';
import { useDesignerUrlSync } from '@/features/bin-designer/hooks/useDesignerUrlSync';
import { useUnsavedWarning } from '@/features/bin-designer/hooks/useUnsavedWarning';
import { useBinDefaultCommandBridge } from '@/features/bin-designer/hooks/useBinDefaultCommandBridge';
import { useScanLaunchBridge } from '@/features/bin-designer/hooks/useScanLaunchBridge';
import { useScanDialogFollowsWorkspace } from '@/features/bin-designer/hooks/useScanDialogFollowsWorkspace';
import { useCommunityPublishLifecycle } from '@/features/bin-designer/hooks/useCommunityPublish';
import { useDesignerFirstRun } from '@/features/bin-designer/hooks/useDesignerFirstRun';
import { useFirstVisitChooser } from '@/features/bin-designer/hooks/useFirstVisitChooser';
import { clearDesignPreview } from '@/features/bin-designer/utils/designPreview';
import { sendChooserToSwitcher } from '@/features/bin-designer/components/DesignerPage/chooserFlight';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { trackEvent } from '@/shared/analytics/posthog';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useCallback, useEffect } from 'react';
import { useDesignOriginTracking } from '../../hooks/useDesignOriginTracking';
import { DesignerHeader } from './DesignerHeader';
import { DesignerQuickstartCard } from './DesignerQuickstartCard';
import { FirstVisitChooser } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';
import type { FirstVisitChoice } from '@/features/bin-designer/components/DesignerPage/FirstVisitChooser';
import { DesignerMainContent } from './DesignerMainContent';
import { MobileTitleBar } from './MobileTitleBar';
import { ShareLoadingBanner } from './ShareLoadingBanner';
import { FractionalEdgeMismatchBanner } from './FractionalEdgeMismatchBanner';
import { RemixBanner } from './RemixBanner';
import { RestoreFailedBanner } from './RestoreFailedBanner';
import { useDesignNameEditor } from './useDesignNameEditor';
import { useShareLoading } from './useShareLoading';
import { useFractionalEdgeMismatch } from './useFractionalEdgeMismatch';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { cutoutEditorShows } from '@/features/bin-designer/utils/cutoutEditorShows';

/**
 * Designer page for creating, previewing, sharing, and exporting bin designs.
 *
 * Renders a responsive layout (desktop: side panel + preview; tablet/mobile: stacked preview + tabbed controls)
 * and the header actions and dialogs required to edit parameters, auto-generate meshes, autosave, share/load designs,
 * and open the export flow.
 */
export function DesignerPage({ AskAiButton, askAiDock }: AskAiSlots = {}) {
  // Must be called before useAutoSave to set currentDesignId
  const restore = useDesignerInit();

  // Handle createFrom=bin URL params (must run after init, before generation)
  useCreateFromBin();
  useDesignLink();

  // Sync physical units (gridUnitMm, heightUnitMm) from layout store into designer params
  useSyncPhysicalUnits();

  // Initialize generation bridge - auto-generates mesh when params change
  useGeneration();

  // Auto-save params to IndexedDB (debounced 1s)
  useAutoSave();

  // Auto-save for imported-mesh designs (footprint edits + one-time thumbnail)
  useImportedDesignAutoSave();
  useWorkshopAutoSave();
  useToolRackMigration();

  // Capture thumbnail after first mesh generation (for designs created from bins)
  useThumbnailCapture();

  // Sync URL <-> store (deep linking, back/forward navigation)
  useDesignerUrlSync();

  // Warn before closing tab with unsaved changes
  useUnsavedWarning();

  // Bridge command-palette "bin default" commands (window events) to actions
  useBinDefaultCommandBridge();
  useCopySettingsCommandBridge();
  useScanLaunchBridge();

  // Community publish: recapture assets while the dialog waits, resume after OAuth
  useCommunityPublishLifecycle();

  // A proposed design belongs to this page; leaving the page drops it.
  useEffect(() => clearDesignPreview, []);
  useEffect(
    () => () => {
      const { setSelectedPartKey, setHiddenParts } = useDesignerStore.getState();
      setSelectedPartKey(null);
      setHiddenParts([]);
    },
    []
  );

  const { isDesktop, isMobile, isLandscape } = useResponsive();
  const cutoutEditorOpen = useDesignerStore(cutoutEditorShows);
  const bentoWorkspaceOpen = useDesignerStore((s) => s.ui.bentoWorkspaceOpen);
  useScanDialogFollowsWorkspace(isDesktop && cutoutEditorOpen, !isDesktop);
  const isBin = useDesignerStore((s) => s.itemKind === 'bin');
  useEffect(() => {
    if (!isBin) useDesignerStore.getState().setExportDialogOpen(false);
  }, [isBin]);
  const setExportDialogOpen = useDesignerStore((s) => s.setExportDialogOpen);
  const designListOpen = useDesignerStore((s) => s.ui.designListOpen);
  const versionsOpen = useDesignerStore((s) => s.ui.versionsOpen);
  const setVersionsOpen = useDesignerStore((s) => s.setVersionsOpen);
  const setDesignListOpen = useDesignerStore((s) => s.setDesignListOpen);
  const batchExport = useDesignerStore((s) => s.ui.batchExport);
  const closeBatchExport = useDesignerStore((s) => s.closeBatchExport);

  const nameEditor = useDesignNameEditor();
  const shareLoading = useShareLoading();
  const fractionalEdge = useFractionalEdgeMismatch();

  const { shouldShowQuickstart, markQuickstartSeen } = useDesignerFirstRun();
  const { arm: chooserArm, markChooserSeen } = useFirstVisitChooser();
  const showChooser = chooserArm === 'chooser' && !isMobile;
  const hasEdited = useDesignerStore((s) => s.history.past.length > 0);
  const { navigateToPlanner } = useDesignerRouting();
  const { navigateToBaseplate } = useBaseplateRouting();
  useDesignOriginTracking();

  const handleChoose = useCallback(
    (choice: FirstVisitChoice) => {
      sendChooserToSwitcher(choice);
      markChooserSeen();
      trackEvent('first_visit_choice', { choice });
      switch (choice) {
        case 'layout':
          navigateToPlanner();
          break;
        case 'baseplate':
          navigateToBaseplate();
          break;
        case 'edited':
          markQuickstartSeen('chooser');
          break;
        case 'bin':
        case 'explore':
        case 'dismissed':
          break;
      }
    },
    [markChooserSeen, markQuickstartSeen, navigateToPlanner, navigateToBaseplate]
  );

  useEffect(() => {
    if (!hasEdited || isMobile) return;
    if (showChooser) handleChoose('edited');
    else if (shouldShowQuickstart) markQuickstartSeen('first_edit');
  }, [shouldShowQuickstart, hasEdited, isMobile, showChooser, handleChoose, markQuickstartSeen]);

  return (
    <div className="relative flex h-screen-safe flex-col overflow-hidden bg-surface">
      {!isDesktop && <MobileTitleBar isMobile={isMobile} />}

      {/* Header / Action bar */}
      <DesignerHeader
        isDesktop={isDesktop}
        isMobile={isMobile}
        nameEditor={nameEditor}
        AskAiButton={AskAiButton}
      />

      {restore.restoreFailed && (
        <RestoreFailedBanner retrying={restore.retrying} onRetry={restore.retry} />
      )}

      {shareLoading && <ShareLoadingBanner />}

      {/* Drawer edge-orientation mismatch warning */}
      {fractionalEdge.show && (
        <FractionalEdgeMismatchBanner
          onMatchDrawer={fractionalEdge.matchDrawer}
          blocksSeating={fractionalEdge.blocksSeating}
        />
      )}

      {/* Post-remix continuation banner (renders null unless the design has lineage) */}
      <RemixBanner />

      {/* Main content - responsive layout */}
      <DesignerMainContent
        dock={askAiDock}
        canvasOverlay={showChooser ? <FirstVisitChooser onChoose={handleChoose} /> : undefined}
        settingsFooter={
          isMobile && isBin ? (
            <PhoneExportBar onClick={() => setExportDialogOpen(true)} />
          ) : undefined
        }
        isDesktop={isDesktop}
        isMobile={isMobile}
        isLandscape={isLandscape}
        cutoutEditorOpen={cutoutEditorOpen}
        bentoWorkspaceOpen={bentoWorkspaceOpen}
      />

      {/* First-run orientation card (desktop/tablet — mobile has no room for it) */}
      {shouldShowQuickstart && !isMobile && (chooserArm === 'none' || chooserArm === 'control') && (
        <DesignerQuickstartCard onDismiss={markQuickstartSeen} />
      )}

      {/* Modals */}
      {isBin && <ExportDialog />}
      {batchExport !== null && (
        <BatchExportDialog
          designIds={batchExport.designIds}
          format={batchExport.format}
          onClose={closeBatchExport}
          onExported={closeBatchExport}
        />
      )}
      <DesignListDialog open={designListOpen} onClose={() => setDesignListOpen(false)} />
      <VersionHistory open={versionsOpen} onClose={() => setVersionsOpen(false)} />
      <SettingsSyncDialog />
      {!isDesktop && <PhoneScanDialog />}
    </div>
  );
}
