import { useEffect, useState } from 'react';
import { useTranslation } from '@/i18n';
import type { CheckoutStage } from '../../checkout';

/** Stripe tells the server of a payment in seconds. After this the maker needs another word. */
const LATE_MS = 30_000;

function useLate(paidAt: number | null): boolean {
  const [lateFor, setLateFor] = useState<number | null>(null);
  useEffect(() => {
    if (paidAt === null) return undefined;
    const timer = setTimeout(() => setLateFor(paidAt), Math.max(0, paidAt + LATE_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [paidAt]);
  return paidAt !== null && lateFor === paidAt;
}

/** What the sheet waits for, as a title and a line under it. */
export function useWaitText(
  stage: CheckoutStage,
  chosen: { readonly days: number; readonly price: string } | null
): readonly [string, string] | null {
  const t = useTranslation();
  const paidAt = stage.at === 'waiting' ? stage.paidAt : null;
  const late = useLate(paidAt);
  if (stage.at === 'signIn') {
    return stage.blocked
      ? [t('supporter.sheet.signInBlocked'), t('supporter.sheet.signInHere')]
      : [t('supporter.sheet.signInOpen'), t('supporter.sheet.signInThere')];
  }
  if (stage.at !== 'waiting') return null;
  if (paidAt !== null) {
    return [t('supporter.sheet.paid'), t(late ? 'supporter.sheet.late' : 'supporter.sheet.soon')];
  }
  const what = { days: chosen?.days ?? '', price: chosen?.price ?? '' };
  return stage.blocked
    ? [t('supporter.sheet.payBlocked'), t('supporter.sheet.payHere', what)]
    : [t('supporter.sheet.payOpen'), t('supporter.sheet.payThere', what)];
}
