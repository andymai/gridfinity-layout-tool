import { useCallback, useEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { CREDIT_PRICES } from '@/agent/contract/credits';
import { Button, Popover, SegmentedControl } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import type { EffortNow } from '../../hooks/useEffort';
import type { Support } from '../../hooks/useSupport';
import { supporterUntil } from '@/shared/supporter';
import type { Effort } from '../../store/askAiPrefs';
import type { AskAiMode } from '../../utils/askAiMode';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { sells, takesDeep } from '../../utils/effort';
import { restTime, sentences } from '@/shared/utils/restTime';
import { AskAiCreditsOffer } from '../AskAiCreditsOffer';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';

/** What the menu shows first: the level of the chat, the offer of credits, or Deep. */
export type EffortMenuAt = 'choice' | 'offer' | 'deep';

export interface AskAiEffortPickerProps extends EffortNow {
  /** The tool on screen. */
  readonly tool: AskAiMode;
  /** Null: the menu is closed. */
  readonly openAt: EffortMenuAt | null;
  readonly onOpenAt: (at: EffortMenuAt | null) => void;
  readonly onPick: (effort: Effort) => void;
  /** Null: Supporter time is not on sale, or would not help now. Credits that pay for a level leave its link there. */
  readonly support?: Support | null;
}

type ChoiceProps = Omit<AskAiEffortPickerProps, 'openAt' | 'onOpenAt' | 'price'> & {
  readonly at: EffortMenuAt;
  readonly onClose: () => void;
};

const STOPS = 'a[href], button:not(:disabled):not([tabindex="-1"])';

function EffortChoice({
  on,
  wanted,
  usedUp,
  standardFree,
  standardRest,
  standardADay,
  quickADay,
  left: free,
  credits,
  allowance,
  tool,
  at,
  onPick,
  support = null,
  onClose,
}: ChoiceProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const root = useRef<HTMLDivElement>(null);
  const left = credits?.left ?? 0;
  const onSale = sells(credits);
  const needsTime = (level: Effort): boolean => support !== null && level === 'deep' && usedUp.deep;
  const buyable = (level: Effort): boolean =>
    (onSale && level !== 'quick' && usedUp[level]) || needsTime(level);
  const closed = (level: Effort): boolean => usedUp[level] && !buyable(level);
  // Credits from before the passes still pay, and they must not hide the only thing on sale.
  const byCredits = (level: Effort): boolean =>
    !usedUp[level] &&
    (level === 'deep'
      ? !allowance.deep && credits?.trial === undefined && left >= CREDIT_PRICES.deep
      : level === 'standard' &&
        !allowance.standard &&
        !standardFree &&
        left >= CREDIT_PRICES.standard);
  // A level that the credits cannot pay only shows what it costs: the chat keeps its own.
  const [looked, setLooked] = useState<Effort>(() => {
    const first = at === 'deep' && usedUp.deep ? 'deep' : wanted;
    return closed(first) ? on : first;
  });
  const [buying, setBuying] = useState(at === 'offer');
  // From inside this dialog, Escape closes it alone and not the overlay behind it.
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus({ preventScroll: true });
  }, []);
  const backAt = { quick: free?.until, standard: standardRest?.backAt, deep: null };
  const usedUpTitle = (level: Effort): string => {
    const at = backAt[level] ?? null;
    return at === null
      ? t('askAi.effort.usedUp')
      : t('askAi.effort.usedUpUntil', { time: restTime(locale, at) });
  };
  const option = (value: Effort, label: string) => ({
    value,
    label,
    ...(closed(value) ? { disabled: true, title: usedUpTitle(value) } : {}),
  });
  const hints: Readonly<Record<Effort, string>> = {
    quick:
      free === null || quickADay === null
        ? t('askAi.effort.quickHint')
        : t('askAi.effort.quickLeft', { left: free.quick, limit: quickADay }),
    standard: allowance.standard
      ? t('askAi.supporter.standardHint')
      : standardFree
        ? free === null
          ? t('askAi.effort.standardHint', { limit: standardADay })
          : t('askAi.effort.standardLeft', { left: free.standard, limit: standardADay })
        : t('askAi.credits.standardHint', { count: CREDIT_PRICES.standard }),
    // The server takes Deep from the allowance before the credits.
    deep:
      allowance.deep || (allowance.givesDeep && left < CREDIT_PRICES.deep)
        ? sentences(locale, [
            t('askAi.supporter.deepHint'),
            needsTime('deep') &&
              t(
                allowance.until === null ? 'askAi.supporter.deepOnly' : 'askAi.supporter.deepNeeds'
              ),
          ])
        : credits?.trial === undefined
          ? t('askAi.credits.deepHint', { count: CREDIT_PRICES.deep })
          : t('askAi.credits.deepFirst', { price: CREDIT_PRICES.deep }),
  };
  // The dialog sits at the end of the page, so Tab past its last stop would leave the panel.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return;
    const stops = root.current?.querySelectorAll(STOPS) ?? [];
    if (event.target !== stops[event.shiftKey ? 0 : stops.length - 1]) return;
    event.preventDefault();
    onClose();
  };
  const offers = onSale && (buying || buyable(looked));
  const showsDeep =
    onSale || takesDeep(credits) || left >= CREDIT_PRICES.deep || allowance.givesDeep;
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the radios inside take the focus and the keys
    <div ref={root} className="flex flex-col gap-2.5 text-sm" onKeyDown={onKeyDown}>
      <SegmentedControl<Effort>
        aria-label={t('askAi.effort.label')}
        fullWidth
        options={[
          option('quick', t('askAi.effort.quick')),
          option('standard', t('askAi.effort.standard')),
          ...(showsDeep ? [option('deep', t('askAi.effort.deep'))] : []),
        ]}
        value={looked}
        onChange={(level) => {
          setLooked(level);
          if (!usedUp[level]) onPick(level);
        }}
      />
      <p className="text-balance text-content-secondary">{hints[looked]}</p>
      {support !== null && needsTime(looked) && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="pointer-coarse:min-h-[44px]"
          onClick={() => {
            onClose();
            support.open('deep', () => onPick('deep'));
          }}
        >
          {support.label}
        </Button>
      )}
      {allowance.until !== null && (
        <p className="border-t border-stroke-subtle pt-2.5 text-xs text-content-secondary">
          {supporterUntil(t, locale, allowance.until)}
        </p>
      )}
      {(onSale || left > 0) && !allowance.deep && (
        <div className="flex flex-col gap-2.5 border-t border-stroke-subtle pt-2.5">
          {(left > 0 || !offers) && (
            <div className="flex items-center justify-between gap-3 text-xs text-content-secondary">
              {left > 0 && <span>{t('askAi.credits.left', { count: left })}</span>}
              {onSale && !offers && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`h-auto p-0 text-xs font-medium text-accent hover:bg-transparent hover:underline ${COARSE_TARGET}`}
                  onClick={() => setBuying(true)}
                >
                  {t(left > 0 ? 'askAi.credits.more' : 'askAi.credits.get')}
                </Button>
              )}
            </div>
          )}
          {support !== null && byCredits(looked) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={`h-auto self-start p-0 text-xs font-medium text-accent hover:bg-transparent hover:underline ${COARSE_TARGET}`}
              onClick={() => {
                onClose();
                support.open(looked === 'deep' ? 'deep' : 'question');
              }}
            >
              {support.label}
            </Button>
          )}
          {offers && <AskAiCreditsOffer tool={tool} from="menu" deep={looked === 'deep'} />}
        </div>
      )}
    </div>
  );
}

