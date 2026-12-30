/**
 * Standalone baseplate generator page.
 *
 * Responsive layout matching the bin designer:
 * - Desktop: side-by-side, panel left (resizable), preview right
 * - Landscape: side-by-side, preview left, panel right (w-64)
 * - Tablet portrait: stacked, preview 50vh, panel below
 * - Mobile portrait: stacked, preview 40vh, panel below
 *
 * Reads layoutId from the URL query param to load the correct layout.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, effectiveGridUnitMmY } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { trackEvent, trackExportOpened } from '@/shared/analytics/posthog';
import { useCompactHeaderLinks } from '@/shared/hooks/useCompactHeaderLinks';
import { HEADER_FIT_ROW } from '@/shared/hooks/useHeaderFit';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import { useResponsive } from '@/shared/hooks/useResponsive';

import { Button, IconButton, Spinner, cn, isMacPlatform } from '@/design-system';
import { ToolSwitcher } from '@/shared/components/ToolSwitcher';
import { useBaseplateFirstRun } from '../../hooks/useBaseplateFirstRun';
import { BaseplateQuickstartCard } from './BaseplateQuickstartCard';
import { HeaderSupportLinks } from '@/shared/components/HeaderSupportLinks';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { SaveStatusIndicator } from '@/shared/components/SaveStatusIndicator';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { useBaseplateRouting } from '@/shared/hooks/useBaseplateRouting';
import { useBaseplateGeneration } from '../../hooks/useBaseplateGeneration';
import { useBaseplateLibraryInit } from '../../hooks/useBaseplateLibraryInit';
import { useBaseplateAutoSave } from '../../hooks/useBaseplateAutoSave';
import { useBaseplateExport } from '../../hooks/useBaseplateExport';
import type { BaseplateExportBlock } from '@/features/baseplate/hooks/useBaseplateExport';
import type { PieceBedOverage } from '@/features/baseplate/types/tiling';
import { bedOverageValues } from '@/features/baseplate/utils/bedOverageValues';
import { reloadApp } from '@/shared/pwa/staleRecovery';
import { useBaseplateUndo } from '../../hooks/useBaseplateUndo';
import { useEndPreviewOnRestore } from '../../hooks/useEndPreviewOnRestore';
import { useLetGoOfPart } from '../../hooks/useLetGoOfPart';
import { usePlateLayout } from '@/features/baseplate/hooks/usePlateLayout';
import { useShownPlateParams } from '@/features/baseplate/hooks/useShownPlateParams';
import { BaseplateMenuItems, BaseplateSelector } from '../BaseplateSelector';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { generateBaseplateFileName, toNamingParams } from '../../utils/fileNaming';
import { layoutGenerationInput } from '../../utils/layoutGenerationInput';
import { planStackPrint, stackHeightCap, stackedPlateHeightMm } from '../../utils/stackPrint';
import { STACK_PRINT_DEFAULT_GAP_MM, STACK_PRINT_DEFAULT_COPIES } from '@/core/types';
import { BaseplatePanel } from '../BaseplatePanel/BaseplatePanel';
import { BaseplatePanelFrame } from '../BaseplatePanelFrame/BaseplatePanelFrame';
import { BaseplatePreview } from '../BaseplatePreview/BaseplatePreview';
import { BaseplateExportBridge } from '../BaseplateExportBridge';
import { ExportFilesChoice } from '@/features/baseplate/components/ExportFilesChoice';
import { ExportPrinterQuestion } from '@/features/baseplate/components/ExportPrinterQuestion';
import { shouldOfferPlacingBins } from '../../utils/placeBinsOffer';
import { plateContents } from '../../utils/plateContents';
import {
  ExportDialog,
  ExportSupportPrompt,
  recordExportAndShouldPromptSupport,
} from '@/shared/components/ExportDialog';
import { useToastStore } from '@/core/store/toast';
import { useSettingsStore } from '@/core/store/settings';
import { ExperimentalKernelBadge } from '@/shared/components/ExperimentalKernelBadge';
import type { ExportFileFormat } from '@/shared/types/bin';
import type { ShapeEditorSlot } from '../../types/shapeEditor';
import { newPlateParams } from '../../utils/newPlateParams';

const BaseplateLibraryModal = lazyWithRetry(() =>
  import('../BaseplateLibraryModal').then(namedExport('BaseplateLibraryModal'))
);

/** File extension display for each format */
const FORMAT_EXTENSIONS: Record<ExportFileFormat, string> = {
  stl: '.stl',
  step: '.step',
  '3mf': '.3mf',
};

