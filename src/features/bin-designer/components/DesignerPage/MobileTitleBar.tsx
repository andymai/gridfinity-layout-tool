import { SendToComputerButton } from '@/features/bin-designer/components/DesignerPage/SendToComputerButton';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { KOFI_URL, GITHUB_REPO_URL } from '@/shared/constants/links';
import { GITHUB_ICON_PATH, ICON_PATHS } from '@/shared/constants/iconPaths';

interface MobileTitleBarProps {
  readonly isMobile?: boolean;
}

export function MobileTitleBar({ isMobile = false }: MobileTitleBarProps) {
  const t = useTranslation();
  const isBin = useDesignerStore((s) => s.itemKind === 'bin');
  return (
    <div className="h-7 flex items-center justify-between gap-3 px-3 bg-surface border-b border-stroke-subtle">
      <span className="min-w-0 truncate text-xs font-medium text-content-secondary">
        {t('toolSwitcher.gridfinityLayoutTool')}
      </span>
      <div className="flex shrink-0 items-center gap-3">
        <a
          href={KOFI_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackEvent('kofi_clicked', { source: 'designer_title_bar' })}
          className="flex items-center gap-1 text-xs text-accent hover:underline"
        >
          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
            {ICON_PATHS.heart.map((d) => (
              <path key={d} d={d} />
            ))}
          </svg>
          {t('sidebar.tip')}
        </a>
        {isMobile && isBin ? (
          <SendToComputerButton />
        ) : (
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-content-tertiary hover:underline"
          >
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 16 16">
              <path d={GITHUB_ICON_PATH} />
            </svg>
            {t('sidebar.github')}
          </a>
        )}
      </div>
    </div>
  );
}
