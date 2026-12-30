import { CREDIT_PRICES } from '@/agent/contract/credits';
import type { useTranslation } from '@/i18n';
import {
  bothOut,
  countdown,
  freeDeep,
  missesDeep,
  quickOut,
  standardOut,
} from '../hooks/useEffort';
import type { EffortNow } from '../hooks/useEffort';
import { restTime } from './restTime';

/** What the next question costs, how many free ones are left once they are few, and which level is used up. */
export function effortText(
  effort: EffortNow,
  t: ReturnType<typeof useTranslation>,
  locale: string
): string {
  const { on, price, credits, standardRest, standardADay } = effort;
  const left = credits?.left ?? 0;
  const few = countdown(effort);
  const both = bothOut(effort);
  const noStandard = !both && standardOut(effort);
  const noQuick = quickOut(effort);
  const backAt = (noQuick ? null : standardRest?.backAt) ?? effort.left?.until ?? null;
  const parts = [
    freeDeep(effort) && t('askAi.credits.deepFree'),
    missesDeep(effort) &&
      (credits?.open === false
        ? t('askAi.credits.deepClosed')
        : t('askAi.credits.deepNeeds', { price: CREDIT_PRICES.deep, left })),
    both && t('askAi.free.bothOut'),
    noQuick && t('askAi.free.quickOut'),
    noStandard &&
      (standardRest?.own !== true
        ? t('askAi.free.usedByAll')
        : effort.left?.network === true
          ? t('askAi.free.usedOnNetwork')
          : t('askAi.free.usedOwn', { count: standardADay })),
    (both || noQuick || noStandard) &&
      backAt !== null &&
      t('askAi.free.back', { time: restTime(locale, backAt) }),
    price > 0 && t('askAi.credits.price', { count: price, left }),
    few === null && noStandard && t('askAi.free.quickAnswers'),
    few === null && noQuick && t('askAi.free.standardAnswers'),
    few !== null &&
      (on === 'quick'
        ? t('askAi.free.leftQuick', { count: few })
        : t('askAi.free.leftStandard', { count: few })),
  ];
  return parts.filter(Boolean).join(' ');
}
