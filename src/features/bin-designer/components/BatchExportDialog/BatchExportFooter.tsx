import { Alert, Button, Dialog, ProgressBar, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';
import type { BatchProgress } from '@/features/bin-designer/batchExport/runBatchExport';

interface BatchExportFooterProps {
  readonly format: ExportFileFormat | 'json';
  readonly progress: BatchProgress | null;
  /** Files are on their way to the browser, which cannot stop them. */
  readonly saving?: boolean;
  readonly status: string;
  readonly warns: boolean;
  /** An export ended, and there is nothing left to cancel. */
  readonly ended: boolean;
  readonly disabled: boolean;
  readonly faulty?: readonly string[];
  readonly onDownloadAnyway?: () => void;
  readonly onCancel: () => void;
  readonly onClose: () => void;
  readonly onExport: () => void;
}

/** The estimate before an export of many models, its progress while it runs, and its buttons. */
export function BatchExportFooter({
  format,
  progress,
  saving = false,
  status,
  warns,
  ended,
  disabled,
  faulty = [],
  onDownloadAnyway,
  onCancel,
  onClose,
  onExport,
}: BatchExportFooterProps) {
  const t = useTranslation();
  const footer = (
    <Dialog.Footer
      bordered
      className="gap-2 px-4 py-3 md:px-[var(--space-2xl)]"
      leading={
        progress ? (
          <div className="flex w-full min-w-24 max-w-48 items-center gap-2.5">
            <ProgressBar
              size="sm"
              value={Math.round(progress.fraction * 100)}
              label={t('binDesigner.exporting')}
            />
            <span className="flex-shrink-0 text-xs tabular-nums text-content-secondary">
              {t('binDesigner.batchExport.progress', {
                done: progress.done,
                total: progress.total,
              })}
            </span>
          </div>
        ) : (
          <p
            className={cn('text-xs', warns ? 'text-warning' : 'text-content-secondary')}
            aria-live="polite"
          >
            {status}
          </p>
        )
      }
    >
      <Button
        variant="ghost"
        onClick={progress ? onCancel : onClose}
        disabled={saving}
        className="h-8 flex-shrink-0 px-3 py-0"
      >
        {t(ended ? 'common.close' : 'common.cancel')}
      </Button>
      <Button
        variant="primary"
        onClick={onExport}
        disabled={progress !== null || saving || disabled}
        loading={progress !== null || saving}
        className="h-8 flex-shrink-0 whitespace-nowrap px-3 py-0"
      >
        {t('export.downloadFormat', { format: format.toUpperCase() })}
      </Button>
    </Dialog.Footer>
  );
  if (faulty.length === 0) return footer;
  return (
    <>
      <div className="flex-shrink-0 px-4 pb-3 md:px-[var(--space-2xl)]">
        <Alert role="alert" intent="warning" size="md">
          <p className="max-h-32 overflow-y-auto">
            {t('binDesigner.batchExport.meshFault', { names: faulty.join(', ') })}
          </p>
          <Button variant="secondary" size="sm" className="mt-2" onClick={onDownloadAnyway}>
            {t('export.downloadAnyway')}
          </Button>
        </Alert>
      </div>
      {footer}
    </>
  );
}
