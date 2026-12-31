import { CREDIT_PRICES } from '@/agent/contract/credits';
import type { useTranslation } from '@/i18n';
import { restTime } from '@/shared/utils/restTime';
import {
  bothOut,
  countdown,
  freeDeep,
  freeFirst,
  missesDeep,
  quickOut,
  standardOut,
} from '../hooks/useEffort';
import type { EffortNow } from '../hooks/useEffort';
import type { AnswerLevel } from '@/agent/client/sessionTypes';

/**
 * The line under an answer that a lower level gave to a Deep question. It names
 * the time only while that is ahead: under an old answer it would be a time of
 * another day.
 */
export function loweredText(
  { on, lowered }: AnswerLevel,
  t: ReturnType<typeof useTranslation>,
  locale: string
): string {
  const efforts = {
    quick: t('askAi.effort.quick'),
    standard: t('askAi.effort.standard'),
    deep: t('askAi.effort.deep'),
  };
  const effort = efforts[on];
  const { deep } = efforts;
  const until = Date.parse(lowered?.until ?? '');
  return until > Date.now()
    ? t('askAi.lowered', { effort, deep, time: restTime(locale, until) })
    : t('askAi.loweredNoTime', { effort, deep });
}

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
  const free = freeFirst(effort);
  // Free questions answer before the allowance, so a used one is no news while they are left.
  const quiet = low?.left === 0 && free !== null;
  const spent = low?.left === 0 && !quiet;
  const standardLeft = on === 'standard' && few !== null ? few : free;
  // With the allowance used up too, one time says when Standard answers again.
  const oneTime = spent && noStandard;
  const moreAt = quiet
    ? Infinity
    : Math.min(low?.moreAt ?? Infinity, (oneTime ? backAt : null) ?? Infinity);
  const saysFree = noStandard && !oneTime;
  const parts = [
    freeDeep(effort) && t('askAi.credits.deepFree'),
    missesDeep(effort) && deepText(effort, t),
    spent && t('supporter.usedUp'),
    low !== null && low.left > 0 && t('askAi.supporter.low', { count: low.left }),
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
    few !== null && on === 'quick' && t('askAi.free.leftQuick', { count: few }),
    standardLeft !== null && t('askAi.free.leftStandard', { count: standardLeft }),
  ];
  return parts.filter(Boolean).join(' ');
}
