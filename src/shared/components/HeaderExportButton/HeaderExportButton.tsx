import { Button, Spinner } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';

interface HeaderExportButtonProps {
  /** Names what the button exports. It must hold the visible word. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Why the button is off, in place of the hint. */
  title?: string;
  describedBy?: string;
}

/**
 * The one export button of the three tool headers. Its word stays at every
 * width: touch devices get no tooltip, and a bare icon went unseen.
 */
export function HeaderExportButton({
  label,
  onClick,
  disabled,
  busy,
  title,
  describedBy,
}: HeaderExportButtonProps) {
  const t = useTranslation();
  return (
    <Button
      variant="contrast"
      onClick={onClick}
      disabled={disabled}
      // The room around it takes a finger too, so the button stays as low as its neighbors.
      className="relative h-8 shrink-0 whitespace-nowrap px-3 py-0 after:absolute after:inset-x-0 after:-inset-y-1.5"
      title={title ?? t('header.exportHint')}
      aria-label={label}
      aria-describedby={describedBy}
      leftIcon={
        busy ? (
          <Spinner size="sm" className="motion-reduce:animate-none" />
        ) : (
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            {ICON_PATHS.download.map((d) => (
              <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
            ))}
          </svg>
        )
      }
    >
      {t('header.export')}
    </Button>
  );
}
