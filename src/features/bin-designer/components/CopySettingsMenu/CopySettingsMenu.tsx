import { useRef, useState } from 'react';
import { Button, IconButton, Menu } from '@/design-system';
import { ChevronDownIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useCopySettings } from '@/features/bin-designer/hooks/useCopySettings';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { dismissCopySettingsHint } from '@/features/bin-designer/utils/copySettingsHint';
import { CopySettingsHint } from './CopySettingsHint';
import { CopySettingsIcon } from './CopySettingsIcon';

interface CopySettingsMenuProps {
  /** header = labeled on wide screens; icon = the tablet header; row = the settings panel. */
  readonly variant: 'header' | 'icon' | 'row';
}

export function CopySettingsMenu({ variant }: CopySettingsMenuProps) {
  const t = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState({ open: false, position: { x: 0, y: 0 } });
  const { toOthers, fromAnother } = useCopySettings();
  const previewActive = useDesignPreviewActive();
  const way = variant === 'row' ? 'panel' : 'header';
  const label = t('binDesigner.settingsSync.action');

  const toggle = (): void => {
    dismissCopySettingsHint();
    const rect = triggerRef.current?.getBoundingClientRect();
    setMenu((m) => ({
      open: !m.open,
      position: { x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + 4 },
    }));
  };

  const trigger = {
    ref: triggerRef,
    variant: 'ghost',
    onClick: toggle,
    disabled: previewActive,
    title: previewActive ? t('binDesigner.preview.applyOrDiscardFirst') : label,
    'aria-label': label,
    'aria-haspopup': 'menu',
    'aria-expanded': menu.open,
  } as const;

  return (
    <div className="relative">
      {variant === 'icon' ? (
        <IconButton {...trigger}>
          <CopySettingsIcon />
        </IconButton>
      ) : variant === 'header' ? (
        <Button
          {...trigger}
          className="px-2 py-1.5 text-sm font-normal rounded-md transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content flex items-center gap-1.5"
        >
          <CopySettingsIcon />
          {/* Wider than the 2xl of its neighbours: German labels wrap the header below this. */}
          <span className="hidden whitespace-nowrap min-[1700px]:inline">{label}</span>
        </Button>
      ) : (
        <Button
          {...trigger}
          fullWidth
          className="flex w-full items-center justify-start gap-2 rounded-md px-2 py-1.5 text-left text-sm font-normal text-content-secondary hover:bg-surface-hover hover:text-content"
        >
          <CopySettingsIcon />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <ChevronDownIcon size="sm" />
        </Button>
      )}
      {variant !== 'row' && !previewActive && (
        <CopySettingsHint
          align={variant === 'icon' ? 'end' : 'start'}
          onCopy={() => toOthers('hint')}
        />
      )}
      <Menu.Root
        open={menu.open}
        onClose={() => setMenu((m) => ({ ...m, open: false }))}
        position={menu.position}
      >
        <Menu.Item onClick={() => toOthers(way)}>
          {t('binDesigner.settingsSync.toOthers')}
        </Menu.Item>
        <Menu.Item onClick={() => void fromAnother(way)}>
          {t('binDesigner.settingsSync.fromAnother')}
        </Menu.Item>
      </Menu.Root>
    </div>
  );
}
