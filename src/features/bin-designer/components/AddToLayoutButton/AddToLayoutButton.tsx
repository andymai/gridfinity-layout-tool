import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import {
  Button,
  ChevronDownIcon,
  Input,
  LayoutGridIcon,
  Menu,
  PlusIcon,
  Popover,
  cn,
} from '@/design-system';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks/useResponsive';
import { useAddToLayout } from '../../hooks/useAddToLayout';
import type { AddTarget } from '../../hooks/useAddToLayout';
import { useDesignPreviewActive } from '../../store/designPreview';

const NAME_MAX_CHARS = 50;
const PART =
  'flex items-center gap-1.5 py-1.5 text-sm font-normal transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content';

/**
 * Sends the open design to a layout: the open one on a click, another or a new
 * one from the arrow's menu. A bin with no record asks for its name first.
 */
export function AddToLayoutButton() {
  const t = useTranslation();
  const add = useAddToLayout();
  const previewActive = useDesignPreviewActive();
  const { isTouchDevice } = useResponsive();
  const anchorRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const countId = useId();
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [naming, setNaming] = useState<AddTarget | null>(null);
  const [name, setName] = useState('');

  useEffect(() => {
    if (naming === null) return;
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [naming]);

  if (!add.placeable) return null;

  const start = (target: AddTarget) => {
    if (!add.needsName) {
      void add.add(target);
      return;
    }
    setName(add.suggestedName);
    setNaming(target);
  };

  // The popover does not hand focus back, and its contents are about to unmount.
  const dismissNaming = () => {
    const opener = naming?.kind === 'open' ? mainRef : chevronRef;
    setNaming(null);
    opener.current?.focus();
  };

  const submitName = () => {
    const trimmed = name.trim();
    if (naming === null || trimmed === '') return;
    setNaming(null);
    void add.add(naming, trimmed.slice(0, NAME_MAX_CHARS));
  };

  const openMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuAt({ x: rect.right, y: rect.bottom + 4 });
  };

  const disabled = previewActive || add.busy;
  const layout = add.layoutName;
  const count = add.inLayout;
  const inLayout = t('binDesigner.addToLayout.inLayout', { count, layout });
  return (
    <>
      <div ref={anchorRef} className="flex items-center rounded-md">
        <Button
          ref={mainRef}
          variant="ghost"
          onClick={() => start({ kind: 'open' })}
          disabled={disabled}
          touchTarget={isTouchDevice}
          className={cn(PART, 'rounded-l-md rounded-r-none pl-2 pr-1.5')}
          title={
            previewActive
              ? t('binDesigner.preview.applyOrDiscardFirst')
              : t('binDesigner.addToLayout.title', { layout })
          }
          aria-label={t('binDesigner.addToLayout.title', { layout })}
          aria-describedby={count > 0 ? countId : undefined}
        >
          <LayoutGridIcon size="sm" />
          <span className="hidden 2xl:inline">{t('binDesigner.addToLayout.button')}</span>
          {count > 0 && (
            <>
              <span
                aria-hidden="true"
                className="rounded-full bg-surface-hover px-1.5 text-[11px] leading-4 tabular-nums 2xl:hidden"
              >
                {count}
              </span>
              <span
                id={countId}
                className="sr-only 2xl:not-sr-only 2xl:max-w-44 2xl:truncate 2xl:text-content-tertiary"
              >
                · {inLayout}
              </span>
            </>
          )}
        </Button>
        <Button
          ref={chevronRef}
          variant="ghost"
          onClick={openMenu}
          disabled={disabled}
          touchTarget={isTouchDevice}
          className={cn(PART, 'rounded-l-none rounded-r-md px-1')}
          title={t('binDesigner.addToLayout.chooseLayout')}
          aria-label={t('binDesigner.addToLayout.chooseLayout')}
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
        >
          <ChevronDownIcon size="xs" />
        </Button>
      </div>

      <Menu.Root
        open={menuAt !== null}
        onClose={() => setMenuAt(null)}
        position={menuAt ?? { x: 0, y: 0 }}
        align="end"
      >
        {count > 0 && (
          <>
            <div className="px-3 pt-1.5 pb-1 text-xs text-content-tertiary">{inLayout}</div>
            <Menu.Item onClick={add.show}>{t('binDesigner.addToLayout.show')}</Menu.Item>
            <Menu.Divider />
          </>
        )}
        {add.otherLayouts.length > 0 && (
          <div className="px-3 pt-1.5 pb-1 text-xs text-content-tertiary">
            {t('binDesigner.addToLayout.otherLayouts')}
          </div>
        )}
        {add.otherLayouts.map((entry) => (
          <Menu.Item key={entry.id} onClick={() => start({ kind: 'layout', id: entry.id })}>
            <span className="block max-w-56 truncate">{entry.name}</span>
          </Menu.Item>
        ))}
        <Menu.Item icon={<PlusIcon size="sm" />} onClick={() => start({ kind: 'new' })}>
          {t('layouts.newLayout')}
        </Menu.Item>
      </Menu.Root>

      <Popover
        anchorRef={anchorRef}
        isOpen={naming !== null}
        onClose={dismissNaming}
        placement="bottom-end"
        aria-label={t('binDesigner.addToLayout.nameFirst')}
      >
        <form
          className="flex w-64 flex-col gap-2 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submitName();
          }}
        >
          <p className="text-sm text-content">{t('binDesigner.addToLayout.nameFirst')}</p>
          <Input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={NAME_MAX_CHARS}
            aria-label={t('binDesigner.designName')}
            size="sm"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={dismissNaming}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={name.trim() === ''}>
              {t('binDesigner.addToLayout.saveAndAdd')}
            </Button>
          </div>
        </form>
      </Popover>
    </>
  );
}
