import { useCurrentLocale, useTranslation } from '@/i18n';
import { usePassed } from '@/shared/hooks/usePassed';
import { supporterUntil, useSupporter, useSupporterNow } from '@/shared/supporter';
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
  const { counts, until, low, covered } = useSupporterNow('traces');
  const free = useSupporter((s) => s.freeTraces);
  const back = usePassed(free?.backAt ?? null);
  if (!counts) return { text: t('scan.aiTrace.askHint'), inOffer: null };
  if (covered && until !== null && low === null) {
    return { text: supporterUntil(t, locale, until), inOffer: null };
  }
  const more = low !== null && low.moreAt !== null;
  const parts = [
    low !== null && (covered ? t('scan.aiTrace.low', { count: low.left }) : t('supporter.usedUp')),
    more && t('supporter.more', { time: restTime(locale, low.moreAt) }),
    !covered && free !== null && free.left > 0 && t('scan.aiTrace.free', { count: free.left }),
    low === null &&
      free?.left === 0 &&
      free.backAt !== null &&
      !back &&
      t('scan.aiTrace.rest.own', { time: restTime(locale, free.backAt) }),
  ];
  const text = parts.filter(Boolean).join(' ') || null;
  return { text, inOffer: text };
}
