import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import { Button, cn } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackAskAiCredits } from '@/shared/analytics/posthog/events';
import type { AskAiCreditsSource } from '@/shared/analytics/posthog/events';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { CREDIT_PACK_USD } from '../../utils/creditsOffer';

/** The pack of credits with its price. Buy takes no payment: it says that credits are not on sale yet. */
export function AskAiCreditsOffer({
  source,
}: {
  readonly source: AskAiCreditsSource;
}): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const wanted = useAskAiPrefs((s) => s.creditsWanted);
  const note = useRef<HTMLParagraphElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!wanted) {
      trackAskAiCredits('offer', source);
      return;
    }
    // Buy left the page with the focus on it.
    if (pressed.current) note.current?.focus();
    pressed.current = false;
  }, [wanted, source]);

  if (wanted) {
    return (
      <p
        ref={note}
        tabIndex={-1}
        className="text-sm text-balance text-content-secondary outline-none!"
      >
        {t('askAi.credits.notYet')}
      </p>
    );
  }
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(CREDIT_PACK_USD);
  return (
    <div className="flex flex-col items-start gap-1.5 text-sm text-balance text-content-secondary">
      {source === 'rest' && <p className="font-medium text-content">{t('askAi.credits.title')}</p>}
      <p>{t(source === 'rest' ? 'askAi.credits.standard' : 'askAi.credits.deep', { price })}</p>
      <Button
        variant="secondary"
        size="sm"
        className={cn('mt-1', COARSE_TARGET)}
        onClick={() => {
          pressed.current = true;
          trackAskAiCredits('buy', source);
          useAskAiPrefs.getState().markCreditsWanted();
        }}
      >
        {t('askAi.credits.buy')}
      </Button>
    </div>
  );
}