/** The effort for the next question. */
export function AskAiEffortPicker({
  openAt,
  onOpenAt,
  ...choice
}: AskAiEffortPickerProps): JSX.Element {
  const t = useTranslation();
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    onOpenAt(null);
    anchor.current?.focus();
  }, [onOpenAt]);
  const names = {
    quick: t('askAi.effort.quick'),
    standard: t('askAi.effort.standard'),
    deep: t('askAi.effort.deep'),
  };
  return (
    <>
      <Button
        ref={anchor}
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={openAt !== null}
        className={`h-auto gap-1 p-0 text-current text-[length:inherit] leading-4 font-normal hover:bg-transparent hover:text-content-secondary ${COARSE_TARGET}`}
        onClick={() => onOpenAt(openAt === null ? 'choice' : null)}
      >
        {t('askAi.effort.current', { effort: names[choice.on] })}
        <Glyph paths={['M4 6l4 4 4-4']} className="h-3 w-3 stroke-[1.6]" />
      </Button>
      <Popover
        anchorRef={anchor}
        isOpen={openAt !== null}
        onClose={close}
        placement="top-start"
        aria-label={t('askAi.effort.label')}
        className="w-72 max-w-[calc(100vw-1rem)] p-3"
      >
        <EffortChoice {...choice} at={openAt ?? 'choice'} onClose={close} />
      </Popover>
    </>
  );
}
