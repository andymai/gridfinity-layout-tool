import { Button, Spinner } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';

interface PhoneExportBarProps {
  onClick: () => void;
  busy?: boolean;
}

/** The export button of Bins and Baseplate on a phone, always in reach below the settings. */
export function PhoneExportBar({ onClick, busy }: PhoneExportBarProps) {
  const t = useTranslation();
  return (
    <div className="shrink-0 border-t border-stroke-subtle bg-surface-secondary px-3 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
      <Button
        variant="contrast"
        size="lg"
        fullWidth
        onClick={onClick}
        className="h-11"
        leftIcon={
          busy ? (
            <Spinner size="sm" className="motion-reduce:animate-none" />
          ) : (
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {ICON_PATHS.download.map((d) => (
                <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
              ))}
            </svg>
          )
        }
      >
        {t('header.export')}
      </Button>
    </div>
  );
}
