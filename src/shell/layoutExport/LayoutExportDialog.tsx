/**
 * Dialog for exporting the whole active layout (linked bins + baseplate) as a
 * ZIP. Reuses the shared ExportDialog: the filename field names the ZIP archive,
 * while the per-file names inside come from each linked design.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { migrateBaseplateParams } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { useViewStore } from '@/core/store/view';
import { useTranslation } from '@/i18n';
import {
  ExportDialog,
  ExportSupportPrompt,
  recordExport,
  recordExportAndShouldPromptSupport,
} from '@/shared/components/ExportDialog';
import type { ExportNotReady } from '@/shared/components/ExportDialog';
import { Alert, Button } from '@/design-system';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import { ExportPrinterQuestion } from '@/features/baseplate/components/ExportPrinterQuestion';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import { stackPrintActive } from '@/features/baseplate/utils/plateWarnings';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import { getLinkedBins } from '@/features/design-linking';
import { trackExportOpened } from '@/shared/analytics/posthog';
import { useLayoutExport } from './useLayoutExport';
import { useMissingDesigns } from './useMissingDesigns';
import { layoutZipBaseName } from './layoutExportFiles';
import { AppSplitModeControl } from '@/shared/components/AppSplitModeControl';
import { SplitLipColorOption } from '@/shared/components/SplitLipColorOption';
import { useLabelPlateCounts } from '@/shared/hooks/useLabelPlateCounts';
import { LabelSheetsOption } from './LabelSheetsOption';

interface LayoutExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function LayoutExportDialog({ open, onClose }: LayoutExportDialogProps) {
  const t = useTranslation();
  const layout = useLayoutStore((s) => s.layout);
  const { bins, name: layoutName } = layout;
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const { isExporting, exportProgress, faultyDesigns, faultyPlates, exportLayout } =
    useLayoutExport();
  const { isCreating, canCreate, createMissing } = useMissingDesigns(open);

  // The window mounts as it opens, so the format of Ask AI's card holds from the first render.
  const presetFormat = useViewStore((s) => s.layoutExportFormat);
  const [config, setConfig] = useState<ExportFileNameConfig>(() => ({
    style: 'descriptive',
    customName: '',
    format: presetFormat ?? 'stl',
  }));
  const format: ExportFileFormat = config.format ?? 'stl';

  const linkedCount = useMemo(() => getLinkedBins(bins).length, [bins]);
  // The sheet option changes nothing until two designs make label plates.
  const labelInfos = useLabelPlateCounts(bins);
  const platedDesigns = useMemo(
    () =>
      new Set(
        bins.flatMap((b) =>
          b.linkedDesignId && labelInfos.get(b.id)?.plateSet ? [b.linkedDesignId] : []
        )
      ).size,
    [bins, labelInfos]
  );
  const totalCount = bins.length;
  const skipped = totalCount - linkedCount;

  const plateSplitsAutomatically = useMemo(() => {
    const stored = migrateBaseplateParams(layout.baseplateParams);
    if (stackPrintActive(stored, format)) return false;
    const input = layoutGenerationInput(layout, stored, nozzleSizeMm);
    const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
    return tiling.isSplit && !tiling.isCustomSplit;
  }, [layout, format, nozzleSizeMm]);

  const zipBaseName =
    config.style === 'custom' && config.customName.trim()
      ? layoutZipBaseName(config.customName)
      : layoutZipBaseName(layoutName);

  // The name the ZIP downloaded under: the name field stays editable while the
  // export runs, so the current config can name a file that was never saved.
  const [exportedFileName, setExportedFileName] = useState<string | null>(null);

  const closeDialog = useCallback(() => {
    setExportedFileName(null);
    onClose();
  }, [onClose]);

  const download = useCallback(
    async (acceptFaults: boolean) => {
      const fileName = `${zipBaseName}.zip`;
      const outcome = await exportLayout(format, zipBaseName, config, acceptFaults);
      if (outcome === 'failed' || outcome === 'meshFault') return;
      // The hook has already toasted the result.
      if (outcome === 'binsLeftOut') {
        // The success view would hide that bins are missing.
        recordExport();
      } else if (recordExportAndShouldPromptSupport()) {
        setExportedFileName(fileName);
        return;
      }
      closeDialog();
    },
    [exportLayout, format, zipBaseName, config, closeDialog]
  );

  // Don't let the dialog close mid-export — the work would finish and download
  // a file the user appeared to cancel.
  const isBusy = isExporting || isCreating;
  const handleClose = useCallback(() => {
    if (!isBusy) closeDialog();
  }, [isBusy, closeDialog]);

  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) setExportedFileName(null);
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (open) trackExportOpened('layout');
  }, [open]);

  const create = canCreate
    ? {
        label: t('layoutExport.createDesigns'),
        hint: t('layoutExport.createDesignsHint'),
        onClick: () => void createMissing(),
        busy: isCreating,
      }
    : null;

  const noDesigns: ExportNotReady =
    totalCount === 0
      ? { message: t('layoutExport.noBins') }
      : create
        ? {
            message: t('layoutExport.noLinkedBinsCreate'),
            hint: create.hint,
            actions: [{ ...create, primary: true }],
          }
        : { message: t('layoutExport.noLinkedBins') };

  return (
    <ExportDialog
      open={open}
      onClose={handleClose}
      activeFormat={format}
      fileNameConfig={config}
      onFileNameConfigChange={setConfig}
      fileName={`${zipBaseName}.zip`}
      displayExtension=".zip"
      canExport={linkedCount > 0 && !isBusy}
      isExporting={isExporting}
      onDownload={() => download(false)}
      downloadLabel={t('layoutExport.download')}
      exportProgress={exportProgress}
      sectionTitle={t('layoutExport.title')}
      sectionDescription={t('layoutExport.description')}
      extras={
        <>
          <div inert={isExporting} className={isExporting ? 'opacity-50' : undefined}>
            <ExportPrinterQuestion
              splitsAutomatically={linkedCount > 0 && plateSplitsAutomatically}
            />
          </div>
          <div className="mb-4 space-y-3">
            {(faultyDesigns !== null || faultyPlates) && format !== 'step' && (
              <Alert role="alert" intent="warning" size="md">
                {faultyDesigns !== null && (
                  <p>{t('layoutExport.meshFault', { names: faultyDesigns })}</p>
                )}
                {faultyPlates && <p>{t('binDesigner.plates.meshFault')}</p>}
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => void download(true)}
                  disabled={isBusy}
                >
                  {t('export.downloadAnyway')}
                </Button>
              </Alert>
            )}
            <AppSplitModeControl />
            {format === '3mf' && <SplitLipColorOption />}
            {platedDesigns > 1 && <LabelSheetsOption />}
          </div>
        </>
      }
      warningBanner={
        skipped > 0 && linkedCount > 0
          ? {
              message: t('layoutExport.skippedNotice', { total: totalCount, skipped }),
              ...(create && !isExporting ? { action: create } : {}),
            }
          : null
      }
      notReady={linkedCount > 0 ? null : noDesigns}
      exported={exportedFileName !== null}
      successContent={
        <ExportSupportPrompt
          fileName={exportedFileName ?? ''}
          onDone={closeDialog}
          source="layout_export"
        />
      }
    />
  );
}
