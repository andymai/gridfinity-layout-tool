import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useToastStore } from '@/core/store/toast';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { useSupporter } from './supporterStore';
import { byEnd } from './supporterUntil';

const SEEN_KEY = 'gridfinity-kofi-thanks-v1';
/** A gift that landed longer ago is no news. */
const NEWS_MS = 14 * 24 * 60 * 60 * 1000;
const SHOWN_MS = 10_000;

/**
 * Marks a gift as thanked for in this browser. False: it has the mark, it is
 * no news, or the mark cannot be kept and each page load would thank again.
 */
export function claimKofiThanks(userId: string, kofiAt: number, now = Date.now()): boolean {
  // One key for each account: two tabs with two accounts never write over each other.
  const key = `${SEEN_KEY}:${userId}`;
  try {
    if (Number(localStorage.getItem(key)) >= kofiAt) return false;
    localStorage.setItem(key, String(kofiAt));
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
  const { kofiAt, until } = useSupporter(useShallow((s) => ({ kofiAt: s.kofiAt, until: s.until })));
  useEffect(() => {
    if (userId === undefined || kofiAt === null || until === null || until <= Date.now()) return;
    if (!claimKofiThanks(userId, kofiAt)) return;
    // `byEnd` words the line from the store as it is now, so the date comes from there too.
    const message = byEnd(t, locale, useSupporter.getState().until ?? until, {
      date: 'supporter.kofi.thanks',
      member: 'supporter.kofi.thanksMember',
      noEnd: 'supporter.kofi.thanksGift',
    });
    useToastStore
      .getState()
      .addToast({ message, type: 'success', duration: SHOWN_MS, key: 'kofi-thanks' });
  }, [userId, kofiAt, until, t, locale]);
}