function exportBlockText(
  block: BaseplateExportBlock,
  overages: readonly PieceBedOverage[],
  t: TFunction
): string {
  switch (block) {
    case 'preview':
      return t('baseplate.previewBlocksExport');
    case 'unsupported':
      return t('baseplate.wasmUnsupported');
    case 'failed':
      return t('baseplate.wasmLoadFailed');
    case 'stopped':
      return t('export.engineStopped');
    case 'overBed':
      return t('baseplate.splitOverBed', bedOverageValues(overages));
    case 'buildFailed':
      return t('baseplate.generationFailed');
    case 'loading':
      return t('layoutExport.engineNotReady');
    case 'building':
      return t('export.stillBuilding');
  }
}

interface BaseplatePageProps extends AskAiSlots {
  shapeEditor?: ShapeEditorSlot;
}

export function BaseplatePage({ shapeEditor, AskAiButton, askAiDock }: BaseplatePageProps = {}) {
  const t = useTranslation();
  const { isDesktop, isLandscape, isMobile, isTablet } = useResponsive();
  const compactLinks = useCompactHeaderLinks();
  const { shouldShowQuickstart, markQuickstartSeen } = useBaseplateFirstRun();

  const { gridUnitMm, gridUnitMmY, baseplateParams, defaultPrintBedSize } = useLayoutStore(
    useShallow((state) => ({
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
      baseplateParams: state.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      defaultPrintBedSize: state.layout.printBedSize,
    }))
  );

  // Initialize generation bridge
  useBaseplateGeneration();

  // Resolves the library pointer, and (autoCreate) guarantees an active design
  // exists so the header needs no Save/New cluster. autoCreate is /baseplate
  // only — the planner mount must not mint an entry per layout.
  useBaseplateLibraryInit({ autoCreate: true });

  // Persist edits to the active library design (debounced).
  const saveStatus = useBaseplateAutoSave();
  const { canUndo, canRedo, undo, redo } = useBaseplateUndo();
  const modKey = isMacPlatform() ? '\u2318' : 'Ctrl';

  const showBaseplateLibrary = useViewStore((s) => s.showBaseplateLibrary);
  const setShowBaseplateLibrary = useViewStore((s) => s.setShowBaseplateLibrary);

  const { isExporting, canExport, blockedBy, exportProgress, downloadBaseplate } =
    useBaseplateExport();
  const reasonId = useId();
  // A preview from Ask AI belongs to this page: leaving it, or another layout, ends it.
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  useEndPreviewOnRestore();
  useLetGoOfPart();
  useEffect(() => {
    return () => useBaseplatePageStore.getState().clearPreview();
  }, [activeLayoutId]);
  const { isStandalone, navigateToPlanner } = useBaseplateRouting();
  const setBaseplateParams = useLayoutStore((s) => s.setBaseplateParams);
  const hasBaseplateParams = useLayoutStore((s) => s.layout.baseplateParams !== undefined);

  // Standalone mode: set sensible defaults (sync OFF, 4x4 grid) on first mount
  const standaloneInitRef = useRef(false);
  useEffect(() => {
    if (!isStandalone || standaloneInitRef.current) return;
    standaloneInitRef.current = true;
    if (hasBaseplateParams) return;
    setBaseplateParams({
      ...newPlateParams(),
      syncWithLayout: false,
      baseplateWidth: gridUnits(4),
      baseplateDepth: gridUnits(4),
    });
  }, [isStandalone, hasBaseplateParams, setBaseplateParams]);

  const exportDialogOpen = useBaseplatePageStore((s) => s.exportDialogOpen);
  const setExportDialogOpen = useBaseplatePageStore((s) => s.setExportDialogOpen);
  const exportFileNameConfig = useBaseplatePageStore((s) => s.exportFileNameConfig);
  const setExportFileNameConfig = useBaseplatePageStore((s) => s.setExportFileNameConfig);
  const tiling = useBaseplatePageStore((s) => s.tiling);

  const shownBlock = isExporting ? null : blockedBy;
  const blockText = shownBlock && exportBlockText(shownBlock, tiling?.bedOverages ?? [], t);

  const splitExport = useBaseplatePageStore((s) => s.splitExport);
  const setSplitExport = useBaseplatePageStore((s) => s.setSplitExport);
  const projectExport = useBaseplatePageStore((s) => s.projectExport);
  const setProjectExport = useBaseplatePageStore((s) => s.setProjectExport);
  const [exportSuccess, setExportSuccess] = useState<{
    placeBins: boolean;
    support: boolean;
  } | null>(null);
  const offerPlacingBins = useLayoutStore((s) => shouldOfferPlacingBins(s.layout));

  const activeFormat: ExportFileFormat = exportFileNameConfig.format ?? 'stl';

  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const maxPrintHeightMm = useSettingsStore((s) => s.settings.printSettings.maxPrintHeightMm);

  const plateLayout = usePlateLayout();
  const fullParams = useMemo(
    () => layoutGenerationInput(plateLayout, baseplateParams, nozzleSizeMm).params,
    [plateLayout, baseplateParams, nozzleSizeMm]
  );
  const viewParams = useShownPlateParams();
  const viewOutline = viewParams.outline;

  const fileName = useMemo(
    () => generateBaseplateFileName(toNamingParams(fullParams), activeFormat, exportFileNameConfig),
    [fullParams, activeFormat, exportFileNameConfig]
  );

  // Stacking exports one file per physical tower (dedup collapses identical
  // tiles first), so the "exceeds bed → N pieces" framing no longer applies —
  // describe the stacks instead. STEP never stacks.
  const stackEnabled = baseplateParams.stackPrint?.enabled === true && activeFormat !== 'step';
  const stackGapMm = baseplateParams.stackPrint?.gapMm ?? STACK_PRINT_DEFAULT_GAP_MM;
  const stackCopies = baseplateParams.stackPrint?.copies ?? STACK_PRINT_DEFAULT_COPIES;
  const stackMixedSizes = baseplateParams.stackPrint?.mixedSizes === true;
  const stackPlan = useMemo(() => {
    if (!stackEnabled || !tiling) return [];
    const cap = stackHeightCap(
      maxPrintHeightMm,
      stackedPlateHeightMm(viewParams.lowProfileBase),
      stackGapMm
    );
    return planStackPrint(tiling, viewParams, stackCopies, cap, stackMixedSizes);
  }, [
    stackEnabled,
    tiling,
    viewParams,
    maxPrintHeightMm,
    stackGapMm,
    stackCopies,
    stackMixedSizes,
  ]);
  const stackFileCount = stackPlan.length;
  const stackPlateCount = stackPlan.reduce((sum, s) => sum + s.copies, 0);

  // Split-into-pieces banner only when NOT stacking (stacking has its own).
  // Format-agnostic: buildBaseplateExportPieces splits STEP the same as STL/3MF
  // (one solid per unique tile), so STEP gets the option too.
  const showSplitBanner = !stackEnabled && tiling?.isSplit === true;
  // When stacking, a split drawer always takes the per-tower export path; the
  // user can't opt out, so there's no split checkbox to gate it.
  const useSplitExport = stackEnabled ? tiling?.isSplit === true : showSplitBanner && splitExport;
  const oneProject = useSplitExport && activeFormat === '3mf' && projectExport;
  const contents = useMemo(() => {
    if (!useSplitExport || !tiling) return null;
    const stacks = stackEnabled ? { count: stackFileCount, copies: stackCopies } : null;
    return plateContents(tiling, fullParams, stacks);
  }, [useSplitExport, tiling, stackEnabled, stackFileCount, stackCopies, fullParams]);
  const isZipExport = !oneProject && (useSplitExport || stackFileCount > 1);
  const displayExtension = isZipExport ? '.zip' : FORMAT_EXTENSIONS[activeFormat];

  const handleDownload = useCallback(() => {
    const options = { splitEnabled: useSplitExport, oneProject };
    void downloadBaseplate(activeFormat, options).then((succeeded) => {
      if (!succeeded) return;
      // Runs on every export: it also counts this one toward the next support ask,
      // which goes only to returning makers (2nd+ export), once per cooldown.
      const support = recordExportAndShouldPromptSupport();
      if (offerPlacingBins || support) {
        if (offerPlacingBins) {
          trackEvent('baseplate_planner_bridge', { action: 'shown', surface: 'success_view' });
        }
        setExportSuccess({ placeBins: offerPlacingBins, support });
        return;
      }
      // Split/dedup exports are already confirmed by toasts from the hook;
      // single-file gets a brief confirmation here. Then close.
      if (!useSplitExport) {
        useToastStore.getState().addToast(t('export.complete'), 'success', 3000);
      }
      setExportDialogOpen(false);
    });
  }, [
    downloadBaseplate,
    activeFormat,
    useSplitExport,
    oneProject,
    offerPlacingBins,
    setExportDialogOpen,
    t,
  ]);

  const hasMarginStrips = fullParams.detachMargins === true && (tiling?.margins.length ?? 0) > 0;
  const handleDownloadMargins = useCallback(() => {
    const options = { splitEnabled: useSplitExport, oneProject, marginsOnly: true };
    void downloadBaseplate(activeFormat, options).then((succeeded) => {
      if (!succeeded) return;
      useToastStore.getState().addToast(t('export.complete'), 'success', 3000);
      setExportDialogOpen(false);
    });
  }, [downloadBaseplate, activeFormat, useSplitExport, oneProject, setExportDialogOpen, t]);

  const closeExportDialog = useCallback(() => {
    setExportSuccess(null);
    setExportDialogOpen(false);
  }, [setExportDialogOpen]);

  const placeBins = useCallback(() => {
    trackEvent('baseplate_planner_bridge', { action: 'clicked', surface: 'success_view' });
    closeExportDialog();
    navigateToPlanner();
  }, [closeExportDialog, navigateToPlanner]);

  // Re-opening the dialog always returns to the form, never a stale success view.
  const prevExportOpenRef = useRef(exportDialogOpen);
  useEffect(() => {
    if (exportDialogOpen && !prevExportOpenRef.current) setExportSuccess(null);
    prevExportOpenRef.current = exportDialogOpen;
  }, [exportDialogOpen]);

  useEffect(() => {
    if (exportDialogOpen) trackExportOpened('baseplate');
  }, [exportDialogOpen]);

  const preview = (
    <BaseplatePreview
      width={viewParams.width}
      depth={viewParams.depth}
      gridUnitMm={gridUnitMm}
      gridUnitMmY={gridUnitMmY}
      paddingLeft={viewParams.paddingLeft}
      paddingRight={viewParams.paddingRight}
      paddingFront={viewParams.paddingFront}
      paddingBack={viewParams.paddingBack}
      outline={viewOutline}
    />
  );

  const panel = <BaseplatePanel shapeEditor={shapeEditor} />;

  return (
    <div className="relative flex h-screen flex-col bg-surface">
      {/* First-run orientation card (desktop/tablet — mobile has no room for it) */}
      {shouldShowQuickstart && !isMobile && (
        <BaseplateQuickstartCard onDismiss={markQuickstartSeen} />
      )}
      <header className="h-12 flex items-center justify-between gap-2 px-4 bg-surface-secondary border-b border-stroke-subtle">
        <div className="flex items-center gap-3 min-w-0">
          <ToolSwitcher compact={isMobile} iconOnly={isMobile || isTablet} labelsFromXl />

          {!isMobile && <BaseplateSelector />}

          <span className="inline-flex" title={blockText ?? undefined}>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setExportDialogOpen(true)}
              disabled={!canExport || isExporting}
              className="flex h-8 items-center gap-1.5 px-2 text-sm font-normal text-content-secondary hover:text-content"
              title={blockText ? undefined : t('common.export')}
              aria-label={t('common.export')}
              aria-describedby={blockText ? reasonId : undefined}
            >
              {isExporting ? (
                <Spinner size="sm" className="motion-reduce:animate-none" />
              ) : (
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                  />
                </svg>
              )}
              <span className="hidden lg:inline">{t('common.export')}</span>
            </Button>
            {blockText && (
              <span id={reasonId} className="sr-only">
                {blockText}
              </span>
            )}
          </span>
        </div>

        <div className={cn(HEADER_FIT_ROW, PHONE_ACTIONS)}>
          {isDesktop && <SaveStatusIndicator status={saveStatus} hold={!compactLinks} />}
          <div className="flex items-center">
            <IconButton
              size="sm"
              touchTarget={false}
              onClick={undo}
              disabled={!canUndo}
              className="h-8 w-8"
              title={t('header.undoAction', { mod: modKey })}
              aria-label={t('header.undo', { mod: modKey })}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                />
              </svg>
            </IconButton>
            <IconButton
              size="sm"
              touchTarget={false}
              onClick={redo}
              disabled={!canRedo}
              className={cn('h-8 w-8', REDO_GIVES_WAY)}
              title={t('header.redoAction', { mod: modKey })}
              aria-label={t('header.redo', { mod: modKey })}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6"
                />
              </svg>
            </IconButton>
          </div>
          {isDesktop && <div aria-hidden="true" className="mx-2 h-6 w-px bg-stroke-subtle" />}
          {/* A phone has no room for the plate name and its buttons, so the
              library and New baseplate fold into the header menu. */}
          <HeaderSupportLinks
            compact={compactLinks}
            keepKofi={isDesktop}
            showLanguage={!isMobile}
            leadingItems={isMobile ? <BaseplateMenuItems /> : undefined}
            askAi={AskAiButton && <AskAiButton iconOnly={isMobile} />}
          />
        </div>
      </header>

      {/* Main content — 4 responsive states */}
      {isDesktop ? (
        /* Desktop: side-by-side, panel left */
        <div className="flex flex-1 overflow-hidden">
          <BaseplatePanelFrame>{panel}</BaseplatePanelFrame>
          <main className="relative flex-1 overflow-hidden">
            {preview}
            <ExperimentalKernelBadge />
          </main>
          {askAiDock}
        </div>
      ) : isLandscape ? (
        /* Landscape tablet/mobile: side-by-side, panel right */
        <div className="flex flex-1 overflow-hidden">
          <main className="relative flex-1 overflow-hidden">
            {preview}
            <ExperimentalKernelBadge />
          </main>
          <aside className="w-64 shrink-0 overflow-hidden border-l border-stroke-subtle bg-surface-secondary">
            {panel}
          </aside>
        </div>
      ) : (
        /* Portrait tablet/mobile: stacked */
        <div className="flex flex-1 flex-col overflow-hidden">
          <main
            className="relative shrink-0 border-b border-stroke-subtle"
            style={{ height: isMobile ? '40vh' : '50vh' }}
          >
            {preview}
            <ExperimentalKernelBadge />
          </main>
          <aside className="flex-1 overflow-hidden bg-surface-secondary">{panel}</aside>
        </div>
      )}

      <ExportDialog
        open={exportDialogOpen}
        onClose={closeExportDialog}
        activeFormat={activeFormat}
        fileNameConfig={exportFileNameConfig}
        onFileNameConfigChange={setExportFileNameConfig}
        fileName={fileName}
        displayExtension={displayExtension}
        canExport={canExport}
        isExporting={isExporting}
        onDownload={handleDownload}
        exportProgress={exportProgress}
        secondaryDownload={{
          label: t('baseplate.export.marginsOnly'),
          isExporting: false,
          onClick: handleDownloadMargins,
          visible: hasMarginStrips && canExport,
        }}
        splitBanner={
          showSplitBanner
            ? {
                message: `${t('baseplate.export.splitBanner', {
                  size: defaultPrintBedSize,
                  count: tiling.pieces.length,
                })} ${t('baseplate.export.bedLoads', { count: tiling.bedLoads })}`,
                checkboxLabel: t('baseplate.export.enableSplit'),
                checked: splitExport,
                onCheckedChange: setSplitExport,
              }
            : null
        }
        warningBanner={
          stackEnabled && stackFileCount > 1
            ? {
                message: [
                  t('baseplate.stackPrint.exportBanner', {
                    stacks: stackFileCount,
                    plates: stackPlateCount,
                  }),
                  ...(useSplitExport ? [] : [t('baseplate.export.zipHint')]),
                ].join(' '),
              }
            : null
        }
        extras={
          <>
            <ExportPrinterQuestion splitsAutomatically={showSplitBanner && !tiling.isCustomSplit} />
            {contents && (
              <ExportFilesChoice
                format={activeFormat}
                oneProject={projectExport}
                contents={contents}
                onChange={setProjectExport}
              />
            )}
          </>
        }
        noMeshWarning={blockText}
        noMeshAction={
          shownBlock === 'stopped' || shownBlock === 'failed'
            ? {
                label: t('pwaUpdate.reload'),
                onClick: () => void reloadApp('baseplate_export', { dropWasmCache: true }),
              }
            : null
        }
        sectionTitle={t('baseplate.export.threeDModel')}
        sectionDescription={t('baseplate.export.threeDModelDescription')}
        exported={exportSuccess !== null}
        successContent={
          <ExportSupportPrompt
            fileName={`${fileName.replace(/\.[^/.]+$/, '')}${displayExtension}`}
            onDone={closeExportDialog}
            source="baseplate_export"
            showSupport={exportSuccess?.support ?? false}
            nextStep={
              exportSuccess?.placeBins ? <BaseplateExportBridge onPlaceBins={placeBins} /> : null
            }
          />
        }
      />

      {showBaseplateLibrary && (
        <DialogMountBoundary
          mountName="BaseplateLibraryModal"
          loading={<LoadingFallback variant="overlay" />}
          onClose={() => setShowBaseplateLibrary(false)}
        >
          <BaseplateLibraryModal
            isOpen={showBaseplateLibrary}
            onClose={() => setShowBaseplateLibrary(false)}
          />
        </DialogMountBoundary>
      )}
    </div>
  );
}
