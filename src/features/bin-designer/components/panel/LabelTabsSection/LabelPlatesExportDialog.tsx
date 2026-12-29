import { Alert, Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ExportDialog } from '@/shared/components/ExportDialog';
import { FORMAT_EXTENSIONS } from '@/shared/generation/exportUtils';
import type { ExportFileFormat, ExportFileNameConfig } from '@/shared/types/bin';

interface LabelPlatesExportDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activeFormat: ExportFileFormat;
  readonly fileNameConfig: ExportFileNameConfig;
  readonly onFileNameConfigChange: (config: ExportFileNameConfig) => void;
  readonly baseName: string;
  readonly canExport: boolean;
  readonly isExporting: boolean;
  readonly onDownload: () => void;
  readonly meshFault: boolean;
  readonly onDownloadAnyway: () => void;
}

export function LabelPlatesExportDialog({
  activeFormat,
  baseName,
  canExport,
  isExporting,
  meshFault,
  onDownloadAnyway,
  ...dialog
}: LabelPlatesExportDialogProps) {
  const t = useTranslation();
  const extension = FORMAT_EXTENSIONS[activeFormat];
  return (
    <ExportDialog
      {...dialog}
      activeFormat={activeFormat}
      fileName={`${baseName}${extension}`}
      displayExtension={extension}
      canExport={canExport}
      isExporting={isExporting}
      sectionTitle={t('binDesigner.plates.dialogTitle')}
      sectionDescription={t('binDesigner.plates.dialogDescription')}
      extras={
        meshFault ? (
          <Alert role="alert" intent="warning" size="md" className="mb-4">
            <p>{t('binDesigner.plates.meshFault')}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-2"
              onClick={onDownloadAnyway}
              disabled={!canExport || isExporting}
            >
              {t('export.downloadAnyway')}
            </Button>
          </Alert>
        ) : null
      }
    />
  );
}
