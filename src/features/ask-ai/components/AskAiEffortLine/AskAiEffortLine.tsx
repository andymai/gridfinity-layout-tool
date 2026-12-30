import type { JSX } from 'react';
import { CREDIT_PRICES } from '@/agent/contract/credits';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { freeDeep, missesDeep } from '../../hooks/useEffort';
import type { EffortNow } from '../../hooks/useEffort';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { sells } from '../../utils/effort';

export interface AskAiEffortLineProps extends EffortNow {
  readonly id: string;
  readonly onGetCredits: () => void;
}

/** What the next question costs, and which level is used up. It shows above the question field. */
export function AskAiEffortLine({
  id,
  onGetCredits,
  ...effort
}: AskAiEffortLineProps): JSX.Element {
  const t = useTranslation();
  const { price, usedUp, credits } = effort;
  const left = credits?.left ?? 0;
  const deep = missesDeep(effort);
  const free = freeDeep(effort);
  const parts = [
    free && t('askAi.credits.deepFree'),
    deep &&
      (credits?.open === false
        ? t('askAi.credits.deepClosed')
        : t('askAi.credits.deepNeeds', { price: CREDIT_PRICES.deep, left })),
    price > 0
      ? t('askAi.credits.price', { count: price, left })
      : usedUp.standard && !free && t('askAi.effort.quickOnly'),
  ];
  return (
    <p id={id} className="mb-2 px-0.5 text-xs text-balance text-content-secondary">
      {parts.filter(Boolean).join(' ')}
      {sells(credits) && !free && (deep || usedUp.standard) && (
        <>
          {' '}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`inline-flex h-auto p-0 align-baseline text-xs font-medium text-accent hover:bg-transparent hover:underline ${COARSE_TARGET}`}
            onClick={onGetCredits}
          >
            {t('askAi.credits.get')}
          </Button>
        </>
      )}
    </p>
  );
}
