import { useEffect, useRef, useState } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

interface DownloadButtonProps {
  readonly label: string;
  readonly canExport: boolean;
  readonly isExporting: boolean;
  /** The model is still on its way, and the button turns on by itself. */
  readonly waiting: boolean;
  readonly onDownload: () => void;
}

export function DownloadButton({
  label,
  canExport,
  isExporting,
  waiting,
  onDownload,
}: DownloadButtonProps) {
  const t = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);

  // A pressed way out leaves the focus on the window until the download turns on.
  useEffect(() => {
    const dialog = ref.current?.closest('[role="dialog"]');
    if (canExport && dialog && document.activeElement === dialog) {
      ref.current?.focus({ preventScroll: true });
    }
  }, [canExport]);

  return (
    <>
      <DownloadStatus waiting={waiting} ready={canExport ? label : ''} />
      {/* Stays at the lower edge while the choices above it scroll. The fade says that there is more. */}
      <div className="sticky bottom-0 z-[1] -mx-1 -mb-3 bg-surface-secondary px-1 pb-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-gradient-to-t before:from-surface-secondary before:to-transparent">
        <Button
          ref={ref}
          variant="primary"
          fullWidth
          onClick={onDownload}
          disabled={!canExport}
          loading={isExporting || waiting}
        >
          {waiting ? t('export.preparing') : label}
        </Button>
      </div>
    </>
  );
}

/** Tells a screen reader that the download waits, then that it is there: focus skips a disabled button. */
function DownloadStatus({ waiting, ready }: { waiting: boolean; ready: string }) {
  const t = useTranslation();
  const [waited, setWaited] = useState(waiting);
  if (waiting && !waited) setWaited(true);
  return (
    <p role="status" className="sr-only">
      {waiting ? t('export.preparing') : waited && ready}
    </p>
  );
}
