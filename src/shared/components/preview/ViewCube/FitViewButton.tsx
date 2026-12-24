import { SHORTCUTS } from '@/core/constants';
import { Button, Kbd } from '@/design-system';
import { useTranslation } from '@/i18n';

interface FitViewButtonProps {
  readonly onFit: () => void;
  /** Off where there is no keyboard to press it on. */
  readonly showKey: boolean;
  /** Places it at the bottom right of the preview. */
  readonly className?: string;
}

/** Under the view cube: shows the whole model from the same angle. */
export function FitViewButton({ onFit, showKey, className = '' }: FitViewButtonProps) {
  const t = useTranslation();
  const key = SHORTCUTS.FIT_VIEW.toUpperCase();
  return (
    // In the middle under the cube, and a longer label grows to the left.
    <div
      data-at-bottom=""
      className={`pointer-events-none flex min-w-26 justify-center ${className}`}
    >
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
