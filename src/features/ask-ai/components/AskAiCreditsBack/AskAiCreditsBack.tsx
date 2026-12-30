import type { JSX } from 'react';
import { CREDITS_BACK_A_MONTH } from '@/agent/contract/credits';
import { useTranslation } from '@/i18n';

export interface AskAiCreditsBackProps {
  /** 0: the account had all of its month. */
  readonly credits: number;
}

/** What a thumbs down did for the credits of its answer. */
export function AskAiCreditsBack({ credits }: AskAiCreditsBackProps): JSX.Element {
  const t = useTranslation();
  return (
    <p role="status" className="text-xs text-pretty text-content-secondary">
      {credits > 0
        ? t('askAi.credits.back', { count: credits })
        : t('askAi.credits.backUsedUp', { limit: CREDITS_BACK_A_MONTH })}
    </p>
  );
}
