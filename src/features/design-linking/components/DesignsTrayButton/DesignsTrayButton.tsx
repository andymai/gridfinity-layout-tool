import { useSettingsStore } from '@/core/store/settings';
import { Button } from '@/design-system';
import { LayoutGridIcon } from '@/design-system/Icon';
import { requestTraySearchFocus } from '@/features/design-linking/hooks/traySearchFocus';
import { useTranslation } from '@/i18n';

export interface DesignsTrayButtonProps {
  readonly narrow: boolean;
}

export function DesignsTrayButton({ narrow }: DesignsTrayButtonProps) {
  const t = useTranslation();
  const open = useSettingsStore((s) => s.settings.lastLayoutStripTab === 'designs');
  const updateSetting = useSettingsStore((s) => s.updateSetting);

  const toggle = () => {
    if (open) {
      updateSetting('lastLayoutStripTab', 'stash');
      return;
    }
    requestTraySearchFocus();
    updateSetting('lastLayoutStripTab', 'designs');
  };

  return (
    <Button
      variant={open ? 'primary' : 'ghost'}
      onClick={toggle}
      className="px-2.5 py-1.5 gap-1.5"
      aria-label={narrow ? t('designLinking.tray.tab') : undefined}
      aria-pressed={open}
      title={t('designLinking.tray.openHint')}
    >
      <LayoutGridIcon size="sm" />
      {!narrow && <span className="text-sm">{t('designLinking.tray.tab')}</span>}
    </Button>
  );
}
