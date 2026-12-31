import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useSupporter } from './supporterStore';
import { untilDate } from './supporterUntil';

const SEEN_KEY = 'gridfinity-kofi-thanks-v1';
/** A gift that landed longer ago is no news. */
const NEWS_MS = 14 * 24 * 60 * 60 * 1000;
const SHOWN_MS = 10_000;

/** How many accounts keep a mark in one browser. */
const MARKS = 8;

/** When each account of this browser was thanked last, the newest at the end. */
function seenMarks(): Record<string, unknown> {
  try {
    const seen: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null');
    return typeof seen === 'object' && seen !== null ? { ...seen } : {};
  } catch {
    // A mark that cannot be read is no mark.
    return {};
  }
}

/**
 * Marks a gift as thanked for in this browser. False: it has the mark, it is
 * no news, or the mark cannot be kept and each page load would thank again.
 */
export function claimKofiThanks(userId: string, kofiAt: number, now = Date.now()): boolean {
  const { [userId]: at, ...others } = seenMarks();
  if (typeof at === 'number' && at >= kofiAt) return false;
  const marks = [...Object.entries(others), [userId, kofiAt]].slice(-MARKS);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(marks)));
  } catch {
    return false;
  }
  return now - kofiAt <= NEWS_MS;
}

/** Thanks one time for a Ko-fi gift that landed on the account. */
export function useKofiThanks(): void {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const userId = useSessionStore((s) => s.user?.userId);
  const { kofiAt, until, member } = useSupporter(
    useShallow((s) => ({ kofiAt: s.kofiAt, until: s.until, member: s.member }))
  );
  useEffect(() => {
    if (userId === undefined || kofiAt === null || until === null || until <= Date.now()) return;
    if (!claimKofiThanks(userId, kofiAt)) return;
    const message = member
      ? t('supporter.kofi.thanksMember')
      : t('supporter.kofi.thanks', { date: untilDate(locale, until) });
    useToastStore
      .getState()
      .addToast({ message, type: 'success', duration: SHOWN_MS, key: 'kofi-thanks' });
  }, [userId, kofiAt, until, member, t, locale]);
}
