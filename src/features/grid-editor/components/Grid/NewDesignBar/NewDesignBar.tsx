import { useInteractionStore } from '@/core/store';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks';

export function NewDesignBar() {
  const t = useTranslation();
  const cancel = useInteractionStore((s) => s.cancelNewDesignDraw);
  const { isTouchDevice } = useResponsive();

  return (
    <div
      data-new-design-bar
      role="toolbar"
      aria-label={t('binDesigner.newDesign')}
      className="flex shrink-0 items-center gap-3 border-b border-stroke-subtle bg-surface-elevated py-2 pl-4 pr-3 motion-safe:animate-fade-in"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-content">
          {t('binDesigner.newDesign')}
        </span>
        <span role="status" className="text-xs text-content-secondary">
          {t('designLinking.tray.newDesignHint')}
        </span>
      </div>
      <Button
        variant="secondary"
        size="sm"
        touchTarget={isTouchDevice}
        aria-keyshortcuts="Escape"
        onClick={cancel}
      >
        {t('common.cancel')}
      </Button>
    </div>
  );
}
