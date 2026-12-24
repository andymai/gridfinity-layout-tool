import { SHORTCUTS } from '@/core/constants';
import { Button, Kbd } from '@/design-system';
import { useTranslation } from '@/i18n';

interface FitViewButtonProps {
  readonly onFit: () => void;
  /** Off where there is no keyboard to press it on. */
  readonly showKey: boolean;
}

/** Under the view cube: shows the whole model from the same angle. */
export function FitViewButton({ onFit, showKey }: FitViewButtonProps) {
  const t = useTranslation();
  const key = SHORTCUTS.FIT_VIEW.toUpperCase();
  return (
    <div className="pointer-events-none absolute bottom-2 right-0 z-10 flex w-30 justify-center">
      <Button
        variant="ghost"
        size="sm"
        className="pointer-events-auto whitespace-nowrap bg-surface-elevated/80 text-label shadow-sm backdrop-blur"
        aria-keyshortcuts={key}
        onClick={onFit}
      >
        {t('binDesigner.cutoutEditor.fitToView')}
        {showKey && <Kbd>{key}</Kbd>}
      </Button>
    </div>
  );
}
