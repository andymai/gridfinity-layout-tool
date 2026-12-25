import { IconButton } from '@/design-system';
import { useTranslation } from '@/i18n';
import { IconSnow } from '@/shared/components/preview/previewIcons';
import type { SnowControl } from '@/shared/components/preview/Snow';
import { TOOLBAR_OFF, TOOLBAR_ON } from '@/shared/components/preview/toolbarStyles';

interface SnowToggleProps {
  readonly snow: SnowControl;
  readonly compact: boolean;
}

/** Turns the winter snow of the 3D preview on and off. */
export function SnowToggle({ snow: { on, toggle }, compact }: SnowToggleProps) {
  const t = useTranslation();
  return (
    <IconButton
      type="button"
      touchTarget={false}
      pressed={on}
      onClick={toggle}
      className={`flex items-center justify-center rounded-none transition-colors touch-manipulation ${
        compact ? 'min-w-[44px] min-h-[44px] p-2' : 'min-h-[28px] px-2.5 py-1.5'
      } ${on ? TOOLBAR_ON : TOOLBAR_OFF}`}
      title={t(on ? 'previewSnow.turnOff' : 'previewSnow.turnOn')}
      aria-label={t('previewSnow.title')}
    >
      <IconSnow />
    </IconButton>
  );
}
