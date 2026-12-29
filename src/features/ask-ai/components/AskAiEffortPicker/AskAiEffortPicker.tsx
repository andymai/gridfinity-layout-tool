import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import { Button, Popover, SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { creditsOfferOn } from '../../utils/creditsOffer';
import { AskAiCreditsOffer } from '../AskAiCreditsOffer';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';

type Effort = 'standard' | 'deep';

function EffortChoice(): JSX.Element {
  const t = useTranslation();
  const [effort, setEffort] = useState<Effort>('standard');
  const root = useRef<HTMLDivElement>(null);
  // From inside this dialog, Escape closes it alone and not the overlay behind it.
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={root} className="flex flex-col gap-2.5">
      <SegmentedControl<Effort>
        aria-label={t('askAi.effort.label')}
        fullWidth
        options={[
          { value: 'standard', label: t('askAi.effort.standard') },
          { value: 'deep', label: t('askAi.effort.deep') },
        ]}
        value={effort}
        onChange={setEffort}
      />
      {effort === 'standard' ? (
        <p className="text-sm text-balance text-content-secondary">
          {t('askAi.effort.standardHint')}
        </p>
      ) : (
        <AskAiCreditsOffer source="deep" />
      )}
    </div>
  );
}

/**
 * The effort for the next question. Deep needs credits, which are not on sale
 * yet, so each question goes to Standard and the button always says so.
 */
export function AskAiEffortPicker(): JSX.Element | null {
  const t = useTranslation();
  const [on] = useState(creditsOfferOn);
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    anchor.current?.focus();
  }, []);
  if (!on) return null;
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
        onClick={() => setOpen(!open)}
      >
        {t('askAi.effort.current', { effort: t('askAi.effort.standard') })}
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
        <EffortChoice />
      </Popover>
    </>
  );
}
