import { useCurrentLocale, useTranslation } from '@/i18n';
import { usePassed } from '@/shared/hooks/usePassed';
import { supporterUntil, useSupporter, useSupporterNow, useTraceCounts } from '@/shared/supporter';
import { restTime } from '@/shared/utils/restTime';

export interface TraceHint {
  /** What the maker has for the next trace, or null when nothing counts it. */
  readonly text: string | null;
  /** The same as a part of the offer. Null: nothing there that the maker must know before a yes. */
  readonly inOffer: string | null;
}

/** What the maker has left where they start a trace. */
export function useTraceHint(): TraceHint {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const { until, low, covered } = useSupporterNow('traces');
  const counts = useTraceCounts();
  const free = useSupporter((s) => s.freeTraces);
  const back = usePassed(free?.backAt ?? null);
  if (!counts) return { text: t('scan.aiTrace.askHint'), inOffer: null };
  if (covered && until !== null && low === null) {
    return { text: supporterUntil(t, locale, until), inOffer: null };
  }
  const freeBack = free?.left === 0 && !back ? free.backAt : null;
  // A free trace is used before the allowance, so a used allowance is no news while one is left.
  const freeLeft = !covered && free !== null && free.left > 0;
  const said = freeLeft ? null : low;
  // A used allowance waits for the free trace too, which is all that comes for a member or a gift.
  const moreAt = Math.min(said?.moreAt ?? Infinity, (covered ? null : freeBack) ?? Infinity);
  const parts = [
    said !== null &&
      (covered ? t('scan.aiTrace.low', { count: said.left }) : t('supporter.usedUp')),
    said !== null &&
      Number.isFinite(moreAt) &&
      t('supporter.more', { time: restTime(locale, moreAt) }),
    freeLeft && t('scan.aiTrace.free', { count: free.left }),
    low === null &&
      freeBack !== null &&
      t('scan.aiTrace.rest.own', { time: restTime(locale, freeBack) }),
  ];
  const text = parts.filter(Boolean).join(' ') || null;
  return { text, inOffer: text };
}
