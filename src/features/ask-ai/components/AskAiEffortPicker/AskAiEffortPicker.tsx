import { useCallback, useEffect, useRef } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { Button, Popover, SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { EffortNow } from '../../hooks/useEffort';
import type { Effort } from '../../store/askAiPrefs';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';

export interface AskAiEffortPickerProps extends EffortNow {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPick: (effort: Effort) => void;
}

type ChoiceProps = Omit<AskAiEffortPickerProps, 'open' | 'onOpenChange'> & {
  readonly onClose: () => void;
};

function EffortChoice({ on, usedUp, standardADay, onPick, onClose }: ChoiceProps): JSX.Element {
  const t = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  // From inside this dialog, Escape closes it alone and not the overlay behind it.
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
  }, []);
  const option = (value: Effort, label: string) => ({
    value,
    label,
    ...(usedUp[value] ? { disabled: true, title: t('askAi.effort.usedUp') } : {}),
  });
  // The dialog sits at the end of the page, so Tab from its one stop would leave the panel.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    onClose();
  };
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the radios inside take the focus and the keys
    <div ref={root} className="flex flex-col gap-2.5" onKeyDown={onKeyDown}>
      <SegmentedControl<Effort>
        aria-label={t('askAi.effort.label')}
        fullWidth
        options={[
          option('quick', t('askAi.effort.quick')),
          option('standard', t('askAi.effort.standard')),
        ]}
        value={on}
        onChange={onPick}
      />
      <p className="text-sm text-balance text-content-secondary">
        {on === 'quick'
          ? t('askAi.effort.quickHint')
          : t('askAi.effort.standardHint', { limit: standardADay })}
      </p>
    </div>
  );
}

/** The effort for the next question. */
export function AskAiEffortPicker({
  open,
  onOpenChange,
  ...choice
}: AskAiEffortPickerProps): JSX.Element {
  const t = useTranslation();
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    onOpenChange(false);
    anchor.current?.focus();
  }, [onOpenChange]);
  const names = {
    quick: t('askAi.effort.quick'),
    standard: t('askAi.effort.standard'),
  };
  return (
    <>
      <Button
        ref={anchor}
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`h-auto gap-1 p-0 text-current text-[length:inherit] leading-4 font-normal hover:bg-transparent hover:text-content-secondary ${COARSE_TARGET}`}
        onClick={() => onOpenChange(!open)}
      >
        {t('askAi.effort.current', { effort: names[choice.on] })}
        <Glyph paths={['M4 6l4 4 4-4']} className="h-3 w-3 stroke-[1.6]" />
      </Button>
      <Popover
        anchorRef={anchor}
        isOpen={open}
        onClose={close}
        placement="top-start"
        aria-label={t('askAi.effort.label')}
        className="w-72 max-w-[calc(100vw-1rem)] p-3"
      >
        <EffortChoice {...choice} onClose={close} />
      </Popover>
    </>
  );
}
