import type { EnhancedPrintRow } from '@/core/types';
import { useTranslation } from '@/i18n';

interface RowIconProps {
  path: string;
  className: string;
  label?: string;
}

function RowIcon({ path, className, label }: RowIconProps) {
  return (
    <svg
      className={`flex-shrink-0 ${className}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-label={label}
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={path} />
    </svg>
  );
}

interface SplitIconProps {
  expanded: boolean;
  className: string;
  /** Leave it out where text beside the icon already says that the bin splits. */
  label?: string;
}

export function SplitIcon({ expanded, className, label }: SplitIconProps) {
  return (
    <RowIcon
      path="M19 9l-7 7-7-7"
      className={`transition-transform ${className} ${expanded ? 'rotate-180' : ''}`}
      label={label}
    />
  );
}

interface RowStatusIconsProps {
  row: Partial<Pick<EnhancedPrintRow, 'notes' | 'customProperties'>>;
  iconClassName: string;
}

export function RowStatusIcons({ row, iconClassName }: RowStatusIconsProps) {
  const t = useTranslation();
  const propertyCount = Object.keys(row.customProperties ?? {}).length;

  return (
    <>
      {row.notes && (
        <span title={row.notes}>
          <RowIcon
            path="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"
            className={iconClassName}
            label={t('grid.hasNotesAriaLabel')}
          />
        </span>
      )}
      {propertyCount > 0 && (
        <span title={t('rightPanel.customPropertiesCount', { count: propertyCount })}>
          <RowIcon
            path="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z"
            className={iconClassName}
            label={t('grid.hasCustomPropertiesAriaLabel')}
          />
        </span>
      )}
    </>
  );
}

interface RowWarningsProps {
  row: Pick<EnhancedPrintRow, 'labelTabsWithoutText' | 'keptWhole'>;
  className: string;
}

export function RowWarnings({ row, className }: RowWarningsProps) {
  const t = useTranslation();

  return (
    <>
      {row.labelTabsWithoutText === true && (
        <div className={className}>{t('print.row.blankLabelTabs')}</div>
      )}
      {row.keptWhole === true && <div className={className}>{t('grid.exceedsPrintSizeWhole')}</div>}
    </>
  );
}
