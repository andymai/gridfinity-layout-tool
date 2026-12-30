/**
 * Bin designer export dialog — thin wrapper around the shared ExportDialog.
 *
 * Reads bin-designer-specific state (params, estimates, split info)
 * from Zustand stores and maps them to the shared dialog's props interface.
 *
 * Dividers are automatically included in the export when present —
 * there is no separate divider download button.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { BinExportBridge } from '@/features/bin-designer/components/BinExportBridge';
import { useAddToLayout } from '@/features/bin-designer/hooks/useAddToLayout';
import { claimPlaceBinOffer } from '@/features/bin-designer/utils/placeBinOffer';
import { LayoutExportOffer } from '@/features/bin-designer/components/LayoutExportOffer';
import {
  claimLayoutExportOffer,
  countOfferedBins,
} from '@/features/bin-designer/utils/layoutExportOffer';
import type { ClaimedLayoutExport } from '@/features/bin-designer/utils/layoutExportOffer';
import { settleDesignSaves } from '@/features/bin-designer/hooks/designSaveGate';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useViewStore } from '@/core/store/view';
import { useExport } from '@/features/bin-designer/hooks/useExport';
import { useLayoutPrintBed } from '@/features/bin-designer/hooks/useLayoutPrintBed';
import { slantedBinFitsOnlyDiagonally } from '@/shared/utils/slantPlan';
import { useLabelPlateExport } from '@/features/bin-designer/hooks/useLabelPlateExport';
import { computeActiveZones } from '@/features/bin-designer/types/featureColors';
import { zoneLabel } from '@/features/bin-designer/utils/zoneLabels';
import { showsColors } from '@/features/bin-designer/utils/multiColorDesign';
import { SlicerHandoffPreview } from './SlicerHandoffPreview';
import { SplitLipColorOption } from '@/shared/components/SplitLipColorOption';
import { FindCause } from '../FindCause';
import { useSizeSetScope } from '../SizeSetExport';
import { hingePinLengths } from '@/shared/utils/hingeLidPlan';
import { LID_HINGE_PIN_MM } from '@/features/bin-designer/types/lid';
import { formatFilament } from '@/features/bin-designer/utils/printEstimates';
import { formatPrintTime } from '@/shared/printSettings/formatPrintTime';
import { generateFileName } from '@/features/bin-designer/utils/fileNaming';
import {
  hasSeenPublishNudge,
  markPublishNudgeSeen,
} from '@/features/bin-designer/utils/publishNudge';
import { useCommunityPublishEntry } from '@/features/bin-designer/hooks/useCommunityPublish';
import {
  blockedByDesignPreview,
  useDesignPreviewActive,
} from '@/features/bin-designer/store/designPreview';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { isOk } from '@/core/result';
import { getSTLFileSize, estimate3MFFileSize } from '@/shared/generation/export';
import { downloadDesignAsFile } from '@/features/bin-designer/utils/designJson';
import { hasMeshImprints } from '@/shared/generation/meshAsset';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { Alert, Button, Checkbox, SegmentedControl } from '@/design-system';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import type { BinExportParts } from '@/features/bin-designer/utils/binExportParts';
import { withLabelListLine } from '@/shared/utils/labelList';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';
import { trackEvent, trackExportOpened } from '@/shared/analytics/posthog';
import { useCostFormat } from '@/shared/hooks/useCostFormat';
import {
  ExportDialog as SharedExportDialog,
  ExportSupportPrompt,
  claimSupportPrompt,
  recordExport,
} from '@/shared/components/ExportDialog';
import { shakeSnow } from '@/shared/components/preview/Snow/shakeSnow';
import type { ExportFileFormat } from '@/features/bin-designer/types';

/** File extension display for each format (split ZIP overrides STL) */
/** Longer than the routine 3s export toast: this one carries an action. */
const PUBLISH_NUDGE_DURATION_MS = 10000;

const EXPORT_PARTS: readonly BinExportParts[] = ['all', 'bin', 'lid'];

const FORMAT_EXTENSIONS: Record<ExportFileFormat, string> = {
  stl: '.stl',
  step: '.step',
  '3mf': '.3mf',
};

const exportWindowIsOpen = (): boolean => useDesignerStore.getState().ui.exportDialogOpen;

