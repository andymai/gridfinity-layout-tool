/**
 * Dialog for exporting the whole active layout (linked bins + baseplate) as a
 * ZIP. Reuses the shared ExportDialog: the filename field names the ZIP archive,
 * while the per-file names inside come from each linked design.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore } from '@/core/store/layout';
import { useViewStore } from '@/core/store/view';
import { useTranslation } from '@/i18n';
import {
  ExportDialog,
  ExportSupportPrompt,
  recordExport,
  recordExportAndShouldPromptSupport,
} from '@/shared/components/ExportDialog';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';
import { getLinkedBins } from '@/features/design-linking';
import { trackExportOpened } from '@/shared/analytics/posthog';
import { useLayoutExport } from './useLayoutExport';
import type { LayoutExportOutcome } from './useLayoutExport';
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
  const { bins, layoutName } = useLayoutStore(
    useShallow((s) => ({ bins: s.layout.bins, layoutName: s.layout.name }))
  );
  const { isExporting, exportProgress, exportLayout, meshFault, downloadAnyway, dismissMeshFault } =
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

  const zipBaseName =
    config.style === 'custom' && config.customName.trim()
      ? layoutZipBaseName(config.customName)
      : layoutZipBaseName(layoutName);

  // The name the ZIP downloaded under: the name field stays editable while the
  // export runs, so the current config can name a file that was never saved.
  const [exportedFileName, setExportedFileName] = useState<string | null>(null);

  const closeDialog = useCallback(() => {
    setExportedFileName(null);
    dismissMeshFault();
    onClose();
  }, [onClose, dismissMeshFault]);

  const [heldFileName, setHeldFileName] = useState<string | null>(null);

  const afterExport = useCallback(
    (outcome: LayoutExportOutcome, fileName: string) => {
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
    [closeDialog]
  );

  const handleDownload = useCallback(async () => {
    const fileName = `${zipBaseName}.zip`;
    const outcome = await exportLayout(format, zipBaseName, config);
    if (outcome === 'meshFault') setHeldFileName(fileName);
    afterExport(outcome, fileName);
  }, [exportLayout, format, zipBaseName, config, afterExport]);

  const handleDownloadAnyway = useCallback(() => {
    afterExport(downloadAnyway(), heldFileName ?? `${zipBaseName}.zip`);
  }, [afterExport, downloadAnyway, heldFileName, zipBaseName]);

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
      onDownload={handleDownload}
      downloadLabel={t('layoutExport.download')}
      exportProgress={exportProgress}
      sectionTitle={t('layoutExport.title')}
      sectionDescription={t('layoutExport.description')}
      extras={
        <div className="mb-4 space-y-3">
          <AppSplitModeControl />
          {format === '3mf' && <SplitLipColorOption />}
          {platedDesigns > 1 && <LabelSheetsOption />}
        </div>
      }
      warningBanner={
        meshFault?.format === format && !isExporting
          ? {
              message: t('layoutExport.meshFault', { names: meshFault.names }),
              action: {
                label: t('layoutExport.downloadAnyway'),
                onClick: handleDownloadAnyway,
              },
            }
          : skipped > 0
            ? {
                message: t('layoutExport.skippedNotice', { total: totalCount, skipped }),
                ...(canCreate && !isExporting
                  ? {
                      action: {
                        label: t('layoutExport.createDesigns'),
                        hint: t('layoutExport.createDesignsHint'),
                        onClick: () => void createMissing(),
                        busy: isCreating,
                      },
                    }
                  : {}),
              }
            : null
      }
      noMeshWarning={
        linkedCount > 0
          ? null
          : totalCount === 0
            ? t('layoutExport.noBins')
            : canCreate
              ? t('layoutExport.noLinkedBinsCreate')
              : t('layoutExport.noLinkedBins')
      }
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
