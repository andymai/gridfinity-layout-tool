import { CREDIT_PRICES } from '@/agent/contract/credits';
import type { useTranslation } from '@/i18n';
import { restTime } from '@/shared/utils/restTime';
import {
  bothOut,
  countdown,
  freeDeep,
  missesDeep,
  quickOut,
  standardOut,
} from '../hooks/useEffort';
import type { EffortNow } from '../hooks/useEffort';

function deepText({ credits, allowance }: EffortNow, t: ReturnType<typeof useTranslation>): string {
  const left = credits?.left ?? 0;
  if (allowance.until !== null) {
    return t(allowance.low === null ? 'askAi.credits.deepClosed' : 'askAi.supporter.deepNeeds');
  }
  if (allowance.givesDeep && left === 0) return t('askAi.supporter.deepOnly');
  return credits?.open === false
    ? t('askAi.credits.deepClosed')
    : t('askAi.credits.deepNeeds', { price: CREDIT_PRICES.deep, left });
}

/** What the next question costs, how many free ones are left once they are few, and which level is used up. */
export function effortText(
  effort: EffortNow,
  t: ReturnType<typeof useTranslation>,
  locale: string
): string {
  const { on, price, credits, standardRest, standardADay, allowance } = effort;
  const left = credits?.left ?? 0;
  const few = countdown(effort);
  const both = bothOut(effort);
  const noStandard = !both && standardOut(effort);
  const noQuick = quickOut(effort);
  const backAt = (noQuick ? null : standardRest?.backAt) ?? effort.left?.until ?? null;
  const { low } = allowance;
  const spent = low !== null && low.left === 0;
  // With the allowance used up too, one time says when Standard answers again.
  const oneTime = spent && noStandard;
  const moreAt = Math.min(low?.moreAt ?? Infinity, (oneTime ? backAt : null) ?? Infinity);
  const saysFree = noStandard && !oneTime;
  const parts = [
    freeDeep(effort) && t('askAi.credits.deepFree'),
    missesDeep(effort) && deepText(effort, t),
    low !== null && (spent ? t('supporter.usedUp') : t('askAi.supporter.low', { count: low.left })),
    Number.isFinite(moreAt) && t('supporter.more', { time: restTime(locale, moreAt) }),
    both && t('askAi.free.bothOut'),
    noQuick && t('askAi.free.quickOut'),
    saysFree &&
      (standardRest?.own !== true
        ? t('askAi.free.usedByAll')
        : effort.left?.network === true
          ? t('askAi.free.usedOnNetwork')
          : t('askAi.free.usedOwn', { count: standardADay })),
    (both || noQuick || saysFree) &&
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