export function ExportDialog() {
  const t = useTranslation();
  const faultId = useId();
  const cost = useCostFormat();
  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  const { printBedSize, printBedDepth } = useLayoutPrintBed();

  const {
    exportDialogOpen,
    exportSplit,
    splitChoice,
    params,
    triangleCount,
    designName,
    designSession,
    exportFileNameConfig,
    isBin,
    exportSizes,
  } = useDesignerStore(
    useShallow((state) => ({
      exportDialogOpen: state.ui.exportDialogOpen,
      exportSplit: state.ui.exportSplit,
      splitChoice: state.ui.exportSplitChoice,
      params: state.params,
      triangleCount: state.generation.mesh?.indices ? state.generation.mesh.indices.length / 3 : 0,
      designName: state.designName,
      designSession: state.designSession,
      exportFileNameConfig: state.exportFileNameConfig,
      isBin: state.itemKind === 'bin',
      exportSizes: state.ui.exportSizes,
    }))
  );
  const { canPublish, openPublish } = useCommunityPublishEntry();
  const previewActive = useDesignPreviewActive();
  const setExportDialogOpen = useDesignerStore((s) => s.setExportDialogOpen);
  const chooseSplit = useDesignerStore((s) => s.chooseExportSplit);
  const setExportFileNameConfig = useDesignerStore((s) => s.setExportFileNameConfig);

  const {
    canExport,
    engineReady,
    hasDividers,
    estimates,
    isExporting,
    isExportingBin,
    exportProgress: exportFraction,
    downloadBin,
    needsSplit,
    fitsDiagonally,
    keptWhole,
    splitPieceCount,
    downloadSplit,
    findCause,
    meshFault,
    meshFaultMessage,
    downloadAnyway,
  } = useExport();
  // Plates print apart from the bin, so the bin's download never carries them;
  // offering them here is what keeps a design's plates from going unnoticed.
  const {
    plates,
    isExporting: isExportingPlates,
    downloadPlates,
    meshFault: platesFault,
    downloadAnyway: downloadPlatesAnyway,
  } = useLabelPlateExport(exportWindowIsOpen);
  // Without a tick, a bin that only fits lying diagonally prints whole. A
  // choice that opened the dialog (Ask AI) holds until the box is touched.
  const splitEnabled = exportSplit ?? splitChoice ?? !fitsDiagonally;
  const { placeable, needsName, suggestedName, add: addToLayout } = useAddToLayout();
  const { isMobile } = useResponsive();
  const isPhoneNow = useRef(isMobile);
  useEffect(() => {
    isPhoneNow.current = isMobile;
  }, [isMobile]);
  const { navigateToPlanner } = useDesignerRouting();
  const [exportSuccess, setExportSuccess] = useState<{
    readonly placeBin: boolean;
    readonly layoutExport: ClaimedLayoutExport | null;
    readonly format: ExportFileFormat;
    readonly support: boolean;
  } | null>(null);
  const layoutExportClaim = exportSuccess?.layoutExport ?? null;
  const layoutBinCount = useLayoutStore((s) =>
    layoutExportClaim === null ? 0 : countOfferedBins(layoutExportClaim, s)
  );
  const [severalSizes, setSeveralSizes] = useState(false);
  const [exportList, setExportList] = useState(true);
  const [chosenParts, setChosenParts] = useState<BinExportParts>('all');
  // With plates, the dialog finishes only once both files are taken, so the
  // first download never takes away the button for the other.
  const taken = useRef({ bin: false, plates: false });
  const downloadedDesign = useRef<DesignId | null>(null);
  // Bumped on every open and close: a download that settles after its dialog
  // closed must not steer the next one.
  const session = useRef(0);
  const addToast = useToastStore((s) => s.addToast);

  // The open dialog covers the preview, so the snow waits until it closes.
  const shakeIsDue = useRef(false);
  const shakeForExport = useCallback(() => {
    if (useDesignerStore.getState().ui.exportDialogOpen) shakeIsDue.current = true;
    else shakeSnow();
  }, []);
  useEffect(() => {
    if (exportDialogOpen || !shakeIsDue.current) return;
    shakeIsDue.current = false;
    shakeSnow();
  }, [exportDialogOpen]);

  const closeDialog = useCallback(() => {
    session.current++;
    taken.current = { bin: false, plates: false };
    downloadedDesign.current = null;
    setExportSuccess(null);
    setSeveralSizes(false);
    setChosenParts('all');
    setExportDialogOpen(false);
  }, [setExportDialogOpen]);

  const sizeSetScope = useSizeSetScope({
    params,
    designName,
    session: designSession,
    asked: exportSizes,
    naming: exportFileNameConfig,
    locked: isExporting || isExportingPlates,
    several: severalSizes,
    onSeveralChange: setSeveralSizes,
    previewActive,
    onExported: shakeForExport,
    onClose: closeDialog,
  });

  // Deliberately leaves the dialog open: the source file is usually taken
  // alongside a 3D export, not instead of it.
  const handleDownloadJSON = useCallback(() => {
    void downloadDesignAsFile(designName, params).then((result) => {
      if (isOk(result)) {
        addToast({ message: t('binDesigner.downloadDesignJson'), type: 'success', duration: 2000 });
      } else if (result.error.code === 'STORAGE_MESH_MISSING') {
        addToast(t('toast.meshFileMissing'), 'error');
      }
    });
  }, [designName, params, addToast, t]);

  const activeFormat: ExportFileFormat = exportFileNameConfig.format ?? 'stl';
  const listLines = params.label.enabled ? (params.labelList?.length ?? 0) : 0;
  const listExport = listLines > 0 && exportList;
  const listPlates = (params.label.mode ?? 'text') === 'socket';
  const listPlateCount = useMemo(
    () =>
      listPlates
        ? (params.labelList ?? []).reduce(
            (sum, _line, i) =>
              sum +
              designLabelPlates(
                withLabelListLine(params, i, printSettings.nozzleSizeMm),
                printSettings.nozzleSizeMm
              ).length,
            0
          )
        : 0,
    [listPlates, params, printSettings.nozzleSizeMm]
  );
  const offerParts = !listExport && shouldGenerateLid(params);
  const parts: BinExportParts = offerParts ? chosenParts : 'all';
  const offerSplit =
    parts !== 'lid' && params.splitToFitBed !== false && (needsSplit || fitsDiagonally);
  const useSplitExport = offerSplit && splitEnabled;
  // The search builds the export that failed, which another choice here would not send.
  const findCauseTrial =
    findCause?.format === activeFormat &&
    findCause.split === useSplitExport &&
    findCause.parts === parts
      ? findCause.trial
      : null;
  // A slanted bin can't be split, so this one is a reminder with no choice to offer.
  const slantFitsDiagonally = useMemo(
    () => slantedBinFitsOnlyDiagonally(params, printBedSize, printBedDepth),
    [params, printBedSize, printBedDepth]
  );

  const isMultiColor = useMemo(() => showsColors(params), [params]);

  // A mesh imprint is carved out of the tessellated mesh, after the BREP solid
  // exists, so there is no solid that describes the design and `binExporter`
  // refuses STEP outright. Left selectable it reads as an ordinary option and
  // fails at download with an error toast and a filed issue.
  const hasImprints = useMemo(() => hasMeshImprints(params), [params]);

  // Auto-switch away from a format this design cannot produce, on the open
  // transition only — tracked by a ref so we don't fight the user while they
  // are inside the dialog (they may deliberately land on a disabled format to
  // read why). Multi-color prefers 3MF, which is the format that carries the
  // colors; an imprint only rules out STEP, so STL is the smaller move.
  const prevOpenRef = useRef(exportDialogOpen);
  useEffect(() => {
    const justOpened = exportDialogOpen && !prevOpenRef.current;
    prevOpenRef.current = exportDialogOpen;
    // Re-opening the dialog always returns to the form, never a stale success view.
    if (!justOpened) return;
    session.current++;
    taken.current = { bin: false, plates: false };
    downloadedDesign.current = null;
    setExportSuccess(null);
    const format = exportFileNameConfig.format;
    if (isMultiColor && (format === 'stl' || format === 'step')) {
      setExportFileNameConfig({ ...exportFileNameConfig, format: '3mf' });
    } else if (hasImprints && format === 'step') {
      setExportFileNameConfig({ ...exportFileNameConfig, format: 'stl' });
    }
  }, [exportDialogOpen, isMultiColor, hasImprints, exportFileNameConfig, setExportFileNameConfig]);

  useEffect(() => {
    if (exportDialogOpen) trackExportOpened('designer');
  }, [exportDialogOpen]);

  const formatStates = useMemo(() => {
    if (!isMultiColor && !hasImprints) return undefined;
    // Both conditions disable STEP; multi-color's reason wins because it also
    // disables STL, so the two chips read as one consistent explanation.
    const states: Partial<Record<ExportFileFormat, { disabled: boolean; reason: string }>> = {};
    if (hasImprints) {
      states.step = { disabled: true, reason: t('binDesigner.export.meshImprint.stepDisabled') };
    }
    if (isMultiColor) {
      states.stl = {
        disabled: true,
        reason: t('binDesigner.export.multiColor.formatDisabled', { format: 'STL' }),
      };
      states.step = {
        disabled: true,
        reason: t('binDesigner.export.multiColor.formatDisabled', { format: 'STEP' }),
      };
    }
    return states;
  }, [isMultiColor, hasImprints, t]);

  const fileName = useMemo(
    () => generateFileName(params, activeFormat, exportFileNameConfig, designName),
    [params, activeFormat, exportFileNameConfig, designName]
  );

  const extension =
    listExport ||
    useSplitExport ||
    (parts === 'lid'
      ? activeFormat !== '3mf' && params.lid.separateStackPlate
      : activeFormat === 'stl' && hasDividers)
      ? '.zip'
      : FORMAT_EXTENSIONS[activeFormat];
  const displayExtension = parts === 'lid' ? `_lid${extension}` : extension;

  // Build estimates array for the shared dialog
  const fileSizeLabel = getFileSizeLabel(activeFormat, triangleCount);
  const estimateRows = useMemo(
    () => [
      {
        label: t('binDesigner.estimate.filament'),
        value: formatFilament(estimates.metersFilament),
      },
      { label: t('binDesigner.estimate.weight'), value: `${estimates.gramsFilament}g` },
      { label: t('binDesigner.estimate.time'), value: formatPrintTime(estimates.printTimeMinutes) },
      { label: t('binDesigner.estimate.cost'), value: cost.format(estimates.cost) },
      { label: t('binDesigner.estimate.triangles'), value: triangleCount.toLocaleString() },
      { label: t('binDesigner.estimate.fileSize'), value: fileSizeLabel },
    ],
    [t, estimates, cost, triangleCount, fileSizeLabel]
  );

  // Offered after the export rather than beside it: an export is the moment a
  // design is finished enough to be worth sharing. Skipped entirely when the
  // support prompt takes the success view — two asks on one action is one ask
  // too many — and never shown for a design that is already published.
  const offerPublish = useCallback(async () => {
    if (!canPublish || hasSeenPublishNudge()) return;
    const activeId = useDesignerStore.getState().currentDesignId;
    if (activeId === null) return;
    const saved = await loadDesign(designId(activeId));
    if (isOk(saved) && saved.value.publishedId) return;

    markPublishNudgeSeen();
    addToast({
      message: t('community.publishNudge.message'),
      type: 'info',
      duration: PUBLISH_NUDGE_DURATION_MS,
      action: { label: t('community.publishNudge.action'), onClick: openPublish },
    });
  }, [canPublish, addToast, openPublish, t]);

  const finishExport = useCallback(
    (toastComplete: boolean) => {
      taken.current = { bin: false, plates: false };
      const support = claimSupportPrompt();
      const placeBin = placeable && claimPlaceBinOffer(useLayoutStore.getState().layout);
      if (placeBin) {
        trackEvent('designer_planner_bridge', { action: 'shown', surface: 'success_view' });
      }
      const layoutExport = claimLayoutExportOffer(downloadedDesign.current, !isPhoneNow.current);
      if (layoutExport !== null) {
        const bins = countOfferedBins(layoutExport, useLayoutStore.getState());
        trackEvent('layout_export_offer', { action: 'shown', bins });
      }
      if (placeBin || layoutExport !== null || support) {
        setExportSuccess({ placeBin, layoutExport, format: activeFormat, support });
        return;
      }
      if (toastComplete) {
        addToast({ message: t('export.complete'), type: 'success', duration: 3000 });
      }
      closeDialog();
      void offerPublish();
    },
    [activeFormat, addToast, closeDialog, offerPublish, placeable, t]
  );

  const dismissDialog = useCallback(() => {
    const binOnly = taken.current.bin && !taken.current.plates;
    const cardOnly = exportSuccess !== null && !exportSuccess.support;
    closeDialog();
    if (binOnly || cardOnly) void offerPublish();
  }, [closeDialog, exportSuccess, offerPublish]);

  const openLayoutExport = async (
    claim: ClaimedLayoutExport,
    format: ExportFileFormat
  ): Promise<void> => {
    const bins = countOfferedBins(claim, useLayoutStore.getState());
    trackEvent('layout_export_offer', { action: 'clicked', bins });
    const started = session.current;
    const saved = await settleDesignSaves();
    if (started !== session.current) return;
    if (!saved) {
      addToast(t('header.saveFailed'), 'error');
      return;
    }
    if (isPhoneNow.current || countOfferedBins(claim, useLayoutStore.getState()) === 0) return;
    closeDialog();
    navigateToPlanner();
    useViewStore.getState().setLayoutExportOpen(true, format);
  };

  const placeBinInLayout = useCallback(() => {
    trackEvent('designer_planner_bridge', { action: 'clicked', surface: 'success_view' });
    closeDialog();
    if (needsName) void addToLayout({ kind: 'open' }, suggestedName);
    else void addToLayout({ kind: 'open' });
  }, [addToLayout, closeDialog, needsName, suggestedName]);

  const handleDownloadPlates = useCallback(() => {
    if (blockedByDesignPreview()) return;
    const started = session.current;
    void downloadPlates(activeFormat).then((succeeded) => {
      if (!succeeded) return;
      shakeForExport();
      addToast(t('binDesigner.plates.exportComplete'), 'success', 3000);
      if (started !== session.current) return;
      taken.current.plates = true;
      if (taken.current.bin) finishExport(false);
    });
  }, [downloadPlates, activeFormat, addToast, t, finishExport, shakeForExport]);

  const handleDownload = useCallback(async () => {
    // The hook owns error handling end-to-end (telemetry + Retry/Report
    // toast + captureException with rich bin context). We gate the success
    // toast and dialog close on the boolean result instead of try/catch —
    // resolution alone does not imply success since the hook returns false
    // on caught failures and on engine-warmup queueing.
    const started = session.current;
    const startedDesignId = useDesignerStore.getState().currentDesignId;
    const succeeded = listExport
      ? await downloadBin(activeFormat, exportFileNameConfig, designName, {
          labelList: true,
          ...(useSplitExport ? { split: true } : {}),
        })
      : useSplitExport
        ? parts === 'bin'
          ? await downloadSplit(activeFormat, exportFileNameConfig, designName, 'bin')
          : await downloadSplit(activeFormat, exportFileNameConfig, designName)
        : parts !== 'all' || params.labelList
          ? await downloadBin(activeFormat, exportFileNameConfig, designName, {
              labelList: false,
              ...(parts !== 'all' ? { parts } : {}),
            })
          : await downloadBin(activeFormat, exportFileNameConfig, designName);

    if (!succeeded) return;
    recordExport();
    shakeForExport();
    if (started !== session.current) return;

    // Split exports always surface their piece count, support view or not.
    if (useSplitExport && !listExport) {
      addToast({
        message: t('binDesigner.splitExport.success', { count: splitPieceCount }),
        type: 'success',
        duration: 3000,
      });
    }

    taken.current.bin = true;
    const finishedDesignId = startedDesignId ?? useDesignerStore.getState().currentDesignId;
    if (parts !== 'lid' && finishedDesignId !== null) {
      downloadedDesign.current = designId(finishedDesignId);
    }
    if (!listExport && plates.length > 0 && !taken.current.plates) {
      if (!useSplitExport) {
        addToast({ message: t('export.complete'), type: 'success', duration: 3000 });
      }
      return;
    }
    finishExport(!useSplitExport || listExport);
  }, [
    useSplitExport,
    downloadSplit,
    downloadBin,
    activeFormat,
    exportFileNameConfig,
    designName,
    splitPieceCount,
    addToast,
    listExport,
    params.labelList,
    plates.length,
    finishExport,
    shakeForExport,
    parts,
    t,
  ]);

  let downloadLabel: string;
  if (isExportingBin) {
    downloadLabel = t('binDesigner.exporting');
  } else if (!engineReady) {
    // Surface engine warmup so users don't think the button is broken.
    // The hook will queue the click and replay it once the engine is ready.
    downloadLabel = t('binDesigner.export.engine.preparing');
  } else if (useSplitExport) {
    downloadLabel = t('binDesigner.splitExport.downloadSplit', {
      format: activeFormat.toUpperCase(),
    });
  } else {
    downloadLabel = t('binDesigner.downloadFormat', { format: activeFormat.toUpperCase() });
  }

  const showMeshFault = meshFault && !previewActive;
  const showPlatesFault = platesFault && !previewActive;
  const showHandoff = isMultiColor && activeFormat === '3mf';
  // Every offcut this design needs, longest first. Empty for any lid that is
  // not hinged, so the row simply does not appear.
  const hingePins = hingePinLengths(params);

  return (
    <SharedExportDialog
      open={exportDialogOpen}
      onClose={dismissDialog}
      activeFormat={activeFormat}
      fileNameConfig={exportFileNameConfig}
      onFileNameConfigChange={setExportFileNameConfig}
      fileName={fileName}
      displayExtension={displayExtension}
      // A design preview covers the scene the 3MF thumbnail captures.
      canExport={canExport && engineReady && !previewActive}
      isExporting={isExporting || isExportingPlates}
      exportProgress={
        isExportingBin
          ? {
              current: Math.round(exportFraction * 100),
              total: 100,
              label: t('binDesigner.exporting'),
            }
          : null
      }
      onDownload={() => void handleDownload()}
      downloadLabel={downloadLabel}
      secondaryDownload={{
        label: t('binDesigner.plates.downloadFormat', { format: activeFormat.toUpperCase() }),
        isExporting: isExportingPlates,
        onClick: handleDownloadPlates,
        visible: !listExport && plates.length > 0 && engineReady,
      }}
      splitBanner={
        offerSplit
          ? {
              message: t(
                fitsDiagonally
                  ? 'binDesigner.splitExport.fitsDiagonally'
                  : 'binDesigner.splitExport.exceedsPrintBed',
                { size: printBedSize, count: splitPieceCount }
              ),
              checkboxLabel: t('binDesigner.splitExport.enableSplit'),
              checked: splitEnabled,
              onCheckedChange: chooseSplit,
            }
          : null
      }
      formatStates={formatStates}
      warningBanner={
        previewActive
          ? { message: t('binDesigner.preview.applyOrDiscardFirst') }
          : keptWhole
            ? {
                message: t('binDesigner.printFit.keptWhole', {
                  width: printBedSize,
                  depth: printBedDepth ?? printBedSize,
                }),
              }
            : slantFitsDiagonally || (fitsDiagonally && !offerSplit)
              ? {
                  message: t('binDesigner.printFit.fitsDiagonally', {
                    width: printBedSize,
                    depth: printBedDepth ?? printBedSize,
                  }),
                }
              : null
      }
      extras={
        showMeshFault ||
        showPlatesFault ||
        offerParts ||
        showHandoff ||
        hingePins.length > 0 ||
        findCauseTrial ||
        listLines > 0 ? (
          <>
            {showMeshFault && (
              <Alert role="alert" intent="warning" size="md" className="mb-4">
                <p id={`${faultId}-bin`}>{meshFaultMessage}</p>
                <Button
                  aria-describedby={`${faultId}-bin`}
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => downloadAnyway(handleDownload)}
                  disabled={!canExport || isExportingPlates}
                >
                  {t('export.downloadAnyway')}
                </Button>
              </Alert>
            )}
            {showPlatesFault && (
              <Alert role="alert" intent="warning" size="md" className="mb-4">
                <p id={`${faultId}-plates`}>{t('binDesigner.plates.meshFault')}</p>
                <Button
                  aria-describedby={`${faultId}-plates`}
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => downloadPlatesAnyway(handleDownloadPlates)}
                  disabled={!engineReady || isExporting || isExportingPlates}
                >
                  {t('export.downloadAnyway')}
                </Button>
              </Alert>
            )}
            {offerParts && (
              <SegmentedControl
                value={chosenParts}
                onChange={setChosenParts}
                options={EXPORT_PARTS.map((value) => ({
                  value,
                  label: t(`binDesigner.export.parts.${value}`),
                }))}
                aria-label={t('binDesigner.export.parts.aria')}
                size="sm"
              />
            )}
            {listLines > 0 && (
              <div className="space-y-1">
                <Checkbox
                  checked={exportList}
                  onChange={setExportList}
                  label={t('binDesigner.export.labelList')}
                />
                <p className="text-xs text-content-secondary">
                  {listExport
                    ? listPlates
                      ? t('binDesigner.export.labelListPlates', { count: listPlateCount })
                      : t('binDesigner.export.labelListBins', { count: listLines })
                    : t('binDesigner.export.labelListOff')}
                </p>
              </div>
            )}
            {findCauseTrial && (
              <div className="mb-4 rounded-lg border border-error bg-error-muted p-3 text-center">
                <p className="text-xs text-error">{t('binDesigner.findCause.exportFailed')}</p>
                <FindCause tryBuild={findCauseTrial} source="export" />
              </div>
            )}
            {/* The pin is hardware the user supplies, so it is a PART of this
                design and not a footnote — and the length changes every time
                the bin is resized. Quoted from the same plan and the same
                strings the panel uses, so the two cannot disagree about a
                number someone is about to cut filament to. */}
            {hingePins.length > 0 && (
              <p className="text-xs text-content-secondary">
                {hingePins.length === 1
                  ? t('binDesigner.lid.hinge.pinOne', {
                      diameter: LID_HINGE_PIN_MM.toFixed(2),
                      length: hingePins[0].toFixed(1),
                    })
                  : t('binDesigner.lid.hinge.pinMany', {
                      count: hingePins.length,
                      diameter: LID_HINGE_PIN_MM.toFixed(2),
                      lengths: hingePins.map((mm) => mm.toFixed(1)).join(' + '),
                    })}
              </p>
            )}
            {showHandoff && (
              <SlicerHandoffPreview
                featureColors={params.featureColors}
                activeZones={computeActiveZones(params)}
                zoneLabel={(zone) => zoneLabel(zone, t, params.featureColors.lip.bands)}
              />
            )}
            {showHandoff && useSplitExport && <SplitLipColorOption />}
          </>
        ) : null
      }
      estimates={estimateRows}
      estimatesTitle={t('binDesigner.printEstimatesPla')}
      estimatesDisclaimer={t('binDesigner.printEstimatesDisclaimer', {
        nozzle: printSettings.nozzleSizeMm,
        infill: printSettings.infillPercent,
        layerHeight: printSettings.layerHeightMm,
      })}
      noMeshWarning={t('binDesigner.generateAMeshFirstToEnableExport')}
      sourceDownload={{
        label: t('binDesigner.downloadDesignJson'),
        hint: t('binDesigner.export.jsonHint'),
        onClick: handleDownloadJSON,
      }}
      sectionTitle={t('binDesigner.threeDModel')}
      sectionDescription={t('binDesigner.threeDModelDescription')}
      scope={isBin ? sizeSetScope : null}
      exported={exportSuccess !== null}
      successContent={
        <ExportSupportPrompt
          fileName={`${fileName.replace(/\.[^/.]+$/, '')}${displayExtension}`}
          onDone={dismissDialog}
          source="bin_designer_export"
          showSupport={exportSuccess?.support ?? false}
          nextStep={
            exportSuccess?.placeBin ? (
              <BinExportBridge onPlaceBin={placeBinInLayout} />
            ) : exportSuccess && layoutExportClaim && layoutBinCount > 0 && !isMobile ? (
              <LayoutExportOffer
                count={layoutBinCount}
                onOpen={() => openLayoutExport(layoutExportClaim, exportSuccess.format)}
              />
            ) : null
          }
        />
      }
    />
  );
}

function getFileSizeLabel(format: ExportFileFormat, triangleCount: number): string {
  if (format === 'step') return '—';
  const bytes =
    format === '3mf' ? estimate3MFFileSize(triangleCount) : getSTLFileSize(triangleCount);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
